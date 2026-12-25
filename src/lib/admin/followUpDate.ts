/** Da quanti giorni è scaduta: «da oggi» non esiste, il giorno stesso è ancora in tempo. */
export function scadutaDa(value: string | null, oggi = new Date()): string | null {
  if (!value) return null;
  const giorni = Math.round((Date.parse(oggi.toLocaleDateString("en-CA")) - Date.parse(value.slice(0, 10))) / 86_400_000);
  return giorni > 0 ? `Scaduta da ${giorni} ${giorni === 1 ? "giorno" : "giorni"}` : null;
}

export function followUpDate(value: string | null) {
  if (!value) return "Senza data";
  const date = new Date(value.length === 10 ? `${value}T12:00:00` : value);
  return Number.isNaN(date.getTime()) ? "Data non disponibile" : new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", dateStyle: "medium" }).format(date);
}

