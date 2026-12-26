import type { ActionDefinition } from "./types";

export const ACTION_GROUPS = [
  ["commesse", "Commesse", "Cantieri e lavori"],
  ["lavori", "Fasi e rapportini", "Cantieri e lavori"],
  ["acquisti", "Materiali e acquisti", "Cantieri e lavori"],
  ["magazzino", "Magazzino e mezzi", "Cantieri e lavori"],
  ["assistenza", "Assistenza e manutenzione", "Cantieri e lavori"],
  ["sicurezza", "Sicurezza e subappalti", "Cantieri e lavori"],
  ["clienti", "Clienti e contatti", "Clienti e vendite"],
  ["vendite", "Opportunità e preventivi", "Clienti e vendite"],
  ["comunicazioni", "SMS, WhatsApp e reputazione", "Comunicazioni"],
  ["email", "Email, caselle e mittenti", "Comunicazioni"],
  ["chat", "Chat del team e Silvio", "Comunicazioni"],
  ["fatture", "Fatturazione", "Finanza"],
  ["contabilita", "Pagamenti e contabilità", "Finanza"],
  ["analisi", "Costi, margini e report", "Finanza"],
  ["personale", "Personale", "Persone e organizzazione"],
  ["struttura", "Sedi, utenti e accessi", "Persone e organizzazione"],
  ["formazione", "Formazione", "Persone e organizzazione"],
  ["agenda", "Attività e calendari", "Attività e calendari"],
  ["listino", "Listini e condizioni", "Impostazioni e documenti"],
  ["documenti", "Documenti e firme", "Impostazioni e documenti"],
  ["impostazioni", "Configurazioni", "Impostazioni e documenti"],
  ["automazioni", "Automazioni e AI", "Automazioni e AI"],
] as const;
export type ActionGroupId = (typeof ACTION_GROUPS)[number][0];
const resources: Record<
  Exclude<ActionGroupId, "impostazioni">,
  readonly string[]
> = {
  commesse: [
    "Ordini e Commesse",
    "Elimina Ordini",
    "Importi di vendita",
    "Solo stato degli incassi",
    "Registra approvazioni varianti",
    "Approvazione commesse",
  ],
  lavori: ["Giornale Lavori", "Incarico operativo", "Calendario lavori"],
  acquisti: [
    "Validare i materiali",
    "Ufficio acquisti",
    "Gestione Fornitori",
    "Fornitori",
  ],
  magazzino: ["Magazzino", "Mezzi e attrezzature", "Articoli di magazzino"],
  assistenza: ["Ticket Assistenza", "Interventi", "Manutenzione"],
  sicurezza: [
    "Sicurezza Cantiere",
    "Subappaltatori",
    "Documenti mensili subappaltatori",
  ],
  clienti: ["Clienti", "Contatti CRM", "Esporta Clienti"],
  vendite: [
    "Dashboard Call Center",
    "Dashboard Marketing",
    "Opportunità",
    "Preventivi",
    "Approva Sconti",
    "Sopralluoghi",
    "Sales OS",
    "Provvigioni",
    "Risorse commerciali",
  ],
  email: ["Email Marketing", "Posta operativa", "Caselle e mittenti"],
  chat: ["Chat interna del team", "Silvio · assistente interno"],
  comunicazioni: ["SMS Marketing", "WhatsApp", "Reputazione"],
  fatture: ["Fatturazione"],
  contabilita: [
    "Scadenzario",
    "Tesoreria: conti e movimenti",
    "Saldi bancari e liquidità",
    "Riconciliazione bancaria",
    "Prima Nota e Contabilità",
    "Gestione Pagamenti",
  ],
  analisi: [
    "Costi",
    "Previsionale",
    "Report Finanziari",
    "Visualizza Margini",
    "Cruscotto Economico",
    "Controllo di Gestione",
    "Reportistica Marketing",
    "Dashboard",
  ],
  personale: ["Personale & HR", "Schede dei dipendenti", "Operai"],
  struttura: [
    "Elenco utenti",
    "Persone & Accessi",
    "Account e accessi",
    "Gestione account",
    "Ruoli e autorizzazioni",
    "Sedi aziendali",
    "Sedi HR e GPS",
    "Sicurezza & Privacy",
  ],
  formazione: [
    "Formazione (fruizione corsi)",
    "Portale corsi (gestione)",
    "Creazione corsi",
  ],
  agenda: [
    "Attività",
    "Appuntamenti",
    "Attività del team",
    "Calendario del team",
  ],
  listino: [
    "Listino & Prezzi (tutto)",
    "Contratti e condizioni",
    "Riscrivere le condizioni su un documento",
    "Modelli preventivi e contratti · Sconti",
    "Finanziamenti",
    "Listino · Kit e pacchetti",
  ],
  documenti: [
    "Documenti collegati",
    "Firma Elettronica (FEA)",
    "Invii email dai documenti",
  ],
  automazioni: ["Automazioni", "Agenti AI", "Render AI", "Processi interni"],
};
const groupByResource = new Map(
  Object.entries(resources).flatMap(([group, names]) =>
    names.map((name) => [name, group as ActionGroupId] as const),
  ),
);
export const actionGroup = (
  action: Pick<ActionDefinition, "resource">,
): ActionGroupId => groupByResource.get(action.resource) ?? "impostazioni";
export const actionSection = (resource: string) =>
  (
    ({
      "Ordini e Commesse": "Gestione della commessa",
      "Elimina Ordini": "Eliminazione",
      "Importi di vendita": "Importi e dati di vendita",
      "Solo stato degli incassi": "Stato degli incassi",
      "Registra approvazioni varianti": "Lavori extra firmati",
    }) as Record<string, string>
  )[resource] ?? resource;
