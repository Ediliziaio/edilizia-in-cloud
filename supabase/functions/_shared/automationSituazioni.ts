// «Una situazione che dura da troppo» (18/12/2026, Automazioni 2.0): trigger a tempo generico.
//
// Prima ogni ritardo aveva il suo controllo scritto a mano (fattura scaduta, ticket senza
// risposta…) e per ogni caso nuovo serviva altro codice. Qui c'è UN controllo e un elenco chiuso
// di situazioni: ognuna dice dove guardare, da quando la situazione è cominciata e quando è
// finita. Coprono i due casi che mancavano:
//   - uno stato che non cambia («la commessa è ferma in "In attesa materiale" da 10 giorni»);
//   - un passo che non è mai arrivato («preventivo preparato e mai inviato», «appuntamento
//     passato senza un esito»).
//
// Riarmo: l'avviso parte una volta per ogni «inizio». Se la situazione si sblocca e poi si
// ripresenta, l'inizio è un altro e l'avviso riparte. Nessuna tabella di stato in più.
//
// Senza dipendenze: lo importano il controllo a tempo e i test.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

export interface RigaSituazione {
  entityId: string;
  entityType: string;
  /** Quando è cominciata: fa da chiave del riarmo e da riferimento per l'arretrato. */
  inizio: string;
  payload: Record<string, unknown>;
}

export interface Situazione {
  id: string;
  etichetta: string;
  /** Le righe che sono in questa situazione da almeno `giorni`. */
  cerca: (db: Any, companyId: string, giorni: number, cfg: Record<string, unknown>, adesso: Date) => Promise<RigaSituazione[]>;
}

const TETTO_RIGHE = 500;
export const COMMESSE_CHIUSE = ["completato", "completata", "consegnato", "chiuso", "annullato", "completed", "delivered", "closed", "cancelled"];
export const APPUNTAMENTI_CON_ESITO = ["annullato", "cancelled", "canceled", "completed", "completato", "no_show", "no-show", "noshow"];

const giorniFa = (adesso: Date, giorni: number) => new Date(adesso.getTime() - giorni * 86_400_000);
const giornoRoma = (d: Date) => d.toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });
const durata = (adesso: Date, inizio: string) => Math.max(0, Math.floor((adesso.getTime() - new Date(inizio).getTime()) / 86_400_000));

async function righe(query: Any): Promise<Any[]> {
  const { data, error } = await query;
  if (error) throw error;
  return Array.isArray(data) ? data : [];
}

export const SITUAZIONI: Situazione[] = [
  {
    id: "preventivo_non_inviato", etichetta: "Preventivo preparato e mai inviato",
    cerca: async (db, c, giorni, _cfg, adesso) => (await righe(db.from("quotes")
      .select("id, quote_number, total, client_name, client_email, created_at")
      .eq("company_id", c).is("sent_at", null).is("signed_at", null).is("refused_at", null).is("deleted_at", null)
      .lte("created_at", giorniFa(adesso, giorni).toISOString()).order("created_at", { ascending: false }).limit(TETTO_RIGHE)))
      .map((q) => ({ entityId: q.id, entityType: "quote", inizio: String(q.created_at), payload: {
        preventivo_id: q.id, quote_number: q.quote_number, total: q.total, client_name: q.client_name, client_email: q.client_email,
        giorni_fermo: durata(adesso, q.created_at) } })),
  },
  {
    id: "appuntamento_senza_esito", etichetta: "Appuntamento passato senza un esito",
    cerca: async (db, c, giorni, _cfg, adesso) => (await righe(db.from("appointments")
      .select("id, title, appointment_date, appointment_time, contact_id, calendar_id, status")
      .eq("company_id", c).eq("is_blocked_slot", false)
      .not("status", "in", `(${APPUNTAMENTI_CON_ESITO.join(",")})`)
      .lte("appointment_date", giornoRoma(giorniFa(adesso, giorni))).order("appointment_date", { ascending: false }).limit(TETTO_RIGHE)))
      .filter((a) => a.contact_id)
      .map((a) => ({ entityId: a.contact_id, entityType: "contact", inizio: `${a.id}:${a.appointment_date}`, payload: {
        appointment_id: a.id, title: a.title, date: a.appointment_date, time: a.appointment_time, calendar_id: a.calendar_id, status: a.status,
        giorni_fermo: durata(adesso, `${a.appointment_date}T12:00:00Z`) } })),
  },
  {
    id: "commessa_ferma", etichetta: "Commessa ferma nello stesso stato",
    cerca: async (db, c, giorni, cfg, adesso) => {
      let q = db.from("orders").select("id, order_code, description, status, customer_id, updated_at")
        .eq("company_id", c).is("deleted_at", null).lte("updated_at", giorniFa(adesso, giorni).toISOString());
      const stato = String(cfg.stato ?? "").trim();
      if (stato) q = q.eq("status", stato);
      return (await righe(q.order("updated_at", { ascending: false }).limit(TETTO_RIGHE)))
        .filter((o) => !COMMESSE_CHIUSE.includes(String(o.status ?? "").toLowerCase()))
        .map((o) => ({ entityId: o.id, entityType: "order", inizio: String(o.updated_at), payload: {
          order_id: o.id, order_code: o.order_code, description: o.description, status: o.status, customer_id: o.customer_id,
          giorni_fermo: durata(adesso, o.updated_at) } }));
    },
  },
];

const PER_ID = new Map(SITUAZIONI.map((s) => [s.id, s]));
export const OPZIONI_SITUAZIONE = SITUAZIONI.map((s) => ({ value: s.id, label: s.etichetta }));

/** Da quanti giorni deve durare: almeno 1 (0 vorrebbe dire «appena succede», che non è un ritardo). */
export function giorniSituazione(cfg: Record<string, unknown>): number {
  const n = cfg.giorni == null || cfg.giorni === "" ? 3 : Number(cfg.giorni);
  if (!Number.isInteger(n) || n < 1 || n > 365) throw new Error("I giorni di attesa devono essere un numero intero fra 1 e 365.");
  return n;
}

/** Il momento vero in cui la situazione è cominciata (per l'arretrato), a partire dalla chiave del riarmo. */
export function inizioComeData(inizio: string): string {
  const data = inizio.includes(":") && !/^\d{4}-\d{2}-\d{2}T/.test(inizio) ? inizio.slice(inizio.lastIndexOf(":") + 1) : inizio;
  return /^\d{4}-\d{2}-\d{2}$/.test(data) ? `${data}T12:00:00Z` : data;
}

/** Le righe per un trigger «situazione che dura». Una situazione non scelta o sconosciuta è un errore di configurazione. */
export async function righeDellaSituazione(db: Any, companyId: string, cfg: Record<string, unknown>, adesso: Date = new Date()): Promise<RigaSituazione[]> {
  const situazione = PER_ID.get(String(cfg.situazione ?? ""));
  if (!situazione) throw new Error("Scegli quale situazione controllare.");
  return situazione.cerca(db, companyId, giorniSituazione(cfg), cfg, adesso);
}
