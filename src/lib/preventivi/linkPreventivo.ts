/**
 * Dove si apre un preventivo, dato il suo tipo.
 *
 * I preventivi vivono in undici posti diversi — `quotes` per i classici, una
 * tabella per ciascun verticale — e ognuno ha la sua pagina. La mappa esisteva
 * solo dentro `UnifiedPreventiviList`, che è l'unico punto che li mostrava
 * tutti; ogni altra schermata leggeva `quotes` e basta, e per questo la scheda
 * cliente diceva "nessun preventivo" mentre ce n'erano.
 *
 * Ora che anche la scheda cliente legge `v_preventivi_unificati`, la mappa
 * serve in due posti: sta qui, così un verticale nuovo si aggiunge una volta
 * sola e nessuna schermata resta indietro con un collegamento che non apre
 * niente.
 */

import { percorsoComputoNativo, idComputoNativo } from "@/lib/computo/percorsiComputo";
import { preventivoDelModulo } from "@/lib/moduli/quoteBridge";
import { mapClassicoStato } from "./statoUnificato";

/** I tipi che la vista `v_preventivi_unificati` può restituire. */
export type TipoPreventivo =
  | "classico"
  | "serramenti"
  | "fotovoltaico"
  | "ristrutturazione"
  | "bagni"
  | "tetti"
  | "climatizzazione"
  | "elettrico"
  | "termoidraulico"
  | "pavimenti"
  | "piscine";

/**
 * Il fotovoltaico ha due pagine. Finché si può lavorare (bozza, configurato) si va dritti alla modifica:
 * il riepilogo sta già nel popup, e aprirlo di nuovo era un passaggio in più (richiesta del founder, 23/12/2026).
 * Da emesso in poi il wizard è in sola lettura: firma, PDF e commessa stanno nella pagina del progetto.
 */
export function linkFotovoltaico(id: string, stato: string | null | undefined, puoModificare: boolean): string {
  const daFinire = stato === "bozza" || stato === "configurato";
  return `/azienda/marketing/fotovoltaico/${id}${puoModificare && daFinire ? "/modifica" : ""}`;
}

/**
 * Una riga di `quotes` può essere solo la copia di firma di un preventivo nato altrove (Bagni, Tetti, computo…):
 * chi può modificare va dritto a quello, senza passare dalla pagina della copia. Una bozza va dritta alla modifica.
 */
export function linkRigaQuotes(
  q: { id: string; status?: string | null; source?: string | null },
  puoModificare: boolean,
): string {
  if (puoModificare) {
    const computo = idComputoNativo(q.source);
    if (computo) return percorsoComputoNativo(computo);
    const modulo = preventivoDelModulo(q.source);
    if (modulo) return modulo.href;
    if (!q.source?.startsWith("modulo:") && mapClassicoStato(q.status) === "bozza") return `/azienda/marketing/preventivi/${q.id}/modifica`;
  }
  return `/azienda/marketing/preventivi/${q.id}`;
}

/** Una riga di `quotes` può essere la copia di firma di un progetto (`modulo:<tipo>:<id>`): l'id di quel progetto. */
export function progettoDiFirma(source: string | null | undefined): string | null {
  return /^modulo:[a-z_]+:([0-9a-f-]{36})$/i.exec(source ?? "")?.[1] ?? null;
}

/** Percorso della pagina che apre quel preventivo, per tipo. */
const PERCORSO: Record<TipoPreventivo, (id: string) => string> = {
  classico: (id) => `/azienda/marketing/preventivi/${id}`,
  fotovoltaico: (id) => `/azienda/marketing/fotovoltaico/${id}`,
  serramenti: (id) => `/azienda/serramenti/${id}/modifica`,
  ristrutturazione: (id) => `/azienda/ristrutturazione/${id}/modifica`,
  bagni: (id) => `/azienda/bagni/${id}/modifica`,
  tetti: (id) => `/azienda/tetti/${id}/modifica`,
  climatizzazione: (id) => `/azienda/climatizzazione/${id}/modifica`,
  elettrico: (id) => `/azienda/elettrico/${id}/modifica`,
  termoidraulico: (id) => `/azienda/termoidraulico/${id}/modifica`,
  pavimenti: (id) => `/azienda/pavimenti/${id}/modifica`,
  piscine: (id) => `/azienda/piscine/${id}/modifica`,
};

/** Etichetta leggibile del tipo, per quando accanto al numero serve dire di che si tratta. */
const ETICHETTA: Record<TipoPreventivo, string> = {
  classico: "Classico",
  serramenti: "Serramenti",
  fotovoltaico: "Fotovoltaico",
  ristrutturazione: "Ristrutturazione",
  bagni: "Bagni",
  tetti: "Tetti",
  climatizzazione: "Climatizzazione",
  elettrico: "Elettrico",
  termoidraulico: "Termoidraulico",
  pavimenti: "Pavimenti",
  piscine: "Piscine",
};

/**
 * Restituisce l'indirizzo della pagina del preventivo, oppure `null` se il tipo
 * non è fra quelli conosciuti. Chi chiama deve trattare il `null` come "non
 * apribile" e non renderlo cliccabile: un collegamento che non porta da nessuna
 * parte è peggio di nessun collegamento.
 */
export function linkPreventivo(
  tipo: string | null | undefined, id: string, stato?: string | null, puoModificare = false,
): string | null {
  if (!tipo) return null;
  if (tipo === "fotovoltaico") return linkFotovoltaico(id, stato, puoModificare);
  if (tipo === "classico") return linkRigaQuotes({ id, status: stato }, puoModificare);
  const costruisci = PERCORSO[tipo as TipoPreventivo];
  return costruisci ? costruisci(id) : null;
}

/** Il «tipo» dei preventivi fatti col computo nella scheda cliente: non stanno nella vista, li aggiunge `computiDelCliente`. */
export const TITOLO_COMPUTO = "computo";

/**
 * Nella scheda cliente (`scheda_cliente`) il tipo arriva nel campo del titolo, e l'id è quello del preventivo del
 * suo modulo: aprirlo come un preventivo generico portava a una pagina che non lo trova.
 */
export function linkDallaScheda(
  p: { id: string; title?: string | null; status?: string | null },
  puoModificare = false,
): string {
  if (p.title === TITOLO_COMPUTO) return percorsoComputoNativo(p.id);
  const tipo = p.title && Object.hasOwn(PERCORSO, p.title) ? p.title : "classico";
  // Il fotovoltaico passa dalla sua pagina, che manda da sola una bozza alla modifica se chi apre ne ha i permessi.
  return linkPreventivo(tipo, p.id, p.status, puoModificare && tipo !== "fotovoltaico") ?? `/azienda/marketing/preventivi/${p.id}`;
}

/** Etichetta leggibile del tipo; se sconosciuto restituisce il tipo grezzo. */
export function etichettaTipoPreventivo(tipo: string | null | undefined): string | null {
  if (!tipo) return null;
  return ETICHETTA[tipo as TipoPreventivo] ?? tipo;
}
