/**
 * bank-distyra — collega il conto corrente del cliente e porta i movimenti in Tesoreria.
 *
 * Perché esiste: fino al 27/10/2026 la tesoreria leggeva le banche con `bank-eb` (Enable Banking
 * chiamata in diretta), poi sostituita da Salt Edge, che però è in beta e abilitata azienda per
 * azienda. Distyra rivende lo stesso motore (Enable Banking) con una API molto più corta, il primo
 * collegamento gratis e nessun minimo mensile: 333 banche italiane, solo lettura, nessun pagamento.
 *
 * Tre passi, come li chiama l'app:
 *   start-link { country?, psu_type? } → crea il link ospitato e la riga in bank_connections → { url }
 *   finalize   { connection_id }       → legge i conti e li scrive in bank_accounts
 *   sync       { connection_id }       → porta i movimenti in bank_transactions
 *
 * La chiave sta in DISTYRA_API_KEY (segreto del progetto, mai nel repository: è pubblico).
 * Una chiave `sk_test_` parla con la sandbox: stesso flusso, nessun conto vero e nessun consumo.
 */
import { cronSecretValido } from "../_shared/cronAuth.ts";
import { serveConMetricheRapida } from "../_shared/withMetricsRapida.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, errorResponse, jsonResponse } from "../_shared/headers.ts";
import { verificaPermessoAzienda } from "../_shared/permessoAzienda.ts";
import { requireAuth, requireCompanyAccess } from "../_shared/auth.ts";
import { contoDistyra, DistyraError, erroreDaRiprovare, erroreDistyra, intestazioniPsu } from "../_shared/distyra.ts";

const BASE = "https://api.distyra.com";
const PROVIDER = "distyra";
/** Dove torna il cliente dopo la banca. Deve combaciare con un return URL registrato nel portale. */
const RITORNO = "https://app.ediliziaincloud.com/azienda/tesoreria";
/**
 * Al ritorno Distyra non promette di aggiungere parametri suoi, quindi il riferimento
 * ce lo mettiamo noi: la pagina legge `dy` e sa quale collegamento concludere.
 */
const ritornoCon = (rif: string) => `${RITORNO}?bank_provider=distyra&dy=${encodeURIComponent(rif)}`;
/** Quanti giorni si rileggono all'indietro a ogni giro: le banche registrano in ritardo. */
const GIORNI_DI_SICUREZZA = 7;
/** Finche' il cliente non ha scelto la banca non ne conosciamo il codice. */
const ISTITUTO_IGNOTO = "distyra-da-scegliere";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

async function distyra(path: string, init?: RequestInit) {
  const chiave = Deno.env.get("DISTYRA_API_KEY");
  if (!chiave) throw new Error("DISTYRA_API_KEY non configurata");
  const r = await fetch(BASE + path, {
    ...init,
    headers: { ...(init?.headers ?? {}), Authorization: `Bearer ${chiave}`, "Content-Type": "application/json" },
  });
  const testo = await r.text();
  let corpo: unknown = null;
  try { corpo = testo ? JSON.parse(testo) : null; } catch { corpo = { error: testo.slice(0, 300) }; }
  if (!r.ok) {
    throw erroreDistyra(r.status, corpo as Record<string, unknown> | null);
  }
  return corpo as Record<string, unknown>;
}

/** `BOOK` è l'unico stato contabilizzato: le viste di tesoreria filtrano su 'booked'. */
const statoMovimento = (s: unknown) => (String(s ?? "").toUpperCase() === "BOOK" ? "booked" : "pending");
const testo = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

/**
 * Una riga di Distyra → una riga di bank_transactions.
 * NB: counterparty_name e counterparty_iban sono colonne GENERATE dal database
 * (COALESCE di creditor/debtor): scriverle fa fallire l'upsert.
 */
/** Il riferimento della banca, reso unico per conto: vedi il commento nell'upsert. */
function rifMovimento(t: Record<string, any>, accountId: string) {
  const rif = [t.entry_reference, t.id, t.transaction_id]
    .map(v => typeof v === "string" || Number.isSafeInteger(v) ? String(v).trim() : "")
    .find(Boolean);
  if (!rif) throw new Error("Movimento senza riferimento bancario. Sincronizzazione incompleta.");
  const key = accountId + ":" + rif;
  // Evita anche la duplicazione delle chiavi troncate da versioni precedenti.
  if (key.length > 200) throw new Error("Riferimento bancario troppo lungo. Verificare lo storico prima di riprovare.");
  return key;
}

function mappaMovimento(t: Record<string, any>, companyId: string, accountId: string) {
  const verso = String(t.credit_debit ?? "").toUpperCase();
  if (!["DBIT","CRDT"].includes(verso) || (typeof t.amount !== "number" &&
      !(typeof t.amount === "string" && /^-?\d+(?:\.\d+)?$/.test(t.amount.trim()))))
    throw new Error("Movimento con importo o segno mancante o ambiguo.");
  const uscita = verso === "DBIT";
  const importo = Math.abs(Number(t.amount));
  const causale = Array.isArray(t.remittance_information)
    ? t.remittance_information.filter(Boolean).join(" ").trim() || null
    : testo(t.remittance_information);
  const controparte = testo(t.counterparty_name);
  const ibanControparte = testo(t.counterparty_iban);
  return {
    company_id: companyId,
    account_id: accountId,
    // `entry_reference` è il riferimento stabile della banca; `id` è il ripiego che Distyra sceglie da sé.
    // Non è unico FRA CONTI diversi (lo dice la specifica), mentre il vincolo del database è
    // UNIQUE (company_id, external_transaction_id): senza il conto davanti, due movimenti di
    // due conti della stessa banca si sovrascriverebbero a vicenda.
    external_transaction_id: rifMovimento(t, accountId),
    booking_date: t.booking_date ?? t.date ?? null,
    value_date: t.value_date ?? null,
    amount: uscita ? -importo : importo,
    currency: testo(t.currency) ?? "EUR",
    description: causale ?? testo(t.descriptor),
    creditor_name: uscita ? controparte : null,
    debtor_name: uscita ? null : controparte,
    creditor_iban: uscita ? ibanControparte : null,
    debtor_iban: uscita ? null : ibanControparte,
    reference: testo(t.reference_number) ?? testo(t.structured_reference),
    transaction_type: uscita ? "debit" : "credit",
    status: statoMovimento(t.status),
    // Nei metadati resta tutta la riga, compreso `enrichment`: nome del commerciante e
    // categoria, che servono alla riconciliazione automatica.
    metadata: t,
    synced_at: new Date().toISOString(),
  };
}

serveConMetricheRapida("bank-distyra", async (req) => {
  const corsH = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response(null, { headers: corsH });
  let scheduledRun: string | null = null;
  let scheduledConnection: string | null = null;
  /**
   * Il registro della sincronizzazione (12/12/2026).
   *
   * Prima di oggi un aggiornamento manuale che falliva non lasciava NIENTE: ne' una
   * riga in bank_sync_logs (la tabella c'era e non la scriveva nessuno), ne' un
   * messaggio su bank_connections — quello lo scriveva solo il giro automatico.
   * L'errore finiva in un toast che spariva, e la Tesoreria restava vuota senza
   * dire perche'. Paving Stone e' rimasta cosi' una settimana: saldo aggiornato,
   * zero movimenti, nessun segno di guasto da nessuna parte.
   */
  let registroSync: string | null = null;
  let registroConnessione: string | null = null;
  let registroAzienda: string | null = null;
  try {
    const corpo = await req.json().catch(() => ({})) as Record<string, any>;
    const azione = String(corpo.action ?? "");
    const companyId = String(corpo.company_id ?? "");
    if (!companyId) return errorResponse("company_id richiesto", 400, corsH);
    const scheduled = azione === "sync-scheduled";
    let userId = "";
    if (scheduled) {
      if (!cronSecretValido(req)) return errorResponse("Accesso interno negato", 401, corsH);
      const { data: run, error } = await admin.from("bank_sync_runs").update({status:"running",started_at:new Date().toISOString()})
        .eq("id",String(corpo.run_id ?? "")).eq("company_id",companyId).eq("connection_id",String(corpo.connection_id ?? "")).eq("status","queued").select("id").maybeSingle();
      if(error) throw new Error("Impossibile prendere in carico la sincronizzazione");
      if(!run) return jsonResponse({ok:true,skipped:true},200,corsH);
      scheduledRun=run.id; scheduledConnection=String(corpo.connection_id);
      const {data:settings,error:settingsError}=await admin.from("bank_sync_settings").select("automatic_sync").eq("company_id",companyId).maybeSingle();
      if(settingsError || !settings?.automatic_sync) throw new Error("Aggiornamento automatico non abilitato");
    } else {
    const auth = await requireAuth(req, corsH);
    userId = auth.userId;
    const supabaseAdmin = auth.supabaseAdmin;
    await requireCompanyAccess(supabaseAdmin, userId, companyId, corsH);
    await verificaPermessoAzienda(supabaseAdmin, userId, companyId, ["can_view_tesoreria"], "consultare i movimenti bancari");
    if (azione !== "sync") {
      await verificaPermessoAzienda(supabaseAdmin, userId, companyId, ["can_edit_settings_integrations"], "modificare i collegamenti bancari");
      await verificaPermessoAzienda(supabaseAdmin, userId, companyId, ["can_view_bank_balances"], "autorizzare i conti bancari");
    }


    }

    // ── 1. Il link che il cliente apre per scegliere la banca ────────────────
    if (azione === "start-link") {
      const nostroRif = crypto.randomUUID();
      const link = await distyra("/v1/connect/hosted-link", {
        method: "POST",
        body: JSON.stringify({
          country: String(corpo.country ?? "IT").toUpperCase(),
          mode: "end_user",
          psu_type: corpo.psu_type === "personal" ? "personal" : "business",
          external_ref: nostroRif,
          return_url: ritornoCon(nostroRif),
          brand_name: "Edilizia in Cloud",
        }),
      });
      const { data: riga, error } = await admin.from("bank_connections").insert({
        company_id: companyId, provider_slug: PROVIDER, status: "pending",
        // La tabella e' nata per GoCardless, dove la banca si sceglie PRIMA: institution_id e
        // institution_name sono obbligatorie. Col link ospitato la banca la sceglie il cliente
        // dopo, quindi qui restano due segnaposto, scritti in italiano perche' l'elenco delle
        // connessioni in attesa li mostra; `finalize` li sostituisce con la banca vera.
        institution_id: ISTITUTO_IGNOTO, institution_name: "Banca da scegliere",
        auth_state: nostroRif, requisition_link: testo(link.url),
        expires_at: testo(link.expires_at), created_by: userId,
      }).select("id").single();
      if (error) return errorResponse(`Collegamento non salvato: ${error.message}`, 500, corsH);
      return jsonResponse({ ok: true, url: link.url, connection_id: riga.id }, 200, corsH);
    }

    // ── 2. Dopo la banca: quali conti ha scelto ──────────────────────────────
    if (azione === "finalize") {
      // Si arriva col nostro riferimento (`state`, quello messo nell'URL di ritorno)
      // oppure con l'id della riga, se l'app lo ha gia' in mano.
      let q = admin.from("bank_connections").select("id, auth_state, provider_connection_id, provider_slug").eq("company_id", companyId).eq("provider_slug", PROVIDER).neq("status","disconnected");
      q = corpo.state ? q.eq("auth_state", String(corpo.state)) : q.eq("id", String(corpo.connection_id ?? ""));
      const { data: conn, error: connectionError } = await q.maybeSingle();
      if (connectionError) throw new Error("Impossibile leggere il collegamento bancario");
      if (!conn) return errorResponse("Collegamento non trovato", 404, corsH);

      // Distyra elenca le connessioni: si riconosce la nostra dall'external_ref.
      const elenco = await distyra("/v1/connect/connections") as { connections?: Record<string, any>[] };
      const mia = (elenco.connections ?? []).find((c) => c.external_ref === conn.auth_state);
      if (!mia) return errorResponse("La banca non ha ancora confermato il collegamento", 409, corsH);
      if (mia.status === "pending") return errorResponse("La banca sta ancora completando il consenso. Riprova fra poco senza creare un nuovo collegamento.", 409, corsH);

      // Basta l'elenco già autorizzato: leggere i saldi qui consumava una delle
      // quattro richieste automatiche, anche quando il salvataggio poi falliva.
      const conti = await distyra(`/v1/connect/connections/${mia.id}/accounts?balances=false&allow_stored=true`) as { accounts?: Record<string, any>[] };
      if (!Array.isArray(conti.accounts) || !conti.accounts.length) return errorResponse("La banca non ha ancora reso disponibili i conti. Riprova fra poco senza ricollegare.", 409, corsH);
      let quanti = 0;
      for (const a of conti.accounts ?? []) {
        const { error } = await admin.from("bank_accounts").upsert(contoDistyra(a, companyId, conn.id), { onConflict: "company_id,external_account_id" });
        if (error) throw new Error("Impossibile salvare i conti ricevuti dalla banca. Il consenso resta valido: riprova senza ricollegare.");
        quanti++;
      }
      const nomeBanca = testo(mia.aspsp_name);
      const { error: updateError } = await admin.from("bank_connections").update({
        status: quanti > 0 ? "linked" : "error",
        error_message: quanti > 0 ? null : "La banca non ha dato nessun conto",
        provider_connection_id: String(mia.id),
        // institution_id e institution_name sono NOT NULL. Distyra non espone un codice
        // dell'istituto nell'elenco delle connessioni: si ricava dal nome, e se manca anche
        // quello restano i segnaposto.
        institution_id: nomeBanca ? `distyra:${nomeBanca.toLowerCase().replace(/[^a-z0-9]+/g, "-")}` : ISTITUTO_IGNOTO,
        institution_name: nomeBanca ?? "Banca collegata",
        institution_country: testo(mia.country), accounts_count: quanti,
      }).eq("id", conn.id);
      if (updateError) throw new Error("Conti salvati, ma il collegamento non è stato aggiornato. Riprova senza ricollegare.");
      return jsonResponse({ ok: true, conti: quanti, connection_id: conn.id }, 200, corsH);
    }

    // ── 3. I movimenti ───────────────────────────────────────────────────────
    if (azione === "sync" || scheduled) {
      // Come finalize: si arriva col nostro riferimento o con l'id della riga.
      let qs = admin.from("bank_connections").select("id, provider_connection_id, created_by").eq("company_id", companyId).eq("provider_slug", PROVIDER).eq("status", "linked");
      qs = corpo.state ? qs.eq("auth_state", String(corpo.state)) : qs.eq("id", String(corpo.connection_id ?? ""));
      const { data: conn, error: connectionError } = await qs.maybeSingle();
      if (connectionError) throw new Error("Impossibile leggere il collegamento bancario");
      if (!conn?.provider_connection_id) { if(scheduled) throw new Error("Collegamento non pronto"); return errorResponse("Collegamento non pronto", 409, corsH); }

      // Da qui in poi ogni esito, buono o cattivo, finisce nel registro.
      registroConnessione = conn.id; registroAzienda = companyId;
      {
        const { data: riga } = await admin.from("bank_sync_logs").insert({
          company_id: companyId, connection_id: conn.id,
          sync_type: scheduled ? "scheduled" : "manual", status: "running",
          triggered_by: scheduled ? null : (userId || null),
        }).select("id").maybeSingle();
        registroSync = riga?.id ?? null;
      }

      const { data: conti, error: accountsError } = await admin.from("bank_accounts")
        .select("id, external_account_id, distyra_completa_al").eq("connection_id", conn.id).eq("company_id", companyId).eq("is_active", true);
      if (accountsError) throw new Error("Impossibile leggere i conti collegati");
      const perConto = new Map((conti ?? []).map((c) => [c.external_account_id, c.id]));
      if (!perConto.size) { if(scheduled) throw new Error("Nessun conto selezionato per questa banca"); return errorResponse("Scegli prima i conti da utilizzare nella scheda Banche. Non serve creare un nuovo collegamento.", 409, corsH); }
      const psuHeaders = scheduled ? {} : intestazioniPsu(req, corpo.on_screen, conn.created_by, userId);
      // I saldi aggiornati sono utili quando il titolare attende sullo schermo.
      // Le sincronizzazioni automatiche non consumano una richiesta extra per i saldi.
      if (scheduled || Object.keys(psuHeaders).length) {
        const saldi = await distyra(`/v1/connect/connections/${conn.provider_connection_id}/accounts`, { headers: psuHeaders }) as { accounts?: Record<string, unknown>[] };
        for (const a of saldi.accounts ?? []) {
          const riga = contoDistyra(a, companyId, conn.id);
          if (!perConto.has(riga.external_account_id)) continue;
          const { company_id: _company, connection_id: _connection, external_account_id: _external, ...campi } = riga;
          const { error } = await admin.from("bank_accounts").update(campi).eq("company_id", companyId).eq("id", perConto.get(riga.external_account_id)!);
          if (error) throw new Error("Impossibile aggiornare i saldi bancari");
        }
      }

      // Il cursore avanza solo dopo l'ultima pagina di tutte le finestre.
      // Una pagina recente già scritta non prova che lo storico sia completo.
      const inizioGiro = new Date().toISOString().slice(0, 10);
      const ultimeDate = (conti ?? []).map(c => c.distyra_completa_al as string | null);
      const ultimoGiorno = ultimeDate.every(Boolean) ? ultimeDate.sort()[0] : null;
      const finoA = new Map<string, string>();
      const giorno = (d: string, delta: number) =>
        new Date(new Date(d).getTime() + delta * 86400000).toISOString().slice(0, 10);

      /**
       * Scarica una finestra e salva.
       *
       * `arricchisci` costa: con la chiave di produzione OGNI movimento restituito con
       * enrich=true conta sul tetto mensile, anche se lo avevamo gia' arricchito prima.
       * Per questo le finestre sono due e non si sovrappongono nell'arricchimento:
       * i giorni nuovi si arricchiscono una volta sola, il recupero dei ritardatari
       * si scarica grezzo, conservando i dati di arricchimento già presenti.
       */
      const scarica = async (par: Record<string, string>, arricchisci: boolean) => {
        const q = new URLSearchParams({ ...par, resumable: "true" });
        if (arricchisci) q.set("enrich", "true");
        let continuazione: string | null = null, n = 0;
        const tokenVisti = new Set<string>();
        do {
          // Il token incorpora i parametri iniziali. Ripeterli nella pagina
          // successiva fa rifiutare la ripresa con invalid_continuation.
          const pagina = continuazione ? new URLSearchParams({ continuation: continuazione }) : q;
          const r = await distyra(`/v1/connect/connections/${conn.provider_connection_id}/transactions?${pagina}`, { headers: psuHeaders }) as
            { transactions?: Record<string, any>[]; complete?: boolean; continuation?: string | null };
          if (!Array.isArray(r.transactions)) throw new Error("Pagina bancaria priva dei movimenti.");
          const righe = r.transactions
            .map((t) => {
              if (!String(t.account_id ?? "").trim()) throw new Error("Movimento senza conto di origine.");
              const accId = perConto.get(String(t.account_id));
              return accId ? mappaMovimento(t, companyId, accId) : null;
            })
            .filter((x): x is ReturnType<typeof mappaMovimento> => !!x && !!x.external_transaction_id);
          // Due righe con la stessa chiave nello stesso upsert fanno fallire tutto
          // («cannot affect row a second time»): si tiene l'ultima.
          const movimenti = new Map<string, ReturnType<typeof mappaMovimento>>();
          for (const row of righe) {
            const precedente = movimenti.get(row.external_transaction_id);
            if (precedente?.status === "booked") {
              if (row.status !== "booked") continue;
              if (precedente.amount !== row.amount || precedente.currency !== row.currency)
                throw new Error("Riferimento duplicato con valori bancari incompatibili.");
            }
            movimenti.set(row.external_transaction_id, row);
          }
          if (movimenti.size) {
            const uniche: ReturnType<typeof mappaMovimento>[] = [];
            const paginaUnica = [...movimenti.values()];
            for (let offset=0; offset<paginaUnica.length; offset+=40) {
              const batch=paginaUnica.slice(offset,offset+40);
              const {data:stored,error}=await admin.from("bank_transactions")
                .select("external_transaction_id,metadata,status,amount,currency").eq("company_id",companyId)
                .in("external_transaction_id",batch.map(x=>x.external_transaction_id));
              if(error) throw new Error("Impossibile verificare i movimenti già importati");
              const esistenti=new Map((stored??[]).map(x=>[x.external_transaction_id,x]));
              for(const row of batch) {
                const data = String(row.booking_date ?? "").slice(0, 10);
                if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || !Number.isFinite(Date.parse(data)) ||
                    new Date(data).toISOString().slice(0,10)!==data || !Number.isFinite(row.amount))
                  throw new Error("Movimento con data o importo non valido.");
                const old = esistenti.get(row.external_transaction_id);
                if (old?.status === "booked") {
                  if (row.status !== "booked") continue;
                  if (Number(old.amount)!==row.amount || old.currency!==row.currency)
                    throw new Error("Verifica il riferimento del movimento già contabilizzato.");
                }
                if (!row.metadata.enrichment && old?.metadata?.enrichment)
                  row.metadata={...row.metadata,enrichment:old.metadata.enrichment};
                uniche.push(row);
                if (data <= inizioGiro && data > (finoA.get(row.account_id) ?? ""))
                  finoA.set(row.account_id, data);
              }
            }
            if (uniche.length) {
            const { error } = await admin.from("bank_transactions").upsert(uniche, {
              onConflict: "company_id,external_transaction_id",
              ignoreDuplicates: false,
            });
            if (error) throw new Error(`Movimenti non salvati: ${error.message}`);
            n += uniche.length;
            }
          }
          if(r.complete===false&&!r.continuation) throw new Error("La banca ha restituito uno storico incompleto senza punto di ripresa.");
          if (r.complete === true && r.continuation) throw new Error("Fine pagina bancaria incoerente.");
          continuazione = r.continuation || null;
          if (continuazione && tokenVisti.has(continuazione)) throw new Error("Pagina bancaria ripetuta.");
          if (continuazione) tokenVisti.add(continuazione);
        } while (continuazione && tokenVisti.size < 200);
        if(continuazione) throw new Error("Importazione parziale: la banca richiede ulteriori pagine. Riprova al prossimo aggiornamento.");
        return n;
      };

      /**
       * Il primo scarico chiede tutto lo storico. Alcune banche non ce la fanno:
       * il 12/12/2026 Banca Popolare dell'Alto Adige ha risposto `upstream_error`
       * (502) a `history=all` per una settimana, su un conto il cui SALDO arrivava
       * regolarmente. Siccome senza movimenti il cursore non avanza, il giro dopo e'
       * di nuovo un «primo scarico»: la richiesta che fallisce era sempre la stessa e
       * il conto non avrebbe mai visto un movimento. Quindi si ripiega su finestre
       * piu' corte, e si tiene l'errore del primo tentativo per il registro.
       */
      const primoScarico = async (arricchisciSePossibile: boolean) => {
        const tentativi: Array<{ par: Record<string, string>; arricchisci: boolean }> = [
          { par: { history: "all" }, arricchisci: arricchisciSePossibile },
          { par: { date_from: giorno(inizioGiro, -90) }, arricchisci: arricchisciSePossibile },
          { par: { date_from: giorno(inizioGiro, -30) }, arricchisci: false },
        ];
        let primoErrore: unknown = null;
        for (const t of tentativi) {
          try { return await scarica(t.par, t.arricchisci); }
          catch (e) {
            if (!erroreDaRiprovare(e)) throw e;
            primoErrore ??= e;
            console.error("[bank-distyra] primo scarico rifiutato", { par: t.par, messaggio: e instanceof Error ? e.message : String(e) });
          }
        }
        throw primoErrore;
      };

      let scritti = 0;
      if (scheduled) {
        // Two scheduled rounds fit the four automatic reads: one balances call
        // and one transaction window per round (pagination remains provider-controlled).
        scritti = ultimoGiorno
          ? await scarica({ date_from: giorno(ultimoGiorno, -GIORNI_DI_SICUREZZA) }, false)
          : await primoScarico(false);
      } else if (!ultimoGiorno) {
        // Primo scarico: tutto lo storico che la banca concede. Distyra arricchisce da se'
        // solo gli ultimi 90 giorni se non si chiede `enrich_history=all`, quindi il tetto
        // mensile non se ne va in una volta su anni di movimenti.
        scritti = await primoScarico(true);
      } else {
        // I giorni nuovi, arricchiti una volta sola.
        scritti = await scarica({ date_from: giorno(ultimoGiorno, 1) }, true);
        // I ritardatari: le banche registrano in ritardo, quindi si ripassa la finestra
        // già vista, aggiornando anche il passaggio da pendente a contabilizzato.
        scritti += await scarica(
          { date_from: giorno(ultimoGiorno, -GIORNI_DI_SICUREZZA), date_to: ultimoGiorno },
          false,
        );
      }

      for (const c of conti ?? []) {
        const data = finoA.get(c.id);
        if (!data || (c.distyra_completa_al && data <= c.distyra_completa_al)) continue;
        const { error } = await admin.from("bank_accounts").update({ distyra_completa_al: data })
          .eq("company_id", companyId).eq("connection_id", conn.id).eq("id", c.id);
        if (error) throw new Error("Movimenti salvati, punto di ripresa non aggiornato.");
      }
      const {error:syncError}=await admin.from("bank_connections").update({ last_sync_at: new Date().toISOString(), error_message:null }).eq("id", conn.id).eq("company_id",companyId);
      if(syncError) throw new Error("Movimenti salvati, ma aggiornamento dello stato non riuscito");
      if (registroSync) {
        // `empty` non e' un errore, ma non e' nemmeno un successo da dimenticare: e' un
        // giro andato a buon fine che non ha portato niente, ed e' quello che il canarino
        // guarda per dire «collegato da giorni e ancora zero movimenti».
        const { count } = await admin.from("bank_transactions").select("id", { count: "exact", head: true })
          .eq("company_id", companyId).in("account_id", [...perConto.values()]);
        await admin.from("bank_sync_logs").update({
          status: scritti > 0 || (count ?? 0) > 0 ? "success" : "empty",
          transactions_fetched: scritti, accounts_synced: perConto.size,
          completed_at: new Date().toISOString(),
        }).eq("id", registroSync);
        registroSync = null;
      }
      if(scheduledRun) {
        const {error}=await admin.from("bank_sync_runs").update({status:"completed",movements:scritti,finished_at:new Date().toISOString()}).eq("id",scheduledRun);
        if(error) throw new Error("Impossibile salvare l'esito della sincronizzazione");
      }
      return jsonResponse({ ok: true, movimenti: scritti }, 200, corsH);
    }

    // ── 4. Staccare la banca ─────────────────────────────────────────────────
    // Serve davvero: ogni connessione viva costa, quindi chi collega deve poter chiudere.
    if (azione === "disconnect") {
      const { data: conn } = await admin.from("bank_connections")
        .select("id, provider_connection_id").eq("company_id", companyId)
        .eq("id", String(corpo.connection_id ?? "")).eq("provider_slug",PROVIDER).maybeSingle();
      if (!conn) return errorResponse("Collegamento non trovato", 404, corsH);
      if (conn.provider_connection_id) {
        // Se Distyra l'ha gia' chiusa per conto suo va bene lo stesso: quello che conta
        // e' che da qui in poi non risulti piu' attiva.
        try { await distyra(`/v1/connect/connections/${conn.provider_connection_id}`, { method: "DELETE" }); }
        catch (e) { if(!(e instanceof DistyraError && [404,410].includes(e.status))) throw e; }
      }
      const {error:disconnectError}=await admin.from("bank_connections")
        .update({ status: "disconnected", error_message: null }).eq("id", conn.id).eq("company_id",companyId);
      if(disconnectError) throw new Error("Consenso chiuso ma stato locale non aggiornato: riprova la disconnessione.");
      const {error:accountError}=await admin.from("bank_accounts").update({ is_active: false }).eq("connection_id", conn.id).eq("company_id",companyId);
      if(accountError) throw new Error("Consenso chiuso ma conti locali non aggiornati: riprova la disconnessione.");
      const {data:closedAccounts,error:closedReadError}=await admin.from("bank_accounts").select("id").eq("connection_id",conn.id).eq("company_id",companyId);
      if(closedReadError) throw new Error("Consenso chiuso: riprova per aggiornare la selezione dei conti.");
      if(closedAccounts?.length) {
        const {error}=await admin.from("bank_account_choices").delete().eq("company_id",companyId).in("account_id",closedAccounts.map(a=>a.id));
        if(error) throw new Error("Consenso chiuso: riprova per liberare i posti dei conti selezionati.");
      }
      return jsonResponse({ ok: true }, 200, corsH);
    }

    return errorResponse("Azione sconosciuta: usa start-link, finalize, sync o disconnect", 400, corsH);
  } catch (e) {
    const message = e instanceof Error ? e.message : "Aggiornamento non riuscito";
    if(scheduledRun) {
      await admin.from("bank_sync_runs").update({status:"failed",error_message:message.slice(0,500),finished_at:new Date().toISOString()}).eq("id",scheduledRun);
    }
    // Il guasto resta scritto anche quando il giro l'ha chiesto una persona: e' il
    // messaggio che la scheda Banche e la Tesoreria mostrano al titolare, e senza
    // il quale l'unico segno del guasto era un toast che spariva.
    if (registroSync) {
      const dettaglio = e instanceof DistyraError && e.dettaglio ? `${message} — ${e.code}: ${e.dettaglio}` : message;
      await admin.from("bank_sync_logs").update({
        status: "error", error_message: dettaglio.slice(0, 1000), completed_at: new Date().toISOString(),
      }).eq("id", registroSync);
    }
    const connessioneInErrore = scheduledConnection ?? registroConnessione;
    if (connessioneInErrore) {
      const q = admin.from("bank_connections").update({ error_message: message.slice(0, 500) }).eq("id", connessioneInErrore);
      await (registroAzienda ? q.eq("company_id", registroAzienda) : q);
    }
    // requireAuth e requireCompanyAccess rispondono lanciando una Response gia' pronta.
    if (e instanceof Response) return e;
    if (e instanceof DistyraError) {
      console.error("[bank-distyra]", { code: e.code, status: e.status, dettaglio: e.dettaglio });
      return jsonResponse({ error: e.message, code: e.code, retry_after_seconds: e.retryAfter, resets_at: e.resetsAt }, e.status, corsH);
    }
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.startsWith("Non autorizzato")) return errorResponse("Accesso negato ai collegamenti bancari", 403, corsH);
    console.error("[bank-distyra]", msg);
    return errorResponse(msg, 500, getCorsHeaders(req));
  }
});
