/**
 * Colonne a scelta e ordinamento col clic sulla testa per una tabella scritta a mano
 * (07/12/2026, richiesta di Florin: «fai lo stesso anche nel cantiere e continua»).
 *
 * `TabellaCommessa` va bene quando la tabella si può rifare da capo. Qui no: le tabelle del
 * cantiere hanno il loro aspetto (classi `generale-registro-*`, gruppi, etichette per il
 * telefono). Questo aiuto lascia le celle come sono: la tabella dà le celle di una riga per
 * chiave e lui le mette nell'ordine scelto, togliendo quelle spente.
 *
 *   const tab = useTabellaAScelta("cantiere_ddt", [...]);
 *   <SceltaColonne colonne={tab.scelta} />
 *   <thead><tr>{tab.teste()}</tr></thead>
 *   {tab.ordina(righe).map((r) => <tr>{tab.celle({ ddt: <td>…</td>, valore: <td>…</td> })}</tr>)}
 */
import { Fragment, useMemo, useState, type ReactNode } from "react";
import { useColonneTabella } from "@/hooks/useColonneTabella";
import { TestaOrdinabile } from "@/components/tabelle/TestaOrdinabile";
import type { ColonnaTabella } from "@/lib/tabelle/colonneTabella";
import { ordinaPer, prossimoOrdinamento, type Ordinamento, type ValoreOrdinabile } from "@/lib/tabelle/ordinamento";

export interface ColonnaAScelta<T> {
  chiave: string;
  titolo: string;
  /** Con il valore la colonna si ordina; senza, la testa resta ferma. */
  valore?: (riga: T) => ValoreOrdinabile;
  /** Non si spegne e sta sempre in testa (la descrizione della riga). */
  prima?: boolean;
  /** Non si spegne e sta sempre in fondo (i comandi). */
  ultima?: boolean;
  /** Di serie spenta: si accende dal pannello. */
  spenta?: boolean;
  destra?: boolean;
  /** Il titolo si legge solo coi lettori di schermo (la colonna dei comandi). */
  nascosta?: boolean;
  /** Una spiegazione che compare passandoci sopra (l'attributo `title` di prima). */
  aiuto?: string;
  /** Classi della testa, come erano. */
  classe?: string;
}

export function useTabellaAScelta<T>(
  nome: string,
  colonne: ColonnaAScelta<T>[],
  ordinamentoIniziale: Ordinamento | null = null,
) {
  const firma = colonne.map((c) => `${c.chiave}:${c.titolo}:${c.spenta ? 1 : 0}${c.prima ? 1 : 0}${c.ultima ? 1 : 0}`).join("|");
  const forma = useMemo<ColonnaTabella[]>(() => colonne.map((c) => ({
    chiave: c.chiave,
    etichetta: c.titolo,
    fissa: c.prima || c.ultima,
    ancorata: c.prima ? ("inizio" as const) : c.ultima ? ("fine" as const) : undefined,
    spentaDiSerie: c.spenta,
  // eslint-disable-next-line react-hooks/exhaustive-deps
  })), [firma]);
  const scelta = useColonneTabella(nome, forma);
  const [ordinamento, setOrdinamento] = useState<Ordinamento | null>(ordinamentoIniziale);
  const perChiave = new Map(colonne.map((c) => [c.chiave, c]));
  const visibili = scelta.colonne.map((c) => perChiave.get(c.chiave)).filter((c): c is ColonnaAScelta<T> => !!c);
  const valido = ordinamento && perChiave.get(ordinamento.chiave)?.valore ? ordinamento : null;

  return {
    scelta,
    /** L'ordine scelto col clic sulla testa; null è quello di serie. */
    ordinamento: valido,
    /** Quante colonne si vedono: per i `colSpan` delle righe di gruppo. */
    quante: visibili.length,
    vede: (chiave: string) => visibili.some((c) => c.chiave === chiave),
    ordina: (righe: readonly T[]) => ordinaPer(righe, valido, (r, k) => perChiave.get(k)?.valore?.(r)),
    teste: (classeComune?: string) => visibili.map((c) => (
      <TestaOrdinabile
        key={c.chiave}
        chiave={c.chiave}
        etichetta={c.nascosta ? <span className="sr-only">{c.titolo}</span> : c.aiuto ? <span title={c.aiuto}>{c.titolo}</span> : c.titolo}
        destra={c.destra}
        ordinamento={valido}
        onOrdina={c.valore ? (k) => setOrdinamento((o) => prossimoOrdinamento(o, k)) : undefined}
        className={[classeComune, c.classe].filter(Boolean).join(" ") || undefined}
      />
    )),
    /** Le celle di una riga, nell'ordine scelto; una chiave senza cella dà una cella vuota. */
    celle: (celle: Record<string, ReactNode>) => visibili.map((c) => (
      <Fragment key={c.chiave}>{c.chiave in celle ? celle[c.chiave] : <td />}</Fragment>
    )),
  };
}
