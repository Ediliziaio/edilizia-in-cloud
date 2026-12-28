export interface DailyHoursPerson {
  id: string;
  name: string;
  userId?: string | null;
  active?: boolean | null;
  weeklyHours?: number | null;
}
export interface DailyHoursTeam { id: string; name: string; employeeIds: string[] }
export type DailyHoursTeamSnapshot = Pick<DailyHoursTeam, "id" | "name">;
export const DAILY_HOURS_TYPES = {
  notturno: "Notturno",
  festivo: "Festivo",
  trasferta: "Trasferta o viaggio",
  formazione: "Formazione",
  interno: "Attività interna",
} as const;
export type DailyHoursType = keyof typeof DAILY_HOURS_TYPES;

export function assertDailyHoursCompany(data: { company_id?: unknown } | null | undefined, companyId: string): void {
  if (data?.company_id !== companyId) throw new Error("L’azienda attiva è cambiata. Ricarica la pagina prima di consultare le ore.");
}

export interface DailyHoursOrder { id: string; name: string; code?: string | null; description?: string; address?: string | null }
export interface DailyHoursRecord {
  id: string;
  order_id: string;
  data_lavoro: string;
  stato: string;
  updated_at: string;
  ufficio_employee_id: string | null;
  presenze: unknown;
  presenze_registrate: unknown;
  costo_registrato_at: string | null;
  note: string | null;
  user_id?: string | null;
  role_type?: string | null;
  source?: string | null;
  inserito_ufficio?: boolean;
  ore_lavorate?: number | null;
  ore_straordinario?: number | null;
  attivita?: string | null;
  tipologia_ore?: DailyHoursType | null;
  ripartizione_ufficio?: boolean;
  squadra?: DailyHoursTeamSnapshot | null;
  provenienza_documento?: boolean;
  documenti_origine?: string[];
}
interface Presence {
  employee_id?: string;
  subappaltatore_id?: string;
  aggregato_id?: string;
  nome?: string;
  ore?: unknown;
  costo?: unknown;
  costo_mancante?: boolean;
  squadra?: DailyHoursTeamSnapshot | null;
  squadra_nome?: string;
}
export interface DailyHoursLine {
  key: string;
  reportId: string;
  employeeId: string;
  day: string;
  orderId: string;
  hours: number;
  cost: number | null;
  pending: boolean;
  office: boolean;
  updatedAt: string;
  note: string | null;
  activity?: string | null;
  hourType?: DailyHoursType | null;
  ordinaryHours?: number | null;
  overtimeHours?: number | null;
  team?: DailyHoursTeamSnapshot | null;
  teamName?: string | null;
  source?: "office" | "field" | "document";
  documents?: string[];
}
export interface DailyHoursUnassigned {
  key: string;
  reportId: string;
  groupId: string | null;
  orderId: string;
  day: string;
  hours: number;
  count: number;
  pending: boolean;
  updatedAt: string;
  activity: string | null;
  sourceDocument: boolean;
  documents: string[];
  name: string | null;
  memberHours: number[];
}

function positive(value: unknown): number | null {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

/** Uno snapshot per quota/fase è lecito: prima si somma per persona, mai Map(last) × righe. */
function personeUniche(entries: Presence[]): Presence[] {
  if (entries.length < 2) return entries;
  const grouped = new Map<string, Presence>();
  const out: Presence[] = [];
  for (const entry of entries) {
    if (!entry.employee_id || entry.subappaltatore_id) { out.push(entry); continue; }
    const previous = grouped.get(entry.employee_id);
    if (!previous) { const copy = { ...entry }; grouped.set(entry.employee_id, copy); out.push(copy); continue; }
    const orePrima = positive(previous.ore), oreNuove = positive(entry.ore);
    const costoPrima = positive(previous.costo), costoNuovo = positive(entry.costo);
    previous.ore = orePrima == null || oreNuove == null ? null : (Math.round(orePrima * 1e6) + Math.round(oreNuove * 1e6)) / 1e6;
    previous.costo = costoPrima == null || costoNuovo == null ? null : (Math.round(costoPrima * 100) + Math.round(costoNuovo * 100)) / 100;
    previous.costo_mancante ||= entry.costo_mancante;
  }
  return out;
}

/** Riconcilia le pagine sovrapposte prima di filtrare gli stati, incluse le revoche. */
export function ultimeVersioniRapportini<T extends { id: string; updated_at: string }>(records: readonly T[]) {
  const versioni = new Map<string, T>();
  for (const record of records) {
    const precedente = versioni.get(record.id);
    if (!precedente || Date.parse(record.updated_at) > Date.parse(precedente.updated_at)) {
      versioni.set(record.id, record);
    }
  }
  return versioni.values();
}

export function dailyHoursRegister(records: DailyHoursRecord[], people: DailyHoursPerson[] = [], showCosts = true) {
  const peopleByUser = new Map<string, DailyHoursPerson[]>();
  for (const person of people) {
    if (person.userId) peopleByUser.set(person.userId, [...(peopleByUser.get(person.userId) ?? []), person]);
  }
  const lines: DailyHoursLine[] = [];
  const unresolved = new Map<string, DailyHoursUnassigned>();
  for (const r of ultimeVersioniRapportini(records)) {
    if (!["approvato", "inviato"].includes(r.stato)) continue;
    const pending = r.stato !== "approvato" || !r.costo_registrato_at;
    const base = { reportId: r.id, day: r.data_lavoro.slice(0, 10), orderId: r.order_id, pending, updatedAt: r.updated_at, activity: r.attivita ?? null };
    const declared: Presence[] = personeUniche(Array.isArray(r.presenze) ? r.presenze.filter(Boolean) : []);
    const snapshots: Presence[] = personeUniche(!pending && Array.isArray(r.presenze_registrate) ? r.presenze_registrate.filter(Boolean) : []);
    const confirmed = new Map(snapshots.filter(p => p.employee_id).map(p => [p.employee_id, p]));
    const ordinary = Number(r.ore_lavorate ?? 0);
    const overtime = Number(r.ore_straordinario ?? 0);
    const matches = r.user_id && r.role_type !== "subcontractor" ? peopleByUser.get(r.user_id) : undefined;
    const author = matches?.length === 1 ? matches[0] : undefined;
    const personalReport = declared.length === 0;
    const entries = personalReport
      ? (snapshots.length ? snapshots : [{ employee_id: author?.id, ore: ordinary + overtime }])
      : [...declared, ...snapshots.filter(p => !declared.some(d => d.employee_id && d.employee_id === p.employee_id))];

    entries.forEach((p, index) => {
      const snapshot = confirmed.get(p.employee_id);
      const hours = positive(snapshot?.ore ?? p.ore);
      if (hours == null || p.subappaltatore_id || (personalReport && r.role_type === "subcontractor")) return;

      if (p.employee_id) {
        const hasSplit = personalReport || r.ripartizione_ufficio === true || !!r.ufficio_employee_id;
        const splitMatches = hasSplit && ordinary >= 0 && overtime >= 0 && Math.round((ordinary + overtime) * 100) === Math.round(hours * 100);
        lines.push({
          ...base, key: `${r.id}-${index}`, employeeId: p.employee_id, hours, cost: !showCosts || snapshot?.costo_mancante ? null : positive(snapshot?.costo),
          note: r.note, office: !!r.ufficio_employee_id && entries.length === 1 && p.employee_id === r.ufficio_employee_id,
          ordinaryHours: splitMatches ? ordinary : null, overtimeHours: splitMatches ? overtime : null,
          team: p.squadra ?? r.squadra ?? null, teamName: p.squadra_nome ?? null,
          documents: r.documenti_origine, hourType: r.tipologia_ore ?? null,
          source: r.documenti_origine?.length ? "document" : r.inserito_ufficio || r.ufficio_employee_id ? "office" : "field",
        });
        return;
      }

      const aggregated = typeof p.aggregato_id === "string" && !!p.aggregato_id;
      const groupId = aggregated ? p.aggregato_id! : !personalReport && p.nome?.trim() ? `nome:${index + 1}` : null;
      const key = `${r.id}-${groupId ?? index}`;
      const entry = unresolved.get(key) ?? {
        ...base, key, groupId, pending: r.stato === "inviato", hours: 0, count: 0, memberHours: [],
        sourceDocument: !!r.provenienza_documento || !!r.documenti_origine?.length, documents: r.documenti_origine ?? [], name: aggregated ? null : p.nome ?? null,
      };
      entry.hours = (Math.round(entry.hours * 100) + Math.round(hours * 100)) / 100;
      entry.count++;
      entry.memberHours.push(hours);
      unresolved.set(key, entry);
    });
  }
  return { lines, unassigned: [...unresolved.values()] };
}

export function dailyHoursLines(records: DailyHoursRecord[]): DailyHoursLine[] {
  return dailyHoursRegister(records).lines;
}

export function dailyHoursError(day: string, hours: string, employeeId: string, orderId: string, today: string): string | null {
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day) || day > today || Number.isNaN(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day) {
    return "Scegli una data valida, non futura.";
  }
  if (!employeeId || !orderId) return "Seleziona dipendente e cantiere.";
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(hours.trim())) return "Inserisci le ore, anche con la virgola (es. 7,5).";
  const n = Number(hours.replace(",", "."));
  return n > 0 && n <= 24 ? null : "Le ore devono essere maggiori di zero e non superare 24.";
}

export interface DailyHoursDraft {
  orderId: string;
  employeeId: string;
  day: string;
  ordinary: string;
  overtime: string;
  activity: string;
  hourType?: DailyHoursType;
  note: string;
  teamId?: string;
}
export function dailyHoursDraftError(draft: DailyHoursDraft, today: string): string | null {
  if (![draft.ordinary, draft.overtime].every(value => !value.trim() || /^\d+(?:[.,]\d{1,2})?$/.test(value.trim()))) {
    return "Inserisci le ore ordinarie e straordinarie con al massimo due decimali.";
  }
  return dailyHoursError(draft.day, String((Math.round(dailyHoursNumber(draft.ordinary) * 100) + Math.round(dailyHoursNumber(draft.overtime) * 100)) / 100), draft.employeeId, draft.orderId, today);
}
export function dailyHoursNumber(value: string) { return Number(value.replace(",", ".")); }
