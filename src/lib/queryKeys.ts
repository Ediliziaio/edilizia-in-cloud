/**
 * Centralized query key factory for React Query.
 * 
 * Usage:
 *   queryKey: queryKeys.orders.list(companyId)
 *   queryClient.invalidateQueries({ queryKey: queryKeys.orders.all })
 * 
 * Convention:
 *   - `.all`       → broadest invalidation scope (prefix array)
 *   - `.list(...)` → filtered list query
 *   - `.detail(id)`→ single-entity query
 */

export const queryKeys = {
  // ── Orders ──────────────────────────────────────────────
  orders: {
    all: ["orders"] as const,
    list: (companyId: string | undefined) => ["orders", "list", companyId] as const,
    detail: (orderId: string | undefined) => ["orders", "detail", orderId] as const,
    // Header del Diario: 4 colonne, NON l'ordine completo. Chiave separata da
    // `detail` — condividerla scriveva in cache una riga monca che OrderDetail
    // rileggeva per 2 minuti (importi a zero, pannelli spariti).
    diaryHeader: (orderId: string | undefined) => ["orders", "diary-header", orderId] as const,
    statuses: (companyId: string | undefined) => ["orders", "statuses", companyId] as const,
    // Solo l'ultima fase (posizione max) — chiave separata da `statuses`:
    // condividere la chiave con payload diversi corrompe lo stepper commessa.
    lastStatus: (companyId: string | undefined) => ["orders", "statuses-last", companyId] as const,
    installments: (orderId: string | undefined) => ["orders", "installments", orderId] as const,
    commissionLedger: (orderId: string | undefined) => ["orders", "commission-ledger", orderId] as const,
    recent: (companyId: string | undefined) => ["orders", "recent", companyId] as const,
  },

  // ── Customers / Profiles ───────────────────────────────
  customers: {
    all: ["customers"] as const,
    list: (companyId: string | undefined) => ["customers", "list", companyId] as const,
    detail: (customerId: string | undefined) => ["customers", "detail", customerId] as const,
  },

  // ── Marketing Contacts ─────────────────────────────────
  marketingContacts: {
    all: ["marketing-contacts"] as const,
    reachability: (companyId: string | undefined, assignedId: string | null) =>
      ["marketing-contacts", "reachability", companyId, assignedId] as const,
    fieldValues: (companyId: string | undefined, contactIds: string[]) =>
      ["marketing-contacts", "field-values", companyId, contactIds] as const,
    filterValues: (companyId: string | null | undefined, field: string) =>
      ["marketing-contacts", "filter-values", companyId, field] as const,
    list: (companyId: string | undefined) => ["marketing-contacts", "list", companyId] as const,
    detail: (contactId: string | undefined) => ["marketing-contacts", "detail", contactId] as const,
    notes: (contactId: string | null | undefined, opportunityId?: string | null) =>
      ["marketing-contacts", "notes", contactId, opportunityId] as const,
    notesPreview: (opportunityId: string | undefined) =>
      ["marketing-contacts", "notes-preview", opportunityId] as const,
    appuntamentiPreview: (opportunityId: string | undefined) =>
      ["marketing-contacts", "appuntamenti-preview", opportunityId] as const,
    attivitaPreview: (opportunityId: string | undefined) =>
      ["marketing-contacts", "attivita-preview", opportunityId] as const,
    activities: (contactId: string | undefined, companyId?: string | undefined) =>
      ["marketing-contacts", "activities", contactId, companyId] as const,
    documents: (contactId: string | undefined) =>
      ["marketing-contacts", "documents", contactId] as const,
    attribution: (contactId: string | undefined) =>
      ["marketing-contacts", "attribution", contactId] as const,
    attributionSessions: (contactId: string | undefined) =>
      ["marketing-contacts", "attribution-sessions", contactId] as const,
  },

  // ── Marketing Opportunities ────────────────────────────
  opportunities: {
    all: ["marketing-opportunities"] as const,
    list: (companyId: string | undefined, pipelineId: string | null) =>
      ["marketing-opportunities", "list", companyId, pipelineId] as const,
    // Tutte sotto "marketing-opportunities": ogni invalidate di `all` le
    // ricarica, come faceva la vecchia lista unica.
    riepilogo: (companyId: string | undefined, pipelineId: string | null, filtri: object) =>
      ["marketing-opportunities", "riepilogo", companyId, pipelineId, filtri] as const,
    fase: (companyId: string | undefined, pipelineId: string | null, stageId: string, filtri: object, ordine: string) =>
      ["marketing-opportunities", "fase", companyId, pipelineId, stageId, filtri, ordine] as const,
    lista: (companyId: string | undefined, pipelineId: string | null, stageId: string | null, filtri: object, ordine: string) =>
      ["marketing-opportunities", "lista", companyId, pipelineId, stageId, filtri, ordine] as const,
    etichette: (companyId: string | undefined, pipelineId: string | null) =>
      ["marketing-opportunities", "etichette", companyId, pipelineId] as const,
    detail: (opportunityId: string | undefined) =>
      ["marketing-opportunities", "detail", opportunityId] as const,
    deepLink: (companyId: string | undefined, opportunityId: string | null) =>
      ["marketing-opportunities", "deep-link", companyId, opportunityId] as const,
    byContact: (contactId: string | undefined) =>
      ["marketing-opportunities", "by-contact", contactId] as const,
    cestino: (companyId: string | undefined) =>
      ["marketing-opportunities", "cestino", companyId] as const,
  },

  // ── Marketing Custom Fields ────────────────────────────
  customFields: {
    all: ["marketing-custom-fields"] as const,
    byType: (companyId: string | undefined, objectType: string) =>
      ["marketing-custom-fields", companyId, objectType] as const,
    contactValues: (contactId: string | null) =>
      ["marketing-custom-fields", "contact-values", contactId] as const,
    opportunityValues: (opportunityId: string | null) =>
      ["marketing-custom-fields", "opportunity-values", opportunityId] as const,
  },

  // ── Marketing Tags ────────────────────────────────────
  tags: {
    all: ["marketing-tags"] as const,
    list: (companyId: string | undefined) => ["marketing-tags", "list", companyId] as const,
  },

  // ── Internal Call Logs ─────────────────────────────────
  internalCallLogs: {
    all: ["internal-call-logs"] as const,
    list: (companyId: string | undefined) => ["internal-call-logs", "list", companyId] as const,
    detail: (id: string | undefined) => ["internal-call-logs", "detail", id] as const,
    actions: (callId: string | undefined) => ["internal-call-logs", "actions", callId] as const,
  },

  // ── Internal Campaigns ─────────────────────────────────
  internalCampaigns: {
    all: ["internal-campaigns"] as const,
    stats: ["internal-campaigns", "stats"] as const,
  },

  // ── Marketing Pipelines ────────────────────────────────
  pipelines: {
    all: ["marketing-pipelines"] as const,
    list: (companyId: string | undefined) => ["marketing-pipelines", "list", companyId] as const,
  },

  // ── Email Marketing ────────────────────────────────────
  emailCampaigns: {
    all: ["email-campaigns"] as const,
    paginated: (
      companyId: string | undefined,
      search: string,
      category: string,
      folderId: string | null,
      page: number,
      perPage: number,
      status = "all",
    ) => ["email-campaigns", "paginated", companyId, search, category, folderId, page, perPage, status] as const,
    folders: (companyId: string | undefined) => ["email-campaigns", "folders", companyId] as const,
  },

  emailTemplates: {
    all: ["email-templates"] as const,
    paginated: (
      companyId: string | undefined,
      search: string,
      folderId: string | null,
      page: number,
      perPage: number,
    ) => ["email-templates", "paginated", companyId, search, folderId, page, perPage] as const,
    folders: (companyId: string | undefined) => ["email-templates", "folders", companyId] as const,
  },

  // ── Notifications ──────────────────────────────────────
  notifications: {
    all: ["notifications"] as const,
    list: (companyId: string | undefined, userId: string | undefined) =>
      ["notifications", "list", companyId, userId] as const,
    unread: (companyId: string | undefined, userId: string | undefined) =>
      ["notifications", "unread", companyId, userId] as const,
  },

  // ── Dashboard ──────────────────────────────────────────
  dashboard: {
    all: ["dashboard"] as const,
    company: (companyId: string | undefined, preset?: string) =>
      ["dashboard", "company", companyId, preset] as const,
    admin: () => ["dashboard", "admin"] as const,
  },

  // ── Cruscotto ──────────────────────────────────────────
  cruscotto: {
    all: ["cruscotto"] as const,
    marketing: (companyId: string | undefined, ...rest: any[]) =>
      ["cruscotto", "marketing", companyId, ...rest] as const,
    installments: (companyId: string | undefined) =>
      ["cruscotto", "installments", companyId] as const,
    operations: (companyId: string | undefined, ...rest: any[]) =>
      ["cruscotto", "operations", companyId, ...rest] as const,
    finance: (companyId: string | undefined, ...rest: any[]) =>
      ["cruscotto", "finance", companyId, ...rest] as const,
    invoiceStats: (companyId: string | undefined) =>
      ["cruscotto", "invoice-stats", companyId] as const,
    targets: (companyId: string | undefined) =>
      ["cruscotto", "targets", companyId] as const,
    weekly: (companyId: string | undefined) =>
      ["cruscotto", "weekly", companyId] as const,
    today: (companyId: string | undefined, dateFrom?: string, dateTo?: string) =>
      ["cruscotto", "today", companyId, dateFrom, dateTo] as const,
    cashFlowForecast: (companyId: string | undefined) =>
      ["cruscotto", "cashflow-forecast", companyId] as const,
  },

  // ── Cash Flow / Forecast ───────────────────────────────
  cashflow: {
    all: ["cashflow"] as const,
    installments: (companyId: string | undefined) =>
      ["cashflow", "installments", companyId] as const,
    externalTeams: (companyId: string | undefined) =>
      ["cashflow", "external-teams", companyId] as const,
    companyCosts: (companyId: string | undefined) =>
      ["cashflow", "company-costs", companyId] as const,
    commissions: (companyId: string | undefined) =>
      ["cashflow", "commissions", companyId] as const,
    pendingItems: (companyId: string | undefined) =>
      ["cashflow", "pending-items", companyId] as const,
    supplierBalances: (companyId: string | undefined) =>
      ["cashflow", "supplier-balances", companyId] as const,
    scadenze: (companyId: string | undefined) =>
      ["cashflow", "scadenze", companyId] as const,
    treasuryPaidCosts: (companyId: string | undefined) =>
      ["cashflow", "treasury", companyId, "paid-costs"] as const,
    treasuryPaidTeams: (companyId: string | undefined) =>
      ["cashflow", "treasury", companyId, "paid-teams"] as const,
    treasuryPaidCommissions: (companyId: string | undefined) =>
      ["cashflow", "treasury", companyId, "paid-commissions"] as const,
    treasuryPaidSuppliers: (companyId: string | undefined) =>
      ["cashflow", "treasury", companyId, "paid-suppliers"] as const,
    treasuryEmployees: (companyId: string | undefined) =>
      ["cashflow", "treasury", companyId, "employees"] as const,
    treasuryCategories: (companyId: string | undefined) =>
      ["cashflow", "treasury", companyId, "categories"] as const,
    bankBalance: (companyId: string | undefined) =>
      ["cashflow", "bank-balance", companyId] as const,
    treasury: (companyId: string | undefined) =>
      ["cashflow", "treasury", companyId] as const,
    primaNotaYear: (companyId: string | undefined) =>
      ["cashflow", "prima-nota-year", companyId] as const,
    summary: (companyId: string | undefined) =>
      ["cashflow", "summary", companyId] as const,
  },

  // ── Company Costs ──────────────────────────────────────
  costs: {
    all: ["costs"] as const,
    list: (companyId: string | undefined) => ["costs", "list", companyId] as const,
    suppliers: (companyId: string | undefined) => ["costs", "suppliers", companyId] as const,
    orderItems: (companyId: string | undefined) => ["costs", "order-items", companyId] as const,
    externalTeams: (companyId: string | undefined) => ["costs", "external-teams", companyId] as const,
    employees: (companyId: string | undefined) => ["costs", "employees", companyId] as const,
    commissions: (companyId: string | undefined) => ["costs", "commissions", companyId] as const,
    ordersForCosts: (companyId: string | undefined) => ["costs", "orders-for-costs", companyId] as const,
    categories: (companyId: string | undefined) => ["costs", "categories", companyId] as const,
    budgets: (companyId: string | undefined) => ["costs", "budgets", companyId] as const,
  },

  // ── Warehouse ──────────────────────────────────────────
  warehouse: {
    all: ["warehouse"] as const,
    campoMateriali: (companyId: string, orderId: string) => ["campo-materiali-cantiere", companyId, orderId] as const,
    movementsRegistry: (companyId: string) => ["warehouse-movements-registry", companyId] as const,
    items: (companyId: string | undefined, ...filters: any[]) =>
      ["warehouse", "items", companyId, ...filters] as const,
    itemsAll: ["warehouse", "items"] as const,
    badgeCounts: (companyId: string | undefined, ...rest: any[]) =>
      ["warehouse", "badge-counts", companyId, ...rest] as const,
    badgeCountsAll: ["warehouse", "badge-counts"] as const,
    stockNames: (companyId: string | undefined) =>
      ["warehouse", "stock-names", companyId] as const,
    stock: (companyId: string | undefined) =>
      ["warehouse", "stock", companyId] as const,
    stockAll: ["warehouse", "stock"] as const,
    uniqueOrders: (companyId: string | undefined) =>
      ["warehouse", "unique-orders", companyId] as const,
    sections: (companyId: string | undefined) =>
      ["warehouse", "sections", companyId] as const,
    sectionsAll: ["warehouse", "sections"] as const,
    // ── QR system (MP1 P0) ──────────────────────────────
    units: (companyId: string | undefined, ...filters: any[]) =>
      ["warehouse", "units", companyId, ...filters] as const,
    unitsAll: ["warehouse", "units"] as const,
    unitsByItem: (itemId: string | undefined) =>
      ["warehouse", "units", "by-item", itemId] as const,
    scanEvents: (companyId: string | undefined, ...filters: any[]) =>
      ["warehouse", "scan-events", companyId, ...filters] as const,
    qrStats: (companyId: string | undefined) =>
      ["warehouse", "qr-stats", companyId] as const,
    qrBySupplier: (companyId: string | undefined) =>
      ["warehouse", "qr-by-supplier", companyId] as const,
  },

  // ── Tasks ──────────────────────────────────────────────
  tasks: {
    all: ["tasks"] as const,
    list: (companyId: string | undefined) => ["tasks", "list", companyId] as const,
    marketing: (companyId: string | undefined) => ["tasks", "marketing", companyId] as const,
    linked: (filterKey: string) => ["tasks", "linked", filterKey] as const,
  },

  // ── AI Credits ─────────────────────────────────────────
  aiCredits: {
    all: ["ai-credits"] as const,
    credits: () => ["ai-credits", "balance"] as const,
    topups: () => ["ai-credits", "topups"] as const,
    usage: (limit?: number) => ["ai-credits", "usage", limit] as const,
    usageByAgent: () => ["ai-credits", "usage-by-agent"] as const,
    subscription: (companyId: string | undefined) => ["ai-credits", "subscription", companyId] as const,
    settings: (companyId: string | undefined) => ["ai-credits", "settings", companyId] as const,
    billedRate: (companyId: string | undefined) => ["ai-credits", "billed-rate", companyId] as const,
    myPlan: (companyId: string | undefined) => ["ai-credits", "myplan", companyId] as const,
  },

  // ── Calendar Orders ────────────────────────────────────
  calendarOrders: {
    all: ["calendar-orders"] as const,
    list: (companyId: string | undefined) => ["calendar-orders", "list", companyId] as const,
    storicoMappa: (companyId: string | undefined) => ["calendar-orders", "list", companyId, "storico-mappa"] as const,
  },

  // ── Suppliers ──────────────────────────────────────────
  suppliers: {
    all: ["suppliers"] as const,
    list: (companyId: string | undefined) => ["suppliers", "list", companyId] as const,
    operational: (companyId: string | undefined) => ["suppliers", "operational", companyId] as const,
    detail: (supplierId: string | undefined) => ["suppliers", "detail", supplierId] as const,
    oda: (supplierId: string | undefined) => ["suppliers", "oda", supplierId] as const,
    scadenze: (supplierId: string | undefined) => ["suppliers", "scadenze", supplierId] as const,
    primaNota: (supplierId: string | undefined) => ["suppliers", "prima-nota", supplierId] as const,
    // ── QR system (MP1 P0) ──────────────────────────────
    barcodeConfig: (supplierId: string | undefined) =>
      ["suppliers", "barcode-config", supplierId] as const,
  },

  // ── Tickets ────────────────────────────────────────────
  tickets: {
    all: ["tickets"] as const,
    list: (companyId: string | undefined) => ["tickets", "list", companyId] as const,
    detail: (ticketId: string | undefined) => ["tickets", "detail", ticketId] as const,
    unreadCounts: (companyId: string | undefined) => ["tickets", "unread-counts", companyId] as const,
  },

  // ── Employees / HR ─────────────────────────────────────
  employees: {
    all: ["employees"] as const,
    list: (companyId: string | undefined) => ["employees", "list", companyId] as const,
    detail: (employeeId: string | undefined) => ["employees", "detail", employeeId] as const,
    workLogs: (companyId: string | undefined, ...filters: any[]) =>
      ["employees", "work-logs", companyId, ...filters] as const,
    leave: (companyId: string | undefined) => ["employees", "leave", companyId] as const,
  },

  // ── Company Staff ──────────────────────────────────────
  staff: {
    all: ["staff"] as const,
    roles: (companyId: string | undefined) => ["staff", "roles", companyId] as const,
    salespeople: (companyId: string | undefined) => ["staff", "salespeople", companyId] as const,
    callCenter: (companyId: string | undefined) => ["staff", "call-center", companyId] as const,
  },

  // ── Quotes ──────────────────────────────────────────────
  quotes: {
    all: ["quotes"] as const,
    list: (companyId: string | undefined) => ["quotes", "list", companyId] as const,
    detail: (quoteId: string | undefined) => ["quotes", "detail", quoteId] as const,
    items: (quoteId: string | undefined) => ["quotes", "items", quoteId] as const,
    attachments: (quoteId: string | undefined) => ["quotes", "attachments", quoteId] as const,
    // La commessa che nasce da questo preventivo (orders.quote_id): la pagina del preventivo la legge per non offrire
    // una seconda commessa; chi crea il legame (Nuova commessa, «Converti in Cantiere») la invalida.
    linkedOrder: (quoteId: string | undefined) => ["quotes", "linked-order", quoteId] as const,
  },

  // ── Quote Templates ────────────────────────────────────
  quoteTemplates: {
    all: ["quote-templates"] as const,
    list: (companyId: string | undefined) => ["quote-templates", "list", companyId] as const,
  },

  /** Clausole contrattuali e testi legali configurati dall'azienda (firma preventivi). */
  quoteClauses: {
    all: ["quote-clauses"] as const,
    list: (companyId: string | undefined) => ["quote-clauses", "list", companyId] as const,
  },

  // ── Internal Automations ─────────────────────────────
  internalAutomations: {
    all: ["internal-automation-flows"] as const,
    flows: (companyId: string | undefined) => ["internal-automation-flows", companyId] as const,
    flow: (flowId: string | undefined) => ["internal-automation-flows", "detail", flowId] as const,
    nodes: (flowId: string | undefined) => ["internal-automation-flows", "nodes", flowId] as const,
    connections: (flowId: string | undefined) => ["internal-automation-flows", "connections", flowId] as const,
    log: (flowId: string | undefined) => ["internal-automation-flows", "log", flowId] as const,
  },

  // ── Internal AI Agents ──────────────────────────────
  internalAgents: {
    all: ["internal-ai-agents"] as const,
    list: (companyId: string | undefined) => ["internal-ai-agents", "list", companyId] as const,
    detail: (agentId: string | undefined) => ["internal-ai-agents", "detail", agentId] as const,
  },

  // ── Automation ─────────────────────────────────────────
  automations: {
    all: ["automations"] as const,
    flows: (companyId: string | undefined) => ["automations", "flows", companyId] as const,
    flow: (flowId: string | undefined) => ["automations", "flow", flowId] as const,
    nodes: (flowId: string | undefined) => ["automations", "nodes", flowId] as const,
    connections: (flowId: string | undefined) => ["automations", "connections", flowId] as const,
    executionCounts: (flowId: string | undefined) => ["automations", "execution-counts", flowId] as const,
  },

  // ── Messaging ──────────────────────────────────────────
  messaging: {
    all: ["messaging"] as const,
    conversationsAll: ["messaging-conversations"] as const,
    conversations: (companyId: string | undefined, filter?: string) =>
      ["messaging-conversations", companyId, filter] as const,
    messagesAll: ["messaging-messages"] as const,
    messages: (conversationId: string | null) =>
      ["messaging-messages", conversationId] as const,
    aiRunsAll: ["messaging-ai-runs"] as const,
    aiRuns: (messageId: string | null) =>
      ["messaging-ai-runs", messageId] as const,
  },

  // ── WhatsApp ───────────────────────────────────────────
  whatsapp: {
    all: ["whatsapp"] as const,
    config: (companyId: string | undefined) =>
      ["whatsapp-config", companyId] as const,
    broadcasts: (companyId: string | undefined) =>
      ["whatsapp-broadcasts", companyId] as const,
    templates: (companyId: string | undefined) =>
      ["whatsapp-templates", companyId] as const,
  },

  // ── Global Search ──────────────────────────────────────
  globalSearch: {
    all: ["global-search"] as const,
    results: (companyId: string | undefined, query: string, includiCestino = false) =>
      ["global-search", companyId, query, includiCestino] as const,
  },

  // ── Customer Portal ────────────────────────────────────
  customerPortal: {
    all: ["customer-portal"] as const,
    orders: (clientId: string | undefined) => ["customer-portal", "orders", clientId] as const,
    documents: (clientId: string | undefined) => ["customer-portal", "documents", clientId] as const,
    installments: (clientId: string | undefined) => ["customer-portal", "installments", clientId] as const,
    appointments: (clientId: string | undefined) => ["customer-portal", "appointments", clientId] as const,
    messages: (clientId: string | undefined, companyId: string | undefined) =>
      ["customer-portal", "messages", clientId, companyId] as const,
  },

  // ── Signatures ─────────────────────────────────────────
  signatures: {
    all: ["signatures"] as const,
    byOrder: (orderId: string | undefined) => ["signatures", "by-order", orderId] as const,
  },

  // ── Partner / Referral ─────────────────────────────────
  partner: {
    all: ["partner"] as const,
    referrer: (userId: string | undefined) => ["partner", "referrer", userId] as const,
    companies: (referrerId: string | undefined) => ["partner", "companies", referrerId] as const,
    ledger: (referrerId: string | undefined) => ["partner", "ledger", referrerId] as const,
    clicks: (referrerId: string | undefined) => ["partner", "clicks", referrerId] as const,
  },

  // ── Marketing Calendar ───────────────────────────────────
  marketingCalendar: {
    all: ["marketing-calendar"] as const,
    appointments: (companyId: string | undefined, ...rest: any[]) =>
      ["marketing-calendar", "appointments", companyId, ...rest] as const,
    calendars: (companyId: string | undefined) =>
      ["marketing-calendar", "calendars", companyId] as const,
    users: (companyId: string | undefined) =>
      ["marketing-calendar", "users", companyId] as const,
  },

  // ── Marketing Dashboard ─────────────────────────────────
  marketing: {
    all: ["marketing"] as const,
    dashboard: (
      companyId: string | undefined,
      dateFrom?: string,
      dateTo?: string,
      assignedIds?: string[] | null,
      sources?: string[],
      pipelineId?: string | null,
    ) => ["marketing", "dashboard", companyId, dateFrom, dateTo, assignedIds, sources, pipelineId] as const,
  },

  // ── Admin ──────────────────────────────────────────────
  admin: {
    all: ["admin"] as const,
    dashboard: () => ["admin", "dashboard"] as const,
    revenueIntelligence: () => ["admin", "revenue-intelligence"] as const,
    growthAnalytics: (from: string, to: string) => ["admin", "growth-analytics", from, to] as const,
    companyDetail: (id: string | undefined) => ["admin", "company-detail", id] as const,
    companyTeam: (id: string | undefined) => ["admin", "company-team", id] as const,
    companyNotes: (id: string | undefined) => ["admin", "company-notes", id] as const,
    companiesFull: ["admin-companies-full"] as const,
    companiesOrderStats: ["admin-companies-order-stats"] as const,
    // v2: bump key per invalidare cache vecchia che ritornava
    // Record<string, number> (incompatibile con la nuova shape
    // { staff, customers, total }). Senza questo bump i client con cache
    // React Query stale leggevano userCountsData.staff = undefined → crash.
    companiesUserCounts: ["admin-companies-user-counts-v2"] as const,
    companiesHealth: ["admin-companies-health"] as const,
    companiesLastAccess: ["admin-companies-last-access"] as const,
    companiesLatestNotes: ["admin-companies-latest-notes"] as const,
    companiesForSupport: ["admin-companies-for-support"] as const,
    companyTags: ["company-tags"] as const,
    announcements: ["admin-announcements"] as const,
    planUsage: ["admin-plan-usage"] as const,
    subscriptionPlans: ["admin-subscription-plans"] as const,
    emailCredits: (companyId: string) => ["admin-email-credits", companyId] as const,
    aiCreditsAdmin: (companyId: string) => ["admin-ai-credits", companyId] as const,
    waCredits: (companyId: string) => ["admin-wa-credits", companyId] as const,
    smsWallet: (companyId: string) => ["admin-sms-wallet", companyId] as const,
    creditAdjustments: (companyId: string) => ["admin-credit-adjustments", companyId] as const,
    supportMessages: ["admin-support-messages"] as const,
    supportConversations: ["admin-support-conversations"] as const,
    supportConversationDetail: (companyId: string) => ["admin-support-conv", companyId] as const,
    supportChat: (companyId: string) => ["admin-support-chat", companyId] as const,
    supportTicketByCode: (code: string | null) => ["admin-support-ticket-code", code] as const,
    featureFlags: ["admin-feature-flags"] as const,
    featureOverrides: ["admin-all-overrides"] as const,
    planFeatureDefaults: (planId: string) => ["admin-plan-feature-defaults", planId] as const,
    companyFeatureOverrides: (companyId: string) => ["admin-company-feature-overrides", companyId] as const,
    companyFlagAuditLog: (companyId: string) => ["admin-company-flag-audit-log", companyId] as const,
    ffCompanies: ["admin-ff-companies"] as const,
    gdprRequests: ["admin-gdpr-requests"] as const,
    gdprAuditLog: ["gdpr-audit-log"] as const,
    ipAllowlist: ["admin-ip-allowlist"] as const,
    metaLeadDenylist: ["admin-meta-lead-denylist"] as const,
    onboardingTemplates: ["onboarding-templates"] as const,
    onboardingSteps: (templateId: string | null) => ["onboarding-steps", templateId] as const,
    referralTiers: ["admin-referral-tiers"] as const,
    partnerMaterials: ["admin-partner-materials"] as const,
    referrers: ["referrers"] as const,
    referralPayouts: ["referral_payouts"] as const,
    referrersActive: ["referrers-active"] as const,
    platformStats: ["platform-stats"] as const,
    platformSettings: ["platform-settings"] as const,
    platformSettingsEmail: (stream?: string) =>
      stream ? ["platform-settings-email", stream] as const : ["platform-settings-email"] as const,
    superAdmins: ["super-admins"] as const,
    superAdminPermissions: (userId: string | undefined) => ["super-admin-permissions", userId] as const,
    superAdminSwitcher: (search: string) => ["super-admin-switcher", search] as const,
    allCompaniesList: ["all-companies-list"] as const,
  },

  // ── AI Subscription ────────────────────────────────────
  aiSubscription: {
    all: ["ai-subscription"] as const,
    byCompany: (companyId: string | undefined) => ["ai-subscription", companyId] as const,
    plan: (companyId: string | undefined) => ["ai-subscription-plan", companyId] as const,
    creditsMyPlan: (companyId: string | undefined) => ["ai-credits-myplan", companyId] as const,
  },

  // ── Prima Nota ─────────────────────────────────────────
  primaNota: {
    all: ["prima-nota"] as const,
    list: (companyId: string | undefined, filters?: any) => ["prima-nota", "list", companyId, filters] as const,
    saldo: (companyId: string | undefined, fromDate?: string, toDate?: string) =>
      ["prima-nota", "saldo", companyId, fromDate, toDate] as const,
  },

  // ── Scadenzario ────────────────────────────────────────
  scadenzario: {
    all: ["scadenzario"] as const,
    list: (companyId: string | undefined) => ["scadenzario", "list", companyId] as const,
    summary: (companyId: string | undefined) => ["scadenzario", "summary", companyId] as const,
  },

  // ── Attribution ────────────────────────────────────────
  attribution: {
    all: ["attribution"] as const,
    report: (companyId: string | undefined, ...rest: any[]) =>
      ["attribution", "report", companyId, ...rest] as const,
  },

  // ── API Health ─────────────────────────────────────────
  apiHealth: {
    all: ["api-health"] as const,
  },

  // ── Brand Settings ─────────────────────────────────────
  branding: {
    all: ["branding"] as const,
    settings: (companyId: string | undefined) => ["brand-settings", companyId] as const,
  },

  // Annunci visti dalle aziende. La pagina admin usa admin.announcements: righe e colonne diverse.
  platformAnnouncements: ["platform-announcements"] as const,

  // ── Feature Flags ──────────────────────────────────────
  featureFlags: {
    all: ["feature-flags"] as const,
    platform: ["platform-feature-flags"] as const,
    companyOverrides: (companyId: string | undefined) => ["company-feature-overrides", companyId] as const,
    companyResolved: (companyId: string | undefined) => ["company-features-resolved", companyId] as const,
    list: (companyId: string | undefined) => ["feature-flags", "list", companyId] as const,
  },

  // ── Calendars ──────────────────────────────────────────
  calendars: {
    all: ["calendars"] as const,
    list: (companyId: string | undefined) => ["calendars", "list", companyId] as const,
  },

  // ── Subscription Limits ────────────────────────────────
  subscriptionLimits: {
    plan: (planId: string | undefined) => ["subscription-plan", planId] as const,
    orderCount: (companyId: string | undefined) => ["order-count", companyId] as const,
    userCount: (companyId: string | undefined) => ["user-count", companyId] as const,
  },

  // ── Purchase Orders ────────────────────────────────────
  purchaseOrders: {
    all: ["purchase-orders"] as const,
    list: (companyId: string | undefined) => ["purchase-orders", companyId] as const,
    detail: (poId: string | null) => ["purchase-order-detail", poId] as const,
    items: (poId: string | null) => ["purchase-order-items", poId] as const,
  },

  // ── DDT Ricezione (Documenti di Trasporto fornitori) ───
  ddtRicezione: {
    all: ["ddt-ricezione"] as const,
    list: (companyId: string | undefined, filters?: Record<string, unknown>) =>
      ["ddt-ricezione", "list", companyId, filters] as const,
    byPurchaseOrder: (poId: string | null | undefined) =>
      ["ddt-ricezione", "by-po", poId] as const,
    detail: (ddtId: string | undefined) =>
      ["ddt-ricezione", "detail", ddtId] as const,
    goodsReceipts: (ddtId: string | undefined) =>
      ["ddt-ricezione", "goods-receipts", ddtId] as const,
    righe: (ddtId: string | undefined) =>
      ["ddt-ricezione", "righe", ddtId] as const,
    countsByPO: (companyId: string | undefined) =>
      ["ddt-ricezione", "counts-by-po", companyId] as const,
  },

  // ── Google Calendar ────────────────────────────────────
  googleCalendar: {
    connection: (companyId: string | undefined, userId: string | undefined) =>
      ["gcal-connection", companyId, userId] as const,
    settings: (companyId: string | undefined, userId: string | undefined) =>
      ["gcal-settings", companyId, userId] as const,
  },

  // ── Customer Portal Unread ─────────────────────────────
  customerUnread: {
    messages: (userId: string | undefined) => ["customer-messages-unread", userId] as const,
  },

  // ── GDPR (Company-side) ────────────────────────────────
  gdpr: {
    consents: ["gdpr-consents"] as const,
    requests: ["gdpr-requests"] as const,
  },

  // ── Lifecycle Notifications ────────────────────────────
  lifecycleNotifications: {
    all: ["lifecycle-notifications"] as const,
    byCompany: (companyId: string | undefined) => ["lifecycle-notifications", companyId] as const,
  },

  // ── Customer Tickets (portal) ──────────────────────────
  customerTickets: {
    detail: (id: string | undefined) => ["ticket", id] as const,
    messages: (id: string | undefined) => ["ticket-messages", id] as const,
  },

  // ── Appointments ───────────────────────────────────────
  appointments: {
    all: ["appointments"] as const,
    list: (companyId: string | undefined, ...filters: any[]) =>
      ["appointments", "list", companyId, ...filters] as const,
    byOrder: (orderId: string | undefined) => ["order-appointments", orderId] as const,
  },

  // ── Invoices ──────────────────────────────────────────
  invoices: {
    all: ["invoices"] as const,
    detail: (id: string | undefined) => ["invoice", id] as const,
    reconciliations: (id: string | undefined) => ["invoice-reconciliations", id] as const,
  },

  // ── Campaign Editor / Builder ─────────────────────────
  campaignEditor: {
    all: ["campaign-editor"] as const,
    detail: (id: string | undefined) => ["campaign-editor", id] as const,
    builder: (id: string | undefined) => ["campaign-builder", id] as const,
    sendSettings: (id: string | undefined) => ["campaign-send-settings", id] as const,
  },

  // ── Users / Settings ──────────────────────────────────
  users: {
    all: ["users"] as const,
    detail: (userId: string | undefined) => ["user-detail", userId] as const,
    companyUsers: ["company-users"] as const,
    companyUsersList: (companyId: string | undefined) => ["company-users-list", companyId] as const,
    permissionTemplates: (companyId: string | undefined) => ["permission-templates", companyId] as const,
    permissionTemplatesAll: ["permission-templates"] as const,
  },

  // ── Leave / HR (Employee portal) ──────────────────────
  leave: {
    all: ["leave"] as const,
    employeeProfile: (userId: string | undefined) => ["my-employee-profile", userId] as const,
    balance: (employeeId: string | undefined, year: number) => ["leave-balance", employeeId, year] as const,
    requests: (employeeId: string | undefined) => ["leave-requests-employee", employeeId] as const,
    requestsAll: ["leave-requests-employee"] as const,
  },

  // ── Customer Portal (Tickets) ─────────────────────────
  customerSupport: {
    all: ["customer-tickets"] as const,
    list: (userId: string | undefined) => ["customer-tickets", userId] as const,
  },

  // ── Partner Payouts ───────────────────────────────────
  partnerPayouts: {
    referrer: (userId: string | undefined) => ["my-referrer", userId] as const,
    payouts: (referrerId: string | undefined) => ["my-payouts", referrerId] as const,
    payoutsAll: ["my-payouts"] as const,
  },

  // ── Order Attachments ─────────────────────────────────
  orderAttachments: {
    all: ["order-attachments"] as const,
    byOrder: (orderId: string | undefined) => ["order-attachments", orderId] as const,
    customerByOrder: (orderId: string | undefined) => ["customer-order-attachments", orderId] as const,
  },

  // ── Marketing Contacts (misc) ─────────────────────────
  contactLists: {
    all: ["marketing-contact-lists"] as const,
    list: (companyId: string | undefined) => ["marketing-contact-lists", companyId] as const,
    count: (companyId: string | undefined) => ["marketing-contact-lists", companyId, "count"] as const,
  },

  // ── AI Agents (Marketing/Sales) ─────────────────────
  aiAgents: {
    all: ["ai-agents"] as const,
    list: () => ["ai-agents", "list"] as const,
    detail: (agentId: string | undefined) => ["ai-agents", "detail", agentId] as const,
    listMinimal: () => ["ai-agents", "list-minimal"] as const,
    conversations: (agentId: string | undefined) => ["ai-agents", "conversations", agentId] as const,
    conversationsContact: (contactId: string | undefined) => ["ai-agents", "conversations-contact", contactId] as const,
    kb: (agentId: string | undefined) => ["ai-agents", "kb", agentId] as const,
    kbGlobalCount: () => ["ai-agents", "kb-global-count"] as const,
    tests: (agentId: string | undefined) => ["ai-agents", "tests", agentId] as const,
    phoneNumbers: () => ["ai-agents", "phone-numbers"] as const,
  },

  // ── Meta Forms (Facebook Lead Ads) ────────────────────
  metaForms: {
    all: ["meta-forms"] as const,
    integration: (companyId: string | undefined) =>
      ["meta-forms", "integration", companyId] as const,
    forms: (companyId: string | undefined, integrationId: string | undefined) =>
      ["meta-forms", "forms", companyId, integrationId] as const,
    leadCounts: (companyId: string | undefined) =>
      ["meta-forms", "lead-counts", companyId] as const,
    pages: (companyId: string | undefined, integrationId: string | undefined) =>
      ["meta-forms", "pages", companyId, integrationId] as const,
  },

  // ── Margin Analysis ────────────────────────────────────
  margin: {
    all: ["margin"] as const,
    orders: (companyId: string | null) => ["margin", "orders", companyId] as const,
    items: (companyId: string | null, orderCount?: number) => ["margin", "items", companyId, orderCount] as const,
    teams: (companyId: string | null, orderCount?: number) => ["margin", "teams", companyId, orderCount] as const,
    salespeople: (companyId: string | null, orderCount?: number) => ["margin", "salespeople", companyId, orderCount] as const,
    fixedCosts: (companyId: string | null) => ["margin", "fixed-costs", companyId] as const,
    employees: (companyId: string | null) => ["margin", "employees", companyId] as const,
  },

  // ── Break-Even Historical ──────────────────────────────
  breakEven: {
    all: ["break-even"] as const,
    orders: (companyId: string | null) => ["break-even", "orders", companyId] as const,
    items: (companyId: string | null, orderCount?: number) => ["break-even", "items", companyId, orderCount] as const,
    teams: (companyId: string | null, orderCount?: number) => ["break-even", "teams", companyId, orderCount] as const,
    fixedCosts: (companyId: string | null) => ["break-even", "fixed-costs", companyId] as const,
    employees: (companyId: string | null) => ["break-even", "employees", companyId] as const,
  },

  // ── Email Credits ──────────────────────────────────────
  emailCredits: {
    all: ["email-credits"] as const,
    byCompany: (companyId: string | undefined) => ["email-credits", companyId] as const,
  },

  // ── Leave Admin ────────────────────────────────────────
  leaveAdmin: {
    all: ["leave-admin"] as const,
    pending: (companyId: string | undefined) => ["leave-requests-pending", companyId] as const,
    pendingAll: ["leave-requests-pending"] as const,
    summary: (companyId: string | undefined, year: number) => ["leave-summary", companyId, year] as const,
    summaryAll: ["leave-summary"] as const,
  },

  // ── Employee Attachments ───────────────────────────────
  employeeAttachments: {
    all: ["employee-attachments"] as const,
    byEmployee: (employeeId: string | undefined) => ["employee-attachments", employeeId] as const,
  },

  // ── Meta Ads ───────────────────────────────────────────
  metaAds: {
    all: ["meta"] as const,
    integration: (companyId: string | undefined) => ["meta-integration", companyId] as const,
    adAccounts: (companyId: string | undefined, integrationId: string | undefined) => ["meta-ad-accounts", companyId, integrationId] as const,
    insights: (companyId: string | undefined, accountId: string | null, dateStart: string, dateEnd: string, level: string) =>
      ["meta-insights", companyId, accountId, dateStart, dateEnd, level] as const,
    insightsDaily: (companyId: string | undefined, accountId: string | null, dateStart: string, dateEnd: string) =>
      ["meta-insights-daily", companyId, accountId, dateStart, dateEnd] as const,
    campaignStatus: (companyId: string | undefined, accountId: string | null) => ["meta-campaign-status", companyId, accountId] as const,
    assets: (companyId: string | undefined, integrationId: string | undefined) => ["meta-assets", companyId, integrationId] as const,
    assetsAll: ["meta-assets"] as const,
    formsAll: ["meta-forms"] as const,
    mappings: (companyId: string | undefined, integrationId: string | undefined) => ["meta-mappings", companyId, integrationId] as const,
  },

  // ── Integrations ───────────────────────────────────────
  integrations: {
    all: ["integrations"] as const,
  },

  // ── Company Detail (Admin) ─────────────────────────────
  companyDetail: {
    all: ["company-detail"] as const,
    detail: (id: string | undefined) => ["company-detail", id] as const,
    team: (id: string | undefined) => ["company-team", id] as const,
    plan: (planId: string | undefined) => ["company-plan", planId] as const,
    planAll: ["company-plan"] as const,
    subscriptionLogs: (id: string | undefined) => ["subscription-logs", id] as const,
    subscription: (id: string | undefined) => ["company-subscription", id] as const,
    plansActive: ["subscription-plans-active"] as const,
    recentOrders: (id: string | undefined) => ["company-recent-orders", id] as const,
    recentTickets: (id: string | undefined) => ["company-recent-tickets", id] as const,
    allOrdersChart: (id: string | undefined) => ["company-all-orders-chart", id] as const,
  },

  // ── Branding (company) ─────────────────────────────────
  companyBranding: {
    all: ["company-branding"] as const,
    byCompany: (companyId: string | undefined) => ["company-branding", companyId] as const,
  },

  // ── Tags (marketing) ──────────────────────────────────
  marketingTags: {
    all: ["marketing_tags"] as const,
    list: (companyId: string | undefined) => ["marketing_tags", companyId] as const,
  },

  // ── Pipelines Config ───────────────────────────────────
  pipelinesConfig: {
    all: ["marketing_pipelines"] as const,
    list: (companyId: string | undefined) => ["marketing_pipelines", companyId] as const,
  },

  // ── Platform Settings (AI) ─────────────────────────────
  platformSettingsAI: {
    elevenlabs: ["platform-settings-elevenlabs"] as const,
    pricing: ["platform-pricing"] as const,
    kbGlobal: ["ai-kb-global"] as const,
    telnyxSettings: ["telnyx-settings"] as const,
  },

  // ── API Usage ──────────────────────────────────────────
  apiUsage: {
    all: ["api-usage"] as const,
    chart: (keyId: string | undefined, days: number) => ["api-usage", keyId, days] as const,
  },

  // ── Salespeople ───────────────────────────────────────
  salespeople: {
    all: ["salespeople"] as const,
    active: (companyId: string | undefined) => ["salespeople-active", companyId] as const,
    settings: (companyId: string | undefined) => ["salespeople", "settings", companyId] as const,
    commissionRules: (companyId: string | undefined) => ["salespeople", "commission-rules", companyId] as const,
  },

  // ── Customers List ────────────────────────────────────
  customersList: {
    all: ["customers-list"] as const,
    list: (companyId: string | undefined, ...filters: any[]) =>
      ["customers-list", companyId, ...filters] as const,
    stats: (companyId: string | undefined) =>
      ["customers-list", "stats", companyId] as const,
  },

  // ── Order Salespeople (Commissions) ───────────────────
  orderSalespeople: {
    all: ["order-salespeople"] as const,
    byOrder: (orderId: string | undefined) => ["order-salespeople", orderId] as const,
  },

  // ── Ticket Attachments ────────────────────────────────
  ticketAttachments: {
    all: ["ticket-attachments"] as const,
    byTicket: (ticketId: string | undefined) => ["ticket-attachments", ticketId] as const,
  },

  // ── Admin Ticket Messages ─────────────────────────────
  adminTicketMessages: {
    all: ["admin-ticket-messages"] as const,
    byTicket: (ticketId: string | undefined) => ["admin-ticket-messages", ticketId] as const,
  },

  // ── Health Scores ─────────────────────────────────────
  healthScores: {
    all: ["health-scores-server"] as const,
    byCompany: (companyId: string | undefined) => ["health-score", companyId] as const,
  },

  // ── Finance Automation / Scadenza Prefs ───────────────
  scadenzaPrefs: {
    all: ["scadenza-alert-prefs"] as const,
    byCompany: (companyId: string | undefined) => ["scadenza-alert-prefs", companyId] as const,
  },

  // ── Company Activity Log ──────────────────────────────
  activityLog: {
    all: ["company-activity-log"] as const,
    list: (companyId: string | undefined, ...filters: any[]) =>
      ["company-activity-log", companyId, ...filters] as const,
  },

  // ── Contact Appointments ──────────────────────────────
  contactAppointments: {
    all: ["contact_appointments"] as const,
    byContact: (contactId: string | undefined) => ["contact_appointments", contactId] as const,
    futureAppointment: ["contact_future_appointment"] as const,
    forSlot: ["appointments_for_slot"] as const,
  },

  // ── Company Tickets ───────────────────────────────────
  companyTickets: {
    all: ["company-tickets"] as const,
    list: (companyId: string | undefined) => ["company-tickets", companyId] as const,
  },

  // ── Customer Documents (Portal) ───────────────────────
  customerDocuments: {
    all: ["customer-documents"] as const,
    attachments: (userId: string | undefined) => ["customer-documents", "attachments", userId] as const,
    invoices: (userId: string | undefined) => ["customer-documents", "invoices", userId] as const,
  },

  // ── Public Booking ────────────────────────────────────
  publicBooking: {
    calendar: (slug: string | undefined) => ["public-booking-calendar", slug] as const,
    availability: (calendarId: string | undefined) => ["public-booking-availability", calendarId] as const,
    appointments: (calendarId: string | undefined, dateStr: string | null) =>
      ["public-booking-appointments", calendarId, dateStr] as const,
  },

  // ── Automation Folders ────────────────────────────────
  automationFolders: {
    all: ["automation-folders"] as const,
  },

  // ── Billing Overrides (Admin) ─────────────────────────
  billingOverrides: {
    all: ["billing-overrides"] as const,
    byCompany: (companyId: string | undefined) => ["billing-overrides", companyId] as const,
  },

  // ── Labor Stats ───────────────────────────────────────
  laborStats: {
    all: ["labor-stats"] as const,
    list: (companyId: string | undefined, ...filters: any[]) =>
      ["labor-stats", companyId, ...filters] as const,
  },

  // ── Employee Profile (Portal) ─────────────────────────
  employeeProfile: {
    all: ["my-employee-profile"] as const,
    byUser: (userId: string | undefined) => ["my-employee-profile", userId] as const,
  },

  // ── Telnyx Settings ───────────────────────────────────
  telnyxSettings: {
    all: ["telnyx-settings"] as const,
  },

  // ── Admin Ticket ──────────────────────────────────────
  adminTicket: {
    all: ["admin-ticket"] as const,
    detail: (id: string | undefined) => ["admin-ticket", id] as const,
  },

  // ── Company Staff Members ─────────────────────────────
  companyStaffMembers: {
    all: ["company-staff-members"] as const,
    list: (companyId: string | undefined) => ["company-staff-members", companyId] as const,
  },

  // ── Contact List Members ──────────────────────────────
  listMembers: {
    all: ["list-members"] as const,
    byList: (listId: string | undefined) => ["list-members", listId] as const,
    ids: (listId: string | undefined) => ["list-member-ids", listId] as const,
    searchContacts: (companyId: string | undefined, search: string) =>
      ["add-to-list-contacts", companyId, search] as const,
  },

  // ── Cost Categories ───────────────────────────────────
  costCategories: {
    all: ["cost-categories"] as const,
    list: (companyId: string | undefined) => ["cost-categories", companyId] as const,
    usage: (companyId: string | undefined) => ["cost-category-usage", companyId] as const,
  },

  // ── Company Costs (invalidation alias) ────────────────
  companyCosts: {
    all: ["company-costs"] as const,
  },

  // ── User Sessions ─────────────────────────────────────
  userSessions: {
    all: ["user-sessions"] as const,
    byUser: (userId: string | undefined) => ["user-sessions", userId] as const,
  },

  // ── External Teams ────────────────────────────────────
  externalTeams: {
    all: ["external-teams"] as const,
    list: (companyId: string | undefined) => ["external-teams", companyId] as const,
  },

  // ── Staff Users ───────────────────────────────────────
  staffUsers: {
    all: ["staff-users"] as const,
  },

  // ── CS Tasks (Admin) ──────────────────────────────────
  csTasks: {
    all: ["cs-tasks"] as const,
    list: (status: string) => ["cs-tasks", status] as const,
    companies: ["cs-companies-list"] as const,
  },

  // ── Task Dialog (Lookups) ─────────────────────────────
  taskLookups: {
    assignableUsers: (companyId: string | undefined) => ["assignable-users", companyId] as const,
    orders: (companyId: string | undefined) => ["task-orders", companyId] as const,
    stock: (companyId: string | undefined) => ["task-stock", companyId] as const,
    costs: (companyId: string | undefined) => ["task-costs", companyId] as const,
    contacts: (companyId: string | undefined) => ["task-contacts", companyId] as const,
    opportunities: (companyId: string | undefined) => ["task-opportunities", companyId] as const,
  },

  // ── User Audit Log ────────────────────────────────────
  userAuditLog: {
    all: ["user-audit-log"] as const,
    byUser: (userId: string | undefined, filter?: string) => ["user-audit-log", userId, filter] as const,
  },

  // ── Admin Quick Login ─────────────────────────────────
  adminQuickLogin: {
    all: ["admin-all-users-for-login"] as const,
    search: (query: string) => ["admin-all-users-for-login", query] as const,
  },

  // ── Email Folders ─────────────────────────────────────
  emailFolders: {
    all: ["email-folders"] as const,
    byType: (companyId: string | undefined, type: string) => ["email-folders", companyId, type] as const,
  },

  // ── Salesperson Portal ────────────────────────────────
  salespersonPortal: {
    all: ["salesperson-portal"] as const,
    record: (userId: string | undefined) => ["my-salesperson-record", userId] as const,
    commissions: (salespersonId: string | undefined) => ["salesperson-commissions", salespersonId] as const,
  },

  // ── Documenti Fiscali (native billing) ─────────────────
  documentiFiscali: {
    all: ["documenti-fiscali"] as const,
    list: (companyId: string | undefined, filters?: Record<string, unknown>) =>
      ["documenti-fiscali", "list", companyId, filters] as const,
    detail: (id: string | undefined) => ["documenti-fiscali", "detail", id] as const,
  },

  // ── Anagrafiche Native ─────────────────────────────────
  anagraficheNative: {
    all: ["anagrafiche-native"] as const,
    list: (companyId: string | undefined, search?: string) =>
      ["anagrafiche-native", "list", companyId, search] as const,
    detail: (id: string | undefined) => ["anagrafiche-native", "detail", id] as const,
  },

  // ── Anagrafica Azienda ─────────────────────────────────
  anagraficaAzienda: {
    all: ["anagrafica-azienda"] as const,
    detail: (companyId: string | undefined) => ["anagrafica-azienda", "detail", companyId] as const,
  },

  // ── Articoli Native ────────────────────────────────────
  articoliNative: {
    all: ["articoli-native"] as const,
    list: (companyId: string | undefined, search?: string) =>
      ["articoli-native", "list", companyId, search] as const,
  },

  // ── Entity Custom Field Values (cantieri: OdV, Giornale, POS, DUVRI) ───
  entityCustomFieldValues: {
    all: ["entity-custom-field-values"] as const,
    byEntity: (entityType: string, entityId: string | null, companyId?: string) =>
      ["entity-custom-field-values", entityType, entityId, companyId] as const,
  },

  // ── Ritenute Garanzia ──────────────────────────────────
  ritenuteGaranzia: {
    all: ["ritenute-garanzia"] as const,
    list: (companyId: string | undefined) => ["ritenute-garanzia", "all", companyId] as const,
    byOrder: (companyId: string | undefined, orderId: string | undefined) => ["ritenute-garanzia", companyId, orderId] as const,
  },

  // ── Foto Cantiere ──────────────────────────────────────
  fotoCantiere: {
    all: ["foto-cantiere"] as const,
    byCompany: (companyId: string | undefined) => ["foto-cantiere", "company", companyId] as const,
    byOrder: (companyId: string | undefined, orderId: string | undefined) => ["foto-cantiere", "order", companyId, orderId] as const,
  },

  // ── Gantt Ordini ───────────────────────────────────────
  ganttOrdini: {
    all: ["gantt-ordini"] as const,
    list: (companyId: string | undefined, filtroStatoId?: string) => ["gantt-ordini", companyId, filtroStatoId] as const,
  },

  // ── Archivio Sostitutivo ───────────────────────────────
  archivioSostitutivo: {
    all: ["archivio-sostitutivo"] as const,
    list: (companyId: string | undefined, anno?: number) => ["archivio-sostitutivo", "list", companyId, anno] as const,
  },

  // ── F24 Entries ────────────────────────────────────────
  f24: {
    all: ["f24"] as const,
    list: (companyId: string | undefined, anno: number) => ["f24", "list", companyId, anno] as const,
  },

  // ── Article Families (Preventivatore Verticalizzato FASE 4) ─────────────
  articleFamilies: {
    all: ["article-families"] as const,
    list: (companyId: string | undefined) =>
      ["article-families", "list", companyId] as const,
    detail: (familyId: string | undefined) =>
      ["article-families", "detail", familyId] as const,
    grid: (familyId: string | undefined) =>
      ["article-families", "grid", familyId] as const,
    // Una chiave per ogni lettura della griglia (05/10/2026): editor, simulatore
    // e preventivo leggono righe di forma diversa (con o senza id, costo con
    // nomi diversi). Sotto la stessa chiave chi arrivava primo riempiva la cache
    // per gli altri: l'editor salvava celle senza id, il preventivo leggeva
    // costo 0. Iniziano tutte con grid(id): invalidare grid(id) le rinfresca tutte.
    gridView: (familyId: string | undefined, vista: "editor" | "anteprima" | "preventivo") =>
      ["article-families", "grid", familyId, vista] as const,
    // Storico prezzi griglia (RPC silvio_tool_lista_storico_prezzi_griglia).
    gridHistory: (familyId: string | undefined) =>
      ["article-families", "grid-history", familyId] as const,
  },

  // ── Catalog (Preventivatore Unificato — Sprint A) ──────────────────────
  // Chiavi condivise tra useCatalogCategories (Stadio 1) e useCatalogItems
  // (Stadio 2). `all` permette invalidazioni broad dopo CRUD di famiglie o
  // articoli.
  catalog: {
    all: ["catalog"] as const,
    macrocategories: (companyId: string | undefined) =>
      ["catalog", "macrocategories", companyId] as const,
    categories: (companyId: string | undefined, macrocategoriaId?: string | null) =>
      ["catalog", "categories", companyId, macrocategoriaId ?? null] as const,
    items: (companyId: string | undefined, categoriaId: string | null) =>
      ["catalog", "items", companyId, categoriaId] as const,
  },

  // ── Bundle Prodotti (Preventivatore Verticalizzato FASE 10) ────────────
  bundles: {
    all: ["bundles"] as const,
    list: (companyId: string | undefined, filters?: { vertical?: string; tipoLavoro?: string }) =>
      ["bundles", "list", companyId, filters] as const,
    detail: (bundleId: string | undefined) =>
      ["bundles", "detail", bundleId] as const,
  },

  // ── Listini Serramenti: Fornitori + Linee Prodotto (STEP 2) ────────────
  supplierCatalogs: {
    all: ["supplier-catalogs"] as const,
    list: (companyId: string | undefined) =>
      ["supplier-catalogs", "list", companyId] as const,
    detail: (supplierId: string | undefined) =>
      ["supplier-catalogs", "detail", supplierId] as const,
  },
  supplierProductLines: {
    all: ["supplier-product-lines"] as const,
    list: (companyId: string | undefined) =>
      ["supplier-product-lines", "list", companyId] as const,
    byCatalog: (supplierCatalogId: string | undefined) =>
      ["supplier-product-lines", "by-catalog", supplierCatalogId] as const,
    detail: (lineId: string | undefined) =>
      ["supplier-product-lines", "detail", lineId] as const,
  },

  // ── Controllo di Gestione (MP-CG) ─────────────────────────────────────
  controlloGestione: {
    ce:    (a: number, md: number, ma: number) => ["cg", "ce", a, md, ma] as const,
    bep:   (a: number) => ["cg", "bep", a] as const,
    mens:  (a: number) => ["cg", "mensile", a] as const,
    sp:    (a: number) => ["cg", "sp", a] as const,
    rating:(a: number) => ["cg", "rating", a] as const,
    // Chiave per riga di assunzioni (scenario); null = default lato DB.
    piano: (assumptionId: string | null) => ["cg", "piano", assumptionId ?? "default"] as const,
    classificazione: (companyId: string | undefined) => ["cg", "classificazione", companyId] as const,
  },
} as const;
