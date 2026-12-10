import { dailyHoursDraftError, dailyHoursNumber, type DailyHoursDraft, type DailyHoursLine } from "./dailyHours";
import type { DailyHoursController, DailyHoursSaved, DailyHoursSaveInput } from "@/hooks/useDailyHours";

export interface RegistroBatchRow extends DailyHoursDraft {
  requestId: string;
  source?: DailyHoursLine;
}

export type RegistroBatchOutcome = { result: DailyHoursSaved } | { error: string };
export type RegistroBatchResults = Record<string, RegistroBatchOutcome>;

export function newRegistroBatchRow(draft: DailyHoursDraft): RegistroBatchRow {
  return { ...draft, requestId: crypto.randomUUID() };
}

export function registroRowFromLine(line: DailyHoursLine): RegistroBatchRow {
  return {
    ...newRegistroBatchRow({
      day: line.day, employeeId: line.employeeId, orderId: line.orderId, ordinary: String(line.ordinaryHours ?? line.hours),
      overtime: String(line.overtimeHours ?? 0), activity: line.activity ?? "", hourType: line.hourType ?? undefined, note: line.note ?? "",
    }),
    source: line,
  };
}

export function registroDays(start: string, end: string, today: string, weekdaysOnly: boolean) {
  const valid = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value))
    && new Date(value).toISOString().slice(0, 10) === value;
  if (!valid(start) || !valid(end) || end < start || end > today) return [];
  const first = Date.parse(start), last = Date.parse(end), day = 86_400_000;
  if ((last - first) / day >= 31) return [];
  return Array.from({ length: (last - first) / day + 1 }, (_, index) => new Date(first + index * day))
    .filter(date => !weekdaysOnly || (date.getUTCDay() !== 0 && date.getUTCDay() !== 6))
    .map(date => date.toISOString().slice(0, 10));
}

export function registroRowParameters(row: RegistroBatchRow): DailyHoursSaveInput {
  return {
    requestId: row.requestId, employeeId: row.employeeId, orderId: row.orderId, day: row.day,
    hours: dailyHoursNumber(row.ordinary), overtime: dailyHoursNumber(row.overtime),
    activity: row.activity, hourType: row.hourType, note: row.note, teamId: row.teamId,
  };
}

export function registroBatchError(rows: RegistroBatchRow[], today: string, reason: string): string | null {
  if (!rows.length) return "Aggiungi almeno una riga.";
  if (rows.some(row => row.source) && !reason.trim()) return "Scrivi il motivo della rettifica.";
  const targets = new Set<string>();
  for (const [index, row] of rows.entries()) {
    const invalid = dailyHoursDraftError(row, today);
    if (invalid) return `Riga ${index + 1}. ${invalid}`;
    const target = `${row.employeeId}/${row.day}/${row.orderId}`;
    if (targets.has(target)) return `Riga ${index + 1}. Stessa persona, giornata e commessa già presenti nel gruppo.`;
    targets.add(target);
  }
  return null;
}

export async function executeRegistroBatch(
  rows: RegistroBatchRow[], previous: RegistroBatchResults, reason: string,
  controller: Pick<DailyHoursController, "save" | "correct" | "refresh">,
): Promise<RegistroBatchResults> {
  const results = { ...previous };
  const affected = new Set<string>();
  // Rows may involve the same worker/day. Preserve order and let the database arbitrate cross-row conflicts.
  for (const row of rows) {
    if (results[row.requestId] && "result" in results[row.requestId]) continue;
    const input = registroRowParameters(row);
    affected.add(row.orderId);
    if (row.source) affected.add(row.source.orderId);
    try {
      const result = row.source
        ? await controller.correct({
          ...input, reportId: row.source.reportId, previousOrderId: row.source.orderId, version: row.source.updatedAt, reason,
        }, true)
        : await controller.save(input, true);
      results[row.requestId] = { result };
    } catch (error) {
      results[row.requestId] = { error: error instanceof Error ? error.message : "Operazione non riuscita." };
    }
  }
  // Also refresh after ambiguous failures, since their requests may already be committed.
  if (affected.size) await controller.refresh([...affected]).catch((): void => undefined);
  return results;
}
