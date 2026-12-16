/** Clienti dello studio: ricerca e filtro per responsabile, uguali in tutte le pagine. Modulo puro. */
export interface ClienteStudio {
  company_id: string; nome: string; piva: string | null; citta: string | null;
  responsabile: string | null; nota: string | null;
  iva_periodicita: string | null; iva_regime: string | null;
}
export interface CollegaStudio { user_id: string; nome: string; ruolo: string; sono_io: boolean }

const semplice = (v: string) => v.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/** Tutte le parole scritte, in qualsiasi ordine e senza badare ad accenti e maiuscole. */
export function contieneParole(cerca: string, ...campi: (string | null | undefined)[]): boolean {
  const dove = semplice(campi.filter(Boolean).join(" "));
  return semplice(cerca).trim().split(/\s+/).filter(Boolean).every((p) => dove.includes(p));
}

/** `chi`: "" tutti, "io" i miei, "nessuno" senza responsabile, oppure l'id del collega. */
export function seguitoDa(persona: string | null, chi: string, io: string | undefined): boolean {
  if (!chi) return true;
  if (chi === "nessuno") return !persona;
  return persona === (chi === "io" ? io : chi);
}
