import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

// Never send the shared cron payload (including provider errors) to clients.
export function syncHistory(
  rows: { started_at: string; results: unknown }[],
  company: string,
  owner: string,
) {
  return rows.flatMap((row) => {
    if (!Array.isArray(row.results)) return [];
    const result = row.results.find((r) =>
      r?.companyId === company && r?.userId === owner
    );
    if (!result || !["ok", "error", "in_progress"].includes(result.status)) {
      return [];
    }
    return [{
      at: row.started_at,
      status: result.status as "ok" | "error" | "in_progress",
    }];
  });
}
export async function preview(
  db: SupabaseClient,
  company: string,
  id: unknown,
  date: unknown,
  now = new Date(),
) {
  if (
    typeof id !== "string" ||
    !/^[a-fA-F0-9]{8}-(?:[a-fA-F0-9]{4}-){3}[a-fA-F0-9]{12}$/.test(id) ||
    typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)
  ) return null;
  const day = Date.parse(date);
  const today = Date.parse(
    new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Rome" }).format(now),
  );
  if (
    !Number.isFinite(day) ||
    new Date(day).toISOString().slice(0, 10) !== date || day < today ||
    day > today + 60 * 86400000
  ) return null;
  const cal = await db.from("marketing_calendars").select("id,calendar_type")
    .eq("company_id", company).eq("id", id).eq("is_active", true).maybeSingle();
  if (cal.error || !cal.data) return null;
  const { data, error } = await db.rpc("calendar_booking_slots", {
    p_calendar: cal.data.id,
    p_date: date,
    p_exclude: null,
  });
  if (
    error || !Array.isArray(data) ||
    !data.every((t) =>
      typeof t === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(t)
    )
  ) return null;
  return { slots: [...new Set(data)].sort() };
}
