import { endOfWeek, format, startOfWeek } from "date-fns";
import { timeToMin } from "@/lib/marketingCalendarConstants";
import type { MarketingAppointment } from "@/types/marketingCalendar";

type Entry = Pick<MarketingAppointment, "id" | "appointment_date" | "appointment_time" | "appointment_end_time" | "status" | "assigned_to" | "is_blocked_slot">;
type Period = {start: string; end: string};

export function calendarSummary(rows: Entry[], visible: Period, loaded: Period, duration: number, today = new Date()) {
  const day = format(today, "yyyy-MM-dd");
  const monday = format(startOfWeek(today, {weekStartsOn: 1}), "yyyy-MM-dd");
  const sunday = format(endOfWeek(today, {weekStartsOn: 1}), "yyyy-MM-dd");
  const conflictIds = new Set<string>();
  const pastConflictIds = new Set<string>();
  const groups = new Map<string, {id: string; start: number; end: number}[]>();
  let todayCount = 0, weekCount = 0, unassigned = 0, count = 0;
  for (const row of rows) {
    if (row.is_blocked_slot || row.status === "annullato") continue;
    const date = row.appointment_date;
    if (date === day) todayCount++;
    if (date >= monday && date <= sunday) weekCount++;
    if (date < visible.start || date > visible.end) continue;
    count++;
    if (!row.assigned_to) { unassigned++; continue; }
    if (!row.appointment_time) continue;
    const start = timeToMin(row.appointment_time.slice(0,5));
    const end = row.appointment_end_time ? timeToMin(row.appointment_end_time.slice(0,5)) : start + duration;
    if (!(start >= 0 && end > start)) continue;
    const key = row.assigned_to + "/" + date;
    const slots = groups.get(key) ?? [];
    slots.push({id: row.id, start, end});
    groups.set(key, slots);
  }
  for (const [key, slots] of groups) {
    // Conserva l'intervallo più lungo anche se contiene più appuntamenti brevi.
    slots.sort((a,b) => a.start - b.start);
    let latest = slots[0];
    for (const slot of slots.slice(1)) {
      if (slot.start < latest.end) {
        conflictIds.add(slot.id);
        conflictIds.add(latest.id);
      }
      if (slot.end > latest.end) latest = slot;
    }
    const date = key.slice(-10);
    for (const slot of slots) {
      if (conflictIds.has(slot.id) && (date < day ||
          (date === day && slot.end <= today.getHours() * 60 + today.getMinutes()))) {
        pastConflictIds.add(slot.id);
      }
    }
  }
  return {
    pastConflicts: pastConflictIds.size,
    todayCount: loaded.start <= day && loaded.end >= day ? todayCount : null,
    weekCount: loaded.start <= monday && loaded.end >= sunday ? weekCount : null,
    visible: count, unassigned, conflicts: conflictIds.size, conflictIds,
  };
}
