export interface AssegnazioneOreFase {
  id?: string;
  source: string;
  employee_id: string | null;
  hours: number | string | null;
  planned_hours?: number | string | null;
}
export interface PianoOreFase {
  ore: number;
  orePerPersona: ReadonlyMap<string, number>;
}
const microOre = (value: unknown): number | null => {
  if (value == null || value === "" || (typeof value !== "number" && typeof value !== "string")) return null;
  if (typeof value === "string" && !/^\d+(?:\.\d+)?$/.test(value.trim())) return null;
  const n = Number(value), micro = Math.round(n * 1_000_000);
  return Number.isFinite(n) && n >= 0 && Number.isSafeInteger(micro) ? micro : null;
};

/** Il piano salvato assorbe la stessa persona: resta solo il residuo della stima precedente. */
export function confrontoOreFase(rows: readonly AssegnazioneOreFase[], piano?: PianoOreFase | null) {
  const invalidPlan = piano != null && microOre(piano.ore) == null;
  let actual = 0, knownPlan = microOre(piano?.ore) ?? 0;
  let actualUnknown = false, missingBudgets = 0, hasBudget = microOre(piano?.ore) != null;
  const seen = new Set<string>();
  const byPerson = new Map<string, { planned: number; unknown: boolean; hasValue: boolean }>();
  for (const row of rows) {
    if (row.source !== "employee" || (row.id && seen.has(row.id))) continue;
    if (row.id) seen.add(row.id);
    const hours = microOre(row.hours);
    if (hours == null) actualUnknown = true;
    else actual += hours;
    const key = row.employee_id ?? `senza-persona:${row.id ?? seen.size}`;
    const entry = byPerson.get(key) ?? { planned: 0, unknown: false, hasValue: false };
    const planned = microOre(row.planned_hours);
    if (planned == null) entry.unknown = true;
    else { entry.planned += planned; entry.hasValue = true; }
    byPerson.set(key, entry);
  }
  for (const [person, entry] of byPerson) {
    const detailed = invalidPlan ? null : microOre(piano?.orePerPersona.get(person));
    if (detailed != null) {
      knownPlan += Math.max(0, entry.planned - detailed);
      hasBudget = true;
    } else {
      knownPlan += entry.planned;
      if (entry.unknown) missingBudgets++;
      hasBudget ||= entry.hasValue;
    }
  }
  const overflow = !Number.isSafeInteger(actual) || !Number.isSafeInteger(knownPlan);
  const actualHours = actualUnknown || overflow ? null : actual / 1_000_000;
  const plannedHours = invalidPlan || !hasBudget || missingBudgets > 0 || overflow ? null : knownPlan / 1_000_000;
  const deltaHours = actualHours == null || plannedHours == null ? null : (actual - knownPlan) / 1_000_000;
  return { actualHours, plannedHours, knownPlannedHours: overflow ? null : knownPlan / 1_000_000,
    missingBudgets, deltaHours, overBudget: deltaHours != null && deltaHours > 0 };
}
