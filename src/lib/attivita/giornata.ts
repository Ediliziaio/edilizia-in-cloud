const clock = new Intl.DateTimeFormat("it-IT", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Rome",
});
export const oraRoma = (value: string) => clock.format(new Date(value));
export function oreTesto(value?: number | null) {
  if (value == null || !Number.isFinite(value)) return "—";
  const minutes = Math.round(value * 60);
  return (
    Math.floor(minutes / 60) +
    " h" +
    (minutes % 60 ? " " + String(minutes % 60).padStart(2, "0") + " min" : "")
  );
}
export function orePreviste(
  day: string,
  p: {
    orario_tipo: string | null;
    giorni_lavorativi: string[] | null;
    ore_giornaliere: number | null;
  },
  recorded?: number | null,
) {
  if (recorded != null) return recorded;
  if (
    !p.giorni_lavorativi?.length ||
    ["turni", "turnista"].includes(p.orario_tipo || "")
  )
    return null;
  const days = ["dom", "lun", "mar", "mer", "gio", "ven", "sab"];
  const active = p.giorni_lavorativi.map((s) => s.toLowerCase().slice(0, 3));
  if (active.some((d) => !days.includes(d))) return null;
  return active.includes(days[new Date(day + "T12:00Z").getUTCDay()])
    ? p.ore_giornaliere
    : 0;
}
