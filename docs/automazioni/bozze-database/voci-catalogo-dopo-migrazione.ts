// BOZZA — voci di catalogo da accendere SOLO insieme alla migrazione
// 20291219100000_automazioni_eventi_operativi.sql.
//
// Perché non stanno già nel catalogo: il test `automationCatalog` vieta i
// «trigger di cartone», cioè voci offerte nell'editor il cui evento non è emesso
// da nessuna migrazione applicata. Finché la migrazione è una bozza, queste voci
// farebbero costruire flussi che non partono mai.
//
// Quando la migrazione è applicata e copiata in supabase/migrations:
//   1. copiare VOCI_DOPO_MIGRAZIONE in TRIGGER_CATALOG (src/lib/flow-node-catalog.ts);
//   2. copiare MAPPA_DOPO_MIGRAZIONE in TRIGGER_EVENT_MAP (process-automation/index.ts);
//   3. dare un'icona in src/components/flow-builder/nodes/nodeIcons.ts;
//   4. cancellare questo file (il test automationEventiOperativi lo ricorda).
import type { TriggerDefinition } from "../../../src/lib/flow-node-catalog";

const cantiere = [
  { id: "cantiere.id", label: "ID Cantiere", type: "uuid" as const },
];

export const MAPPA_DOPO_MIGRAZIONE: Record<string, string> = {
  ferie_decisa: "leave_request_decided",
  assenza_registrata: "absence_registered",
  rapportino_inviato: "report_submitted",
  rapportino_approvato: "report_approved",
  rapportino_rifiutato: "report_rejected",
  rapportino_corretto: "report_corrected",
  variante_stato_cambiato: "variation_status_changed",
  misure_cambiate_dopo_conferma: "measures_changed_after_confirmation",
  collaudo_chiuso: "acceptance_report_finalized",
  collaudo_firmato: "acceptance_report_signed",
  mezzo_guasto: "vehicle_fault_reported",
  mezzo_scadenza: "vehicle_deadline_expiring", // emesso da hr-check-scadenze; serve il tipo «mezzo» nelle iscrizioni
  lavorazione_in_ritardo: "site_subphase_overdue",
};

const VOCI: TriggerDefinition[] = [
  {
    id: "ferie_decisa", label: "Richiesta di ferie/permesso approvata o rifiutata",
    description: "Scatta quando l'ufficio approva o rifiuta una richiesta di ferie o permesso",
    icon: "Calendar", categoria: "hr", dbEvent: "UPDATE",
    outputVariables: [
      { id: "dipendente.first_name", label: "Nome dipendente", type: "string" },
      { id: "dipendente.last_name", label: "Cognome dipendente", type: "string" },
      { id: "richiesta.tipo", label: "Tipo (ferie/permesso/altro)", type: "string" },
      { id: "richiesta.data_inizio", label: "Dal", type: "string" },
      { id: "richiesta.data_fine", label: "Al", type: "string" },
      { id: "richiesta.giorni", label: "Numero giorni", type: "number" },
      { id: "richiesta.stato", label: "Esito", type: "string" },
    ],
    configSchema: [
      { id: "stato_a", label: "Solo quando diventa", type: "select", required: false, options: [
        { value: "", label: "Approvata o rifiutata" },
        { value: "approvata", label: "Approvata" },
        { value: "rifiutata", label: "Rifiutata" },
      ] },
    ],
  },
  {
    id: "assenza_registrata", label: "Assenza registrata dall'ufficio",
    description: "Scatta quando l'ufficio registra un'assenza nel calendario del personale. Il tipo di assenza non entra nel flusso.",
    icon: "Calendar", categoria: "hr", dbEvent: "INSERT",
    outputVariables: [{ id: "dipendente.nome", label: "Dipendente", type: "string" }],
    configSchema: [],
  },
  ...([
    ["rapportino_inviato", "Rapportino inviato", "Scatta quando un rapportino arriva all'ufficio per il controllo"],
    ["rapportino_approvato", "Rapportino approvato", "Scatta quando l'ufficio approva un rapportino"],
    ["rapportino_rifiutato", "Rapportino da correggere", "Scatta quando l'ufficio rifiuta un rapportino e chiede una correzione"],
  ] as const).map(([id, label, description]): TriggerDefinition => ({
    id, label, description, icon: "ClipboardCheck", categoria: "cantieri", dbEvent: "UPDATE",
    outputVariables: [
      ...cantiere,
      { id: "rapportino.id", label: "ID Rapportino", type: "uuid" },
      { id: "rapportino.data", label: "Giorno di lavoro", type: "string" },
      { id: "rapportino.stato", label: "Stato", type: "string" },
      { id: "rapportino.motivo_rifiuto", label: "Motivo del rifiuto", type: "string" },
    ],
    configSchema: [],
  })),
  {
    id: "rapportino_corretto", label: "Rapportino corretto dopo l'approvazione",
    description: "Scatta quando l'ufficio corregge un rapportino già approvato",
    icon: "ClipboardCheck", categoria: "cantieri", dbEvent: "INSERT",
    outputVariables: [
      ...cantiere,
      { id: "rapportino.id", label: "ID Rapportino", type: "uuid" },
      { id: "rapportino.motivo_correzione", label: "Motivo della correzione", type: "string" },
      { id: "rapportino.corretto_da", label: "Corretto da", type: "string" },
    ],
    configSchema: [],
  },
  {
    id: "variante_stato_cambiato", label: "Variante: cambio di stato",
    description: "Scatta quando una variante nasce, viene mandata al cliente, approvata, rifiutata o annullata",
    icon: "FileText", categoria: "cantieri", dbEvent: "UPDATE",
    outputVariables: [
      ...cantiere,
      { id: "variante.id", label: "ID Variante", type: "uuid" },
      { id: "variante.numero", label: "Numero", type: "number" },
      { id: "variante.titolo", label: "Titolo", type: "string" },
      { id: "variante.stato", label: "Stato", type: "string" },
      { id: "variante.stato_precedente", label: "Stato precedente", type: "string" },
      { id: "variante.giorni", label: "Giorni in più", type: "number" },
    ],
    configSchema: [
      { id: "stato_a", label: "Solo quando diventa", type: "select", required: false, options: [
        { value: "", label: "Qualsiasi stato" },
        { value: "bozza", label: "Bozza (appena creata)" },
        { value: "in_attesa", label: "In attesa del cliente" },
        { value: "approvato", label: "Approvata" },
        { value: "rifiutato", label: "Rifiutata" },
        { value: "annullato", label: "Annullata" },
      ] },
    ],
  },
  {
    id: "misure_cambiate_dopo_conferma", label: "Misure cambiate dopo la conferma",
    description: "Scatta quando una misura già confermata viene modificata: l'ordine al fornitore può essere già partito",
    icon: "AlertTriangle", categoria: "cantieri", dbEvent: "INSERT",
    outputVariables: [...cantiere], configSchema: [],
  },
  {
    id: "collaudo_chiuso", label: "Verbale di collaudo chiuso",
    description: "Scatta quando il verbale di collaudo/consegna viene chiuso",
    icon: "ClipboardCheck", categoria: "cantieri", dbEvent: "UPDATE",
    outputVariables: [...cantiere, { id: "collaudo.esito", label: "Esito (positive/reserves/negative)", type: "string" }],
    configSchema: [],
  },
  {
    id: "collaudo_firmato", label: "Verbale di collaudo firmato dal cliente",
    description: "Scatta quando il cliente firma il verbale di collaudo/consegna",
    icon: "ClipboardCheck", categoria: "cantieri", dbEvent: "UPDATE",
    outputVariables: [
      ...cantiere,
      { id: "collaudo.esito", label: "Esito", type: "string" },
      { id: "collaudo.firmato_da", label: "Firmato da", type: "string" },
    ],
    configSchema: [],
  },
  {
    id: "mezzo_guasto", label: "Guasto o danno a un mezzo",
    description: "Scatta quando dal campo viene segnalato un guasto o un danno a un mezzo o a un'attrezzatura",
    icon: "Truck", categoria: "hr", dbEvent: "INSERT",
    outputVariables: [
      { id: "mezzo.nome", label: "Mezzo", type: "string" },
      { id: "mezzo.targa", label: "Targa", type: "string" },
      { id: "segnalazione.tipo", label: "Tipo (guasto/danno)", type: "string" },
      { id: "segnalazione.descrizione", label: "Descrizione", type: "string" },
    ],
    configSchema: [],
  },
  {
    id: "mezzo_scadenza", label: "Scadenza di un mezzo",
    description: "Scatta quando assicurazione, bollo, revisione, tagliando o un altro documento di un mezzo sta per scadere — una volta per scadenza",
    icon: "Truck", categoria: "hr", dbEvent: "SCHEDULED",
    outputVariables: [
      { id: "mezzo.nome", label: "Mezzo", type: "string" },
      { id: "mezzo.targa", label: "Targa", type: "string" },
      { id: "scadenza.categoria", label: "Cosa scade", type: "string" },
      { id: "scadenza.titolo", label: "Titolo", type: "string" },
      { id: "scadenza.data", label: "Data scadenza", type: "string" },
    ],
    configSchema: [
      { id: "categoria_documento", label: "Cosa scade", type: "select", required: false, defaultValue: "tutte", options: [
        { value: "tutte", label: "Tutte le scadenze" },
        { value: "assicurazione", label: "Assicurazione" },
        { value: "bollo", label: "Bollo" },
        { value: "revisione", label: "Revisione" },
        { value: "tagliando", label: "Tagliando" },
        { value: "manutenzione", label: "Manutenzione" },
        { value: "verifica_periodica", label: "Verifica periodica" },
        { value: "altro", label: "Altro" },
      ] },
    ],
  },
  {
    id: "lavorazione_in_ritardo", label: "Lavorazione in ritardo",
    description: "Scatta quando una lavorazione del cantiere supera la sua data di fine senza essere conclusa — una volta per ritardo",
    icon: "AlertTriangle", categoria: "cantieri", dbEvent: "SCHEDULED",
    outputVariables: [
      ...cantiere,
      { id: "lavorazione.nome", label: "Lavorazione", type: "string" },
      { id: "lavorazione.fase", label: "Fase", type: "string" },
      { id: "lavorazione.data_fine", label: "Doveva finire il", type: "string" },
      { id: "lavorazione.percentuale", label: "Avanzamento %", type: "number" },
    ],
    configSchema: [],
  },
];

// Rientro per evento: questi segnali partono sulla commessa, sulla persona o sul mezzo, e lo stesso
// elemento ne riceve più d'uno (il secondo rapportino della stessa commessa). Con `perEvento` il
// punto di partenza nasce con «riparte a ogni evento» e un'automazione già conclusa riparte.
export const VOCI_DOPO_MIGRAZIONE: TriggerDefinition[] = VOCI.map((v) => ({ ...v, perEvento: true }));
