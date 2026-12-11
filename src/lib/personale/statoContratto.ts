/** La data di cessazione è l'ultimo giorno di contratto, incluso (ora italiana). */
export function contrattoCessato(dataCessazione: string | null | undefined, now = new Date()): boolean {
  if (!dataCessazione) return false;
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Rome", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const part = (type: string) => parts.find((p) => p.type === type)?.value;
  const oggi = `${part("year")}-${part("month")}-${part("day")}`;
  return dataCessazione < oggi;
}

/** Conserva la disattivazione manuale; una scadenza futura non disattiva il profilo. */
export function profiloAttivoAllaData(
  profilo: { attivo?: boolean | null; data_cessazione?: string | null },
  now = new Date(),
): boolean {
  return profilo.attivo !== false && !contrattoCessato(profilo.data_cessazione, now);
}
