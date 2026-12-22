import { planBlock } from "../_shared/freePlan.ts";
// 07/12/2026: le righe delle fatture ricevute portano il loro tipo (_shared/tipoRigaFattura.ts; falsi positivi corretti in serata).
import { preferredBillingProvider } from "../_shared/billingProviderPreference.ts";
import { ITALA_PLATFORM_REFERENCE, italaPlatformReady, platformItalaClient } from "../_shared/italaSecrets.ts";
import { sealItalaCredentials } from "../_shared/italaSecrets.ts";
import { ItalaClient } from "../_shared/italaClient.ts";
import { vatNumber } from "../_shared/billingMassive.ts";
import { ruoliNellAzienda } from "../_shared/amministraAzienda.ts";
import { isSuperAdminEmailAllowed } from "../_shared/auth.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { createAdapter, ArubaAdapter, AcubeAdapter } from "../_shared/billingAdapter.ts";
import { getCorsHeaders } from "../_shared/headers.ts";
import { resolveEffectiveCompanyId, canAccessCompany } from "../_shared/effectiveCompany.ts";

import { serveConMetriche } from "../_shared/withMetrics.ts";
import { scegliAziendaFic, type AziendaFic } from "../_shared/ficSceltaAzienda.ts";
const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const FIC_CLIENT_ID     = Deno.env.get("FIC_CLIENT_ID") || "";
const FIC_CLIENT_SECRET = Deno.env.get("FIC_CLIENT_SECRET") || "";
const FIC_REDIRECT_URI  = Deno.env.get("FIC_REDIRECT_URI") || "";

/** Partita IVA e codice fiscale dell'azienda, da riconoscere fra le aziende di Fatture in Cloud. */
async function codiciFiscaliAzienda(companyId: string): Promise<Array<string | null>> {
  const [{ data: co }, { data: an }] = await Promise.all([
    supabase.from("companies").select("vat_number, fiscal_code").eq("id", companyId).maybeSingle(),
    supabase.from("anagrafica_azienda").select("partita_iva, codice_fiscale").eq("company_id", companyId).maybeSingle(),
  ]);
  return [co?.vat_number ?? null, co?.fiscal_code ?? null, an?.partita_iva ?? null, an?.codice_fiscale ?? null];
}

serveConMetriche("billing-connect", async (req) => {
  const CORS = { ...getCorsHeaders(req), "Access-Control-Allow-Methods": "POST, GET, OPTIONS" };
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });

  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), { status, headers: { ...CORS, "Content-Type": "application/json" } });

  try {
  const url = new URL(req.url);
  let action = url.searchParams.get("action");

  const token = req.headers.get("Authorization")?.replace("Bearer ", "");
  if (!token) return json({ error: "Non autenticato" }, 401);
  const { data: { user } } = await supabase.auth.getUser(token);
  if (!user) return json({ error: "Sessione non valida" }, 401);
  const { data: callerProfile, error: profileError } = await supabase.from("profiles").select("is_blocked,deleted_at").eq("id",user.id).maybeSingle();
  if (profileError || !callerProfile || callerProfile.is_blocked || callerProfile.deleted_at) return json({ error: "Utente non abilitato." },403);

  // Fix #1: Parse body once and read action from body as fallback
  let body: Record<string, unknown> = {};
  if (req.method === "POST") {
    try {
      body = await req.json();
    } catch { /* empty body is ok for GET-like actions */ }
    if (!action && typeof body.action === "string") {
      action = body.action;
    }
  }

  // Risoluzione azienda — NON esiste alcuna tabella company_users. Usiamo l'azienda
  // passata dal client (verificata con canAccessCompany: super_admin/impersonation/
  // multi-company) oppure, in fallback, quella effettiva (profiles.company_id + impersonation).
  let companyId: string | null =
    (typeof body.company_id === "string" && body.company_id) ? body.company_id : null;
  if (companyId) {
    const ok = await canAccessCompany(supabase, user.id, companyId);
    if (!ok) return json({ error: "Accesso negato a questa azienda" }, 403);
  } else {
    companyId = await resolveEffectiveCompanyId(supabase, user.id);
  }
  if (!companyId) return json({ error: "Nessuna azienda associata all'utente" }, 404);

  if (action !== "disconnect" && action !== "itala_platform_status") {
    const blocked = await planBlock(supabase, companyId, "billing_external");
    if (blocked) return json(blocked, 403);
  }
  const preferDirect = async (provider: string) => {
    const { data, error } = await supabase.from("billing_integrations").select("provider,is_primary,is_active").eq("company_id", companyId);
    if (error) throw new Error("Impossibile verificare il provider principale.");
    const preferred = preferredBillingProvider(data ?? []);
    if (preferred === provider) {
      const { error: first } = await supabase.from("billing_integrations").update({ is_primary: true }).eq("company_id", companyId).eq("provider", provider);
      const { error: rest } = await supabase.from("billing_integrations").update({ is_primary: false }).eq("company_id", companyId).neq("provider", provider);
      if (first || rest) throw new Error("Collegamento salvato, ma selezione del provider principale non riuscita.");
    }
  };

  // ── OAuth2 FIC: ottieni URL autorizzazione
  if (action === "get_fic_auth_url") {
    const state = btoa(JSON.stringify({ company_id: companyId, ts: Date.now() }));
    const authUrl = `https://api-v2.fattureincloud.it/oauth/authorize?` +
      `client_id=${FIC_CLIENT_ID}` +
      `&redirect_uri=${encodeURIComponent(FIC_REDIRECT_URI)}` +
      `&response_type=code` +
      // Import/monitoraggio + registrazione degli incassi. Scope GRANULARI validi FIC v2 (verificati su
      // developers.fattureincloud.it/docs/basics/scopes): NON esiste "issued_documents:r"
      // né "info:r". Servono invoices + credit_notes (documenti emessi importati) +
      // entity.clients (anagrafica cliente embeddata nelle fatture). Separatore = spazio (qui "+").
      // issued_* = fatture emesse; received_documents = fatture PASSIVE (ricevute dai
      // fornitori) → import in fatture_ricevute. ⚠️ Le aziende già collegate devono
      // RICONNETTERE l'account FIC per concedere il nuovo scope received_documents:r.
      // issued_documents.invoices:a (dal 19/09/2026): serve a billing-payment-push per
      // segnare pagata su FIC una fattura incassata in EiC. Senza, il pulsante non poteva
      // funzionare. Nessun'altra scrittura: EiC non crea né modifica altro su FIC.
      `&scope=issued_documents.invoices:r+issued_documents.invoices:a+issued_documents.credit_notes:r+received_documents:r+entity.clients:r+entity.suppliers:r` +
      // ⚠️ encodeURIComponent OBBLIGATORIO: btoa() produce base64 con `+`, `/`, `=` che nel
      // querystring vengono interpretati (es. `+`→spazio) corrompendo lo state → al callback
      // atob() fallisce e company_id va perso (token salvato sull'azienda sbagliata).
      `&state=${encodeURIComponent(state)}`;
    return json({ auth_url: authUrl });
  }

  // ── OAuth2 FIC: scambia codice con token
  if (action === "fic_oauth_callback" && req.method === "POST") {
    const { code } = body as { code: string };
    const tokenRes = await fetch("https://api-v2.fattureincloud.it/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        client_id: FIC_CLIENT_ID,
        client_secret: FIC_CLIENT_SECRET,
        redirect_uri: FIC_REDIRECT_URI,
        code,
      }),
    });
    if (!tokenRes.ok) return json({ error: "Token exchange failed" }, 400);
    const td = await tokenRes.json();
    // Guard: senza access_token NON salvare un'integrazione "attiva" inutilizzabile
    // (darebbe errore a ogni import). Meglio fallire subito con messaggio chiaro.
    if (!td.access_token) return json({ error: "Fatture in Cloud non ha restituito un token valido. Riprova il collegamento." }, 400);

    const compRes = await fetch("https://api-v2.fattureincloud.it/user/companies", {
      headers: { Authorization: `Bearer ${td.access_token}` },
    });
    const compData = compRes.ok ? await compRes.json() : null;
    const aziendeFic: AziendaFic[] = Array.isArray(compData?.data?.companies) ? compData.data.companies : [];
    const nostriCodici = await codiciFiscaliAzienda(companyId);
    const scelta = scegliAziendaFic(aziendeFic, nostriCodici);
    // Senza company_external_id l'import non sa quale azienda FIC interrogare (/c/{id}).
    if ("nessuna" in scelta) return json({ error: "Nessuna azienda trovata sul tuo account Fatture in Cloud." }, 400);
    if ("daScegliere" in scelta) {
      // Più aziende e nessuna con la nostra partita IVA: il collegamento resta
      // spento (niente import) finché chi collega non dice quale.
      await supabase.from("billing_integrations").upsert({
        company_id: companyId,
        provider: "fattureincloud",
        is_active: false,
        access_token: td.access_token,
        refresh_token: td.refresh_token,
        token_expires_at: new Date(Date.now() + (td.expires_in || 86400) * 1000).toISOString(),
        company_external_id: null,
        provider_company_name: null,
        provider_vat_number: null,
        auto_sync: true,
        scrittura_incassi_autorizzata: true,
        updated_at: new Date().toISOString(),
      }, { onConflict: "company_id,provider" });
      return json({
        scegli_azienda: true,
        aziende: scelta.daScegliere.map((a) => ({ id: String(a.id), name: a.name ?? null, vat_number: a.vat_number ?? a.tax_code ?? null })),
      });
    }
    const ficCo = scelta.azienda;

    await supabase.from("billing_integrations").upsert({
      company_id: companyId,
      provider: "fattureincloud",
      is_active: true,
      access_token: td.access_token,
      refresh_token: td.refresh_token,
      // expires_in difensivo: se mancasse, new Date(NaN) lancerebbe (Invalid time value).
      // Access token FIC dura ~24h.
      token_expires_at: new Date(Date.now() + (td.expires_in || 86400) * 1000).toISOString(),
      company_external_id: ficCo?.id?.toString(),
      provider_company_name: ficCo?.name,
      provider_vat_number: ficCo?.vat_number,
      auto_sync: true,
      // L'URL di autorizzazione chiede issued_documents.invoices:a: segna pagata funziona.
      scrittura_incassi_autorizzata: true,
      updated_at: new Date().toISOString(),
    }, { onConflict: "company_id,provider" });

    await preferDirect("fattureincloud");
    return json({ success: true, company_name: ficCo?.name, vat_number: ficCo?.vat_number });
  }

  // ── OAuth2 FIC: l'utente sceglie quale azienda dell'account collegare
  if (action === "fic_scegli_azienda" && req.method === "POST") {
    const ficCompanyId = typeof body.fic_company_id === "string" ? body.fic_company_id : "";
    const { data: integ } = await supabase.from("billing_integrations")
      .select("id, access_token").eq("company_id", companyId).eq("provider", "fattureincloud").maybeSingle();
    if (!integ?.access_token) return json({ error: "Collegamento non trovato: ricollega Fatture in Cloud." }, 404);
    // L'elenco si rilegge con il token: si collega solo un'azienda che l'account vede davvero.
    const compRes = await fetch("https://api-v2.fattureincloud.it/user/companies", {
      headers: { Authorization: `Bearer ${integ.access_token}` },
    });
    const compData = compRes.ok ? await compRes.json() : null;
    const aziendeFic: AziendaFic[] = Array.isArray(compData?.data?.companies) ? compData.data.companies : [];
    const ficCo = aziendeFic.find((a) => String(a.id) === ficCompanyId);
    if (!ficCo) return json({ error: "Questa azienda non è nel tuo account Fatture in Cloud." }, 400);
    const { error } = await supabase.from("billing_integrations").update({
      is_active: true,
      company_external_id: String(ficCo.id),
      provider_company_name: ficCo.name ?? null,
      provider_vat_number: ficCo.vat_number ?? null,
      updated_at: new Date().toISOString(),
    }).eq("id", integ.id);
    if (error) return json({ error: `Salvataggio non riuscito: ${error.message}` }, 500);
    await preferDirect("fattureincloud");
    return json({ success: true, company_name: ficCo.name, vat_number: ficCo.vat_number });
  }

  if (action === "itala_platform_status") {
    const codes = await codiciFiscaliAzienda(companyId);
    return json({ configured: italaPlatformReady(), vat_number: codes[2] || codes[0] || null });
  }
  if (action === "connect_platform_itala" && req.method === "POST") {
    const roles = await ruoliNellAzienda(supabase, user.id, companyId);
    if (!roles.includes("company_admin") && !(roles.includes("super_admin") && isSuperAdminEmailAllowed(user.email))) return json({ error: "Serve l'amministratore dell'azienda." }, 403);
    if (body.consent_provider !== true) return json({ error: "Conferma il collegamento e la trasmissione dell'anagrafica aziendale a ITALA." }, 400);
    const { data: an, error: anError } = await supabase.from("anagrafica_azienda")
      .select("ragione_sociale, partita_iva, codice_fiscale").eq("company_id", companyId).maybeSingle();
    const { data: co } = await supabase.from("companies").select("name, vat_number, fiscal_code").eq("id", companyId).maybeSingle();
    if (anError) return json({ error: "Impossibile leggere l'anagrafica aziendale." }, 400);
    const vat = vatNumber(an?.partita_iva || co?.vat_number);
    const name = an?.ragione_sociale || co?.name;
    const cf = an?.codice_fiscale || co?.fiscal_code || vat;
    if (!name) return json({ error: "Completa la ragione sociale nell'anagrafica aziendale." }, 400);
    const client = platformItalaClient();
    let found = false;
    for (let page = 1; page <= 100; page++) {
      const companies = await client.request<Array<{ piva?: string; partita_iva?: string }>>(`/aziende?per_page=1000&page=${page}`);
      if (!Array.isArray(companies)) throw new Error("Elenco aziende ITALA non valido.");
      if (companies.some(c => (c.piva || c.partita_iva || "").replace(/^IT/i, "") === vat)) { found = true; break; }
      if (companies.length < 1000) break;
      if (page === 100) throw new Error("Impossibile verificare tutte le aziende dell'account. Nessuna azienda creata.");
    }
    if (!found) await client.request("/aziende", "POST", { ragione_sociale: name, piva: vat, cfis: cf });
    const { data: previous, error: prevError } = await supabase.from("billing_integrations").select("provider,is_active,is_primary").eq("company_id", companyId);
    if (prevError) throw new Error("Impossibile verificare il programma già collegato.");
    const preferred = preferredBillingProvider([...(previous ?? []).filter(c => c.provider !== "itala"), { provider: "itala", is_active: true }]);
    const { error } = await supabase.from("billing_integrations").upsert({
      company_id: companyId, provider: "itala", is_active: true, api_key: ITALA_PLATFORM_REFERENCE,
      provider_vat_number: vat, provider_company_name: "Edilizia in Cloud · ITALA", auto_sync: true,
      is_primary: preferred === "itala", updated_at: new Date().toISOString(),
    }, { onConflict: "company_id,provider" });
    if (error) throw new Error("Impossibile salvare il collegamento ITALA.");
    if (preferred && preferred !== "itala") await supabase.from("billing_integrations").update({ is_primary: true }).eq("company_id", companyId).eq("provider", preferred);
    return json({ success: true, vat_number: vat, primary_provider: preferred });
  }

  // Permanent REST 2.0 API credentials, scoped to the current company's VAT.
  if (action === "configure_itala" && req.method === "POST") {
    const roles = await ruoliNellAzienda(supabase, user.id, companyId);
    if (!roles.includes("company_admin") && !(roles.includes("super_admin") && isSuperAdminEmailAllowed(user.email))) {
      return json({ error: "Solo l'amministratore può configurare le credenziali del provider." }, 403);
    }
    const client_id = typeof body.client_id === "string" ? body.client_id.trim() : "";
    const client_secret = typeof body.client_secret === "string" ? body.client_secret : "";
    const environment = body.environment === "test" ? "test" : "prod";
    if (!client_id || !client_secret) return json({ error: "Client ID e Client Secret richiesti." }, 400);
    const codes = await codiciFiscaliAzienda(companyId);
    const vat = vatNumber(codes[2] || codes[0]);
    const secret = JSON.stringify({ client_id, client_secret, environment });
    const client = new ItalaClient(secret);
    // This endpoint is read-only; do not consume invoices with unread=true.
    await client.request("/credito");
    const { error } = await supabase.from("billing_integrations").upsert({
      company_id: companyId, provider: "itala", is_active: true, api_key: await sealItalaCredentials(secret),
      provider_vat_number: vat, provider_company_name: "Fattura Elettronica API",
      auto_sync: false, updated_at: new Date().toISOString(),
    }, { onConflict: "company_id,provider" });
    if (error) return json({ error: "Impossibile salvare il collegamento." }, 500);
    return json({ success: true, company_name: "Fattura Elettronica API", vat_number: vat, environment });
  }

  // ── Configura provider con API key
  if (action === "configure_apikey" && req.method === "POST") {
    const { provider, api_key } = body as { provider: string; api_key: string };
    if (provider === "itala") return json({ error: "Usa il collegamento centrale ITALA nelle impostazioni di fatturazione." }, 409);
    const adapter = createAdapter({ provider, api_key });
    const test = await adapter.testConnection();
    if (!test.success) return json({ error: test.error || "API key non valida" }, 400);

    await supabase.from("billing_integrations").upsert({
      company_id: companyId,
      provider,
      is_active: true,
      api_key,
      provider_company_name: test.companyName,
      auto_sync: true,
      updated_at: new Date().toISOString(),
    }, { onConflict: "company_id,provider" });

    await preferDirect(typeof body.provider === "string" ? body.provider : action!.replace("configure_", ""));
    return json({ success: true, company_name: test.companyName });
  }

  // ── Configura Aruba (username + password account Fatturazione Elettronica)
  // Aruba usa OAuth2 password grant: salviamo user (company_external_id) + password
  // (api_key, serve per il re-signin quando scade il refresh) + il token ottenuto nel
  // test, così l'import non rifà un secondo signin entro il minuto (limite 1/min).
  if (action === "configure_aruba" && req.method === "POST") {
    const { username, password } = body as { username: string; password: string };
    if (!username || !password) return json({ error: "Username e password Aruba richiesti" }, 400);

    const adapter = new ArubaAdapter(username, password);
    const test = await adapter.testConnection();
    if (!test.success) return json({ error: test.error || "Credenziali Aruba non valide" }, 400);

    await supabase.from("billing_integrations").upsert({
      company_id: companyId,
      provider: "aruba",
      is_active: true,
      company_external_id: username,
      api_key: password,
      access_token: adapter.lastToken?.access_token ?? null,
      refresh_token: adapter.lastToken?.refresh_token ?? null,
      token_expires_at: adapter.lastToken
        ? new Date(Date.now() + adapter.lastToken.expires_in * 1000).toISOString()
        : null,
      provider_company_name: test.companyName,
      auto_sync: true,
      updated_at: new Date().toISOString(),
    }, { onConflict: "company_id,provider" });

    await preferDirect(typeof body.provider === "string" ? body.provider : action!.replace("configure_", ""));
    return json({ success: true, company_name: test.companyName });
  }

  // ── Configura A-Cube (email + password account A-Cube) — BETA
  // Login email/password → JWT 24h: salviamo email (company_external_id) + password
  // (api_key, per il re-login) + il token ottenuto nel test (valido 24h).
  if (action === "configure_acube" && req.method === "POST") {
    const { email, password } = body as { email: string; password: string };
    if (!email || !password) return json({ error: "Email e password A-Cube richieste" }, 400);

    const adapter = new AcubeAdapter(email, password);
    const test = await adapter.testConnection();
    if (!test.success) return json({ error: test.error || "Credenziali A-Cube non valide" }, 400);

    await supabase.from("billing_integrations").upsert({
      company_id: companyId,
      provider: "acube",
      is_active: true,
      company_external_id: email,
      api_key: password,
      access_token: adapter.lastToken ?? null,
      token_expires_at: adapter.lastToken
        ? new Date(Date.now() + 24 * 3600 * 1000).toISOString()
        : null,
      provider_company_name: test.companyName,
      auto_sync: true,
      updated_at: new Date().toISOString(),
    }, { onConflict: "company_id,provider" });

    await preferDirect(typeof body.provider === "string" ? body.provider : action!.replace("configure_", ""));
    return json({ success: true, company_name: test.companyName });
  }

  // ── Configura Zucchetti Digital Hub / FatelWeb (URL servizio + utente + password + company)
  // SOAP a sessione: il testConnection fa un connect reale (e poi disconnect). Salviamo
  // utente/URL nelle colonne dedicate, password in api_key, company in company_external_id.
  if (action === "configure_zucchetti" && req.method === "POST") {
    const { url, utente, password, company } = body as {
      url: string; utente: string; password: string; company: string;
    };
    if (!url || !utente || !password || !company)
      return json({ error: "URL servizio, utente, password e company Zucchetti richiesti" }, 400);

    const adapter = createAdapter({
      provider: "zucchetti",
      provider_base_url: url,
      provider_username: utente,
      api_key: password,
      company_external_id: company,
    });
    const test = await adapter.testConnection();
    if (!test.success) return json({ error: test.error || "Credenziali Zucchetti non valide" }, 400);

    await supabase.from("billing_integrations").upsert({
      company_id: companyId,
      provider: "zucchetti",
      is_active: true,
      provider_base_url: url,
      provider_username: utente,
      api_key: password,
      company_external_id: company,
      provider_company_name: test.companyName,
      auto_sync: true,
      updated_at: new Date().toISOString(),
    }, { onConflict: "company_id,provider" });

    await preferDirect(typeof body.provider === "string" ? body.provider : action!.replace("configure_", ""));
    return json({ success: true, company_name: test.companyName });
  }

  // ── Testa connessione provider esistente
  if (action === "test_connection" && req.method === "POST") {
    const { provider } = body as { provider: string };
    const { data: integ } = await supabase
      .from("billing_integrations").select("*")
      .eq("company_id", companyId).eq("provider", provider).single();
    if (!integ) return json({ error: "Provider non configurato" }, 404);

    const adapter = createAdapter(integ);
    const result = await adapter.testConnection();

    await supabase.from("billing_integrations").update({
      last_sync_at: new Date().toISOString(),
      last_sync_status: result.success ? "success" : "error",
      last_sync_error: result.error || null,
    }).eq("id", integ.id);

    return json(result);
  }

  // ── Fix #7: Imposta provider primario — atomico (set new first, then unset others)
  if (action === "set_primary" && req.method === "POST") {
    const { provider } = body as { provider: string };
    // First set the new one as primary
    const { error: setErr } = await supabase.from("billing_integrations")
      .update({ is_primary: true })
      .eq("company_id", companyId).eq("provider", provider);
    if (setErr) return json({ error: "Errore aggiornamento primario" }, 500);
    // Then unset all others
    await supabase.from("billing_integrations")
      .update({ is_primary: false })
      .eq("company_id", companyId).neq("provider", provider);
    return json({ success: true });
  }

  // ── Toggle auto-sync
  if (action === "toggle_auto_sync" && req.method === "POST") {
    const { provider, auto_sync } = body as { provider: string; auto_sync: boolean };
    await supabase.from("billing_integrations")
      .update({ auto_sync })
      .eq("company_id", companyId).eq("provider", provider);
    return json({ success: true });
  }

  // ── Disconnetti provider
  if (action === "disconnect" && req.method === "POST") {
    const { provider } = body as { provider: string };
    await supabase.from("billing_integrations")
      .update({ is_active: false, access_token: null, refresh_token: null, api_key: null, is_primary: false })
      .eq("company_id", companyId).eq("provider", provider);
    return json({ success: true });
  }

  return json({ error: "Unknown action" }, 404);
  } catch (e) {
    console.error("billing-connect error:", e);
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
