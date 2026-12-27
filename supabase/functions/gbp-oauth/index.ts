/**
 * gbp-oauth — Google Business Profile (My Business) OAuth flow
 *
 * Endpoints:
 *   POST  /functions/v1/gbp-oauth?action=start       → returns { url }
 *   GET   /functions/v1/gbp-oauth?action=callback    → HTML postMessage
 *   POST  /functions/v1/gbp-oauth?action=select_location
 *           body: { connection_id, gbp_account_id, gbp_location_id }
 *           → finalizza la connection scegliendo quale location collegare
 *   POST  /functions/v1/gbp-oauth?action=disconnect  → revoca + delete connection
 *
 * Scope OAuth: https://www.googleapis.com/auth/business.manage
 * Secrets richiesti (platform_settings o env):
 *   - google_business_client_id / GOOGLE_BUSINESS_CLIENT_ID
 *   - google_business_client_secret / GOOGLE_BUSINESS_CLIENT_SECRET
 *
 * Auth: utente autenticato con company_id attiva.
 */

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getPlatformSetting } from "../_shared/getPlatformSetting.ts";
import { getEncryptionKey, encrypt } from "../_shared/encryption.ts";
import { verificaScollegamento } from "../_shared/verificaScollegamento.ts";
import { getCorsHeaders } from "../_shared/headers.ts";

// 2026-05-27: aggiunto "openid email profile" — senza questi scope il chiamata
// a oauth2/v2/userinfo ritorna {} e google_account_email finisce a null in DB,
// quindi la card UI non mostra mai l'email collegata.
const SCOPE = "https://www.googleapis.com/auth/business.manage openid email profile";

function admin() {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
}

async function getRedirectUri(): Promise<string> {
  // Il ritorno da Google può passare da un dominio nostro
  // (google_oauth_callback_base = https://app.ediliziaincloud.com/oauth, vedi
  // functions/oauth): Google verifica l'app solo se ogni indirizzo di ritorno
  // sta su un dominio di cui dimostriamo la proprietà, e supabase.co non lo è.
  // Finché l'impostazione è vuota resta l'indirizzo di sempre: si accende
  // solo dopo aver registrato il nuovo indirizzo nella console Google.
  const base = (await getPlatformSetting("google_oauth_callback_base", "GOOGLE_OAUTH_CALLBACK_BASE") ?? "").trim().replace(/\/+$/, "");
  if (/^https:\/\//i.test(base)) return `${base}/gbp-oauth?action=callback`;
  return `${Deno.env.get("SUPABASE_URL")!}/functions/v1/gbp-oauth?action=callback`;
}

async function getCredentials() {
  const clientId = await getPlatformSetting("google_business_client_id", "GOOGLE_BUSINESS_CLIENT_ID");
  const clientSecret = await getPlatformSetting("google_business_client_secret", "GOOGLE_BUSINESS_CLIENT_SECRET");
  return { clientId, clientSecret };
}

/**
 * 2026-05-27 (fix bug bloccante segnalato dall'utente):
 *
 * Prima questo funzione serviva HTML inline con `<script>window.opener.postMessage(...)</script>`.
 * PROBLEMA: il gateway Supabase forza `Content-Type: text/plain` e
 * `Content-Security-Policy: default-src 'none'; sandbox` su tutte le edge
 * functions con verify_jwt=false → l'HTML veniva mostrato come testo grezzo
 * e lo script inline veniva bloccato dal CSP → `window.opener.postMessage`
 * non veniva MAI eseguito → il parent (GbpConnectionCard) restava bloccato
 * in "Connessione in corso..." indefinitamente.
 *
 * FIX: redirect 302 a una pagina React hostata su app.ediliziaincloud.com
 * (`/azienda/impostazioni/integrazioni/gbp-callback?status=...&message=...`)
 * che fa il postMessage + close. Cloudflare Pages serve la pagina con il
 * giusto CSP e content-type text/html. Stesso pattern già usato per
 * google-calendar-auth, vedi commento lì.
 *
 * Nome funzione mantenuto come `buildCallbackHtml` per non rompere i 6
 * call site esistenti — tutti continuano a funzionare invariati.
 */
function buildCallbackHtml(status: "ok" | "error", message?: string, appOrigin?: string): Response {
  const siteUrl = (appOrigin && /^https?:\/\//.test(appOrigin))
    ? appOrigin
    : (Deno.env.get("SITE_URL") || "https://app.ediliziaincloud.com");
  const params = new URLSearchParams({
    status,
    ...(message ? { message } : {}),
  });
  const redirectTo = `${siteUrl.replace(/\/$/, "")}/azienda/impostazioni/integrazioni/gbp-callback?${params.toString()}`;
  return new Response(null, {
    status: 302,
    headers: { Location: redirectTo },
  });
}

// ── START ────────────────────────────────────────────────────────────────────
async function handleStart(req: Request, userId: string, companyId: string): Promise<Response> {
  const { clientId } = await getCredentials();
  if (!clientId) {
    return new Response(
      JSON.stringify({ error: "Google Business Profile non configurato. Contatta l'amministratore." }),
      { status: 400, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" } },
    );
  }

  const redirectUri = await getRedirectUri();
  const appOrigin = req.headers.get("origin") || undefined;
  const state = btoa(JSON.stringify({ userId, companyId, appOrigin, ts: Date.now() }));

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: SCOPE,
    access_type: "offline",
    prompt: "consent",
    state,
  });

  const url = `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
  return new Response(JSON.stringify({ url }), {
    headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
  });
}

// ── CALLBACK ─────────────────────────────────────────────────────────────────
async function handleCallback(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const stateParam = url.searchParams.get("state");
  const errorParam = url.searchParams.get("error");

  if (errorParam || !code || !stateParam) {
    return buildCallbackHtml("error", errorParam || "Missing code");
  }

  let state: { userId: string; companyId: string; appOrigin?: string };
  try {
    state = JSON.parse(atob(stateParam));
  } catch {
    return buildCallbackHtml("error", "Invalid state");
  }

  const { clientId, clientSecret } = await getCredentials();
  if (!clientId || !clientSecret) {
    return buildCallbackHtml("error", "Credenziali OAuth non configurate", state.appOrigin);
  }
  const redirectUri = await getRedirectUri();

  // Token exchange
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
    signal: AbortSignal.timeout(15000),
  });

  if (!tokenRes.ok) {
    const err = await tokenRes.text();
    console.error("[gbp-oauth] token exchange failed:", err);
    return buildCallbackHtml("error", "Token exchange failed", state.appOrigin);
  }

  const tokens = await tokenRes.json() as {
    access_token: string;
    refresh_token?: string;
    expires_in: number;
    scope?: string;
  };

  // Get user info
  const userInfoRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
    signal: AbortSignal.timeout(15000),
  });
  const userInfo = userInfoRes.ok ? await userInfoRes.json() : {};

  const encKey = getEncryptionKey();
  const db = admin();

  // Upsert connection
  const expiresAt = new Date(Date.now() + (tokens.expires_in ?? 3600) * 1000).toISOString();
  const { data: conn, error: upsertErr } = await db
    .from("gbp_connections")
    .upsert({
      company_id: state.companyId,
      user_id: state.userId,
      google_account_email: userInfo.email ?? null,
      google_sub: userInfo.id ?? null,
      access_token_encrypted: await encrypt(tokens.access_token, encKey),
      refresh_token_encrypted: tokens.refresh_token ? await encrypt(tokens.refresh_token, encKey) : null,
      token_expires_at: expiresAt,
      granted_scopes: tokens.scope ? tokens.scope.split(" ") : [SCOPE],
      status: "connected",
      last_error: null,
    }, { onConflict: "company_id" })
    .select("id")
    .single();

  if (upsertErr || !conn) {
    console.error("[gbp-oauth] upsert connection failed:", upsertErr);
    return buildCallbackHtml("error", "Errore salvataggio connessione", state.appOrigin);
  }

  // Fetch accounts + locations and cache them.
  // 2026-05-27: errore salvato in last_error (visibile in UI) invece che
  // silenziato — così l'utente capisce SE il fetch è fallito (es. API non
  // abilitata sul Google Cloud Project, account senza schede GBP, ecc.).
  try {
    await fetchAndCacheLocations(conn.id, tokens.access_token);
    // Successo: clear last_error
    await db.from("gbp_connections").update({ last_error: null }).eq("id", conn.id);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error("[gbp-oauth] fetchAndCacheLocations failed:", msg);
    await db.from("gbp_connections").update({ last_error: msg }).eq("id", conn.id);
  }

  // Side-effect: registra anche in `integrations` table per compatibilità
  // con ReputationManager che già query `provider IN ('google', 'google_business')`.
  try {
    await db.from("integrations").upsert({
      company_id: state.companyId,
      provider: "google_business",
      status: "connected",
      connected_by: state.userId,
      last_sync_at: new Date().toISOString(),
      health: "ok",
    }, { onConflict: "company_id,provider" });
  } catch (e) {
    console.warn("[gbp-oauth] integrations table sync skipped:", e);
  }

  return buildCallbackHtml("ok", "Connection saved", state.appOrigin);
}

// ── Fetch + cache locations ──────────────────────────────────────────────────
async function fetchAndCacheLocations(connectionId: string, accessToken: string) {
  // 1. List accounts
  const accountsRes = await fetch(
    "https://mybusinessaccountmanagement.googleapis.com/v1/accounts",
    {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(15000),
    },
  );
  if (!accountsRes.ok) {
    const bodyText = await accountsRes.text().catch(() => "");
    // 2026-05-27: messaggi human-readable per i 3 errori più frequenti.
    if (accountsRes.status === 403) {
      throw new Error(
        "Google Business Profile API non abilitata sul Google Cloud Project. " +
        "Vai su https://console.cloud.google.com → API Library → abilita " +
        "\"My Business Account Management API\" e \"My Business Business Information API\"."
      );
    }
    if (accountsRes.status === 401) {
      throw new Error("Token OAuth non valido o scope insufficienti. Riconnetti l'account.");
    }
    if (accountsRes.status === 429) {
      // Confermato dall'utente (2026-05-27): Google ritorna 429 "Quota
      // exceeded" perché la quota base di GBP API è 0 di default sui nuovi
      // progetti Google Cloud. Il modulo dedicato (api_default_quota_increase)
      // è stato deprecato da Google — ora la richiesta si fa direttamente
      // dalla Cloud Console del progetto via "Edit Quotas".
      throw new Error(
        "Quota API Google Business Profile esaurita o non assegnata. " +
        "Per nuovi progetti Google Cloud la quota di 'mybusinessaccountmanagement.googleapis.com' " +
        "parte da 0 — bisogna richiederla. Passi: 1) apri " +
        "https://console.cloud.google.com/apis/api/mybusinessaccountmanagement.googleapis.com/quotas " +
        "(seleziona il progetto OAuth), 2) clicca 'Edit Quotas' su 'Requests per minute', " +
        "3) compila il form indicando il caso d'uso (gestione recensioni clienti SaaS). " +
        "Google approva tipicamente in 1-3 giorni lavorativi. Il collegamento OAuth resta valido — " +
        "non serve riconnettere quando arriva l'approvazione."
      );
    }
    throw new Error(`API accounts errore ${accountsRes.status}: ${bodyText.slice(0, 200)}`);
  }
  const accountsJson = await accountsRes.json() as {
    accounts?: Array<{ name: string; accountName?: string; type?: string }>;
  };
  const accounts = accountsJson.accounts ?? [];
  if (accounts.length === 0) {
    throw new Error(
      "L'account Google collegato non ha nessuna scheda Google Business. " +
      "Crea o reclama una scheda su https://business.google.com con lo stesso account."
    );
  }

  const db = admin();
  // Clear old cache
  await db.from("gbp_locations_cache").delete().eq("connection_id", connectionId);

  const allLocations: Array<{
    connection_id: string;
    gbp_account_id: string;
    gbp_location_id: string;
    display_name: string | null;
    address: string | null;
    primary_phone: string | null;
    primary_category: string | null;
    raw: unknown;
  }> = [];

  // 2. For each account, list locations
  for (const acc of accounts) {
    const locsRes = await fetch(
      `https://mybusinessbusinessinformation.googleapis.com/v1/${acc.name}/locations?readMask=name,title,storefrontAddress,phoneNumbers,categories`,
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        signal: AbortSignal.timeout(20000),
      },
    );
    if (!locsRes.ok) {
      console.warn(`[gbp-oauth] locations fetch failed for ${acc.name}: ${locsRes.status}`);
      continue;
    }
    const locsJson = await locsRes.json() as {
      locations?: Array<{
        name: string;
        title?: string;
        storefrontAddress?: { addressLines?: string[]; locality?: string; postalCode?: string };
        phoneNumbers?: { primaryPhone?: string };
        categories?: { primaryCategory?: { displayName?: string } };
      }>;
    };

    for (const loc of locsJson.locations ?? []) {
      const addr = loc.storefrontAddress;
      const addressStr = addr
        ? [(addr.addressLines ?? []).join(" "), addr.postalCode, addr.locality].filter(Boolean).join(", ")
        : null;

      allLocations.push({
        connection_id: connectionId,
        gbp_account_id: acc.name,
        gbp_location_id: loc.name,
        display_name: loc.title ?? null,
        address: addressStr,
        primary_phone: loc.phoneNumbers?.primaryPhone ?? null,
        primary_category: loc.categories?.primaryCategory?.displayName ?? null,
        raw: loc,
      });
    }
  }

  if (allLocations.length > 0) {
    await db.from("gbp_locations_cache").insert(allLocations);
  } else {
    // 2026-05-27: l'utente ha N account Google Business ma 0 schede dentro
    // tutti. Capita quando: account creato senza mai verificare schede;
    // location revocate; sole pending verification.
    // Solleva errore visibile in UI (last_error) invece di fallire silenzioso.
    throw new Error(
      `Trovati ${accounts.length} account Google Business ma 0 schede locali confermate. ` +
      `Vai su https://business.google.com per verificare/reclamare almeno una scheda. ` +
      `Se hai già una scheda, controlla che lo stato sia 'Verificata' (non 'In attesa di verifica').`
    );
  }

  // Se c'è UNA sola location, selezionala automaticamente
  if (allLocations.length === 1) {
    const only = allLocations[0];
    await db.from("gbp_connections").update({
      gbp_account_id: only.gbp_account_id,
      gbp_account_name: accounts.find((a) => a.name === only.gbp_account_id)?.accountName ?? null,
      gbp_location_id: only.gbp_location_id,
      gbp_location_name: only.display_name,
      gbp_location_address: only.address,
    }).eq("id", connectionId);
  }

  return allLocations;
}

// ── SELECT LOCATION ──────────────────────────────────────────────────────────
async function handleSelectLocation(req: Request, userId: string, companyId: string): Promise<Response> {
  const body = await req.json() as {
    connection_id?: string;
    gbp_account_id?: string;
    gbp_location_id?: string;
  };
  if (!body.connection_id || !body.gbp_account_id || !body.gbp_location_id) {
    return new Response(JSON.stringify({ error: "Parametri mancanti" }), {
      status: 400, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
    });
  }

  const db = admin();
  // Verify ownership
  const { data: conn } = await db
    .from("gbp_connections")
    .select("id, company_id")
    .eq("id", body.connection_id)
    .maybeSingle();
  if (!conn || conn.company_id !== companyId) {
    return new Response(JSON.stringify({ error: "Connessione non trovata" }), {
      status: 404, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
    });
  }

  // Find location in cache
  const { data: loc } = await db
    .from("gbp_locations_cache")
    .select("display_name, address")
    .eq("connection_id", body.connection_id)
    .eq("gbp_location_id", body.gbp_location_id)
    .maybeSingle();

  await db.from("gbp_connections").update({
    gbp_account_id: body.gbp_account_id,
    gbp_location_id: body.gbp_location_id,
    gbp_location_name: loc?.display_name ?? null,
    gbp_location_address: loc?.address ?? null,
  }).eq("id", body.connection_id);

  return new Response(JSON.stringify({ ok: true }), {
    headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
  });
}

// ── DISCONNECT ───────────────────────────────────────────────────────────────
async function handleDisconnect(req: Request, _userId: string, companyId: string): Promise<Response> {
  const db = admin();
  const errore = await verificaScollegamento(req, [
    [
      "Scollegamento non confermato. Aggiorna la pagina e verifica la connessione.",
      () => db.from("gbp_connections").delete().eq("company_id", companyId),
    ],
    [
      "Scollegamento parziale. Aggiornamento dello stato dell’integrazione non confermato.",
      () => db.from("integrations").update({ status: "disconnected" })
        .eq("company_id", companyId).eq("provider", "google_business"),
    ],
  ]);
  if (errore) return errore;

  return new Response(JSON.stringify({ ok: true }), {
    headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
  });
}

// ── Entry point ──────────────────────────────────────────────────────────────
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: getCorsHeaders(req) });
  }

  const url = new URL(req.url);
  const action = url.searchParams.get("action");

  // Callback non richiede auth (è il redirect di Google)
  if (action === "callback") {
    return handleCallback(req);
  }

  // Altri endpoint richiedono auth
  const authHeader = req.headers.get("Authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
    });
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
    { global: { headers: { Authorization: authHeader } } },
  );

  const { data: { user }, error: authErr } = await supabase.auth.getUser(
    authHeader.replace("Bearer ", ""),
  );
  if (authErr || !user) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
    });
  }

  // Get user's company
  const db = admin();
  const { data: profile } = await db
    .from("profiles")
    .select("company_id")
    .eq("id", user.id)
    .maybeSingle();
  if (!profile?.company_id) {
    return new Response(JSON.stringify({ error: "Azienda non trovata" }), {
      status: 400, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
    });
  }

  try {
    switch (action) {
      case "start":
        return await handleStart(req, user.id, profile.company_id);
      case "select_location":
        return await handleSelectLocation(req, user.id, profile.company_id);
      case "disconnect":
        return await handleDisconnect(req, user.id, profile.company_id);
      default:
        return new Response(JSON.stringify({ error: "Unknown action" }), {
          status: 400, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
        });
    }
  } catch (e) {
    console.error("[gbp-oauth] handler error:", e);
    return new Response(JSON.stringify({ error: (e as Error).message }), {
      status: 500, headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
    });
  }
});
