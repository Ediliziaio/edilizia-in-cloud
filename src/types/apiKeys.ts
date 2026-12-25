export interface ApiKey {
  id: string;
  company_id: string;
  name: string;
  key_prefix: string;
  key_hash?: string;
  scopes: string[];
  is_active: boolean;
  last_used_at: string | null;
  expires_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  revoked_at: string | null;
  rate_limit_per_minute: number;
  rate_limit_per_day: number;
  /** Tetto giornaliero di azioni sensibili (invii reali, strumenti a costo AI),
   *  separato dal rate limit generale. Default 100 lato database. */
  sensitive_actions_per_day: number;
}

export interface ApiScopeGroup {
  id: string;
  label: string;
  description: string;
  scopes: ApiScope[];
}

export interface ApiScope {
  id: string;
  label: string;
  description: string;
}

export const API_SCOPE_GROUPS: ApiScopeGroup[] = [
  {
    id: "crm",
    label: "CRM",
    description: "Contatti, conversazioni, assistenza e opportunità",
    scopes: [
      { id: "contacts:read", label: "Leggi contatti", description: "Contatti, conversazioni WhatsApp, ticket di assistenza e automazioni" },
      { id: "contacts:write", label: "Modifica contatti", description: "Crea, modifica e toglie contatti; prepara automazioni, ticket e bozze marketing" },
      { id: "opportunities:read", label: "Leggi opportunità", description: "Visualizza opportunità e pipeline" },
      { id: "opportunities:write", label: "Modifica opportunità", description: "Crea, sposta, assegna e chiude opportunità" },
    ],
  },
  {
    id: "orders",
    label: "Commesse",
    description: "Commesse, clienti, documenti di trasporto e ordini d'acquisto",
    scopes: [
      { id: "orders:read", label: "Leggi commesse", description: "Commesse con conto economico, clienti, rapportini, bolle e ordini d'acquisto" },
      { id: "orders:write", label: "Modifica commesse", description: "Crea e aggiorna commesse e clienti, registra bolle, prepara ordini e bozze di fattura" },
    ],
  },
  {
    id: "quotes",
    label: "Preventivi",
    description: "Preventivi e follow-up",
    scopes: [
      { id: "quotes:write", label: "Modifica preventivi", description: "Crea e modifica preventivi, importa computi, genera render" },
      { id: "quotes:read", label: "Leggi preventivi", description: "Riepiloghi, da ricontattare, probabilità di chiusura" },
    ],
  },
  {
    id: "warehouse",
    label: "Magazzino & fornitori",
    description: "Scorte, stockout, fornitori, proposte d'ordine",
    scopes: [
      { id: "warehouse:read", label: "Leggi magazzino", description: "Stato scorte, stockout, fornitori" },
      { id: "warehouse:write", label: "Modifica magazzino", description: "Proposte d'ordine ai fornitori, rientri dal cantiere e matricole ricevute" },
    ],
  },
  {
    id: "hr",
    label: "Personale",
    description: "Team, presenze, assenze",
    scopes: [
      { id: "hr:read", label: "Leggi personale", description: "Team, dipendenti di oggi" },
      { id: "hr:write", label: "Registra assenze", description: "Registra assenze dei dipendenti" },
    ],
  },
  {
    id: "safety",
    label: "Sicurezza & documenti",
    description: "DURC, scadenze documentali, subappaltatori",
    scopes: [
      { id: "safety:read", label: "Leggi sicurezza", description: "DURC, documenti in scadenza, subappaltatori" },
    ],
  },
  {
    id: "calendar",
    label: "Calendario",
    description: "Accesso ad appuntamenti e disponibilità",
    scopes: [
      { id: "appointments:read", label: "Leggi appuntamenti", description: "Visualizza appuntamenti e disponibilità" },
      { id: "appointments:write", label: "Modifica appuntamenti", description: "Fissa appuntamenti e sopralluoghi" },
    ],
  },
  {
    id: "tasks",
    label: "Task",
    description: "Accesso alle attività",
    scopes: [
      { id: "tasks:read", label: "Leggi task", description: "Visualizza task assegnate" },
      { id: "tasks:write", label: "Modifica task", description: "Crea attività e promemoria" },
    ],
  },
  {
    id: "products",
    label: "Prodotti",
    description: "Accesso al catalogo prodotti",
    scopes: [
      { id: "products:read", label: "Leggi prodotti", description: "Visualizza catalogo e prezzi" },
      { id: "products:write", label: "Modifica listino", description: "Aggiunge voci al listino/prezzario aziendale" },
    ],
  },
  {
    id: "reports",
    label: "Report",
    description: "Accesso alle statistiche",
    scopes: [
      // stats:read è lo scope che lo strumento MCP «statistiche_azienda» controlla.
      { id: "stats:read", label: "Statistiche azienda", description: "Fatturato, fatture, incassi, scadenze e previsioni di cassa" },
    ],
  },
  {
    id: "comunicazione",
    label: "Comunicazione",
    description: "Posta in arrivo e invio email",
    scopes: [
      { id: "email:read", label: "Leggi posta", description: "Email ricevute e conversazioni" },
      { id: "email:send", label: "Invia email", description: "Spedisce davvero email e preventivi da firmare" },
    ],
  },
  {
    id: "azioni_sensibili",
    label: "Azioni con invio o costo",
    description: "Strumenti dell'assistente che inviano davvero o hanno un costo AI",
    scopes: [
      { id: "actions:sensitive", label: "Invii e strumenti a pagamento", description: "Invia davvero WhatsApp e solleciti, emette fatture, attiva automazioni, programma post" },
    ],
  },
];

/** Permessi che nessuno strumento del server controlla: tolti dalla scelta il 22/12/2026, ma le chiavi vecchie li hanno ancora. */
export const PERMESSI_SENZA_EFFETTO = new Set(["reports:read", "webhooks:manage"]);

/** Permessi con cui la chiave manda messaggi veri o emette documenti. */
export const PERMESSI_SENSIBILI = new Set(["actions:sensitive", "email:send"]);

export const ALL_SCOPE_IDS = API_SCOPE_GROUPS.flatMap((g) => g.scopes.map((s) => s.id));
