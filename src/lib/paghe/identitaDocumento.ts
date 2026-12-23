import { validaCodiceFiscale } from "@/lib/fatturazione/validazioniAnagrafiche";

type Profilo = { id: string; codice_fiscale: string | null };
const normalizza = (raw?: string | null) => raw?.trim().toUpperCase() ?? "";

// Solo sulla lista completa dell'azienda corrente. Un nome non prova l'identità.
export function profiloUnivoco<T extends Profilo>(raw: string | null | undefined, profili: T[]) {
  const cf = normalizza(raw);
  if (cf.length !== 16 || !validaCodiceFiscale(cf).valida) return null;
  const candidati = profili.filter(p => normalizza(p.codice_fiscale) === cf);
  return candidati.length === 1 ? candidati[0] : null;
}

export function sceltaCoerente(raw: string | null | undefined, selezionato: Profilo | undefined, profili: Profilo[]) {
  if (!selezionato) return false;
  const cf = normalizza(raw);
  if (!cf) return true;
  if (cf.length !== 16 || !validaCodiceFiscale(cf).valida) return false;
  if (normalizza(selezionato.codice_fiscale)) return normalizza(selezionato.codice_fiscale) === cf;
  return !profili.some(p => normalizza(p.codice_fiscale) === cf);
}

export async function separaPdfDuplicati<T extends { byte: Uint8Array }>(files: T[], precedenti: string[]) {
  const firme = new Set(precedenti);
  const daLeggere: T[] = [], doppi: T[] = [];
  for (const file of files) {
    const hash = await crypto.subtle.digest("SHA-256", new Uint8Array(file.byte));
    const firma = Array.from(new Uint8Array(hash), x => x.toString(16).padStart(2, "0")).join("");
    if (firme.has(firma)) doppi.push(file);
    else {
      firme.add(firma);
      daLeggere.push(file);
    }
  }
  return { daLeggere, doppi, firme: [...firme] };
}

const parole = (s: string | null | undefined) =>
  (s ?? "").normalize("NFD").replace(/[\u0300-\u036f'’]/g, "").toUpperCase().split(/[^A-Z]+/).filter((p) => p.length > 2);

/** Il nome stampato sulla busta non ha niente in comune con la persona scelta: il codice fiscale sulla sua scheda può essere di un'altra. */
export function nomeEstraneo(letto: string | null | undefined, persona: { nome: string | null; cognome: string | null } | undefined) {
  const scritte = parole(letto), sue = parole(`${persona?.nome ?? ""} ${persona?.cognome ?? ""}`);
  return scritte.length > 1 && sue.length > 0 && !scritte.some((p) => sue.includes(p));
}
