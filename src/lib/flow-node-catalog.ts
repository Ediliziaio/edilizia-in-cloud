// src/lib/flow-node-catalog.ts
// Catalogo completo di tutti i trigger, azioni e condizioni disponibili nel flow builder.
// Self-contained — no dependency on automationBuilder.ts
// OUTPUT VARIABLES ALIGNED TO REAL DB COLUMN NAMES
import { OPZIONI_SITUAZIONE } from "../../supabase/functions/_shared/automationSituazioni";
import { emailContentEmpty, normalizeAutomationEmailConfig } from "../../supabase/functions/_shared/automationEmail";

// ─── Tipi base ──────────────────────────────────────────────────────────────

export interface VariableDefinition {
  id: string;
  label: string;
  type: 'string' | 'number' | 'boolean' | 'date' | 'uuid';
  example?: string;
}

export type ConfigFieldType =
  | 'text'
  | 'textarea'
  | 'select'
  | 'number'
  | 'boolean'
  | 'date'
  | 'time'
  | 'user_select'
  | 'user_multi_select'
  | 'onboarding_template_select'
  | 'platform_user_select'
  | 'entity_select'
  // Picker con dati reali (stile GHL) renderizzati da FlowBuilderConfigPanel:
  | 'meta_page_select'       // pagina Facebook collegata (meta_assets selected)
  | 'meta_form_multi_select' // moduli lead Meta (meta_lead_forms, filtrati per pagina)
  | 'pipeline_select'        // pipeline CRM (marketing_pipelines)
  | 'pipeline_stage_select'  // fase della pipeline scelta (marketing_pipeline_stages)
  | 'calendar_select'        // calendario di prenotazione (marketing_calendars)
  | 'calendar_multi_select'  // più calendari insieme (marketing_calendars)
  | 'order_status_select'    // fase commessa dell'azienda (order_statuses)
  | 'company_whatsapp_locale_media'
  | 'company_whatsapp_locale_session_select' // sessione isolata dell’azienda, nessuna rotazione
  | 'whatsapp_locale_number_select' // numero WhatsApp Locale della piattaforma (openwa_numbers)
  | 'whatsapp_template_select' // modello WhatsApp approvato da Meta (wa_meta_templates)
  | 'flow_node_select'       // passo dell'automazione scelta in flow_id (automation_nodes)
  | 'tag_input'
  | 'json_editor'
  | 'richhtml' // editor email visuale (WYSIWYG) → HTML
  | 'tags' | "flow_select"; // backward compat alias for tag_input

export interface ConfigFieldOption {
  value: string;
  label: string;
}

export interface ConfigFieldSchema {
  id: string;
  label: string;
  type: ConfigFieldType;
  required?: boolean;
  placeholder?: string;
  helpText?: string;
  options?: ConfigFieldOption[];
  supportsVariables?: boolean;
  min?: number;
  max?: number;
  defaultValue?: any;
  /** flow_select: aggiunge l'opzione "Tutte le automazioni" (value __tutte__). */
  allowAll?: boolean;
  /** flow_node_select: elenca i passi di QUESTA automazione (per «Vai a»), non di quella scelta in flow_id. */
  sameFlow?: boolean;
}

export interface TriggerDefinition {
  id: string;
  label: string;
  description: string;
  icon: string;
  categoria: string;
  dbTable?: string;
  dbEvent?:
    | 'INSERT' | 'UPDATE' | 'DELETE' | 'SCHEDULED'
    | 'opportunity_won' // CRM deal event in the platform tenant, not a second event.
    // ── Eventi di PIATTAFORMA (solo area superadmin) ──
    // Nomi canonici emessi in `automation_trigger_events.trigger_event` dagli
    // emettitori lato server (create-company, admin-change-plan, stripe-webhook,
    // platform-lifecycle-cron). NON sono operazioni DB: rappresentano l'evento
    // di business. L'executor mappa l'id catalogo italiano → questo nome.
    | 'PLATFORM_COMPANY_CREATED'
    | 'PLATFORM_PLAN_CHANGED'
    | 'PLATFORM_SUBSCRIPTION_CANCELLED'
    | 'PLATFORM_TRIAL_EXPIRING'
    | 'PLATFORM_AI_CREDITS_LOW'
    | 'PLATFORM_TICKET_OPENED'
    | 'PLATFORM_COMPANY_PAUSED'
    | 'PLATFORM_DEAL_WON'
    | 'PLATFORM_PAYMENT_RECEIVED'
    | 'PLATFORM_INVOICE_OVERDUE';
  outputVariables: VariableDefinition[];
  configSchema: ConfigFieldSchema[];
}

export interface ActionDefinition {
  id: string;
  label: string;
  description: string;
  icon: string;
  categoria: string;
  outputVariables?: VariableDefinition[];
  configSchema: ConfigFieldSchema[];
}

export interface ConditionDefinition {
  id: string;
  label: string;
  description: string;
  icon: string;
  configSchema: ConfigFieldSchema[];
}

// ─── TRIGGER CATALOG ────────────────────────────────────────────────────────
// ALL outputVariables use REAL DB column names

export const TRIGGER_CATALOG: TriggerDefinition[] = [
  {id:'webhook_in',label:'Webhook in ingresso',description:'Riceve eventi autenticati da un servizio esterno. Mapping, segreto e registro in Impostazioni → Webhook in ingresso.',icon:'Webhook',categoria:'crm',configSchema:[{id:'webhook_endpoint_id',label:'Ingresso webhook',type:'text',required:true}],outputVariables:[{id:'webhook_event_id',label:'ID evento esterno',type:'string'},{id:'message',label:'Messaggio mappato',type:'string'}]},

  // ═══ CRM & CONTATTI ═══
  {
    id: 'contatto_creato',
    label: 'Nuovo contatto creato',
    description: 'Scatta quando viene aggiunto un nuovo contatto/lead al CRM',
    icon: 'UserPlus',
    categoria: 'crm',
    dbTable: 'marketing_contacts',
    dbEvent: 'INSERT',
    outputVariables: [
      { id: 'contatto.id', label: 'ID Contatto', type: 'uuid' },
      { id: 'contatto.first_name', label: 'Nome', type: 'string', example: 'Mario' },
      { id: 'contatto.last_name', label: 'Cognome', type: 'string', example: 'Rossi' },
      { id: 'contatto.full_name', label: 'Nome completo', type: 'string', example: 'Mario Rossi' },
      { id: 'contatto.email', label: 'Email', type: 'string', example: 'mario@azienda.it' },
      { id: 'contatto.phone', label: 'Telefono', type: 'string' },
      { id: 'contatto.source', label: 'Fonte acquisizione', type: 'string', example: 'Facebook' },
      { id: 'contatto.city', label: 'Città', type: 'string' },
      { id: 'contatto.province', label: 'Provincia', type: 'string', example: 'MI' },
      { id: 'contatto.region', label: 'Regione', type: 'string', example: 'Lombardia' },
      { id: 'contatto.company_name', label: 'Azienda', type: 'string' },
      { id: 'contatto.created_at', label: 'Data creazione', type: 'date' },
    ],
    configSchema: [
      {
        id: 'fonte_filtro', label: 'Filtra per fonte (opzionale)', type: 'select', required: false,
        options: [
          { value: '', label: 'Qualsiasi fonte' },
          { value: 'facebook', label: 'Facebook' },
          { value: 'google', label: 'Google' },
          { value: 'sito_web', label: 'Sito web' },
          { value: 'manuale', label: 'Inserimento manuale' },
          { value: 'whatsapp', label: 'WhatsApp' },
          { value: 'referral', label: 'Referral' },
        ],
        helpText: 'Se la scegli, l\'automazione parte solo per i contatti arrivati da questa fonte',
      },
      { id: 'da_importazione', label: 'Parte anche per gli elementi importati', type: 'select', required: false, defaultValue: 'no', options: [{ value: 'no', label: 'No: solo quelli inseriti uno a uno' }, { value: 'si', label: 'Sì: anche quelli importati da file' }], helpText: 'Un\'importazione crea centinaia di elementi insieme: con «No» non parte un\'automazione per ogni riga. Se il campo è vuoto (automazioni fatte prima di questa scelta) gli importati entrano, come prima.' },
    ],
  },
  {
    id: 'contatto_aggiornato',
    label: 'Contatto aggiornato',
    description: 'Scatta quando vengono modificati i dati di un contatto',
    icon: 'Edit',
    categoria: 'crm',
    dbTable: 'marketing_contacts',
    dbEvent: 'UPDATE',
    outputVariables: [
      { id: 'contatto.id', label: 'ID Contatto', type: 'uuid' },
      { id: 'contatto.first_name', label: 'Nome', type: 'string' },
      { id: 'contatto.last_name', label: 'Cognome', type: 'string' },
      { id: 'contatto.full_name', label: 'Nome completo', type: 'string', example: 'Mario Rossi' },
      { id: 'contatto.email', label: 'Email', type: 'string' },
      { id: 'contatto.campo_modificato', label: 'Campo modificato', type: 'string' },
    ],
    configSchema: [
      {
        id: 'campo_filtro', label: 'Scatta solo quando cambia il campo', type: 'select', required: false,
        options: [
          { value: '', label: 'Qualsiasi campo' },
          { value: 'status', label: 'Stato' },
          { value: 'assigned_to', label: 'Responsabile assegnato' },
          { value: 'email', label: 'Email' },
          { value: 'phone', label: 'Telefono' },
        ],
      },
    ],
  },
  {
    id:'campo_custom_aggiornato',label:'Campo personalizzato modificato',description:'Parte quando un valore personalizzato cambia davvero; non si riattiva sui flussi già attraversati dalla stessa catena.',
    icon:'Edit',categoria:'crm',dbEvent:'UPDATE',
    outputVariables:[{id:'custom_field_id',label:'ID del campo modificato',type:'uuid'},{id:'new_value',label:'Nuovo valore',type:'string'}],
    configSchema:[{id:'object_type',label:'Oggetto dei campi',type:'select',required:true,defaultValue:'contact',options:[
      {value:'contact',label:'Contatto'},{value:'opportunity',label:'Opportunità'},{value:'appointment',label:'Appuntamento'},{value:'order',label:'Commessa'},{value:'quote',label:'Preventivo'},{value:'task',label:'Task'},{value:'employee',label:'Dipendente'},{value:'warehouse',label:'Magazzino'},{value:'ordini_variazione',label:'Variante'},{value:'giornale_lavori',label:'Giornale lavori'},{value:'duvri_document',label:'DUVRI'},
    ]}],
  },
  {
    id: 'contatto_assegnato',
    label: 'Contatto assegnato a agente',
    description: 'Scatta quando un contatto viene assegnato a un responsabile',
    icon: 'Handshake',
    categoria: 'crm',
    dbTable: 'marketing_contacts',
    dbEvent: 'UPDATE',
    outputVariables: [
      { id: 'contatto.id', label: 'ID Contatto', type: 'uuid' },
      { id: 'contatto.first_name', label: 'Nome', type: 'string' },
      { id: 'contatto.last_name', label: 'Cognome', type: 'string' },
      { id: 'contatto.full_name', label: 'Nome completo', type: 'string', example: 'Mario Rossi' },
      { id: 'contatto.assigned_to', label: 'Assegnato a (user ID)', type: 'uuid' },
    ],
    configSchema: [],
  },
  {
    id: 'tag_aggiunto',
    label: 'Tag aggiunto al contatto',
    description: 'Scatta quando viene aggiunto un tag a un contatto',
    icon: 'Tag',
    categoria: 'crm',
    dbTable: 'marketing_contacts',
    dbEvent: 'UPDATE',
    outputVariables: [
      { id: 'contatto.id', label: 'ID Contatto', type: 'uuid' },
      { id: 'contatto.full_name', label: 'Nome completo', type: 'string' },
      { id: 'contatto.tags', label: 'Tag attuali', type: 'string' },
    ],
    configSchema: [],
  },
  {
    id: 'tag_rimosso',
    label: 'Tag rimosso dal contatto',
    description: 'Scatta quando viene tolto un tag a un contatto',
    icon: 'Tag',
    categoria: 'crm',
    dbTable: 'marketing_contacts',
    dbEvent: 'UPDATE',
    outputVariables: [
      { id: 'contatto.id', label: 'ID Contatto', type: 'uuid' },
      { id: 'contatto.full_name', label: 'Nome completo', type: 'string' },
      { id: 'contatto.tags', label: 'Tag attuali', type: 'string' },
    ],
    configSchema: [],
  },
  {
    id: 'compleanno_contatto',
    label: 'Compleanno contatto',
    description: 'Scatta il giorno del compleanno del contatto (o N giorni prima). Controllo giornaliero.',
    icon: 'Cake',
    categoria: 'crm',
    dbTable: 'marketing_contacts',
    dbEvent: 'SCHEDULED',
    outputVariables: [
      { id: 'contatto.id', label: 'ID Contatto', type: 'uuid' },
      { id: 'contatto.full_name', label: 'Nome completo', type: 'string' },
      { id: 'contatto.date_of_birth', label: 'Data di nascita', type: 'date' },
    ],
    configSchema: [
      { id: 'days_before', label: 'Giorni di anticipo', type: 'number', required: false, defaultValue: 0, helpText: '0 = il giorno stesso del compleanno' },
    ],
  },
  {
    id: 'data_personalizzata',
    label: 'Ricorrenza su campo data',
    description: 'Scatta quando un campo data del contatto cade oggi (± offset). Es. anniversario contratto.',
    icon: 'CalendarClock',
    categoria: 'crm',
    dbTable: 'marketing_contacts',
    dbEvent: 'SCHEDULED',
    outputVariables: [
      { id: 'contatto.id', label: 'ID Contatto', type: 'uuid' },
      { id: 'contatto.full_name', label: 'Nome completo', type: 'string' },
    ],
    configSchema: [
      { id: 'date_field', label: 'Campo data', type: 'select', required: true, options: [{ value: 'created_at', label: 'Data creazione contatto' }, { value: 'date_of_birth', label: 'Data di nascita' }], helpText: 'Per il compleanno ogni anno usa «Compleanno contatto».' },
      { id: 'days_offset', label: 'Offset giorni', type: 'number', required: false, defaultValue: 0, helpText: 'Positivo = N giorni dopo la data; negativo = prima' },
    ],
  },

  // ═══ OPPORTUNITÀ & PIPELINE ═══
  {
    id: 'opportunita_creata',
    label: 'Nuova opportunità creata',
    description: 'Scatta quando viene creata una nuova opportunità',
    icon: 'Briefcase',
    categoria: 'crm',
    dbTable: 'marketing_opportunities',
    dbEvent: 'INSERT',
    outputVariables: [
      { id: 'opportunita.id', label: 'ID Opportunità', type: 'uuid' },
      { id: 'opportunita.name', label: 'Nome opportunità', type: 'string' },
      { id: 'opportunita.value', label: 'Valore (€)', type: 'number', example: '5000' },
      { id: 'opportunita.stage_id', label: 'Fase attuale (codice interno)', type: 'uuid' },
      { id: 'opportunita.assigned_to', label: 'Responsabile (user ID)', type: 'uuid' },
      { id: 'opportunita.contact_id', label: 'ID Contatto', type: 'uuid' },
      { id: 'opportunita.expected_close_date', label: 'Data chiusura prevista', type: 'date' },
    ],
    configSchema: [
      { id: 'valore_minimo', label: 'Solo opportunità con valore superiore a (€)', type: 'number', required: false, placeholder: 'Es: 1000', helpText: 'Lascia vuoto per qualsiasi valore' },
      { id: 'pipeline_id', label: 'Solo in questa pipeline (opzionale)', type: 'pipeline_select', required: false },
      { id: 'fonte_filtro', label: 'Solo con questa fonte (opzionale)', type: 'text', required: false, placeholder: 'Es: outreach_email', helpText: 'La fonte contiene questo testo: outreach_email per le risposte alle email a freddo.' },
      { id: 'da_importazione', label: 'Parte anche per gli elementi importati', type: 'select', required: false, defaultValue: 'no', options: [{ value: 'no', label: 'No: solo quelli inseriti uno a uno' }, { value: 'si', label: 'Sì: anche quelli importati da file' }], helpText: 'Un\'importazione crea centinaia di elementi insieme: con «No» non parte un\'automazione per ogni riga. Se il campo è vuoto (automazioni fatte prima di questa scelta) gli importati entrano, come prima.' },
    ],
  },
  {
    id: 'opportunita_stage_cambiato',
    label: 'Opportunità cambia fase',
    description: 'Scatta quando un\'opportunità passa a un\'altra fase',
    icon: 'BarChart3',
    categoria: 'crm',
    dbTable: 'marketing_opportunities',
    dbEvent: 'UPDATE',
    outputVariables: [
      { id: 'opportunita.id', label: 'ID Opportunità', type: 'uuid' },
      { id: 'opportunita.name', label: 'Nome opportunità', type: 'string' },
      { id: 'opportunita.value', label: 'Valore (€)', type: 'number' },
      { id: 'opportunita.stage_id', label: 'Nuova fase (codice interno)', type: 'uuid' },
      { id: 'opportunita.stage_precedente', label: 'Fase precedente (codice interno)', type: 'uuid' },
    ],
    // Pipeline e fasi REALI dell'azienda. Prima erano sette slug inventati
    // ("nuovo_lead", "contattato"…) confrontati dal motore con l'UUID della
    // fase: il trigger non poteva scattare mai, qualunque cosa si scegliesse.
    configSchema: [
      { id: 'pipeline_id', label: 'Pipeline', type: 'pipeline_select', required: true },
      { id: 'stage_a', label: 'Quando arriva in questa fase', type: 'pipeline_stage_select', required: true, helpText: 'Parte solo quando l\'opportunità entra in questa fase.' },
      { id: 'stage_da', label: 'Solo se veniva da questa fase (opzionale)', type: 'pipeline_stage_select', required: false },
    ],
  },
  {
    id: 'opportunita_vinta',
    label: 'Opportunità vinta',
    description: 'Scatta quando un\'opportunità viene segnata come vinta',
    icon: 'Trophy',
    categoria: 'crm',
    dbTable: 'marketing_opportunities',
    dbEvent: 'UPDATE',
    outputVariables: [
      { id: 'opportunita.id', label: 'ID Opportunità', type: 'uuid' },
      { id: 'opportunita.name', label: 'Nome opportunità', type: 'string' },
      { id: 'opportunita.value', label: 'Valore (€)', type: 'number' },
      { id: 'opportunita.contact_id', label: 'ID Contatto', type: 'uuid' },
      { id: 'opportunita.assigned_to', label: 'Responsabile (user ID)', type: 'uuid' },
    ],
    configSchema: [],
  },
  {
    id: 'opportunita_persa',
    label: 'Opportunità persa',
    description: 'Scatta quando un\'opportunità viene segnata come persa',
    icon: 'XCircle',
    categoria: 'crm',
    dbTable: 'marketing_opportunities',
    dbEvent: 'UPDATE',
    outputVariables: [
      { id: 'opportunita.id', label: 'ID Opportunità', type: 'uuid' },
      { id: 'opportunita.name', label: 'Nome opportunità', type: 'string' },
      { id: 'opportunita.loss_reason', label: 'Motivo perdita', type: 'string' },
      { id: 'opportunita.contact_id', label: 'ID Contatto', type: 'uuid' },
    ],
    configSchema: [],
  },
  {
    id: 'opportunita_stale',
    label: 'Opportunità ferma (stale)',
    description: 'Scatta quando un\'opportunità aperta non viene toccata da N giorni. Controllo giornaliero.',
    icon: 'Hourglass',
    categoria: 'crm',
    dbTable: 'marketing_opportunities',
    dbEvent: 'SCHEDULED',
    outputVariables: [
      { id: 'opportunita.id', label: 'ID Opportunità', type: 'uuid' },
      { id: 'contatto.id', label: 'ID Contatto', type: 'uuid' },
      { id: 'contatto.full_name', label: 'Nome completo', type: 'string' },
    ],
    configSchema: [
      { id: 'stale_days', label: 'Giorni senza attività', type: 'number', required: false, defaultValue: 30, helpText: 'Scatta se l\'opportunità aperta non viene aggiornata da almeno N giorni' },
      { id: 'conta_da', label: 'I giorni si contano da', type: 'select', required: false, defaultValue: 'modifica', helpText: 'Con «ultimo contatto» un tag o una nota non azzerano il conteggio.', options: [
        { value: 'modifica', label: 'Ultima modifica della scheda' },
        { value: 'attivita', label: 'Ultimo contatto col cliente o cambio di fase' },
      ]},
      { id: 'includi_arretrato', label: 'Considera anche le situazioni già aperte', type: 'boolean', required: false, helpText: 'Spento: dopo l\'accensione contano solo le situazioni nuove. Acceso: alla prima esecuzione parte anche per tutto ciò che era già in ritardo.' },
    ],
  },

  // ═══ APPUNTAMENTI & CALENDARIO ═══
  {
    id: 'appuntamento_creato',
    label: 'Appuntamento creato',
    description: 'Scatta alla creazione di un nuovo appuntamento',
    icon: 'Calendar',
    categoria: 'crm',
    dbTable: 'appointments',
    dbEvent: 'INSERT',
    outputVariables: [
      { id: 'appuntamento.id', label: 'ID Appuntamento', type: 'uuid' },
      { id: 'appuntamento.title', label: 'Titolo', type: 'string' },
      { id: 'appuntamento.appointment_date', label: 'Data', type: 'date' },
      { id: 'appuntamento.appointment_time', label: 'Ora', type: 'string' },
      { id: 'appuntamento.contact_id', label: 'ID Contatto', type: 'uuid' },
      { id: 'appuntamento.assigned_to', label: 'Responsabile (user ID)', type: 'uuid' },
      { id: 'appuntamento.formatted_address', label: 'Luogo', type: 'string' },
    ],
    configSchema: [
      { id: 'calendario_id', label: 'Calendario (opzionale)', type: 'calendar_select', required: false, helpText: 'Solo gli appuntamenti di questo calendario: con più marchi, ognuno ha il suo.' },
      { id: 'calendari_filtro', label: 'Oppure più calendari (opzionale)', type: 'calendar_multi_select', required: false, helpText: 'Quando i calendari da prendere sono più d\'uno: i sette showroom sì, quello delle chiamate no. Senza questo filtro il flusso parte per ogni appuntamento dell\'azienda e a decidere chi entra restano le condizioni, che guardano il tipo e lo sbagliano.' },
      { id: 'tipo_filtro', label: 'Tipo appuntamento (opzionale)', type: 'select', required: false, options: [
        { value: '', label: 'Tutti i tipi' }, { value: 'sopralluogo', label: 'Sopralluogo' },
        { value: 'videocall', label: 'Video call' }, { value: 'telefonata', label: 'Telefonata' }, { value: 'in_sede', label: 'In sede' },
      ]},
    ],
  },
  {
    id: 'appuntamento_confermato',
    label: 'Appuntamento confermato',
    description: 'Scatta quando un appuntamento viene confermato dal cliente',
    icon: 'CalendarCheck',
    categoria: 'crm',
    dbTable: 'appointments',
    dbEvent: 'UPDATE',
    outputVariables: [
      { id: 'appuntamento.id', label: 'ID Appuntamento', type: 'uuid' },
      { id: 'appuntamento.title', label: 'Titolo', type: 'string' },
      { id: 'appuntamento.appointment_date', label: 'Data', type: 'date' },
      { id: 'appuntamento.appointment_time', label: 'Ora', type: 'string' },
      { id: 'appuntamento.contact_id', label: 'ID Contatto', type: 'uuid' },
    ],
    configSchema: [
      { id: 'calendario_id', label: 'Calendario (opzionale)', type: 'calendar_select', required: false, helpText: 'Solo gli appuntamenti di questo calendario: con più marchi, ognuno ha il suo.' },
      { id: 'calendari_filtro', label: 'Oppure più calendari (opzionale)', type: 'calendar_multi_select', required: false, helpText: 'Quando i calendari da prendere sono più d\'uno: i sette showroom sì, quello delle chiamate no. Senza questo filtro il flusso parte per ogni appuntamento dell\'azienda e a decidere chi entra restano le condizioni, che guardano il tipo e lo sbagliano.' },
    ],
  },
  {
    id: 'appuntamento_completato',
    label: 'Appuntamento completato (show-up)',
    description: "Il cliente si è presentato all'appuntamento",
    icon: 'Target',
    categoria: 'crm',
    dbTable: 'appointments',
    dbEvent: 'UPDATE',
    outputVariables: [
      { id: 'appuntamento.id', label: 'ID Appuntamento', type: 'uuid' },
      { id: 'appuntamento.contact_id', label: 'ID Contatto', type: 'uuid' },
      { id: 'appuntamento.internal_notes', label: 'Note appuntamento', type: 'string' },
      { id: 'appuntamento.status', label: 'Stato', type: 'string' },
    ],
    configSchema: [
      { id: 'calendario_id', label: 'Calendario (opzionale)', type: 'calendar_select', required: false, helpText: 'Solo gli appuntamenti di questo calendario: con più marchi, ognuno ha il suo.' },
      { id: 'calendari_filtro', label: 'Oppure più calendari (opzionale)', type: 'calendar_multi_select', required: false, helpText: 'Quando i calendari da prendere sono più d\'uno: i sette showroom sì, quello delle chiamate no. Senza questo filtro il flusso parte per ogni appuntamento dell\'azienda e a decidere chi entra restano le condizioni, che guardano il tipo e lo sbagliano.' },
    ],
  },
  {
    id: 'appuntamento_no_show',
    label: 'Appuntamento no-show',
    description: "Il cliente non si è presentato all'appuntamento",
    icon: 'XCircle',
    categoria: 'crm',
    dbTable: 'appointments',
    dbEvent: 'UPDATE',
    outputVariables: [
      { id: 'appuntamento.id', label: 'ID Appuntamento', type: 'uuid' },
      { id: 'appuntamento.contact_id', label: 'ID Contatto', type: 'uuid' },
      { id: 'appuntamento.title', label: 'Titolo', type: 'string' },
    ],
    configSchema: [
      { id: 'calendario_id', label: 'Calendario (opzionale)', type: 'calendar_select', required: false, helpText: 'Solo gli appuntamenti di questo calendario: con più marchi, ognuno ha il suo.' },
      { id: 'calendari_filtro', label: 'Oppure più calendari (opzionale)', type: 'calendar_multi_select', required: false, helpText: 'Quando i calendari da prendere sono più d\'uno: i sette showroom sì, quello delle chiamate no. Senza questo filtro il flusso parte per ogni appuntamento dell\'azienda e a decidere chi entra restano le condizioni, che guardano il tipo e lo sbagliano.' },
    ],
  },
  {
    id: 'appuntamento_annullato',
    label: 'Appuntamento annullato',
    description: 'Scatta quando un appuntamento viene annullato/cancellato',
    icon: 'CalendarX',
    categoria: 'crm',
    dbTable: 'appointments',
    dbEvent: 'UPDATE',
    outputVariables: [
      { id: 'appuntamento.id', label: 'ID Appuntamento', type: 'uuid' },
      { id: 'appuntamento.contact_id', label: 'ID Contatto', type: 'uuid' },
      { id: 'appuntamento.title', label: 'Titolo', type: 'string' },
    ],
    configSchema: [
      { id: 'calendario_id', label: 'Calendario (opzionale)', type: 'calendar_select', required: false, helpText: 'Solo gli appuntamenti di questo calendario: con più marchi, ognuno ha il suo.' },
      { id: 'calendari_filtro', label: 'Oppure più calendari (opzionale)', type: 'calendar_multi_select', required: false, helpText: 'Quando i calendari da prendere sono più d\'uno: i sette showroom sì, quello delle chiamate no. Senza questo filtro il flusso parte per ogni appuntamento dell\'azienda e a decidere chi entra restano le condizioni, che guardano il tipo e lo sbagliano.' },
    ],
  },
  {
    id: 'appuntamento_imminente',
    label: 'Appuntamento imminente (promemoria)',
    description: 'Scatta X ore/minuti prima di un appuntamento',
    icon: 'Clock',
    categoria: 'crm',
    dbEvent: 'SCHEDULED',
    outputVariables: [
      { id: 'appuntamento.id', label: 'ID Appuntamento', type: 'uuid' },
      { id: 'appuntamento.title', label: 'Titolo', type: 'string' },
      { id: 'appuntamento.appointment_date', label: 'Data', type: 'date' },
      { id: 'appuntamento.appointment_time', label: 'Ora', type: 'string' },
      { id: 'appuntamento.contact_id', label: 'ID Contatto', type: 'uuid' },
    ],
    configSchema: [
      { id: 'ore_prima', label: "Ore prima dell'appuntamento", type: 'number', required: true, defaultValue: 24, min: 1, max: 168, helpText: 'Es: 24 = reminder il giorno prima' },
    ],
  },

  // Eventi già prodotti dal sistema (registro chiamate, agente vocale) che prima
  // non avevano una voce: nessuna automazione poteva partire da qui.
  {
    id: 'chiamata_registrata',
    label: 'Chiamata registrata',
    description: 'Scatta quando una chiamata con il contatto viene scritta nel registro chiamate',
    icon: 'Phone',
    categoria: 'crm',
    dbEvent: 'INSERT',
    outputVariables: [
      { id: 'contatto.id', label: 'ID Contatto', type: 'uuid' },
      { id: 'contatto.first_name', label: 'Nome', type: 'string', example: 'Mario' },
      { id: 'contatto.last_name', label: 'Cognome', type: 'string', example: 'Rossi' },
      { id: 'contatto.full_name', label: 'Nome completo', type: 'string', example: 'Mario Rossi' },
      { id: 'contatto.email', label: 'Email', type: 'string' },
      { id: 'contatto.phone', label: 'Telefono', type: 'string' },
    ],
    configSchema: [],
  },
  {
    id: 'conversazione_ai_terminata',
    label: 'Conversazione con l\'agente vocale terminata',
    description: 'Scatta quando l\'agente vocale chiude una conversazione con il contatto',
    icon: 'Mic',
    categoria: 'crm',
    dbEvent: 'INSERT',
    outputVariables: [
      { id: 'contatto.id', label: 'ID Contatto', type: 'uuid' },
      { id: 'contatto.first_name', label: 'Nome', type: 'string', example: 'Mario' },
      { id: 'contatto.last_name', label: 'Cognome', type: 'string', example: 'Rossi' },
      { id: 'contatto.full_name', label: 'Nome completo', type: 'string', example: 'Mario Rossi' },
      { id: 'contatto.email', label: 'Email', type: 'string' },
      { id: 'contatto.phone', label: 'Telefono', type: 'string' },
    ],
    configSchema: [],
  },
  {
    id: 'appuntamento_prenotato_da_ai',
    label: 'Appuntamento preso dall\'agente vocale',
    description: 'Scatta quando l\'agente vocale fissa un appuntamento durante la conversazione',
    icon: 'CalendarCheck',
    categoria: 'crm',
    dbEvent: 'INSERT',
    outputVariables: [
      { id: 'contatto.id', label: 'ID Contatto', type: 'uuid' },
      { id: 'contatto.first_name', label: 'Nome', type: 'string', example: 'Mario' },
      { id: 'contatto.last_name', label: 'Cognome', type: 'string', example: 'Rossi' },
      { id: 'contatto.full_name', label: 'Nome completo', type: 'string', example: 'Mario Rossi' },
      { id: 'contatto.email', label: 'Email', type: 'string' },
      { id: 'contatto.phone', label: 'Telefono', type: 'string' },
    ],
    configSchema: [],
  },

  // ═══ ORDINI ═══
  {
    id: 'ordine_creato',
    label: 'Nuovo ordine creato',
    description: 'Scatta alla creazione di un nuovo ordine',
    icon: 'Package',
    categoria: 'ordini',
    dbTable: 'orders',
    dbEvent: 'INSERT',
    outputVariables: [
      { id: 'ordine.id', label: 'ID Ordine', type: 'uuid' },
      { id: 'ordine.order_code', label: 'Codice ordine', type: 'string', example: 'ORD-2024-001' },
      { id: 'ordine.total_amount', label: 'Importo totale (€)', type: 'number' },
      { id: 'ordine.customer_id', label: 'ID Cliente', type: 'uuid' },
      { id: 'ordine.current_status_id', label: 'Stato (ID)', type: 'uuid' },
      { id: 'ordine.created_at', label: 'Data creazione', type: 'date' },
    ],
    configSchema: [
      { id: 'importo_minimo', label: 'Solo ordini superiori a (€)', type: 'number', required: false, placeholder: 'Es: 500' },
    ],
  },
  {
    id: 'ordine_stato_cambiato',
    label: 'Stato ordine cambiato',
    description: 'Scatta quando un ordine cambia stato',
    icon: 'RotateCcw',
    categoria: 'ordini',
    dbTable: 'orders',
    dbEvent: 'UPDATE',
    outputVariables: [
      { id: 'ordine.id', label: 'ID Ordine', type: 'uuid' },
      { id: 'ordine.order_code', label: 'Codice ordine', type: 'string' },
      { id: 'ordine.current_status_id', label: 'Nuovo stato (ID)', type: 'uuid' },
      { id: 'ordine.customer_id', label: 'ID Cliente', type: 'uuid' },
      { id: 'ordine.total_amount', label: 'Importo (€)', type: 'number' },
    ],
    configSchema: [
      // Le fasi sono quelle dell'azienda (Impostazioni › Fasi commessa): un
      // elenco fisso di sei nomi inglesizzati non corrispondeva a nessuna.
      { id: 'stato_a', label: 'Quando la commessa arriva alla fase', type: 'order_status_select', required: true },
    ],
  },
  {
    id: 'commessa_data_installazione',
    label: 'Data di posa fissata',
    description: 'Scatta quando si fissa o si sposta la data di posa prevista della commessa',
    icon: 'CalendarCheck',
    categoria: 'ordini',
    dbTable: 'orders',
    dbEvent: 'UPDATE',
    outputVariables: [
      { id: 'ordine.id', label: 'ID Ordine', type: 'uuid' },
      { id: 'ordine.order_code', label: 'Codice ordine', type: 'string' },
      { id: 'ordine.expected_date', label: 'Data di posa', type: 'date' },
      { id: 'ordine.old_expected_date', label: 'Data di posa precedente', type: 'date' },
      { id: 'ordine.customer_id', label: 'ID Cliente', type: 'uuid' },
    ],
    configSchema: [],
  },
  {
    id: 'ordine_in_ritardo',
    label: 'Ordine in ritardo sulla consegna',
    description: 'Scatta quando un ordine supera la data di consegna prevista',
    icon: 'AlertTriangle',
    categoria: 'ordini',
    dbEvent: 'SCHEDULED',
    outputVariables: [
      { id: 'ordine.id', label: 'ID Ordine', type: 'uuid' },
      { id: 'ordine.order_code', label: 'Codice ordine', type: 'string' },
      { id: 'ordine.giorni_ritardo', label: 'Giorni di ritardo', type: 'number' },
      { id: 'ordine.customer_id', label: 'ID Cliente', type: 'uuid' },
    ],
    configSchema: [
      { id: 'giorni_tolleranza', label: 'Giorni di tolleranza dopo la scadenza', type: 'number', required: true, defaultValue: 1, min: 0, max: 30 },
      { id: 'includi_arretrato', label: 'Considera anche le situazioni già aperte', type: 'boolean', required: false, helpText: 'Spento: dopo l\'accensione contano solo i ritardi nuovi. Acceso: alla prima esecuzione parte anche per quelli già aperti, ma mai più vecchi di 60 giorni.' },
    ],
  },

  // ═══ FATTURAZIONE & INCASSI ═══
  {
    id: 'fattura_creata',
    label: 'Nuova fattura emessa',
    description: 'Scatta alla creazione/emissione di una fattura',
    icon: 'Receipt',
    categoria: 'fatturazione',
    dbTable: 'invoices',
    dbEvent: 'INSERT',
    configSchema: [
      { id: 'importo_minimo', label: 'Solo fatture superiori a (€)', type: 'number', required: false, placeholder: 'Es: 1000', helpText: 'Lascia vuoto per qualsiasi importo' },
    ],
    outputVariables: [
      { id: 'fattura.id', label: 'ID Fattura', type: 'uuid' },
      { id: 'fattura.invoice_number', label: 'Numero fattura', type: 'string' },
      { id: 'fattura.total', label: 'Totale (€)', type: 'number' },
      { id: 'fattura.tax_amount', label: 'IVA (€)', type: 'number' },
      { id: 'fattura.client_company_name', label: 'Nome cliente', type: 'string' },
      { id: 'fattura.client_email', label: 'Email cliente', type: 'string' },
      { id: 'fattura.due_date', label: 'Data scadenza pagamento', type: 'date' },
    ],
  },
  {
    id: 'fattura_scaduta',
    label: 'Fattura scaduta non pagata',
    description: 'Scatta quando una fattura supera la data di scadenza senza pagamento',
    icon: 'Clock',
    categoria: 'fatturazione',
    dbEvent: 'SCHEDULED',
    outputVariables: [
      { id: 'fattura.id', label: 'ID Fattura', type: 'uuid' },
      { id: 'fattura.invoice_number', label: 'Numero fattura', type: 'string' },
      { id: 'fattura.total', label: 'Totale (€)', type: 'number' },
      { id: 'fattura.client_company_name', label: 'Nome cliente', type: 'string' },
      { id: 'fattura.client_email', label: 'Email cliente', type: 'string' },
      { id: 'fattura.giorni_scaduta', label: 'Giorni di ritardo', type: 'number' },
    ],
    configSchema: [
      { id: 'giorni_dopo_scadenza', label: 'Scatta dopo N giorni dalla scadenza', type: 'number', required: true, defaultValue: 3, min: 1, max: 90 },
      { id: 'includi_arretrato', label: 'Considera anche le situazioni già aperte', type: 'boolean', required: false, helpText: 'Spento: dopo l\'accensione contano solo i ritardi nuovi. Acceso: alla prima esecuzione parte anche per quelli già aperti, ma mai più vecchi di 60 giorni.' },
    ],
  },
  {
    id: 'pagamento_ricevuto',
    label: 'Pagamento ricevuto',
    description: 'Scatta quando viene registrato un incasso/pagamento',
    icon: 'CreditCard',
    categoria: 'fatturazione',
    dbEvent: 'INSERT',
    outputVariables: [
      { id: 'pagamento.id', label: 'ID Pagamento', type: 'uuid' },
      { id: 'pagamento.importo', label: 'Importo (€)', type: 'number' },
      { id: 'pagamento.metodo', label: 'Metodo pagamento', type: 'string', example: 'Bonifico' },
      { id: 'pagamento.fattura_id', label: 'ID Fattura', type: 'uuid' },
      { id: 'pagamento.data', label: 'Data pagamento', type: 'date' },
    ],
    configSchema: [
      { id: 'importo_minimo', label: 'Solo pagamenti superiori a (€)', type: 'number', required: false, placeholder: 'Lascia vuoto per qualsiasi importo' },
    ],
  },
  {
    id: 'costo_registrato',
    label: 'Costo/Spesa registrata',
    description: 'Scatta quando viene inserita una nuova spesa o costo aziendale',
    icon: 'DollarSign',
    categoria: 'fatturazione',
    dbEvent: 'INSERT',
    outputVariables: [
      { id: 'costo.id', label: 'ID Spesa', type: 'uuid' },
      { id: 'costo.importo', label: 'Importo (€)', type: 'number' },
      { id: 'costo.categoria', label: 'Categoria spesa', type: 'string' },
      { id: 'costo.descrizione', label: 'Descrizione', type: 'string' },
      { id: 'costo.fornitore', label: 'Fornitore', type: 'string' },
      { id: 'costo.creato_da', label: 'Inserito da (user ID)', type: 'uuid' },
    ],
    configSchema: [
      { id: 'importo_soglia', label: 'Solo spese superiori a (€) — per approvazione', type: 'number', required: false, placeholder: 'Es: 500' },
    ],
  },
  {
    id: 'costo_in_scadenza',
    label: 'Costo in scadenza',
    description: 'Scatta quando un costo/spesa ha la scadenza di pagamento entro N giorni. Controllo giornaliero.',
    icon: 'CalendarClock',
    categoria: 'fatturazione',
    dbEvent: 'SCHEDULED',
    outputVariables: [
      { id: 'costo.id', label: 'ID Spesa', type: 'uuid' },
      { id: 'costo.importo', label: 'Importo (€)', type: 'number' },
      { id: 'costo.descrizione', label: 'Descrizione', type: 'string' },
    ],
    configSchema: [
      { id: 'days_before', label: 'Giorni di preavviso', type: 'number', required: false, defaultValue: 7, helpText: 'Scatta se la scadenza è entro N giorni' },
    ],
  },

  // ═══ PREVENTIVI ═══
  {
    id: 'preventivo_creato',
    label: 'Preventivo creato',
    description: 'Scatta alla creazione di un nuovo preventivo/offerta',
    icon: 'FileText',
    categoria: 'preventivi',
    dbTable: 'quotes',
    dbEvent: 'INSERT',
    configSchema: [
      { id: 'importo_minimo', label: 'Solo preventivi superiori a (€)', type: 'number', required: false, placeholder: 'Es: 5000', helpText: 'Lascia vuoto per qualsiasi importo' },
    ],
    outputVariables: [
      { id: 'preventivo.id', label: 'ID Preventivo', type: 'uuid' },
      { id: 'preventivo.quote_number', label: 'Numero preventivo', type: 'string' },
      { id: 'preventivo.total', label: 'Importo totale (€)', type: 'number' },
      { id: 'preventivo.client_name', label: 'Nome cliente', type: 'string' },
      { id: 'preventivo.client_email', label: 'Email cliente', type: 'string' },
      { id: 'preventivo.expires_at', label: 'Data validità', type: 'date' },
    ],
  },
  {
    id: 'preventivo_accettato',
    label: 'Preventivo accettato',
    description: 'Il cliente ha accettato il preventivo',
    icon: 'CheckSquare',
    categoria: 'preventivi',
    dbTable: 'quotes',
    dbEvent: 'UPDATE',
    configSchema: [
      { id: 'importo_minimo', label: 'Solo preventivi superiori a (€)', type: 'number', required: false, placeholder: 'Es: 5000', helpText: 'Lascia vuoto per qualsiasi importo' },
    ],
    outputVariables: [
      { id: 'preventivo.id', label: 'ID Preventivo', type: 'uuid' },
      { id: 'preventivo.quote_number', label: 'Numero preventivo', type: 'string' },
      { id: 'preventivo.total', label: 'Importo (€)', type: 'number' },
      { id: 'preventivo.client_name', label: 'Nome cliente', type: 'string' },
      { id: 'preventivo.client_email', label: 'Email cliente', type: 'string' },
      { id: 'preventivo.contact_id', label: 'ID Contatto', type: 'uuid' },
    ],
  },
  {
    id: 'preventivo_rifiutato',
    label: 'Preventivo rifiutato',
    description: 'Il cliente ha rifiutato il preventivo',
    icon: 'XCircle',
    categoria: 'preventivi',
    dbTable: 'quotes',
    dbEvent: 'UPDATE',
    outputVariables: [
      { id: 'preventivo.id', label: 'ID Preventivo', type: 'uuid' },
      { id: 'preventivo.quote_number', label: 'Numero preventivo', type: 'string' },
      { id: 'preventivo.client_name', label: 'Nome cliente', type: 'string' },
      { id: 'preventivo.client_email', label: 'Email cliente', type: 'string' },
    ],
    configSchema: [],
  },
  {
    id: 'preventivo_in_scadenza',
    label: 'Preventivo in scadenza',
    description: 'Scatta N giorni prima della scadenza di un preventivo non ancora risposto',
    icon: 'Hourglass',
    categoria: 'preventivi',
    dbEvent: 'SCHEDULED',
    outputVariables: [
      { id: 'preventivo.id', label: 'ID Preventivo', type: 'uuid' },
      { id: 'preventivo.quote_number', label: 'Numero preventivo', type: 'string' },
      { id: 'preventivo.total', label: 'Importo (€)', type: 'number' },
      { id: 'preventivo.client_name', label: 'Nome cliente', type: 'string' },
      { id: 'preventivo.client_email', label: 'Email cliente', type: 'string' },
      { id: 'preventivo.giorni_alla_scadenza', label: 'Giorni alla scadenza', type: 'number' },
    ],
    configSchema: [
      { id: 'giorni_prima', label: 'Giorni prima della scadenza', type: 'number', required: true, defaultValue: 3, min: 1, max: 30 },
    ],
  },
  {
    id: 'preventivo_senza_risposta',
    label: 'Preventivo inviato senza risposta',
    description: 'Scatta quando un preventivo inviato resta senza risposta da N giorni: né accettato né rifiutato',
    icon: 'Clock',
    categoria: 'preventivi',
    dbEvent: 'SCHEDULED',
    outputVariables: [
      { id: 'preventivo.id', label: 'ID Preventivo', type: 'uuid' },
      { id: 'preventivo.quote_number', label: 'Numero preventivo', type: 'string' },
      { id: 'preventivo.total', label: 'Importo (€)', type: 'number' },
      { id: 'preventivo.client_name', label: 'Nome cliente', type: 'string' },
      { id: 'preventivo.client_email', label: 'Email cliente', type: 'string' },
      { id: 'preventivo.giorni_da_invio', label: 'Giorni dall\'invio', type: 'number' },
      { id: 'preventivo.visualizzato', label: 'Il cliente lo ha aperto', type: 'boolean' },
    ],
    configSchema: [
      { id: 'giorni_senza_risposta', label: 'Giorni dall\'invio senza risposta', type: 'number', required: true, defaultValue: 5, min: 1, max: 60, helpText: 'Scatta una volta sola per preventivo, quando dall\'invio sono passati almeno N giorni senza accettazione né rifiuto' },
      { id: 'includi_arretrato', label: 'Considera anche le situazioni già aperte', type: 'boolean', required: false, helpText: 'Spento: dopo l\'accensione contano solo le situazioni nuove. Acceso: alla prima esecuzione parte anche per tutto ciò che era già in ritardo.' },
    ],
  },

  {
    id: 'manutenzione_in_scadenza',
    label: 'Manutenzione programmata in scadenza',
    description: 'Scatta N giorni prima della prossima manutenzione prevista da un piano attivo',
    icon: 'Wrench',
    categoria: 'assistenza',
    dbEvent: 'SCHEDULED',
    outputVariables: [
      { id: 'manutenzione.piano_id', label: 'ID Piano', type: 'uuid' },
      { id: 'manutenzione.titolo', label: 'Titolo del piano', type: 'string' },
      { id: 'manutenzione.prossima_scadenza', label: 'Data prevista', type: 'date' },
      { id: 'manutenzione.giorni_alla_scadenza', label: 'Giorni mancanti', type: 'number' },
      { id: 'contratto.id', label: 'ID Contratto', type: 'uuid' },
      { id: 'cliente.id', label: 'ID Cliente', type: 'uuid' },
    ],
    configSchema: [
      { id: 'giorni_prima', label: 'Giorni di preavviso', type: 'number', required: true, defaultValue: 30, min: 1, max: 180 },
    ],
  },
  {
    id: 'contratto_manutenzione_in_scadenza',
    label: 'Contratto di manutenzione in scadenza',
    description: 'Scatta N giorni prima della scadenza di un contratto di manutenzione attivo',
    icon: 'FileClock',
    categoria: 'assistenza',
    dbEvent: 'SCHEDULED',
    outputVariables: [
      { id: 'contratto.id', label: 'ID Contratto', type: 'uuid' },
      { id: 'contratto.nome', label: 'Nome contratto', type: 'string' },
      { id: 'contratto.canone', label: 'Canone (€)', type: 'number' },
      { id: 'contratto.data_scadenza', label: 'Data scadenza', type: 'date' },
      { id: 'contratto.giorni_alla_scadenza', label: 'Giorni mancanti', type: 'number' },
      { id: 'contratto.rinnovo_automatico', label: 'Si rinnova da solo', type: 'boolean' },
      { id: 'cliente.id', label: 'ID Cliente', type: 'uuid' },
    ],
    configSchema: [
      { id: 'giorni_prima', label: 'Giorni di preavviso', type: 'number', required: true, defaultValue: 60, min: 1, max: 365 },
    ],
  },
  {
    id: 'cantiere_lavori_conclusi',
    label: 'Lavori del cantiere conclusi',
    description: 'Scatta quando la data di fine lavori è passata e la commessa risulta completata',
    icon: 'PartyPopper',
    categoria: 'cantieri',
    dbEvent: 'SCHEDULED',
    outputVariables: [
      { id: 'cantiere.id', label: 'ID Commessa', type: 'uuid' },
      { id: 'cantiere.order_code', label: 'Codice commessa', type: 'string' },
      { id: 'cantiere.descrizione', label: 'Descrizione', type: 'string' },
      { id: 'cantiere.work_end_date', label: 'Fine lavori', type: 'date' },
      { id: 'cantiere.giorni_da_fine_lavori', label: 'Giorni dalla fine lavori', type: 'number' },
      { id: 'cliente.id', label: 'ID Cliente', type: 'uuid' },
    ],
    configSchema: [
      { id: 'giorni_dopo', label: 'Giorni dopo la fine lavori', type: 'number', required: false, defaultValue: 0, min: 0, max: 90, helpText: 'Utile per aspettare qualche giorno prima di chiedere la recensione' },
    ],
  },

  // ═══ TICKET ASSISTENZA ═══
  {
    id: 'ticket_creato',
    label: 'Nuovo ticket assistenza aperto',
    description: 'Scatta quando un cliente apre un nuovo ticket di supporto',
    icon: 'Ticket',
    categoria: 'assistenza',
    dbTable: 'tickets',
    dbEvent: 'INSERT',
    outputVariables: [
      { id: 'ticket.id', label: 'ID Ticket', type: 'uuid' },
      { id: 'ticket.subject', label: 'Oggetto', type: 'string' },
      { id: 'ticket.priority', label: 'Priorità', type: 'string' },
      { id: 'ticket.category', label: 'Categoria problema', type: 'string' },
      { id: 'ticket.customer_id', label: 'ID Cliente', type: 'uuid' },
      { id: 'ticket.assigned_to', label: 'Assegnato a', type: 'uuid' },
    ],
    configSchema: [
      { id: 'priorita_filtro', label: 'Solo ticket con priorità', type: 'select', required: false, options: [
        { value: '', label: 'Qualsiasi priorità' }, { value: 'urgente', label: 'Urgente 🔴' },
        { value: 'alta', label: 'Alta 🟠' }, { value: 'media', label: 'Normale 🟡' }, { value: 'bassa', label: 'Bassa 🟢' },
      ]},
    ],
  },
  {
    id: 'ticket_stato_cambiato',
    label: 'Stato ticket cambiato',
    description: 'Scatta quando un ticket cambia stato (aperto→in_lavorazione→risolto)',
    icon: 'RotateCcw',
    categoria: 'assistenza',
    dbTable: 'tickets',
    dbEvent: 'UPDATE',
    outputVariables: [
      { id: 'ticket.id', label: 'ID Ticket', type: 'uuid' },
      { id: 'ticket.subject', label: 'Oggetto', type: 'string' },
      { id: 'ticket.status', label: 'Nuovo stato', type: 'string' },
      { id: 'ticket.customer_id', label: 'ID Cliente', type: 'uuid' },
      { id: 'ticket.assigned_to', label: 'Assegnato a (user ID)', type: 'uuid' },
    ],
    configSchema: [
      // Gli stessi stati dell'assistenza (TICKET_STATI in src/types/tickets.ts), nello stesso ordine.
      { id: 'stato_a', label: 'Quando passa allo stato', type: 'select', required: true, options: [
        { value: 'aperto', label: 'Aperto' }, { value: 'sopralluogo', label: 'Sopralluogo da fare' }, { value: 'preventivo_da_approvare', label: 'Preventivo da approvare' }, { value: 'preventivo_rifiutato', label: 'Preventivo rifiutato' }, { value: 'in_attesa_cliente', label: 'In attesa del cliente' }, { value: 'in_attesa', label: 'In attesa' }, { value: 'in_attesa_merce', label: 'In attesa merce' }, { value: 'reclamo_fornitore', label: 'Reclamo al fornitore' }, { value: 'programmato', label: 'Programmato' }, { value: 'da_riprogrammare', label: 'Da riprogrammare' }, { value: 'in_lavorazione', label: 'In lavorazione' }, { value: 'risolto', label: 'Risolto ✅' }, { value: 'da_fatturare', label: 'Da fatturare' }, { value: 'chiuso', label: 'Chiuso' }, { value: 'annullato', label: 'Annullato' },
      ]},
      { id: 'stato_da', label: 'Solo se prima era', type: 'select', required: false, helpText: 'Facoltativo. Esempio: da «Risolto» ad «Aperto» riconosce un ticket riaperto.', options: [
        { value: '', label: 'Qualsiasi stato' }, { value: 'aperto', label: 'Aperto' }, { value: 'sopralluogo', label: 'Sopralluogo da fare' }, { value: 'preventivo_da_approvare', label: 'Preventivo da approvare' }, { value: 'preventivo_rifiutato', label: 'Preventivo rifiutato' }, { value: 'in_attesa_cliente', label: 'In attesa del cliente' }, { value: 'in_attesa', label: 'In attesa' }, { value: 'in_attesa_merce', label: 'In attesa merce' }, { value: 'reclamo_fornitore', label: 'Reclamo al fornitore' }, { value: 'programmato', label: 'Programmato' }, { value: 'da_riprogrammare', label: 'Da riprogrammare' }, { value: 'in_lavorazione', label: 'In lavorazione' }, { value: 'risolto', label: 'Risolto ✅' }, { value: 'da_fatturare', label: 'Da fatturare' }, { value: 'chiuso', label: 'Chiuso' }, { value: 'annullato', label: 'Annullato' },
      ]},
    ],
  },
  {
    id: 'ticket_senza_risposta',
    label: 'Ticket senza risposta da N ore',
    description: 'SLA alert: ticket aperto senza aggiornamenti da troppo tempo',
    icon: 'AlertTriangle',
    categoria: 'assistenza',
    dbEvent: 'SCHEDULED',
    outputVariables: [
      { id: 'ticket.id', label: 'ID Ticket', type: 'uuid' },
      { id: 'ticket.subject', label: 'Oggetto', type: 'string' },
      { id: 'ticket.ore_apertura', label: "Ore dall'apertura", type: 'number' },
      { id: 'ticket.customer_id', label: 'ID Cliente', type: 'uuid' },
      { id: 'ticket.assigned_to', label: 'Assegnato a (user ID)', type: 'uuid' },
    ],
    configSchema: [
      { id: 'ore_sla', label: 'SLA: ore massime senza risposta', type: 'number', required: true, defaultValue: 24, min: 1, max: 168, helpText: 'Es: 24 = scatta se il ticket è ancora aperto dopo 24h' },
      { id: 'includi_arretrato', label: 'Considera anche le situazioni già aperte', type: 'boolean', required: false, helpText: 'Spento: dopo l\'accensione contano solo le situazioni nuove. Acceso: alla prima esecuzione parte anche per tutto ciò che era già in ritardo.' },
    ],
  },

  // ═══ MAGAZZINO ═══
  {
    id: 'scorta_minima',
    label: 'Prodotto sotto scorta minima',
    description: 'Scatta quando la giacenza di un prodotto scende sotto il minimo',
    icon: 'AlertTriangle',
    categoria: 'magazzino',
    dbTable: 'warehouse_stock',
    dbEvent: 'UPDATE',
    outputVariables: [
      { id: 'prodotto.id', label: 'ID Prodotto', type: 'uuid' },
      { id: 'prodotto.name', label: 'Nome prodotto', type: 'string' },
      { id: 'prodotto.quantity', label: 'Giacenza attuale', type: 'number' },
      { id: 'prodotto.min_stock_level', label: 'Scorta minima impostata', type: 'number' },
      { id: 'prodotto.supplier_id', label: 'ID Fornitore', type: 'uuid' },
    ],
    configSchema: [],
  },
  {
    id: 'prodotto_esaurito',
    label: 'Prodotto esaurito (giacenza = 0)',
    description: 'Scatta quando un prodotto raggiunge giacenza zero',
    icon: 'XCircle',
    categoria: 'magazzino',
    dbTable: 'warehouse_stock',
    dbEvent: 'UPDATE',
    outputVariables: [
      { id: 'prodotto.id', label: 'ID Prodotto', type: 'uuid' },
      { id: 'prodotto.name', label: 'Nome prodotto', type: 'string' },
    ],
    configSchema: [],
  },
  {
    id: 'carico_magazzino',
    label: 'Nuovo carico in magazzino',
    description: 'Scatta quando arriva un nuovo carico di merce',
    icon: 'Warehouse',
    categoria: 'magazzino',
    dbTable: 'warehouse_movements',
    dbEvent: 'INSERT',
    outputVariables: [
      { id: 'carico.id', label: 'ID Movimento', type: 'uuid' },
      { id: 'carico.stock_item_id', label: 'ID Articolo', type: 'uuid' },
      { id: 'carico.quantity', label: 'Quantità', type: 'number' },
      { id: 'prodotto', label: 'Prodotto', type: 'string' },
      { id: 'unita', label: 'Unità di misura', type: 'string' },
      { id: 'destinazione', label: 'Destinazione (commessa o magazzino)', type: 'string' },
    ],
    configSchema: [],
  },

  // ═══ MARKETING ═══
  {
    id: 'email_aperta',
    label: 'Email di marketing aperta',
    description: "Il contatto ha aperto un'email della campagna",
    icon: 'Mail',
    categoria: 'marketing',
    dbEvent: 'UPDATE',
    outputVariables: [
      { id: 'contatto.id', label: 'ID Contatto', type: 'uuid' },
      { id: 'contatto.first_name', label: 'Nome contatto', type: 'string' },
      { id: 'contatto.last_name', label: 'Cognome contatto', type: 'string' },
      { id: 'contatto.full_name', label: 'Nome completo', type: 'string', example: 'Mario Rossi' },
      { id: 'contatto.email', label: 'Email', type: 'string' },
      { id: 'campagna.id', label: 'ID Campagna', type: 'uuid' },
      { id: 'campagna.nome', label: 'Nome campagna', type: 'string' },
    ],
    configSchema: [
      { id: 'campagna_id', label: 'Campagna specifica (opzionale)', type: 'entity_select', required: false, helpText: 'Lascia vuoto per qualsiasi campagna' },
    ],
  },
  {
    id: 'email_cliccata',
    label: 'Link email cliccato',
    description: "Il contatto ha cliccato un link nell'email",
    icon: 'Mail',
    categoria: 'marketing',
    dbEvent: 'UPDATE',
    outputVariables: [
      { id: 'contatto.id', label: 'ID Contatto', type: 'uuid' },
      { id: 'contatto.first_name', label: 'Nome', type: 'string' },
      { id: 'contatto.last_name', label: 'Cognome', type: 'string' },
      { id: 'contatto.full_name', label: 'Nome completo', type: 'string', example: 'Mario Rossi' },
      { id: 'contatto.email', label: 'Email', type: 'string' },
      { id: 'campagna.nome', label: 'Nome campagna', type: 'string' },
      { id: 'link.url', label: 'URL cliccato', type: 'string' },
    ],
    configSchema: [],
  },
  {
    id: 'form_compilato',
    label: 'Form compilato',
    description: 'Un visitatore ha compilato un form di lead generation',
    icon: 'ListTodo',
    categoria: 'marketing',
    dbEvent: 'INSERT',
    outputVariables: [
      { id: 'contatto.id', label: 'ID Contatto', type: 'uuid' },
      { id: 'contatto.first_name', label: 'Nome', type: 'string' },
      { id: 'contatto.last_name', label: 'Cognome', type: 'string' },
      { id: 'contatto.full_name', label: 'Nome completo', type: 'string', example: 'Mario Rossi' },
      { id: 'contatto.email', label: 'Email', type: 'string' },
      { id: 'contatto.phone', label: 'Telefono', type: 'string' },
      { id: 'form.nome', label: 'Nome form', type: 'string' },
      { id: 'form.pagina', label: 'Pagina di origine', type: 'string' },
    ],
    configSchema: [
      { id: 'form_id', label: 'Form specifico (opzionale)', type: 'entity_select', required: false },
    ],
  },
  {
    id: 'whatsapp_ricevuto',
    label: 'Messaggio WhatsApp ricevuto',
    description: 'Evento di compatibilità WhatsApp dei flussi esistenti, compreso il pool Locale piattaforma. Per distinguere i canali aziendali usa i nuovi trigger Meta o Locale.',
    icon: 'MessageSquare',
    categoria: 'marketing',
    dbEvent: 'INSERT',
    outputVariables: [
      { id: 'messaggio.id', label: 'ID Messaggio', type: 'uuid' },
      { id: 'messaggio.testo', label: 'Testo messaggio', type: 'string' },
      { id: 'messaggio.mittente', label: 'Numero mittente', type: 'string' },
      { id: 'contatto.id', label: 'ID Contatto (se trovato)', type: 'uuid' },
      { id: 'contatto.first_name', label: 'Nome contatto', type: 'string' },
      { id: 'contatto.last_name', label: 'Cognome contatto', type: 'string' },
      { id: 'contatto.full_name', label: 'Nome completo', type: 'string', example: 'Mario Rossi' },
    ],
    configSchema: [
      { id: 'numero_whatsapp_id', label: 'Solo sul numero (opzionale)', type: 'whatsapp_locale_number_select', required: false, helpText: 'Solo i messaggi arrivati a questo numero WhatsApp Locale: per esempio le risposte ai promemoria degli appuntamenti.' },
    ],
  },
  {
    id: 'whatsapp_meta_ricevuto',
    label: 'Messaggio WhatsApp Meta ricevuto',
    description: 'Un messaggio o una risposta ricevuti su WhatsApp Business Meta dell’azienda. Evento separato da WhatsApp Locale.',
    icon: 'MessageSquare',
    categoria: 'marketing',
    dbEvent: 'INSERT',
    outputVariables: [
      { id: 'messaggio.id', label: 'ID messaggio Meta', type: 'uuid' },
      { id: 'messaggio.testo', label: 'Testo ricevuto', type: 'string' },
      { id: 'messaggio.mittente', label: 'Numero mittente', type: 'string' },
      { id: 'contatto.id', label: 'ID contatto riconosciuto', type: 'uuid' },
      { id: 'contatto.first_name', label: 'Nome contatto', type: 'string' },
      { id: 'contatto.last_name', label: 'Cognome contatto', type: 'string' },
      { id: 'contatto.full_name', label: 'Nome completo', type: 'string' },
      { id: 'wa_number_id', label: 'Numero Meta ricevente', type: 'uuid' },
      { id: 'provider', label: 'Provider ricevente', type: 'string', example: 'meta' },
    ],
    configSchema: [
      { id: 'provider', label: 'Provider', type: 'select', required: true, options: [{ value: 'meta', label: 'WhatsApp Meta' }], defaultValue: 'meta' },
    ],
  },
  {
    id: 'whatsapp_locale_azienda_ricevuto',
    label: 'Messaggio WhatsApp Locale aziendale ricevuto',
    description: 'Un messaggio o una risposta ricevuti su una sessione WhatsApp Locale dell’azienda. Evento separato da Meta e dal pool della piattaforma.',
    icon: 'MessageSquare',
    categoria: 'marketing',
    dbEvent: 'INSERT',
    outputVariables: [
      { id: 'messaggio.id', label: 'ID messaggio Locale', type: 'uuid' },
      { id: 'messaggio.testo', label: 'Testo ricevuto', type: 'string' },
      { id: 'messaggio.mittente', label: 'Numero mittente', type: 'string' },
      { id: 'contatto.id', label: 'ID contatto riconosciuto', type: 'uuid' },
      { id: 'contatto.first_name', label: 'Nome contatto', type: 'string' },
      { id: 'contatto.last_name', label: 'Cognome contatto', type: 'string' },
      { id: 'contatto.full_name', label: 'Nome completo', type: 'string' },
      { id: 'session_id', label: 'Sessione Locale ricevente', type: 'uuid' },
      { id: 'provider', label: 'Provider ricevente', type: 'string', example: 'openwa' },
    ],
    configSchema: [
      { id: 'provider', label: 'Provider', type: 'select', required: true, options: [{ value: 'openwa', label: 'WhatsApp Locale aziendale' }], defaultValue: 'openwa' },
      { id: 'sessione_locale', label: 'Solo su questo numero aziendale (opzionale)', type: 'company_whatsapp_locale_session_select', required: false, helpText: 'Vuoto: ogni numero Locale dell’azienda. Le risposte arrivano nella relativa conversazione Locale.' },
    ],
  },
  {
    id: 'email_ricevuta',
    label: 'Email ricevuta da un contatto',
    description: 'Un contatto del CRM ha scritto o risposto per email (casella collegata o risposta a un\'email marketing)',
    icon: 'Mail',
    categoria: 'marketing',
    dbEvent: 'INSERT',
    outputVariables: [
      { id: 'from', label: 'Indirizzo di chi scrive', type: 'string' },
      { id: 'subject', label: 'Oggetto', type: 'string' },
      { id: 'message', label: 'Testo (senza l\'email citata)', type: 'string' },
      { id: 'casella', label: 'Casella che ha ricevuto', type: 'string' },
      { id: 'contatto.id', label: 'ID Contatto', type: 'uuid' },
      { id: 'contatto.first_name', label: 'Nome contatto', type: 'string' },
      { id: 'contatto.last_name', label: 'Cognome contatto', type: 'string' },
      { id: 'contatto.full_name', label: 'Nome completo', type: 'string', example: 'Mario Rossi' },
    ],
    configSchema: [],
  },
  {
    id: 'campagna_facebook_lead',
    label: 'Lead da campagna Facebook',
    description: 'Scatta quando un lead arriva da una campagna Facebook/Meta',
    icon: 'Users',
    categoria: 'marketing',
    dbEvent: 'INSERT',
    outputVariables: [
      { id: 'contatto.id', label: 'ID Contatto', type: 'uuid' },
      { id: 'contatto.first_name', label: 'Nome', type: 'string' },
      { id: 'contatto.last_name', label: 'Cognome', type: 'string' },
      { id: 'contatto.full_name', label: 'Nome completo', type: 'string', example: 'Mario Rossi' },
      { id: 'contatto.email', label: 'Email', type: 'string' },
      { id: 'contatto.phone', label: 'Telefono', type: 'string' },
      { id: 'campagna.nome', label: 'Nome campagna', type: 'string' },
    ],
    // Stile GHL: il trigger può essere ristretto a una pagina e/o ad alcuni
    // moduli lead. Vuoto = scatta per qualsiasi lead Meta dell'azienda.
    configSchema: [
      { id: 'page_id', label: 'Pagina Facebook', type: 'meta_page_select', required: false, helpText: 'Scatta solo per i lead di questa pagina. Vuoto = tutte le pagine collegate.' },
      { id: 'form_ids', label: 'Moduli lead', type: 'meta_form_multi_select', required: false, helpText: 'Scatta solo per i lead di questi moduli. Vuoto = tutti i moduli.' },
    ],
  },

  // ═══ HR & PERSONALE ═══
  {
    id: 'dipendente_creato',
    label: 'Nuovo dipendente aggiunto',
    description: 'Scatta quando viene inserito un nuovo dipendente/collaboratore',
    icon: 'UserPlus',
    categoria: 'hr',
    dbTable: 'profiles',  // FIX B7: tabella reale è profiles, non employees
    dbEvent: 'INSERT',
    outputVariables: [
      { id: 'dipendente.id', label: 'ID Dipendente', type: 'uuid' },
      { id: 'dipendente.first_name', label: 'Nome', type: 'string' },
      { id: 'dipendente.last_name', label: 'Cognome', type: 'string' },
      { id: 'dipendente.email', label: 'Email', type: 'string' },
      { id: 'dipendente.role_type', label: 'Ruolo', type: 'string' },
    ],
    configSchema: [],
  },
  {
    id: 'contratto_in_scadenza',
    label: 'Contratto dipendente in scadenza',
    description: 'Scatta N giorni prima della scadenza di un contratto',
    icon: 'FileText',
    categoria: 'hr',
    dbTable: 'profiles',  // FIX B7: collegato alla tabella profiles
    dbEvent: 'SCHEDULED',
    outputVariables: [
      { id: 'dipendente.id', label: 'ID Dipendente', type: 'uuid' },
      { id: 'dipendente.first_name', label: 'Nome', type: 'string' },
      { id: 'dipendente.last_name', label: 'Cognome', type: 'string' },
      { id: 'contratto.scadenza', label: 'Data scadenza contratto', type: 'date' },
      { id: 'contratto.giorni_rimanenti', label: 'Giorni rimanenti', type: 'number' },
    ],
    configSchema: [
      { id: 'giorni_prima', label: 'Giorni prima della scadenza', type: 'number', required: true, defaultValue: 30, min: 1, max: 180 },
    ],
  },
  {
    id: 'documento_hr_in_scadenza',
    label: 'Documento del personale in scadenza',
    description: 'Scatta quando un documento HR (DURC, visita medica, corso sicurezza…) sta per scadere — emesso dal controllo scadenze giornaliero',
    icon: 'FileWarning',
    categoria: 'hr',
    dbEvent: 'SCHEDULED',
    outputVariables: [
      { id: 'dipendente.nome', label: 'Dipendente', type: 'string', example: 'Mario Rossi' },
      { id: 'documento.categoria', label: 'Tipo documento', type: 'string', example: 'DURC' },
      { id: 'documento.titolo', label: 'Titolo documento', type: 'string' },
      { id: 'documento.scadenza', label: 'Data scadenza', type: 'string', example: '31/08/2026' },
      { id: 'documento.giorni_rimanenti', label: 'Giorni rimanenti', type: 'number' },
    ],
    configSchema: [
      { id: 'categoria_documento', label: 'Tipo documento', type: 'select', required: false, defaultValue: 'tutte', options: [
        { value: 'tutte', label: 'Tutti i documenti' },
        { value: 'durc', label: 'DURC' },
        { value: 'contratto', label: 'Contratto' },
        { value: 'visita_medica', label: 'Visita medica' },
        { value: 'corso_sicurezza', label: 'Corso sicurezza' },
        { value: 'idoneita', label: 'Idoneità' },
        { value: 'patente', label: 'Patente' },
        { value: 'documento_identita', label: "Documento d'identità" },
        { value: 'permesso_soggiorno', label: 'Permesso di soggiorno' },
        { value: 'unilav', label: 'Unilav' },
        { value: 'altro', label: 'Altro' },
      ], helpText: 'La finestra di preavviso è quella impostata sul documento in Personale (alert giorni prima).' },
    ],
  },
  {
    id: 'documento_azienda_in_scadenza',
    label: "Documento dell'azienda in scadenza",
    description: "Scatta quando un documento dell'azienda (certificazione, polizza, iscrizione…) sta per scadere o è scaduto — emesso dal controllo scadenze giornaliero, una volta per documento",
    icon: 'FileWarning',
    categoria: 'generale',
    dbEvent: 'SCHEDULED',
    outputVariables: [
      { id: 'documento.titolo', label: 'Documento', type: 'string', example: 'Attestazione SOA' },
      { id: 'documento.categoria', label: 'Categoria', type: 'string', example: 'Appalti pubblici' },
      { id: 'documento.ente', label: 'Ente', type: 'string' },
      { id: 'documento.numero', label: 'Numero', type: 'string' },
      { id: 'documento.scadenza', label: 'Data scadenza', type: 'string', example: '28/11/2026' },
      { id: 'documento.giorni_rimanenti', label: 'Giorni rimanenti', type: 'number' },
    ],
    configSchema: [
      { id: 'categoria_documento', label: 'Categoria', type: 'select', required: false, defaultValue: 'tutte', options: [
        { value: 'tutte', label: 'Tutti i documenti' },
        { value: 'certificazioni', label: 'Certificazioni' },
        { value: 'appalti_pubblici', label: 'Appalti pubblici' },
        { value: 'assicurazioni', label: 'Assicurazioni' },
        { value: 'ambiente_rifiuti', label: 'Ambiente e rifiuti' },
        { value: 'sedi_utenze', label: 'Sedi e utenze' },
        { value: 'sicurezza', label: 'Sicurezza' },
        { value: 'altro', label: 'Altro' },
      ], helpText: "Il preavviso è quello impostato sul documento in Impostazioni → Documenti dell'azienda." },
    ],
  },
  {
    id: 'scadenza_sicurezza',
    label: 'Scadenza della sicurezza di cantiere',
    description: 'Scatta quando un documento o un adempimento della sicurezza (POS, DURC di una ditta, formazione, verifiche…) sta per scadere o è scaduto — emesso dal controllo scadenze giornaliero, una volta per scadenza',
    icon: 'AlertTriangle',
    categoria: 'cantieri',
    dbEvent: 'SCHEDULED',
    outputVariables: [
      { id: 'scadenza.cosa', label: 'Cosa scade', type: 'string', example: 'DURC · Edil Rossi' },
      { id: 'scadenza.data', label: 'Data scadenza', type: 'string', example: '28/11/2026' },
      { id: 'scadenza.giorni_rimanenti', label: 'Giorni rimanenti', type: 'number' },
      { id: 'scadenza.ditta', label: 'Ditta', type: 'string' },
      { id: 'cantiere.codice', label: 'Codice cantiere', type: 'string' },
      { id: 'cantiere.cliente', label: 'Cliente', type: 'string' },
    ],
    configSchema: [
      { id: 'categoria_documento', label: 'Tipo', type: 'select', required: false, defaultValue: 'tutte', options: [
        { value: 'tutte', label: 'Tutte le scadenze' },
        { value: 'durc', label: 'DURC' },
        { value: 'pos_ditte', label: 'POS delle ditte' },
        { value: 'idoneita_tecnica', label: 'Idoneità tecnico-professionale' },
        { value: 'formazione', label: 'Formazione' },
        { value: 'corso_formazione', label: 'Corso di formazione' },
        { value: 'visita_medica', label: 'Visita medica' },
        { value: 'verifiche_attrezzature', label: 'Verifica di attrezzature' },
        { value: 'patente_crediti', label: 'Patente a crediti' },
        { value: 'altro', label: 'Altro' },
      ], helpText: 'Con il cantiere il flusso parte sulla commessa; una scadenza non legata a un cantiere parte sull\'azienda.' },
    ],
  },
  {
    id: 'ferie_richiesta',
    label: 'Richiesta ferie/permesso inviata',
    description: 'Un dipendente ha inviato una richiesta di ferie o permesso',
    icon: 'Calendar',
    categoria: 'hr',
    dbEvent: 'INSERT',
    configSchema: [
      { id: 'tipo_richiesta_filtro', label: 'Solo richieste di tipo', type: 'select', required: false, options: [
        { value: '', label: 'Tutti i tipi' },
        { value: 'ferie', label: 'Ferie' },
        { value: 'permesso', label: 'Permesso' },
      ], helpText: 'Il tipo di assenza è un dato personale: nei flussi non entrano malattia e infortunio.' },
    ],
    outputVariables: [
      { id: 'richiesta.id', label: 'ID Richiesta', type: 'uuid' },
      { id: 'dipendente.first_name', label: 'Nome dipendente', type: 'string' },
      { id: 'dipendente.last_name', label: 'Cognome dipendente', type: 'string' },
      { id: 'richiesta.tipo', label: 'Tipo (ferie/permesso)', type: 'string' },
      { id: 'richiesta.data_inizio', label: 'Dal', type: 'date' },
      { id: 'richiesta.data_fine', label: 'Al', type: 'date' },
      { id: 'richiesta.giorni', label: 'Numero giorni', type: 'number' },
    ],
  },
  {
    id: 'candidato_creato',
    label: 'Nuovo candidato in selezione',
    description: 'Scatta quando entra un candidato nella banca dati (dal modulo del sito, a mano, da campagna)',
    icon: 'UserPlus',
    categoria: 'hr',
    dbTable: 'hr_candidati',
    dbEvent: 'INSERT',
    configSchema: [
      { id: 'fonte_filtro', label: 'Solo da questa fonte', type: 'select', required: false, options: [
        { value: '', label: 'Tutte le fonti' },
        { value: 'sito', label: 'Sito / annuncio (modulo)' },
        { value: 'manuale', label: 'Inserito a mano' },
        { value: 'campagna', label: 'Campagna di ricerca' },
        { value: 'segnalazione', label: 'Segnalazione' },
        { value: 'test_attitudinale', label: 'Test attitudinale' },
        { value: 'altro', label: 'Altro' },
      ], helpText: 'Vuoto = scatta per ogni candidato, da qualsiasi fonte' },
      { id: 'ruolo_filtro', label: 'Solo se il ruolo contiene', type: 'text', required: false, placeholder: 'Es. muratore', helpText: 'Confronto "contiene", senza maiuscole/minuscole. Vuoto = tutti i ruoli' },
    ],
    outputVariables: [
      { id: 'candidato.id', label: 'ID Candidato', type: 'uuid' },
      { id: 'candidato.nome', label: 'Nome', type: 'string' },
      { id: 'candidato.cognome', label: 'Cognome', type: 'string' },
      { id: 'candidato.email', label: 'Email', type: 'string' },
      { id: 'candidato.telefono', label: 'Telefono', type: 'string' },
      { id: 'candidato.ruolo', label: 'Ruolo cercato', type: 'string' },
      { id: 'candidato.citta', label: 'Città', type: 'string' },
      { id: 'candidato.fonte', label: 'Fonte (sito/manuale/campagna…)', type: 'string' },
    ],
  },
  {
    id: 'candidato_fase_cambiata',
    label: 'Candidato spostato di fase',
    description: 'Il candidato passa a una nuova fase della pipeline di selezione (kanban o scheda)',
    icon: 'ArrowRightCircle',
    categoria: 'hr',
    dbTable: 'hr_candidati',
    dbEvent: 'UPDATE',
    configSchema: [
      { id: 'fase_a', label: 'Solo quando arriva in questa fase', type: 'text', required: false, placeholder: 'Es. Offerta', helpText: 'Nome della fase come scritto nella pipeline. Vuoto = ogni spostamento' },
    ],
    outputVariables: [
      { id: 'candidato.id', label: 'ID Candidato', type: 'uuid' },
      { id: 'candidato.nome', label: 'Nome', type: 'string' },
      { id: 'candidato.cognome', label: 'Cognome', type: 'string' },
      { id: 'candidato.ruolo', label: 'Ruolo cercato', type: 'string' },
      { id: 'candidato.fase_nome', label: 'Nuova fase', type: 'string' },
      { id: 'candidato.fase_precedente', label: 'Fase precedente', type: 'string' },
    ],
  },
  {
    id: 'candidato_assunto',
    label: 'Candidato assunto',
    description: "L'esito della selezione diventa Assunto: parte l'onboarding",
    icon: 'CheckCircle2',
    categoria: 'hr',
    dbTable: 'hr_candidati',
    dbEvent: 'UPDATE',
    configSchema: [
      { id: 'ruolo_filtro', label: 'Solo se il ruolo contiene', type: 'text', required: false, placeholder: 'Es. posatore', helpText: 'Vuoto = ogni assunzione' },
    ],
    outputVariables: [
      { id: 'candidato.id', label: 'ID Candidato', type: 'uuid' },
      { id: 'candidato.nome', label: 'Nome', type: 'string' },
      { id: 'candidato.cognome', label: 'Cognome', type: 'string' },
      { id: 'candidato.email', label: 'Email', type: 'string' },
      { id: 'candidato.telefono', label: 'Telefono', type: 'string' },
      { id: 'candidato.ruolo', label: 'Ruolo', type: 'string' },
    ],
  },
  {
    id: 'colloquio_fissato',
    label: 'Colloquio registrato/fissato',
    description: 'Viene registrato un colloquio per un candidato (anche futuro, già in calendario)',
    icon: 'CalendarClock',
    categoria: 'hr',
    dbTable: 'hr_candidati_colloqui',
    dbEvent: 'INSERT',
    configSchema: [
      { id: 'tipo_colloquio_filtro', label: 'Solo colloqui di tipo', type: 'select', required: false, options: [
        { value: '', label: 'Tutti i tipi' },
        { value: 'telefonico', label: 'Telefonico' },
        { value: 'conoscitivo', label: 'Conoscitivo' },
        { value: 'tecnico', label: 'Tecnico' },
        { value: 'in_cantiere', label: 'Prova in cantiere' },
        { value: 'finale', label: 'Finale' },
      ] },
    ],
    outputVariables: [
      { id: 'colloquio.id', label: 'ID Colloquio', type: 'uuid' },
      { id: 'candidato.nome', label: 'Nome candidato', type: 'string' },
      { id: 'candidato.cognome', label: 'Cognome candidato', type: 'string' },
      { id: 'colloquio.data_colloquio', label: 'Data colloquio', type: 'date' },
      { id: 'colloquio.ora_colloquio', label: 'Ora', type: 'string' },
      { id: 'colloquio.tipo', label: 'Tipo colloquio', type: 'string' },
    ],
  },

  // ═══ CANTIERI ═══
  {
    id: 'cantiere_creato',
    label: 'Nuovo cantiere aperto',
    description: 'Scatta alla creazione di un nuovo cantiere/commessa',
    icon: 'Building2',
    categoria: 'cantieri',
    dbTable: 'orders',  // FIX B9: il cantiere è un record orders nel DB
    dbEvent: 'INSERT',
    outputVariables: [
      // FIX B9: namespace corretto ordine.* (il cantiere è un orders record)
      { id: 'ordine.id', label: 'ID Cantiere', type: 'uuid' },
      { id: 'ordine.order_code', label: 'Codice cantiere', type: 'string' },
      { id: 'ordine.description', label: 'Descrizione cantiere', type: 'string' },
      { id: 'ordine.total_amount', label: 'Importo commessa (€)', type: 'number' },
      { id: 'ordine.work_start_date', label: 'Data inizio prevista', type: 'date' },
      { id: 'ordine.work_end_date', label: 'Data fine prevista', type: 'date' },
      { id: 'ordine.assigned_to', label: 'Responsabile (user ID)', type: 'uuid' },
      { id: 'ordine.customer_id', label: 'ID Cliente', type: 'uuid' },
    ],
    configSchema: [],
  },
  {
    id: 'cantiere_fase_completata',
    label: 'Fase cantiere completata',
    description: 'Scatta quando viene completata una fase/milestone del cantiere',
    icon: 'CheckSquare',
    categoria: 'cantieri',
    dbEvent: 'UPDATE',
    outputVariables: [
      { id: 'fase.id', label: 'ID Fase', type: 'uuid' },
      { id: 'fase.nome', label: 'Nome fase', type: 'string' },
      { id: 'cantiere.id', label: 'ID Cantiere', type: 'uuid' },
      { id: 'cantiere.nome', label: 'Nome cantiere', type: 'string' },
    ],
    configSchema: [],
  },
  {
    id: 'cantiere_in_ritardo',
    label: 'Cantiere in ritardo sulla data di fine',
    description: 'Scatta quando un cantiere supera la data di fine prevista',
    icon: 'AlertTriangle',
    categoria: 'cantieri',
    dbEvent: 'SCHEDULED',
    outputVariables: [
      { id: 'cantiere.id', label: 'ID Cantiere', type: 'uuid' },
      { id: 'cantiere.nome', label: 'Nome cantiere', type: 'string' },
      { id: 'cantiere.giorni_ritardo', label: 'Giorni di ritardo', type: 'number' },
      { id: 'cantiere.responsabile_id', label: 'Responsabile (user ID)', type: 'uuid' },
    ],
    configSchema: [
      { id: 'giorni_tolleranza', label: 'Giorni di tolleranza', type: 'number', required: true, defaultValue: 0, min: 0, max: 30 },
      { id: 'includi_arretrato', label: 'Considera anche le situazioni già aperte', type: 'boolean', required: false, helpText: 'Spento: dopo l\'accensione contano solo le situazioni nuove. Acceso: alla prima esecuzione parte anche per tutto ciò che era già in ritardo.' },
    ],
  },

  // ═══ TASK ═══
  {
    id: 'task_creato',
    label: 'Nuova attività creata',
    description: 'Scatta alla creazione di un nuovo task/attività',
    icon: 'CheckSquare',
    categoria: 'task',
    dbEvent: 'INSERT',
    outputVariables: [
      { id: 'task.id', label: 'ID Task', type: 'uuid' },
      { id: 'task.title', label: 'Titolo', type: 'string' },
      { id: 'task.priority', label: 'Priorità', type: 'string' },
      { id: 'task.assigned_to', label: 'Assegnato a (user ID)', type: 'uuid' },
      { id: 'task.due_date', label: 'Data scadenza', type: 'date' },
    ],
    configSchema: [
      { id: 'priorita_filtro', label: 'Solo task con priorità', type: 'select', required: false, options: [
        { value: '', label: 'Qualsiasi' }, { value: 'urgente', label: 'Urgente' },
        { value: 'alta', label: 'Alta' }, { value: 'media', label: 'Media' }, { value: 'bassa', label: 'Bassa' },
      ]},
    ],
  },
  {
    id: 'task_completato',
    label: 'Attività completata',
    description: 'Scatta quando un task viene marcato come completato',
    icon: 'ClipboardCheck',
    categoria: 'task',
    dbEvent: 'UPDATE',
    outputVariables: [
      { id: 'task.id', label: 'ID Task', type: 'uuid' },
      { id: 'task.title', label: 'Titolo', type: 'string' },
      { id: 'task.completato_da', label: 'Completato da (user ID)', type: 'uuid' },
    ],
    configSchema: [],
  },
  {
    id: 'task_riaperto',
    label: 'Attività riaperta',
    description: 'Scatta quando un\'attività già chiusa viene riaperta',
    icon: 'RotateCcw',
    categoria: 'task',
    dbEvent: 'UPDATE',
    outputVariables: [
      { id: 'task.id', label: 'ID Task', type: 'uuid' },
      { id: 'task.title', label: 'Titolo', type: 'string' },
    ],
    configSchema: [],
  },
  {
    id: 'task_scaduto',
    label: 'Attività scaduta senza completamento',
    description: 'Scatta quando una attività supera la data di scadenza',
    icon: 'Clock',
    categoria: 'task',
    dbEvent: 'SCHEDULED',
    outputVariables: [
      { id: 'task.id', label: 'ID Task', type: 'uuid' },
      { id: 'task.title', label: 'Titolo', type: 'string' },
      { id: 'task.assigned_to', label: 'Assegnato a (user ID)', type: 'uuid' },
      { id: 'task.giorni_ritardo', label: 'Giorni di ritardo', type: 'number' },
    ],
    configSchema: [
      { id: 'includi_arretrato', label: 'Considera anche le situazioni già aperte', type: 'boolean', required: false, helpText: 'Spento: dopo l\'accensione contano solo le situazioni nuove. Acceso: alla prima esecuzione parte anche per tutto ciò che era già in ritardo.' },
    ],
  },

  // ═══ SCHEDULATI / MANUALI ═══
  // ── Moduli economici (18/12/2026): margini, costi, SAL, incassi, controllo acquisti ──
  {
    id: 'commessa_margine_sotto_soglia',
    label: 'Il margine di una commessa peggiora',
    description: 'Scatta quando il semaforo del margine passa da verde a giallo o rosso, o da giallo a rosso',
    icon: 'TrendingDown',
    categoria: 'ordini',
    dbEvent: 'order_margin_alert',
    outputVariables: [
      { id: 'order_id', label: 'Commessa (codice interno)', type: 'uuid' },
      { id: 'order_code', label: 'Codice commessa', type: 'string' },
      { id: 'margine', label: 'Margine (€)', type: 'number' },
      { id: 'margine_perc', label: 'Margine (%)', type: 'number' },
      { id: 'soglia_perc', label: 'Soglia del margine (%)', type: 'number' },
      { id: 'semaforo', label: 'Semaforo adesso', type: 'string' },
      { id: 'semaforo_prima', label: 'Semaforo prima', type: 'string' },
      { id: 'causa', label: 'Cosa pesa di più', type: 'string' },
    ],
    // Segnale dei moduli economici: lo emette il database (bozza non ancora applicata).
    configSchema: [],
  },
  {
    id: 'commessa_margine_in_calo',
    label: 'Il margine di una commessa scende di 5 punti',
    description: 'Scatta quando il margine perde 5 punti (o multipli) rispetto al valore più alto che aveva raggiunto',
    icon: 'TrendingDown',
    categoria: 'ordini',
    dbEvent: 'order_margin_drop',
    outputVariables: [
      { id: 'order_id', label: 'Commessa (codice interno)', type: 'uuid' },
      { id: 'order_code', label: 'Codice commessa', type: 'string' },
      { id: 'margine_perc', label: 'Margine (%)', type: 'number' },
      { id: 'picco_perc', label: 'Margine più alto raggiunto (%)', type: 'number' },
      { id: 'punti_persi', label: 'Punti di margine persi', type: 'number' },
      { id: 'causa', label: 'Cosa pesa di più', type: 'string' },
    ],
    // Segnale dei moduli economici: lo emette il database (bozza non ancora applicata).
    configSchema: [],
  },
  {
    id: 'commessa_budget_soglia',
    label: 'I costi di una commessa raggiungono una soglia',
    description: 'Scatta quando i costi sostenuti arrivano al 50, 75, 90 o 100% del costo previsto',
    icon: 'Gauge',
    categoria: 'ordini',
    dbEvent: 'order_budget_threshold',
    outputVariables: [
      { id: 'order_id', label: 'Commessa (codice interno)', type: 'uuid' },
      { id: 'order_code', label: 'Codice commessa', type: 'string' },
      { id: 'soglia', label: 'Soglia raggiunta (%)', type: 'number' },
      { id: 'consumo_perc', label: 'Costo previsto già speso (%)', type: 'number' },
      { id: 'costo_sostenuto', label: 'Costi sostenuti (€)', type: 'number' },
      { id: 'costo_previsto', label: 'Costo previsto (€)', type: 'number' },
      { id: 'avanzamento_perc', label: 'Avanzamento dei lavori (%)', type: 'number' },
    ],
    // Segnale dei moduli economici: lo emette il database (bozza non ancora applicata).
    configSchema: [],
  },
  {
    id: 'commessa_costi_avanti_ai_lavori',
    label: 'I costi corrono più dei lavori',
    description: 'Scatta quando la parte di costo previsto già spesa supera l\'avanzamento dei lavori di almeno 15 punti',
    icon: 'Gauge',
    categoria: 'ordini',
    dbEvent: 'order_cost_ahead_of_progress',
    outputVariables: [
      { id: 'order_id', label: 'Commessa (codice interno)', type: 'uuid' },
      { id: 'order_code', label: 'Codice commessa', type: 'string' },
      { id: 'consumo_perc', label: 'Costo previsto già speso (%)', type: 'number' },
      { id: 'avanzamento_perc', label: 'Avanzamento dei lavori (%)', type: 'number' },
      { id: 'divario_punti', label: 'Punti di distanza fra costi e lavori', type: 'number' },
      { id: 'costo_sostenuto', label: 'Costi sostenuti (€)', type: 'number' },
      { id: 'costo_previsto', label: 'Costo previsto (€)', type: 'number' },
    ],
    // Segnale dei moduli economici: lo emette il database (bozza non ancora applicata).
    configSchema: [],
  },
  {
    id: 'sal_non_fatturato',
    label: 'Un SAL approvato non è ancora fatturato',
    description: 'Scatta quando un SAL approvato o firmato resta senza fattura dopo 1, 7, 15 e 30 giorni',
    icon: 'FileWarning',
    categoria: 'fatturazione',
    dbEvent: 'sal_not_invoiced',
    outputVariables: [
      { id: 'order_id', label: 'Commessa (codice interno)', type: 'uuid' },
      { id: 'order_code', label: 'Codice commessa', type: 'string' },
      { id: 'sal_id', label: 'SAL (codice interno)', type: 'uuid' },
      { id: 'numero_sal', label: 'Numero del SAL', type: 'string' },
      { id: 'importo', label: 'Importo (€)', type: 'number' },
      { id: 'stato', label: 'Stato', type: 'string' },
      { id: 'dal', label: 'Da quando', type: 'date' },
      { id: 'giorni', label: 'Giorni passati', type: 'number' },
      { id: 'gradino', label: 'Gradino dei giorni', type: 'number' },
    ],
    // Segnale dei moduli economici: lo emette il database (bozza non ancora applicata).
    configSchema: [],
  },
  {
    id: 'costi_non_attribuiti',
    label: 'Ci sono costi non ancora attribuiti',
    description: 'Una volta a settimana, solo se ci sono fatture dei fornitori ferme, persone senza costo orario o materiali usciti senza costo',
    icon: 'ListChecks',
    categoria: 'fatturazione',
    dbEvent: 'unassigned_costs_digest',
    outputVariables: [
      { id: 'fatture_fornitori_ferme', label: 'Fatture dei fornitori ferme', type: 'number' },
      { id: 'fatture_fornitori_importo', label: 'Importo delle fatture ferme (€)', type: 'number' },
      { id: 'persone_senza_costo_orario', label: 'Persone senza costo orario', type: 'number' },
      { id: 'commesse_con_materiali_senza_costo', label: 'Commesse con materiali senza costo', type: 'number' },
      { id: 'movimenti_senza_costo', label: 'Uscite di materiale senza costo', type: 'number' },
      { id: 'settimana', label: 'Settimana', type: 'string' },
    ],
    // Segnale dei moduli economici: lo emette il database (bozza non ancora applicata).
    configSchema: [],
  },
  {
    id: 'incasso_scaduto',
    label: 'Un incasso è scaduto',
    description: 'Scatta quando un incasso ancora aperto supera 1, 7, 15, 30 e 60 giorni dalla data prevista. Prima di ogni passo l\'automazione ricontrolla: se nel frattempo è stato pagato, si ferma',
    icon: 'AlarmClock',
    categoria: 'fatturazione',
    dbEvent: 'receivable_overdue',
    outputVariables: [
      { id: 'scadenza_id', label: 'Scadenza (codice interno)', type: 'uuid' },
      { id: 'descrizione', label: 'Descrizione', type: 'string' },
      { id: 'due_date', label: 'Data prevista', type: 'date' },
      { id: 'importo', label: 'Importo (€)', type: 'number' },
      { id: 'incassato', label: 'Già incassato (€)', type: 'number' },
      { id: 'residuo', label: 'Ancora da incassare (€)', type: 'number' },
      { id: 'giorni_scaduta', label: 'Giorni di ritardo', type: 'number' },
      { id: 'gradino', label: 'Gradino dei giorni', type: 'number' },
      { id: 'rata_numero', label: 'Numero della rata', type: 'number' },
      { id: 'invoice_id', label: 'Fattura (codice interno)', type: 'uuid' },
      { id: 'order_id', label: 'Commessa (codice interno)', type: 'uuid' },
      { id: 'contact_id', label: 'Contatto (codice interno)', type: 'uuid' },
    ],
    // Segnale dei moduli economici: lo emette il database (bozza non ancora applicata).
    configSchema: [],
  },
  {
    id: 'controllo_acquisti_eccezione',
    label: 'Il controllo acquisti segnala un problema',
    description: 'Scatta quando una fattura del fornitore non torna con bolla e ordine, mancano bolle, o un materiale rischia di arrivare tardi',
    icon: 'AlertTriangle',
    categoria: 'ordini',
    dbEvent: 'operations_exception_opened',
    outputVariables: [
      { id: 'eccezione_id', label: 'Segnalazione (codice interno)', type: 'uuid' },
      { id: 'tipo', label: 'Tipo di problema', type: 'string' },
      { id: 'origine_id', label: 'Documento di origine (codice interno)', type: 'uuid' },
      { id: 'order_id', label: 'Commessa (codice interno)', type: 'uuid' },
      { id: 'titolo', label: 'Titolo', type: 'string' },
      { id: 'scadenza', label: 'Da risolvere entro', type: 'date' },
      { id: 'responsabile_id', label: 'Responsabile (codice interno)', type: 'uuid' },
      { id: 'problemi', label: 'Problemi trovati', type: 'string' },
      { id: 'motivo', label: 'Motivo', type: 'string' },
    ],
    // Segnale dei moduli economici: lo emette il database (bozza non ancora applicata).
    configSchema: [],
  },
  {
    id: 'controllo_acquisti_risolto',
    label: 'Un problema del controllo acquisti è stato risolto',
    description: 'Scatta quando il problema segnalato viene chiuso',
    icon: 'CheckCircle',
    categoria: 'ordini',
    dbEvent: 'operations_exception_closed',
    outputVariables: [
      { id: 'eccezione_id', label: 'Segnalazione (codice interno)', type: 'uuid' },
      { id: 'tipo', label: 'Tipo di problema', type: 'string' },
      { id: 'origine_id', label: 'Documento di origine (codice interno)', type: 'uuid' },
      { id: 'order_id', label: 'Commessa (codice interno)', type: 'uuid' },
      { id: 'titolo', label: 'Titolo', type: 'string' },
      { id: 'scadenza', label: 'Da risolvere entro', type: 'date' },
      { id: 'responsabile_id', label: 'Responsabile (codice interno)', type: 'uuid' },
      { id: 'problemi', label: 'Problemi trovati', type: 'string' },
    ],
    // Segnale dei moduli economici: lo emette il database (bozza non ancora applicata).
    configSchema: [],
  },
  {
    id: 'situazione_che_dura',
    label: 'Una situazione che dura da troppo',
    description: 'Scatta quando qualcosa resta fermo oltre i giorni che scegli: un preventivo mai inviato, un appuntamento senza esito, una commessa ferma nello stesso stato',
    icon: 'Hourglass',
    categoria: 'generale',
    dbEvent: 'SCHEDULED',
    outputVariables: [
      { id: 'giorni_fermo', label: 'Da quanti giorni dura', type: 'number', example: '5' },
    ],
    // Elenco chiuso: le situazioni stanno in supabase/functions/_shared/automationSituazioni.ts.
    // Il controllo gira una volta al giorno; l'avviso parte una volta per ogni volta che la
    // situazione si presenta (se si sblocca e torna, riparte).
    configSchema: [
      { id: 'situazione', label: 'Quale situazione', type: 'select', required: true, options: OPZIONI_SITUAZIONE },
      { id: 'giorni', label: 'Da almeno quanti giorni', type: 'number', required: true, defaultValue: 3, min: 1, max: 365 },
      { id: 'stato', label: 'Solo le commesse in questo stato (opzionale)', type: 'text', required: false, placeholder: 'Es: in_attesa_materiale', helpText: 'Vale solo per «Commessa ferma nello stesso stato». Vuoto: qualsiasi stato non concluso.' },
      { id: 'includi_arretrato', label: 'Considera anche le situazioni già aperte', type: 'boolean', required: false, helpText: 'Spento: dopo l\'accensione contano solo le situazioni nuove. Acceso: alla prima esecuzione parte anche per tutto ciò che era già fermo.' },
    ],
  },
  {
    id: 'cron_giornaliero',
    label: 'Ogni giorno (di mattina)',
    description: "L'automazione parte da sola ogni mattina",
    icon: 'Clock',
    categoria: 'generale',
    dbEvent: 'SCHEDULED',
    outputVariables: [
      { id: 'cron.data', label: 'Data esecuzione', type: 'date' },
      { id: 'cron.ora', label: 'Ora esecuzione', type: 'string' },
    ],
    // NB: nessun campo orario — il controllo schedulati gira una volta al
    // giorno (di mattina). Un orario configurabile sarebbe stato decorativo.
    configSchema: [],
  },
  {
    id: 'cron_settimanale',
    label: 'Ogni settimana (giorno fisso)',
    description: 'L\'automazione parte una volta alla settimana, di mattina nel giorno scelto',
    icon: 'Calendar',
    categoria: 'generale',
    dbEvent: 'SCHEDULED',
    outputVariables: [
      { id: 'cron.data', label: 'Data esecuzione', type: 'date' },
      { id: 'cron.giorno', label: 'Giorno della settimana', type: 'string' },
    ],
    configSchema: [
      { id: 'giorno', label: 'Giorno della settimana', type: 'select', required: true, defaultValue: 'lunedi', options: [
        { value: 'lunedi', label: 'Lunedì' }, { value: 'martedi', label: 'Martedì' },
        { value: 'mercoledi', label: 'Mercoledì' }, { value: 'giovedi', label: 'Giovedì' },
        { value: 'venerdi', label: 'Venerdì' }, { value: 'sabato', label: 'Sabato' }, { value: 'domenica', label: 'Domenica' },
      ]},
    ],
  },
  {
    id: 'cron_mensile',
    label: 'Ogni mese (giorno fisso)',
    description: 'L\'automazione parte una volta al mese, di mattina nel giorno scelto',
    icon: 'Calendar',
    categoria: 'generale',
    dbEvent: 'SCHEDULED',
    outputVariables: [
      { id: 'cron.data', label: 'Data esecuzione', type: 'date' },
      { id: 'cron.mese', label: 'Mese', type: 'string' },
    ],
    configSchema: [
      { id: 'giorno_mese', label: 'Giorno del mese', type: 'number', required: true, defaultValue: 1, min: 1, max: 28, helpText: 'Max 28 per evitare problemi con febbraio' },
    ],
  },
  {
    id: 'manuale',
    label: 'Avvio manuale',
    description: 'L\'automazione parte quando qualcuno preme «Esegui»',
    icon: 'Play',
    categoria: 'generale',
    dbEvent: 'SCHEDULED',
    outputVariables: [
      { id: 'manuale.avviato_da', label: 'Avviato da (user ID)', type: 'uuid' },
      { id: 'manuale.timestamp', label: 'Timestamp avvio', type: 'date' },
    ],
    configSchema: [],
  },

  // ═══ PIATTAFORMA (solo area superadmin) ═══
  {
    id: 'azienda_creata',
    label: 'Nuova azienda registrata',
    description: 'Si attiva quando viene creata una nuova azienda sulla piattaforma',
    icon: 'Building',
    categoria: 'piattaforma',
    dbEvent: 'PLATFORM_COMPANY_CREATED',
    outputVariables: [
      { id: 'nome', label: 'Nome admin (per i saluti)', type: 'string', example: 'Marco' },
      { id: 'cognome', label: 'Cognome admin', type: 'string', example: 'Rossi' },
      { id: 'nome_completo', label: 'Nome completo admin', type: 'string', example: 'Marco Rossi' },
      { id: 'azienda', label: 'Nome azienda', type: 'string', example: 'Costruzioni Rossi' },
      { id: 'azienda.id', label: 'ID Azienda', type: 'uuid' },
      { id: 'azienda.name', label: 'Nome azienda (alt.)', type: 'string' },
      { id: 'azienda.email', label: 'Email admin', type: 'string' },
      { id: 'azienda.piano', label: 'Piano attuale', type: 'string' },
      { id: 'azienda.created_at', label: 'Data creazione', type: 'date' },
    ],
    configSchema: [],
  },
  {
    id: 'piano_cambiato',
    label: 'Piano modificato',
    description: 'Si attiva quando un\'azienda cambia piano (upgrade o downgrade)',
    icon: 'CreditCard',
    categoria: 'piattaforma',
    dbEvent: 'PLATFORM_PLAN_CHANGED',
    outputVariables: [
      { id: 'azienda.id', label: 'ID Azienda', type: 'uuid' },
      { id: 'azienda.name', label: 'Nome azienda', type: 'string' },
      { id: 'piano.vecchio', label: 'Piano precedente', type: 'string' },
      { id: 'piano.nuovo', label: 'Nuovo piano', type: 'string' },
    ],
    configSchema: [
      { id: 'tipo_cambio', label: 'Tipo cambio', type: 'select', required: false, options: [
        { value: '', label: 'Qualsiasi' },
        { value: 'upgrade', label: 'Solo upgrade' },
        { value: 'downgrade', label: 'Solo downgrade' },
      ]},
    ],
  },
  {
    id: 'abbonamento_cancellato',
    label: 'Abbonamento cancellato',
    description: 'Si attiva quando un\'azienda cancella l\'abbonamento',
    icon: 'XCircle',
    categoria: 'piattaforma',
    dbEvent: 'PLATFORM_SUBSCRIPTION_CANCELLED',
    outputVariables: [
      { id: 'azienda.id', label: 'ID Azienda', type: 'uuid' },
      { id: 'azienda.name', label: 'Nome azienda', type: 'string' },
      { id: 'abbonamento.piano', label: 'Piano cancellato', type: 'string' },
      { id: 'abbonamento.motivo', label: 'Motivo cancellazione', type: 'string' },
    ],
    configSchema: [],
  },
  {
    id: 'trial_in_scadenza',
    label: 'Trial in scadenza',
    description: 'Si attiva quando il trial entra nella finestra di preavviso scelta. Una nuova iscrizione dipende dalle impostazioni di rientro del flusso.',
    icon: 'Clock',
    categoria: 'piattaforma',
    dbEvent: 'PLATFORM_TRIAL_EXPIRING',
    outputVariables: [
      { id: 'azienda.id', label: 'ID Azienda', type: 'uuid' },
      { id: 'azienda.name', label: 'Nome azienda', type: 'string' },
      { id: 'trial.scadenza', label: 'Data scadenza trial', type: 'date' },
      { id: 'trial.giorni_rimasti', label: 'Giorni rimasti', type: 'number' },
    ],
    configSchema: [
      { id: 'giorni_prima', label: 'Giorni prima della scadenza', type: 'number', required: true, defaultValue: 3, min: 1, max: 30 },
    ],
  },
  {
    id: 'crediti_ai_bassi',
    label: 'Crediti AI in esaurimento',
    description: 'Si attiva quando i crediti AI di un\'azienda scendono sotto la soglia',
    icon: 'AlertTriangle',
    categoria: 'piattaforma',
    dbEvent: 'PLATFORM_AI_CREDITS_LOW',
    outputVariables: [
      { id: 'azienda.id', label: 'ID Azienda', type: 'uuid' },
      { id: 'azienda.name', label: 'Nome azienda', type: 'string' },
      { id: 'crediti.saldo', label: 'Saldo attuale (€)', type: 'number' },
    ],
    configSchema: [
      { id: 'soglia_eur', label: 'Soglia minima (€)', type: 'number', required: true, defaultValue: 5, min: 0 },
    ],
  },
  {
    id: 'ticket_piattaforma_aperto',
    label: 'Ticket di assistenza aperto',
    description: 'Si attiva quando un\'azienda apre un nuovo ticket di supporto',
    icon: 'MessageSquare',
    categoria: 'piattaforma',
    dbEvent: 'PLATFORM_TICKET_OPENED',
    outputVariables: [
      { id: 'azienda.id', label: 'ID Azienda', type: 'uuid' },
      { id: 'azienda.name', label: 'Nome azienda', type: 'string' },
      { id: 'ticket.id', label: 'ID Ticket', type: 'uuid' },
      { id: 'ticket.titolo', label: 'Titolo ticket', type: 'string' },
      { id: 'ticket.priorita', label: 'Priorità', type: 'string' },
    ],
    configSchema: [
      { id: 'priorita_filtro', label: 'Filtra per priorità (opzionale)', type: 'select', required: false, options: [
        { value: '', label: 'Qualsiasi' },
        { value: 'urgente', label: 'Urgente' },
        { value: 'alta', label: 'Alta' },
        { value: 'normale', label: 'Normale' },
      ]},
    ],
  },
  {
    id: 'azienda_in_pausa',
    label: 'Azienda messa in pausa',
    description: 'Si attiva quando un\'azienda viene sospesa dalla piattaforma',
    icon: 'PauseCircle',
    categoria: 'piattaforma',
    dbEvent: 'PLATFORM_COMPANY_PAUSED',
    outputVariables: [
      { id: 'azienda.id', label: 'ID Azienda', type: 'uuid' },
      { id: 'azienda.name', label: 'Nome azienda', type: 'string' },
      { id: 'pausa.motivo', label: 'Motivo sospensione', type: 'string' },
    ],
    configSchema: [],
  },
  {
    id: 'cliente_contrattualizzato',
    label: 'Cliente contrattualizzato (opportunità vinta)',
    description: 'Si attiva quando un\'opportunità CRM viene marcata come vinta. L\'account azienda esiste solo dopo l\'azione di creazione: l\'opportunità vinta non lo crea da sola.',
    icon: 'FileCheck',
    categoria: 'piattaforma',
    dbEvent: 'opportunity_won',
    outputVariables: [
      { id: 'contatto.email', label: 'Email contatto', type: 'string' },
      { id: 'contatto.first_name', label: 'Nome contatto', type: 'string' },
      { id: 'opportunita.id', label: 'ID Opportunità', type: 'uuid' },
      { id: 'opportunita.value', label: 'Valore contratto (€)', type: 'number' },
    ],
    configSchema: [],
  },
  {
    id: 'pagamento_piattaforma_ricevuto',
    label: 'Pagamento abbonamento ricevuto',
    description: 'Si attiva quando viene registrato un pagamento abbonamento da parte di un\'azienda cliente (piattaforma)',
    icon: 'CheckCircle',
    categoria: 'piattaforma',
    dbEvent: 'PLATFORM_PAYMENT_RECEIVED',
    outputVariables: [
      { id: 'azienda.id', label: 'ID Azienda', type: 'uuid' },
      { id: 'azienda.name', label: 'Nome azienda', type: 'string' },
      { id: 'pagamento.importo', label: 'Importo (€)', type: 'number' },
      { id: 'pagamento.data', label: 'Data pagamento', type: 'date' },
      { id: 'pagamento.metodo', label: 'Metodo di pagamento', type: 'string' },
    ],
    configSchema: [],
  },
  {
    // ID rinominato per evitare collisione con il trigger 'fattura_scaduta'
    // di categoria 'fatturazione' (TRIGGER_MAP avrebbe sovrascritto l'uno con l'altro).
    id: 'fattura_piattaforma_scaduta',
    label: 'Fattura scaduta / non pagata',
    description: 'Si attiva per un addebito aperto con una scadenza di pagamento conosciuta. Le vecchie fatture Stripe senza scadenza importata non vengono considerate scadute.',
    icon: 'AlertCircle',
    categoria: 'piattaforma',
    dbEvent: 'PLATFORM_INVOICE_OVERDUE',
    outputVariables: [
      { id: 'azienda.id', label: 'ID Azienda', type: 'uuid' },
      { id: 'azienda.name', label: 'Nome azienda', type: 'string' },
      { id: 'fattura.importo', label: 'Importo fattura (€)', type: 'number' },
      { id: 'fattura.scadenza', label: 'Data scadenza', type: 'date' },
      { id: 'fattura.giorni_ritardo', label: 'Giorni di ritardo', type: 'number' },
    ],
    configSchema: [
      { id: 'giorni_ritardo_min', label: 'Scatta dopo X giorni di ritardo', type: 'number', required: true, defaultValue: 1, min: 1, max: 90 },
    ],
  },
];

// ─── ACTION CATALOG ──────────────────────────────────────────────────────────
// Placeholders use real DB variable names

export const ACTION_CATALOG: ActionDefinition[] = [

  // ═══ TASK & ATTIVITÀ ═══
  {
    id: 'crea_task',
    label: 'Crea attività',
    description: 'Crea un nuovo task nella sezione Attività',
    icon: 'CheckSquare',
    categoria: 'task',
    outputVariables: [{ id: 'task.id', label: 'ID Task creato', type: 'uuid' }],
    configSchema: [
      { id: 'titolo', label: 'Titolo attività', type: 'text', required: true, placeholder: 'Es: Chiamare {{contatto.first_name}} per follow-up', supportsVariables: true },
      { id: 'descrizione', label: 'Descrizione', type: 'textarea', required: false, supportsVariables: true },
      { id: 'priorita', label: 'Priorità', type: 'select', required: true, defaultValue: 'media', options: [
        { value: 'urgente', label: 'Urgente 🔴' }, { value: 'alta', label: 'Alta 🟠' },
        { value: 'media', label: 'Media 🟡' }, { value: 'bassa', label: 'Bassa 🟢' },
      ]},
      { id: 'assegnato_a', label: 'Assegna a', type: 'user_select', required: false, helpText: 'Lascia vuoto per assegnarla a chi segue l\'elemento che ha fatto partire l\'automazione' },
      { id: 'scadenza_giorni', label: 'Scadenza (giorni dalla creazione)', type: 'number', required: false, min: 0, max: 365, placeholder: 'Es: 3' },
    ],
  },
  {
    id: 'aggiorna_task',
    label: 'Aggiorna stato attività',
    description: 'Cambia stato, priorità o assegnatario di un task esistente',
    icon: 'Edit',
    categoria: 'task',
    configSchema: [
      { id: 'task_id', label: 'ID Task (usa variabile)', type: 'text', required: true, supportsVariables: true, placeholder: '{{task.id}}', helpText: 'Di solito è l\'attività che ha fatto partire l\'automazione: sceglila dal menu delle variabili' },
      { id: 'stato', label: 'Nuovo stato', type: 'select', required: false, options: [
        { value: 'da_fare', label: 'Da fare' }, { value: 'in_corso', label: 'In corso' },
        { value: 'in_attesa', label: 'In attesa' }, { value: 'completato', label: 'Completato' }, { value: 'annullato', label: 'Annullato' },
      ]},
      { id: 'priorita', label: 'Nuova priorità', type: 'select', required: false, options: [
        { value: '', label: 'Non cambiare' }, { value: 'urgente', label: 'Urgente' },
        { value: 'alta', label: 'Alta' }, { value: 'media', label: 'Media' }, { value: 'bassa', label: 'Bassa' },
      ]},
    ],
  },

  // ═══ COMUNICAZIONI ═══
  {
    id: 'notifica_interna',
    label: 'Notifica interna',
    description: 'Avvisa il team via email, notifica in-app o SMS quando scatta il flusso (es. "nuovo lead da chiamare")',
    icon: 'BellRing',
    categoria: 'comunicazione',
    configSchema: [
      { id: 'tipo', label: 'Tipo di notifica', type: 'select', required: true, defaultValue: 'email', options: [
        { value: 'email', label: 'Email' },
        { value: 'app', label: 'Notifica in-app (campanella)' },
        { value: 'sms', label: 'SMS' },
      ]},
      { id: 'destinatari_utenti', label: 'Utenti del team', type: 'user_multi_select', required: false, helpText: 'Per email/SMS si usano i recapiti del profilo utente; per la notifica in-app la campanella.' },
      { id: 'destinatari_extra', label: 'Destinatari extra (separati da virgola)', type: 'text', required: false, placeholder: 'notifiche@azienda.it, +39333…', helpText: 'Indirizzi email per tipo Email, numeri per SMS. Si sommano agli utenti del team.' },
      { id: 'oggetto', label: 'Oggetto (email)', type: 'text', required: false, supportsVariables: true, placeholder: 'Nuovo lead {{contatto.source}}: {{contatto.full_name}} — {{contatto.city}}' },
      { id: 'messaggio', label: 'Messaggio', type: 'textarea', required: true, supportsVariables: true, placeholder: 'Nuovo lead da chiamare: {{contatto.full_name}} — {{contact.phone}} ({{contact.city}})' },
    ],
  },
  {
    id: 'invia_notifica_inapp',
    label: 'Invia notifica in-app',
    description: "Invia una notifica push all'utente nella piattaforma",
    icon: 'Bell',
    categoria: 'comunicazione',
    configSchema: [
      { id: 'user_id', label: 'Destinatario (user_id)', type: 'user_select', required: true, helpText: 'Puoi usare {{opportunita.assigned_to}} per notificare il responsabile' },
      { id: 'titolo', label: 'Titolo notifica', type: 'text', required: true, supportsVariables: true, placeholder: 'Es: Nuovo lead: {{contatto.first_name}} {{contatto.last_name}}' },
      { id: 'testo', label: 'Testo notifica', type: 'textarea', required: false, supportsVariables: true },
      { id: 'link', label: 'URL di destinazione (opzionale)', type: 'text', required: false, supportsVariables: true },
    ],
  },
  {
    id: 'invia_email',
    label: 'Invia email',
    description: "Invia un'email a un indirizzo specifico o variabile",
    icon: 'Mail',
    categoria: 'comunicazione',
    configSchema: [
      { id: 'destinatario', label: 'A (indirizzo email)', type: 'text', required: true, supportsVariables: true, placeholder: '{{contatto.email}}' },
      { id: 'cc', label: 'CC (opzionale)', type: 'text', required: false, supportsVariables: true },
      { id: 'oggetto', label: 'Oggetto', type: 'text', required: true, supportsVariables: true, placeholder: 'Es: Conferma appuntamento - {{appuntamento.appointment_date}}' },
      { id: 'corpo', label: 'Corpo email (HTML supportato)', type: 'textarea', required: true, supportsVariables: true, placeholder: "Gentile {{contatto.first_name}},\n\nLa tua richiesta è stata ricevuta..." },
      // Modello salvato (Email Marketing → Modelli): se c'è, oggetto e corpo
      // vengono letti dal modello a OGNI invio — cambiare il modello cambia
      // tutte le email che lo usano. Prima qui c'era un campo `template` con
      // una sola opzione vuota: nessuno lo popolava e il motore non lo leggeva.
      { id: 'modello_id', label: 'Modello salvato', type: 'select', required: false, options: [{ value: '', label: 'Nessun modello (scrivo il testo qui)' }], helpText: "Se scegli un modello, oggetto e testo arrivano da lì a ogni invio." },
      { id: 'solo_con_consenso', label: 'Solo a chi ha dato il consenso marketing', type: 'boolean', required: false, helpText: 'Se acceso, il messaggio parte solo verso i contatti con il consenso alle comunicazioni commerciali registrato. Per gli altri il passo si ferma e resta scritto nel registro.' },
    ],
  },
  {
    id: 'invia_whatsapp',
    label: 'Invia WhatsApp Meta',
    description: 'Invia tramite WhatsApp Business Meta. Usa modelli approvati o la finestra di assistenza; non passa a WhatsApp Locale.',
    icon: 'MessageSquare',
    categoria: 'comunicazione',
    configSchema: [
      { id: 'numero', label: 'Numero di telefono', type: 'text', required: true, supportsVariables: true, placeholder: '{{contatto.phone}}' },
      // Il modello (24/09/2026): senza, il testo libero arriva solo a chi ha
      // scritto nelle ultime 24 ore. Il motore rilegge il modello a ogni invio.
      { id: 'modello_whatsapp', label: 'Modello approvato da Meta', type: 'whatsapp_template_select', required: false },
      { id: 'messaggio', label: 'Testo messaggio', type: 'textarea', required: true, supportsVariables: true, placeholder: "Ciao {{contatto.first_name}}, ti confermiamo l'appuntamento di...", helpText: 'Solo senza modello: parte se il cliente ha scritto nelle ultime 24 ore.' },
      { id: 'solo_con_consenso', label: 'Solo a chi ha dato il consenso marketing', type: 'boolean', required: false, helpText: 'Se acceso, il messaggio parte solo verso i contatti con il consenso alle comunicazioni commerciali registrato. Per gli altri il passo si ferma e resta scritto nel registro.' },
    ],
  },
  {
    // categoria 'piattaforma' → visibile SOLO nel builder admin (le aziende non
    // vedono questa categoria). Coerente col gate engine platform-only.
    id: 'invia_whatsapp_locale',
    label: 'Invia WhatsApp Locale',
    description: 'Invia da un numero WhatsApp non-ufficiale del pool piattaforma (solo marketing/outreach della piattaforma)',
    icon: 'MessageSquare',
    categoria: 'piattaforma',
    configSchema: [
      { id: 'numero', label: 'Numero di telefono', type: 'text', required: true, supportsVariables: true, placeholder: '{{contatto.phone}}' },
      { id: 'messaggio', label: 'Testo messaggio', type: 'textarea', required: true, supportsVariables: true, placeholder: "Ciao {{contatto.first_name}}, ..." },
      { id: 'numero_mittente', label: 'Numero che scrive', type: 'whatsapp_locale_number_select', required: false, helpText: 'Vuoto = sceglie il sistema tra i numeri liberi, con i limiti anti-blocco. Scelto = parte sempre da quel numero, e le risposte arrivano lì.' },
      { id: 'fasce_orarie', label: 'Fasce orarie', type: 'text', required: false, placeholder: '8-12, 14-20', helpText: "Fuori fascia il messaggio aspetta la prossima apertura. Vale sempre anche la finestra generale dei numeri (Impostazioni → WhatsApp Locale)." },
    ],
  },
  {
    id: 'invia_whatsapp_locale_azienda',
    label: 'Invia WhatsApp Locale aziendale',
    description: 'Accoda un messaggio dal numero aziendale scelto. Rispetta consenso, opt-out, fasce e disponibilità; nessun fallback su Meta o numeri piattaforma.',
    icon: 'MessageSquare',
    categoria: 'comunicazione',
    configSchema: [
      { id: 'provider', label: 'Provider', type: 'select', required: true, options: [{value:'openwa',label:'WhatsApp Locale'}], defaultValue:'openwa' },
      { id: 'sessione_locale', label: 'Sessione WhatsApp aziendale', type: 'company_whatsapp_locale_session_select', required: true, helpText: 'Scegli il numero dell’azienda. Nessuna selezione automatica o cambio mittente.' },
      { id: 'messaggio', label: 'Testo o didascalia', type: 'textarea', required: true, supportsVariables: true, helpText: 'Obbligatorio se non alleghi foto o PDF.' },
      { id: 'allegato_locale', label: 'Foto o PDF', type: 'company_whatsapp_locale_media' },
      { id: 'finalita', label: 'Finalità', type: 'select', required: true, options: [{value:'marketing',label:'Marketing (consenso registrato obbligatorio)'},{value:'transactional',label:'Comunicazione operativa richiesta'}], defaultValue:'marketing' },
      { id: 'finestra_inizio', label: 'Invia dalle (ora italiana)', type: 'text', required: true, placeholder:'08:00', defaultValue:'08:00' },
      { id: 'finestra_fine', label: 'Invia fino alle (ora italiana)', type: 'text', required: true, placeholder:'20:00', defaultValue:'20:00' },
      { id: 'solo_con_consenso', label: 'Solo a chi ha dato il consenso marketing', type: 'boolean', required: false, helpText: 'Se acceso, il messaggio parte solo verso i contatti con il consenso alle comunicazioni commerciali registrato. Per gli altri il passo si ferma e resta scritto nel registro.' },
    ],
  },
  {
    id: 'invia_sms',
    label: 'Invia SMS',
    description: 'Invia un SMS al numero specificato',
    icon: 'MessageSquare',
    categoria: 'comunicazione',
    configSchema: [
      { id: 'numero', label: 'Numero di telefono', type: 'text', required: true, supportsVariables: true, placeholder: '{{contatto.phone}}' },
      { id: 'testo', label: 'Testo SMS (max 160 caratteri)', type: 'textarea', required: true, supportsVariables: true },
      { id: 'solo_con_consenso', label: 'Solo a chi ha dato il consenso marketing', type: 'boolean', required: false, helpText: 'Se acceso, il messaggio parte solo verso i contatti con il consenso alle comunicazioni commerciali registrato. Per gli altri il passo si ferma e resta scritto nel registro.' },
    ],
  },
  {
    id: 'chiama_ai',
    label: 'Chiamata AI',
    description: 'Avvia una telefonata con un agente vocale AI al contatto del flusso',
    icon: 'Phone',
    categoria: 'comunicazione',
    configSchema: [
      { id: 'ai_agent_id', label: 'Agente vocale', type: 'entity_select', required: true, helpText: "Seleziona l'agente vocale che effettuerà la chiamata. Richiede un numero Telnyx collegato all'agente nella tab Telefonia." },
    ],
  },

  // ═══ CRM ═══
  {
    id: 'aggiungi_tag',
    label: 'Aggiungi tag a contatto',
    description: 'Aggiunge uno o più tag a un contatto per segmentazione',
    icon: 'Tag',
    categoria: 'crm',
    configSchema: [
      // Niente «ID Contatto»: il motore applica i tag SEMPRE al contatto con
      // cui il flusso è partito (entityId dell'iscrizione) e questo campo non
      // lo leggeva. Era obbligatorio ma il pannello non lo mostrava più: un
      // requisito impossibile che bloccava «Pubblica» (11/09/2026, flusso
      // «Facebook Green Energy»: trigger lead Facebook → il contatto c'è già).
      { id: 'tags', label: 'Tag da aggiungere', type: 'tag_input', required: true, placeholder: 'cliente_vip, follow_up' },
    ],
  },
  {
    id: 'rimuovi_tag',
    label: 'Rimuovi tag da contatto',
    description: 'Rimuove uno o più tag da un contatto',
    icon: 'Tag',
    categoria: 'crm',
    configSchema: [
      // Niente «ID Contatto»: il motore applica i tag SEMPRE al contatto con
      // cui il flusso è partito (entityId dell'iscrizione) e questo campo non
      // lo leggeva. Era obbligatorio ma il pannello non lo mostrava più: un
      // requisito impossibile che bloccava «Pubblica» (11/09/2026, flusso
      // «Facebook Green Energy»: trigger lead Facebook → il contatto c'è già).
      { id: 'tags', label: 'Tag da rimuovere', type: 'tag_input', required: true },
    ],
  },
  {
    id: 'crea_opportunita',
    label: 'Crea o aggiorna opportunità',
    // Repeated enquiries preserve the classification and the current owner.
    description: "Crea l’opportunità per il cliente collegato. Se è già aperta nella stessa pipeline, registra la nuova richiesta senza cambiare fase o chi la segue.",
    icon: 'DollarSign',
    categoria: 'crm',
    outputVariables: [{ id: 'opportunita.id', label: 'ID Opportunità creata', type: 'uuid' }],
    configSchema: [
      // The worker resolves the contact from the original event record.
      { id: 'nome', label: 'Nome opportunità', type: 'text', required: true, supportsVariables: true, placeholder: 'Es: {{contatto.full_name}} - Facebook' },
      { id: 'valore', label: 'Valore (€)', type: 'text', required: false, supportsVariables: true, placeholder: '{{preventivo.total}}' },
      // Pipeline/fase REALI dell'azienda (prima c'era uno stage hardcoded che
      // non corrispondeva a nessuna pipeline): l'executor legge pipeline_id +
      // stage_id (con fallback legacy su `stage` per i flussi vecchi).
      { id: 'pipeline_id', label: 'Pipeline', type: 'pipeline_select', required: true },
      { id: 'stage_id', label: 'Fase pipeline', type: 'pipeline_stage_select', required: true },
      { id: 'fonte', label: 'Fonte opportunità', type: 'text', required: false, supportsVariables: true, placeholder: 'Es: facebook', helpText: 'Comparirà come Fonte sulla scheda opportunità.' },
      { id: 'assegnato_a', label: 'Venditore', type: 'user_select', required: false, helpText: 'Assegna le nuove opportunità o quelle senza venditore. Non sostituisce chi le sta già seguendo.' },
      { id: 'call_center_id', label: 'Call center (opzionale)', type: 'user_select', required: false, helpText: 'Assegna le nuove opportunità o quelle senza call center. Mantiene l’assegnazione esistente.' },
    ],
  },
  {
    id: 'aggiorna_punteggio',
    label: 'Aggiorna punteggio contatto',
    description: 'Aumenta, diminuisce o imposta il lead score del contatto (per prioritizzare i lead caldi)',
    icon: 'TrendingUp',
    categoria: 'crm',
    configSchema: [
      { id: 'score_mode', label: 'Operazione', type: 'select', required: true, defaultValue: 'add', options: [
        { value: 'add', label: 'Aggiungi punti' },
        { value: 'subtract', label: 'Togli punti' },
        { value: 'set', label: 'Imposta a valore fisso' },
      ]},
      { id: 'score_value', label: 'Punti', type: 'number', required: true, defaultValue: 10, min: 0, max: 1000 },
    ],
  },
  {
    id: 'sposta_opportunita',
    label: 'Sposta opportunità a fase',
    description: 'Cambia la fase di una opportunità esistente nella pipeline',
    icon: 'BarChart3',
    categoria: 'crm',
    configSchema: [
      // Pipeline/fase REALI (stage_id è un UUID FK): gli slug del vecchio
      // catalogo facevano fallire l'update con "invalid input syntax for uuid".
      { id: 'pipeline_id', label: 'Pipeline', type: 'pipeline_select', required: true },
      { id: 'stage_id', label: 'Nuova fase', type: 'pipeline_stage_select', required: true },
      { id: 'opportunita_id', label: 'ID Opportunità (opzionale)', type: 'text', required: false, supportsVariables: true, placeholder: '{{opportunita.id}} — vuoto = opportunità aperte del contatto' },
    ],
  },
  {
    id: 'assegna_agente',
    label: 'Assegna responsabile',
    description: 'Assegna un responsabile a un contatto, opportunità o ticket',
    icon: 'UserCheck',
    categoria: 'crm',
    configSchema: [
      { id: 'entity_type', label: 'Tipo entità', type: 'select', required: true, options: [
        { value: 'contacts', label: 'Contatto' }, { value: 'opportunities', label: 'Opportunità' },
        { value: 'tickets', label: 'Ticket' }, { value: 'tasks', label: 'Task' },
      ]},
      // Niente «ID entità»: il motore lavora SEMPRE sull'entità con cui il
      // flusso è partito e ignorava questo campo — scriverci un altro id dava
      // l'illusione di agire altrove.
      { id: 'strategia', label: 'Strategia assegnazione', type: 'select', required: true, options: [
        { value: 'specifico', label: 'Agente specifico' }, { value: 'round_robin', label: 'Round-robin (rotazione)' },
        { value: 'meno_carico', label: 'Meno carico di lavoro' },
      ]},
      { id: 'agente_id', label: 'Agente (se strategia = specifico)', type: 'user_select', required: false },
      { id: 'agenti_ids', label: 'Agenti tra cui distribuire (round-robin / meno carico)', type: 'user_multi_select', required: false, helpText: 'Seleziona 2+ venditori: i nuovi lead verranno distribuiti tra loro a rotazione (round-robin) o assegnati a chi ha meno opportunità aperte (meno carico).' },
    ],
  },
  {
    id: 'aggiorna_campo',
    label: 'Aggiorna campo entità',
    description: 'Cambia un campo dell\'elemento collegato. Per stati e importi usa i passi dedicati.',
    icon: 'Edit',
    categoria: 'crm',
    configSchema: [
      { id: 'tabella', label: 'Entità da aggiornare', type: 'select', required: true, defaultValue:'contacts', options: [
        { value: 'contacts', label: 'Contatto' }, { value: 'opportunities', label: 'Opportunità' },
        { value: 'tickets', label: 'Ticket assistenza' }, { value: 'tasks', label: 'Task' },
        { value: 'orders', label: 'Ordine' }, { value: 'invoices', label: 'Fattura' },
      ]},
      // Niente «ID entità»: il motore lavora SEMPRE sull'entità con cui il
      // flusso è partito e ignorava questo campo — scriverci un altro id dava
      // l'illusione di agire altrove.
      { id: 'campo', label: 'Campo da aggiornare', type: 'text', required: true, placeholder: 'Scegli dal selettore del pannello; i campi personalizzati usano un ID stabile.' },
      { id: 'valore', label: 'Nuovo valore', type: 'text', required: true, supportsVariables: true },
    ],
  },

  // ═══ OPERATIVO ═══
  {
    id: 'crea_bozza_ordine',
    label: 'Crea bozza ordine',
    description: 'Genera automaticamente una bozza di ordine da preventivo o opportunità vinta',
    icon: 'Package',
    categoria: 'ordini',
    outputVariables: [{ id: 'ordine.id', label: 'ID Ordine bozza', type: 'uuid' }],
    configSchema: [
      { id: 'cliente_id', label: 'ID Cliente', type: 'text', required: true, supportsVariables: true, placeholder: '{{contatto.id}} o {{opportunita.contact_id}}' },
      { id: 'titolo', label: 'Descrizione ordine', type: 'text', required: true, supportsVariables: true, placeholder: 'Es: Ordine da preventivo {{preventivo.quote_number}}' },
      { id: 'importo', label: 'Importo (€)', type: 'text', required: false, supportsVariables: true, placeholder: '{{preventivo.total}}' },
      { id: 'note', label: 'Note interne', type: 'textarea', required: false, supportsVariables: true },
      { id: 'assegnato_a', label: 'Assegna a', type: 'user_select', required: false },
    ],
  },
  {
    id: 'crea_bozza_preventivo',
    label: 'Crea bozza preventivo',
    description: 'Genera automaticamente una bozza di preventivo',
    icon: 'FileText',
    categoria: 'preventivi',
    outputVariables: [{ id: 'preventivo.id', label: 'ID Preventivo bozza', type: 'uuid' }],
    configSchema: [
      { id: 'cliente_id', label: 'ID Cliente', type: 'text', required: true, supportsVariables: true, placeholder: '{{contatto.id}}' },
      { id: 'titolo', label: 'Titolo preventivo', type: 'text', required: true, supportsVariables: true, placeholder: 'Es: Preventivo per {{contatto.company_name}}' },
      { id: 'validita_giorni', label: 'Validità (giorni)', type: 'number', required: false, defaultValue: 30 },
      { id: 'assegnato_a', label: 'Assegna a', type: 'user_select', required: false },
    ],
  },
  {
    id: 'crea_cantiere',
    label: 'Crea cantiere/commessa',
    description: 'Apre automaticamente un nuovo cantiere (es. da preventivo accettato)',
    icon: 'Building2',
    categoria: 'cantieri',
    outputVariables: [{ id: 'cantiere.id', label: 'ID Cantiere creato', type: 'uuid' }],
    configSchema: [
      { id: 'nome', label: 'Nome cantiere', type: 'text', required: true, supportsVariables: true, placeholder: 'Es: Lavori per {{contatto.company_name}}' },
      { id: 'cliente_id', label: 'ID Cliente', type: 'text', required: true, supportsVariables: true, placeholder: '{{contatto.id}}' },
      { id: 'importo', label: 'Importo commessa (€)', type: 'text', required: false, supportsVariables: true, placeholder: '{{preventivo.total}}' },
      { id: 'responsabile_id', label: 'Responsabile', type: 'user_select', required: false },
      { id: 'data_inizio', label: 'Data inizio (giorni da oggi)', type: 'number', required: false, defaultValue: 7 },
    ],
  },
  {
    id: 'crea_appuntamento',
    label: 'Crea appuntamento',
    description: 'Fissa automaticamente un appuntamento nel calendario',
    icon: 'Calendar',
    categoria: 'crm',
    outputVariables: [{ id: 'appuntamento.id', label: 'ID Appuntamento creato', type: 'uuid' }],
    configSchema: [
      { id: 'titolo', label: 'Titolo appuntamento', type: 'text', required: true, supportsVariables: true, placeholder: 'Es: Sopralluogo {{cantiere.nome}}' },
      { id: 'contact_id', label: 'ID Contatto', type: 'text', required: false, supportsVariables: true, placeholder: '{{contatto.id}}' },
      { id: 'modo', label: 'Quando', type: 'select', required: false, defaultValue: 'fisso', options: [
        { value: 'fisso', label: 'Tra N giorni, a un\'ora fissa' },
        { value: 'da_fascia_messaggio', label: 'Nella fascia scelta dal cliente sul WhatsApp (es. 15-16)' },
      ], helpText: 'Con la fascia: oggi se c\'è ancora tempo (da mezz\'ora dopo la risposta), altrimenti il primo giorno utile; mai la domenica, mai oltre le 18. Primo slot libero del calendario.' },
      { id: 'calendario_id', label: 'Calendario', type: 'calendar_select', required: false, helpText: 'Obbligatorio con «Nella fascia scelta dal cliente». Senza, l\'appuntamento non va in nessun calendario.' },
      { id: 'giorni_da_oggi', label: 'Fissa tra N giorni da oggi', type: 'number', required: false, defaultValue: 1, min: 0, max: 365, helpText: 'Solo con «Tra N giorni».' },
      { id: 'orario', label: 'Ora appuntamento', type: 'time', required: false, defaultValue: '10:00', helpText: 'Solo con «Tra N giorni».' },
      { id: 'tipo', label: 'Tipo', type: 'select', required: false, options: [
        { value: 'sopralluogo', label: 'Sopralluogo' }, { value: 'video_call', label: 'Video call' },
        { value: 'telefonata', label: 'Telefonata' }, { value: 'in_sede', label: 'In sede' },
      ]},
      { id: 'assegnato_a', label: 'Responsabile', type: 'user_select', required: false, helpText: 'Senza calendario: responsabile indicato qui. Con calendario: usa la persona disponibile scelta dal calendario, rispettando la rotazione della squadra.' },
    ],
  },
  {
    id: 'crea_ticket',
    label: 'Crea ticket assistenza',
    description: 'Apre automaticamente un ticket di supporto',
    icon: 'Ticket',
    categoria: 'assistenza',
    outputVariables: [{ id: 'ticket.id', label: 'ID Ticket creato', type: 'uuid' }],
    configSchema: [
      { id: 'oggetto', label: 'Oggetto ticket', type: 'text', required: true, supportsVariables: true },
      { id: 'descrizione', label: 'Descrizione problema', type: 'textarea', required: false, supportsVariables: true },
      { id: 'priorita', label: 'Priorità', type: 'select', required: true, defaultValue: 'normale', options: [
        { value: 'urgente', label: 'Urgente' }, { value: 'alta', label: 'Alta' },
        { value: 'normale', label: 'Normale' }, { value: 'bassa', label: 'Bassa' },
      ]},
      { id: 'cliente_id', label: 'ID Cliente (opzionale)', type: 'text', required: false, supportsVariables: true, placeholder: 'ID cliente registrato' },
    ],
  },
  {
    id: 'crea_fattura',
    label: 'Crea bozza fattura',
    description: 'Genera automaticamente una bozza di fattura (es. da ordine completato)',
    icon: 'Receipt',
    categoria: 'fatturazione',
    outputVariables: [{ id: 'fattura.id', label: 'ID Fattura bozza', type: 'uuid' }],
    configSchema: [
      { id: 'cliente_id', label: 'ID Cliente', type: 'text', required: true, supportsVariables: true },
      { id: 'importo', label: 'Importo (€)', type: 'text', required: true, supportsVariables: true, placeholder: '{{ordine.total_amount}}' },
      { id: 'descrizione', label: 'Descrizione prestazione', type: 'textarea', required: true, supportsVariables: true },
      { id: 'scadenza_giorni', label: 'Giorni alla scadenza', type: 'number', required: false, defaultValue: 30 },
    ],
  },

  // ═══ AI & WEBHOOK ═══
  {
    id: 'esegui_agente_ai',
    label: 'Genera e invia con agente AI',
    description: 'Genera un messaggio con le istruzioni dell’agente scelto e lo invia sul canale configurato. Non esegue prenotazioni o strumenti dell’agente.',
    icon: 'Zap',
    categoria: 'generale',
    configSchema: [
      { id: 'agent_id', label: 'Agente AI', type: 'entity_select', required: true, helpText: "Usa le istruzioni dell’agente dell’azienda per scrivere il messaggio; non avvia una conversazione né i suoi strumenti." },
      { id: 'prompt', label: 'Prompt aggiuntivo (opzionale)', type: 'textarea', required: false, supportsVariables: true, placeholder: 'Analizza il lead {{contatto.first_name}} {{contatto.last_name}} e suggerisci la strategia migliore' },
      // Il motore leggeva già questi campi ma la UI non li esponeva.
      { id: 'ai_tone', label: 'Tono', type: 'select', required: false, options: [
        { value: 'professional', label: 'Professionale' }, { value: 'friendly', label: 'Amichevole' }, { value: 'formal', label: 'Formale' },
      ]},
      { id: 'ai_channel', label: 'Canale di risposta', type: 'select', required: false, options: [
        { value: 'email', label: 'Email' }, { value: 'whatsapp', label: 'WhatsApp' }, { value: 'sms', label: 'SMS' },
      ]},
      { id: 'ai_max_length', label: 'Lunghezza max (caratteri)', type: 'number', required: false, placeholder: '600' },
    ],
  },
  {
    id: 'chiama_webhook',
    label: 'Avvisa un programma esterno',
    description: 'Manda i dati a un altro programma (Zapier, Make o un tuo sistema) tramite il suo indirizzo web',
    icon: 'Webhook',
    categoria: 'generale',
    configSchema: [
      { id: 'url', label: 'Indirizzo web del programma', type: 'text', required: true, placeholder: 'https://hooks.zapier.com/...' },
      { id: 'metodo', label: 'Tipo di chiamata', type: 'select', required: true, defaultValue: 'POST', options: [
        { value: 'POST', label: 'POST' }, { value: 'PUT', label: 'PUT' },
        { value: 'PATCH', label: 'PATCH' }, { value: 'GET', label: 'GET' },
      ]},
      { id: 'headers', label: 'Intestazioni aggiuntive (solo se te le chiede il programma)', type: 'json_editor', required: false, placeholder: '{"Authorization": "Bearer token123"}' },
    ],
  },
  {
    id: 'attendi',
    label: 'Attendi',
    description: 'Mette in pausa l\'automazione per il tempo che scegli, poi va al passo successivo',
    icon: 'Clock',
    categoria: 'generale',
    configSchema: [
      { id: 'minuti', label: 'Minuti', type: 'number', required: false, min: 0, max: 59, defaultValue: 0 },
      { id: 'ore', label: 'Ore', type: 'number', required: false, min: 0, max: 23, defaultValue: 0 },
      { id: 'giorni', label: 'Giorni', type: 'number', required: false, min: 0, max: 30, defaultValue: 0 },
    ],
  },
  // FIX B3: spostati da CONDITION_CATALOG → ACTION_CATALOG con categoria 'logica'
  {
    id: 'vai_a',
    label: 'Vai a un altro passo',
    description: 'Riprende da un altro passo di questa automazione',
    icon: 'ArrowRight',
    categoria: 'logica',
    configSchema: [
      { id: 'target_node_id', label: 'Passo di destinazione', type: 'flow_node_select', sameFlow: true, required: true, helpText: 'Il passo da cui riprendere. Compaiono i passi già salvati: se ne hai appena aggiunto uno, salva e riapri.' },
      { id: 'label', label: 'Etichetta (per il canvas)', type: 'text', required: false, placeholder: 'Es: Torna a inizio' },
    ],
  },
  {
    id: 'end_automation',
    label: 'Termina automazione',
    description: 'Chiude il flusso per questo contatto: i nodi successivi non vengono eseguiti. Utile come uscita esplicita di un ramo.',
    icon: 'CircleStop',
    categoria: 'logica',
    configSchema: [],
  },
  {
    id: 'wait_for_event',
    label: 'Aspetta evento / risposta',
    description: 'Mette in pausa il flusso finché il contatto non compie un\'azione (es. apre l\'email, risponde su WhatsApp) o scade il tempo massimo. Poi l\'automazione prosegue dal passo successivo. Es: email → aspetta apertura 3 giorni → WhatsApp di follow-up.',
    icon: 'Hourglass',
    categoria: 'logica',
    configSchema: [
      { id: 'await_event', label: 'Evento da attendere', type: 'select', required: true, options: [
        { value: 'email_opened', label: 'Email aperta' },
        { value: 'email_clicked', label: 'Link email cliccato' },
        { value: 'whatsapp_message_received', label: 'Risposta WhatsApp ricevuta' },
        { value: 'company_whatsapp_locale_message_received', label: 'Risposta WhatsApp Locale aziendale' },
        { value: 'company_whatsapp_meta_message_received', label: 'Risposta WhatsApp Meta' },
        { value: 'appointment_booked', label: 'Appuntamento prenotato' },
        { value: 'quote_accepted', label: 'Preventivo accettato' },
        { value: 'payment_received', label: 'Pagamento ricevuto' },
        { value: 'opportunity_won', label: 'Opportunità vinta' },
        { value: 'form_submitted', label: 'Form compilato' },
        { value: 'contact_updated', label: 'Contatto aggiornato' },
        { value: 'tag_added', label: 'Tag aggiunto' },
      ]},
      { id: 'sessione_locale', label: 'Numero per l’attesa Locale (opzionale)', type: 'company_whatsapp_locale_session_select', required: false, helpText: 'Per l’attesa Locale: scegli lo stesso numero dell’invio; se subito dopo un invio Locale viene ripreso da quel passo.' },
      { id: 'timeout_days', label: 'Tempo massimo (giorni)', type: 'number', required: false, defaultValue: 7, helpText: 'Se l\'evento non arriva entro N giorni, il flusso prosegue comunque (o si chiude se non ci sono nodi successivi)' },
    ],
  },
  {
    id: 'drip_sequenza',
    label: 'Sequenza Drip',
    description: 'Invia una serie di messaggi a intervalli programmati (drip campaign)',
    icon: 'Clock',
    categoria: 'logica',
    configSchema: [
      { id: 'intervallo_ore', label: 'Intervallo tra messaggi (ore)', type: 'number', required: true, defaultValue: 24, min: 1, max: 720, helpText: 'Es: 24 = un messaggio al giorno' },
      { id: 'num_messaggi', label: 'Numero totale messaggi', type: 'number', required: true, defaultValue: 3, min: 1, max: 20 },
      { id: 'label', label: 'Nome sequenza', type: 'text', required: false, placeholder: 'Es: Onboarding 7 giorni' },
    ],
  },

  // ═══ PIATTAFORMA (solo area superadmin) ═══
  // Azioni di categoria 'piattaforma': appaiono SOLO nel builder admin
  // (ADMIN_CATEGORY_ORDER include 'piattaforma') e MAI nel builder azienda.
  // L'executor (process-automation) le rifiuta se il contesto non è la
  // platform-admin company. Spostate qui da CONDITION_CATALOG: erano azioni,
  // non condizioni, e finivano per errore nella sezione "Logica" di OGNI builder.
  {
    id: 'invia_email_admin_azienda',
    label: 'Invia email all\'admin azienda',
    description: 'Invia un\'email all\'amministratore dell\'azienda coinvolta',
    icon: 'Mail',
    categoria: 'piattaforma',
    configSchema: [
      { id: 'oggetto', label: 'Oggetto email', type: 'text', required: true, supportsVariables: true, placeholder: 'Es: Aggiornamento sul tuo account {{azienda.name}}' },
      { id: 'corpo', label: 'Corpo email', type: 'richhtml', required: true, supportsVariables: true },
    ],
  },
  {
    id: 'crea_cs_task',
    label: 'Crea CS task',
    description: 'Crea un task nel pannello Customer Success assegnato a un membro del team',
    icon: 'ClipboardList',
    categoria: 'piattaforma',
    outputVariables: [
      { id: 'cs_task.id', label: 'ID CS Task creato', type: 'uuid' },
    ],
    configSchema: [
      { id: 'titolo', label: 'Titolo task', type: 'text', required: true, supportsVariables: true, placeholder: 'Es: Contattare {{azienda.name}} post-cancellazione' },
      { id: 'descrizione', label: 'Note', type: 'textarea', required: false, supportsVariables: true },
      { id: 'priorita', label: 'Priorità', type: 'select', required: true, defaultValue: 'media', options: [
        { value: 'urgente', label: 'Urgente' }, { value: 'alta', label: 'Alta' },
        { value: 'media', label: 'Media' }, { value: 'bassa', label: 'Bassa' },
      ]},
      { id: 'scadenza_giorni', label: 'Scadenza (giorni dalla creazione)', type: 'number', required: false, min: 0, max: 365 },
      { id: 'assegnato_a', label: 'Assegna al team piattaforma', type: 'platform_user_select', required: false },
    ],
  },
  {
    id: 'cambia_piano_azienda',
    label: 'Cambia piano azienda',
    description: 'Modifica il piano di abbonamento di un\'azienda',
    icon: 'CreditCard',
    categoria: 'piattaforma',
    configSchema: [
      { id: 'nuovo_piano', label: 'Nuovo piano', type: 'text', required: true, placeholder: 'Es: starter, pro, enterprise', supportsVariables: true },
      { id: 'motivo', label: 'Motivo del cambio (log interno)', type: 'text', required: false },
    ],
  },
  {
    id: 'aggiungi_nota_azienda',
    label: 'Aggiungi nota all\'azienda',
    description: 'Aggiunge una nota interna al profilo azienda nel pannello admin',
    icon: 'StickyNote',
    categoria: 'piattaforma',
    configSchema: [
      { id: 'testo', label: 'Testo nota', type: 'textarea', required: true, supportsVariables: true },
    ],
  },
  {
    id: 'invia_notifica_team_admin',
    label: 'Notifica team admin',
    description: 'Invia una notifica interna ai membri del team superadmin',
    icon: 'Bell',
    categoria: 'piattaforma',
    configSchema: [
      { id: 'messaggio', label: 'Messaggio', type: 'text', required: true, supportsVariables: true, placeholder: 'Es: Attenzione: {{azienda.name}} ha cancellato' },
      { id: 'canale', label: 'Canale', type: 'select', required: true, defaultValue: 'in_app', options: [
        { value: 'in_app', label: 'Notifica in-app' },
        { value: 'email', label: 'Email team' },
      ]},
    ],
  },
  {
    id: 'crea_account_azienda',
    label: 'Crea account azienda nel software',
    description: 'Crea l\'account azienda, imposta il piano e invia un link personale per scegliere la password',
    icon: 'Building',
    categoria: 'piattaforma',
    outputVariables: [
      { id: 'nuovo_account.id', label: 'ID Account creato', type: 'uuid' },
      { id: 'nuovo_account.email_admin', label: 'Email admin account', type: 'string' },
    ],
    configSchema: [
      { id: 'email', label: 'Email amministratore', type: 'text', required: false, supportsVariables: true, helpText: 'Se vuota, usa l’email del contatto nell’evento.' },
      { id: 'nome', label: 'Nome nuova azienda', type: 'text', required: false, supportsVariables: true },
      { id: 'piano', label: 'Piano da attivare', type: 'text', required: true, supportsVariables: true, placeholder: 'Nome esatto di un piano esistente' },
      { id: 'trial_giorni', label: 'Giorni di trial iniziale (0 = nessuno)', type: 'number', required: false, defaultValue: 0, min: 0, max: 90 },
      { id: 'invia_credenziali', label: 'Invia link per impostare la password', type: 'select', required: true, defaultValue: 'si', options: [
        { value: 'si', label: 'Sì — invia email automatica' },
        { value: 'no', label: 'No — gestisco manualmente' },
      ]},
    ],
  },
  {
    id: 'invia_fattura',
    label: 'Registra addebito abbonamento',
    description: 'Registra un addebito e invia un avviso. Non genera una fattura fiscale, un PDF o un XML.',
    icon: 'FileText',
    categoria: 'piattaforma',
    outputVariables: [
      { id: 'fattura.id', label: 'ID addebito', type: 'uuid' },
      { id: 'fattura.numero', label: 'Riferimento addebito (non numero fiscale)', type: 'string' },
    ],
    configSchema: [
      { id: 'descrizione', label: 'Descrizione voce', type: 'text', required: true, supportsVariables: true, placeholder: 'Es: Abbonamento — {{azienda.name}}' },
      { id: 'importo', label: 'Importo (€)', type: 'number', required: true, supportsVariables: false, min: 0 },
      { id: 'scadenza_giorni', label: 'Scadenza pagamento (giorni)', type: 'number', required: true, defaultValue: 30, min: 0, max: 365 },
      { id: 'invia_email', label: 'Invia avviso addebito via email', type: 'select', required: true, defaultValue: 'si', options: [
        { value: 'si', label: 'Sì' }, { value: 'no', label: 'No (solo genera)' },
      ]},
    ],
  },
  {
    id: 'attiva_onboarding',
    label: 'Avvia sequenza di onboarding',
    description: 'Assegna un percorso onboarding reale e il responsabile CS, senza cancellare i progressi esistenti',
    icon: 'Rocket',
    categoria: 'piattaforma',
    outputVariables: [{ id: 'onboarding.id', label: 'ID percorso azienda', type: 'uuid' }],
    configSchema: [
      { id: 'sequenza', label: 'Percorso onboarding', type: 'onboarding_template_select', required: true, defaultValue: 'standard', helpText: 'I percorsi sono quelli configurati nel pannello onboarding, non sequenze email fittizie.' },
      { id: 'assegna_cs', label: 'Assegna Customer Success', type: 'platform_user_select', required: false, helpText: 'Il CS sarà responsabile del follow-up' },
    ],
  },
  {
    id: 'iscrivi_in_automazione',
    label: 'Passa a un\'altra automazione',
    description: 'Iscrive il contatto/entità corrente in un\'altra automazione pubblicata (anche se non ha un punto di partenza: comincia dal primo passo)',
    icon: 'Workflow',
    categoria: 'generale',
    configSchema: [
      { id: 'flow_id', label: 'Automazione di destinazione', type: 'flow_select', required: true, helpText: 'Solo automazioni pubblicate. Se l\'entità è già dentro, non viene iscritta due volte.' },
      { id: 'nodo_partenza', label: 'Da quale passo', type: 'flow_node_select', required: false, helpText: 'Di solito dall\'inizio. Scegli un passo per saltare quelli che il contatto ha già ricevuto altrove.' },
    ],
  },
  {
    id: 'rimuovi_da_automazione',
    label: 'Togli da automazione',
    description: 'Rimuove il contatto/entità da un\'automazione in corso (o da tutte): i passi non ancora eseguiti si fermano',
    icon: 'CircleOff',
    categoria: 'generale',
    configSchema: [
      { id: 'flow_id', label: 'Da quale automazione', type: 'flow_select', required: true, allowAll: true, helpText: '"Tutte" ferma ogni automazione attiva per questa entità (questa esclusa)' },
    ],
  },

];

// ─── CONDITION CATALOG ───────────────────────────────────────────────────────

export const CONDITION_CATALOG: ConditionDefinition[] = [
  {
    id: 'condition_se',
    label: 'SE condizione',
    description: 'Divide l\'automazione in due strade, «Sì» e «No», in base a una condizione',
    icon: 'GitBranch',
    configSchema: [
      // Formato legacy (condition_field): il pannello e il motore usano `condizioni[]`.
      // required tolto: bloccava la pubblicazione di OGNI nodo condizione del builder.
      { id: 'variabile', label: 'Variabile da controllare', type: 'text', required: false, supportsVariables: true, placeholder: '{{opportunita.value}}', helpText: 'Scegli un dato dai passi precedenti' },
      { id: 'operatore', label: 'Operatore', type: 'select', required: false, options: [
        { value: 'uguale', label: '= uguale a' }, { value: 'diverso', label: '≠ diverso da' },
        { value: 'contiene', label: 'contiene' }, { value: 'non_contiene', label: 'non contiene' },
        { value: 'maggiore', label: '> maggiore di' }, { value: 'minore', label: '< minore di' },
        { value: 'maggiore_uguale', label: '≥ maggiore o uguale a' }, { value: 'minore_uguale', label: '≤ minore o uguale a' },
        { value: 'vuoto', label: 'è vuoto' }, { value: 'non_vuoto', label: 'non è vuoto' },
        { value: 'inizia_con', label: 'inizia con' }, { value: 'finisce_con', label: 'finisce con' },
        { value: 'da_oggi', label: 'è oggi o dopo (date)' }, { value: 'prima_di_oggi', label: 'è prima di oggi (date)' },
        { value: 'oggi', label: 'è oggi (date)' }, { value: 'domani', label: 'è domani (date)' },
      ]},
      { id: 'valore', label: 'Valore di confronto', type: 'text', required: false, supportsVariables: true, placeholder: 'Es: 5000', helpText: 'Non necessario per "è vuoto" / "non è vuoto"' },
      { id: 'label', label: 'Etichetta condizione (per il canvas)', type: 'text', required: false, placeholder: 'Es: Valore > 5000€', helpText: 'Il testo che vedi sul riquadro nel disegno' },
    ],
  },
  {
    id: 'condition_multi',
    label: 'SE condizioni multiple (AND/OR)',
    description: 'Valuta più condizioni contemporaneamente con operatore AND o OR',
    icon: 'GitBranch',
    configSchema: [
      { id: 'operatore_logico', label: 'Tipo di combinazione', type: 'select', required: true, defaultValue: 'AND', options: [
        { value: 'AND', label: 'AND — tutte le condizioni devono essere vere' },
        { value: 'OR', label: 'OR — almeno una condizione deve essere vera' },
      ]},
      { id: 'condizioni', label: 'Condizioni', type: 'json_editor', required: true, placeholder: '[{"variabile":"{{opportunita.value}}","operatore":"maggiore","valore":"5000"}]', helpText: 'Ogni condizione: { variabile, operatore, valore }' },
    ],
  },
  {
    id: 'goal',
    label: 'Obiettivo (Goal)',
    description: 'Termina il ramo quando una condizione obiettivo viene raggiunta (es: il contatto ha comprato)',
    icon: 'Target',
    configSchema: [
      { id: 'variabile', label: 'Variabile obiettivo', type: 'text', required: true, supportsVariables: true, placeholder: '{{opportunita.status}}' },
      { id: 'operatore', label: 'Operatore', type: 'select', required: true, options: [
        { value: 'uguale', label: '= uguale a' }, { value: 'diverso', label: '≠ diverso da' },
        { value: 'non_vuoto', label: 'non è vuoto' }, { value: 'maggiore', label: '> maggiore di' },
      ]},
      { id: 'valore', label: 'Valore atteso', type: 'text', required: false, supportsVariables: true, placeholder: 'Es: vinto' },
      { id: 'label', label: 'Etichetta (per il canvas)', type: 'text', required: false, placeholder: 'Es: Ha comprato' },
    ],
  },
  {
    id: 'split_ab',
    label: 'Split A/B',
    description: 'Divide il traffico in 2 o più rami con percentuali configurabili per test A/B',
    icon: 'Shuffle',
    configSchema: [
      { id: 'rami', label: 'Numero di rami', type: 'number', required: true, defaultValue: 2, min: 2, max: 5 },
      { id: 'percentuali', label: 'Percentuali (es: 50,50 o 33,33,34)', type: 'text', required: true, defaultValue: '50,50', placeholder: '50,50', helpText: 'La somma deve essere 100%' },
      { id: 'modalita', label: 'Come dividere', type: 'select', required: false, defaultValue: 'casuale', options: [
        { value: 'casuale', label: 'A sorte, con le percentuali (test A/B)' },
        { value: 'equilibrato', label: 'In modo equo: a chi è più indietro oggi' },
      ], helpText: 'In modo equo conta i contatti già ricevuti oggi: se un ramo porta a «Crea opportunità» con un call center o un venditore, contano anche le opportunità che quella persona ha avuto da altri flussi.' },
      { id: 'label', label: 'Etichetta split', type: 'text', required: false, placeholder: 'Es: Test email' },
    ],
  },
  // NOTE: vai_a e drip_sequenza sono stati spostati in ACTION_CATALOG (FIX B3)

  // NB: le azioni di categoria 'piattaforma' (invia_email_admin_azienda,
  // crea_cs_task, cambia_piano_azienda, aggiungi_nota_azienda,
  // invia_notifica_team_admin, crea_account_azienda, invia_fattura,
  // attiva_onboarding) sono state spostate in ACTION_CATALOG: sono AZIONI,
  // non condizioni. Restando qui finivano nella sezione "Logica" di OGNI
  // builder (anche azienda) — leak di separazione ora chiuso.
];

// ─── Helper maps ─────────────────────────────────────────────────────────────

export const TRIGGER_MAP: Record<string, TriggerDefinition> =
  Object.fromEntries(TRIGGER_CATALOG.map(t => [t.id, t]));

export const ACTION_MAP: Record<string, ActionDefinition> =
  Object.fromEntries(ACTION_CATALOG.map(a => [a.id, a]));

export const TRIGGERS_BY_CATEGORY = TRIGGER_CATALOG.reduce((acc, t) => {
  if (!acc[t.categoria]) acc[t.categoria] = [];
  acc[t.categoria].push(t);
  return acc;
}, {} as Record<string, TriggerDefinition[]>);

export const ACTIONS_BY_CATEGORY = ACTION_CATALOG.reduce((acc, a) => {
  if (!acc[a.categoria]) acc[a.categoria] = [];
  acc[a.categoria].push(a);
  return acc;
}, {} as Record<string, ActionDefinition[]>);

// ─── Backward-compatible bridge ─────────────────────────────────────────────

export type FlowNodeKind = "trigger" | "action" | "condition" | "delay" | "goal" | "split" | "note" | "end";

export interface CatalogItem {
  id: string;
  label: string;
  description?: string;
  icon: string;
  category: string;
  categoryLabel: string;
  kind: FlowNodeKind;
  configSchema?: ConfigFieldSchema[];
  outputVariables?: VariableDefinition[];
}

const CATEGORY_LABELS: Record<string, string> = {
  crm: 'CRM & Vendite',
  marketing: 'Marketing',
  ordini: 'Ordini',
  fatturazione: 'Fatturazione',
  preventivi: 'Preventivi',
  assistenza: 'Assistenza',
  magazzino: 'Magazzino',
  hr: 'HR & Personale',
  cantieri: 'Cantieri',
  task: 'Task & Attività',
  comunicazione: 'Comunicazione',
  generale: 'Generale',
  piattaforma: 'Piattaforma',
  utility: 'Utilità',
};

function triggerToCatalogItem(t: TriggerDefinition): CatalogItem {
  return {
    id: t.id,
    label: t.label,
    description: t.description,
    icon: t.icon,
    category: t.categoria,
    categoryLabel: CATEGORY_LABELS[t.categoria] ?? t.categoria,
    kind: 'trigger',
    configSchema: t.configSchema,
    outputVariables: t.outputVariables,
  };
}

function actionKind(id: string): FlowNodeKind {
  if (id === 'condition_se' || id === 'condition_multi') return 'condition';
  if (id === 'attendi') return 'delay';
  if (id === 'goal') return 'goal';
  if (id === 'split_ab') return 'split';
  return 'action';
}

function actionToCatalogItem(a: ActionDefinition): CatalogItem {
  return {
    id: a.id,
    label: a.label,
    description: a.description,
    icon: a.icon,
    category: a.categoria,
    categoryLabel: CATEGORY_LABELS[a.categoria] ?? a.categoria,
    kind: actionKind(a.id),
    configSchema: a.configSchema,
    outputVariables: a.outputVariables,
  };
}

function conditionToCatalogItem(c: ConditionDefinition): CatalogItem {
  const kindMap: Record<string, FlowNodeKind> = {
    goal: 'goal',
    split_ab: 'split',
    vai_a: 'action',
    drip_sequenza: 'action',
  };
  return {
    id: c.id,
    label: c.label,
    description: c.description,
    icon: c.icon,
    category: 'logica',
    categoryLabel: 'Logica & Flusso',
    kind: kindMap[c.id] ?? 'condition',
    configSchema: c.configSchema,
  };
}

// Bridge arrays
const TRIGGER_CATALOG_ITEMS: CatalogItem[] = TRIGGER_CATALOG.map(triggerToCatalogItem);
const ACTION_CATALOG_ITEMS: CatalogItem[] = ACTION_CATALOG.map(actionToCatalogItem);
const CONDITION_CATALOG_ITEMS: CatalogItem[] = CONDITION_CATALOG.map(conditionToCatalogItem);

export const NOTE_CATALOG_ITEM: CatalogItem = {
  id: "note",
  label: "Nota",
  description: "Aggiungi una nota visiva al canvas",
  icon: "StickyNote",
  category: "utility",
  categoryLabel: "Utilità",
  kind: "note",
};

export const FULL_CATALOG: CatalogItem[] = [
  ...TRIGGER_CATALOG_ITEMS,
  ...ACTION_CATALOG_ITEMS,
  ...CONDITION_CATALOG_ITEMS,
];

/**
 * Default del configSchema materializzati come config iniziale del nodo.
 * Il pannello MOSTRA i default ("Priorità: Media") ma finché nessuno li
 * scrive nel config la validazione li vede vuoti e il motore non li riceve:
 * un nodo appena creato deve nascere già con ciò che l'utente vede.
 */
export function seedConfigDefaults(itemId: string): Record<string, unknown> {
  const item = getCatalogItem(itemId);
  const out: Record<string, unknown> = {};
  for (const f of item?.configSchema ?? []) {
    if (f.defaultValue !== undefined) out[f.id] = f.defaultValue;
  }
  return out;
}

export function getCatalogItem(itemId: string): CatalogItem | undefined {
  if (itemId === "note") return NOTE_CATALOG_ITEM;
  return FULL_CATALOG.find((c) => c.id === itemId);
}

/**
 * Campi obbligatori ancora da compilare, con le eccezioni che dipendono dalla
 * configurazione del nodo. Regola unica per il pannello (avviso mentre scrivi)
 * e per la checklist di «Pubblica»: due liste diverse sarebbero due verità.
 *
 * Le eccezioni sono i modelli: l'email con un modello salvato (oggetto e corpo
 * arrivano dal modello a ogni invio) e il WhatsApp con un modello approvato da
 * Meta (il testo è quello del modello). Chiederli qui bloccherebbe la
 * pubblicazione di un nodo che è invece completo.
 */
export function campiObbligatoriMancanti(
  itemId: string,
  data: Record<string, unknown> | undefined,
): ConfigFieldSchema[] {
  const schema = getCatalogItem(itemId)?.configSchema ?? [];
  const daModello = itemId === "invia_email" && !vuotoCampo(data?.modello_id);
  const daModelloWhatsApp = itemId === "invia_whatsapp" && !vuotoCampo(data?.modello_whatsapp);
  return schema
    .filter((f) => f.required)
    .filter((f) => !(daModello && (f.id === "oggetto" || f.id === "corpo")))
    .filter((f) => !(daModelloWhatsApp && f.id === "messaggio"))
    .filter((f) => !(itemId === "invia_whatsapp_locale_azienda" && !vuotoCampo((data?.allegato_locale as any)?.id) && f.id === "messaggio"))
    .filter((f) => vuotoCampo(data?.[f.id]));
}

/**
 * L'ultimo controllo di «Pubblica» (useAutomationBuilder): un'email senza
 * oggetto o senza testo fallirebbe in esecuzione. Stessa eccezione di
 * campiObbligatoriMancanti per il modello salvato: prima qui mancava, e un
 * flusso che la checklist dava pronto veniva bocciato al clic su «Pubblica».
 * Accetta anche gli alias inglesi dei nodi vecchi, che il motore normalizza.
 */
export function emailSenzaOggettoOTesto(itemId: string, data: Record<string, unknown> | undefined): boolean {
  if (!itemId.includes("email")) return false;
  const email = normalizeAutomationEmailConfig(data);
  if (["invia_email", "send_email"].includes(itemId) && !vuotoCampo(email.template_id)) return false;
  const pieno = (v: unknown) => !vuotoCampo(v);
  const oggetto = pieno(email.email_subject);
  const testo = !emailContentEmpty(email.email_body);
  return !oggetto || !testo;
}

function vuotoCampo(v: unknown): boolean {
  if (Array.isArray(v)) return v.length === 0;
  return v == null || (typeof v === "string" && v.trim() === "");
}

// ── Node kind colors (semantic) ──

export const NODE_KIND_STYLES: Record<FlowNodeKind, { bg: string; border: string; accent: string; label: string }> = {
  trigger: { bg: "bg-emerald-50 dark:bg-emerald-950/40", border: "border-emerald-400", accent: "text-emerald-600", label: "Partenza" },
  action: { bg: "bg-indigo-50 dark:bg-indigo-950/40", border: "border-indigo-400", accent: "text-indigo-600", label: "Azione" },
  condition: { bg: "bg-amber-50 dark:bg-amber-950/40", border: "border-amber-400", accent: "text-amber-600", label: "Condizione" },
  delay: { bg: "bg-sky-50 dark:bg-sky-950/40", border: "border-sky-400", accent: "text-sky-600", label: "Attesa" },
  goal: { bg: "bg-green-50 dark:bg-green-950/40", border: "border-green-500", accent: "text-green-600", label: "Obiettivo" },
  split: { bg: "bg-teal-50 dark:bg-teal-950/40", border: "border-teal-400", accent: "text-teal-600", label: "Divisione" },
  note: { bg: "bg-yellow-50 dark:bg-yellow-950/40", border: "border-yellow-300", accent: "text-yellow-700", label: "Nota" },
  end: { bg: "bg-muted", border: "border-border", accent: "text-muted-foreground", label: "Fine" },
};

// Re-export bridge arrays for sidebar use
export { TRIGGER_CATALOG_ITEMS, ACTION_CATALOG_ITEMS, CONDITION_CATALOG_ITEMS };
