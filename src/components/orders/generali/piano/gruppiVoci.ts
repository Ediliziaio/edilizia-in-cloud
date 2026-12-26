import { CATEGORIE_COSTO, CATEGORIE_PIANO, CATEGORIE_RICAVO, CHIAVI_REALI, type CategoriaPiano } from "@/lib/orders/generali/pianoCategorie";
import { CATEGORIA_VARIANTI, type RigaConfronto } from "@/lib/orders/generali/pianoConti";
import { stimaMancante } from "@/lib/orders/generali/budgetCompletezza";
import { CATEGORIE_UNITA, categoriaUnita, type CategoriaUnita } from "@/lib/orders/generali/unita";

/** Una riga che dice qualcosa: un previsto, un reale, un a finire scritto a mano, o reale fuori piano. */
export const rigaPiena = (r: RigaConfronto) =>
  !r.voce ||
  r.previsto > 0.005 ||
  Math.abs(r.reale) > 0.005 ||
  (r.aFinireManuale && Math.abs(r.aFinire) > 0.005);

const ORDINE_CATEGORIE: string[] = [...CATEGORIE_RICAVO, ...CATEGORIE_COSTO];
export const nomeCategoria = (c: string) =>
  c === CATEGORIA_VARIANTI ? "Lavori extra degli acquirenti" : CATEGORIE_PIANO[c as CategoriaPiano]?.nome ?? CHIAVI_REALI[c] ?? c;

export interface GruppoVoci {
  categoria: string;
  /** Nome da mostrare quando il gruppo non è una categoria del piano (le vendite per tipo di unità). */
  nome?: string;
  righe: RigaConfronto[];
  piene: RigaConfronto[];
  vuote: RigaConfronto[];
  daStimare: number;
}

/** Le righe per categoria, nell'ordine delle categorie del piano; quelle sconosciute in fondo. */
export function gruppiPerCategoria(righe: readonly RigaConfronto[]): GruppoVoci[] {
  const mappa = new Map<string, RigaConfronto[]>();
  for (const r of righe) mappa.set(r.categoria, [...(mappa.get(r.categoria) ?? []), r]);
  const posto = (c: string) => {
    const i = ORDINE_CATEGORIE.indexOf(c);
    return i < 0 ? ORDINE_CATEGORIE.length : i;
  };
  return [...mappa.entries()]
    .sort(([a], [b]) => posto(a) - posto(b))
    .map(([categoria, rr]) => ({
      categoria,
      righe: rr,
      piene: rr.filter(rigaPiena),
      vuote: rr.filter((r) => !rigaPiena(r)),
      daStimare: rr.filter((r) => r.voce && stimaMancante(r.voce)).length,
    }));
}

/**
 * Le vendite di un'operazione immobiliare per tipo di unità (07/12/2026): su Via Callimaco 28 i
 * ricavi erano 26 righe una sotto l'altra (7 unità, 16 posti auto, 3 posti moto) prima di
 * arrivare ai costi. Si raggruppano come i costi: unità, box e posti auto, posti moto, cantine.
 */
export function gruppiRicavi(righe: readonly RigaConfronto[]): GruppoVoci[] {
  const gruppi = gruppiPerCategoria(righe);
  return gruppi.flatMap((g) => {
    if (g.categoria !== "vendite" || g.righe.length < 6) return [g];
    const perTipo = new Map<CategoriaUnita, RigaConfronto[]>();
    for (const r of g.righe) {
      const c = categoriaUnita({ tipologia: null, sigla: r.voce?.descrizione ?? "" });
      perTipo.set(c, [...(perTipo.get(c) ?? []), r]);
    }
    if (perTipo.size < 2) return [g];
    return [...perTipo.entries()]
      .sort(([a], [b]) => CATEGORIE_UNITA[a].ordine - CATEGORIE_UNITA[b].ordine)
      .map(([c, rr]) => ({
        categoria: `vendite:${c}`,
        nome: CATEGORIE_UNITA[c].nome,
        righe: rr,
        piene: rr.filter(rigaPiena),
        vuote: rr.filter((r) => !rigaPiena(r)),
        daStimare: rr.filter((r) => r.voce && stimaMancante(r.voce)).length,
      }));
  });
}
