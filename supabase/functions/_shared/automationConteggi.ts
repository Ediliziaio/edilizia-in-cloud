// Conteggi e somme nelle condizioni delle automazioni (18/12/2026, Automazioni 2.0).
//
// Prima una condizione poteva guardare solo UN campo di UN record («valore dell'opportunità»).
// Non si poteva dire «se ha già due preventivi senza risposta» o «se gli ho già scritto tre
// volte questa settimana». Qui c'è un elenco CHIUSO di conteggi sul contatto: ognuno è una
// lettura scritta a mano, con l'azienda sempre nel filtro. Nessuna query libera.
//
// Nel builder sono campi come gli altri: `conteggio.<id>`, confrontati con gli operatori
// numerici (maggiore, minore, uguale…). Senza dipendenze: lo importano anche i test.

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

export interface Conteggio {
  id: string;
  etichetta: string;
  /** Righe lette al massimo: oltre, il numero si ferma lì (per una condizione «più di N» basta). */
  calcola: (db: Any, companyId: string, contattoId: string, adesso: Date) => Promise<number>;
}

const TETTO_RIGHE = 1000;
const TASK_CHIUSE = "(completata,completato,completed,done,fatto,annullata)";
const AZIONI_MESSAGGIO = new Set([
  "invia_email", "send_email", "invia_whatsapp", "send_whatsapp", "invia_whatsapp_locale", "send_whatsapp_locale",
  "invia_whatsapp_locale_azienda", "send_company_whatsapp_locale", "invia_sms", "send_sms",
]);

async function righe(query: Any): Promise<Any[]> {
  const { data, error } = await query;
  if (error) throw new Error(error.message ?? "lettura non riuscita");
  if (!Array.isArray(data)) throw new Error("lettura non riuscita");
  return data;
}
const somma = (lista: Any[], campo: string) => lista.reduce((t, r) => t + (Number.isFinite(Number(r?.[campo])) ? Number(r[campo]) : 0), 0);

const opportunitaAperte = (db: Any, c: string, id: string) => db.from("marketing_opportunities")
  .select("value").eq("company_id", c).eq("contact_id", id).eq("status", "open").is("deleted_at", null).limit(TETTO_RIGHE);
const preventiviInAttesa = (db: Any, c: string, id: string) => db.from("quotes")
  .select("total").eq("company_id", c).eq("contact_id", id).eq("status", "inviata").is("signed_at", null).is("deleted_at", null).limit(TETTO_RIGHE);

export const CONTEGGI: Conteggio[] = [
  { id: "opportunita_aperte", etichetta: "Quante opportunità aperte ha",
    calcola: async (db, c, id) => (await righe(opportunitaAperte(db, c, id))).length },
  { id: "valore_opportunita_aperte", etichetta: "Valore totale delle sue opportunità aperte (€)",
    calcola: async (db, c, id) => somma(await righe(opportunitaAperte(db, c, id)), "value") },
  { id: "preventivi_in_attesa", etichetta: "Quanti preventivi inviati aspettano risposta",
    calcola: async (db, c, id) => (await righe(preventiviInAttesa(db, c, id))).length },
  { id: "valore_preventivi_in_attesa", etichetta: "Valore totale dei preventivi che aspettano risposta (€)",
    calcola: async (db, c, id) => somma(await righe(preventiviInAttesa(db, c, id)), "total") },
  { id: "preventivi_totali", etichetta: "Quanti preventivi ha ricevuto in tutto",
    calcola: async (db, c, id) => (await righe(db.from("quotes").select("id").eq("company_id", c).eq("contact_id", id).is("deleted_at", null).limit(TETTO_RIGHE))).length },
  { id: "attivita_aperte", etichetta: "Quante attività aperte lo riguardano",
    calcola: async (db, c, id) => (await righe(db.from("tasks").select("id").eq("company_id", c).eq("contact_id", id).not("status", "in", TASK_CHIUSE).limit(TETTO_RIGHE))).length },
  { id: "messaggi_automatici_7_giorni", etichetta: "Quanti messaggi automatici ha ricevuto negli ultimi 7 giorni",
    calcola: async (db, c, id, adesso) => {
      const iscrizioni = await righe(db.from("automation_enrollments").select("id").eq("company_id", c).eq("entity_id", String(id))
        .order("updated_at", { ascending: false }).limit(200));
      if (!iscrizioni.length) return 0;
      const passi = await righe(db.from("automation_execution_log").select("input_json").eq("company_id", c)
        .in("enrollment_id", iscrizioni.map((i) => i.id)).eq("node_type", "action").eq("status", "success")
        .gte("created_at", new Date(adesso.getTime() - 7 * 86_400_000).toISOString()).limit(TETTO_RIGHE));
      return passi.filter((p) => AZIONI_MESSAGGIO.has(String(p?.input_json?.config?.item_id ?? p?.input_json?.config?.action_type ?? ""))).length;
    } },
];

const PER_ID = new Map(CONTEGGI.map((c) => [c.id, c]));
const PREFISSO = "conteggio.";

/** Il conteggio chiesto da un campo della condizione (`conteggio.preventivi_in_attesa`), o null. */
export function conteggioDelCampo(campo: unknown): string | null {
  const pulito = String(campo ?? "").trim().replace(/^\{\{\s*|\s*\}\}$/g, "");
  return pulito.startsWith(PREFISSO) ? pulito.slice(PREFISSO.length) : null;
}

/** I campi da offrire nel builder. */
export const CAMPI_CONTEGGIO = CONTEGGI.map((c) => ({ value: PREFISSO + c.id, label: c.etichetta }));

/** Il contatto su cui contare: chi è iscritto, o il contatto collegato all'elemento iscritto. */
export function contattoDelPasso(entityId: string, queueItem: Any): string | null {
  const payload = queueItem?.context_json?.payload ?? {};
  const tipo = String(queueItem?.entity_type ?? "contact");
  const id = tipo === "contact" ? entityId : payload["contatto.id"] ?? payload.contact_id ?? null;
  return typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? id : null;
}

export type EsitoConteggi = { valori: Record<string, number> } | { errore: string };

/**
 * Calcola i conteggi che servono alle righe di una condizione, una volta sola per conteggio.
 * Un conteggio sconosciuto, un elemento senza contatto o una lettura fallita sono un ERRORE del
 * passo: una condizione che non riesce a contare non deve scegliere un ramo a caso.
 */
export async function calcolaConteggi(db: Any, campi: unknown[], companyId: string, entityId: string, queueItem: Any, adesso: Date = new Date()): Promise<EsitoConteggi> {
  const chiesti = [...new Set(campi.map(conteggioDelCampo).filter((c): c is string => c !== null))];
  if (!chiesti.length) return { valori: {} };
  const contatto = contattoDelPasso(entityId, queueItem);
  if (!contatto) return { errore: "Questa condizione conta sul contatto, ma l'elemento che ha avviato l'automazione non ha un contatto collegato." };
  const valori: Record<string, number> = {};
  for (const id of chiesti) {
    const conteggio = PER_ID.get(id);
    if (!conteggio) return { errore: `Conteggio sconosciuto nella condizione: ${id}.` };
    try {
      valori[id] = await conteggio.calcola(db, companyId, contatto, adesso);
    } catch (e) {
      return { errore: `Non sono riuscito a calcolare «${conteggio.etichetta}»: ${e instanceof Error ? e.message : String(e)}` };
    }
  }
  return { valori };
}
