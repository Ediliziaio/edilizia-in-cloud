/**
 * I prezzi di un'offerta di subappalto: da dove vengono e cosa manca (29/11/2026).
 *
 * Regola unica delle fonti, nell'ordine, la stessa scritta a schermo:
 *   1. il foglio Excel tornato dalla ditta — è quello che la ditta ha scritto;
 *   2. il prezzo messo a mano da noi — chi scrive dopo ha l'ultima parola;
 *   3. il listino della ditta — vale finché nessuno dei due arriva;
 *   4. niente: la voce resta «prezzo da definire», e si può mettere in qualsiasi momento.
 * Il costo aziendale NON è una fonte di prezzo della ditta: è una stima nostra, si mostra
 * accanto per confronto ma non riempie mai la casella (altrimenti un numero nostro finisce
 * in un'offerta e sembra che l'abbia detto la ditta).
 *
 * Una voce senza prezzo non vale zero: resta fuori dai totali e si conta a parte. Per questo
 * `riepilogo` dà quotate, scoperte e `parziale`: chi mostra un importo con `parziale = true`
 * non lo può chiamare «totale».
 */

/**
 * La regola delle fonti detta all'utente, in una riga. Una sola, scritta qui e mostrata
 * identica nei due posti da cui si confermano i prezzi di una ditta: la scheda Subappalto
 * di «Organizza il lavoro» e «Ditte e contratti» (29/11/2026). Prima ognuno diceva la sua,
 * e i due ingressi applicavano regole diverse.
 */
export const FRASE_FONTI_PREZZO =
  "Il prezzo lo dice la ditta: prima la sua offerta, poi il suo listino. Il nostro costo resta una stima, non riempie la casella: quelle voci restano «Da concordare».";

/** Da dove viene il prezzo che si vede nella casella. */
export type FontePrezzo = "foglio" | "mano" | "listino";

export interface RigaConPrezzo {
  id: string;
  quantita: number;
}

export interface PrezzoRiga {
  /** Il prezzo unitario valido, o null se la voce è ancora da quotare. */
  valore: number | null;
  fonte: FontePrezzo | null;
  /** Il prezzo che la ditta ha nel suo listino, se ce l'ha. */
  listino: number | null;
  /** Di quanto il prezzo si scosta dal listino della ditta, in % (null se non c'è confronto). */
  scartoPct: number | null;
}

const centesimi = (n: number) => Math.round(n * 100) / 100;

/**
 * Lo scarto fra il prezzo che vale e quello del listino della ditta, in percentuale.
 * Sotto mezzo punto non si segnala: è l'arrotondamento, non una differenza.
 */
export function scartoDalListino(prezzo: number | null | undefined, listino: number | null | undefined): number | null {
  if (prezzo == null || listino == null || !listino) return null;
  const scarto = Math.round(((prezzo - listino) / listino) * 1000) / 10;
  return Math.abs(scarto) < 0.5 ? null : scarto;
}

/**
 * Per ogni riga: il prezzo che vale, da dove viene e come sta rispetto al listino della ditta.
 * `valori` sono le caselle come le vede chi guarda (già lette in numero), `fonti` dice chi le
 * ha riempite; una casella scritta a mano arriva qui senza fonte e vale «mano».
 */
export function prezziOfferta(
  righe: ReadonlyArray<RigaConPrezzo>,
  valori: Readonly<Record<string, number | null>>,
  fonti: Readonly<Record<string, FontePrezzo | undefined>>,
  listino: ReadonlyMap<string, number> = new Map(),
): Map<string, PrezzoRiga> {
  const out = new Map<string, PrezzoRiga>();
  for (const riga of righe) {
    const grezzo = valori[riga.id];
    const valore = grezzo != null && grezzo > 0 ? centesimi(grezzo) : null;
    const daListino = listino.get(riga.id) ?? null;
    out.set(riga.id, {
      valore,
      fonte: valore == null ? null : fonti[riga.id] ?? "mano",
      listino: daListino,
      scartoPct: scartoDalListino(valore, daListino),
    });
  }
  return out;
}

export interface RiepilogoOfferta {
  quotate: number;
  scoperte: number;
  totale: number;
  /** Vero quando almeno una voce non ha prezzo: l'importo non è il totale dell'offerta. */
  parziale: boolean;
}

/** Quanto vale quello che è quotato, e quante voci restano da definire. */
export function riepilogoOfferta(
  righe: ReadonlyArray<RigaConPrezzo>,
  prezzi: ReadonlyMap<string, PrezzoRiga> | Readonly<Record<string, number | null | undefined>>,
): RiepilogoOfferta {
  const leggi = (id: string): number | null => {
    if (prezzi instanceof Map) return prezzi.get(id)?.valore ?? null;
    const p = (prezzi as Record<string, number | null | undefined>)[id];
    return p == null || !(p > 0) ? null : p;
  };
  let quotate = 0;
  let totale = 0;
  for (const riga of righe) {
    const prezzo = leggi(riga.id);
    if (prezzo == null) continue;
    quotate++;
    totale += centesimi(riga.quantita * prezzo);
  }
  const scoperte = righe.length - quotate;
  return { quotate, scoperte, totale: centesimi(totale), parziale: scoperte > 0 };
}
