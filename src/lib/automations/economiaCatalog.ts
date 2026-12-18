/**
 * Catalogo dei collegamenti P1 dei moduli economici (Automation Coverage 2.0).
 *
 * NON è un secondo motore e non è ancora collegato al costruttore dei flussi: è l'elenco,
 * verificabile dai test, degli eventi che la bozza
 * `supabase/migrations-pending/automazioni_economia_p1_eventi.sql` emette verso la coda
 * `automation_trigger_events`. Il motore generico (catalogo `flow-node-catalog.ts`, mappa
 * id → evento in `process-automation`, tipi di entità ammessi) si aggancia leggendo questo file.
 *
 * Regole: nessuna azione che registra denaro o tocca documenti fiscali; gli avvisi al cliente
 * restano dietro l'approvazione già prevista dal motore.
 */

export type EconomiaEntita = "order" | "company" | "scadenza";

export interface EconomiaTrigger {
  /** Id di catalogo (italiano), quello che il costruttore salverebbe in config_json.item_id. */
  id: string;
  /** Evento canonico scritto in automation_trigger_events.trigger_event. */
  event: string;
  entityType: EconomiaEntita;
  modulo: "commesse" | "sal" | "costi" | "crediti" | "acquisti";
  titolo: string;
  quando: string;
  /** Chi lo emette: trigger sul database (subito) oppure giro giornaliero. */
  origine: "immediato" | "giro_giornaliero";
  /** Chiavi presenti nel payload, utilizzabili come variabili e nelle condizioni. */
  variabili: readonly string[];
  /** Gradini in giorni per gli eventi ripetuti; assente se l'evento è singolo. */
  gradini?: readonly number[];
  /** Azione consigliata di partenza: sempre interna, mai verso il cliente senza approvazione. */
  azioneConsigliata: string;
}

export const ECONOMIA_TRIGGERS: readonly EconomiaTrigger[] = [
  {
    id: "commessa_margine_sotto_soglia", event: "order_margin_alert", entityType: "order", modulo: "commesse",
    titolo: "Il margine di una commessa peggiora",
    quando: "Il semaforo del margine passa da verde a giallo o rosso, o da giallo a rosso.",
    origine: "immediato",
    variabili: ["order_id", "order_code", "margine", "margine_perc", "soglia_perc", "semaforo", "semaforo_prima", "causa"],
    azioneConsigliata: "Attività interna al responsabile della commessa con la voce di costo che pesa di più.",
  },
  {
    id: "commessa_margine_in_calo", event: "order_margin_drop", entityType: "order", modulo: "commesse",
    titolo: "Il margine di una commessa scende di 5 punti",
    quando: "Il margine percentuale perde 5 punti (o multipli) rispetto al valore più alto raggiunto.",
    origine: "immediato",
    variabili: ["order_id", "order_code", "margine_perc", "picco_perc", "punti_persi", "causa"],
    azioneConsigliata: "Avviso interno al titolare con il confronto fra picco e valore attuale.",
  },
  {
    id: "commessa_budget_soglia", event: "order_budget_threshold", entityType: "order", modulo: "commesse",
    titolo: "I costi di una commessa raggiungono una soglia del previsto",
    quando: "I costi sostenuti arrivano al 50, 75, 90 o 100% del costo previsto.",
    origine: "giro_giornaliero",
    variabili: ["order_id", "order_code", "soglia", "consumo_perc", "costo_sostenuto", "costo_previsto", "avanzamento_perc"],
    azioneConsigliata: "Avviso interno; al 90% e al 100% anche un'attività di verifica dei costi.",
  },
  {
    id: "commessa_costi_avanti_ai_lavori", event: "order_cost_ahead_of_progress", entityType: "order", modulo: "commesse",
    titolo: "I costi corrono più dei lavori",
    quando: "La quota di costo previsto già spesa supera l'avanzamento dei lavori di almeno 15 punti.",
    origine: "giro_giornaliero",
    variabili: ["order_id", "order_code", "consumo_perc", "avanzamento_perc", "divario_punti", "costo_sostenuto", "costo_previsto"],
    azioneConsigliata: "Attività interna: controllare avanzamento dichiarato e costi registrati.",
  },
  {
    id: "sal_non_fatturato", event: "sal_not_invoiced", entityType: "order", modulo: "sal",
    titolo: "Un SAL approvato non è ancora stato fatturato",
    quando: "Un SAL approvato o firmato resta senza fattura dopo 1, 7, 15 e 30 giorni.",
    origine: "giro_giornaliero", gradini: [1, 7, 15, 30],
    variabili: ["order_id", "order_code", "sal_id", "numero_sal", "importo", "stato", "dal", "giorni", "gradino"],
    azioneConsigliata: "Attività interna all'amministrazione: emettere la fattura del SAL.",
  },
  {
    id: "costi_non_attribuiti", event: "unassigned_costs_digest", entityType: "company", modulo: "costi",
    titolo: "Ci sono costi non ancora attribuiti",
    quando: "Una volta a settimana, solo se ci sono fatture dei fornitori ferme, persone senza costo orario o materiali usciti senza costo.",
    origine: "giro_giornaliero",
    variabili: ["fatture_fornitori_ferme", "fatture_fornitori_importo", "persone_senza_costo_orario",
      "commesse_con_materiali_senza_costo", "movimenti_senza_costo", "settimana"],
    azioneConsigliata: "Riepilogo interno all'amministrazione con i tre conteggi.",
  },
  {
    id: "incasso_scaduto", event: "receivable_overdue", entityType: "scadenza", modulo: "crediti",
    titolo: "Un incasso è scaduto",
    quando: "Una scadenza di incasso con residuo aperto supera 1, 7, 15, 30 e 60 giorni dalla data prevista.",
    origine: "giro_giornaliero", gradini: [1, 7, 15, 30, 60],
    variabili: ["scadenza_id", "descrizione", "due_date", "importo", "incassato", "residuo", "giorni_scaduta",
      "gradino", "rata_numero", "invoice_id", "order_id", "contact_id"],
    azioneConsigliata: "Attività interna di sollecito; il messaggio al cliente solo con approvazione.",
  },
  {
    id: "controllo_acquisti_eccezione", event: "operations_exception_opened", entityType: "order", modulo: "acquisti",
    titolo: "Il controllo acquisti segnala un problema",
    quando: "Una fattura del fornitore non torna con bolla e ordine, mancano bolle, o un materiale rischia di arrivare tardi.",
    origine: "immediato",
    variabili: ["eccezione_id", "tipo", "origine_id", "order_id", "titolo", "scadenza", "responsabile_id", "problemi", "motivo"],
    azioneConsigliata: "Attività interna al responsabile acquisti; nessun pagamento parte da qui.",
  },
  {
    id: "controllo_acquisti_risolto", event: "operations_exception_closed", entityType: "order", modulo: "acquisti",
    titolo: "Un problema del controllo acquisti è stato risolto",
    quando: "L'eccezione viene chiusa.",
    origine: "immediato",
    variabili: ["eccezione_id", "tipo", "origine_id", "order_id", "titolo", "scadenza", "responsabile_id", "problemi"],
    azioneConsigliata: "Chiudere le attività aperte dal flusso sullo stesso problema.",
  },
];

/** Mappa id di catalogo → evento canonico, nello stesso formato di TRIGGER_EVENT_MAP del motore. */
export const ECONOMIA_TRIGGER_EVENT_MAP: Readonly<Record<string, string>> = Object.fromEntries(
  ECONOMIA_TRIGGERS.map((t) => [t.id, t.event]),
);

/**
 * Cosa deve aggiungere il motore generico perché questi eventi siano usabili.
 * Tenuto qui, accanto al catalogo, perché resti allineato agli eventi veri.
 */
export const ECONOMIA_RICHIESTE_AL_MOTORE: readonly string[] = [
  "Voci in TRIGGER_CATALOG (flow-node-catalog.ts) per gli id di ECONOMIA_TRIGGERS.",
  "Righe in TRIGGER_EVENT_MAP di process-automation: ECONOMIA_TRIGGER_EVENT_MAP.",
  "Tipo di entità 'scadenza' ammesso in automation_enrollments_entity_type_check e nel lettore dei record (tabella scadenze).",
  "Condizioni che leggono i numeri del payload (soglia, margine_perc, residuo, giorni, gradino).",
  "Per 'incasso_scaduto': ricontrollo del residuo subito prima di ogni avviso e arresto del flusso se pagato.",
];

/** Residuo ancora da incassare, con la stessa regola usata dal giro sul database. */
export function residuoScadenza(importo: number | string | null, incassato: number | string | null): number {
  const n = (v: number | string | null) => {
    const x = typeof v === "string" ? Number(v) : v ?? 0;
    return Number.isFinite(x) ? (x as number) : 0;
  };
  return Math.round((n(importo) - n(incassato)) * 100) / 100;
}

/** Gradino da emettere oggi: il più alto superato da meno di `finestra` giorni, altrimenti nessuno. */
export function gradinoDaEmettere(giorni: number, gradini: readonly number[], finestra = 3): number | null {
  const validi = gradini.filter((g) => giorni >= g && giorni < g + Math.max(finestra, 1));
  return validi.length ? Math.max(...validi) : null;
}

/** Soglia di budget da segnalare: la più alta superata e non ancora avvisata. */
export function sogliaBudgetDaSegnalare(consumoPerc: number, giaAvvisate: readonly number[]): number | null {
  const nuove = [50, 75, 90, 100].filter((s) => consumoPerc >= s && !giaAvvisate.includes(s));
  return nuove.length ? Math.max(...nuove) : null;
}
