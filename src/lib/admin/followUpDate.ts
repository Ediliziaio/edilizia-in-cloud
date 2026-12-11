export function followUpDate(value: string | null) {
  if (!value) return "Senza data";
  const date = new Date(value.length === 10 ? `${value}T12:00:00` : value);
  return Number.isNaN(date.getTime()) ? "Data non disponibile" : new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", dateStyle: "medium" }).format(date);
}

