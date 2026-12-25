/**
 * Cosa si vede del cronoprogramma (25/12/2026): filtri, ricerca, larghezza del giorno e testata dei mesi. Con un computo
 * da cento fasi si deve trovare una fase in un attimo e sapere cosa è in ritardo e cosa si fa questa settimana. Modulo
 * puro: nessun calcolo di date, ritardi o vincoli cambia qui, si sceglie solo cosa mostrare.
 */
import { aggiungiGiorni, barra, giorniTra, ritardoFase, tacche, type Asse, type FaseCrono } from "./cronoprogramma";
import { fineDaDurata } from "./durataGantt";

export type FiltroCrono = "tutte" | "ritardo" | "settimana" | "senza_date" | "fatte";
export type ScalaCrono = "adatta" | "mesi" | "settimane" | "giorni";

/** Da lunedì a domenica. */
export function settimanaDi(oggi: string): { da: string; a: string } {
  const dow = new Date(`${oggi}T12:00:00Z`).getUTCDay();
  const da = aggiungiGiorni(oggi, -((dow + 6) % 7));
  return { da, a: aggiungiGiorni(da, 6) };
}

/** Questa settimana ci si lavora: è già in corso, o le sue date previste toccano la settimana. */
export function faseDellaSettimana(f: FaseCrono, oggi: string): boolean {
  if (f.stato === "completata") return false;
  if (f.stato === "in_corso") return true;
  const { da, a } = settimanaDi(oggi);
  const inizio = f.previstoInizio ?? f.previstoFine, fine = f.previstoFine ?? f.previstoInizio;
  return !f.dateIncoerenti && !!inizio && !!fine && inizio <= a && fine >= da;
}

export function rispondeAlFiltro(f: FaseCrono, filtro: FiltroCrono, oggi: string): boolean {
  switch (filtro) {
    case "ritardo": return f.stato !== "completata" && !!ritardoFase(f);
    case "settimana": return faseDellaSettimana(f, oggi);
    case "senza_date": return !f.previstoInizio || !f.previstoFine;
    case "fatte": return f.stato === "completata";
    default: return true;
  }
}

export interface FaseVisibile {
  fase: FaseCrono;
  /** Il numero nel piano: non cambia quando si filtra. */
  numero: number;
  /** La ricerca ha trovato solo queste sottofasi: la fase si apre e mostra loro. null = tutte. */
  soloSottofasi: ReadonlySet<string> | null;
}

/** Ricerca sul nome della fase o di una sua sottofase, insieme al filtro. */
export function fasiVisibili(
  fasi: ReadonlyArray<FaseCrono>,
  sottofasi: ReadonlyMap<string, ReadonlyArray<{ id: string; name: string }>>,
  { filtro, cerca, oggi }: { filtro: FiltroCrono; cerca: string; oggi: string },
): FaseVisibile[] {
  const testo = cerca.trim().toLocaleLowerCase("it");
  return fasi.flatMap((fase, i): FaseVisibile[] => {
    if (!rispondeAlFiltro(fase, filtro, oggi)) return [];
    if (!testo || fase.nome.toLocaleLowerCase("it").includes(testo)) return [{ fase, numero: i + 1, soloSottofasi: null }];
    const trovate = (sottofasi.get(fase.id) ?? []).filter((s) => s.name.toLocaleLowerCase("it").includes(testo));
    return trovate.length ? [{ fase, numero: i + 1, soloSottofasi: new Set(trovate.map((s) => s.id)) }] : [];
  });
}

/** Fino a quattro mesi il cantiere entra nel riquadro; oltre si parte dalle settimane, con oggi in vista. */
export const scalaDiBase = (giorni: number): ScalaCrono => (giorni <= 120 ? "adatta" : "settimane");

const PX_GIORNO: Record<Exclude<ScalaCrono, "adatta">, number> = { mesi: 4, settimane: 10, giorni: 28 };
/** Larghezza minima della parte del tempo; un piano lunghissimo resta entro una misura che il browser regge. */
export const larghezzaTempo = (scala: ScalaCrono, giorni: number): number =>
  scala === "adatta" ? 480 : Math.min(24_000, Math.max(480, giorni * PX_GIORNO[scala]));

/** I mesi della testata: ognuno occupa il suo pezzo, il primo parte dal bordo. */
export function mesiAsse(asse: Asse): Array<{ data: string; left: number; width: number }> {
  const inizi = [asse.da, ...tacche(asse, "mesi").map((t) => t.data).filter((d) => d > asse.da)];
  return inizi.map((data, i) => {
    const b = barra(data, inizi[i + 1] ? aggiungiGiorni(inizi[i + 1], -1) : asse.a, asse);
    return { data, ...b };
  });
}

/** I numeri sotto i mesi: ogni giorno nella scala dei giorni, altrimenti i lunedì, diradati se non ci stanno. */
export function giorniTestata(asse: Asse, scala: ScalaCrono): string[] {
  if (scala === "giorni" && asse.giorni <= 860) return Array.from({ length: asse.giorni }, (_, i) => aggiungiGiorni(asse.da, i));
  const lunedi = tacche(asse, "settimane").map((t) => t.data);
  const pxSettimana = (larghezzaTempo(scala, asse.giorni) / asse.giorni) * 7;
  const passo = Math.max(1, Math.ceil(24 / pxSettimana));
  return lunedi.filter((_, i) => i % passo === 0);
}

/**
 * La fine di una fase allungata o accorciata col bordo della barra: cade sempre in un giorno di lavoro e mai prima
 * dell'inizio. È solo la proposta: i controlli veri restano in `spostaGantt`, nella finestra di conferma.
 */
export function fineAllungata(f: Pick<FaseCrono, "previstoInizio" | "previstoFine">, delta: number, lav: (d: string) => boolean): string | null {
  if (!f.previstoInizio || !f.previstoFine) return null;
  const voluta = aggiungiGiorni(f.previstoFine, delta);
  if (voluta <= f.previstoInizio) return fineDaDurata(f.previstoInizio, 1, lav) || null;
  if (delta >= 0) return fineDaDurata(voluta, 1, lav) || null;
  for (let d = voluta; d >= f.previstoInizio; d = aggiungiGiorni(d, -1)) if (lav(d)) return d;
  return fineDaDurata(f.previstoInizio, 1, lav) || null;
}

/** Di quanti giorni l'ultima fase va oltre la fine lavori promessa. */
export function ultimaFase(fasi: ReadonlyArray<FaseCrono>, fineLavori: string | null): { data: string; oltre: number } | null {
  const data = fasi.map((f) => f.previstoFine).filter((d): d is string => !!d).sort().at(-1);
  return data ? { data, oltre: fineLavori ? Math.max(0, giorniTra(fineLavori, data)) : 0 } : null;
}
