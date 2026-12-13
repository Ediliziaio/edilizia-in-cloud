/**
 * Persona non in elenco: prima di crearne una nuova si cercano quelle che le somigliano (stesso cognome e
 * nome simile, oppure stesso telefono), per non avere due «Mario Bianchi» nel Personale.
 */
import type { PersonaGiorno } from "@/lib/programmazione/giornata";

const normale = (s: string | null | undefined) =>
  (s ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
const cifre = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "").slice(-9);

export function personeSimili(persone: readonly PersonaGiorno[], nome: string, cognome: string, telefono: string): PersonaGiorno[] {
  const n = normale(nome), c = normale(cognome), t = cifre(telefono);
  if (!c && !n && t.length < 6) return [];
  return persone.filter((p) => {
    if (t.length >= 6 && cifre(p.telefono) === t) return true;
    const pn = normale(p.nome), pc = normale(p.cognome);
    if (c && pc === c && (!n || pn.startsWith(n.slice(0, 3)) || n.startsWith(pn.slice(0, 3)))) return true;
    // Nome e cognome scritti al contrario.
    return !!n && !!c && pn === c && pc === n;
  }).slice(0, 5);
}

export const MANSIONI_VELOCI = ["Manovale", "Muratore", "Operaio", "Elettricista", "Idraulico", "Carpentiere", "Pittore"] as const;
