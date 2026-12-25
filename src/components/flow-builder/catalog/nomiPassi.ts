/**
 * Come si chiamano i passi per chi non è un tecnico, sotto quale scopo si trovano e con che parole si cercano.
 * Gli identificativi e i nomi salvati nei flussi restano quelli del catalogo: qui cambia solo ciò che si legge.
 */
import { getCatalogItem } from "@/lib/flow-node-catalog";

const NOMI: Record<string, string> = {
  condition_se: "Se… allora…",
  condition_multi: "Se… allora… (più condizioni)",
  attendi: "Aspetta",
  goal: "Fermati quando è raggiunto l'obiettivo",
  split_ab: "Dividi in due o più strade",
  drip_sequenza: "Serie di messaggi a distanza",
  wait_for_event: "Aspetta una risposta o un evento",
  end_automation: "Fermati qui",
  chiama_ai: "Chiamata dell'assistente AI",
  aggiorna_campo: "Cambia un dato della scheda",
  notifica_interna: "Avvisa i colleghi",
};
/** Il nome semplice della voce. */
export const nomeVoce = (id: string) => NOMI[id] ?? getCatalogItem(id)?.label ?? "Passo";
/** Il nome scritto sul passo: quello scelto da chi l'ha disegnato, altrimenti quello semplice (null se non c'è voce). */
export function nomeScelto(id: string, etichetta: unknown): string | null {
  const scritto = typeof etichetta === "string" ? etichetta.trim() : "";
  return scritto && scritto !== getCatalogItem(id)?.label ? scritto : null;
}

export const PIU_USATI_PASSI = ["invia_email", "invia_whatsapp", "crea_task", "attendi", "condition_se", "notifica_interna"];
export const PIU_USATI_PARTENZE = ["contatto_creato", "preventivo_senza_risposta", "preventivo_accettato", "appuntamento_imminente", "opportunita_stage_cambiato", "fattura_scaduta"];

const SCOPO_PER_ID: Record<string, string> = {
  esegui_agente_ai: "Messaggi", drip_sequenza: "Messaggi", crea_task: "Attività e appuntamenti", aggiorna_task: "Attività e appuntamenti",
  crea_appuntamento: "Attività e appuntamenti", assegna_agente: "Attività e appuntamenti", attendi: "Attese e condizioni",
  iscrivi_in_automazione: "Attese e condizioni", rimuovi_da_automazione: "Attese e condizioni",
};
const SCOPO_PER_CATEGORIA: Record<string, string> = {
  comunicazione: "Messaggi", task: "Attività e appuntamenti", logica: "Attese e condizioni", crm: "Contatti e trattative", marketing: "Contatti e trattative",
  ordini: "Commesse e documenti", fatturazione: "Commesse e documenti", preventivi: "Commesse e documenti", cantieri: "Commesse e documenti",
  assistenza: "Commesse e documenti", magazzino: "Commesse e documenti", hr: "Attività e appuntamenti", generale: "Altro", utility: "Altro", piattaforma: "Piattaforma",
};
export const SCOPI = ["Messaggi", "Attività e appuntamenti", "Attese e condizioni", "Contatti e trattative", "Commesse e documenti", "Altro", "Piattaforma"];
export const scopoDi = (id: string, categoria: string) => SCOPO_PER_ID[id] ?? SCOPO_PER_CATEGORIA[categoria] ?? "Altro";

/** Parole con cui si cerca una voce e che il suo nome non contiene. */
export const PAROLE_SIMILI: Record<string, string> = {
  attendi: "attesa attendi pausa ritardo dopo giorni ore tempo", wait_for_event: "attesa attendi risponde",
  condition_se: "condizione controlla verifica filtro bivio strada altrimenti solo quando sì no",
  split_ab: "test prova percentuale rami a caso split ab", goal: "goal traguardo basta stop", end_automation: "stop basta termina fine",
  crea_task: "promemoria compito ricorda cosa da fare richiama telefona", invia_email: "messaggio posta mail scrivi promemoria sollecito",
  invia_whatsapp: "messaggio wa chat scrivi promemoria sollecito", invia_sms: "messaggio scrivi promemoria",
  notifica_interna: "notifica avviso team squadra ufficio", invia_notifica_inapp: "notifica collega", aggiungi_tag: "etichetta segna",
  rimuovi_tag: "etichetta", sposta_opportunita: "trattativa pipeline", crea_opportunita: "trattativa pipeline", crea_appuntamento: "calendario sopralluogo visita",
  aggiorna_campo: "aggiorna modifica campo", drip_sequenza: "drip sequenza nutrimento",
  contatto_creato: "lead cliente persona arriva", preventivo_senza_risposta: "sollecito promemoria fermo attesa non risponde",
  preventivo_accettato: "firmato vinto", preventivo_rifiutato: "perso", appuntamento_imminente: "promemoria ricorda prima", appuntamento_no_show: "assente non venuto",
  campagna_facebook_lead: "lead pubblicità instagram meta", form_compilato: "modulo sito richiesta", opportunita_stage_cambiato: "trattativa pipeline", fattura_scaduta: "sollecito insoluto non pagata",
};
