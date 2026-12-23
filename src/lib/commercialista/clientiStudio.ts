/** Clienti dello studio: ricerca e filtro per responsabile, uguali in tutte le pagine. Modulo puro. */
export interface ClienteStudio {
  company_id: string; nome: string; piva: string | null; citta: string | null;
  responsabile: string | null; nota: string | null;
  iva_periodicita: string | null; iva_regime: string | null;
}
export interface CollegaStudio {
  user_id: string; nome: string; ruolo: string; sono_io: boolean;
  /** Chi sostituisce oggi (proposta 20300119101000): ne segue i clienti finché dura la sostituzione. */
  sostituisce?: string[] | null; sostituito_da?: string | null; assente_al?: string | null;
}
/** «Io»: una persona, o la persona più chi sta sostituendo oggi. */
export type Io = string | readonly string[] | undefined;
export const eMio = (persona: string | null | undefined, io: Io) => !!persona && (typeof io === "string" ? persona === io : !!io?.includes(persona));

const semplice = (v: string) => v.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** Tutte le parole scritte, in qualsiasi ordine e senza badare ad accenti e maiuscole. */
export function contieneParole(cerca: string, ...campi: (string | null | undefined)[]): boolean {
  const dove = semplice(campi.filter(Boolean).join(" "));
  return semplice(cerca).trim().split(/\s+/).filter(Boolean).every((p) => dove.includes(p));
}

/** `chi`: "" tutti, "io" i miei, "nessuno" senza responsabile, oppure l'id del collega. */
export function seguitoDa(persona: string | null, chi: string, io: Io): boolean {
  if (!chi) return true;
  if (chi === "nessuno") return !persona;
  return chi === "io" ? eMio(persona, io) : persona === chi;
}
