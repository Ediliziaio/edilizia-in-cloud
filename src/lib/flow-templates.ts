// src/lib/flow-templates.ts
// Modelli di automazione pronti, definiti nel codice (elenco in FLOW_TEMPLATES).
// Trigger e azioni usano SOLO gli id del catalogo (flow-node-catalog.ts): un id
// diverso viene escluso dalla galleria da automationTemplateInScope.
// ALL variables aligned to real DB column names.

export interface FlowTemplateNode {
  id: string;
  nodeType: 'trigger' | 'action' | 'condition' | 'delay';
  posX: number;
  posY: number;
  configJson: Record<string, unknown>;
  label: string;
}

export interface FlowTemplateConnection {
  fromId: string;
  toId: string;
  label?: string;
}

export interface FlowTemplate {
  id: string;
  nome: string;
  categoria: string;
  descrizione: string;
  icona: string;
  difficolta: 'base' | 'intermedio' | 'avanzato';
  triggerTipo: string;
  nodes: FlowTemplateNode[];
  connections: FlowTemplateConnection[];
  /** True SOLO se il template è completo così com'è (nessun campo da scegliere,
   *  es. agente/pipeline): la galleria mostra "Attiva subito" che lo pubblica
   *  direttamente senza passare dal builder. */
  prontoAllUso?: boolean;
}

// ════════════════════════════════════════════════════════════════
// CRM & VENDITE (T01–T07)
// ════════════════════════════════════════════════════════════════

const T01: FlowTemplate = {
  id: 't01-lead-facebook',
  nome: 'Contatto da Facebook → Chiama subito',
  categoria: 'crm',
  descrizione: 'Arriva un contatto da una campagna Facebook: viene assegnato a rotazione, nasce un’attività urgente per chiamarlo e la squadra riceve l’avviso.',
  icona: '📘',
  difficolta: 'base',
  triggerTipo: 'campagna_facebook_lead',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'campagna_facebook_lead' }, label: 'Contatto da Facebook' },
    { id: 'action-1', nodeType: 'action', posX: 250, posY: 200, configJson: { action_type: 'assegna_agente', entity_type: 'contacts', entity_id: '{{contatto.id}}', strategia: 'round_robin' }, label: 'Assegna agente' },
    { id: 'action-2', nodeType: 'action', posX: 250, posY: 350, configJson: { action_type: 'crea_task', titolo: '🔥 URGENTE: Chiama {{contatto.first_name}} {{contatto.last_name}} appena puoi', priorita: 'urgente', scadenza_giorni: 0, note: 'Arriva dalla campagna: {{campagna.nome}}' }, label: 'Attività urgente' },
    { id: 'action-3', nodeType: 'action', posX: 250, posY: 500, configJson: { action_type: 'invia_notifica_inapp', titolo: 'Nuovo contatto da Facebook: {{contatto.first_name}} {{contatto.last_name}}', testo: '📞 {{contatto.phone}} | Campagna: {{campagna.nome}}' }, label: 'Notifica team' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'action-1', toId: 'action-2' },
    { fromId: 'action-2', toId: 'action-3' },
  ],
};

const T02: FlowTemplate = {
  id: 't02-nuovo-contatto',
  nome: 'Nuovo contatto → Benvenuto e richiamo',
  categoria: 'crm',
  descrizione: 'A ogni nuovo contatto: email di benvenuto e un’attività per richiamarlo entro il giorno dopo.',
  icona: '👤',
  difficolta: 'base',
  prontoAllUso: true,
  triggerTipo: 'contatto_creato',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'contatto_creato' }, label: 'Nuovo contatto' },
    { id: 'action-1', nodeType: 'action', posX: 100, posY: 200, configJson: { action_type: 'invia_email', destinatario: '{{contatto.email}}', oggetto: 'Benvenuto! Abbiamo ricevuto la tua richiesta', corpo: 'Gentile {{contatto.first_name}},\n\nGrazie per averci contattato. Un nostro consulente ti risponderà a breve.\n\nCordiali saluti' }, label: 'Email benvenuto' },
    { id: 'action-2', nodeType: 'action', posX: 400, posY: 200, configJson: { action_type: 'crea_task', titolo: 'Richiamare {{contatto.first_name}} {{contatto.last_name}} ({{contatto.email}})', priorita: 'alta', scadenza_giorni: 1 }, label: 'Attività di richiamo' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'trigger-1', toId: 'action-2' },
  ],
};

const T03: FlowTemplate = {
  id: 't03-deal-vinto',
  nome: 'Trattativa vinta → Ordine, cantiere e avvio cliente',
  categoria: 'crm',
  descrizione: 'Trattativa vinta: prepara la bozza d’ordine, apre il cantiere, crea l’attività di avvio del cliente e avvisa la squadra.',
  icona: '🏆',
  difficolta: 'avanzato',
  triggerTipo: 'opportunita_vinta',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'opportunita_vinta' }, label: 'Trattativa vinta' },
    { id: 'action-1', nodeType: 'action', posX: 100, posY: 200, configJson: { action_type: 'crea_bozza_ordine', cliente_id: '{{opportunita.contact_id}}', titolo: 'Ordine: {{opportunita.name}}', importo: '{{opportunita.value}}' }, label: 'Crea ordine' },
    { id: 'action-2', nodeType: 'action', posX: 400, posY: 200, configJson: { action_type: 'crea_cantiere', nome: 'Commessa: {{opportunita.name}}', cliente_id: '{{opportunita.contact_id}}', importo: '{{opportunita.value}}' }, label: 'Apri cantiere' },
    { id: 'action-3', nodeType: 'action', posX: 250, posY: 380, configJson: { action_type: 'crea_task', titolo: 'Avvio cliente: {{opportunita.name}}', priorita: 'alta', scadenza_giorni: 2, note: 'Valore: €{{opportunita.value}}' }, label: 'Avvio del cliente' },
    { id: 'action-4', nodeType: 'action', posX: 250, posY: 530, configJson: { action_type: 'invia_notifica_inapp', titolo: '🏆 Trattativa vinta: {{opportunita.name}}', testo: 'Valore: €{{opportunita.value}}' }, label: 'Notifica team' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'trigger-1', toId: 'action-2' },
    { fromId: 'action-1', toId: 'action-3' },
    { fromId: 'action-3', toId: 'action-4' },
  ],
};

const T04: FlowTemplate = {
  id: 't04-deal-perso',
  nome: 'Trattativa persa → Riprova dopo 30 giorni',
  categoria: 'crm',
  descrizione: 'Trattativa persa: un’attività per capire il motivo e, dopo 30 giorni, un’email per riaprire il dialogo.',
  icona: '❌',
  difficolta: 'intermedio',
  triggerTipo: 'opportunita_persa',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'opportunita_persa' }, label: 'Trattativa persa' },
    { id: 'action-1', nodeType: 'action', posX: 250, posY: 200, configJson: { action_type: 'crea_task', titolo: 'Capire perché abbiamo perso: {{opportunita.name}} | Motivo: {{opportunita.loss_reason}}', priorita: 'media', scadenza_giorni: 3 }, label: 'Capire il motivo' },
    { id: 'delay-1', nodeType: 'delay', posX: 250, posY: 350, configJson: { delay_type: 'attendi', giorni: 30 }, label: 'Attendi 30 giorni' },
    { id: 'action-2', nodeType: 'action', posX: 250, posY: 500, configJson: { action_type: 'invia_email', destinatario: '{{contatto.email}}', oggetto: 'Come possiamo migliorare per te?', corpo: 'Gentile {{contatto.first_name}},\n\nSappiamo che hai scelto una soluzione diversa. Siamo costantemente al lavoro per migliorare.\n\nSarebbe disponibile per una breve chiamata per raccontarci com’è andata?\n\nCordiali saluti' }, label: 'Email ricontatto' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'action-1', toId: 'delay-1' },
    { fromId: 'delay-1', toId: 'action-2' },
  ],
};

const T05: FlowTemplate = {
  id: 't05-contatto-assegnato',
  nome: 'Contatto assegnato → Avviso e presa in carico',
  categoria: 'crm',
  descrizione: 'Un contatto viene assegnato: parte l’avviso e nasce l’attività di prima presa in carico.',
  icona: '👋',
  difficolta: 'base',
  triggerTipo: 'contatto_assegnato',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'contatto_assegnato' }, label: 'Contatto assegnato' },
    { id: 'action-1', nodeType: 'action', posX: 250, posY: 200, configJson: { action_type: 'invia_notifica_inapp', titolo: 'Nuovo contatto assegnato: {{contatto.first_name}} {{contatto.last_name}}', testo: '📧 {{contatto.email}} | 📞 {{contatto.phone}}' }, label: 'Notifica agente' },
    { id: 'action-2', nodeType: 'action', posX: 250, posY: 380, configJson: { action_type: 'crea_task', titolo: 'Prima presa in carico: {{contatto.first_name}} {{contatto.last_name}}', priorita: 'alta', scadenza_giorni: 1 }, label: 'Presa in carico' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'action-1', toId: 'action-2' },
  ],
};

const T06: FlowTemplate = {
  id: 't06-appuntamento-confermato',
  nome: 'Appuntamento confermato → Messaggio al cliente',
  categoria: 'crm',
  descrizione: 'Appuntamento confermato: WhatsApp al cliente con data e ora e un’attività per prepararsi.',
  icona: '📅',
  difficolta: 'base',
  triggerTipo: 'appuntamento_confermato',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'appuntamento_confermato' }, label: 'Appuntamento confermato' },
    { id: 'action-1', nodeType: 'action', posX: 100, posY: 200, configJson: { action_type: 'invia_whatsapp', numero: '{{contatto.phone}}', messaggio: 'Ciao {{contatto.first_name}}! Ti ricordiamo l\'appuntamento del {{appuntamento.appointment_date}} alle {{appuntamento.appointment_time}}.' }, label: 'WhatsApp al cliente' },
    { id: 'action-2', nodeType: 'action', posX: 400, posY: 200, configJson: { action_type: 'crea_task', titolo: 'Prepara materiali per: {{appuntamento.title}}', priorita: 'alta', scadenza_giorni: 0 }, label: 'Preparazione' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'trigger-1', toId: 'action-2' },
  ],
};

const T07: FlowTemplate = {
  id: 't07-no-show',
  nome: 'Cliente non presentato → Nuovo appuntamento',
  categoria: 'crm',
  descrizione: 'Il cliente non si presenta: SMS per ricontattarlo e un’attività per fissare una nuova data.',
  icona: '🚫',
  difficolta: 'base',
  triggerTipo: 'appuntamento_no_show',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'appuntamento_no_show' }, label: 'Cliente non presentato' },
    { id: 'action-1', nodeType: 'action', posX: 100, posY: 200, configJson: { action_type: 'invia_sms', numero: '{{contatto.phone}}', testo: 'Ciao {{contatto.first_name}}, ci siamo persi! Chiamaci o rispondi per fissare un nuovo appuntamento.' }, label: 'SMS ricontatto' },
    { id: 'action-2', nodeType: 'action', posX: 400, posY: 200, configJson: { action_type: 'crea_task', titolo: 'Non si è presentato: ricontattare {{contatto.first_name}} {{contatto.last_name}} per una nuova data', priorita: 'alta', scadenza_giorni: 0 }, label: 'Nuova data' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'trigger-1', toId: 'action-2' },
  ],
};

// ════════════════════════════════════════════════════════════════
// PREVENTIVI (T08–T10)
// ════════════════════════════════════════════════════════════════

const T08: FlowTemplate = {
  id: 't08-preventivo-accettato',
  nome: 'Preventivo accettato → Ordine, cantiere e fattura',
  categoria: 'preventivi',
  descrizione: 'Preventivo accettato: prepara bozza d’ordine e bozza di fattura, apre il cantiere e manda la conferma al cliente.',
  icona: '✅',
  difficolta: 'avanzato',
  triggerTipo: 'preventivo_accettato',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'preventivo_accettato' }, label: 'Preventivo accettato' },
    { id: 'action-1', nodeType: 'action', posX: 100, posY: 200, configJson: { action_type: 'crea_bozza_ordine', cliente_id: '{{preventivo.contact_id}}', titolo: 'Ordine da prev. {{preventivo.quote_number}}', importo: '{{preventivo.total}}' }, label: 'Crea ordine' },
    { id: 'action-2', nodeType: 'action', posX: 400, posY: 200, configJson: { action_type: 'crea_cantiere', nome: 'Commessa {{preventivo.quote_number}}', cliente_id: '{{preventivo.contact_id}}', importo: '{{preventivo.total}}' }, label: 'Apri cantiere' },
    { id: 'action-3', nodeType: 'action', posX: 100, posY: 380, configJson: { action_type: 'crea_fattura', cliente_id: '{{preventivo.contact_id}}', importo: '{{preventivo.total}}', descrizione: 'Fattura per preventivo {{preventivo.quote_number}}', scadenza_giorni: 30 }, label: 'Crea fattura' },
    { id: 'action-4', nodeType: 'action', posX: 400, posY: 380, configJson: { action_type: 'invia_email', destinatario: '{{preventivo.client_email}}', oggetto: 'Preventivo {{preventivo.quote_number}} confermato — Grazie!', corpo: 'Gentile {{preventivo.client_name}},\n\nAbbiamo ricevuto la conferma del preventivo {{preventivo.quote_number}} per €{{preventivo.total}}.\nSaremo presto in contatto per i dettagli operativi.\n\nCordiali saluti' }, label: 'Email conferma' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'trigger-1', toId: 'action-2' },
    { fromId: 'action-1', toId: 'action-3' },
    { fromId: 'action-2', toId: 'action-4' },
  ],
};

const T09: FlowTemplate = {
  id: 't09-preventivo-scadenza',
  nome: 'Preventivo in scadenza → Promemoria al cliente',
  categoria: 'preventivi',
  descrizione: '3 giorni prima che scada un preventivo senza risposta: email di promemoria al cliente e un’attività per sentirlo.',
  icona: '⏳',
  difficolta: 'base',
  triggerTipo: 'preventivo_in_scadenza',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'preventivo_in_scadenza', giorni_prima: 3 }, label: 'Preventivo in scadenza' },
    { id: 'action-1', nodeType: 'action', posX: 100, posY: 200, configJson: { action_type: 'invia_email', destinatario: '{{preventivo.client_email}}', oggetto: 'Il tuo preventivo scade tra 3 giorni', corpo: 'Gentile {{preventivo.client_name}},\n\nTi ricordiamo che il preventivo {{preventivo.quote_number}} per €{{preventivo.total}} scade tra 3 giorni.\n\nSiamo a disposizione per qualsiasi chiarimento.\n\nCordiali saluti' }, label: 'Email promemoria' },
    { id: 'action-2', nodeType: 'action', posX: 400, posY: 200, configJson: { action_type: 'crea_task', titolo: 'Sentire il cliente: preventivo {{preventivo.quote_number}} in scadenza — {{preventivo.client_name}}', priorita: 'alta', scadenza_giorni: 1 }, label: 'Sentire il cliente' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'trigger-1', toId: 'action-2' },
  ],
};

const T10: FlowTemplate = {
  id: 't10-preventivo-rifiutato',
  nome: 'Preventivo rifiutato → Capire il motivo e risentirsi',
  categoria: 'preventivi',
  descrizione: 'Preventivo rifiutato: un’attività per capire il motivo e, dopo 7 giorni, un’email per rivedere l’offerta insieme.',
  icona: '🔁',
  difficolta: 'intermedio',
  triggerTipo: 'preventivo_rifiutato',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'preventivo_rifiutato' }, label: 'Preventivo rifiutato' },
    { id: 'action-1', nodeType: 'action', posX: 250, posY: 200, configJson: { action_type: 'crea_task', titolo: 'Analizza rifiuto prev. {{preventivo.quote_number}} — {{preventivo.client_name}}', priorita: 'media', scadenza_giorni: 2 }, label: 'Capire il motivo' },
    { id: 'delay-1', nodeType: 'delay', posX: 250, posY: 350, configJson: { delay_type: 'attendi', giorni: 7 }, label: 'Attendi 7 giorni' },
    { id: 'action-2', nodeType: 'action', posX: 250, posY: 500, configJson: { action_type: 'invia_email', destinatario: '{{preventivo.client_email}}', oggetto: 'Possiamo rivedere l\'offerta insieme?', corpo: 'Gentile {{preventivo.client_name}},\n\nSappiamo che il nostro preventivo {{preventivo.quote_number}} non era quello che cercavi.\nSaremmo felici di rivedere l\'offerta in base alle tue esigenze.\n\nSarebbe disponibile per una chiamata?\n\nCordiali saluti' }, label: 'Email ricontatto' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'action-1', toId: 'delay-1' },
    { fromId: 'delay-1', toId: 'action-2' },
  ],
};

// ════════════════════════════════════════════════════════════════
// FATTURAZIONE & INCASSI (T11–T13)
// ════════════════════════════════════════════════════════════════

const T11: FlowTemplate = {
  id: 't11-fattura-scaduta-sollecito',
  nome: 'Fattura scaduta → Sollecito in 3 passi',
  categoria: 'fatturazione',
  descrizione: 'Email al giorno 3, SMS al giorno 7, attività di recupero al giorno 15. Si ferma da solo se la fattura viene pagata.',
  icona: '⏰',
  difficolta: 'avanzato',
  triggerTipo: 'fattura_scaduta',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'fattura_scaduta', giorni_dopo_scadenza: 3 }, label: 'Fattura scaduta' },
    { id: 'action-1', nodeType: 'action', posX: 250, posY: 200, configJson: { action_type: 'invia_email', destinatario: '{{fattura.client_email}}', oggetto: 'Promemoria: Fattura {{fattura.invoice_number}} — gentile sollecito', corpo: 'Gentile {{fattura.client_company_name}},\n\nVorremmo ricordarle che la fattura {{fattura.invoice_number}} per €{{fattura.total}} risulta scaduta.\n\nSe ha già provveduto al pagamento, la preghiamo di ignorare questo messaggio.\n\nGrazie per la collaborazione.' }, label: 'Email sollecito 1' },
    { id: 'delay-1', nodeType: 'delay', posX: 250, posY: 350, configJson: { delay_type: 'attendi', giorni: 4 }, label: 'Attendi 4 giorni' },
    { id: 'action-2', nodeType: 'action', posX: 250, posY: 500, configJson: { action_type: 'invia_sms', numero: '{{contatto.phone}}', testo: 'Gentile cliente, la fattura {{fattura.invoice_number}} (€{{fattura.total}}) è ancora in sospeso. La preghiamo di contattarci.' }, label: 'SMS sollecito 2' },
    { id: 'delay-2', nodeType: 'delay', posX: 250, posY: 650, configJson: { delay_type: 'attendi', giorni: 8 }, label: 'Attendi 8 giorni' },
    { id: 'action-3', nodeType: 'action', posX: 250, posY: 800, configJson: { action_type: 'crea_task', titolo: '🚨 RECUPERO CREDITI: {{fattura.client_company_name}} — FAT {{fattura.invoice_number}} (€{{fattura.total}})', priorita: 'urgente', scadenza_giorni: 0 }, label: 'Recupero crediti' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'action-1', toId: 'delay-1' },
    { fromId: 'delay-1', toId: 'action-2' },
    { fromId: 'action-2', toId: 'delay-2' },
    { fromId: 'delay-2', toId: 'action-3' },
  ],
};

const T12: FlowTemplate = {
  id: 't12-pagamento-ricevuto',
  nome: 'Pagamento ricevuto → Conferma al cliente',
  categoria: 'fatturazione',
  descrizione: 'Quando si registra un pagamento: email di conferma al cliente e avviso alla squadra.',
  icona: '💵',
  difficolta: 'base',
  triggerTipo: 'pagamento_ricevuto',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'pagamento_ricevuto' }, label: 'Pagamento ricevuto' },
    { id: 'action-1', nodeType: 'action', posX: 100, posY: 200, configJson: { action_type: 'invia_email', destinatario: '{{contatto.email}}', oggetto: 'Pagamento ricevuto — Grazie!', corpo: 'Gentile cliente,\n\nConfermiamo la ricezione del pagamento di €{{pagamento.importo}} del {{pagamento.data}}.\n\nCordiali saluti' }, label: 'Email conferma' },
    { id: 'action-2', nodeType: 'action', posX: 400, posY: 200, configJson: { action_type: 'invia_notifica_inapp', titolo: '💵 Pagamento ricevuto: €{{pagamento.importo}}', testo: 'Registrato il {{pagamento.data}}' }, label: 'Notifica team' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'trigger-1', toId: 'action-2' },
  ],
};

const T13: FlowTemplate = {
  id: 't13-costo-elevato',
  nome: 'Costo elevato → Avviso alla direzione',
  categoria: 'fatturazione',
  descrizione: 'Viene registrato un costo oltre la cifra che scegli: avviso alla direzione e un’attività per controllarlo.',
  icona: '💸',
  difficolta: 'intermedio',
  triggerTipo: 'costo_registrato',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'costo_registrato', importo_minimo: 1000 }, label: 'Costo registrato' },
    { id: 'action-1', nodeType: 'action', posX: 100, posY: 200, configJson: { action_type: 'invia_notifica_inapp', titolo: '💸 Costo elevato registrato: €{{costo.importo}}', testo: 'Categoria: {{costo.categoria}} | Fornitore: {{costo.fornitore}} | Note: {{costo.descrizione}}' }, label: 'Avviso alla direzione' },
    { id: 'action-2', nodeType: 'action', posX: 400, posY: 200, configJson: { action_type: 'crea_task', titolo: 'Revisione costo: {{costo.descrizione}} (€{{costo.importo}})', priorita: 'media', scadenza_giorni: 3 }, label: 'Controllo del costo' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'trigger-1', toId: 'action-2' },
  ],
};

// ════════════════════════════════════════════════════════════════
// TICKET ASSISTENZA (T14–T16)
// ════════════════════════════════════════════════════════════════

const T14: FlowTemplate = {
  id: 't14-ticket-urgente',
  nome: 'Assistenza urgente → Assegna e avvisa',
  categoria: 'assistenza',
  descrizione: 'Richiesta di assistenza urgente: va a chi ha meno lavoro, parte l’avviso e il cliente riceve la conferma.',
  icona: '🚨',
  difficolta: 'intermedio',
  triggerTipo: 'ticket_creato',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'ticket_creato', priorita_filtro: 'urgente' }, label: 'Richiesta urgente' },
    { id: 'action-1', nodeType: 'action', posX: 100, posY: 200, configJson: { action_type: 'assegna_agente', entity_type: 'tickets', entity_id: '{{ticket.id}}', strategia: 'meno_carico' }, label: 'Assegna agente' },
    { id: 'action-2', nodeType: 'action', posX: 400, posY: 200, configJson: { action_type: 'invia_notifica_inapp', titolo: '🚨 Assistenza URGENTE: {{ticket.subject}}', testo: 'Da prendere in carico subito.' }, label: 'Avviso' },
    { id: 'action-3', nodeType: 'action', posX: 250, posY: 380, configJson: { action_type: 'invia_email', destinatario: '{{contatto.email}}', oggetto: 'Abbiamo ricevuto la sua richiesta urgente', corpo: 'Gentile cliente,\n\nAbbiamo ricevuto la sua richiesta urgente.\nLa contatteremo il prima possibile.\n\nCordiali saluti' }, label: 'Email conferma' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'trigger-1', toId: 'action-2' },
    { fromId: 'action-2', toId: 'action-3' },
  ],
};

const T15: FlowTemplate = {
  id: 't15-ticket-risolto',
  nome: 'Assistenza risolta → Chiedi un parere',
  categoria: 'assistenza',
  descrizione: 'Due ore dopo la chiusura, il cliente riceve un’email che gli chiede com’è andata l’assistenza.',
  icona: '⭐',
  difficolta: 'base',
  triggerTipo: 'ticket_stato_cambiato',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'ticket_stato_cambiato', stato_a: 'risolto' }, label: 'Assistenza risolta' },
    { id: 'delay-1', nodeType: 'delay', posX: 250, posY: 200, configJson: { delay_type: 'attendi', ore: 2 }, label: 'Attendi 2 ore' },
    { id: 'action-1', nodeType: 'action', posX: 250, posY: 350, configJson: { action_type: 'invia_email', destinatario: '{{contatto.email}}', oggetto: 'Com’è andata l’assistenza?', corpo: 'Gentile cliente,\n\nLa tua richiesta di assistenza è stata risolta.\n\nSaresti disposto a lasciarci un breve parere sull\'assistenza ricevuta?\n\nGrazie mille!' }, label: 'Email al cliente' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'delay-1' },
    { fromId: 'delay-1', toId: 'action-1' },
  ],
};

const T16: FlowTemplate = {
  id: 't16-ticket-senza-risposta',
  nome: 'Assistenza senza risposta → Avviso e attività urgente',
  categoria: 'assistenza',
  descrizione: 'Una richiesta resta senza risposta per 24 ore: avviso e attività urgente.',
  icona: '⏱️',
  difficolta: 'intermedio',
  triggerTipo: 'ticket_senza_risposta',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'ticket_senza_risposta', ore_senza_risposta: 24 }, label: 'Senza risposta da 24 ore' },
    { id: 'action-1', nodeType: 'action', posX: 100, posY: 200, configJson: { action_type: 'invia_notifica_inapp', titolo: '⚠️ Assistenza senza risposta da 24 ore: {{ticket.subject}}', testo: 'Il cliente sta aspettando.' }, label: 'Notifica agente' },
    { id: 'action-2', nodeType: 'action', posX: 400, posY: 200, configJson: { action_type: 'crea_task', titolo: 'Rispondere subito al cliente: {{ticket.subject}}', priorita: 'urgente', scadenza_giorni: 0 }, label: 'Risposta urgente' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'trigger-1', toId: 'action-2' },
  ],
};

// ════════════════════════════════════════════════════════════════
// ORDINI (T17–T19)
// ════════════════════════════════════════════════════════════════

const T17: FlowTemplate = {
  id: 't17-ordine-confermato',
  nome: 'Ordine confermato → Avvia la lavorazione',
  categoria: 'ordini',
  descrizione: 'Ordine confermato: email al cliente, un’attività per avviare la lavorazione e avviso alla squadra.',
  icona: '📦',
  difficolta: 'intermedio',
  triggerTipo: 'ordine_stato_cambiato',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'ordine_stato_cambiato', stato_a: 'confermato' }, label: 'Ordine confermato' },
    { id: 'action-1', nodeType: 'action', posX: 100, posY: 200, configJson: { action_type: 'invia_email', destinatario: '{{contatto.email}}', oggetto: 'Ordine {{ordine.order_code}} confermato!', corpo: 'Gentile cliente,\n\nIl tuo ordine {{ordine.order_code}} è stato confermato e sarà pronto nei tempi concordati.\n\nGrazie per la fiducia!' }, label: 'Email conferma' },
    { id: 'action-2', nodeType: 'action', posX: 400, posY: 200, configJson: { action_type: 'crea_task', titolo: 'Avvia lavorazione ordine {{ordine.order_code}}', priorita: 'alta', scadenza_giorni: 1 }, label: 'Avvio lavorazione' },
    { id: 'action-3', nodeType: 'action', posX: 250, posY: 380, configJson: { action_type: 'invia_notifica_inapp', titolo: '📦 Nuovo ordine da lavorare: {{ordine.order_code}}', testo: '€{{ordine.total_amount}}' }, label: 'Notifica team' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'trigger-1', toId: 'action-2' },
    { fromId: 'action-2', toId: 'action-3' },
  ],
};

const T18: FlowTemplate = {
  id: 't18-ordine-spedito',
  nome: 'Ordine spedito → Avvisa il cliente',
  categoria: 'ordini',
  descrizione: 'Ordine segnato come spedito: il cliente lo sa via email e WhatsApp.',
  icona: '🚚',
  difficolta: 'base',
  triggerTipo: 'ordine_stato_cambiato',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'ordine_stato_cambiato', stato_a: 'spedito' }, label: 'Ordine spedito' },
    { id: 'action-1', nodeType: 'action', posX: 100, posY: 200, configJson: { action_type: 'invia_email', destinatario: '{{contatto.email}}', oggetto: 'Il tuo ordine {{ordine.order_code}} è in viaggio!', corpo: 'Gentile cliente,\n\nLa tua merce è stata spedita e arriverà a breve.\n\nPer qualsiasi informazione siamo disponibili!' }, label: 'Email spedizione' },
    { id: 'action-2', nodeType: 'action', posX: 400, posY: 200, configJson: { action_type: 'invia_whatsapp', numero: '{{contatto.phone}}', messaggio: '✅ Il tuo ordine {{ordine.order_code}} è partito! Ti aggiorneremo sull\'arrivo.' }, label: 'WhatsApp spedizione' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'trigger-1', toId: 'action-2' },
  ],
};

const T19: FlowTemplate = {
  id: 't19-ordine-ritardo',
  nome: 'Ordine in ritardo → Avvisa squadra e cliente',
  categoria: 'ordini',
  descrizione: 'L’ordine supera la data di consegna: avviso interno, email al cliente e un’attività urgente per gestire il ritardo.',
  icona: '⚠️',
  difficolta: 'intermedio',
  triggerTipo: 'ordine_in_ritardo',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'ordine_in_ritardo' }, label: 'Ordine in ritardo' },
    { id: 'action-1', nodeType: 'action', posX: 100, posY: 200, configJson: { action_type: 'invia_notifica_inapp', titolo: '⚠️ Ordine {{ordine.order_code}} in ritardo di {{ordine.giorni_ritardo}} giorni', testo: 'Ordine: {{ordine.order_code}}' }, label: 'Notifica commerciale' },
    { id: 'action-2', nodeType: 'action', posX: 400, posY: 200, configJson: { action_type: 'invia_email', destinatario: '{{contatto.email}}', oggetto: 'Aggiornamento consegna ordine {{ordine.order_code}}', corpo: 'Gentile cliente,\n\nVogliamo aggiornarla proattivamente: il suo ordine {{ordine.order_code}} ha subito un ritardo.\nIl nostro team si è già attivato per risolvere la situazione.\n\nLa contatteremo con la nuova data di consegna.\n\nCi scusiamo per il disagio.' }, label: 'Email cliente' },
    { id: 'action-3', nodeType: 'action', posX: 250, posY: 380, configJson: { action_type: 'crea_task', titolo: '🚨 Gestisci ritardo ordine {{ordine.order_code}}', priorita: 'urgente', scadenza_giorni: 0 }, label: 'Gestione del ritardo' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'trigger-1', toId: 'action-2' },
    { fromId: 'trigger-1', toId: 'action-3' },
  ],
};

// ════════════════════════════════════════════════════════════════
// MAGAZZINO (T20–T22)
// ════════════════════════════════════════════════════════════════

const T20: FlowTemplate = {
  id: 't20-scorta-minima',
  nome: 'Scorta minima → Riordina',
  categoria: 'magazzino',
  descrizione: 'Un prodotto scende sotto la scorta minima: un’attività di riordino e un avviso.',
  icona: '⚠️',
  difficolta: 'base',
  triggerTipo: 'scorta_minima',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'scorta_minima' }, label: 'Scorta minima' },
    { id: 'action-1', nodeType: 'action', posX: 100, posY: 200, configJson: { action_type: 'crea_task', titolo: '⚠️ Riordina: {{prodotto.name}} (attuale: {{prodotto.quantity}} | min: {{prodotto.min_stock_level}})', priorita: 'alta', scadenza_giorni: 1 }, label: 'Riordino' },
    { id: 'action-2', nodeType: 'action', posX: 400, posY: 200, configJson: { action_type: 'invia_notifica_inapp', titolo: 'Scorta minima: {{prodotto.name}}', testo: 'Giacenza: {{prodotto.quantity}} pz' }, label: 'Notifica responsabile' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'trigger-1', toId: 'action-2' },
  ],
};

const T21: FlowTemplate = {
  id: 't21-prodotto-esaurito',
  nome: 'Prodotto esaurito → Riordino urgente',
  categoria: 'magazzino',
  descrizione: 'Un prodotto arriva a zero: avviso e attività di riordino urgente.',
  icona: '🔴',
  difficolta: 'intermedio',
  triggerTipo: 'prodotto_esaurito',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'prodotto_esaurito' }, label: 'Prodotto esaurito' },
    { id: 'action-1', nodeType: 'action', posX: 100, posY: 200, configJson: { action_type: 'invia_notifica_inapp', titolo: '🔴 ESAURITO: {{prodotto.name}}', testo: 'Il prodotto è a zero pezzi.' }, label: 'Avviso urgente' },
    { id: 'action-2', nodeType: 'action', posX: 400, posY: 200, configJson: { action_type: 'crea_task', titolo: '🔴 URGENTE — Riordina {{prodotto.name}} (ESAURITO)', priorita: 'urgente', scadenza_giorni: 0 }, label: 'Riordino urgente' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'trigger-1', toId: 'action-2' },
  ],
};

const T22: FlowTemplate = {
  id: 't22-whatsapp-ricevuto',
  nome: 'WhatsApp ricevuto → Avviso e risposta',
  categoria: 'marketing',
  descrizione: 'Un contatto scrive su WhatsApp: avviso con il testo e un’attività per rispondergli.',
  icona: '💬',
  difficolta: 'base',
  triggerTipo: 'whatsapp_ricevuto',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'whatsapp_ricevuto' }, label: 'WhatsApp ricevuto' },
    { id: 'action-1', nodeType: 'action', posX: 100, posY: 200, configJson: { action_type: 'invia_notifica_inapp', titolo: '💬 WhatsApp da {{contatto.first_name}} {{contatto.last_name}}', testo: '{{messaggio.testo}}' }, label: 'Notifica agente' },
    { id: 'action-2', nodeType: 'action', posX: 400, posY: 200, configJson: { action_type: 'crea_task', titolo: 'Rispondi a WhatsApp di {{contatto.first_name}} {{contatto.last_name}}', priorita: 'alta', scadenza_giorni: 0 }, label: 'Risposta' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'trigger-1', toId: 'action-2' },
  ],
};

// ════════════════════════════════════════════════════════════════
// CANTIERI (T23–T25)
// ════════════════════════════════════════════════════════════════

const T23: FlowTemplate = {
  id: 't23-cantiere-onboarding',
  nome: 'Cantiere aperto → Prime attività e avviso al cliente',
  categoria: 'cantieri',
  descrizione: 'Nuovo cantiere: quattro attività iniziali (documenti, sopralluogo, programma, sicurezza) e un’email al cliente.',
  icona: '🏗️',
  difficolta: 'avanzato',
  triggerTipo: 'cantiere_creato',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'cantiere_creato' }, label: 'Cantiere creato' },
    { id: 'action-1', nodeType: 'action', posX: 100, posY: 200, configJson: { action_type: 'crea_task', titolo: '📄 Raccolta documentazione: {{ordine.order_code}}', priorita: 'alta', scadenza_giorni: 2 }, label: 'Documenti' },
    { id: 'action-2', nodeType: 'action', posX: 400, posY: 200, configJson: { action_type: 'crea_task', titolo: '🔍 Sopralluogo: {{ordine.order_code}}', priorita: 'alta', scadenza_giorni: 5 }, label: 'Sopralluogo' },
    { id: 'action-3', nodeType: 'action', posX: 100, posY: 380, configJson: { action_type: 'crea_task', titolo: '📋 Programma dei lavori: {{ordine.order_code}}', priorita: 'media', scadenza_giorni: 7 }, label: 'Programma' },
    { id: 'action-4', nodeType: 'action', posX: 400, posY: 380, configJson: { action_type: 'crea_task', titolo: '⛑️ Piano sicurezza cantiere: {{ordine.order_code}}', priorita: 'alta', scadenza_giorni: 5 }, label: 'Sicurezza' },
    { id: 'action-5', nodeType: 'action', posX: 250, posY: 560, configJson: { action_type: 'invia_email', destinatario: '{{contatto.email}}', oggetto: 'Cantiere {{ordine.order_code}} aperto', corpo: 'Gentile cliente,\n\nAbbiamo aperto il cantiere per i suoi lavori.\nIl responsabile la contatterà nei prossimi giorni per i dettagli operativi.\n\nCordiali saluti' }, label: 'Email benvenuto' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'trigger-1', toId: 'action-2' },
    { fromId: 'trigger-1', toId: 'action-3' },
    { fromId: 'trigger-1', toId: 'action-4' },
    { fromId: 'action-3', toId: 'action-5' },
  ],
};

const T24: FlowTemplate = {
  id: 't24-cantiere-fase-completata',
  nome: 'Fase completata → Aggiorna il cliente',
  categoria: 'cantieri',
  descrizione: 'Una fase del cantiere è finita: email al cliente e un’attività per avviare la successiva.',
  icona: '✅',
  difficolta: 'intermedio',
  triggerTipo: 'cantiere_fase_completata',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'cantiere_fase_completata' }, label: 'Fase completata' },
    { id: 'action-1', nodeType: 'action', posX: 100, posY: 200, configJson: { action_type: 'invia_email', destinatario: '{{contatto.email}}', oggetto: 'Aggiornamento lavori: {{fase.nome}} completata', corpo: 'Gentile cliente,\n\nAbbiamo completato la fase {{fase.nome}} del cantiere {{cantiere.nome}}.\n\nStiamo procedendo con la fase successiva.\n\nCordiali saluti' }, label: 'Email aggiornamento' },
    { id: 'action-2', nodeType: 'action', posX: 400, posY: 200, configJson: { action_type: 'crea_task', titolo: 'Avvia fase successiva — {{cantiere.nome}}', priorita: 'alta', scadenza_giorni: 1 }, label: 'Prossima fase' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'trigger-1', toId: 'action-2' },
  ],
};

const T25: FlowTemplate = {
  id: 't25-cantiere-ritardo',
  nome: 'Cantiere in ritardo → Piano di recupero',
  categoria: 'cantieri',
  descrizione: 'Il cantiere supera la data di fine: avviso interno, attività urgente per recuperare ed email al cliente.',
  icona: '🚧',
  difficolta: 'avanzato',
  triggerTipo: 'cantiere_in_ritardo',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'cantiere_in_ritardo' }, label: 'Cantiere in ritardo' },
    { id: 'action-1', nodeType: 'action', posX: 250, posY: 200, configJson: { action_type: 'invia_notifica_inapp', titolo: '🚧 Cantiere in ritardo: {{cantiere.nome}}', testo: 'Ritardo: {{cantiere.giorni_ritardo}} giorni' }, label: 'Avviso alla direzione' },
    { id: 'action-2', nodeType: 'action', posX: 250, posY: 350, configJson: { action_type: 'crea_task', titolo: 'Piano recupero ritardo: {{cantiere.nome}} ({{cantiere.giorni_ritardo}} giorni)', priorita: 'urgente', scadenza_giorni: 0 }, label: 'Piano di recupero' },
    { id: 'action-3', nodeType: 'action', posX: 250, posY: 500, configJson: { action_type: 'invia_email', destinatario: '{{contatto.email}}', oggetto: 'Aggiornamento tempistiche cantiere {{cantiere.nome}}', corpo: 'Gentile cliente,\n\nVogliamo aggiornarla proattivamente: il cantiere {{cantiere.nome}} ha subito un ritardo.\nIl nostro team è già al lavoro per recuperare i tempi.\n\nLa contatteremo a breve con un aggiornamento dettagliato.\n\nCi scusiamo per il disagio.' }, label: 'Email cliente' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'action-1', toId: 'action-2' },
    { fromId: 'action-2', toId: 'action-3' },
  ],
};

// ════════════════════════════════════════════════════════════════
// MARKETING (T26–T28)
// ════════════════════════════════════════════════════════════════

const T26: FlowTemplate = {
  id: 't26-form-web',
  nome: 'Modulo del sito → Risposta e trattativa',
  categoria: 'marketing',
  descrizione: 'Qualcuno compila il modulo sul sito: risposta via email, nuova trattativa e un’attività per chiamarlo.',
  icona: '📝',
  difficolta: 'intermedio',
  triggerTipo: 'form_compilato',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'form_compilato' }, label: 'Modulo compilato' },
    { id: 'action-1', nodeType: 'action', posX: 100, posY: 200, configJson: { action_type: 'invia_email', destinatario: '{{contatto.email}}', oggetto: 'Abbiamo ricevuto la tua richiesta!', corpo: 'Gentile {{contatto.first_name}},\n\nGrazie per averci contattato!\nUn nostro consulente ti risponderà nelle prossime ore.\n\nCordiali saluti' }, label: 'Email risposta' },
    { id: 'action-2', nodeType: 'action', posX: 400, posY: 200, configJson: { action_type: 'crea_opportunita', nome: 'Dal sito: {{contatto.first_name}} {{contatto.last_name}}', stage: 'nuovo_lead', valore: 0 }, label: 'Crea o aggiorna opportunità' },
    { id: 'action-3', nodeType: 'action', posX: 250, posY: 380, configJson: { action_type: 'crea_task', titolo: '🌐 Chiamare (dal sito): {{contatto.first_name}} {{contatto.last_name}} ({{contatto.phone}})', priorita: 'alta', scadenza_giorni: 0 }, label: 'Chiamata' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'trigger-1', toId: 'action-2' },
    { fromId: 'action-2', toId: 'action-3' },
  ],
};

const T27: FlowTemplate = {
  id: 't27-email-aperta',
  nome: 'Email aperta → Richiama chi è interessato',
  categoria: 'marketing',
  descrizione: 'Un contatto apre un’email della campagna: avviso e un’attività per sentirlo finché è interessato.',
  icona: '📧',
  difficolta: 'base',
  triggerTipo: 'email_aperta',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'email_aperta' }, label: 'Email aperta' },
    { id: 'action-1', nodeType: 'action', posX: 250, posY: 200, configJson: { action_type: 'crea_task', titolo: '🔥 Interessato: {{contatto.first_name}} {{contatto.last_name}} ha aperto l’email: sentire oggi', priorita: 'alta', scadenza_giorni: 0 }, label: 'Ricontatto' },
    { id: 'action-2', nodeType: 'action', posX: 250, posY: 380, configJson: { action_type: 'invia_notifica_inapp', titolo: 'Interessato: {{contatto.first_name}} {{contatto.last_name}}', testo: 'Ha aperto: {{campagna.nome}} | 📞 {{contatto.phone}}' }, label: 'Notifica commerciale' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'action-1', toId: 'action-2' },
  ],
};

const T28: FlowTemplate = {
  id: 't28-email-cliccata',
  nome: 'Collegamento cliccato → Nuova trattativa',
  categoria: 'marketing',
  descrizione: 'Un contatto clicca in un’email della campagna: nasce la trattativa, con avviso e un’attività per contattarlo.',
  icona: '🖱️',
  difficolta: 'intermedio',
  triggerTipo: 'email_cliccata',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'email_cliccata' }, label: 'Email cliccata' },
    { id: 'action-1', nodeType: 'action', posX: 100, posY: 200, configJson: { action_type: 'crea_opportunita', nome: 'Interesse da email: {{contatto.first_name}} {{contatto.last_name}}', stage: 'interessato', valore: 0 }, label: 'Crea o aggiorna opportunità' },
    { id: 'action-2', nodeType: 'action', posX: 400, posY: 200, configJson: { action_type: 'invia_notifica_inapp', titolo: '🖱️ {{contatto.first_name}} {{contatto.last_name}} ha cliccato nell’email', testo: 'Link: {{link.url}} | Trattativa creata' }, label: 'Notifica commerciale' },
    { id: 'action-3', nodeType: 'action', posX: 250, posY: 380, configJson: { action_type: 'crea_task', titolo: 'Contatta: {{contatto.first_name}} {{contatto.last_name}} (ha cliccato su {{link.url}})', priorita: 'alta', scadenza_giorni: 0 }, label: 'Contattare' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'trigger-1', toId: 'action-2' },
    { fromId: 'action-1', toId: 'action-3' },
  ],
};

// ════════════════════════════════════════════════════════════════
// HR (T29–T31)
// ════════════════════════════════════════════════════════════════

const T29: FlowTemplate = {
  id: 't29-nuovo-dipendente',
  nome: 'Nuovo dipendente → Primo mese guidato',
  categoria: 'hr',
  descrizione: 'Email di benvenuto e quattro attività: accessi, formazione, verifica dopo una settimana e dopo un mese.',
  icona: '🧑‍💼',
  difficolta: 'avanzato',
  triggerTipo: 'dipendente_creato',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'dipendente_creato' }, label: 'Nuovo dipendente' },
    { id: 'action-1', nodeType: 'action', posX: 100, posY: 200, configJson: { action_type: 'invia_email', destinatario: '{{dipendente.email}}', oggetto: 'Benvenuto in azienda, {{dipendente.first_name}}!', corpo: 'Caro/a {{dipendente.first_name}},\n\nSiamo felici di averti nel team!\nNei prossimi giorni riceverai tutte le informazioni necessarie per iniziare.\n\nBenvenuto/a!' }, label: 'Email benvenuto' },
    { id: 'action-2', nodeType: 'action', posX: 400, posY: 200, configJson: { action_type: 'crea_task', titolo: 'Preparare accessi e credenziali: {{dipendente.first_name}} {{dipendente.last_name}}', priorita: 'alta', scadenza_giorni: 1 }, label: 'Accessi' },
    { id: 'action-3', nodeType: 'action', posX: 100, posY: 380, configJson: { action_type: 'crea_task', titolo: 'Formazione iniziale: {{dipendente.first_name}} {{dipendente.last_name}} (ruolo: {{dipendente.role_type}})', priorita: 'alta', scadenza_giorni: 3 }, label: 'Formazione' },
    { id: 'action-4', nodeType: 'action', posX: 400, posY: 380, configJson: { action_type: 'crea_task', titolo: 'Dopo una settimana: come va {{dipendente.first_name}}?', priorita: 'media', scadenza_giorni: 7 }, label: 'Dopo una settimana' },
    { id: 'action-5', nodeType: 'action', posX: 250, posY: 560, configJson: { action_type: 'crea_task', titolo: 'Dopo un mese: fare il punto con: {{dipendente.first_name}} {{dipendente.last_name}}', priorita: 'media', scadenza_giorni: 30 }, label: 'Dopo un mese' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'trigger-1', toId: 'action-2' },
    { fromId: 'action-2', toId: 'action-3' },
    { fromId: 'action-3', toId: 'action-4' },
    { fromId: 'action-4', toId: 'action-5' },
  ],
};

const T30: FlowTemplate = {
  id: 't30-contratto-scadenza',
  nome: 'Contratto in scadenza → Decidi il rinnovo',
  categoria: 'hr',
  descrizione: '30 giorni prima della fine del contratto: attività e avviso a chi segue il personale, email al dipendente.',
  icona: '📄',
  difficolta: 'intermedio',
  triggerTipo: 'contratto_in_scadenza',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'contratto_in_scadenza', giorni_prima: 30 }, label: 'Contratto in scadenza' },
    { id: 'action-1', nodeType: 'action', posX: 100, posY: 200, configJson: { action_type: 'crea_task', titolo: '⚠️ Contratto in scadenza fra 30 giorni: {{dipendente.first_name}} {{dipendente.last_name}} ({{contratto.scadenza}})', priorita: 'alta', scadenza_giorni: 7 }, label: 'Decidere il rinnovo' },
    { id: 'action-2', nodeType: 'action', posX: 400, posY: 200, configJson: { action_type: 'invia_notifica_inapp', titolo: 'Contratto in scadenza: {{dipendente.first_name}} {{dipendente.last_name}}', testo: 'Scade il {{contratto.scadenza}} — {{contratto.giorni_rimanenti}} giorni rimanenti' }, label: 'Avviso al personale' },
    { id: 'action-3', nodeType: 'action', posX: 250, posY: 380, configJson: { action_type: 'invia_email', destinatario: '{{dipendente.email}}', oggetto: 'Il tuo contratto scade il {{contratto.scadenza}}', corpo: 'Caro/a {{dipendente.first_name}},\n\nTi comunichiamo che il tuo contratto scadrà il {{contratto.scadenza}}.\nIl responsabile del personale ti contatterà a breve per discutere del rinnovo.\n\nCordiali saluti' }, label: 'Email dipendente' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'trigger-1', toId: 'action-2' },
    { fromId: 'action-1', toId: 'action-3' },
  ],
};

const T31: FlowTemplate = {
  id: 't31-richiesta-ferie',
  nome: 'Richiesta ferie → Avviso e approvazione',
  categoria: 'hr',
  descrizione: 'Un dipendente chiede le ferie: avviso e un’attività per approvarle e controllare la copertura.',
  icona: '🏖️',
  difficolta: 'base',
  triggerTipo: 'ferie_richiesta',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'ferie_richiesta' }, label: 'Richiesta ferie' },
    { id: 'action-1', nodeType: 'action', posX: 100, posY: 200, configJson: { action_type: 'invia_notifica_inapp', titolo: 'Richiesta ferie: {{dipendente.first_name}} {{dipendente.last_name}}', testo: 'Dal {{richiesta.data_inizio}} al {{richiesta.data_fine}} ({{richiesta.giorni}} giorni)' }, label: 'Avviso al responsabile' },
    { id: 'action-2', nodeType: 'action', posX: 400, posY: 200, configJson: { action_type: 'crea_task', titolo: 'Approva ferie {{dipendente.first_name}} {{dipendente.last_name}}: {{richiesta.data_inizio}} → {{richiesta.data_fine}}', priorita: 'media', scadenza_giorni: 2 }, label: 'Approvazione' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'trigger-1', toId: 'action-2' },
  ],
};

// ════════════════════════════════════════════════════════════════
// TASK (T32)
// ════════════════════════════════════════════════════════════════

const T32: FlowTemplate = {
  id: 't32-task-scaduto',
  nome: 'Attività scaduta → Avviso al responsabile',
  categoria: 'task',
  descrizione: 'Un’attività supera la scadenza senza essere chiusa: avviso con il titolo e i giorni di ritardo.',
  icona: '⏰',
  difficolta: 'base',
  triggerTipo: 'task_scaduto',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'task_scaduto' }, label: 'Attività scaduta' },
    { id: 'action-1', nodeType: 'action', posX: 250, posY: 200, configJson: { action_type: 'invia_notifica_inapp', titolo: '⚠️ Attività scaduta: {{task.title}}', testo: 'In ritardo di {{task.giorni_ritardo}} giorni.' }, label: 'Avviso al responsabile' },
  ],
  connections: [{ fromId: 'trigger-1', toId: 'action-1' }],
};

// ════════════════════════════════════════════════════════════════
// GENERALE / REPORT SCHEDULATI (T33–T35)
// ════════════════════════════════════════════════════════════════

const T33: FlowTemplate = {
  id: 't33-report-giornaliero',
  nome: 'Ogni mattina → Promemoria della giornata',
  categoria: 'generale',
  descrizione: 'Ogni mattina un avviso che ricorda di guardare attività in scadenza e appuntamenti di oggi.',
  icona: '📊',
  difficolta: 'base',
  triggerTipo: 'cron_giornaliero',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'cron_giornaliero' }, label: 'Ogni mattina' },
    { id: 'action-1', nodeType: 'action', posX: 250, posY: 200, configJson: { action_type: 'invia_notifica_inapp', titolo: '☀️ Buongiorno: il punto di oggi', testo: 'Guarda le attività in scadenza e gli appuntamenti di oggi.' }, label: 'Promemoria' },
  ],
  connections: [{ fromId: 'trigger-1', toId: 'action-1' }],
};

const T34: FlowTemplate = {
  id: 't34-report-settimanale',
  nome: 'Ogni lunedì → Punto sulle vendite',
  categoria: 'generale',
  descrizione: 'Ogni lunedì un’attività e un avviso per rivedere trattative aperte, preventivi in attesa e contatti nuovi.',
  icona: '📈',
  difficolta: 'intermedio',
  triggerTipo: 'cron_settimanale',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'cron_settimanale', giorno: 'lunedi' }, label: 'Ogni lunedì' },
    { id: 'action-1', nodeType: 'action', posX: 250, posY: 200, configJson: { action_type: 'crea_task', titolo: 'Punto vendite: trattative aperte, preventivi in attesa, contatti nuovi', priorita: 'media', scadenza_giorni: 1 }, label: 'Punto sulle vendite' },
    { id: 'action-2', nodeType: 'action', posX: 250, posY: 380, configJson: { action_type: 'invia_notifica_inapp', titolo: '📈 Punto vendite della settimana', testo: 'Rivedi trattative aperte e preventivi senza risposta.' }, label: 'Avviso' },
  ],
  connections: [{ fromId: 'trigger-1', toId: 'action-1' }, { fromId: 'trigger-1', toId: 'action-2' }],
};

const T35: FlowTemplate = {
  id: 't35-report-mensile',
  nome: 'Ogni mese → Punto sui conti',
  categoria: 'generale',
  descrizione: 'Il primo del mese un’attività e un avviso per rivedere fatturato, margini, incassi e cantieri aperti.',
  icona: '📋',
  difficolta: 'avanzato',
  triggerTipo: 'cron_mensile',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'cron_mensile', giorno_mese: 1 }, label: 'Ogni primo del mese' },
    { id: 'action-1', nodeType: 'action', posX: 250, posY: 200, configJson: { action_type: 'crea_task', titolo: 'Punto del mese: fatturato, margini, incassi e cantieri aperti', priorita: 'media', scadenza_giorni: 5 }, label: 'Punto sui conti' },
    { id: 'action-2', nodeType: 'action', posX: 250, posY: 380, configJson: { action_type: 'invia_notifica_inapp', titolo: '📋 Punto del mese', testo: 'Apri il Controllo di gestione e rivedi fatturato, margini e incassi.' }, label: 'Avviso' },
  ],
  connections: [{ fromId: 'trigger-1', toId: 'action-1' }, { fromId: 'trigger-1', toId: 'action-2' }],
};

// ════════════════════════════════════════════════════════════════
// EXPORT
// ════════════════════════════════════════════════════════════════

// ════════════════════════════════════════════════════════════════
// SPRINT 4A — Template verticali imprese edili (T36–T45)
// ════════════════════════════════════════════════════════════════

const T36: FlowTemplate = {
  id: 't36-lead-facebook-preventivo',
  nome: 'Contatto da Facebook → Bozza di preventivo',
  categoria: 'crm',
  descrizione: 'Arriva un contatto da Facebook: viene assegnato, nasce la bozza di preventivo e dopo un’ora riceve un WhatsApp.',
  icona: '🏆',
  difficolta: 'intermedio',
  triggerTipo: 'campagna_facebook_lead',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50,  configJson: { trigger_type: 'campagna_facebook_lead' }, label: 'Contatto da Facebook' },
    { id: 'action-1', nodeType: 'action',  posX: 250, posY: 200, configJson: { action_type: 'assegna_agente', entity_type: 'contacts', entity_id: '{{contatto.id}}', strategia: 'round_robin' }, label: 'Assegna venditore' },
    { id: 'action-2', nodeType: 'action',  posX: 250, posY: 350, configJson: { action_type: 'crea_bozza_preventivo', cliente_id: '{{contatto.id}}', titolo: 'Preventivo {{contatto.full_name}}', validita_giorni: 30 }, label: 'Crea bozza preventivo' },
    { id: 'delay-1',  nodeType: 'delay',   posX: 250, posY: 500, configJson: { delay_type: 'attendi', ore: 1 }, label: 'Attendi 1 ora' },
    { id: 'action-3', nodeType: 'action',  posX: 250, posY: 650, configJson: { action_type: 'invia_whatsapp', numero: '{{contatto.phone}}', messaggio: 'Ciao {{contatto.first_name}}! 👋 Ho ricevuto la tua richiesta. Ti contatterò a breve per un preventivo personalizzato.' }, label: 'WhatsApp benvenuto' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'action-1',  toId: 'action-2' },
    { fromId: 'action-2',  toId: 'delay-1'  },
    { fromId: 'delay-1',   toId: 'action-3' },
  ],
};

const T37: FlowTemplate = {
  id: 't37-promemoria-appuntamento-triplo',
  nome: 'Appuntamento → Tre promemoria',
  categoria: 'crm',
  descrizione: 'Email di conferma subito, WhatsApp 24 ore prima e SMS un’ora prima dell’appuntamento.',
  icona: '📅',
  difficolta: 'intermedio',
  triggerTipo: 'appuntamento_creato',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50,  configJson: { trigger_type: 'appuntamento_creato' }, label: 'Appuntamento prenotato' },
    { id: 'action-1', nodeType: 'action',  posX: 250, posY: 200, configJson: { action_type: 'invia_email', destinatario: '{{contatto.email}}', oggetto: 'Conferma appuntamento — {{appuntamento.appointment_date}}', corpo: 'Gentile {{contatto.first_name}},\n\nconfermiamo il tuo appuntamento per il {{appuntamento.appointment_date}} alle {{appuntamento.appointment_time}}.\n\nCordiali saluti' }, label: 'Email conferma' },
    { id: 'delay-1',  nodeType: 'delay',   posX: 250, posY: 350, configJson: { delay_tipo: 'prima_appuntamento', delay_ore: 24 }, label: '24 ore prima' },
    { id: 'action-2', nodeType: 'action',  posX: 250, posY: 500, configJson: { action_type: 'invia_whatsapp', numero: '{{contatto.phone}}', messaggio: '📅 Promemoria: domani hai un appuntamento con noi alle {{appuntamento.appointment_time}}. Ti aspettiamo!' }, label: 'WhatsApp del giorno prima' },
    { id: 'delay-2',  nodeType: 'delay',   posX: 250, posY: 650, configJson: { delay_tipo: 'prima_appuntamento', delay_ore: 1 }, label: 'Un’ora prima' },
    { id: 'action-3', nodeType: 'action',  posX: 250, posY: 800, configJson: { action_type: 'invia_sms', numero: '{{contatto.phone}}', testo: 'Tra 1 ora ti aspettiamo! Hai domande? Rispondi a questo SMS.' }, label: 'SMS un’ora prima' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'action-1',  toId: 'delay-1'  },
    { fromId: 'delay-1',   toId: 'action-2' },
    { fromId: 'action-2',  toId: 'delay-2'  },
    { fromId: 'delay-2',   toId: 'action-3' },
  ],
};

const T38: FlowTemplate = {
  id: 't38-followup-preventivo-non-risposto',
  nome: 'Preventivo senza risposta → Tre richiami',
  categoria: 'preventivi',
  descrizione: 'Dopo 3 giorni un WhatsApp, dopo altri 5 un’email, dopo altri 10 un’attività per telefonare. Si ferma da solo se il cliente risponde al preventivo.',
  icona: '💰',
  difficolta: 'avanzato',
  triggerTipo: 'preventivo_senza_risposta',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger',   posX: 250, posY: 50,  configJson: { trigger_type: 'preventivo_senza_risposta', giorni_senza_risposta: 3 }, label: 'Preventivo senza risposta da 3 giorni' },
    { id: 'action-1',  nodeType: 'action',    posX: 250, posY: 350, configJson: { action_type: 'invia_whatsapp', numero: '{{contatto.phone}}', messaggio: 'Ciao {{preventivo.client_name}}! 👋 Hai avuto modo di vedere il preventivo che ti abbiamo inviato? Siamo disponibili per qualsiasi domanda.' }, label: 'WhatsApp al cliente' },
    { id: 'delay-2',   nodeType: 'delay',     posX: 250, posY: 500, configJson: { delay_type: 'attendi', giorni: 5 }, label: 'Attendi 5 giorni' },
    { id: 'action-2',  nodeType: 'action',    posX: 250, posY: 650, configJson: { action_type: 'invia_email', destinatario: '{{preventivo.client_email}}', oggetto: 'Il suo preventivo {{preventivo.quote_number}}: ha qualche domanda?', corpo: 'Gentile {{preventivo.client_name}},\n\nle abbiamo inviato il preventivo {{preventivo.quote_number}} da €{{preventivo.total}}. Se vuole rivederlo insieme o ha dei dubbi, ci scriva: siamo a disposizione.\n\nCordiali saluti' }, label: 'Email di richiamo' },
    { id: 'delay-3',   nodeType: 'delay',     posX: 250, posY: 800, configJson: { delay_type: 'attendi', giorni: 10 }, label: 'Attendi 10 giorni' },
    { id: 'action-3',  nodeType: 'action',    posX: 250, posY: 950, configJson: { action_type: 'crea_task', titolo: '📞 Richiama {{preventivo.client_name}}: preventivo {{preventivo.quote_number}} senza risposta', priorita: 'media', scadenza_giorni: 1 }, label: 'Telefonata' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1'  },
    { fromId: 'action-1',  toId: 'delay-2'   },
    { fromId: 'delay-2',   toId: 'action-2'  },
    { fromId: 'action-2',  toId: 'delay-3'   },
    { fromId: 'delay-3',   toId: 'action-3'  },
  ],
};

const T39: FlowTemplate = {
  id: 't39-preventivo-accettato-ordine',
  nome: 'Preventivo accettato → Ordine e materiali',
  categoria: 'preventivi',
  descrizione: 'Preventivo accettato: bozza d’ordine, avviso, attività per i materiali ed email di conferma al cliente.',
  icona: '✅',
  difficolta: 'intermedio',
  triggerTipo: 'preventivo_accettato',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50,  configJson: { trigger_type: 'preventivo_accettato' }, label: 'Preventivo accettato' },
    { id: 'action-1',  nodeType: 'action',  posX: 100, posY: 200, configJson: { action_type: 'crea_bozza_ordine', cliente_id: '{{preventivo.contact_id}}', titolo: 'Ordine da prev. {{preventivo.quote_number}}', importo: '{{preventivo.total}}' }, label: 'Crea ordine' },
    { id: 'action-2',  nodeType: 'action',  posX: 400, posY: 200, configJson: { action_type: 'invia_notifica_inapp', titolo: '✅ Preventivo accettato!', testo: '{{preventivo.client_name}} ha accettato il preventivo da €{{preventivo.total}}' }, label: 'Notifica responsabile' },
    { id: 'action-3',  nodeType: 'action',  posX: 250, posY: 380, configJson: { action_type: 'crea_task', titolo: '📦 Raccolta materiali per {{preventivo.client_name}}', priorita: 'alta', scadenza_giorni: 3 }, label: 'Materiali' },
    { id: 'action-4',  nodeType: 'action',  posX: 250, posY: 530, configJson: { action_type: 'invia_email', destinatario: '{{preventivo.client_email}}', oggetto: '✅ Ordine confermato — Ci vediamo presto!', corpo: 'Gentile {{preventivo.client_name}},\n\nAbbiamo ricevuto la conferma. Stiamo preparando il tuo ordine e ti contatteremo a breve per confermare la data di inizio lavori.\n\nCordiali saluti' }, label: 'Email conferma cliente' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'trigger-1', toId: 'action-2' },
    { fromId: 'action-1',  toId: 'action-3' },
    { fromId: 'action-3',  toId: 'action-4' },
  ],
};

const T40: FlowTemplate = {
  id: 't40-manutenzione-scadenza-30gg',
  nome: 'Manutenzione in scadenza → Invita a prenotare',
  categoria: 'assistenza',
  descrizione: '30 giorni prima un WhatsApp, 15 giorni prima un’email, 7 giorni prima un’attività all’ufficio per sentire il cliente.',
  icona: '🔧',
  difficolta: 'avanzato',
  triggerTipo: 'manutenzione_in_scadenza',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50,  configJson: { trigger_type: 'manutenzione_in_scadenza', giorni_prima: 30 }, label: '30 giorni prima' },
    { id: 'action-1',  nodeType: 'action',  posX: 250, posY: 200, configJson: { action_type: 'invia_whatsapp', numero: '{{contatto.phone}}', messaggio: '🔧 Gentile {{contatto.first_name}}, la manutenzione del tuo impianto è in scadenza tra 30 giorni. Prenota subito il tuo appuntamento rispondendo a questo messaggio!' }, label: 'WhatsApp al cliente' },
    { id: 'delay-1',   nodeType: 'delay',   posX: 250, posY: 350, configJson: { delay_type: 'attendi', giorni: 15 }, label: 'Attendi 15 giorni' },
    { id: 'action-2',  nodeType: 'action',  posX: 250, posY: 500, configJson: { action_type: 'invia_email', destinatario: '{{contatto.email}}', oggetto: 'Manutenzione impianto in scadenza tra 15 giorni', corpo: 'Gentile {{contatto.first_name}},\n\nLa manutenzione programmata del tuo impianto è prevista tra 15 giorni. La invitiamo a contattarci per fissare l\'appuntamento.\n\nCordiali saluti' }, label: 'Email 15 giorni prima' },
    { id: 'delay-2',   nodeType: 'delay',   posX: 250, posY: 650, configJson: { delay_type: 'attendi', giorni: 8 }, label: 'Attendi 8 giorni' },
    { id: 'action-3',  nodeType: 'action',  posX: 250, posY: 800, configJson: { action_type: 'crea_task', titolo: '⚠️ Verificare se {{contatto.full_name}} ha prenotato la manutenzione (mancano 7 giorni)', priorita: 'alta', scadenza_giorni: 1 }, label: 'Attività all’ufficio' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'action-1',  toId: 'delay-1'  },
    { fromId: 'delay-1',   toId: 'action-2' },
    { fromId: 'action-2',  toId: 'delay-2'  },
    { fromId: 'delay-2',   toId: 'action-3' },
  ],
};

const T41: FlowTemplate = {
  id: 't41-fattura-scaduta-solleciti',
  nome: 'Fattura scaduta → Solleciti fino a 30 giorni',
  categoria: 'fatturazione',
  descrizione: 'Email, WhatsApp dopo 5 giorni, email più decisa dopo 15, attività per la pratica legale dopo 30. Si ferma da solo se la fattura viene pagata.',
  icona: '🚨',
  difficolta: 'avanzato',
  triggerTipo: 'fattura_scaduta',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50,   configJson: { trigger_type: 'fattura_scaduta' }, label: 'Fattura scaduta' },
    { id: 'action-1',  nodeType: 'action',  posX: 250, posY: 200,  configJson: { action_type: 'invia_email', destinatario: '{{fattura.client_email}}', oggetto: 'Promemoria pagamento fattura n. {{fattura.invoice_number}}', corpo: 'Gentile {{fattura.client_company_name}},\n\nLa fattura n. {{fattura.invoice_number}} da €{{fattura.total}} risulta scaduta. La invitiamo a procedere al pagamento.\n\nCordiali saluti' }, label: 'Email gentile (subito)' },
    { id: 'delay-1',   nodeType: 'delay',   posX: 250, posY: 350,  configJson: { delay_type: 'attendi', giorni: 5 }, label: 'Attendi 5 giorni' },
    { id: 'action-2',  nodeType: 'action',  posX: 250, posY: 500,  configJson: { action_type: 'invia_whatsapp', numero: '{{contatto.phone}}', messaggio: '💳 Gentile {{fattura.client_company_name}}, la fattura n.{{fattura.invoice_number}} da €{{fattura.total}} risulta ancora non pagata. La invitiamo a regolarizzare al più presto.' }, label: 'WhatsApp (giorno 5)' },
    { id: 'delay-2',   nodeType: 'delay',   posX: 250, posY: 650,  configJson: { delay_type: 'attendi', giorni: 10 }, label: 'Attendi 10 giorni' },
    { id: 'action-3',  nodeType: 'action',  posX: 250, posY: 800,  configJson: { action_type: 'invia_email', destinatario: '{{fattura.client_email}}', oggetto: '⚠️ URGENTE — Fattura {{fattura.invoice_number}} ancora da pagare', corpo: 'Gentile Cliente,\n\nNonostante i precedenti solleciti, la fattura n. {{fattura.invoice_number}} da €{{fattura.total}} risulta ancora insoluta. Se non riceveremo il pagamento entro 48 ore, ci vedremo costretti ad adottare misure legali.\n\nCordiali saluti' }, label: 'Email urgente (giorno 15)' },
    { id: 'delay-3',   nodeType: 'delay',   posX: 250, posY: 950,  configJson: { delay_type: 'attendi', giorni: 15 }, label: 'Attendi 15 giorni' },
    { id: 'action-4',  nodeType: 'action',  posX: 100, posY: 1100, configJson: { action_type: 'crea_task', titolo: '⚖️ Pratica legale: {{fattura.client_company_name}} — Fattura {{fattura.invoice_number}} €{{fattura.total}}', priorita: 'urgente', scadenza_giorni: 1 }, label: 'Pratica legale (giorno 30)' },
    { id: 'action-5',  nodeType: 'action',  posX: 400, posY: 1100, configJson: { action_type: 'invia_notifica_inapp', titolo: '🔴 Fattura non pagata da 30 giorni', testo: '{{fattura.client_company_name}} — Fattura {{fattura.invoice_number}} €{{fattura.total}}' }, label: 'Avviso (giorno 30)' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'action-1',  toId: 'delay-1'  },
    { fromId: 'delay-1',   toId: 'action-2' },
    { fromId: 'action-2',  toId: 'delay-2'  },
    { fromId: 'delay-2',   toId: 'action-3' },
    { fromId: 'action-3',  toId: 'delay-3'  },
    { fromId: 'delay-3',   toId: 'action-4' },
    { fromId: 'delay-3',   toId: 'action-5' },
  ],
};

const T42: FlowTemplate = {
  id: 't42-recensione-post-lavori',
  nome: 'Lavori finiti → Chiedi una recensione',
  categoria: 'crm',
  descrizione: 'Tre giorni dopo la fine dei lavori: WhatsApp con il collegamento alle recensioni Google. Il contatto resta segnato con «recensione richiesta».',
  icona: '⭐',
  difficolta: 'base',
  triggerTipo: 'cantiere_lavori_conclusi',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50,  configJson: { trigger_type: 'cantiere_lavori_conclusi' }, label: 'Lavori completati' },
    { id: 'delay-1',   nodeType: 'delay',   posX: 250, posY: 200, configJson: { delay_type: 'attendi', giorni: 3 }, label: 'Attendi 3 giorni' },
    { id: 'action-1',  nodeType: 'action',  posX: 250, posY: 350, configJson: { action_type: 'invia_whatsapp', numero: '{{contatto.phone}}', messaggio: '⭐ Gentile {{contatto.first_name}}, speriamo che i lavori siano stati di suo gradimento! Se è soddisfatto, ci farebbe molto piacere ricevere una recensione Google: [incolla qui il link alle tue recensioni Google] — Grazie mille!' }, label: 'WhatsApp link recensione' },
    { id: 'action-2',  nodeType: 'action',  posX: 250, posY: 500, configJson: { action_type: 'aggiungi_tag', tags: ['recensione_richiesta'] }, label: 'Tag recensione richiesta' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'delay-1'  },
    { fromId: 'delay-1',   toId: 'action-1' },
    { fromId: 'action-1',  toId: 'action-2' },
  ],
};

const T43: FlowTemplate = {
  id: 't43-rinnovo-contratto-manutenzione',
  nome: 'Contratto di manutenzione → Proponi il rinnovo',
  categoria: 'assistenza',
  descrizione: '60 giorni prima della fine: email con la proposta, dopo 15 giorni la chiamata dell’assistente vocale, poi un’attività per verificare com’è andata.',
  icona: '🔄',
  difficolta: 'avanzato',
  triggerTipo: 'contratto_manutenzione_in_scadenza',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50,  configJson: { trigger_type: 'contratto_manutenzione_in_scadenza', giorni_prima: 60 }, label: '60 giorni prima' },
    { id: 'action-1',  nodeType: 'action',  posX: 250, posY: 200, configJson: { action_type: 'invia_email', destinatario: '{{contatto.email}}', oggetto: 'Proposta rinnovo contratto manutenzione', corpo: 'Gentile {{contatto.first_name}},\n\nIl suo contratto di manutenzione scadrà tra 60 giorni ({{contratto.data_scadenza}}).\n\nSiamo lieti di proporle il rinnovo. La contatteremo a breve.\n\nCordiali saluti' }, label: 'Email proposta rinnovo' },
    { id: 'delay-1',   nodeType: 'delay',   posX: 250, posY: 350, configJson: { delay_type: 'attendi', giorni: 15 }, label: 'Attendi 15 giorni' },
    { id: 'action-2',  nodeType: 'action',  posX: 250, posY: 500, configJson: { action_type: 'chiama_ai', ai_agent_id: '' }, label: 'Chiamata dell’assistente vocale' },
    { id: 'delay-2',   nodeType: 'delay',   posX: 250, posY: 650, configJson: { delay_type: 'attendi', giorni: 5 }, label: 'Attendi 5 giorni' },
    { id: 'action-3',  nodeType: 'action',  posX: 250, posY: 800, configJson: { action_type: 'crea_task', titolo: 'Verificare il rinnovo della manutenzione di {{contatto.full_name}}', priorita: 'alta', scadenza_giorni: 2 }, label: 'Verifica del rinnovo' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'action-1',  toId: 'delay-1'  },
    { fromId: 'delay-1',   toId: 'action-2' },
    { fromId: 'action-2',  toId: 'delay-2'  },
    { fromId: 'delay-2',   toId: 'action-3' },
  ],
};

const T44: FlowTemplate = {
  id: 't44-onboarding-nuovo-operaio',
  nome: 'Nuovo operaio → DPI, formazione e accesso',
  categoria: 'hr',
  descrizione: 'Nuova persona in squadra: consegna DPI, formazione sulla sicurezza, accesso all’Area Campo ed email di benvenuto.',
  icona: '👷',
  difficolta: 'intermedio',
  triggerTipo: 'dipendente_creato',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50,  configJson: { trigger_type: 'dipendente_creato' }, label: 'Nuovo dipendente' },
    { id: 'action-1',  nodeType: 'action',  posX: 100, posY: 200, configJson: { action_type: 'crea_task', titolo: '🦺 Consegna DPI a {{dipendente.first_name}} {{dipendente.last_name}}', priorita: 'alta', scadenza_giorni: 1, note: 'Consegnare: elmetto, guanti, scarpe antinfortunistiche, gilet' }, label: 'Consegna DPI' },
    { id: 'action-2',  nodeType: 'action',  posX: 400, posY: 200, configJson: { action_type: 'crea_task', titolo: '📚 Formazione sicurezza: {{dipendente.first_name}} {{dipendente.last_name}}', priorita: 'alta', scadenza_giorni: 3, note: 'Corsi obbligatori: sicurezza base, primo soccorso, antincendio' }, label: 'Formazione sicurezza' },
    { id: 'action-3',  nodeType: 'action',  posX: 250, posY: 380, configJson: { action_type: 'crea_task', titolo: '💻 Preparare l’accesso all’Area Campo: {{dipendente.first_name}} {{dipendente.last_name}}', priorita: 'media', scadenza_giorni: 2 }, label: 'Accesso Area Campo' },
    { id: 'action-4',  nodeType: 'action',  posX: 250, posY: 530, configJson: { action_type: 'invia_email', destinatario: '{{dipendente.email}}', oggetto: '👋 Benvenuto in squadra, {{dipendente.first_name}}!', corpo: 'Ciao {{dipendente.first_name}},\n\nBenvenuto! Siamo felici di averti con noi.\n\nPuoi accedere all\'Area Campo dal link che riceverai separatamente. In caso di domande contatta il tuo responsabile.\n\nIn bocca al lupo!' }, label: 'Email benvenuto' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'trigger-1', toId: 'action-2' },
    { fromId: 'action-1',  toId: 'action-3' },
    { fromId: 'action-3',  toId: 'action-4' },
  ],
};

const T45: FlowTemplate = {
  id: 't45-alert-costo-anomalo',
  nome: 'Costo insolito → Approva entro 24 ore',
  categoria: 'fatturazione',
  descrizione: 'Un costo oltre 500 €: avviso e un’attività per approvarlo entro il giorno dopo.',
  icona: '💸',
  difficolta: 'base',
  triggerTipo: 'costo_registrato',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50,  configJson: { trigger_type: 'costo_registrato', importo_minimo: 500 }, label: 'Costo > €500 registrato' },
    { id: 'action-1',  nodeType: 'action',  posX: 250, posY: 200, configJson: { action_type: 'invia_notifica_inapp', titolo: '⚠️ Costo insolito registrato: €{{costo.importo}}', testo: 'Categoria: {{costo.categoria}} — Descrizione: {{costo.descrizione}}' }, label: 'Avviso' },
    { id: 'action-2',  nodeType: 'action',  posX: 250, posY: 350, configJson: { action_type: 'crea_task', titolo: '✅ Approvare il costo €{{costo.importo}} — {{costo.descrizione}}', priorita: 'alta', scadenza_giorni: 1, note: 'Verifica se il costo è autorizzato. In caso contrario: senti chi lo ha registrato.' }, label: 'Approvazione entro 24 ore' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'action-1',  toId: 'action-2' },
  ],
};

const T46: FlowTemplate = {
  id: 't46-assegna-venditore-zona',
  nome: 'Assegna venditore per zona',
  categoria: 'crm',
  descrizione: 'Quando arriva un nuovo contatto di una determinata zona (regione, provincia o città), assegnalo in automatico al venditore di quella zona. Scegli la zona nella partenza (es. Regione = Lombardia) e il venditore nel passo successivo; duplica l\'automazione per ogni zona.',
  icona: '📍',
  difficolta: 'base',
  triggerTipo: 'contatto_creato',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'contatto_creato', trigger_filters: { logic: 'AND', conditions: [{ id: 'cond-zona', field: 'region', operator: 'equals', value: 'Lombardia' }] } }, label: 'Nuovo contatto (zona)' },
    { id: 'action-1', nodeType: 'action', posX: 250, posY: 200, configJson: { action_type: 'assegna_agente', entity_type: 'contacts', entity_id: '{{contatto.id}}', strategia: 'specifico', agente_id: '' }, label: 'Assegna al venditore di zona' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
  ],
};


// ── 07/12/2026 · Construction: four standard templates on events with a real, verified producer ──
// (order_installation_date_set: fire_order_automation; hr_document_expiring: hr-check-scadenze;
//  cost_due and cron_weekly: check-scheduled-triggers). Every task has a due date of its own: none of
//  these flows starts from overdue tasks, so they can't create chains.
const T47: FlowTemplate = {
  id: 't47-data-posa-preparazione',
  nome: 'Data di posa fissata → Prepara materiali e squadra',
  categoria: 'cantieri',
  descrizione: 'Quando una commessa riceve la data di installazione: due attività, controllare i materiali e confermare la squadra prima del giorno.',
  icona: '📅',
  difficolta: 'base',
  triggerTipo: 'commessa_data_installazione',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'commessa_data_installazione', item_id: 'commessa_data_installazione' }, label: 'Data di posa fissata' },
    { id: 'action-1', nodeType: 'action', posX: 100, posY: 220, configJson: { action_type: 'crea_task', item_id: 'crea_task', titolo: 'Controllare i materiali per la posa {{order_code}} del {{expected_date}}', priorita: 'alta', scadenza_giorni: 2 }, label: 'Controllo materiali' },
    { id: 'action-2', nodeType: 'action', posX: 400, posY: 220, configJson: { action_type: 'crea_task', item_id: 'crea_task', titolo: 'Confermare squadra e mezzi per la posa {{order_code}} del {{expected_date}}', priorita: 'alta', scadenza_giorni: 2 }, label: 'Conferma squadra' },
  ],
  connections: [
    { fromId: 'trigger-1', toId: 'action-1' },
    { fromId: 'trigger-1', toId: 'action-2' },
  ],
};

const T48: FlowTemplate = {
  id: 't48-documento-personale-scadenza',
  nome: 'Documento del personale in scadenza → Rinnovo',
  categoria: 'hr',
  descrizione: 'Formazione, visita medica o altro documento di una persona in scadenza: un’attività all’ufficio per rinnovarlo in tempo.',
  icona: '🪪',
  difficolta: 'base',
  triggerTipo: 'documento_hr_in_scadenza',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'documento_hr_in_scadenza', item_id: 'documento_hr_in_scadenza' }, label: 'Documento in scadenza' },
    { id: 'action-1', nodeType: 'action', posX: 250, posY: 220, configJson: { action_type: 'crea_task', item_id: 'crea_task', titolo: 'Rinnovare {{documento.titolo}} di {{dipendente.nome}} (scade il {{documento.scadenza}})', priorita: 'alta', scadenza_giorni: 5 }, label: 'Attività di rinnovo' },
  ],
  connections: [{ fromId: 'trigger-1', toId: 'action-1' }],
};

const T49: FlowTemplate = {
  id: 't49-spesa-in-scadenza',
  nome: 'Spesa da pagare in scadenza → Promemoria amministrazione',
  categoria: 'fatturazione',
  descrizione: 'Una spesa non pagata scade entro 7 giorni: un promemoria all’amministrazione con nome, importo e data.',
  icona: '💶',
  difficolta: 'base',
  triggerTipo: 'costo_in_scadenza',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'costo_in_scadenza', item_id: 'costo_in_scadenza', days_before: 7 }, label: 'Spesa in scadenza' },
    { id: 'action-1', nodeType: 'action', posX: 250, posY: 220, configJson: { action_type: 'crea_task', item_id: 'crea_task', titolo: 'Pagare {{name}} · {{amount}} € entro il {{due_date}}', priorita: 'alta', scadenza_giorni: 3 }, label: 'Promemoria pagamento' },
  ],
  connections: [{ fromId: 'trigger-1', toId: 'action-1' }],
};

const T50: FlowTemplate = {
  id: 't50-giro-settimanale-cantieri',
  nome: 'Giro settimanale dei cantieri',
  categoria: 'cantieri',
  descrizione: 'Ogni settimana un’attività per rivedere cantieri in ritardo, materiali mancanti e rapportini aperti, prima di programmare.',
  icona: '🗓️',
  difficolta: 'base',
  triggerTipo: 'cron_settimanale',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'cron_settimanale', item_id: 'cron_settimanale', giorno: 'lunedi' }, label: 'Ogni lunedì mattina' },
    { id: 'action-1', nodeType: 'action', posX: 250, posY: 220, configJson: { action_type: 'crea_task', item_id: 'crea_task', titolo: 'Giro settimanale: cantieri in ritardo, materiali mancanti, rapportini aperti', priorita: 'media', scadenza_giorni: 1 }, label: 'Attività del lunedì' },
  ],
  connections: [{ fromId: 'trigger-1', toId: 'action-1' }],
};


// 07/12/2026 · Goods received (carico_magazzino): fixed producer (automation-carico-magazzino.sql)
const T51: FlowTemplate = {
  id: 't51-merce-arrivata',
  nome: 'Merce arrivata → Controllo e sistemazione',
  categoria: 'magazzino',
  descrizione: 'Ogni carico in magazzino (non i rientri dal cantiere): un’attività per controllare la merce e portarla dove serve.',
  icona: '📦',
  difficolta: 'base',
  triggerTipo: 'carico_magazzino',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'carico_magazzino', item_id: 'carico_magazzino' }, label: 'Merce caricata' },
    { id: 'action-1', nodeType: 'action', posX: 250, posY: 220, configJson: { action_type: 'crea_task', item_id: 'crea_task', titolo: 'Merce arrivata: {{quantity}} {{unita}} di {{prodotto}} per {{destinazione}} · controllare e sistemare', priorita: 'media', scadenza_giorni: 1 }, label: 'Controllo merce' },
  ],
  connections: [{ fromId: 'trigger-1', toId: 'action-1' }],
};

// 18/12/2026 · Partenze già funzionanti che non avevano ancora un modello. Solo attività interne.
const T52: FlowTemplate = {
  id: 't52-scadenza-sicurezza',
  nome: 'Sicurezza in scadenza → Rinnova in tempo',
  categoria: 'cantieri',
  descrizione: 'DURC, POS delle ditte, formazione o verifiche in scadenza su un cantiere: un’attività per rinnovarli prima di restare scoperti.',
  icona: '🦺',
  difficolta: 'base',
  triggerTipo: 'scadenza_sicurezza',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'scadenza_sicurezza' }, label: 'Scadenza della sicurezza' },
    { id: 'action-1', nodeType: 'action', posX: 250, posY: 220, configJson: { action_type: 'crea_task', titolo: 'Rinnovare {{scadenza.cosa}} entro il {{scadenza.data}}', priorita: 'alta', scadenza_giorni: 3 }, label: 'Attività di rinnovo' },
  ],
  connections: [{ fromId: 'trigger-1', toId: 'action-1' }],
};

const T53: FlowTemplate = {
  id: 't53-documento-azienda-scadenza',
  nome: 'Documento dell’azienda in scadenza → Rinnovo',
  categoria: 'generale',
  descrizione: 'Attestazione SOA, polizza, iscrizione o certificazione in scadenza: un’attività all’ufficio per rinnovarla.',
  icona: '📑',
  difficolta: 'base',
  triggerTipo: 'documento_azienda_in_scadenza',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'documento_azienda_in_scadenza' }, label: 'Documento in scadenza' },
    { id: 'action-1', nodeType: 'action', posX: 250, posY: 220, configJson: { action_type: 'crea_task', titolo: 'Rinnovare {{documento.titolo}} (scade il {{documento.scadenza}})', priorita: 'alta', scadenza_giorni: 5 }, label: 'Attività di rinnovo' },
  ],
  connections: [{ fromId: 'trigger-1', toId: 'action-1' }],
};

const T54: FlowTemplate = {
  id: 't54-trattativa-ferma',
  nome: 'Trattativa ferma → Risentire il cliente',
  categoria: 'crm',
  descrizione: 'Una trattativa aperta non si muove da 15 giorni: un’attività per risentire il cliente prima di perderla.',
  icona: '⏳',
  difficolta: 'base',
  triggerTipo: 'opportunita_stale',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'opportunita_stale', stale_days: 15 }, label: 'Trattativa ferma da 15 giorni' },
    { id: 'action-1', nodeType: 'action', posX: 250, posY: 220, configJson: { action_type: 'crea_task', titolo: 'Risentire {{contatto.full_name}}: trattativa ferma da 15 giorni', priorita: 'alta', scadenza_giorni: 1 }, label: 'Risentire il cliente' },
  ],
  connections: [{ fromId: 'trigger-1', toId: 'action-1' }],
};

const T55: FlowTemplate = {
  id: 't55-preventivo-mai-inviato',
  nome: 'Preventivo pronto ma mai inviato → Sbloccalo',
  categoria: 'preventivi',
  descrizione: 'Un preventivo resta preparato e non inviato per 3 giorni: un’attività per controllarlo e mandarlo.',
  icona: '📤',
  difficolta: 'base',
  triggerTipo: 'situazione_che_dura',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'situazione_che_dura', situazione: 'preventivo_non_inviato', giorni: 3 }, label: 'Preventivo mai inviato da 3 giorni' },
    { id: 'action-1', nodeType: 'action', posX: 250, posY: 220, configJson: { action_type: 'crea_task', titolo: 'Controllare e inviare il preventivo {{preventivo.quote_number}} di {{preventivo.client_name}}', priorita: 'alta', scadenza_giorni: 1 }, label: 'Invio del preventivo' },
  ],
  connections: [{ fromId: 'trigger-1', toId: 'action-1' }],
};

const T56: FlowTemplate = {
  id: 't56-commessa-ferma',
  nome: 'Commessa ferma → Capire cosa blocca',
  categoria: 'ordini',
  descrizione: 'Una commessa resta nello stesso stato per 10 giorni: un’attività per capire cosa la blocca.',
  icona: '🚦',
  difficolta: 'base',
  triggerTipo: 'situazione_che_dura',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'situazione_che_dura', situazione: 'commessa_ferma', giorni: 10 }, label: 'Commessa ferma da 10 giorni' },
    { id: 'action-1', nodeType: 'action', posX: 250, posY: 220, configJson: { action_type: 'crea_task', titolo: 'Commessa {{ordine.order_code}} ferma da {{giorni_fermo}} giorni: capire cosa la blocca', priorita: 'alta', scadenza_giorni: 1 }, label: 'Sblocco commessa' },
  ],
  connections: [{ fromId: 'trigger-1', toId: 'action-1' }],
};

const T57: FlowTemplate = {
  id: 't57-candidato-assunto',
  nome: 'Candidato assunto → Prepara l’ingresso',
  categoria: 'hr',
  descrizione: 'Una persona viene assunta: attività per contratto, visita medica e DPI prima del primo giorno.',
  icona: '🤝',
  difficolta: 'base',
  triggerTipo: 'candidato_assunto',
  nodes: [
    { id: 'trigger-1', nodeType: 'trigger', posX: 250, posY: 50, configJson: { trigger_type: 'candidato_assunto' }, label: 'Candidato assunto' },
    { id: 'action-1', nodeType: 'action', posX: 250, posY: 220, configJson: { action_type: 'crea_task', titolo: 'Preparare il contratto di {{candidato.nome}} {{candidato.cognome}}', priorita: 'alta', scadenza_giorni: 2 }, label: 'Contratto' },
    { id: 'action-2', nodeType: 'action', posX: 250, posY: 390, configJson: { action_type: 'crea_task', titolo: 'Prenotare visita medica e preparare i DPI per {{candidato.nome}} {{candidato.cognome}}', priorita: 'alta', scadenza_giorni: 3 }, label: 'Visita medica e DPI' },
  ],
  connections: [{ fromId: 'trigger-1', toId: 'action-1' }, { fromId: 'trigger-1', toId: 'action-2' }],
};

// Come T47, si attivano per ogni data di posa nel flusso. Il filtro di
// settore va scelto nella bozza prima di pubblicare per imprese miste.
const preparazionePosa: FlowTemplate[] = [
  {
    id: "posa-serramenti", nome: "Serramenti · Verifica prima della posa",
    tasks: ["Confrontare misure, versi di apertura e distinta serramenti", "Confermare accessi, protezioni e ritiro dei vecchi infissi"],
  },
  {
    id: "posa-fotovoltaico", nome: "Fotovoltaico · Preparazione intervento",
    tasks: ["Verificare tavole, materiali e piano di accesso con il responsabile", "Confermare al cliente le fasce orarie e i referenti in cantiere"],
  },
].map(({id,nome,tasks})=>({
  ...T47, id, nome, prontoAllUso:false,
  descrizione:"Alla data di posa di ogni commessa crea due attività interne. Per limitare il settore, configura i filtri prima di attivare.",
  nodes:T47.nodes.map((node,i)=>i===0?{...node,configJson:{...node.configJson}}:{
    ...node,label:tasks[i-1],
    configJson:{...node.configJson,titolo:tasks[i-1]+" · {{order_code}} · {{expected_date}}"},
  }),
  connections:T47.connections.map(edge=>({...edge})),
}));

import { MODELLI_IMPRESA } from "./automations/modelliImpresa";

export const FLOW_TEMPLATES: FlowTemplate[] = [
  ...MODELLI_IMPRESA,
  ...preparazionePosa,
  T46,
  T01, T02, T03, T04, T05, T06, T07,
  T08, T09, T10,
  T11, T12, T13,
  T14, T15, T16,
  T17, T18, T19,
  T20, T21, T22,
  T23, T24, T25,
  T26, T27, T28,
  T29, T30, T31,
  T32,
  T33, T34, T35,
  // Sprint 4A — Template verticali edilizia
  T36, T37, T38, T39, T40,
  T41, T42, T43, T44, T45,
  // 07/12/2026 — Construction: standard on real events
  T47, T48, T49, T50, T51,
  // 18/12/2026
  T52, T53, T54, T55, T56, T57,
];

// ── Helper maps ──

export const TEMPLATE_CATEGORIES: { value: string; label: string; emoji: string }[] = [
  { value: 'crm', label: 'CRM & Vendite', emoji: '👥' },
  { value: 'preventivi', label: 'Preventivi', emoji: '📋' },
  { value: 'fatturazione', label: 'Fatturazione', emoji: '💰' },
  { value: 'assistenza', label: 'Assistenza', emoji: '🎧' },
  { value: 'ordini', label: 'Ordini', emoji: '📦' },
  { value: 'magazzino', label: 'Magazzino', emoji: '🏭' },
  { value: 'cantieri', label: 'Cantieri', emoji: '🏗️' },
  { value: 'marketing', label: 'Marketing', emoji: '📣' },
  { value: 'hr', label: 'Personale', emoji: '🧑‍💼' },
  { value: 'task', label: 'Attività', emoji: '✅' },
  { value: 'generale', label: 'Generale', emoji: '⚙️' },
];

export const TEMPLATES_BY_CATEGORY = TEMPLATE_CATEGORIES.reduce<Record<string, FlowTemplate[]>>((acc, cat) => {
  acc[cat.value] = FLOW_TEMPLATES.filter(t => t.categoria === cat.value);
  return acc;
}, {});

export const DIFFICULTY_LABELS: Record<string, { label: string; color: string }> = {
  base: { label: 'Base', color: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400' },
  intermedio: { label: 'Intermedio', color: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400' },
  avanzato: { label: 'Avanzato', color: 'bg-rose-100 text-rose-800 dark:bg-rose-900/30 dark:text-rose-400' },
};
