/**
 * Le voci di catalogo dei segnali economici, costruite dall'elenco vero
 * (`economiaCatalog.ts`): una sola fonte, niente copia a mano che invecchia.
 *
 * Restano SPENTE nell'editor (`inArrivo`) finché le bozze del database che emettono questi
 * eventi non sono applicate: una voce accesa prima farebbe costruire automazioni che non
 * partono mai. Il motore le conosce già (mappa nome → evento in process-automation), così il
 * giorno che si accendono non manca un pezzo. Per accenderle: SEGNALI_ECONOMIA_ACCESI = true.
 */
import { ECONOMIA_TRIGGERS, ECONOMIA_TRIGGERS_B, type EconomiaTrigger } from "./economiaCatalog";

export const SEGNALI_ECONOMIA_ACCESI = false;

/** Stessa forma di TriggerDefinition (flow-node-catalog.ts), senza importarla: lì si importa questo file. */
export interface VoceEconomia {
  id: string; label: string; description: string; icon: string; categoria: string;
  dbEvent: "UPDATE" | "SCHEDULED";
  outputVariables: { id: string; label: string; type: "string" | "number" | "date" | "uuid" }[];
  configSchema: never[];
  inArrivo?: boolean; perEvento?: boolean;
}

const NUMERI = new Set([
  "margine", "margine_perc", "soglia_perc", "picco_perc", "punti_persi", "soglia", "consumo_perc", "costo_sostenuto", "costo_previsto",
  "avanzamento_perc", "divario_punti", "importo", "giorni", "gradino", "fatture_fornitori_ferme", "fatture_fornitori_importo",
  "persone_senza_costo_orario", "commesse_con_materiali_senza_costo", "movimenti_senza_costo", "incassato", "residuo", "giorni_scaduta",
  "rata_numero", "totale_documento", "totale_da_pagare", "importo_pagato", "incasso", "saldo", "movimenti", "importo_totale",
  "giorni_mancanti", "passo", "solleciti_in_coda", "posizione", "impatto_economico", "impatto_giorni", "totale",
]);
const DATE = new Set(["dal", "due_date", "scadenza", "data_emissione", "data_scadenza", "data", "scade_il", "previsto_il", "incassata_il", "prevista_il"]);

const ETICHETTE: Record<string, string> = {
  order_id: "Commessa (codice interno)", order_code: "Codice commessa", margine: "Margine (€)", margine_perc: "Margine (%)",
  soglia_perc: "Soglia del margine (%)", semaforo: "Semaforo adesso", semaforo_prima: "Semaforo prima", causa: "Cosa pesa di più",
  picco_perc: "Margine più alto raggiunto (%)", punti_persi: "Punti di margine persi", soglia: "Soglia", consumo_perc: "Costo previsto già speso (%)",
  costo_sostenuto: "Costi sostenuti (€)", costo_previsto: "Costo previsto (€)", avanzamento_perc: "Avanzamento dei lavori (%)",
  divario_punti: "Punti di distanza fra costi e lavori", sal_id: "SAL (codice interno)", numero_sal: "Numero del SAL", importo: "Importo (€)",
  stato: "Stato", dal: "Da quando", giorni: "Giorni passati", gradino: "Gradino dei giorni",
  fatture_fornitori_ferme: "Fatture dei fornitori ferme", fatture_fornitori_importo: "Importo delle fatture ferme (€)",
  persone_senza_costo_orario: "Persone senza costo orario", commesse_con_materiali_senza_costo: "Commesse con materiali senza costo",
  movimenti_senza_costo: "Uscite di materiale senza costo", settimana: "Settimana", scadenza_id: "Scadenza (codice interno)",
  descrizione: "Descrizione", due_date: "Data prevista", incassato: "Già incassato (€)", residuo: "Ancora da incassare (€)",
  giorni_scaduta: "Giorni di ritardo", rata_numero: "Numero della rata", invoice_id: "Fattura (codice interno)",
  contact_id: "Contatto (codice interno)", eccezione_id: "Segnalazione (codice interno)", tipo: "Tipo", origine_id: "Documento di origine (codice interno)",
  titolo: "Titolo", scadenza: "Da risolvere entro", responsabile_id: "Responsabile (codice interno)", problemi: "Problemi trovati", motivo: "Motivo",
  documento_id: "Fattura (codice interno)", numero: "Numero", data_emissione: "Data di emissione", data_scadenza: "Data di scadenza",
  totale_documento: "Totale del documento (€)", totale_da_pagare: "Totale da pagare (€)", importo_pagato: "Già pagato (€)",
  anagrafica_id: "Cliente (codice interno)", incasso: "Incasso registrato (€)", sdi_stato: "Esito dell'invio", sdi_errori: "Errori segnalati",
  regola_id: "Regola (codice interno)", account_id: "Conto (codice interno)", conto: "Conto", saldo: "Saldo (€)",
  transaction_id: "Movimento (codice interno)", data: "Data", controparte: "Controparte", movimenti: "Movimenti aperti",
  importo_totale: "Importo totale (€)", connection_id: "Collegamento (codice interno)", banca: "Banca", scade_il: "Scade il",
  giorni_mancanti: "Giorni mancanti", azione_id: "Sollecito (codice interno)", passo: "Passo del sollecito", canale: "Canale", tono: "Tono",
  previsto_il: "Previsto per il", invoice_number: "Numero della fattura", solleciti_in_coda: "Solleciti in coda", rata_id: "Rata (codice interno)",
  rata: "Rata", posizione: "Posizione della rata", incassata_il: "Incassata il", prevista_il: "Prevista per il",
  variante_id: "Variante (codice interno)", impatto_economico: "Impatto economico (€)", impatto_giorni: "Giorni in più o in meno",
  decisione: "Decisione", esito: "Esito", natura: "Natura del movimento", regola: "Regola", da: "Deciso da",
  ordine_acquisto_id: "Ordine al fornitore (codice interno)", supplier_id: "Fornitore (codice interno)", totale: "Totale (€)",
};

const CATEGORIA: Record<EconomiaTrigger["modulo"], string> = {
  commesse: "ordini", sal: "fatturazione", costi: "fatturazione", crediti: "fatturazione", acquisti: "ordini", fatture: "fatturazione", banca: "fatturazione",
};
const ICONA: Record<EconomiaTrigger["modulo"], string> = {
  commesse: "TrendingDown", sal: "FileWarning", costi: "ListChecks", crediti: "AlarmClock", acquisti: "AlertTriangle", fatture: "Receipt", banca: "Landmark",
};

const tipoDi = (chiave: string): "string" | "number" | "date" | "uuid" =>
  chiave.endsWith("_id") ? "uuid" : NUMERI.has(chiave) ? "number" : DATE.has(chiave) ? "date" : "string";

function voce(t: EconomiaTrigger): VoceEconomia {
  return {
    id: t.id, label: t.titolo, description: t.quando.replace(/\.$/, ""), icon: ICONA[t.modulo], categoria: CATEGORIA[t.modulo],
    dbEvent: t.origine === "immediato" ? "UPDATE" : "SCHEDULED",
    outputVariables: t.variabili.map((k) => ({ id: k, label: ETICHETTE[k] ?? k, type: tipoDi(k) })),
    configSchema: [],
    // Questi segnali partono sulla commessa, sull'azienda o sulla scadenza: lo stesso elemento
    // ne riceve più d'uno nel tempo, e ognuno deve poter far ripartire l'automazione.
    perEvento: true,
    ...(SEGNALI_ECONOMIA_ACCESI ? {} : { inArrivo: true }),
  };
}

export const VOCI_ECONOMIA: VoceEconomia[] = [...ECONOMIA_TRIGGERS, ...ECONOMIA_TRIGGERS_B].map(voce);

/** Le chiavi senza un'etichetta in italiano: deve restare vuoto (lo controlla un test). */
export const CHIAVI_SENZA_ETICHETTA = [...new Set([...ECONOMIA_TRIGGERS, ...ECONOMIA_TRIGGERS_B].flatMap((t) => t.variabili))].filter((k) => !ETICHETTE[k]);
