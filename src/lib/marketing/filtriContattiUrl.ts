/**
 * I filtri del pannello dei Contatti, scritti nell'indirizzo (01/12/2026).
 *
 * «Filtro i contatti, apro una scheda, torno indietro e devo rifare tutti i filtri.» Gli
 * altri filtri della pagina (linguetta, ricerca, ordinamento, pagina) stavano già
 * nell'indirizzo; il pannello no, perché non è una stringa ma un elenco di gruppi di regole
 * — campo, operatore, valore. Qui si trasforma in una stringa e si rilegge.
 *
 * Il formato è JSON: una regola può contenere qualunque testo (un nome con la virgola, una
 * data, un elenco di regioni), e un formato compatto con dei separatori si romperebbe sul
 * primo valore che li contiene. In cambio l'indirizzo è lungo: con quattro o cinque regole
 * si parla di un paio di centinaia di caratteri, dentro i limiti di tutti i browser.
 *
 * Quello che si rilegge viene dall'indirizzo, quindi è testo che chiunque può aver
 * modificato a mano: si tiene solo ciò che ha senso e il resto si butta, senza mai lanciare
 * — un indirizzo storto non deve lasciare la pagina bianca. Gli `id` delle regole servono
 * solo a React per le chiavi delle righe: non si scrivono nell'indirizzo, si rifanno qui.
 */

import type { ContactFilters, FilterGroup, FilterRule } from "@/components/marketing/ContactFiltersSheet";
import { EMPTY_CONTACT_FILTERS } from "@/components/marketing/ContactFiltersSheet";
import type { OperatoreFiltro } from "@/lib/marketingContacts";

/** Quante regole si accettano in tutto: un indirizzo lunghissimo non è un filtro, è un incidente. */
const MAX_REGOLE = 40;

type RegolaScritta = { c: string; o: string; v: string };

export function scriviFiltriContatti(filtri: ContactFilters): string {
  const gruppi = filtri.groups
    .map((g) => g.rules
      .filter((r) => r.field && r.operator)
      .map((r): RegolaScritta => ({ c: r.field, o: r.operator, v: r.value ?? "" })))
    .filter((regole) => regole.length > 0);
  if (gruppi.length === 0) return "";
  return JSON.stringify(gruppi);
}

export function leggiFiltriContatti(testo: string): ContactFilters {
  if (!testo) return EMPTY_CONTACT_FILTERS;
  let letto: unknown;
  try {
    letto = JSON.parse(testo);
  } catch {
    return EMPTY_CONTACT_FILTERS;
  }
  if (!Array.isArray(letto)) return EMPTY_CONTACT_FILTERS;
  let quante = 0;
  const groups: FilterGroup[] = [];
  letto.forEach((gruppo, iGruppo) => {
    if (!Array.isArray(gruppo)) return;
    const rules: FilterRule[] = [];
    gruppo.forEach((regola, iRegola) => {
      if (quante >= MAX_REGOLE) return;
      if (!regola || typeof regola !== "object") return;
      const { c, o, v } = regola as Partial<RegolaScritta>;
      if (typeof c !== "string" || !c || typeof o !== "string" || !o) return;
      if (v !== undefined && typeof v !== "string") return;
      quante += 1;
      rules.push({
        id: `url-${iGruppo}-${iRegola}`,
        field: c,
        operator: o as OperatoreFiltro,
        value: v ?? "",
      });
    });
    if (rules.length > 0) groups.push({ id: `url-${iGruppo}`, rules });
  });
  return groups.length > 0 ? { groups } : EMPTY_CONTACT_FILTERS;
}
