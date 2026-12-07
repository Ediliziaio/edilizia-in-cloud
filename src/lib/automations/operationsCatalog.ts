import type { FlowTemplate } from "@/lib/flow-templates";

export type OperationsCatalogAvailability = "configurable" | "needs_verification" | "source_missing";
export type OperationsCatalogEntry = {
  id: string;
  title: string;
  category: "cantieri" | "task" | "magazzino" | "hr" | "generale";
  when: string;
  proposes: string;
  needs: string;
  availability: OperationsCatalogAvailability;
  /** end_to_end = real event → worker → approvals → task proven in the local lab (INCREMENTO_19/22).
   * repository = sources present in the code, not proven from start to finish. Never a tenant entitlement. */
  verification: "end_to_end" | "repository" | "not_verified";
  source?: { event: string; trigger: string; entityType: string; files: readonly string[] };
  taskTitle?: string;
  /** Produced by the periodic check: the preset considers only recent delays (finestra_giorni). */
  periodic?: boolean;
};

const missing = (id: string, title: string, category: OperationsCatalogEntry["category"], when: string, proposes: string): OperationsCatalogEntry => ({
  id, title, category, when, proposes, availability: "source_missing", verification: "not_verified",
  needs: "Il segnale operativo deve ancora essere collegato e verificato. Non può essere attivata da qui.",
});

/** A catalogue of use cases, not a second event bus. All created presets are OFF drafts. */
export const OPERATIONS_CATALOG: readonly OperationsCatalogEntry[] = [
  {
    id: "phase-completed", title: "Preparare il passo successivo dopo una fase", category: "cantieri",
    when: "Una fase del cantiere viene segnata come completata.", proposes: "Un’attività interna per verificare e preparare il lavoro successivo.",
    needs: "Scegli il responsabile e come approvare. La bozza nasce disattivata; non pubblica la Programmazione.",
    availability: "configurable", verification: "end_to_end", taskTitle: "Verificare il lavoro successivo alla fase completata",
    source: { event: "site_phase_completed", trigger: "cantiere_fase_completata", entityType: "order", files: ["supabase/migrations/20271125000000_automation_triggers_revive.sql", "supabase/functions/process-automation/index.ts"] },
  },
  {
    id: "task-completed", title: "Verificare il risultato di un’attività completata", category: "task",
    when: "Un’attività viene completata.", proposes: "Un’attività interna di controllo del risultato.",
    needs: "L’evento esiste, ma serve una protezione verificata che escluda le attività generate dallo stesso flusso. Il modello non è ancora selezionabile.",
    availability: "needs_verification", verification: "repository", taskTitle: "Verificare il risultato dell’attività completata",
    source: { event: "task_completed", trigger: "task_completato", entityType: "task", files: ["supabase/migrations/20280903310000_fix_trigger_task_completata.sql", "supabase/functions/process-automation/index.ts"] },
  },
  {
    id: "site-overdue", periodic: true, title: "Controllare un cantiere oltre la data di fine", category: "cantieri",
    when: "Un cantiere aperto supera la data di fine prevista.", proposes: "Un’attività interna per verificare il ritardo.",
    needs: "Controllo periodico del server: considera solo i cantieri finiti oltre la data negli ultimi 7 giorni e dopo l’attivazione, non quelli già in ritardo da prima. Non cambia date o incarichi.",
    availability: "configurable", verification: "end_to_end", taskTitle: "Verificare il ritardo del cantiere e aggiornare il piano",
    source: { event: "site_overdue", trigger: "cantiere_in_ritardo", entityType: "order", files: ["supabase/functions/check-scheduled-triggers/index.ts", "supabase/functions/process-automation/index.ts"] },
  },
  {
    id: "task-overdue", periodic: true, title: "Seguire un’attività scaduta", category: "task",
    when: "Un’attività non completata supera la sua scadenza.", proposes: "Un’attività interna per decidere come sbloccarla.",
    needs: "Controllo periodico del server: considera solo le attività scadute negli ultimi 7 giorni e dopo l’attivazione, non l’arretrato. Non chiude né sposta l’attività originale.",
    availability: "configurable", verification: "end_to_end", taskTitle: "Verificare e sbloccare l’attività scaduta",
    source: { event: "task_overdue", trigger: "task_scaduto", entityType: "task", files: ["supabase/functions/check-scheduled-triggers/index.ts", "supabase/functions/process-automation/index.ts"] },
  },
  missing("report-missing", "Rapportino non ricevuto", "cantieri", "Alla chiusura del lavoro manca il rapportino atteso.", "Un sollecito o un’attività per l’ufficio."),
  missing("report-approved", "Rapportino approvato", "cantieri", "L’ufficio approva un rapportino.", "Il controllo delle richieste collegate, senza approvare altro implicitamente."),
  missing("report-rejected", "Rapportino da correggere", "cantieri", "L’ufficio rifiuta un rapportino.", "Una richiesta di correzione al responsabile."),
  missing("request-arrived", "Nuova richiesta operativa", "generale", "Arriva una richiesta dal campo.", "Un’attività assegnata all’ufficio competente."),
  missing("request-overdue", "Richiesta operativa scaduta", "generale", "Una richiesta operativa supera la propria scadenza.", "Un controllo o un’escalation al responsabile."),
  missing("request-unassigned", "Richiesta senza responsabile", "generale", "Una richiesta resta senza responsabile.", "Un’attività per decidere a chi assegnarla."),
  {
    id: "stock-below-minimum", title: "Scorta sotto il minimo", category: "magazzino", when: "La giacenza di un prodotto scende sotto la scorta minima.", proposes: "Un controllo interno prima di decidere un acquisto.",
    needs: "Il segnale di magazzino c’è e scatta una sola volta quando la giacenza scende sotto il minimo. Le approvazioni però non sanno ancora leggere un articolo di magazzino: va esteso il lettore sicuro prima di renderlo selezionabile. Non crea né invia un ordine.", availability: "needs_verification", verification: "repository",
    source: { event: "stock_below_minimum", trigger: "scorta_minima", entityType: "stock", files: ["supabase/migrations/20270616110000_automation_operational_trigger_emitters.sql", "supabase/functions/process-automation/index.ts"] },
  },
  missing("materials-insufficient", "Materiali insufficienti per il lavoro", "magazzino", "La copertura materiali della lavorazione risulta insufficiente.", "Una richiesta di verifica; nessuno scarico di magazzino implicito."),
  missing("delivery-partial", "Consegna ricevuta solo in parte", "magazzino", "Una consegna confermata copre solo parte del materiale richiesto.", "Un controllo del residuo da ricevere."),
  missing("purchase-overdue", "Acquisto in ritardo", "magazzino", "Un ordine al fornitore supera la consegna prevista.", "Un’attività di sollecito, senza invii al fornitore non approvati."),
  {
    id: "leave-requested", title: "Richiesta di assenza", category: "hr", when: "Una persona presenta una richiesta di ferie o permesso.", proposes: "Una verifica delle assegnazioni interessate.",
    needs: "Il segnale parte quando l’ufficio registra un’assenza nel calendario del personale, non quando la persona fa la richiesta. Il tipo di assenza (anche malattia) è un dato personale che non va copiato nelle approvazioni: serve un lettore che mostri solo le date. L’assenza non viene mai approvata dall’automazione.", availability: "needs_verification", verification: "repository",
    source: { event: "leave_requested", trigger: "ferie_richiesta", entityType: "leave_request", files: ["supabase/migrations/20270616110000_automation_operational_trigger_emitters.sql", "supabase/functions/process-automation/index.ts"] },
  },
  missing("team-uncovered", "Squadra senza copertura", "hr", "Un lavoro programmato resta senza le persone necessarie.", "Una proposta di verifica delle risorse, senza assegnazioni automatiche."),
  missing("resource-overlap", "Persone o mezzi sovrapposti", "hr", "La stessa risorsa risulta programmata su lavori sovrapposti.", "Un’attività per risolvere il conflitto."),
  missing("vehicle-fault", "Mezzo segnalato come guasto", "hr", "Viene registrato un guasto a un mezzo.", "Un controllo della manutenzione e dei lavori interessati."),
  missing("extra-to-quote", "Lavoro extra da preventivare", "cantieri", "Viene registrata una richiesta di lavoro extra.", "Una verifica commerciale; nessun importo contrattuale viene cambiato."),
  missing("document-missing", "Documento necessario mancante", "cantieri", "Un documento richiesto per il lavoro risulta mancante.", "Un’attività per recuperarlo, senza dichiarare il cantiere pronto."),
  missing("site-blocked", "Cantiere bloccato", "cantieri", "Una verifica operativa rileva un blocco del cantiere.", "Un’attività al responsabile per rimuovere la causa."),
  missing("closure-checklist", "Controlli di chiusura del cantiere", "cantieri", "Il cantiere arriva ai controlli di chiusura.", "Una verifica delle attività ancora aperte, senza chiuderle implicitamente."),
  missing("morning-briefing", "Riepilogo del mattino", "generale", "Prima dell’inizio della giornata lavorativa.", "Un riepilogo autorizzato di lavori e problemi da seguire."),
  missing("evening-briefing", "Riepilogo di fine giornata", "generale", "Alla fine della giornata lavorativa.", "Un riepilogo degli esiti e delle informazioni ancora mancanti."),
  missing("external-followup", "Ricontatto esterno", "generale", "Una richiesta esterna richiede un seguito.", "Una proposta di messaggio Meta da verificare prima dell’invio."),
  missing("persistent-ai-error", "Errore ripetuto nell’elaborazione", "generale", "Un’elaborazione continua a fallire.", "Un’attività per verificare il problema, senza ripetere invii incerti."),
  {
    ...missing("recurring-task", "Attività ricorrenti", "task", "Arriva la scadenza di una ricorrenza configurata.", "La prossima attività prevista."),
    availability: "needs_verification", verification: "repository", needs: "Le ricorrenze delle attività esistono già: va collegata la configurazione senza creare una seconda ricorrenza.",
    source: { event: "task_completed", trigger: "task_completato", entityType: "task", files: ["supabase/migrations/20280903110000_task_promemoria_ricorrenza_completata.sql"] },
  },
];

export type OperationsPreset = { template: FlowTemplate; initialConfig: Record<string, unknown> };
const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** The native builder's normal writer persists this definition. Never auto-publish it. */
export function createOperationsPreset(id: string, assigneeId: string): OperationsPreset {
  const entry = OPERATIONS_CATALOG.find(candidate => candidate.id === id);
  if (!entry || entry.availability !== "configurable" || !entry.source || !entry.taskTitle) throw new Error("Automazione operativa non ancora configurabile.");
  if (!uuid.test(assigneeId)) throw new Error("Scegli un responsabile valido prima di creare la bozza.");
  return {
    template: {
      id: `os360-${entry.id}`, nome: entry.title, categoria: entry.category, descrizione: `${entry.when} ${entry.proposes}`,
      icona: entry.category === "cantieri" ? "🏗️" : "✅", difficolta: "base", triggerTipo: entry.source.trigger, prontoAllUso: false,
      nodes: [
        // Periodic checks: only delays from the last 7 days (and after activation), never the whole backlog on activation.
        { id: "trigger-1", nodeType: "trigger", posX: 250, posY: 50, configJson: { item_id: entry.source.trigger, trigger_type: entry.source.trigger, ...(entry.periodic ? { finestra_giorni: 7 } : {}) }, label: entry.title },
        { id: "action-1", nodeType: "action", posX: 250, posY: 220, configJson: { item_id: "crea_task", action_type: "crea_task", titolo: entry.taskTitle, assegnato_a: assigneeId.toLowerCase(), priorita: "media", descrizione: "Verificare la situazione nella scheda di origine prima di procedere." }, label: "Prepara un’attività interna" },
      ], connections: [{ fromId: "trigger-1", toId: "action-1" }],
    },
    initialConfig: { operations_catalog_id: entry.id, operations_policy: { schema_version: 1, channel: "whatsapp_meta", mode: "off", allowed_actions: ["crea_task"] } },
  };
}
