/**
 * Catalogo dei collegamenti P1 dei moduli economici (Automation Coverage 2.0).
 *
 * NON è un secondo motore e non è ancora collegato al costruttore dei flussi: è l'elenco,
 * verificabile dai test, degli eventi che la migrazione
 * `supabase/migrations/20291222104000_automazioni_economia_eventi.sql` emette verso la coda
 * `automation_trigger_events`. Il motore generico (catalogo `flow-node-catalog.ts`, mappa
 * id → evento in `process-automation`, tipi di entità ammessi) si aggancia leggendo questo file.
 *
 * Regole: nessuna azione che registra denaro o tocca documenti fiscali; gli avvisi al cliente
 * restano dietro l'approvazione già prevista dal motore.
 */

export type EconomiaEntita = "order" | "company" | "scadenza" | "documento_fiscale" | "invoice" | "ordine_acquisto";

export interface EconomiaTrigger {
  /** Id di catalogo (italiano), quello che il costruttore salverebbe in config_json.item_id. */
  id: string;
  /** Evento canonico scritto in automation_trigger_events.trigger_event. */
  event: string;
  entityType: EconomiaEntita;
  modulo: "commesse" | "sal" | "costi" | "crediti" | "acquisti" | "fatture" | "banca";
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

// ─────────────────────────────────────────────────────────────────────────────
// Seconda parte: supabase/migrations/20291222105000_automazioni_economia_fatture_banca.sql
// ─────────────────────────────────────────────────────────────────────────────
const FATTURA = ["documento_id", "numero", "tipo", "stato", "data_emissione", "data_scadenza", "totale_documento",
  "totale_da_pagare", "importo_pagato", "residuo", "order_id", "anagrafica_id"] as const;
const t = (id: string, event: string, entityType: EconomiaEntita, modulo: EconomiaTrigger["modulo"], origine: EconomiaTrigger["origine"],
  titolo: string, quando: string, variabili: readonly string[], azioneConsigliata: string, gradini?: readonly number[]): EconomiaTrigger =>
  ({ id, event, entityType, modulo, origine, titolo, quando, variabili, azioneConsigliata, ...(gradini ? { gradini } : {}) });

export const ECONOMIA_TRIGGERS_B: readonly EconomiaTrigger[] = [
  t("fattura_nativa_emessa", "fiscal_document_issued", "documento_fiscale", "fatture", "immediato",
    "Una fattura viene emessa", "Una fattura del modulo nativo esce dalla bozza.", FATTURA,
    "Attività interna o promemoria di scadenza; niente al cliente senza approvazione."),
  t("fattura_nativa_incassata", "fiscal_document_paid", "documento_fiscale", "fatture", "immediato",
    "Una fattura viene incassata", "La fattura risulta pagata per intero.", FATTURA,
    "Chiudere i solleciti aperti e avvisare il responsabile della commessa."),
  t("fattura_nativa_incasso_parziale", "fiscal_document_partially_paid", "documento_fiscale", "fatture", "immediato",
    "Arriva un incasso parziale", "Viene registrato un incasso che non salda la fattura.", [...FATTURA, "incasso"],
    "Avviso interno con il residuo ancora aperto."),
  t("fattura_nativa_scartata", "fiscal_document_rejected", "documento_fiscale", "fatture", "immediato",
    "Una fattura viene scartata", "Il Sistema di Interscambio scarta la fattura.", [...FATTURA, "sdi_stato", "sdi_errori"],
    "Attività urgente all'amministrazione: correggere e rispedire."),
  t("fattura_nativa_scaduta", "fiscal_document_overdue", "documento_fiscale", "fatture", "giro_giornaliero",
    "Una fattura è scaduta", "Una fattura con residuo aperto supera 1, 7, 15, 30 e 60 giorni dalla scadenza.",
    [...FATTURA, "giorni_scaduta", "gradino"],
    "Attività interna di sollecito. In alternativa a «incasso scaduto», non insieme.", [1, 7, 15, 30, 60]),
  t("banca_saldo_sotto_soglia", "bank_balance_below", "company", "banca", "giro_giornaliero",
    "Il saldo di un conto scende sotto la soglia", "Il saldo passa sotto la soglia scritta nella regola; riparte quando risale.",
    ["regola_id", "account_id", "conto", "saldo", "soglia"], "Avviso interno al titolare."),
  t("banca_uscita_importante", "bank_large_debit", "company", "banca", "giro_giornaliero",
    "Esce un importo sopra la soglia", "Un addebito recente supera la soglia scritta nella regola.",
    ["regola_id", "transaction_id", "account_id", "importo", "soglia", "data", "controparte", "descrizione"],
    "Avviso interno al titolare con controparte e importo."),
  t("banca_movimenti_non_riconciliati", "bank_unreconciled_transactions", "company", "banca", "giro_giornaliero",
    "Restano movimenti non riconciliati", "Una volta a settimana, se ci sono movimenti aperti da più giorni di quelli della regola.",
    ["regola_id", "movimenti", "importo_totale", "giorni", "settimana"], "Riepilogo interno all'amministrazione."),
  t("banca_collegamento_in_scadenza", "bank_connection_expiring", "company", "banca", "giro_giornaliero",
    "Il collegamento con la banca sta per scadere", "Mancano meno giorni di quelli della regola alla scadenza del collegamento.",
    ["regola_id", "connection_id", "banca", "scade_il", "giorni_mancanti"], "Attività interna: rinnovare il collegamento."),
  t("sollecito_passo_dovuto", "dunning_step_due", "invoice", "crediti", "immediato",
    "È il momento di un sollecito", "La scala dei solleciti mette in coda un passo dovuto adesso (non i passi su fatture vecchie).",
    ["azione_id", "invoice_id", "passo", "canale", "tono", "previsto_il"],
    "Attività interna «sollecita il cliente»; l'invio vero resta una scelta di una persona."),
  t("sollecito_da_fermare", "dunning_stopped", "invoice", "crediti", "giro_giornaliero",
    "La fattura è stata saldata: fermare i solleciti", "Una fattura con solleciti in coda risulta pagata, annullata o stornata.",
    ["invoice_id", "invoice_number", "solleciti_in_coda"], "Fermare il flusso dei solleciti di quella fattura."),
  t("rata_incassata", "order_installment_paid", "order", "commesse", "immediato",
    "Una rata di commessa viene incassata", "La rata passa a incassata.",
    ["rata_id", "order_id", "order_code", "rata", "posizione", "importo", "incassata_il"], "Avviso interno al responsabile della commessa."),
  t("rata_non_fatturata", "order_installment_not_invoiced", "order", "commesse", "giro_giornaliero",
    "Una rata è scaduta e non è stata fatturata", "La data prevista della rata è passata da 1, 7, 15 e 30 giorni e non c'è una fattura.",
    ["rata_id", "order_id", "order_code", "rata", "posizione", "importo", "prevista_il", "giorni", "gradino"],
    "Attività interna all'amministrazione: emettere la fattura della rata.", [1, 7, 15, 30]),
  t("variante_approvata", "change_order_approved", "order", "commesse", "immediato",
    "Un lavoro extra viene approvato", "Il cliente o l'ufficio approva il lavoro extra.",
    ["variante_id", "order_id", "numero", "titolo", "impatto_economico", "impatto_giorni", "canale"],
    "Attività interna: aggiornare rate, acquisti e programma dei lavori."),
  t("variante_rifiutata", "change_order_rejected", "order", "commesse", "immediato",
    "Un lavoro extra viene rifiutato", "Il lavoro extra viene rifiutato.",
    ["variante_id", "order_id", "numero", "titolo", "impatto_economico", "impatto_giorni", "canale"], "Avviso interno al responsabile."),
  t("tesoreria_esito_deciso", "treasury_outcome_decided", "company", "banca", "immediato",
    "Una persona decide l'esito di un movimento", "Un esito di tesoreria viene confermato o scartato a mano.",
    ["transaction_id", "decisione", "esito", "natura", "regola", "da"], "Solo registro interno o avviso al titolare."),
  t("ordine_fornitore_senza_conferma", "purchase_order_unconfirmed", "ordine_acquisto", "acquisti", "giro_giornaliero",
    "Un ordine al fornitore non è stato confermato", "Ordine inviato e ancora senza conferma dopo 3 e 7 giorni.",
    ["ordine_acquisto_id", "numero", "supplier_id", "order_id", "totale", "dal", "giorni", "gradino"],
    "Attività interna: sentire il fornitore.", [3, 7]),
  t("ordine_fornitore_in_ritardo", "purchase_order_late", "ordine_acquisto", "acquisti", "giro_giornaliero",
    "La consegna di un ordine al fornitore è in ritardo", "La data di consegna prevista è passata da 1, 3 e 7 giorni e la merce non risulta arrivata.",
    ["ordine_acquisto_id", "numero", "supplier_id", "order_id", "totale", "dal", "giorni", "gradino"],
    "Attività interna e avviso al capocantiere.", [1, 3, 7]),
];

export const ECONOMIA_TRIGGER_EVENT_MAP_B: Readonly<Record<string, string>> = Object.fromEntries(
  ECONOMIA_TRIGGERS_B.map((x) => [x.id, x.event]),
);

/** Richieste al motore per la seconda parte, oltre a ECONOMIA_RICHIESTE_AL_MOTORE. */
export const ECONOMIA_RICHIESTE_AL_MOTORE_B: readonly string[] = [
  "Voci di catalogo e righe della mappa per ECONOMIA_TRIGGERS_B.",
  "Tipi di entità 'documento_fiscale' e 'ordine_acquisto' ammessi nel CHECK delle iscrizioni; lettore dei record per documenti_fiscali.",
  "check-scheduled-triggers: rivedere il limite di data aggiunto a «fattura scaduta» e «ordine in ritardo» (PREGRESSO_MAX_GIORNI).",
  "Per i solleciti: l'esecuzione del passo (invio) non esiste; il segnale si ferma a un'attività interna.",
];

/** Voci della sezione 14 NON costruite: manca il dato di partenza. Solo elenco, niente codice. */
export const ECONOMIA_DATI_MANCANTI: readonly { voce: string; manca: string }[] = [
  { voce: "Cliente oltre il limite di credito", manca: "Non esiste un limite di credito sull'anagrafica del cliente." },
  { voce: "RiBa in scadenza, presentata, insoluta", manca: "Non esiste una tabella delle ricevute bancarie." },
  { voce: "SDD respinto o revocato", manca: "Non esistono mandati né incassi SDD." },
  { voce: "Piano di rientro non rispettato", manca: "Non esiste un piano di rientro concordato col cliente." },
  { voce: "Liquidità prevista sotto zero", manca: "Manca una previsione di cassa calcolata sul server: oggi è solo a video." },
  { voce: "Rincaro di un fornitore", manca: "Manca lo storico dei prezzi per articolo e fornitore." },
  { voce: "IBAN nuovo di un fornitore", manca: "Manca il registro degli IBAN usati per fornitore; quello esistente riguarda i clienti." },
  { voce: "Sconto oltre il limite", manca: "Non esiste un limite di sconto per ruolo o per venditore." },
  { voce: "Ordine al fornitore ricevuto in parte", manca: "Il confronto riga per riga fra ordinato e ricevuto va letto sul database vero prima di fidarsi." },
];

/** Passo della scala dei solleciti dovuto oggi: gemello di private.sollecito_passo_dovuto. */
export function passoSollecitoDovuto(giorni: number, stepDays: readonly number[], passi: number): number | null {
  let dovuto: number | null = null;
  for (let n = 1; n <= Math.min(passi, stepDays.length); n++) if (giorni >= stepDays[n - 1]) dovuto = n;
  return dovuto;
}
