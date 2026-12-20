/**
 * Valori per <input type="date"> e <input type="datetime-local">, nell'ora di chi
 * guarda. Tagliare la stringa ISO (`iso.slice(0, 16)`) dà l'ora UTC: in Italia
 * un'ora o due in meno, e a ogni salvataggio la scadenza arretrava.
 */
const due = (n: number) => String(n).padStart(2, "0");

export function perInputData(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${due(d.getMonth() + 1)}-${due(d.getDate())}`;
}

export function perInputDataOra(iso: string | null | undefined): string {
  const giorno = perInputData(iso);
  if (!giorno) return "";
  const d = new Date(iso as string);
  return `${giorno}T${due(d.getHours())}:${due(d.getMinutes())}`;
}

/** «Scade il 31» = vale per tutto il 31. */
export function fineGiornata(giorno: string): string {
  return new Date(`${giorno}T23:59:59`).toISOString();
}
