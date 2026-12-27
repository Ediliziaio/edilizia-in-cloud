import { planBlock } from "../_shared/freePlan.ts";
// Deployment checkpoint: include bank-target write-back after the conflict guard CI passes.
// billing-payment-push — Write-back del PAGAMENTO verso il gestionale esterno.
// Quando l'utente segna una fattura "pagata" in app, registra il pagamento su
// Fatture in Cloud così i due sistemi restano allineati (niente doppio inserimento).
// One-way controllato: lo scatena l'azione utente, NON il sync di lettura → nessun loop.
// Dal 30/10/2026 anche incassi parziali e annulli ({ azione: "incassa" | "annulla",
// importo }): il pagato si calcola da quello già su FIC e si ridistribuisce sulle rate
// (vedi _shared/pagamentiFic.ts). Senza azione si salda tutto, come prima.
// Richiede lo scope di scrittura `issued_documents.invoices:a` (chiesto da billing-connect
// dal 19/09/2026: prima il collegamento era in sola lettura). Chi ha collegato FIC prima
// deve ricollegarlo.
//
// FIC rifiuta un pagamento «saldato» senza CONTO DI SALDO (422 «È necessario impostare
// il conto di saldo nel pagamento»): era l'errore vero in produzione. Il conto si sceglie
// come fa FIC stesso: quello già sul pagamento, poi il conto predefinito del metodo di
// pagamento della fattura, poi il conto con lo stesso IBAN, poi l'unico conto esistente.
//
// Risposte: 200 con { ok: true } oppure { ok: false, motivo, messaggio } per i problemi
// lato Fatture in Cloud (così le schermate leggono il messaggio: supabase.functions.invoke
// non espone il corpo delle risposte 4xx/5xx). 4xx solo per richieste non valide.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders } from "../_shared/headers.ts";
import { canAccessCompany } from "../_shared/effectiveCompany.ts";
import { scegliContoDiSaldo, type ContoFic, type MetodoFic } from "../_shared/contoDiSaldoFic.ts";
import { nuovoPagato, pagatoSuFic, ripartisciPagamenti, statoLocale, type AzionePagamento } from "../_shared/pagamentiFic.ts";
import { clientDelChiamante, richiediPermesso, richiediScrittura } from "../_shared/permessoChiamante.ts";

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const FIC_CLIENT_ID = Deno.env.get("FIC_CLIENT_ID") || "";
const FIC_CLIENT_SECRET = Deno.env.get("FIC_CLIENT_SECRET") || "";

// Refresh token FIC (stessa logica di billing-import/billing-sync): rinnova se scade
// entro 60s, protetto da advisory lock anti-race.
async function ensureFreshFicToken(integ: any): Promise<void> {
  const exp = integ.token_expires_at ? new Date(integ.token_expires_at).getTime() : 0;
  if (exp && exp - Date.now() > 60_000) return;
  if (!integ.refresh_token || !FIC_CLIENT_ID || !FIC_CLIENT_SECRET) return;

  // Advisory lock anti-race: FIC RUOTA il refresh_token, due refresh concorrenti
  // (cron + azione utente) lo invaliderebbero a vicenda → 401 e integrazione scollegata.
  const { data: lockAcquired } = await supabase.rpc("try_acquire_token_refresh_lock", {
    p_integration_id: integ.id,
  });

  if (!lockAcquired) {
    // Un altro worker sta già rinnovando: breve attesa con jitter, poi ri-leggo il token.
    const jitter = 500 + Math.floor(Math.random() * 1500); // 500–2000 ms
    await new Promise((resolve) => setTimeout(resolve, jitter));
    const { data: refreshed } = await supabase
      .from("billing_integrations").select("access_token")
      .eq("id", integ.id).maybeSingle();
    if (refreshed?.access_token) integ.access_token = refreshed.access_token as string;
    return;
  }

  try {
    // Double-check dopo il lock: un altro worker potrebbe aver già rinnovato prima di noi.
    const { data: fresh } = await supabase
      .from("billing_integrations").select("access_token, token_expires_at")
      .eq("id", integ.id).maybeSingle();
    const freshExp = fresh?.token_expires_at ? new Date(fresh.token_expires_at as string).getTime() : 0;
    if (freshExp && freshExp - Date.now() > 60_000) {
      if (fresh?.access_token) integ.access_token = fresh.access_token as string;
      return; // già fresco: niente refresh (il finally rilascia il lock)
    }

    const r = await fetch("https://api-v2.fattureincloud.it/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: FIC_CLIENT_ID,
        client_secret: FIC_CLIENT_SECRET,
        refresh_token: integ.refresh_token,
      }),
    });
    if (!r.ok) return;
    const td = await r.json();
    if (!td.access_token) return;
    integ.access_token = td.access_token;
    await supabase.from("billing_integrations").update({
      access_token: td.access_token,
      refresh_token: td.refresh_token || integ.refresh_token,
      token_expires_at: new Date(Date.now() + (td.expires_in || 86400) * 1000).toISOString(),
      updated_at: new Date().toISOString(),
    }).eq("id", integ.id);
  } catch { /* best effort */ }
  finally {
    await supabase.rpc("release_token_refresh_lock", { p_integration_id: integ.id });
  }
}

Deno.serve(async (req) => {
  const cors = { ...getCorsHeaders(req), "Access-Control-Allow-Methods": "POST, OPTIONS" };
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });
  const PERMESSO = "Fatture in Cloud non permette la scrittura a questo collegamento: ricollegalo da Impostazioni › Fatturazione e autorizza anche la modifica delle fatture.";

  try {
    // Auth: utente (Bearer JWT → canAccessCompany) OPPURE chiamata interna server-side
    // (service-role key o x-internal-secret) per la riconciliazione automatica, che non
    // ha un utente. In modalità interna saltiamo il check d'accesso (chiamante fidato).
    const token = req.headers.get("Authorization")?.replace("Bearer ", "") || "";
    const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    const internalSecret = req.headers.get("x-internal-secret") || "";
    const isInternal =
      (!!token && token === SERVICE_ROLE) ||
      (!!internalSecret && (internalSecret === Deno.env.get("INTERNAL_CRON_SECRET") || internalSecret === Deno.env.get("PROACTIVE_CRON_SECRET")));

    let userId: string | null = null;
    if (!isInternal) {
      if (!token) return json({ error: "Unauthorized" }, 401);
      const { data: { user } } = await supabase.auth.getUser(token);
      if (!user) return json({ error: "Unauthorized" }, 401);
      userId = user.id;
    }

    const body = await req.json().catch(() => ({}));
    const invoiceId: string | null = (typeof body.invoice_id === "string" && body.invoice_id) ? body.invoice_id : null;
    if (!invoiceId) return json({ error: "invoice_id richiesto" }, 400);
    const alignBank = body.azione === "allinea_banca";
    let bankTarget: number | null = null;
    const paidDate: string = (typeof body.paid_date === "string" && body.paid_date) ? body.paid_date : new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });
    // Dal 30/10/2026 anche incassi parziali e annulli: { azione: "incassa" | "annulla", importo }.
    // Senza azione si salda tutto, come prima.
    const importo = Number(body.importo);
    let azione: AzionePagamento = { tipo: "salda" };
    if (body.azione === "incassa" || body.azione === "annulla") {
      if (!(importo > 0)) return json({ error: "importo positivo richiesto" }, 400);
      azione = { tipo: body.azione, importo };
    }
    const azioneLog = azione.tipo === "salda" ? "mark_paid" : azione.tipo === "incassa" ? "partial_payment" : "undo_payment";

    const { data: inv } = await supabase
      .from("invoices")
      .select("id, company_id, external_id, external_provider, total, due_date, status, bank_iban")
      .eq("id", invoiceId).maybeSingle();
    if (!inv) return json({ error: "Fattura non trovata" }, 404);

    if (!isInternal) {
      const ok = await canAccessCompany(supabase, userId!, inv.company_id);
      if (!ok) return json({ error: "Accesso negato a questa azienda" }, 403);
      // Chi può registrare l'incasso qui può riportarlo di là: dalla fattura e dallo scadenzario
      // (puo_incassare_fatture), dalla banca (puo_riconciliare_banca) o dalla prima nota.
      const chiamante = clientDelChiamante(req, inv.company_id);
      await richiediScrittura(chiamante, inv.company_id, cors);
      const { data: puoIncassare } = await chiamante.rpc("puo_incassare_fatture", { _company_id: inv.company_id });
      const { data: puoRiconciliare } = puoIncassare === true ? { data: true } : await chiamante.rpc("puo_riconciliare_banca", { p_company: inv.company_id });
      if (puoIncassare !== true && puoRiconciliare !== true) {
        await richiediPermesso(chiamante, userId!, inv.company_id, ["can_view_prima_nota"], "registrare incassi", cors);
      }
    }

    if (alignBank) {
      const actorDb = isInternal ? supabase : createClient(Deno.env.get("SUPABASE_URL")!, SERVICE_ROLE, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
      const { data: target, error: targetError } = await actorDb.rpc("bank_external_payment_target", { p_invoice: invoiceId });
      if (targetError || target === null || !Number.isFinite(Number(target))) return json({ error: targetError?.message || "Riconciliazione bancaria non disponibile" }, 403);
      bankTarget = Number(target);
    }

    // Solo fatture esterne con provider gestito. Per ora: Fatture in Cloud.
    if (inv.external_provider !== "fattureincloud" || !inv.external_id) {
      return json({ skipped: true, reason: "Fattura non sincronizzata da Fatture in Cloud" });
    }

    const blocked = await planBlock(supabase, inv.company_id, "billing_external");
    if (blocked) return json(blocked, 403);

    const { data: integ } = await supabase
      .from("billing_integrations").select("*")
      .eq("company_id", inv.company_id).eq("provider", "fattureincloud").eq("is_active", true).maybeSingle();
    if (!integ) return json({ ok: false, motivo: "non_collegato", messaggio: "Fatture in Cloud non è collegato." });
    await ensureFreshFicToken(integ);

    const base = `https://api-v2.fattureincloud.it/c/${integ.company_external_id}`;
    const h = { Authorization: `Bearer ${integ.access_token}`, "Content-Type": "application/json" };

    // 1) GET del documento per preservare le rate esistenti (payments_list): FIC
    //    SOSTITUISCE l'intero elenco con quello inviato.
    const gr = await fetch(`${base}/issued_documents/${inv.external_id}?fields=payments_list,amount_gross,payment_method`, { headers: h });
    if (gr.status === 401 || gr.status === 403) return json({ ok: false, motivo: "permesso", messaggio: PERMESSO });
    let existing: any[] = [];
    let grossFromFic = Number(inv.total || 0);
    let metodoId: number | null = null;
    if (gr.ok) {
      const gd = await gr.json().catch(() => ({}));
      existing = Array.isArray(gd?.data?.payments_list) ? gd.data.payments_list : [];
      if (gd?.data?.amount_gross) grossFromFic = Number(gd.data.amount_gross);
      metodoId = Number(gd?.data?.payment_method?.id) || null;
    }

    // 1a) Quanto deve risultare pagato dopo questa azione.
    const pagatoPrima = pagatoSuFic(existing);
    // Bank write-back aligns an absolute, server-authorized target. Retrying a
    // lost response cannot add the same partial receipt a second time.
    if (alignBank && !gr.ok) return json({ ok: false, messaggio: "Impossibile leggere lo stato attuale del documento esterno" });
    if (bankTarget !== null && (bankTarget < 0 || bankTarget > grossFromFic + 0.004)) return json({ ok: false, messaggio: "Il totale del documento esterno è cambiato: verifica la riconciliazione" });
    const pagatoDopo = bankTarget === null ? nuovoPagato(grossFromFic, pagatoPrima, azione) : Math.min(grossFromFic, Math.max(0, bankTarget));

    // 1b) Conto di saldo per le rate che non ce l'hanno (serve solo se qualcosa
    //     risulterà pagato; un annullo totale non ne ha bisogno).
    let conto: ContoFic | null = null;
    const serveConto = pagatoDopo > 0 && (existing.length === 0 || existing.some((p: any) => !p?.payment_account?.id));
    if (serveConto) {
      const [rc, rm] = await Promise.all([
        fetch(`${base}/info/payment_accounts`, { headers: h }),
        metodoId ? fetch(`${base}/info/payment_methods`, { headers: h }) : Promise.resolve(null),
      ]);
      if (rc.status === 401 || rc.status === 403) return json({ ok: false, motivo: "permesso", messaggio: PERMESSO });
      const conti: ContoFic[] = rc.ok ? ((await rc.json().catch(() => ({})))?.data ?? []) : [];
      const metodi: MetodoFic[] = rm && rm.ok ? ((await rm.json().catch(() => ({})))?.data ?? []) : [];
      const metodo = metodoId ? metodi.find((m) => m.id === metodoId) ?? null : null;
      conto = scegliContoDiSaldo({ conti, metodo, ibanFattura: inv.bank_iban ?? null });
      if (!conto) {
        const messaggio = conti.length === 0
          ? "Su Fatture in Cloud non c'è nessun conto di saldo (il conto su cui arriva l'incasso): creane uno nelle impostazioni di Fatture in Cloud e riprova."
          : `Su Fatture in Cloud ci sono ${conti.length} conti di saldo e non si capisce quale usare: imposta il conto predefinito del metodo di pagamento${metodo?.name ? ` «${metodo.name}»` : ""} e riprova.`;
        await supabase.from("billing_sync_log").insert({
          company_id: inv.company_id, invoice_id: inv.id, provider: "fattureincloud",
          direction: "push", action: azioneLog, status: "error", error_message: messaggio,
        });
        return json({ ok: false, motivo: "conto_di_saldo", messaggio });
      }
    }

    // 2) Le rate con il nuovo pagato: coperte in ordine di scadenza, una coperta in
    //    parte si divide. Saldare tutto dà lo stesso risultato di prima.
    const payments_list = ripartisciPagamenti({
      rate: existing,
      lordo: grossFromFic,
      pagato: pagatoDopo,
      dataPagamento: paidDate,
      scadenzaPredefinita: inv.due_date || paidDate,
      contoId: conto?.id ?? null,
    });
    if (!payments_list) {
      return json({ ok: false, motivo: "conto_di_saldo", messaggio: "Su Fatture in Cloud manca il conto di saldo per le rate pagate." });
    }

    // 3) PUT: aggiorna il documento su FIC.
    const pr = await fetch(`${base}/issued_documents/${inv.external_id}`, {
      method: "PUT", headers: h,
      body: JSON.stringify({ data: { payments_list } }),
    });
    if (pr.status === 401 || pr.status === 403) {
      await supabase.from("billing_integrations").update({ scrittura_incassi_autorizzata: false }).eq("id", integ.id);
      return json({ ok: false, motivo: "permesso", messaggio: PERMESSO });
    }
    if (!pr.ok) {
      const t = await pr.text().catch(() => "");
      let dettaglio = t.slice(0, 300);
      try { dettaglio = JSON.parse(t)?.error?.message || dettaglio; } catch { /* testo grezzo */ }
      await supabase.from("billing_sync_log").insert({
        company_id: inv.company_id, invoice_id: inv.id, provider: "fattureincloud",
        direction: "push", action: azioneLog, status: "error", error_message: `FIC ${pr.status}: ${t.slice(0, 300)}`,
      });
      return json({ ok: false, motivo: "errore", messaggio: `Fatture in Cloud ha rifiutato l'aggiornamento: ${dettaglio}` });
    }

    await supabase.from("billing_sync_log").insert({
      company_id: inv.company_id, invoice_id: inv.id, provider: "fattureincloud",
      direction: "push", action: azioneLog, status: "success",
      response_payload: {
        pagato_prima: pagatoPrima,
        pagato_dopo: pagatoDopo,
        ...(conto ? { conto_di_saldo: { id: conto.id, nome: conto.name ?? null } } : {}),
      },
    });

    // FIC ha accettato: allinea subito anche qui. Sulle fatture importate i
    // trigger di invoice_payments non toccano più paid_amount (il gestionale è
    // la verità), quindi senza questa riga l'utente vedrebbe «da incassare»
    // fino al prossimo allineamento.
    // Pagata in parte = 'issued' con paid_amount > 0 (come lo legge l'elenco).
    const { error: locErr } = alignBank ? { error: null } : await supabase.from("invoices")
      .update({
        status: statoLocale(grossFromFic, pagatoDopo),
        paid_amount: pagatoDopo,
        payment_date: pagatoDopo > 0 ? paidDate : null,
      })
      .eq("id", inv.id).neq("status", "cancelled");
    if (locErr) console.error("allineamento locale dopo il push:", locErr.message);

    return json({ ok: true, conto: conto?.name ?? null, pagato: pagatoDopo });
  } catch (e) {
    if (e instanceof Response) return e;
    return json({ error: String(e) }, 500);
  }
});
