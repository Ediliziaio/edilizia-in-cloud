import {
  avanzamentoDaSottofasi,
  percentualeDaQuantita,
} from "@/lib/orders/sottofasi";

export type Role =
  | "Titolare"
  | "Ufficio"
  | "Commerciale"
  | "Capocantiere"
  | "Operaio";
export type Capability =
  | "sites"
  | "plan"
  | "progress"
  | "reports"
  | "costs"
  | "finance"
  | "invoices"
  | "sales"
  | "clients";
export type Access = Record<Capability, boolean>;
export const demoAccess = (role: Role): Access => ({
  sites: role !== "Commerciale",
  plan: ["Titolare", "Ufficio", "Capocantiere"].includes(role),
  progress: role !== "Commerciale",
  reports: role !== "Commerciale",
  costs: ["Titolare", "Ufficio"].includes(role),
  finance: role === "Titolare",
  invoices: ["Titolare", "Ufficio"].includes(role),
  sales: ["Titolare", "Commerciale"].includes(role),
  clients: ["Titolare", "Ufficio", "Commerciale"].includes(role),
});
export interface Site {
  id: string;
  name: string;
  address: string;
  client: string;
  contact: string;
  phone: string;
  status: string;
  next: string;
  instructions: string;
  budget: number;
  validatedSal: number;
  invoiced: number;
  received: number;
  progress?: number | null;
}
export interface Stage {
  id: string;
  siteId: string;
  parentId: string | null;
  name: string;
  start: string;
  end: string;
  responsible: string;
  planned: number | null;
  done: number;
  unit: string;
  weight: number;
  price: number;
  percent: number;
  origin: string;
  blocked: string;
  version: number;
}
export interface Photo {
  name: string;
  url: string;
}
export interface Report {
  id: string;
  siteId: string;
  stageId: string;
  date: string;
  operator: string;
  people: number;
  hours: number;
  description: string;
  quantity: number | null;
  photos: Photo[];
  issue: string;
  version: number;
}
export interface Cost {
  id: string;
  siteId: string;
  stageId: string;
  supplier: string;
  category: string;
  date: string;
  paymentDate: string;
  net: number;
  vat: number;
  note: string;
  attachment?: Photo;
  version: number;
}
export interface Invoice {
  id: string;
  number: string;
  direction: "in" | "out";
  party: string;
  net: number;
  vat: number;
  due: string;
  status: string;
  allocations: { siteId: string; net: number }[];
  costId: string | null;
  version: number;
}
export interface Client {
  id: string;
  name: string;
  phone: string;
  email: string;
}
export interface Opportunity {
  id: string;
  clientId: string;
  title: string;
  value: number;
  status: string;
  responsible: string;
  nextDate: string;
  next: string;
  notes: string;
  version: number;
}
export interface QuoteLine {
  id: string;
  description: string;
  quantity: number;
  unit: string;
  price: number;
}
export interface Quote {
  id: string;
  number: string;
  clientId: string;
  opportunityId: string;
  title: string;
  lines: QuoteLine[];
  discount: number;
  vat: number;
  notes: string;
  status: string;
  version: number;
}
export interface Entry {
  id: string;
  siteId: string;
  stageId: string;
  date: string;
  type: "report" | "progress" | "cost" | "issue" | "document" | "plan";
  title: string;
  detail: string;
  recordId: string;
}
export interface Workspace {
  companyId: string;
  revision: number;
  operations: string[];
  receipts?: Record<string, string>;
  updated: string;
  sites: Site[];
  stages: Stage[];
  reports: Report[];
  costs: Cost[];
  invoices: Invoice[];
  clients: Client[];
  opportunities: Opportunity[];
  quotes: Quote[];
  entries: Entry[];
  accounts: { name: string; balance: number; updated: string }[];
}
export interface Actor {
  role: Role;
  access: Access;
  name: string;
  siteIds?: string[];
}
export type Command = { operationId: string; expectedRevision: number } & (
  | { type: "stage"; value: Stage }
  | {
      type: "progress";
      id: string;
      value: number;
      mode: "total" | "increment";
      reason: string;
      version: number;
    }
  | { type: "report"; value: Report }
  | { type: "cost"; value: Cost }
  | { type: "invoice"; value: Invoice }
  | { type: "opportunity"; value: Opportunity }
  | { type: "quote"; value: Quote }
  | { type: "client"; value: Client }
  | { type: "issue"; siteId: string; stageId: string; text: string }
);
export interface Repository {
  mode: "demo" | "live";
  read(): Promise<Workspace>;
  execute(command: Command, actor: Actor): Promise<Workspace>;
  subscribe?(listener: () => void): () => void;
}
export const uid = () => crypto.randomUUID();
export const money = (n: number) =>
  new Intl.NumberFormat("it-IT", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 2,
  }).format(n);
export const num = (n: number) =>
  new Intl.NumberFormat("it-IT", { maximumFractionDigits: 3 }).format(n);
export const today = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(
    new Date(),
  );
export const round = (n: number) =>
  Math.round((n + Number.EPSILON) * 100) / 100;
export const gross = (net: number, vat: number) =>
  round(net + round((net * vat) / 100));
export function quoteTotals(q: Pick<Quote, "lines" | "discount" | "vat">) {
  const subtotal = round(
    q.lines.reduce((sum, l) => sum + round(l.quantity * l.price), 0),
  );
  const net = round(subtotal * (1 - q.discount / 100));
  return {
    subtotal,
    net,
    tax: round((net * q.vat) / 100),
    total: gross(net, q.vat),
  };
}
export function stageProgress(stage: Stage, stages: Stage[]): number {
  const children = stages.filter((s) => s.parentId === stage.id);
  if (children.length)
    return (
      avanzamentoDaSottofasi(
        children.map((s) => ({
          peso: s.weight,
          fatta: stageProgress(s, stages) >= 100,
          percentuale: stageProgress(s, stages),
        })),
      ) ?? 0
    );
  return stage.planned != null && stage.planned > 0
    ? (percentualeDaQuantita(stage.done, stage.planned) ?? 0)
    : stage.percent;
}
export function siteProgress(siteId: string, stages: Stage[]) {
  const roots = stages.filter((s) => s.siteId === siteId && !s.parentId);
  if (!roots.length) return null;
  const total = roots.reduce((sum, s) => sum + s.weight, 0);
  return Math.round(
    roots.reduce((sum, s) => sum + stageProgress(s, stages) * s.weight, 0) /
      total,
  );
}
/** An invoice linked to a captured cost replaces it in the economic total. */
export function siteCosts(siteId: string, data: Workspace) {
  const linked = new Set(
    data.invoices
      .filter((i) => i.direction === "out")
      .map((i) => i.costId)
      .filter(Boolean),
  );
  return round(
    data.costs
      .filter((c) => c.siteId === siteId && !linked.has(c.id))
      .reduce((n, c) => n + c.net, 0) +
      data.invoices
        .filter((i) => i.direction === "out")
        .flatMap((i) => i.allocations)
        .filter((a) => a.siteId === siteId)
        .reduce((n, a) => n + a.net, 0),
  );
}
const required = (s: string, label: string) => {
  if (!s?.trim()) throw new Error(`${label}: completa il campo.`);
};
const finite = (n: number, min: number, label: string, max = Infinity) => {
  if (!Number.isFinite(n) || n < min || n > max)
    throw new Error(
      `${label}: inserisci un valore tra ${min} e ${max === Infinity ? "il massimo consentito" : max}.`,
    );
};
function versioned<T extends { id: string; version: number }>(
  list: T[],
  value: T,
): T[] {
  const old = list.find((x) => x.id === value.id);
  if (old && old.version !== value.version)
    throw new Error(
      "Questo elemento è cambiato. Ricarica prima di riprovare: la bozza resta disponibile.",
    );
  const next = { ...value, version: (old?.version ?? 0) + 1 };
  return old
    ? list.map((x) => (x.id === value.id ? next : x))
    : [...list, next];
}
export function visibleWorkspace(data: Workspace, actor: Actor): Workspace {
  const sites = actor.access.sites
    ? data.sites.filter((s) => !actor.siteIds || actor.siteIds.includes(s.id))
    : [];
  const ids = new Set(sites.map((s) => s.id));
  return {
    ...data,
    sites,
    stages: data.stages.filter((s) => ids.has(s.siteId)),
    reports: actor.access.reports
      ? data.reports.filter((r) => ids.has(r.siteId))
      : [],
    entries: data.entries.filter(
      (e) => ids.has(e.siteId) && (actor.access.costs || e.type !== "cost"),
    ),
    costs: actor.access.costs
      ? data.costs.filter((c) => ids.has(c.siteId))
      : [],
    invoices: actor.access.invoices ? data.invoices : [],
    accounts: actor.access.finance ? data.accounts : [],
    clients: actor.access.clients ? data.clients : [],
    opportunities: actor.access.sales ? data.opportunities : [],
    quotes: actor.access.sales ? data.quotes : [],
  };
}
/** Pure transactional demo domain. The live repository never invokes this reducer. */
export function applyCommand(
  source: Workspace,
  command: Command,
  actor: Actor,
): Workspace {
  const fingerprint = commandFingerprint(command);
  if (source.operations.includes(command.operationId)) {
    if (source.receipts?.[command.operationId] !== fingerprint)
      throw new Error(
        "Questo invio è già registrato con dati diversi. Conserva la bozza come una nuova registrazione.",
      );
    return source;
  }
  if (source.revision !== command.expectedRevision)
    throw new Error(
      "I dati sono cambiati in un’altra scheda. Ricarica: gli inserimenti restano nella bozza.",
    );
  const cap: Record<Command["type"], Capability> = {
    stage: "plan",
    progress: "progress",
    report: "reports",
    cost: "costs",
    invoice: "invoices",
    opportunity: "sales",
    quote: "sales",
    client: "clients",
    issue: "reports",
  };
  if (!actor.access[cap[command.type]])
    throw new Error("Non hai il permesso per questa operazione.");
  const d = structuredClone(source);
  const now = new Date().toISOString();
  const siteAllowed = (id: string) => {
    if (
      !d.sites.some((s) => s.id === id) ||
      (actor.siteIds && !actor.siteIds.includes(id))
    )
      throw new Error("Cantiere non disponibile per il tuo utente.");
  };
  const event = (
    siteId: string,
    stageId: string,
    type: Entry["type"],
    title: string,
    detail: string,
    recordId: string,
  ) =>
    d.entries.unshift({
      id: command.operationId + ":" + type,
      siteId,
      stageId,
      type,
      title,
      detail,
      recordId,
      date: now,
    });
  const setProgress = (
    id: string,
    value: number,
    mode: "total" | "increment",
    reason: string,
    version: number,
  ) => {
    const s = d.stages.find((s) => s.id === id);
    if (!s) throw new Error("Lavorazione non disponibile.");
    siteAllowed(s.siteId);
    if (d.stages.some((x) => x.parentId === s.id))
      throw new Error(
        "Aggiorna le sottofasi: la fase si calcola automaticamente.",
      );
    if (s.blocked) throw new Error(`Lavorazione bloccata: ${s.blocked}`);
    if (s.version !== version)
      throw new Error("La quantità è cambiata. Ricarica e verifica il totale.");
    const max = s.planned ?? 100,
      before = s.planned == null ? s.percent : s.done;
    const after = mode === "increment" ? before + value : value;
    finite(value, 0, "Quantità", max);
    finite(after, 0, "Totale eseguito", max);
    if (after < before) required(reason, "Motivo della correzione");
    if (s.planned == null) s.percent = after;
    else s.done = after;
    s.version++;
    event(
      s.siteId,
      s.id,
      "progress",
      `Avanzamento · ${s.name}`,
      `${num(before)} → ${num(after)} ${s.unit || "%"} · ${reason || actor.name}`,
      s.id,
    );
  };
  switch (command.type) {
    case "stage": {
      const s = command.value;
      siteAllowed(s.siteId);
      required(s.name, "Nome");
      finite(s.weight, 1, "Peso");
      finite(s.price, 0, "Prezzo");
      if (s.planned != null) finite(s.planned, 0.001, "Quantità prevista");
      if (s.start && s.end && s.end < s.start)
        throw new Error("La fine deve seguire l’inizio.");
      if (
        s.parentId &&
        !d.stages.some(
          (p) => p.id === s.parentId && p.siteId === s.siteId && !p.parentId,
        )
      )
        throw new Error("Fase principale non valida.");
      const old = d.stages.find((x) => x.id === s.id);
      if (old && (old.siteId !== s.siteId || old.parentId !== s.parentId))
        throw new Error("Non puoi spostare una lavorazione esistente.");
      if (s.planned != null && s.done > s.planned)
        throw new Error("Il previsto non può essere inferiore all’eseguito.");
      d.stages = versioned(d.stages, s);
      event(
        s.siteId,
        s.id,
        "plan",
        old ? "Lavorazione aggiornata" : "Lavorazione creata",
        s.name,
        s.id,
      );
      break;
    }
    case "progress":
      setProgress(
        command.id,
        command.value,
        command.mode,
        command.reason,
        command.version,
      );
      break;
    case "report": {
      const r = command.value;
      siteAllowed(r.siteId);
      required(r.description, "Attività");
      required(r.operator, "Operatore");
      required(r.date, "Data");
      if (r.date > today())
        throw new Error("Il rapportino non può avere una data futura.");
      finite(r.hours, 0, "Durata", 24);
      finite(r.people, 1, "Persone", 100);
      if (!Number.isInteger(r.people))
        throw new Error("Il numero di persone deve essere intero.");
      const s = d.stages.find(
        (s) => s.id === r.stageId && s.siteId === r.siteId,
      );
      if (r.stageId && !s)
        throw new Error("La lavorazione non appartiene al cantiere.");
      if (d.reports.some((x) => x.id === r.id))
        throw new Error("Rapportino già registrato.");
      if (r.quantity != null) {
        if (!s) throw new Error("Seleziona una lavorazione per la quantità.");
        setProgress(
          s.id,
          r.quantity,
          "increment",
          "Dal rapportino " + r.id,
          s.version,
        );
      }
      d.reports = versioned(d.reports, r);
      event(
        r.siteId,
        r.stageId,
        "report",
        "Rapportino · " + r.operator,
        `${num(r.hours * r.people)} ore uomo · ${r.description}`,
        r.id,
      );
      break;
    }
    case "cost": {
      const c = command.value;
      siteAllowed(c.siteId);
      required(c.supplier, "Fornitore");
      required(c.date, "Data");
      finite(c.net, 0.01, "Imponibile");
      finite(c.vat, 0, "IVA", 100);
      if (
        c.stageId &&
        !d.stages.some((s) => s.id === c.stageId && s.siteId === c.siteId)
      )
        throw new Error("Lavorazione non valida.");
      if (d.invoices.some((i) => i.costId === c.id))
        throw new Error(
          "Questo costo è già collegato a una fattura: modifica l’associazione dalla fattura.",
        );
      d.costs = versioned(d.costs, c);
      event(
        c.siteId,
        c.stageId,
        "cost",
        "Costo · " + c.supplier,
        money(c.net) + " netto",
        c.id,
      );
      break;
    }
    case "invoice": {
      const i = command.value,
        original = d.invoices.find((x) => x.id === i.id);
      if (!original) throw new Error("Fattura non disponibile.");
      if (i.allocations.length === 0)
        throw new Error("Associa almeno un cantiere.");
      const seen = new Set<string>();
      for (const a of i.allocations) {
        siteAllowed(a.siteId);
        finite(a.net, 0.01, "Ripartizione");
        if (seen.has(a.siteId))
          throw new Error("Cantiere ripetuto nella ripartizione.");
        seen.add(a.siteId);
      }
      if (
        Math.abs(round(i.allocations.reduce((n, a) => n + a.net, 0)) - i.net) >
        0.001
      )
        throw new Error(
          "Le ripartizioni devono coincidere con l’imponibile della fattura.",
        );
      if (i.costId) {
        const c = d.costs.find((c) => c.id === i.costId);
        if (
          i.direction !== "out" ||
          !c ||
          c.net !== i.net ||
          c.vat !== i.vat ||
          i.allocations.length !== 1 ||
          i.allocations[0].siteId !== c.siteId
        )
          throw new Error(
            "Per collegare il costo devono coincidere cantiere, imponibile e IVA.",
          );
        if (d.invoices.some((x) => x.id !== i.id && x.costId === i.costId))
          throw new Error("Costo già collegato a un’altra fattura.");
      }
      d.invoices = versioned(d.invoices, {
        ...original,
        allocations: i.allocations,
        costId: i.costId,
      });
      break;
    }
    case "client": {
      const c = command.value;
      required(c.name, "Cliente");
      if (d.clients.some((x) => x.id === c.id))
        throw new Error("Cliente già esistente.");
      d.clients.push(c);
      break;
    }
    case "opportunity": {
      const o = command.value;
      required(o.title, "Oggetto");
      required(o.next, "Prossima azione");
      finite(o.value, 0, "Valore");
      if (!d.clients.some((c) => c.id === o.clientId))
        throw new Error("Scegli un cliente.");
      if (
        !["Nuova", "Sopralluogo", "Offerta", "Vinta", "Persa"].includes(
          o.status,
        )
      )
        throw new Error("Stato non valido.");
      d.opportunities = versioned(d.opportunities, o);
      break;
    }
    case "quote": {
      const q = command.value;
      required(q.title, "Oggetto");
      if (!d.clients.some((c) => c.id === q.clientId))
        throw new Error("Scegli un cliente.");
      if (!q.lines.length) throw new Error("Aggiungi almeno una voce.");
      for (const l of q.lines) {
        required(l.description, "Descrizione voce");
        finite(l.quantity, 0.001, "Quantità");
        finite(l.price, 0, "Prezzo");
      }
      finite(q.discount, 0, "Sconto", 100);
      finite(q.vat, 0, "IVA", 100);
      d.quotes = versioned(d.quotes, q);
      break;
    }
    case "issue":
      siteAllowed(command.siteId);
      required(command.text, "Segnalazione");
      event(
        command.siteId,
        command.stageId,
        "issue",
        "Problema segnalato",
        command.text,
        command.operationId,
      );
      break;
  }
  d.revision++;
  d.operations.push(command.operationId);
  d.receipts = { ...d.receipts, [command.operationId]: fingerprint };
  d.updated = now;
  return d;
}

/** Compact deterministic receipt; revisions do not change a retried request. */
function commandFingerprint(command: Command): string {
  const canonical = (v: unknown): string => {
    if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
    if (v && typeof v === "object")
      return (
        "{" +
        Object.entries(v)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([k, value]) => JSON.stringify(k) + ":" + canonical(value))
          .join(",") +
        "}"
      );
    return JSON.stringify(v) ?? "null";
  };
  const {
    operationId: _operationId,
    expectedRevision: _revision,
    ...payload
  } = command;
  const input = canonical(payload);
  let a = 2166136261,
    b = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    a = Math.imul(a ^ input.charCodeAt(i), 16777619) >>> 0;
    b = Math.imul(b ^ input.charCodeAt(i), 2246822519) >>> 0;
  }
  return a.toString(16) + ":" + b.toString(16) + ":" + input.length;
}
