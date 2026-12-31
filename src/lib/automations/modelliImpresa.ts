import type { FlowTemplate, FlowTemplateNode } from "../flow-templates";
import { TRIGGER_MAP, seedConfigDefaults } from "../flow-node-catalog";

type Bivio = [campo: string, soglia: number, titoloAlternativo: string];
function verifica(evento: string, nome: string, titolo: string, bivio?: Bivio): FlowTemplate {
  const partenza = TRIGGER_MAP[evento];
  const attivita = (id: string, testo: string, urgente: boolean): FlowTemplateNode => ({
    id, nodeType: "action", label: testo, posX: !bivio ? 250 : urgente ? 60 : 440, posY: bivio ? 440 : 240,
    configJson: { action_type: "crea_task", titolo: testo, priorita: urgente ? "alta" : "media", scadenza_giorni: urgente ? 0 : 1 },
  });
  const trigger: FlowTemplateNode = { id: "inizio", nodeType: "trigger", posX: 250, posY: 40,
    label: partenza.label, configJson: { trigger_type: evento, ...seedConfigDefaults(evento) } };
  const nodes = [trigger];
  const connections: FlowTemplate["connections"] = [];
  if (bivio) {
    const [campo, valore, altro] = bivio;
    const label = partenza.outputVariables.find(v => v.id === campo)?.label ?? campo;
    nodes.push({ id: "scelta", nodeType: "condition", posX: 250, posY: 240, label: label + " > " + valore,
      configJson: { item_id: "condition_se", condizioni: [{ campo: "segnale." + campo, operatore: "maggiore", valore: String(valore) }] } },
      attivita("urgente", titolo, true), attivita("ordinaria", altro, false));
    connections.push({fromId:"inizio",toId:"scelta"},{fromId:"scelta",toId:"urgente",label:"Sì"},{fromId:"scelta",toId:"ordinaria",label:"No"});
  } else {
    nodes.push(attivita("verifica", titolo, true));
    connections.push({fromId:"inizio",toId:"verifica"});
  }
  return { id:"impresa-"+evento, nome, categoria:partenza.categoria, triggerTipo:evento,
    descrizione:partenza.description + ". Crea un’attività interna per il responsabile.",
    icona:"📋", difficolta:bivio?"intermedio":"base", nodes, connections };
}

export const MODELLI_IMPRESA = [
  verifica("rapportino_rifiutato","Rapportino respinto → Correzione","Correggi il rapportino del {{rapportino.data}} per la commessa {{cantiere.id}}"),
  verifica("rapportino_approvato","Rapportino approvato → Controllo costi","Verifica ore e materiali del rapportino {{rapportino.id}}"),
  verifica("lavorazione_in_ritardo","Lavorazione in ritardo → Riprogrammazione","Rivedi le assegnazioni per {{lavorazione.nome}}"),
  verifica("mezzo_guasto","Mezzo guasto → Copertura lavori","Verifica sostituzione del mezzo {{mezzo.nome}} per i lavori assegnati"),
  verifica("ordine_fornitore_in_ritardo","Consegna in ritardo → Verifica residuo","Ordine {{numero}} in ritardo di {{giorni}} giorni. Verifica subito la fase a rischio",["giorni",2,"Controlla consegne parziali e residuo dell’ordine {{numero}}"]),
  verifica("ordine_fornitore_senza_conferma","Ordine senza conferma → Contatto fornitore","Verifica la data di consegna dell’ordine {{numero}}"),
  verifica("controllo_acquisti_eccezione","Anomalia acquisti → Verifica documenti","Risolvi l’anomalia acquisti {{titolo}}"),
  verifica("commessa_margine_sotto_soglia","Margine basso → Revisione commessa","Controlla costi e varianti della commessa {{order_code}}"),
  verifica("sal_non_fatturato","SAL non fatturato → Verifica amministrativa","Verifica oggi il SAL {{numero_sal}} della commessa {{order_code}}",["giorni",7,"Prepara i documenti del SAL {{numero_sal}} della commessa {{order_code}}"]),
  verifica("incasso_scaduto","Incasso scaduto → Controllo residuo","Verifica subito il residuo di {{residuo}} prima del sollecito",["giorni_scaduta",15,"Controlla i pagamenti della rata {{rata_numero}}"]),
  verifica("fattura_nativa_scartata","Fattura scartata → Verifica esito","Controlla lo scarto della fattura {{numero}}"),
  verifica("banca_movimenti_non_riconciliati","Banca → Movimenti da riconciliare","Verifica i {{movimenti}} movimenti aperti della settimana {{settimana}}"),
  verifica("variante_approvata","Variante approvata → Tempi e costi","Aggiorna la pianificazione per la variante {{numero}}",["impatto_giorni",0,"Verifica l’impatto economico della variante {{numero}}"]),
  verifica("collaudo_firmato","Collaudo firmato → Chiusura commessa","Verifica esito e documenti di chiusura del cantiere {{cantiere.id}}"),
];
