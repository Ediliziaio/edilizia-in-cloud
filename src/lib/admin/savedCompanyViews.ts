import { z } from "zod";
import type { CompanyFilters } from "@/hooks/superadmin/useCompanyFilters";

const date = z.iso.date().nullable();
const segments = z.object({
  regions: z.array(z.string()), sizes: z.array(z.enum(["micro", "piccola", "media", "grande"])),
  sectors: z.array(z.string()), plans: z.array(z.string()), statuses: z.array(z.string()),
  dateFrom: date, dateTo: date, trialExpiringDays: z.union([z.literal(7), z.literal(14), z.literal(30)]).nullable(),
});
const savedView = z.object({
  name: z.string().refine(value => value.trim().length > 0), params: z.string(), segments: segments.optional(),
});
export interface SavedCompanyView { name: string; params: string; segments?: CompanyFilters }

/** Read-only normalization: valid historical URL-only views remain supported. */
export function readSavedCompanyViews(serialized: string | null): SavedCompanyView[] {
  try {
    const parsed: unknown = JSON.parse(serialized ?? "[]");
    if (!Array.isArray(parsed)) return [];
    const unique = new Map<string, SavedCompanyView>();
    for (const candidate of parsed) {
      const result = savedView.safeParse(candidate);
      if (result.success) unique.set(result.data.name, result.data as SavedCompanyView);
    }
    return [...unique.values()];
  } catch { return []; }
}

/** Indirizzo completo di una vista salvata. */
export function indirizzoVista(vista: SavedCompanyView): URLSearchParams {
  const params = new URLSearchParams(vista.params);
  return vista.segments ? withCompanySegments(params, vista.segments as CompanyFilters) : params;
}
/** Uguale per due indirizzi con le stesse scelte, anche in ordine diverso. Vuota = nessuna scelta. */
export function impronta(params: URLSearchParams): string {
  return [...params].map(([k, v]) => `${k}=${v}`).sort().join("&");
}

/** Malformed external filters are ignored; only the existing segment contract is accepted. */
export function readCompanySegments(serialized: string | null): CompanyFilters | undefined {
  if (!serialized || serialized.length > 6000) return undefined;
  try { const parsed = segments.safeParse(JSON.parse(serialized)); return parsed.success ? parsed.data as CompanyFilters : undefined; }
  catch { return undefined; }
}
export function withCompanySegments(params: URLSearchParams, filters: CompanyFilters) {
  const next = new URLSearchParams(params);
  const active = filters.regions.length || filters.sizes.length || filters.sectors.length || filters.plans.length || filters.statuses.length || filters.dateFrom || filters.dateTo || filters.trialExpiringDays;
  if (active) next.set("segments", JSON.stringify(filters)); else next.delete("segments");
  return next;
}
