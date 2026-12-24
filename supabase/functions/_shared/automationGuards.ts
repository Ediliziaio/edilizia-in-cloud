// Protezioni del motore delle automazioni (18/12/2026, Automazioni 2.0).
//
// Sei guardie che mancavano (docs/automazioni/audit-2.0-motore.md, P0-1…P0-5):
//   1. un'importazione non fa partire un'automazione per ogni riga importata;
//   2. la stessa persona non riceve più di N messaggi al giorno per canale, fra TUTTE le automazioni;
//   3. un invio può pretendere il consenso marketing registrato;
//   4. un'automazione non si rimette in moto da sola all'infinito (catena e ripetizioni);
//   5. un controllo a tempo appena acceso non recupera tutto l'arretrato;
//   6. gli eventi di un modulo che il piano non comprende non fanno partire niente.
//
// Qui stanno solo le decisioni, senza librerie esterne: le importano il motore e i test.
// Regola comune: nel dubbio (dato che non si riesce a leggere) il comportamento resta
// quello di prima. Una guardia che si rompe non deve fermare le automazioni di tutti.

import { canaleDelFreno, type CanaleFreno } from "./frenoInvii.ts";
import { avvisoScadenza } from "./avvisoScadenza.ts";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

// ─────────────────────────────────────────────────────────────
// 1. Importazioni
// ─────────────────────────────────────────────────────────────

export const ORIGINE_IMPORTAZIONE = "importazione";

/** Eventi che un'importazione può produrre in massa, con il tipo usato nel registro delle importazioni. */
export const TIPO_REGISTRO_IMPORTAZIONE: Record<string, "contatto" | "opportunita"> = {
  contact_created: "contatto",
  opportunity_created: "opportunita",
};

/** L'evento viene da un'importazione? Lo dice il motore (`_origine`), dopo aver guardato il registro. */
export function eventoImportato(payload: Record<string, unknown> | null | undefined): boolean {
  return payload?._origine === ORIGINE_IMPORTAZIONE;
}

/**
 * Il trigger lascia fuori gli elementi importati?
 * Solo se è scritto `da_importazione: "no"`: un'automazione nata prima di questa scelta non ha
 * il campo e continua a comportarsi come ha sempre fatto.
 */
export function saltaPerImportazione(triggerConfig: Record<string, unknown> | null | undefined, payload: Record<string, unknown> | null | undefined): boolean {
  return triggerConfig?.da_importazione === "no" && eventoImportato(payload);
}

/**
 * Cerca l'elemento nel registro delle importazioni. Per i contatti vale anche la fonte
 * «importazione», che l'importazione scrive sul contatto nello stesso istante in cui lo crea:
 * copre i pochi secondi in cui il registro non è ancora stato aggiornato.
 */
export async function vieneDaImportazione(db: Any, evento: string, entityId: string, payload: Record<string, unknown> | null | undefined): Promise<boolean> {
  if (eventoImportato(payload)) return true;
  const tipo = TIPO_REGISTRO_IMPORTAZIONE[evento];
  if (!tipo) return false;
  if (tipo === "contatto" && payload?.source === ORIGINE_IMPORTAZIONE) return true;
  // L'opportunità iscrive il CONTATTO: l'id dell'opportunità sta nel contenuto dell'evento.
  const id = tipo === "opportunita" ? String(payload?.opportunity_id ?? entityId) : entityId;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) return false;
  try {
    const { data, error } = await db.from("importazioni_registro_creati")
      .select("registro_id").eq("tipo", tipo).eq("elemento_id", id).limit(1);
    if (error) return false;
    return Array.isArray(data) && data.length > 0;
  } catch {
    return false;
  }
}

// ─────────────────────────────────────────────────────────────
// 2. Tetto di messaggi alla stessa persona
// ─────────────────────────────────────────────────────────────

/** Messaggi al giorno, per canale, che UNA persona può ricevere da tutte le automazioni di un'azienda. */
export const TETTO_PERSONA_GIORNO: Record<CanaleFreno, number> = { whatsapp: 6, email: 6, sms: 4 };
const FINESTRA_TETTO_MS = 24 * 3600_000;

/**
 * Il tetto valido per questa automazione: quello scritto sull'automazione
 * (`config_json.tetto_persona_giorno`: un numero per tutti i canali, o uno per canale; 0 = nessun tetto),
 * altrimenti quello generale.
 */
export function tettoPersona(flowConfig: Record<string, unknown> | null | undefined, canale: CanaleFreno): number {
  const scelto = flowConfig?.tetto_persona_giorno;
  const grezzo = scelto && typeof scelto === "object" ? (scelto as Record<string, unknown>)[canale] : scelto;
  if (grezzo == null || grezzo === "") return TETTO_PERSONA_GIORNO[canale];
  const n = Number(grezzo);
  return Number.isInteger(n) && n >= 0 && n <= 200 ? n : TETTO_PERSONA_GIORNO[canale];
}

/** Canale dell'invio di un passo. Solo i messaggi alla persona: le notifiche al team non contano. */
export function canaleVersoPersona(nodeConfig: Record<string, unknown> | null | undefined): CanaleFreno | null {
  return canaleDelFreno(String(nodeConfig?.item_id ?? nodeConfig?.action_type ?? ""));
}

export interface EsitoTetto { oltre: boolean; inviati: number; tetto: number; riprovaTraMinuti: number }

/**
 * Dati gli invii già riusciti a quella persona su quel canale, dice se un altro ci sta.
 * Oltre il tetto il passo non si perde: aspetta che il più vecchio esca dalle 24 ore.
 */
export function valutaTetto(inviiRiusciti: Array<string | Date>, tetto: number, adesso: Date = new Date()): EsitoTetto {
  if (tetto <= 0) return { oltre: false, inviati: 0, tetto, riprovaTraMinuti: 0 };
  const inizio = adesso.getTime() - FINESTRA_TETTO_MS;
  const nellaFinestra = inviiRiusciti.map((d) => new Date(d).getTime())
    .filter((t) => Number.isFinite(t) && t > inizio && t <= adesso.getTime()).sort((a, b) => a - b);
  if (nellaFinestra.length < tetto) return { oltre: false, inviati: nellaFinestra.length, tetto, riprovaTraMinuti: 0 };
  // Si libera un posto quando esce dalla finestra l'invio che oggi occupa l'ultimo posto utile.
  const esce = nellaFinestra[nellaFinestra.length - tetto] + FINESTRA_TETTO_MS;
  const minuti = Math.ceil((esce - adesso.getTime()) / 60_000) + 1;
  return { oltre: true, inviati: nellaFinestra.length, tetto, riprovaTraMinuti: Math.min(24 * 60, Math.max(15, minuti)) };
}

/** Quando sono partiti, nelle ultime 24 ore, i messaggi delle automazioni a questa persona su questo canale. */
export async function inviiAllaPersona(db: Any, companyId: string, entityId: string, canale: CanaleFreno, adesso: Date = new Date()): Promise<string[] | null> {
  try {
    const { data: iscrizioni, error: e1 } = await db.from("automation_enrollments")
      .select("id").eq("company_id", companyId).eq("entity_id", String(entityId))
      .order("updated_at", { ascending: false }).limit(200);
    if (e1 || !Array.isArray(iscrizioni)) return null;
    if (!iscrizioni.length) return [];
    const { data: passi, error: e2 } = await db.from("automation_execution_log")
      .select("created_at, input_json").eq("company_id", companyId)
      .in("enrollment_id", iscrizioni.map((i: Any) => i.id))
      .eq("node_type", "action").eq("status", "success")
      .gte("created_at", new Date(adesso.getTime() - FINESTRA_TETTO_MS).toISOString())
      .order("created_at", { ascending: false }).limit(400);
    if (e2 || !Array.isArray(passi)) return null;
    return passi.filter((p: Any) => canaleVersoPersona(p?.input_json?.config) === canale).map((p: Any) => String(p.created_at));
  } catch {
    return null;
  }
}

// ─────────────────────────────────────────────────────────────
// 3. Consenso marketing
// ─────────────────────────────────────────────────────────────

/** Il passo chiede il consenso marketing registrato? Si sceglie sul singolo invio («Solo a chi ha dato il consenso»). */
export function passoChiedeConsenso(nodeConfig: Record<string, unknown> | null | undefined): boolean {
  return nodeConfig?.solo_con_consenso === true || nodeConfig?.solo_con_consenso === "true";
}

/** Vero se l'invio va fermato: il passo chiede il consenso e sul contatto non risulta dato. */
export function consensoMancante(nodeConfig: Record<string, unknown> | null | undefined, contatto: { marketing_consent?: boolean | null } | null | undefined): boolean {
  return passoChiedeConsenso(nodeConfig) && contatto?.marketing_consent !== true;
}

// ── Stesso debito, due segnali ──
// «Fattura scaduta» (vecchia e nativa) e «incasso scaduto» possono riguardare lo stesso cliente e
// la stessa fattura. Dentro la stessa automazione ne passa uno solo per debito ogni tre giorni.
const EVENTI_DEBITO = new Set(["invoice_overdue", "fiscal_document_overdue", "receivable_overdue", "PLATFORM_INVOICE_OVERDUE"]);

/** Le chiavi con cui riconoscere lo stesso debito da segnali diversi (fattura, documento, cliente). */
export function chiaviDebito(evento: string, entityId: string, payload: Record<string, unknown> | null | undefined): string[] {
  if (!EVENTI_DEBITO.has(evento)) return [];
  const p = payload ?? {};
  const chiavi: string[] = [];
  const metti = (tipo: string, v: unknown) => { if (typeof v === "string" && v) chiavi.push(`${tipo}:${v}`); };
  metti("fattura", p.invoice_id ?? (evento === "invoice_overdue" ? entityId : null));
  metti("documento", p.documento_id ?? (evento === "fiscal_document_overdue" ? entityId : null));
  metti("cliente", p.contact_id ?? p.client_id ?? p.anagrafica_id ?? p.customer_id);
  return [...new Set(chiavi)];
}

/** Vero se la stessa automazione è già partita per questo debito con un ALTRO segnale. */
export function debitoGiaSegnalato(evento: string, chiavi: string[], partenze: Array<{ input_json?: Any }>): boolean {
  if (!chiavi.length) return false;
  return partenze.some((riga) => {
    const input = riga?.input_json ?? {};
    const altroEvento = String(input.trigger_event ?? "");
    if (!altroEvento || altroEvento === evento || !EVENTI_DEBITO.has(altroEvento)) return false;
    const sue = input.payload?._debito ?? input._debito;
    return Array.isArray(sue) && sue.some((k) => chiavi.includes(k));
  });
}

// ── Passo verso il cliente senza destinatario ──
// Le frasi esatte con cui i passi di invio dicono «non so a chi scrivere» (un test controlla che
// esistano ancora nel motore: se cambiano lì, vanno cambiate qui).
export const ERRORI_SENZA_CONTATTO = [
  "Contatto non trovato per questa azienda", "Contatto senza numero di telefono", "Contact has no email address",
  "Il cliente della commessa non ha un indirizzo email", "Nessun indirizzo email a cui scrivere",
];

/** Vero se l'esito è un invio alla persona fallito per mancanza di destinatario: solo allora serve cercare il contatto. */
export function forseSenzaContatto(esito: Any, entityType: unknown, nodeConfig: Record<string, unknown> | null | undefined): boolean {
  if (!esito || esito.success !== false || esito.defer || esito.fermaIscrizione) return false;
  if (String(entityType ?? "contact") === "contact" || !canaleVersoPersona(nodeConfig)) return false;
  return ERRORI_SENZA_CONTATTO.includes(String(esito.error ?? ""));
}

/**
 * Un invio alla persona che fallisce solo perché l'elemento non ha un contatto (appuntamento
 * senza contatto, commessa senza cliente) non è un guasto: si salta e l'automazione prosegue.
 * Se il contatto c'è ma gli manca il telefono o l'email, resta un errore: l'ufficio lo deve vedere.
 */
export async function saltaSeSenzaContatto(
  esito: Any, entityType: unknown, nodeConfig: Record<string, unknown> | null | undefined, leggiContatto: () => Promise<unknown>,
): Promise<Any> {
  if (!forseSenzaContatto(esito, entityType, nodeConfig)) return esito;
  try { if (await leggiContatto()) return esito; } catch { return esito; }
  return { success: true, output: { saltato: "senza_contatto", motivo: "Passo saltato: questo elemento non ha un contatto a cui scrivere." } };
}

// ── Incasso scaduto: ricontrollo del residuo prima di ogni passo ──
export const MOTIVO_INCASSO_SALDATO = "L'incasso risulta saldato o annullato: l'automazione si ferma qui.";
const SCADENZE_CHIUSE = new Set(["pagata", "pagato", "paid", "incassata", "incassato", "saldata", "annullata", "annullato", "cancelled", "stornata"]);

/** Cosa fare di un passo su una scadenza: proseguire, fermarsi (saldata/sparita) o riprovare (lettura fallita). */
export function incassoDaFermare(scadenza: Any, errore?: unknown): "aperto" | "saldato" | "illeggibile" {
  if (errore) return "illeggibile";
  if (!scadenza) return "saldato";
  if (SCADENZE_CHIUSE.has(String(scadenza.status ?? "").toLowerCase())) return "saldato";
  if (scadenza.amount == null || scadenza.amount === "") return "illeggibile";
  const importo = Number(scadenza.amount), incassato = Number(scadenza.paid_amount ?? 0);
  if (!Number.isFinite(importo)) return "illeggibile";
  return Math.round((importo - (Number.isFinite(incassato) ? incassato : 0)) * 100) / 100 <= 0 ? "saldato" : "aperto";
}

// ── Solleciti su fattura e preventivo: la stessa domanda prima di ogni passo ──
export const MOTIVO_FATTURA_CHIUSA = "La fattura non risulta più scaduta (pagata, stornata o annullata): l'automazione si ferma qui.";
export const MOTIVO_PREVENTIVO_CHIUSO = "Il preventivo ha già avuto una risposta o non è più valido: l'automazione si ferma qui.";

/** Il preventivo aspetta ancora una risposta del cliente? */
export function preventivoInAttesa(q: Any): boolean {
  return !!q && String(q.status ?? "").toLowerCase() === "inviata" && !q.signed_at && !q.refused_at && !q.deleted_at;
}

/**
 * Un'automazione nata da «fattura scaduta» o da «preventivo senza risposta / in scadenza» può durare
 * settimane. Prima di ogni passo si rilegge il documento: chi ha pagato o ha già risposto non riceve
 * il messaggio successivo. Le automazioni nate da altri eventi non sono toccate.
 */
export async function sollecitoDaFermare(db: Any, item: Any, oggi: string): Promise<{ esito: "prosegui" | "illeggibile" } | { esito: "fermo"; motivo: string }> {
  const p = item?.context_json?.payload ?? {};
  if (item?.entity_type === "invoice" && p.giorni_scaduta != null) {
    const [fattura, rate, note] = await Promise.all([
      db.from("invoices").select("id,invoice_number,status,document_type,due_date,total,paid_amount,client_company_name,client_email")
        .eq("company_id", item.company_id).eq("id", item.entity_id).is("deleted_at", null).maybeSingle(),
      db.from("scadenze_saldi_operativi").select("amount,paid_amount,status,due_date,piano_nc_da_verificare")
        .eq("company_id", item.company_id).eq("invoice_id", item.entity_id).eq("direction", "entrata").eq("is_previsionale", false),
      db.from("invoices").select("total").eq("company_id", item.company_id).eq("credited_invoice_id", item.entity_id)
        .in("document_type", ["credit_note", "nota_credito", "TD04", "TD08"]).is("deleted_at", null)
        .not("status", "in", "(draft,bozza,cancelled,canceled,annullata,rejected)"),
    ]);
    if (fattura.error || rate.error || note.error) return { esito: "illeggibile" };
    const aperta = fattura.data && avvisoScadenza(fattura.data, oggi, rate.data ?? [], (note.data ?? []).map((n: Any) => n.total));
    return aperta ? { esito: "prosegui" } : { esito: "fermo", motivo: MOTIVO_FATTURA_CHIUSA };
  }
  if (item?.entity_type === "quote" && (p.giorni_da_invio != null || p.giorni_alla_scadenza != null)) {
    const { data, error } = await db.from("quotes").select("status,signed_at,refused_at,deleted_at")
      .eq("company_id", item.company_id).eq("id", item.entity_id).maybeSingle();
    if (error) return { esito: "illeggibile" };
    return preventivoInAttesa(data) ? { esito: "prosegui" } : { esito: "fermo", motivo: MOTIVO_PREVENTIVO_CHIUSO };
  }
  return { esito: "prosegui" };
}

export const MOTIVO_SENZA_CONSENSO = "il contatto non ha dato il consenso a ricevere comunicazioni commerciali";

// ─────────────────────────────────────────────────────────────
// 4. Catene e ripetizioni
// ─────────────────────────────────────────────────────────────

export const CATENA_MASSIMA = 6;

/** Le automazioni che hanno portato a questo evento, dalla prima all'ultima. */
export function catenaDi(payload: Record<string, unknown> | null | undefined): string[] {
  const c = payload?._catena;
  return Array.isArray(c) ? c.filter((v): v is string => typeof v === "string").slice(0, 64) : [];
}

/** Un'automazione non rientra in una catena che ha già attraversato, né in una catena troppo lunga. */
export function catenaBloccata(payload: Record<string, unknown> | null | undefined, flowId: string, massimo: number = CATENA_MASSIMA): boolean {
  const catena = catenaDi(payload);
  return catena.includes(flowId) || catena.length >= massimo;
}

/** La catena da consegnare a ciò che questa automazione farà partire. */
export function allungaCatena(payload: Record<string, unknown> | null | undefined, flowId: string): string[] {
  return [...catenaDi(payload), flowId];
}

/** Eventi che arrivano a raffica per natura (una chat): la ripetizione non è un giro a vuoto. */
export const EVENTI_DI_CONVERSAZIONE = new Set([
  "whatsapp_message_received", "company_whatsapp_locale_message_received", "company_whatsapp_meta_message_received",
  "email_received", "email_opened", "email_clicked", "customer_replied", "webhook_received", "manual_run",
]);

export const RIPETIZIONI_MASSIME = 20;
const FINESTRA_RIPETIZIONI_MS = 60 * 60_000;

/**
 * La stessa automazione è già partita troppe volte per lo stesso elemento nell'ultima ora?
 * Il motore gira una volta al minuto: venti partenze in un'ora sullo stesso elemento sono
 * un'automazione che si richiama da sola, non lavoro vero.
 */
export function ripetizioneEccessiva(evento: string, partenze: Array<string | Date | null | undefined>, adesso: Date = new Date(), massimo: number = RIPETIZIONI_MASSIME): boolean {
  if (EVENTI_DI_CONVERSAZIONE.has(evento)) return false;
  const inizio = adesso.getTime() - FINESTRA_RIPETIZIONI_MS;
  const recenti = partenze.filter((d) => {
    const t = d ? new Date(d).getTime() : NaN;
    return Number.isFinite(t) && t > inizio;
  });
  return recenti.length >= massimo;
}

// ─────────────────────────────────────────────────────────────
// 5. Controlli a tempo senza arretrato
// ─────────────────────────────────────────────────────────────

/**
 * Da quando è accesa l'automazione: `attivo_dal` (timbrato alla pubblicazione, per tutte),
 * oppure `operations_attivo_dal` (le automazioni del catalogo Operations lo avevano già).
 */
export function accesaDal(flowConfig: Record<string, unknown> | null | undefined): Date | null {
  for (const chiave of ["attivo_dal", "operations_attivo_dal"]) {
    const v = flowConfig?.[chiave];
    if (typeof v !== "string") continue;
    const d = new Date(v);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return null;
}

/**
 * Una situazione cominciata PRIMA dell'accensione va lasciata stare?
 * Sì, a meno che il trigger dica di recuperare anche l'arretrato (`includi_arretrato`).
 * Senza data di accensione (automazioni pubblicate prima di questa regola) non cambia niente.
 * `tolleranzaGiorni`: quanti giorni dopo la data la situazione diventa «in ritardo».
 */
export function arretratoDaSaltare(
  triggerConfig: Record<string, unknown> | null | undefined,
  flowConfig: Record<string, unknown> | null | undefined,
  quandoComincia: string | Date | null | undefined,
  tolleranzaGiorni = 0,
): boolean {
  if (triggerConfig?.includi_arretrato === true || triggerConfig?.includi_arretrato === "true") return false;
  const accesa = accesaDal(flowConfig);
  if (!accesa || !quandoComincia) return false;
  const inizio = new Date(quandoComincia);
  if (Number.isNaN(inizio.getTime())) return false;
  // Si confrontano i giorni, a Roma: una fattura che scade il giorno dell'accensione conta.
  const giorno = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });
  const scatta = new Date(inizio.getTime() + Math.max(0, tolleranzaGiorni) * 86_400_000);
  return giorno(scatta) < giorno(accesa);
}

// ─────────────────────────────────────────────────────────────
// 6. Piano e moduli
// ─────────────────────────────────────────────────────────────

/** Il modulo del piano da cui nasce un evento. Gli eventi che non stanno qui valgono per ogni piano. */
export function moduloDellEvento(evento: string): string | null {
  const e = String(evento ?? "");
  if (/^(order_|site_)/.test(e)) return "orders";
  if (/^stock_/.test(e)) return "warehouse";
  if (/^ticket_/.test(e)) return "tickets";
  if (/^(employee_|leave_|hr_)/.test(e)) return "employees";
  return null;
}

export interface PianoAzienda { status?: string | null; trial_ends_at?: string | null; is_full_plan?: boolean | null; included_modules?: unknown }

/** Aziende ferme: niente automazioni finché non tornano attive. */
const STATI_FERMI = new Set(["suspended", "sospesa", "cancelled", "canceled", "cessata", "purged", "expired"]);

/**
 * L'azienda può far partire automazioni da questo evento?
 * - azienda sospesa o cessata: no;
 * - evento di un modulo che il piano non comprende: no;
 * - piano completo, piano non leggibile, evento senza modulo: sì.
 */
export function pianoConsente(piano: PianoAzienda | null | undefined, evento: string): { consentito: boolean; motivo?: string } {
  if (!piano) return { consentito: true };
  if (STATI_FERMI.has(String(piano.status ?? "").toLowerCase())) return { consentito: false, motivo: "azienda non attiva" };
  const modulo = moduloDellEvento(evento);
  if (!modulo || piano.is_full_plan === true) return { consentito: true };
  if (!Array.isArray(piano.included_modules)) return { consentito: true };
  return piano.included_modules.includes(modulo)
    ? { consentito: true }
    : { consentito: false, motivo: `il piano non comprende il modulo ${modulo}` };
}

const pianiLetti = new Map<string, { quando: number; piano: PianoAzienda | null }>();

/** Stato e piano dell'azienda, tenuti in memoria cinque minuti: si chiede a ogni evento. */
export async function leggiPiano(db: Any, companyId: string, adessoMs: number = Date.now()): Promise<PianoAzienda | null> {
  const inMemoria = pianiLetti.get(companyId);
  if (inMemoria && adessoMs - inMemoria.quando < 5 * 60_000) return inMemoria.piano;
  let piano: PianoAzienda | null = null;
  try {
    const { data, error } = await db.from("companies")
      .select("status, trial_ends_at, subscription_plans:subscription_plan_id(is_full_plan, included_modules)").eq("id", companyId).maybeSingle();
    if (!error && data) {
      const p = Array.isArray(data.subscription_plans) ? data.subscription_plans[0] : data.subscription_plans;
      // Senza piano collegato non si sa cosa comprende: si lascia passare (solo lo stato conta).
      piano = { status: data.status, trial_ends_at: data.trial_ends_at, is_full_plan: p ? p.is_full_plan : true, included_modules: p?.included_modules };
    }
  } catch { piano = null; }
  pianiLetti.set(companyId, { quando: adessoMs, piano });
  return piano;
}

/** Solo per i test. */
export function dimenticaPiani(): void { pianiLetti.clear(); }
