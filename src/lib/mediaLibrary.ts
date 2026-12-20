export type MediaLibrarySource =
  | "ai_analysis"
  | "computo"
  | "attachment"
  | "email"
  | "marketing_document"
  | "site_photo"
  | "company_photo"
  | "quote_pdf"
  | "quote_material"
  | "render"
  | "drive_archive"
  | "personnel_document"
  | "chat";

export type MediaLibraryCategory =
  | "tutti"
  | "inbox_ai"
  | "prodotti"
  | "finanziamenti"
  | "computi"
  | "render"
  | "preventivi"
  | "fiscale"
  | "cantieri"
  | "crm"
  | "foto_media"
  | "riservati"
  | "altro";

export type MediaLibrarySecurityLevel = "standard" | "restricted" | "confidential";

export type MediaLibraryStatusTone = "success" | "warning" | "processing" | "error" | "neutral";

export type MediaLibraryView = MediaLibraryCategory | "da_classificare" | "collegati";

export interface MediaLibraryTimelineEvent {
  label: string;
  at: string | null;
  detail: string | null;
  tone: MediaLibraryStatusTone;
}

export interface MediaLibraryPermissions {
  isAdmin?: boolean;
  canViewOrders?: boolean;
  canViewTickets?: boolean;
  canViewCustomers?: boolean;
  canViewBilling?: boolean;
  canViewPrimaNota?: boolean;
  canViewTesoreria?: boolean;
  canViewCosts?: boolean;
  canViewMarketing?: boolean;
  canViewMarketingContacts?: boolean;
  canViewMarketingOpportunities?: boolean;
  canViewMarketingReports?: boolean;
  canViewMarketingDashboard?: boolean;
  canViewSettingsCustomization?: boolean;
  canViewRenderAi?: boolean;
  canViewWarehouse?: boolean;
  canViewSicurezzaCantiere?: boolean;
  canViewSubappaltatori?: boolean;
  canViewGiornaleLavori?: boolean;
}

export interface BuildMediaLibraryItemInput {
  id: string;
  source: MediaLibrarySource;
  fileName: string | null;
  docType?: string | null;
  docSubtype?: string | null;
  status?: string | null;
  createdAt?: string | null;
  fileSize?: number | null;
  mimeType?: string | null;
  storageBucket?: string | null;
  storagePath?: string | null;
  externalUrl?: string | null;
  confidence?: number | null;
  linkedEntityLabel?: string | null;
  linkedEntityTable?: string | null;
  linkedEntityId?: string | null;
  actorId?: string | null;
  actorLabel?: string | null;
  actionLabel?: string | null;
  integrationLabel?: string | null;
  updatedAt?: string | null;
  completedAt?: string | null;
  metadataFacts?: string[];
  errorMessage?: string | null;
  folderId?: string | null;
}

export interface MediaLibraryItem extends Required<Pick<BuildMediaLibraryItemInput, "id" | "source">> {
  fileName: string;
  docType: string;
  docSubtype: string | null;
  status: string;
  statusTone: MediaLibraryStatusTone;
  createdAt: string | null;
  fileSize: number | null;
  mimeType: string | null;
  storageBucket: string | null;
  storagePath: string | null;
  externalUrl: string | null;
  confidence: number | null;
  category: Exclude<MediaLibraryCategory, "tutti" | "inbox_ai">;
  securityLevel: MediaLibrarySecurityLevel;
  areaLabel: string;
  linkedEntityLabel: string | null;
  linkedEntityTable: string | null;
  linkedEntityId: string | null;
  actorId: string | null;
  actorLabel: string | null;
  actionLabel: string;
  integrationLabel: string;
  updatedAt: string | null;
  completedAt: string | null;
  lastActivityAt: string | null;
  metadataFacts: string[];
  timeline: MediaLibraryTimelineEvent[];
  errorMessage: string | null;
  folderId?: string | null;
  origins?: string[];
}

export interface MediaLibrarySummary {
  total: number;
  aiInbox: number;
  reviewRequired: number;
  processing: number;
  linked: number;
  reserved: number;
  errors: number;
}

export interface MediaLibrarySourceBatch {
  label: string;
  items: MediaLibraryItem[];
  errorMessage?: string | null;
}

export interface MediaLibraryLoadResult {
  items: MediaLibraryItem[];
  warnings: string[];
}

export interface MediaLibraryCustomFolderRule {
  name: string;
  matchQuery: string | null;
}

export type MediaLibraryIntegrationState = "connected" | "missing";

export interface MediaLibraryIntegrationCoverage {
  key: string;
  label: string;
  description: string;
  sources: MediaLibrarySource[];
  count: number;
  state: MediaLibraryIntegrationState;
  required: boolean;
}

export type MediaLibraryOpenTarget =
  | { kind: "storage"; storageBucket: string; storagePath: string }
  | { kind: "external"; url: string }
  | { kind: "missing" };

const SENSITIVE_DOC_TYPES = new Set([
  "contratto",
  "documento_identita",
  "documento_dipendente",
  "documento_operaio",
  "documento_subappaltatore",
  "documento_hr",
  "documento_riservato",
  "polizza_assicurativa",
  "verbale_collaudo",
]);

const FISCAL_DOC_TYPES = new Set(["fattura", "ricevuta", "ddt", "nota_credito", "documento_fiscale"]);
const PRODUCT_DOC_TYPES = new Set([
  "scheda_tecnica",
  "scheda_prodotto",
  "catalogo_prodotti",
  "certificazione_prodotto",
  "manuale_prodotto",
  "manuale_installazione",
  "listino_prezzi",
  "distinta_materiali",
]);
const FINANCING_DOC_TYPES = new Set([
  "tabella_finanziamento",
  "piano_finanziario",
  "finanziamento",
  "finanziaria",
  "noleggio_operativo",
  "leasing",
  "contratto_finanziario",
]);
const COMPUTO_DOC_TYPES = new Set(["computo_metrico", "computo", "cme"]);
const RENDER_DOC_TYPES = new Set(["render", "render_ai", "foto_render", "immagine_render"]);
const QUOTE_DOC_TYPES = new Set(["preventivo", "preventivo_pdf", "offerta", "proposta_commerciale"]);
const SITE_DOC_TYPES = new Set(["verbale_cantiere", "rapportino", "sal", "documento_pa"]);
const CRM_DOC_TYPES = new Set(["biglietto_visita", "lead_form", "documento_cliente", "email_attachment", "crm_document"]);
const MEDIA_DOC_TYPES = new Set(["foto_generale", "foto_aziendale", "render", "immagine", "video", "audio"]);
const SITE_ENTITY_TABLES = new Set([
  "orders",
  "order_attachments",
  "tickets",
  "ticket_messages",
  "foto_cantiere",
  "giornale_lavori",
  "sicurezza_cantiere",
  "subappaltatori",
]);
const QUOTE_ENTITY_TABLES = new Set(["quotes", "quote_items", "quote_pdf_materials", "quote_pdf_attachments"]);
const COMPUTO_ENTITY_TABLES = new Set(["computo_uploads", "computo_voci_estratte"]);
const FISCAL_ENTITY_TABLES = new Set(["invoices", "billing_documents", "documenti_fiscali", "purchase_orders", "expenses"]);
const CRM_ENTITY_TABLES = new Set([
  "customers",
  "profiles",
  "opportunities",
  "marketing_contacts",
  "contacts",
  "email_inbox",
  "email_outbox",
  "marketing_documents",
]);

const INTEGRATION_REGISTRY: Omit<MediaLibraryIntegrationCoverage, "count" | "state">[] = [
  {
    key: "ai-inbox",
    label: "Inbox AI",
    description: "Import intelligente, classificazione e linking suggerito.",
    sources: ["ai_analysis"],
    required: true,
  },
  {
    key: "computi",
    label: "Computi metrici",
    description: "Computi/CME usati per preventivi e analisi prezzi.",
    sources: ["computo"],
    required: true,
  },
  {
    key: "allegati-operativi",
    label: "Allegati record",
    description: "File agganciati a clienti, commesse, ticket, opportunità e ordini.",
    sources: ["attachment"],
    required: true,
  },
  {
    key: "email",
    label: "Email",
    description: "Allegati email personali collegati alla stessa azienda.",
    sources: ["email"],
    required: true,
  },
  {
    key: "crm-documenti",
    label: "CRM",
    description: "Documenti caricati su contatti e opportunità.",
    sources: ["marketing_document"],
    required: true,
  },
  {
    key: "foto-cantiere",
    label: "Foto cantiere",
    description: "Foto, GPS, qualità AI e materiali raccolti da cantiere.",
    sources: ["site_photo"],
    required: true,
  },
  {
    key: "render",
    label: "Render",
    description: "Render AI, media serramenti e immagini di progetto.",
    sources: ["render", "company_photo"],
    required: true,
  },
  {
    key: "preventivi-pdf",
    label: "PDF preventivi",
    description: "PDF generati, materiali allegati e offerte inviate.",
    sources: ["quote_pdf", "quote_material"],
    required: true,
  },
  {
    key: "firma-preventivi",
    label: "Firme",
    description: "Contratti e preventivi firmati digitalmente.",
    sources: ["quote_pdf"],
    required: true,
  },
  {
    key: "personale",
    label: "Personale e subappalti",
    description: "Documenti dipendenti, operai e subappaltatori con accesso riservato.",
    sources: ["personnel_document"],
    required: true,
  },
  {
    key: "chat-silvio",
    label: "Chat e Silvio",
    description: "File caricati nelle conversazioni e nei prompt operativi.",
    sources: ["chat"],
    required: false,
  },
];

function normalizeDocType(docType: string | null | undefined): string {
  return (docType ?? "documento_generico").trim().toLowerCase() || "documento_generico";
}

function normalizeEntityTable(entityTable: string | null | undefined): string {
  return (entityTable ?? "").trim().toLowerCase();
}

function inferStatusTone(status: string | null | undefined): MediaLibraryStatusTone {
  const normalized = (status ?? "").toLowerCase();
  if (["failed", "error", "errore"].includes(normalized)) return "error";
  if (["review_required", "needs_review", "da_verificare"].includes(normalized)) return "warning";
  if (["processing", "pending", "queued", "in_progress"].includes(normalized)) return "processing";
  if (["success", "completed", "attached", "ready"].includes(normalized)) return "success";
  return "neutral";
}

function defaultIntegrationLabel(source: MediaLibrarySource): string {
  if (source === "ai_analysis") return "Inbox documenti AI";
  if (source === "computo") return "Preventivi / computo metrico";
  if (source === "email") return "Email / allegati";
  if (source === "marketing_document") return "CRM / documenti";
  if (source === "site_photo") return "Cantieri / foto";
  if (source === "company_photo") return "Galleria aziendale";
  if (source === "quote_pdf") return "Preventivi / PDF";
  if (source === "quote_material") return "Preventivi / materiali";
  if (source === "render") return "Render AI";
  if (source === "personnel_document") return "Persone / documenti";
  if (source === "chat") return "Chat e Silvio";
  return "Allegato operativo";
}

function defaultActionLabel(source: MediaLibrarySource, tone: MediaLibraryStatusTone): string {
  if (source === "ai_analysis") {
    if (tone === "processing") return "Analisi AI in corso";
    if (tone === "warning") return "Da verificare in Inbox AI";
    if (tone === "error") return "Analisi AI fallita";
    if (tone === "success") return "Analizzato da AI";
    return "Caricato in Inbox AI";
  }

  if (source === "computo") {
    if (tone === "processing") return "Estrazione computo in corso";
    if (tone === "warning") return "Computo da verificare";
    if (tone === "error") return "Estrazione computo fallita";
    if (tone === "success") return "Computo elaborato";
    return "Computo importato";
  }

  if (source === "email") return "Allegato email acquisito";
  if (source === "marketing_document") return "Documento CRM caricato";
  if (source === "site_photo") return "Foto cantiere caricata";
  if (source === "company_photo") return "Asset aziendale caricato";
  if (source === "quote_pdf") return "PDF preventivo generato";
  if (source === "quote_material") return "Materiale preventivo caricato";
  if (source === "render") return tone === "error" ? "Render fallito" : "Render archiviato";
  if (source === "personnel_document") return "Documento personale caricato";
  if (source === "chat") return "Allegato chat caricato";

  return "Collegato al record";
}

function initialTimelineLabel(source: MediaLibrarySource): string {
  if (source === "computo") return "Importato";
  if (source === "attachment") return "Collegato";
  if (source === "quote_pdf") return "Generato";
  if (source === "render") return "Creato";
  return "Caricato";
}

function buildTimeline(
  input: BuildMediaLibraryItemInput,
  statusTone: MediaLibraryStatusTone,
  actionLabel: string,
  integrationLabel: string,
): MediaLibraryTimelineEvent[] {
  const actorDetail = input.actorLabel ?? input.actorId ?? null;
  const createdAt = input.createdAt ?? null;
  const activityAt = input.completedAt ?? input.updatedAt ?? null;
  const firstLabel = initialTimelineLabel(input.source);
  const events: MediaLibraryTimelineEvent[] = [];

  if (createdAt) {
    events.push({
      label: firstLabel,
      at: createdAt,
      detail: actorDetail,
      tone: "neutral",
    });
  }

  if (activityAt && (activityAt !== createdAt || (actionLabel !== firstLabel && input.source !== "attachment"))) {
    events.push({
      label: actionLabel,
      at: activityAt,
      detail: integrationLabel,
      tone: statusTone,
    });
  }

  if (!events.length) {
    events.push({
      label: actionLabel,
      at: activityAt,
      detail: integrationLabel,
      tone: statusTone,
    });
  }

  return events;
}

function inferProfile(input: BuildMediaLibraryItemInput): Pick<MediaLibraryItem, "category" | "securityLevel" | "areaLabel"> {
  const docType = normalizeDocType(input.docType);
  const entityTable = normalizeEntityTable(input.linkedEntityTable);

  if (SENSITIVE_DOC_TYPES.has(docType)) {
    return {
      category: "riservati",
      securityLevel: "confidential",
      areaLabel: docType.startsWith("documento_") ? "Personale e accessi" : "Legale e firme",
    };
  }

  if (FISCAL_DOC_TYPES.has(docType)) {
    return { category: "fiscale", securityLevel: "restricted", areaLabel: "Finanza" };
  }

  if (FINANCING_DOC_TYPES.has(docType)) {
    return { category: "finanziamenti", securityLevel: "restricted", areaLabel: "Finanziamenti" };
  }

  if (PRODUCT_DOC_TYPES.has(docType)) {
    return { category: "prodotti", securityLevel: "standard", areaLabel: "Prodotti" };
  }

  if (COMPUTO_DOC_TYPES.has(docType) || input.source === "computo") {
    return { category: "computi", securityLevel: "standard", areaLabel: "Computi metrici" };
  }

  if (RENDER_DOC_TYPES.has(docType) || input.source === "render") {
    return { category: "render", securityLevel: "standard", areaLabel: "Render" };
  }

  if (QUOTE_DOC_TYPES.has(docType) || input.source === "quote_pdf" || input.source === "quote_material") {
    return { category: "preventivi", securityLevel: "standard", areaLabel: "Preventivi" };
  }

  if (docType === "foto_cantiere") {
    return { category: "foto_media", securityLevel: "standard", areaLabel: "Cantieri" };
  }

  if (SITE_DOC_TYPES.has(docType)) {
    return { category: "cantieri", securityLevel: "standard", areaLabel: "Cantieri" };
  }

  if (CRM_DOC_TYPES.has(docType) || input.source === "email" || input.source === "marketing_document") {
    if (input.source === "email") return { category: "crm", securityLevel: "standard", areaLabel: "Email e CRM" };
    return { category: "crm", securityLevel: "standard", areaLabel: "CRM" };
  }

  if (SITE_ENTITY_TABLES.has(entityTable)) {
    return { category: "cantieri", securityLevel: "standard", areaLabel: "Cantieri" };
  }

  if (QUOTE_ENTITY_TABLES.has(entityTable)) {
    return { category: "preventivi", securityLevel: "standard", areaLabel: "Preventivi" };
  }

  if (COMPUTO_ENTITY_TABLES.has(entityTable)) {
    return { category: "computi", securityLevel: "standard", areaLabel: "Computi metrici" };
  }

  if (FISCAL_ENTITY_TABLES.has(entityTable)) {
    return { category: "fiscale", securityLevel: "restricted", areaLabel: "Finanza" };
  }

  if (CRM_ENTITY_TABLES.has(entityTable)) {
    return { category: "crm", securityLevel: "standard", areaLabel: "CRM" };
  }

  if (
    MEDIA_DOC_TYPES.has(docType) ||
    input.source === "company_photo" ||
    (input.mimeType ?? "").startsWith("image/") ||
    (input.mimeType ?? "").startsWith("video/")
  ) {
    return { category: "foto_media", securityLevel: "standard", areaLabel: "Media" };
  }

  return { category: "altro", securityLevel: "standard", areaLabel: "Archivio" };
}

export function buildMediaLibraryItem(input: BuildMediaLibraryItemInput): MediaLibraryItem {
  const profile = inferProfile(input);
  const docType = normalizeDocType(input.docType);
  const statusTone = inferStatusTone(input.status);
  const actionLabel = input.actionLabel?.trim() || defaultActionLabel(input.source, statusTone);
  const integrationLabel = input.integrationLabel?.trim() || defaultIntegrationLabel(input.source);
  const completedAt = input.completedAt ?? null;
  const updatedAt = input.updatedAt ?? null;

  return {
    id: input.id,
    source: input.source,
    fileName: input.fileName?.trim() || "Documento senza nome",
    docType,
    docSubtype: input.docSubtype ?? null,
    status: input.status ?? "ready",
    statusTone,
    createdAt: input.createdAt ?? null,
    fileSize: input.fileSize ?? null,
    mimeType: input.mimeType ?? null,
    storageBucket: input.storageBucket ?? null,
    storagePath: input.storagePath ?? null,
    externalUrl: input.externalUrl ?? null,
    confidence: input.confidence ?? null,
    category: profile.category,
    securityLevel: profile.securityLevel,
    areaLabel: profile.areaLabel,
    linkedEntityLabel: input.linkedEntityLabel ?? null,
    linkedEntityTable: input.linkedEntityTable ?? null,
    linkedEntityId: input.linkedEntityId ?? null,
    actorId: input.actorId ?? null,
    actorLabel: input.actorLabel ?? null,
    actionLabel,
    integrationLabel,
    updatedAt,
    completedAt,
    lastActivityAt: completedAt ?? updatedAt ?? input.createdAt ?? null,
    metadataFacts: input.metadataFacts?.filter(Boolean) ?? [],
    timeline: buildTimeline(input, statusTone, actionLabel, integrationLabel),
    errorMessage: input.errorMessage ?? null,
    ...(input.folderId ? { folderId: input.folderId } : {}),
  };
}

export function canAccessMediaLibrary(permissions: MediaLibraryPermissions): boolean {
  return Boolean(
    permissions.isAdmin ||
      permissions.canViewOrders ||
      permissions.canViewTickets ||
      permissions.canViewCustomers ||
      permissions.canViewBilling ||
      permissions.canViewPrimaNota ||
      permissions.canViewTesoreria ||
      permissions.canViewCosts ||
      permissions.canViewMarketing ||
      permissions.canViewMarketingContacts ||
      permissions.canViewMarketingOpportunities ||
      permissions.canViewMarketingReports ||
      permissions.canViewMarketingDashboard ||
      permissions.canViewSettingsCustomization ||
      permissions.canViewRenderAi ||
      permissions.canViewWarehouse ||
      permissions.canViewSicurezzaCantiere ||
      permissions.canViewSubappaltatori ||
      permissions.canViewGiornaleLavori,
  );
}

export function canViewMediaLibraryCategory(
  category: MediaLibraryItem["category"],
  permissions: MediaLibraryPermissions,
): boolean {
  if (permissions.isAdmin) return true;

  switch (category) {
    case "riservati":
      return Boolean(permissions.canViewSettingsCustomization);
    case "finanziamenti":
      return Boolean(
        permissions.canViewBilling ||
          permissions.canViewPrimaNota ||
          permissions.canViewTesoreria ||
          permissions.canViewCosts ||
          permissions.canViewMarketingOpportunities ||
          permissions.canViewSettingsCustomization,
      );
    case "prodotti":
      return Boolean(permissions.canViewMarketing || permissions.canViewMarketingOpportunities || permissions.canViewOrders || permissions.canViewWarehouse || permissions.canViewSettingsCustomization);
    case "computi":
      return Boolean(permissions.canViewMarketing || permissions.canViewMarketingOpportunities || permissions.canViewOrders || permissions.canViewCosts || permissions.canViewSettingsCustomization);
    case "render":
      return Boolean(permissions.canViewMarketing || permissions.canViewRenderAi || permissions.canViewMarketingDashboard || permissions.canViewOrders);
    case "fiscale":
      return Boolean(permissions.canViewBilling || permissions.canViewPrimaNota || permissions.canViewTesoreria || permissions.canViewCosts);
    case "preventivi":
      return Boolean(permissions.canViewMarketing || permissions.canViewMarketingOpportunities || permissions.canViewOrders || permissions.canViewSettingsCustomization);
    case "cantieri":
      return Boolean(
        permissions.canViewOrders ||
          permissions.canViewTickets ||
          permissions.canViewGiornaleLavori ||
          permissions.canViewSicurezzaCantiere ||
          permissions.canViewSubappaltatori,
      );
    case "crm":
      return Boolean(permissions.canViewMarketing || permissions.canViewMarketingContacts || permissions.canViewMarketingOpportunities || permissions.canViewCustomers);
    case "foto_media":
      return Boolean(permissions.canViewMarketing || permissions.canViewRenderAi || permissions.canViewMarketingDashboard || permissions.canViewOrders);
    case "altro":
      return canAccessMediaLibrary(permissions);
  }
}

export function filterMediaLibraryItemsForPermissions(
  items: MediaLibraryItem[],
  permissions: MediaLibraryPermissions,
): MediaLibraryItem[] {
  if (!canAccessMediaLibrary(permissions)) return [];
  return items.filter((item) => canViewMediaLibraryCategory(item.category, permissions));
}

export function mediaLibraryItemMatchesTab(item: MediaLibraryItem, tab: MediaLibraryView): boolean {
  if (tab === "tutti") return true;
  if (tab === "inbox_ai") return item.source === "ai_analysis";
  if (tab === "cantieri" && item.source === "site_photo") return true;
  if (tab === "da_classificare") {
    if (item.source === "drive_archive") return false;
    return (
      item.statusTone === "warning" ||
      item.statusTone === "processing" ||
      item.statusTone === "error" ||
      item.category === "altro" ||
      ((item.source === "ai_analysis" || item.source === "computo") && !item.linkedEntityLabel)
    );
  }
  if (tab === "collegati") return Boolean(item.linkedEntityLabel);
  return item.category === tab;
}

function buildSearchText(item: MediaLibraryItem): string {
  return [
    item.fileName,
    item.docType,
    item.docSubtype,
    item.areaLabel,
    item.category,
    item.linkedEntityLabel,
    item.linkedEntityTable,
    item.linkedEntityId,
    item.actorLabel,
    item.actorId,
    item.integrationLabel,
    item.actionLabel,
    item.storageBucket,
    item.storagePath,
    item.externalUrl,
    ...item.metadataFacts,
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
}

function normalizzaRicercaDrive(testo: string) {
  return testo.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ");
}

export function raggruppaFileDrive(items: MediaLibraryItem[], corrisponde?: (item: MediaLibraryItem) => boolean): MediaLibraryItem[] {
  const gruppi = new Map<string, MediaLibraryItem[]>();
  for (const item of items) {
    const chiave = chiaveDrive(item);
    const gruppo = gruppi.get(chiave);
    if (gruppo) gruppo.push(item);
    else gruppi.set(chiave, [item]);
  }
  return [...gruppi.values()].filter(gruppo => !corrisponde || gruppo.some(corrisponde)).map(gruppo => {
    if (gruppo.length === 1) return gruppo[0];
    const principale = gruppo.find(item => item.linkedEntityId) ?? gruppo.find(item => item.source !== "ai_analysis") ?? gruppo[0];
    const eventi = new Map(gruppo.flatMap(item => item.timeline).map(e => [JSON.stringify(e), e]));
    return {
      ...principale,
      lastActivityAt: gruppo[0].lastActivityAt,
      origins: [...new Set(gruppo.map(item => item.integrationLabel))],
      timeline: [...eventi.values()].sort((a, b) => (a.at ?? "").localeCompare(b.at ?? "")),
    };
  });
}

export function mediaLibraryItemMatchesSearch(item: MediaLibraryItem, query: string): boolean {
  const tokens = normalizzaRicercaDrive(query).split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  const testo = normalizzaRicercaDrive(buildSearchText(item));
  return tokens.every(token => testo.includes(token));
}

export function buildDefaultFolderMatchQuery(name: string): string {
  const normalized = name.trim().toLowerCase();
  if (!normalized) return "";
  if (normalized.includes("prodott") || normalized.includes("schede")) {
    return "scheda prodotto, scheda tecnica, catalogo, certificazione prodotto, listino";
  }
  if (normalized.includes("finanzi") || normalized.includes("leasing") || normalized.includes("noleggio")) {
    return "finanziamento, finanziaria, tabella finanziamento, leasing, noleggio operativo";
  }
  if (normalized.includes("comput")) {
    return "computo metrico, cme, computo_uploads";
  }
  if (normalized.includes("render") || normalized.includes("immagin")) {
    return "render, render ai, immagine render";
  }
  return name.trim();
}

export function createMediaLibraryFolderSlug(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);

  return `${base || "cartella"}-${Date.now().toString(36)}`;
}

export function mediaLibraryItemMatchesCustomFolder(
  item: MediaLibraryItem,
  folder: MediaLibraryCustomFolderRule,
): boolean {
  const rawQuery = (folder.matchQuery ?? "").trim();
  if (!rawQuery) return false;
  const tokens = rawQuery
    .split(/[,\n;|]+/)
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);

  if (tokens.length === 0) return false;
  const searchText = buildSearchText(item);
  return tokens.some((token) => searchText.includes(token));
}

export function combineMediaLibrarySourceBatches(batches: MediaLibrarySourceBatch[]): MediaLibraryLoadResult {
  const warnings = batches
    .filter((batch) => Boolean(batch.errorMessage))
    .map((batch) => `${batch.label}: ${batch.errorMessage}`);

  const items = batches
    .flatMap((batch) => batch.items)
    .sort((a, b) => {
      const da = a.lastActivityAt ? new Date(a.lastActivityAt).getTime() : 0;
      const db = b.lastActivityAt ? new Date(b.lastActivityAt).getTime() : 0;
      return db - da;
    });

  return { items, warnings };
}

export function resolveMediaLibraryOpenTarget(item: MediaLibraryItem): MediaLibraryOpenTarget {
  if (item.storageBucket && item.storagePath) {
    return { kind: "storage", storageBucket: item.storageBucket, storagePath: item.storagePath };
  }
  if (item.externalUrl) {
    return { kind: "external", url: item.externalUrl };
  }
  return { kind: "missing" };
}

export function buildMediaLibraryIntegrationCoverage(items: MediaLibraryItem[]): MediaLibraryIntegrationCoverage[] {
  return INTEGRATION_REGISTRY.map((source) => {
    const count = items.filter((item) => source.sources.includes(item.source)).length;
    return {
      ...source,
      count,
      state: count > 0 ? "connected" : "missing",
    };
  });
}

export function pickMediaLibraryDetailItem(items: MediaLibraryItem[], selectedId: string | null): MediaLibraryItem | null {
  return items.find((item) => item.id === selectedId) ?? items[0] ?? null;
}

export function summarizeMediaLibraryItems(items: MediaLibraryItem[]): MediaLibrarySummary {
  return {
    total: items.length,
    aiInbox: items.filter((item) => item.source === "ai_analysis").length,
    reviewRequired: items.filter((item) => item.statusTone === "warning").length,
    processing: items.filter((item) => item.statusTone === "processing").length,
    linked: items.filter((item) => Boolean(item.linkedEntityLabel)).length,
    reserved: items.filter((item) => item.securityLevel === "confidential").length,
    errors: items.filter((item) => item.statusTone === "error").length,
  };
}

const formatoDataDrive = new Intl.DateTimeFormat("sv-SE", {timeZone:"Europe/Rome"});
export function dataDrive(iso:string|null) {
  if (!iso || !Number.isFinite(Date.parse(iso))) return "";
  return iso.length===10 ? iso : formatoDataDrive.format(new Date(iso));
}

export function nomeBreveDrive(nome:string) {
  return nome.replace(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}[-_](?=.+)/i,"");
}

export function formatoDrive(item: Pick<MediaLibraryItem,"fileName"|"mimeType"|"storagePath">) {
  const mime=(item.mimeType??"").toLowerCase().split(";")[0];
  const nome=item.fileName + " " + (item.storagePath??"").split("/").pop();
  if (mime.startsWith("image/") || /\.(jpe?g|png|gif|webp|heic|heif|avif|bmp|tiff?)(?= |$)/i.test(nome)) return "Immagini";
  if (mime==="application/pdf" || /\.pdf(?= |$)/i.test(nome)) return "PDF";
  if (mime.startsWith("video/") || /\.(mp4|mov|webm|m4v|avi)(?= |$)/i.test(nome)) return "Video";
  if (mime.startsWith("audio/") || /\.(mp3|wav|m4a|ogg|aac)(?= |$)/i.test(nome)) return "Audio";
  if (/\.(xlsx?|csv|docx?|pptx?|odt|ods)(?= |$)/i.test(nome) || /officedocument|msword|excel|csv/.test(mime)) return "Office";
  return "Altro";
}

const confrontaNomi=new Intl.Collator("it",{numeric:true,sensitivity:"base"});
export function ordinaDrive(righe:MediaLibraryItem[],ordine:string) {
  const tempo=(r:MediaLibraryItem)=>Date.parse(r.lastActivityAt??"");
  return [...righe].sort((a,b)=>{
    if (ordine==="nome") return confrontaNomi.compare(nomeBreveDrive(a.fileName),nomeBreveDrive(b.fileName));
    if (ordine==="peso") return (b.fileSize??-1)-(a.fileSize??-1);
    const x=tempo(a), y=tempo(b);
    if (!Number.isFinite(x)||!Number.isFinite(y)) return Number(Number.isFinite(y))-Number(Number.isFinite(x));
    return ordine==="vecchi"?x-y:y-x;
  });
}


function chiaveDrive(item:MediaLibraryItem) {
  return item.storageBucket && item.storagePath ? JSON.stringify([item.storageBucket,item.storagePath]) : item.id;
}

export function contaFileDrive(items:MediaLibraryItem[], include?:(item:MediaLibraryItem)=>boolean) {
  const chiavi = new Set<string>();
  for (const item of items) if (!include || include(item)) chiavi.add(chiaveDrive(item));
  return chiavi.size;
}

// Le fonti possono cambiare mentre scorriamo le pagine. La stessa riga va mostrata una sola volta.
export function unisciPagineDrive(prima:MediaLibraryItem[], altre:MediaLibraryItem[]) {
  const perId=new Map(prima.map(item=>[item.id,item]));
  for(const item of altre) perId.set(item.id,item);
  return ordinaDrive([...perId.values()],"recenti");
}

// Un indice per vista, creato solo alla prima ricerca. Ogni origine rimane ricercabile.
export function creaRicercaDrive(items:MediaLibraryItem[], formato:string, ordine:string) {
  const gruppi=raggruppaFileDrive(items);
  const elenco=ordinaDrive(formato ? gruppi.filter(item=>formatoDrive(item)===formato) : gruppi,ordine);
  let indice: string[][] | undefined;
  let precedente = "";
  let corrispondenze: number[] = [];
  return (query:string)=>{
    const testoNormalizzato=normalizzaRicercaDrive(query).trim();
    const parole=testoNormalizzato.split(/\s+/).filter(Boolean);
    if(!parole.length) return elenco;
    if(!indice) {
      const testi=new Map<string,string[]>();
      for(const item of items) {
        const chiave=chiaveDrive(item);
        const gruppo=testi.get(chiave)??[];
        gruppo.push(normalizzaRicercaDrive(buildSearchText(item)));
        testi.set(chiave,gruppo);
      }
      indice=elenco.map(r=>testi.get(chiaveDrive(r))??[]);
    }
    const righe=indice;
    const verifica=(i:number)=>righe[i].some(testo=>parole.every(p=>testo.includes(p)));
    if (precedente && testoNormalizzato.startsWith(precedente)) {
      corrispondenze=corrispondenze.filter(verifica);
    } else {
      corrispondenze=[];
      for(let i=0;i<righe.length;i++) if(verifica(i)) corrispondenze.push(i);
    }
    precedente=testoNormalizzato;
    return corrispondenze.map(i=>elenco[i]);
  };
}

export function possibiliCopieDrive(items: MediaLibraryItem[]) {
  const gruppi = new Map<string, MediaLibraryItem[]>();
  for (const item of items) {
    if (!item.fileSize || !item.fileName.trim()) continue;
    const k = item.fileSize + "/" + item.fileName.trim().normalize("NFC").toLowerCase();
    const gruppo = gruppi.get(k) ?? [];
    gruppo.push(item);
    gruppi.set(k, gruppo);
  }
  return [...gruppi.values()].filter(g=>g.length>1).flat();
}

export function riepilogoSpazioDrive(items: MediaLibraryItem[]) {
  const formati = new Map<string, number>();
  let totale = 0, ignoti = 0;
  for (const item of items) {
    if (item.fileSize == null || item.fileSize < 0) { ignoti++; continue; }
    const tipo = formatoDrive(item);
    formati.set(tipo, (formati.get(tipo) ?? 0) + item.fileSize);
    totale += item.fileSize;
  }
  return { totale, ignoti, gruppi: [...formati].sort((a,b)=>b[1]-a[1]) };
}
