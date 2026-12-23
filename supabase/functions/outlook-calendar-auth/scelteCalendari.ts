interface CalendarioOutlook { id: string; name?: string; isDefaultCalendar?: boolean }
interface Scelte { primary_calendar_id: string | null; synced_calendar_ids: string[] | null }

/**
 * Chi ricollega ritrova i calendari che aveva scelto. Il predefinito vale solo al primo collegamento, o se di quelli
 * scelti non ne esiste più nessuno (altro account Microsoft).
 */
export function scelteDopoCollegamento(calendari: CalendarioOutlook[], prima: Scelte | null) {
  const primary = calendari.find((c) => c.id === prima?.primary_calendar_id)
    ?? calendari.find((c) => c.isDefaultCalendar) ?? calendari[0];
  if (!primary) return null;
  const ancoraValidi = (prima?.synced_calendar_ids ?? []).filter((id) => calendari.some((c) => c.id === id));
  return {
    primary_calendar_id: primary.id,
    primary_calendar_name: primary.name ?? null,
    synced_calendar_ids: ancoraValidi.length > 0 ? ancoraValidi : [primary.id],
  };
}
