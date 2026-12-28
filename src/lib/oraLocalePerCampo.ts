// Il campo «datetime-local» parla l'ora del computer; il database salva in UTC.
export function oraLocalePerCampo(iso: string | null): string {
  if (!iso) return "";
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return "";
  return new Date(data.getTime() - data.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
