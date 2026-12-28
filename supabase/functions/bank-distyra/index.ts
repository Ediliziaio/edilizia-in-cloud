import { planBlock } from "../_shared/freePlan.ts";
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
import { contoDistyra, DistyraError, erroreDaRiprovare, erroreDistyra, improntaMovimento, intestazioniPsu } from "../_shared/distyra.ts";
import { arricchisciMaiArricchiti, avvisaQuotaDistyra } from "../_shared/distyraArricchimento.ts";
import { abbinaRiemessi, GIORNI_RIEMISSIONE, puoEssereRiemesso, type MovimentoSalvato } from "../_shared/distyraRiemessi.ts";
import { notificaInterna } from "../_shared/notificaInterna.ts";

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

// Il link può essere usato più volte. Un tentativo recente non deve nascondere un consenso attivo.
async function cercaConsenso(rif: string, id?: string | null, renewal?: { requested_at:string; expected_id?:string|null; bank_id:string|null; bank_name:string }) {
  const filtro = new URLSearchParams({ external_ref: rif });
  let nome: string | null = null;
  let stato: string | null = null;
  for (let pagina=0; pagina<10; pagina++) {
    const elenco = await distyra("/v1/connect/connections?" + filtro);
    if (!Array.isArray(elenco.connections)) throw new Error("Elenco dei consensi non disponibile.");
    for (const voce of elenco.connections) {
      if (voce?.external_ref !== rif || !["active","pending","expired","revoked","error"].includes(voce.status)
        || typeof voce.id !== "string" || !/^[a-zA-Z0-9_-]+$/.test(voce.id)) {
        throw new Error("Il servizio non ha confermato il riferimento del collegamento.");
      }
    }
    const recente = elenco.connections.find((c: Record<string,unknown>) => c.external_ref === rif && (!id || id === c.id));
    nome ??= testo(recente?.aspsp_name);
    // Un tentativo ancora aperto vince su uno già respinto con lo stesso riferimento.
    for (const c of elenco.connections as Record<string,unknown>[]) {
      if (id && id !== c.id) continue;
      if (stato === null || c.status === "pending") stato = String(c.status);
    }
    const attiva = elenco.connections.find((c: Record<string,unknown>) =>
      c.external_ref === rif && c.status === "active" && (!id || id === c.id)
      && (!renewal || ((renewal.expected_id ? c.id===renewal.expected_id : Date.parse(String(c.created_at)) >= Date.parse(renewal.requested_at))
        && (renewal.bank_id ? c.bank_id === renewal.bank_id : c.aspsp_name === renewal.bank_name))));
    if (attiva) return { attiva, nome, stato: "active" };
    if (!elenco.next_cursor) return { attiva: null, nome, stato };
    filtro.set("cursor", String(elenco.next_cursor));
  }
  throw new Error("Verifica incompleta. Riprova fra poco.");
}

/**
 * Perché la banca non è collegata, detto a chi deve rimediare (28/12/2026).
 *
 * Prima un consenso respinto, revocato o scaduto rispondeva «Conferma non ancora ricevuta»,
 * come uno in attesa: chi collegava la banca aspettava una conferma che non poteva arrivare,
 * toglieva il tentativo e del motivo non restava traccia.
 */
function motivoNonCollegata(stato: string | null, nome: string | null, giaCollegata: boolean): string | null {
  const banca = nome ?? "La banca";
  const rimedio = giaCollegata
    ? "I movimenti già importati restano salvati: usa «Rinnova consenso»."
    : "Nessun conto e nessun movimento di questa banca è entrato nel gestionale: rimuovi questo tentativo e usa di nuovo «Collega conto».";
  if (stato === "error") return `${banca}: l'autorizzazione non è andata a buon fine. ${rimedio}`;
  if (stato === "revoked") return `${banca}: l'autorizzazione è stata annullata. ${rimedio}`;
  if (stato === "expired") return `${banca}: l'autorizzazione è scaduta. ${rimedio}`;
  return null;
}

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
/**
 * Il riferimento della banca, reso unico per conto: vedi il commento nell'upsert.
 * `null` se la banca non ne dà uno: alcune non lo mandano mai. `transaction_id` non vale come
 * riferimento, perché cambia da una lettura all'altra e a ogni giro raddoppierebbe i movimenti.
 */
function rifMovimento(t: Record<string, any>, accountId: string) {
  const rif = [t.entry_reference, t.id_source === "transaction_id" ? null : t.id]
    .map(v => typeof v === "string" || Number.isSafeInteger(v) ? String(v).trim() : "")
    .find(Boolean);
  if (!rif) return null;
  const key = accountId + ":" + rif;
  // Evita anche la duplicazione delle chiavi troncate da versioni precedenti.
  if (key.length > 200) throw new Error("Riferimento bancario troppo lungo. Verificare lo storico prima di riprovare.");
  return key;
}

function mappaMovimento(t: Record<string, any>, companyId: string, accountId: string, riferimento: string) {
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
    external_transaction_id: riferimento,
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
    // Nei metadati resta tutta la riga; `enrichment` lo aggiunge dopo distyraArricchimento.ts.
    metadata: t,
    synced_at: new Date().toISOString(),
  };
}

// Mai abbinare i conti per intestatario, nome o IBAN mascherato.
function identitaConti(accounts: Record<string, unknown>[]) {
  const ids: Record<string,string> = Object.create(null);
  if (!accounts.length) return null;
  for (const a of accounts) {
    const key = testo(a.account_key), id = testo(a.account_id);
    if (!key || !id || ids[key] || !["iban","bank_identifier"].includes(String(a.account_key_basis))) return null;
    ids[key] = id;
  }
  return new Set(Object.values(ids)).size === accounts.length ? ids : null;
}

async function elencoConti(id:string) {
  const result = await distyra(`/v1/connect/connections/${id}/accounts?balances=false&allow_stored=true`);
  if (!Array.isArray(result.accounts)) throw new Error("Elenco dei conti non disponibile.");
  return result.accounts;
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
  /** Una sola sincronizzazione alla volta per banca, manuale o automatica. */
  let blocco: { chiave: string; token: string } | null = null;
  try {
    const corpo = await req.json().catch(() => ({})) as Record<string, any>;
    const azione = String(corpo.action ?? "");
    const companyId = String(corpo.company_id ?? "");
    if (!companyId) return errorResponse("company_id richiesto", 400, corsH);
    const scheduled = azione === "sync-scheduled";
    let userId = "";
    if (scheduled) {
      if (!cronSecretValido(req)) return errorResponse("Accesso interno negato", 401, corsH);
      if (await planBlock(admin, companyId, "bank_psd2")) return errorResponse("Piano non abilitato", 403, corsH);
      const { data: run, error } = await admin.from("bank_sync_runs").update({status:"running",started_at:new Date().toISOString()})
        .eq("id",String(corpo.run_id ?? "")).eq("company_id",companyId).eq("connection_id",String(corpo.connection_id ?? "")).eq("status","queued").select("id").maybeSingle();
      if(error) throw new Error("Impossibile prendere in carico la sincronizzazione");
      if(!run) return jsonResponse({ok:true,skipped:true},200,corsH);
      scheduledRun=run.id; scheduledConnection=String(corpo.connection_id);
      const {data:settings,error:settingsError}=await admin.from("bank_sync_settings").select("automatic_sync").eq("company_id",companyId).maybeSingle();
      // Senza riga vale la regola di bank_sync_automatico: automatico per tutti, salvo chi l'ha spento.
      if(settingsError || settings?.automatic_sync===false) throw new Error("Aggiornamento automatico non abilitato");
    } else {
    const auth = await requireAuth(req, corsH);
    userId = auth.userId;
    const supabaseAdmin = auth.supabaseAdmin;
    await requireCompanyAccess(supabaseAdmin, userId, companyId, corsH);
    if (!["disconnect", "status"].includes(azione) && await planBlock(admin, companyId, "bank_psd2")) return errorResponse("Piano non abilitato", 403, corsH);
    await verificaPermessoAzienda(supabaseAdmin, userId, companyId, ["can_view_tesoreria"], "consultare i movimenti bancari");
    if (azione !== "sync") {
      await verificaPermessoAzienda(supabaseAdmin, userId, companyId, ["can_edit_settings_integrations"], "modificare i collegamenti bancari");
      await verificaPermessoAzienda(supabaseAdmin, userId, companyId, ["can_view_bank_balances"], "autorizzare i conti bancari");
    }


    }

    // ── 1. Il link che il cliente apre per scegliere la banca ────────────────
    if (azione === "start-link") {
      const recent = await admin.from("bank_connections").select("id")
        .eq("company_id",companyId).eq("created_by",userId).eq("provider_slug",PROVIDER)
        .eq("status","pending").gt("created_at",new Date(Date.now()-60000).toISOString()).limit(1);
      if (recent.error) throw new Error("Impossibile controllare i tentativi in corso.");
      if (recent.data?.length) return errorResponse("Collegamento già avviato. Usa Verifica collegamento oppure attendi un minuto prima di riprovare.",409,corsH);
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
        expires_at: null, created_by: userId,
      }).select("id").single();
      if (error) return errorResponse(`Collegamento non salvato: ${error.message}`, 500, corsH);
      return jsonResponse({ ok: true, url: link.url, connection_id: riga.id }, 200, corsH);
    }

    // ── 2. Dopo la banca: quali conti ha scelto ──────────────────────────────
    if (azione === "finalize" || azione === "renew") {
      // Si arriva col nostro riferimento (`state`, quello messo nell'URL di ritorno)
      // oppure con l'id della riga, se l'app lo ha gia' in mano.
      let q = admin.from("bank_connections").select("id, auth_state, provider_connection_id, provider_slug, status").eq("company_id", companyId).eq("provider_slug", PROVIDER).neq("status","disconnected");
      q = corpo.state ? q.eq("auth_state", String(corpo.state)) : q.eq("id", String(corpo.connection_id ?? ""));
      const { data: conn, error: connectionError } = await q.maybeSingle();
      if (connectionError) throw new Error("Impossibile leggere il collegamento bancario");
      if (!conn) return errorResponse("Collegamento non trovato", 404, corsH);

      if (!conn.auth_state) return errorResponse("Riferimento bancario mancante", 409, corsH);
      // Mai registrare URL, riferimenti del provider, nomi o dati dei conti.
      const trace = (stage: string) => {
        if (azione !== "finalize") return;
        console.info(JSON.stringify({event:"distyra_finalize",stage,connection_id:conn.id,
          source:["redirect","session"].includes(corpo.return_source) ? corpo.return_source : "manual",
          attempt:[1,2,3,4].includes(corpo.attempt) ? corpo.attempt : 1}));
      };
      trace("started");
      const old = conn.provider_connection_id;
      const scope = {company_id:companyId, connection_id:conn.id, provider_id:old};
      const {data: previous,error: readError} = old ? await admin.from("distyra_renewals")
        .select("requested_at,expected_id,bank_id,bank_name,account_ids").eq("company_id",companyId)
        .eq("connection_id",conn.id).eq("provider_id",old).maybeSingle() : {data:null,error:null};
      if (readError) throw new Error("Impossibile verificare il rinnovo.");
      if (azione === "renew") {
        if (!old || !/^[a-zA-Z0-9_-]+$/.test(old) || !["linked","expired","error"].includes(conn.status))
          return errorResponse("Collegamento non rinnovabile.",409,corsH);
        if (previous?.requested_at && Date.now()-Date.parse(previous.requested_at)<60000)
          return errorResponse("Rinnovo già avviato. Controlla il collegamento prima di riprovare.",409,corsH);
        const info = await distyra("/v1/connect/connections/"+old);
        if (info.id!==old || info.external_ref!==conn.auth_state || info.mode!=="end_user" ||
            !testo(info.aspsp_name) || !testo(info.country) || !["business","personal"].includes(String(info.psu_type)))
          return errorResponse("Identità della banca non confermata.",409,corsH);
        let ids = previous?.account_ids;
        if (!ids && info.status==="active") ids = identitaConti(await elencoConti(old));
        const local = await admin.from("bank_accounts").select("external_account_id").eq("connection_id",conn.id).eq("company_id",companyId);
        if (local.error || !ids || !local.data?.length || local.data.length!==Object.keys(ids).length ||
            local.data.some(a=>!Object.values(ids).includes(a.external_account_id)))
          return errorResponse("Impossibile riconoscere con certezza i vecchi conti. Contatta l’assistenza prima di ricollegare la banca. Lo storico è invariato.",409,corsH);
        const start = new Date().toISOString();
        const payload = {
          external_ref:conn.auth_state, mode:"end_user", country:String(info.country), psu_type:String(info.psu_type),
          return_url:ritornoCon(conn.auth_state)+"&tab=conti&renew=1",
        };
        let url:string|null=null, expected:string|null=null;
        // Attivare lato server solo dopo l'approvazione della schermata v1.
        if (corpo.screen==="v1" && Deno.env.get("DISTYRA_DIRECT_RENEWAL")==="v1" && testo(info.bank_id)) {
          const filters = new URLSearchParams({country:payload.country,psu_type:payload.psu_type});
          const list = await distyra("/v1/connect/aspsps?"+filters);
          if (Array.isArray(list.aspsps) && list.aspsps.some(b=>b.bank_id===info.bank_id && b.country===payload.country)) {
            try {
              const direct = await distyra("/v1/connect/connections",{method:"POST",
                body:JSON.stringify({...payload,bank_id:info.bank_id})});
              expected=testo(direct.connection_id);
              url=testo(direct.authorization_url);
              if (!expected || expected===old || !url) throw new Error("La banca non ha restituito un rinnovo valido.");
              const link=new URL(url);
              if (link.protocol!=="https:" || link.username || link.password || link.port ||
                  !/(^|\.)(distyra|enablebanking)\.com$/.test(link.hostname))
                throw new Error("Indirizzo di autorizzazione non riconosciuto. Contatta l’assistenza.");
            } catch (e) {
              // Solo un rifiuto esplicito, senza connessione creata, permette il ripiego.
              if (!(e instanceof DistyraError && e.status===403 && e.code==="connect_screen_approval_required")) throw e;
            }
          }
        }
        if (!expected) {
          const hosted = await distyra("/v1/connect/hosted-link",{method:"POST",
            body:JSON.stringify({...payload,brand_name:"Edilizia in Cloud"})});
          url=testo(hosted.url);
        }
        if (!url) throw new Error("Indirizzo di rinnovo non disponibile.");
        const saved = await admin.from("distyra_renewals").upsert({...scope,account_ids:ids,
          bank_id:testo(info.bank_id),bank_name:testo(info.aspsp_name),requested_at:start,expected_id:expected},
          {onConflict:"company_id,connection_id,provider_id"});
        if (saved.error) throw new Error("Impossibile avviare il rinnovo.");
        return jsonResponse({ok:true,url,direct:!!expected,connection_id:conn.id},200,corsH);
      }
      if (previous?.requested_at) {
        const {attiva: next} = await cercaConsenso(conn.auth_state,null,previous);
        if (next && next.id!==old) {
          const ids = identitaConti(await elencoConti(next.id));
          const keys = Object.keys(previous.account_ids);
          if (!ids || keys.length!==Object.keys(ids).length || !keys.every(key=>ids[key]))
            return errorResponse("I conti autorizzati non coincidono con quelli precedenti. Verifica la selezione con l’assistenza. Storico invariato.",409,corsH);
          const result = await admin.rpc("distyra_renew",{p_company:companyId,p_conn:conn.id,p_old:old,p_new:next.id,
            p_start:previous.requested_at,p_accounts:ids,p_expiry:testo(next.consent_expires_at)});
          if (result.error || !result.data) return errorResponse("Rinnovo non registrato. Aggiorna la pagina e verifica il collegamento.",409,corsH);
          return jsonResponse({ok:true,renewed:true,conti:result.data,connection_id:conn.id},200,corsH);
        }
        if (corpo.renewal===true || corpo.state) return jsonResponse({code:"consenso_in_attesa",
          error:"Rinnovo non confermato. Verifica di aver scelto la stessa banca e riprova con Aggiorna movimenti."},409,corsH);
      } else if (corpo.renewal===true) return errorResponse("Nessun rinnovo in corso. Controlla lo stato del collegamento.",409,corsH);
      const { attiva: mia, nome, stato } = await cercaConsenso(conn.auth_state, conn.provider_connection_id);
      trace(mia ? "provider_active" : nome ? "provider_not_active" : "no_named_match");
      if (!mia && nome) {
        const {error} = await admin.from("bank_connections").update({institution_name:nome})
          .eq("company_id",companyId).eq("id",conn.id).eq("status","pending").neq("institution_name",nome);
        if (error) throw new Error("Impossibile aggiornare il nome della banca.");
      }
      const motivo = mia ? null : motivoNonCollegata(stato, nome, !!conn.provider_connection_id);
      if (motivo) {
        // Resta scritto sulla riga: la scheda Banche lo mostra anche dopo che il messaggio è sparito.
        const {error} = await admin.from("bank_connections").update({error_message:motivo})
          .eq("company_id",companyId).eq("id",conn.id).neq("status","disconnected");
        if (error) throw new Error("Impossibile registrare l'esito della banca.");
        return jsonResponse({ code: "consenso_non_riuscito", error: motivo },409,corsH);
      }
      if (!mia) return jsonResponse({ code: "consenso_in_attesa", error: "Conferma non ancora ricevuta. Usa Verifica collegamento senza creare un altro tentativo." },409,corsH);

      // Prenota la riga prima di salvare i conti. Un tentativo archiviato nel frattempo non può riattivarsi.
      if (!conn.provider_connection_id) {
        const presa = await admin.from("bank_connections").update({ provider_connection_id: mia.id })
          .eq("company_id", companyId).eq("id",conn.id).eq("provider_slug",PROVIDER)
          .neq("status","disconnected").is("provider_connection_id",null).select("id").maybeSingle();
        if (presa.error) throw new Error("Impossibile registrare il consenso.");
        if (!presa.data) return errorResponse("Collegamento già modificato. Aggiorna la pagina.",409,corsH);
      }
      // Basta l'elenco già autorizzato: leggere i saldi qui consumava una delle
      // quattro richieste automatiche, anche quando il salvataggio poi falliva.
      const conti = {accounts:await elencoConti(mia.id)};
      if (!conti.accounts.length) return errorResponse("La banca non ha ancora reso disponibili i conti. Riprova fra poco senza ricollegare.",409,corsH);
      const identities = identitaConti(conti.accounts);
      if (identities && !previous) {
        const saved = await admin.from("distyra_renewals").upsert({...scope,provider_id:mia.id,account_ids:identities},
          {onConflict:"company_id,connection_id,provider_id"});
        if (saved.error) throw new Error("Impossibile salvare gli identificativi della banca.");
      }
      // Una nuova verifica non deve riattivare conti esclusi dall’utente.
      const existing = await admin.from("bank_accounts").select("external_account_id,is_active")
        .eq("company_id",companyId).eq("connection_id",conn.id);
      if (existing.error) throw new Error("Impossibile leggere la selezione dei conti.");
      const inactive = new Set(existing.data?.filter(a=>!a.is_active).map(a=>a.external_account_id));
      let quanti = 0;
      for (const a of conti.accounts) {
        const row = contoDistyra(a,companyId,conn.id);
        if (inactive.has(row.external_account_id)) row.is_active=false;
        const { error } = await admin.from("bank_accounts").upsert(row, { onConflict: "company_id,external_account_id" });
        if (error) throw new Error("Impossibile salvare i conti ricevuti dalla banca. Il consenso resta valido: riprova senza ricollegare.");
        quanti++;
      }
      const nomeBanca = testo(mia.aspsp_name);
      const { error: updateError } = await admin.from("bank_connections").update({
        status: quanti > 0 ? "linked" : "error",
        error_message: quanti > 0 ? null : "La banca non ha dato nessun conto",
        provider_connection_id: String(mia.id),
        expires_at: testo(mia.consent_expires_at),
        // institution_id e institution_name sono NOT NULL. Distyra non espone un codice
        // dell'istituto nell'elenco delle connessioni: si ricava dal nome, e se manca anche
        // quello restano i segnaposto.
        institution_id: nomeBanca ? `distyra:${nomeBanca.toLowerCase().replace(/[^a-z0-9]+/g, "-")}` : ISTITUTO_IGNOTO,
        institution_name: nomeBanca ?? "Banca collegata",
        institution_country: testo(mia.country), accounts_count: quanti,
      }).eq("id", conn.id).eq("company_id",companyId).eq("provider_connection_id",mia.id).neq("status","disconnected").select("id").single();
      if (updateError) throw new Error("Conti salvati, ma il collegamento non è stato aggiornato. Riprova senza ricollegare.");
      trace("accounts_saved");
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

      const { data: conti, error: accountsError } = await admin.from("bank_accounts")
        .select("id, external_account_id, distyra_completa_al").eq("connection_id", conn.id).eq("company_id", companyId).eq("is_active", true);
      if (accountsError) throw new Error("Impossibile leggere i conti collegati");
      const perConto = new Map((conti ?? []).map((c) => [c.external_account_id, c.id]));
      if (!perConto.size) { if(scheduled) throw new Error("Nessun conto selezionato per questa banca"); return errorResponse("Scegli prima i conti da utilizzare nella scheda Banche. Non serve creare un nuovo collegamento.", 409, corsH); }
      // Il blocco vale per tutta la banca: la lettura è una sola per tutti i suoi conti.
      const inizioLavoro = Date.now();
      const chiaveBlocco = `distyra:${conn.id}`;
      const presa = await admin.rpc("claim_saltedge_lock", { p_key: chiaveBlocco });
      if (presa.error) throw new Error("Impossibile controllare gli aggiornamenti in corso.");
      if (!presa.data) {
        if (!scheduled) return jsonResponse({ code: "aggiornamento_in_corso", error: "Un aggiornamento di questa banca è già in corso. Attendi qualche minuto e riprova." }, 409, corsH);
        await admin.from("bank_sync_runs").update({ status: "completed", movements: 0, error_message: "Saltata: aggiornamento già in corso", finished_at: new Date().toISOString() }).eq("id", scheduledRun!);
        return jsonResponse({ ok: true, skipped: true }, 200, corsH);
      }
      blocco = { chiave: chiaveBlocco, token: String(presa.data) };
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


      const psuHeaders = scheduled ? {} : intestazioniPsu(req, corpo.on_screen, conn.created_by, userId);
      // I saldi aggiornati sono utili quando il titolare attende sullo schermo.
      // Le sincronizzazioni automatiche non consumano una richiesta extra per i saldi.
      if (scheduled || Object.keys(psuHeaders).length) {
        const saldi = await distyra(`/v1/connect/connections/${conn.provider_connection_id}/accounts`, { headers: psuHeaders }) as { accounts?: Record<string, unknown>[] };
        for (const a of saldi.accounts ?? []) {
          const riga = contoDistyra(a, companyId, conn.id);
          if (!perConto.has(riga.external_account_id)) continue;
          const { company_id: _company, connection_id: _connection, external_account_id: _external, is_active: _enabled, ...campi } = riga;
          const { error } = await admin.from("bank_accounts").update(campi).eq("company_id", companyId).eq("id", perConto.get(riga.external_account_id)!);
          if (error) throw new Error("Impossibile aggiornare i saldi bancari");
        }
      }

      // `distyra_completa_al` è il giorno dell'ultima lettura completa del conto, non quello del suo
      // ultimo movimento: altrimenti un conto fermo trattiene indietro tutta la banca.
      const inizioGiro = new Date().toISOString().slice(0, 10);
      const ultimeDate = (conti ?? []).map(c => c.distyra_completa_al as string | null);
      const ultimoGiorno = ultimeDate.every(Boolean) ? ultimeDate.sort()[0] : null;
      const giorno = (d: string, delta: number) =>
        new Date(new Date(d).getTime() + delta * 86400000).toISOString().slice(0, 10);
      const idConti = [...perConto.values()];
      const { data: giaPresenti, error: storicoError } = await admin.from("bank_transactions")
        .select("id").eq("company_id", companyId).in("account_id", idConti).limit(1);
      if (storicoError) throw new Error("Impossibile verificare i movimenti già importati");
      const conStorico = !!giaPresenti?.length;
      let scaricati = 0, nuovi = 0;

      /**
       * Scarica una finestra e salva. SEMPRE con enrich=false, anche sulle pagine successive: se il
       * parametro manca decide l'impostazione del portale, e ogni riga riletta conta di nuovo sul tetto
       * mensile. L'arricchimento si chiede a parte, una volta per movimento.
       */
      const scarica = async (par: Record<string, string>) => {
        const q = new URLSearchParams({ ...par, resumable: "true", enrich: "false" });
        const chiaviViste = new Set<string>();
        // Righe nuove che somigliano a una già salvata: si decide a lettura finita.
        const sospesi = new Map<string, { row: ReturnType<typeof mappaMovimento>; candidati: MovimentoSalvato[] }>();
        const primaData = new Map<string, string>();
        let troncato = false;
        let continuazione: string | null = null, n = 0;
        const tokenVisti = new Set<string>();
        // Quante volte è già uscita la stessa impronta in questa lettura, su tutte le pagine.
        const ripetizioni = new Map<string, number>();
        do {
          // Il token incorpora finestra e conto: ripeterli fa rifiutare la ripresa. `enrich` invece
          // va rimandato su ogni pagina, lo chiede la documentazione.
          const pagina = continuazione ? new URLSearchParams({ continuation: continuazione, enrich: "false" }) : q;
          const r = await distyra(`/v1/connect/connections/${conn.provider_connection_id}/transactions?${pagina}`, { headers: psuHeaders }) as
            { transactions?: Record<string, any>[]; complete?: boolean; continuation?: string | null; truncated?: boolean };
          if (!Array.isArray(r.transactions)) throw new Error("Pagina bancaria priva dei movimenti.");
          // Il blocco dura 5 minuti: una lettura lunga lo rinnova a ogni pagina.
          const rinnovo = await admin.from("bank_saltedge_locks").update({ expires_at: new Date(Date.now() + 300000).toISOString() })
            .eq("key", blocco!.chiave).eq("token", blocco!.token).select("key");
          if (rinnovo.error || !rinnovo.data?.length) throw new Error("Aggiornamento interrotto: un altro è già in corso.");
          troncato ||= r.truncated === true;
          scaricati += r.transactions.length;
          const righe: ReturnType<typeof mappaMovimento>[] = [];
          for (const t of r.transactions) {
            if (!String(t.account_id ?? "").trim()) throw new Error("Movimento senza conto di origine.");
            const accId = perConto.get(String(t.account_id));
            if (!accId) continue;
            const rif = rifMovimento(t, accId);
            const riga = mappaMovimento(t, companyId, accId, rif ?? "");
            if (!rif) {
              // Finché non è contabilizzato può cambiare data e causale: senza riferimento
              // tornerebbe come un secondo movimento. Entra quando la banca lo contabilizza.
              if (riga.status !== "booked") continue;
              const impronta = await improntaMovimento(riga);
              // Due movimenti identici nello stesso giorno sono due movimenti veri: si numerano.
              // Una lettura parziale del giorno ne conta meno, mai di più: non crea doppioni.
              const volta = (ripetizioni.get(accId + impronta) ?? 0) + 1;
              ripetizioni.set(accId + impronta, volta);
              riga.external_transaction_id = `${accId}:imp:${impronta}:${volta}`;
            }
            righe.push(riga);
          }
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
              const mancanti=batch.filter(x=>!esistenti.has(x.external_transaction_id));
              let simili: MovimentoSalvato[]=[];
              const date=mancanti.map(x=>Date.parse(String(x.booking_date??""))).filter(Number.isFinite);
              if(conStorico && date.length) {
                const estremo=(ms:number,delta:number)=>new Date(ms+delta*86400000).toISOString().slice(0,10);
                const letti=await admin.from("bank_transactions")
                  .select("id,external_transaction_id,account_id,booking_date,amount,currency,status,description,creditor_name,debtor_name,metadata")
                  .eq("company_id",companyId).in("account_id",[...new Set(mancanti.map(x=>x.account_id))])
                  .in("amount",[...new Set(mancanti.map(x=>x.amount))])
                  .gte("booking_date",estremo(Math.min(...date),-GIORNI_RIEMISSIONE)).lte("booking_date",estremo(Math.max(...date),GIORNI_RIEMISSIONE));
                if(letti.error) throw new Error("Impossibile verificare i movimenti già importati");
                simili=(letti.data??[]) as MovimentoSalvato[];
              }
              for(const row of batch) {
                const data = String(row.booking_date ?? "").slice(0, 10);
                if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || !Number.isFinite(Date.parse(data)) ||
                    new Date(data).toISOString().slice(0,10)!==data || !Number.isFinite(row.amount))
                  throw new Error("Movimento con data o importo non valido.");
                chiaviViste.add(row.external_transaction_id);
                const old = esistenti.get(row.external_transaction_id) ?? sospesi.get(row.external_transaction_id)?.row;
                if (old?.status === "booked") {
                  if (row.status !== "booked") continue;
                  if (Number(old.amount)!==row.amount || old.currency!==row.currency)
                    throw new Error("Verifica il riferimento del movimento già contabilizzato.");
                }
                if (!row.metadata.enrichment && old?.metadata?.enrichment)
                  row.metadata={...row.metadata,enrichment:old.metadata.enrichment};
                const prima = primaData.get(row.account_id);
                if (!prima || data < prima) primaData.set(row.account_id, data);
                if (!esistenti.has(row.external_transaction_id)) {
                  const candidati = simili.filter(x => puoEssereRiemesso(x, row));
                  if (candidati.length) { sospesi.set(row.external_transaction_id, { row, candidati }); continue; }
                  nuovi++;
                }
                uniche.push(row);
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
        if (troncato) throw new DistyraError(502, "history_truncated", "La banca ha restituito solo una parte dei movimenti. Quelli ricevuti sono salvati: riprova più tardi.");
        // Solo ora si sa quali movimenti salvati non sono tornati: quelli hanno cambiato riferimento
        // (contabilizzati, o corretti dalla banca) e si aggiornano sul posto, con riconciliazioni e note.
        const inFinestra = (c: MovimentoSalvato) => String(c.booking_date).slice(0, 10) >= (par.date_from ?? primaData.get(c.account_id) ?? "9999");
        for (const { row, precedente } of abbinaRiemessi([...sospesi.values()], c => !chiaviViste.has(c.external_transaction_id) && inFinestra(c))) {
          if (precedente) {
            const arricchimento = precedente.metadata?.enrichment;
            const { data: aggiornata, error } = await admin.from("bank_transactions")
              .update(arricchimento ? { ...row, metadata: { ...row.metadata, enrichment: arricchimento } } : row)
              .eq("company_id", companyId).eq("id", precedente.id).eq("external_transaction_id", precedente.external_transaction_id).select("id");
            if (error || !aggiornata?.length) throw new Error("Movimento contabilizzato non aggiornato.");
          } else {
            const { error } = await admin.from("bank_transactions").upsert([row], { onConflict: "company_id,external_transaction_id", ignoreDuplicates: false });
            if (error) throw new Error(`Movimenti non salvati: ${error.message}`);
            nuovi++;
          }
          n++;
        }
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
      const primoScarico = async () => {
        const tentativi: Record<string, string>[] = [
          { history: "all" }, { date_from: giorno(inizioGiro, -90) }, { date_from: giorno(inizioGiro, -30) },
        ];
        let primoErrore: unknown = null;
        for (const par of tentativi) {
          try { return await scarica(par); }
          catch (e) {
            if (!erroreDaRiprovare(e)) throw e;
            primoErrore ??= e;
            console.error("[bank-distyra] primo scarico rifiutato", { par, messaggio: e instanceof Error ? e.message : String(e) });
          }
        }
        throw primoErrore;
      };

      // Una lettura sola, uguale per il giro automatico e per il pulsante: lo storico la prima volta,
      // poi dall'ultima lettura riuscita. I giorni ripassati recuperano i movimenti registrati in
      // ritardo e il passaggio da «in attesa» a contabilizzato; senza arricchimento non costano.
      const scritti = ultimoGiorno
        ? await scarica({ date_from: giorno(ultimoGiorno, -GIORNI_DI_SICUREZZA) })
        : await primoScarico();

      // Si arriva qui solo a lettura completa. Un primo scarico senza nemmeno una riga non prova
      // niente: lo storico si richiede al prossimo aggiornamento.
      if (ultimoGiorno || scaricati > 0) for (const c of conti ?? []) {
        if (c.distyra_completa_al && inizioGiro <= c.distyra_completa_al) continue;
        const { error } = await admin.from("bank_accounts").update({ distyra_completa_al: inizioGiro })
          .eq("company_id", companyId).eq("connection_id", conn.id).eq("id", c.id);
        if (error) throw new Error("Movimenti salvati, punto di ripresa non aggiornato.");
      }
      const {error:syncError}=await admin.from("bank_connections").update({ last_sync_at: new Date().toISOString(), error_message:null }).eq("id", conn.id).eq("company_id",companyId);
      if(syncError) throw new Error("Movimenti salvati, ma aggiornamento dello stato non riuscito");
      // I movimenti sono al sicuro: se l'arricchimento non riesce la sincronizzazione resta valida, e
      // quelli rimasti indietro passano al prossimo giro.
      let arricchiti = 0;
      try {
        const esito = await arricchisciMaiArricchiti({ admin, chiama: distyra, companyId, connectionId: conn.id, logId: registroSync, entro: inizioLavoro + 60000 });
        arricchiti = esito.arricchiti;
        await avvisaQuotaDistyra(esito.usati, avviso => notificaInterna(admin, avviso));
      } catch (e) {
        console.error("[bank-distyra] arricchimento rimandato", e instanceof Error ? e.message : String(e));
      }
      if (registroSync) {
        // Solo una lettura riuscita e senza righe conferma l'assenza di storico.
        let vuoto = false;
        if (scritti === 0) {
          const { data: storico, error } = await admin.from("bank_transactions")
            .select("id").eq("company_id", companyId).in("account_id", idConti).limit(1);
          vuoto = !error && storico?.length === 0;
        }
        await admin.from("bank_sync_logs").update({
          status: vuoto ? "empty" : "success",
          transactions_fetched: scritti, accounts_synced: perConto.size,
          movimenti_scaricati: scaricati, movimenti_nuovi: nuovi, movimenti_arricchiti: arricchiti,
          completed_at: new Date().toISOString(),
        }).eq("id", registroSync);
        registroSync = null;
      }
      if(scheduledRun) {
        const {error}=await admin.from("bank_sync_runs").update({status:"completed",movements:scritti,finished_at:new Date().toISOString()}).eq("id",scheduledRun);
        if(error) throw new Error("Impossibile salvare l'esito della sincronizzazione");
      }
      return jsonResponse({ ok: true, movimenti: scritti, nuovi, arricchiti }, 200, corsH);
    }

    // ── 4. Staccare la banca ─────────────────────────────────────────────────
    // Serve davvero: ogni connessione viva costa, quindi chi collega deve poter chiudere.
    if (azione === "discard-attempt") {
      const id = String(corpo.connection_id ?? "");
      const {data: tentativo, error} = await admin.from("bank_connections")
        .select("id,auth_state").eq("company_id",companyId).eq("provider_slug",PROVIDER).eq("id",id)
        .eq("status","pending").eq("accounts_count",0).is("provider_connection_id",null).maybeSingle();
      if (error || !tentativo?.auth_state) return errorResponse("Tentativo non disponibile.",409,corsH);
      const conti = await admin.from("bank_accounts").select("id").eq("company_id",companyId).eq("connection_id",id).limit(1);
      if (conti.error || conti.data?.length || (await cercaConsenso(tentativo.auth_state)).attiva) {
        return errorResponse("Consenso o conti già presenti. Usa Verifica collegamento.",409,corsH);
      }
      const archivia = await admin.from("bank_connections")
        .update({status:"disconnected",requisition_link:null,error_message:null})
        .eq("company_id",companyId).eq("provider_slug",PROVIDER).eq("id",id).eq("status","pending")
        .eq("accounts_count",0).is("provider_connection_id",null).select("id").maybeSingle();
      if (archivia.error || !archivia.data) return errorResponse("Tentativo già modificato. Aggiorna la pagina.",409,corsH);
      return jsonResponse({ok:true},200,corsH);
    }
    if (azione === "disconnect") {
      const { data: conn } = await admin.from("bank_connections")
        .select("id, provider_connection_id").neq("status","pending").eq("company_id", companyId)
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

    return errorResponse("Azione sconosciuta: usa start-link, renew, finalize, sync, discard-attempt o disconnect", 400, corsH);
  } catch (e) {
    const message = e instanceof Error ? e.message : "Aggiornamento non riuscito";
    if(scheduledRun) {
      await admin.from("bank_sync_runs").update({status:"failed",error_message:message.slice(0,500),finished_at:new Date().toISOString()}).eq("id",scheduledRun);
    }
    // Il guasto resta scritto anche quando il giro l'ha chiesto una persona: e' il
    // messaggio che la scheda Banche e la Tesoreria mostrano al titolare, e senza
    // il quale l'unico segno del guasto era un toast che spariva.
    if (registroSync) {
      const dettaglio = e instanceof DistyraError && /^[a-z_]{1,60}$/.test(e.code) ? `${message} — ${e.code}` : "Aggiornamento bancario non riuscito";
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
      console.error("[bank-distyra]", { code: e.code, status: e.status });
      return jsonResponse({ error: e.message, code: e.code, retry_after_seconds: e.retryAfter, resets_at: e.resetsAt }, e.status, corsH);
    }
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.startsWith("Non autorizzato")) return errorResponse("Accesso negato ai collegamenti bancari", 403, corsH);
    console.error("[bank-distyra]", msg);
    return errorResponse(msg, 500, getCorsHeaders(req));
  } finally {
    if (blocco) await admin.from("bank_saltedge_locks").delete().eq("key", blocco.chiave).eq("token", blocco.token);
  }
});
