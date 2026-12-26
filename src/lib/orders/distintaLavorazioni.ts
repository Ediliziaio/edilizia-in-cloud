/**
 * La distinta delle lavorazioni: una riga per ogni voce o sottofase della commessa, per
 * i cantieri con centinaia di voci. Modulo puro: righe, filtri e totali stanno qui.
 *
 * Una voce può non avere ancora una sottofase e una sottofase può non avere una voce:
 * nella distinta ci sono tutte e due, una riga sola quando sono collegate.
 */
import { fineLavorativa, fineDaGiorni, primoLavorativo, type GiornoLavorativo, type Sottofase } from "./sottofasi";

export interface FaseDistinta {
  id: string;
  name: string;
  position?: number;
  /** L'avanzamento vero della fase: da sottofasi, a mano o dai SAL. Le righe spuntate non lo dicono. */
  percentuale?: number | null;
  status?: string | null;
  /** Le date della fase: valgono per le sue righe che non hanno date proprie (filtri e avvisi). */
  start_date?: string | null;
  end_date?: string | null;
}

/** I numeri della fase, già al netto di sconti e IVA (economiaFasi). */
export interface EconomiaDistinta {
  venduto: number;
  costoPrevisto: number;
  costoConsuntivo: number;
  /** Previsto parziale: voci senza costo e lavoro non assegnato (vedi economiaFasi). */
  costoIncompleto?: boolean;
  vociSenzaCosto?: number;
}

/**
 * Il margine di una fase nella tabella delle lavorazioni (07/12/2026, al posto del riepilogo
 * «Economia delle fasi»), con la stessa regola: sul consuntivo a fase chiusa o già oltre il
 * previsto, altrimenti sul previsto. Senza venduto, o senza il costo su cui si calcola, non
 * c'è: un 100% sarebbe un margine apparente. Con un previsto incompleto, quello previsto non c'è.
 */
export function margineFase(e: EconomiaDistinta | undefined, completata: boolean): { pct: number; su: "consuntivo" | "previsto" } | null {
  if (!e || !(e.venduto > 0)) return null;
  if (!completata && e.costoPrevisto === 0 && e.costoConsuntivo === 0) return null;
  const sulConsuntivo = completata || (e.costoPrevisto > 0 && e.costoConsuntivo > e.costoPrevisto);
  if (!sulConsuntivo && e.costoIncompleto) return null;
  const costo = sulConsuntivo ? e.costoConsuntivo : e.costoPrevisto;
  // Una fase chiusa senza un costo registrato non ha reso il 100%: mancano i costi.
  if (costo === 0) return null;
  return { pct: Math.round(((e.venduto - costo) / e.venduto) * 1000) / 10, su: sulConsuntivo ? "consuntivo" : "previsto" };
}

export interface VoceDistinta {
  id: string;
  phase_id: string;
  position: number;
  descrizione: string;
  unita: string | null;
  quantita: number;
  costo_manodopera: number;
  costo_materiali: number;
  importo: number | null;
  origine_codice: string | null;
  subphase_id: string | null;
}

export interface RigaDistinta {
  key: string;
  faseId: string;
  faseNome: string;
  sottofaseId: string | null;
  voceId: string | null;
  codice: string | null;
  descrizione: string;
  quantita: number | null;
  unita: string | null;
  /** Date proprie della riga (della sottofase): le sole che si scrivono. */
  inizio: string | null;
  fine: string | null;
  /**
   * Date della fase. Una riga senza date proprie segue la sua fase: prima risultava «senza
   * date» e mai «in ritardo» anche con la fase scaduta (collaudo 23/11/2026). Servono solo a
   * filtri e avvisi, mai alle scritture, che passano da `inizio`/`fine`.
   */
  inizioFase?: string | null;
  fineFase?: string | null;
  giorni: number | null;
  /** Giorni di lavoro dichiarati dai rapportini approvati. */
  giorniLavorati: number;
  /** Dal primo rapportino approvato che la dichiara. */
  iniziata: boolean;
  fatta: boolean;
  /** A che punto è, 0–100. */
  percentuale: number;
  quantitaFatta: number | null;
  /** Costi unitari scritti sulla voce; 0 se non ha una voce. */
  costoManodopera: number;
  costoMateriali: number;
  /** Primo giorno di lavoro dai rapportini approvati. */
  iniziataIl: string | null;
  risorse: number | null;
  inParallelo: boolean;
  venduto: number | null;
  /** Null se la riga non ha una voce o la voce non ha costi: non è un costo zero. */
  previsto: number | null;
}

export type FiltroDistinta = "tutte" | "da_fare" | "settimana" | "senza_date" | "senza_previsto" | "in_ritardo";

export const FILTRI_DISTINTA: ReadonlyArray<{ value: FiltroDistinta; label: string; soloCosti?: boolean }> = [
  { value: "tutte", label: "Tutte" },
  { value: "da_fare", label: "Da fare" },
  { value: "settimana", label: "Questa settimana" },
  { value: "senza_date", label: "Senza date" },
  { value: "senza_previsto", label: "Senza previsto", soloCosti: true },
  { value: "in_ritardo", label: "In ritardo" },
];

const arrotonda = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Dalle commesse nate da un preventivo il campo contiene il numero del preventivo, uguale
 * per tutte le voci: non è il codice della lavorazione e non va mostrato come tale.
 */
function codiciVeri(voci: ReadonlyArray<VoceDistinta>): boolean {
  const codici = new Set(voci.map((v) => v.origine_codice).filter(Boolean));
  return codici.size > 1;
}

export function righeDistinta(
  fasi: ReadonlyArray<FaseDistinta>,
  sottofasiDi: ReadonlyMap<string, ReadonlyArray<Sottofase>>,
  voci: ReadonlyArray<VoceDistinta>,
): RigaDistinta[] {
  const mostraCodici = codiciVeri(voci);
  const vociDi = new Map<string, VoceDistinta[]>();
  for (const v of voci) vociDi.set(v.phase_id, [...(vociDi.get(v.phase_id) ?? []), v]);

  return fasi.flatMap((fase) => {
    const sottofasi = sottofasiDi.get(fase.id) ?? [];
    const perId = new Map(sottofasi.map((s) => [s.id, s]));
    const vociFase = [...(vociDi.get(fase.id) ?? [])].sort((a, b) => a.position - b.position);
    const conVoce = new Set(vociFase.map((v) => v.subphase_id).filter(Boolean));

    const daVoci = vociFase.map((v): RigaDistinta => {
      const s = v.subphase_id ? perId.get(v.subphase_id) : undefined;
      // Una sottofase rinominata a mano mostra il suo nome; quella nata dalla voce il testo intero.
      const rinominata = !!s && !v.descrizione.startsWith(s.name) && !s.name.includes("…");
      const costo = arrotonda(v.quantita * ((v.costo_manodopera || 0) + (v.costo_materiali || 0)));
      return {
        key: `v:${v.id}`,
        faseId: fase.id,
        faseNome: fase.name,
        sottofaseId: s?.id ?? null,
        voceId: v.id,
        codice: mostraCodici ? v.origine_codice : null,
        descrizione: rinominata ? s.name : v.descrizione,
        quantita: v.quantita,
        unita: v.unita,
        inizio: s?.data_inizio ?? null,
        fine: s?.data_fine ?? null,
        inizioFase: fase.start_date ?? null,
        fineFase: fase.end_date ?? null,
        giorni: s?.giorni ?? null,
        giorniLavorati: s?.giorni_lavorati ?? 0,
        iniziata: !!s?.iniziata_il,
        // Una voce senza sottofase segue la fase: con la fase finita non resta «da fare».
        fatta: s?.fatta ?? (fase.status === "completata" || Number(fase.percentuale) >= 100),
        percentuale: s ? (s.fatta ? 100 : Number(s.percentuale) || 0) : fase.status === "completata" || Number(fase.percentuale) >= 100 ? 100 : 0,
        quantitaFatta: s?.quantita_fatta ?? null,
        costoManodopera: Number(v.costo_manodopera) || 0,
        costoMateriali: Number(v.costo_materiali) || 0,
        iniziataIl: s?.iniziata_il ?? null,
        risorse: s?.risorse ?? null,
        inParallelo: !!s?.in_parallelo,
        venduto: v.importo,
        previsto: costo > 0 ? costo : null,
      };
    });
    const soloSottofasi = sottofasi.filter((s) => !conVoce.has(s.id)).map((s): RigaDistinta => ({
      key: `s:${s.id}`,
      faseId: fase.id,
      faseNome: fase.name,
      sottofaseId: s.id,
      voceId: null,
      codice: null,
      descrizione: s.name,
      quantita: null,
      unita: null,
      inizio: s.data_inizio ?? null,
      fine: s.data_fine ?? null,
      inizioFase: fase.start_date ?? null,
      fineFase: fase.end_date ?? null,
      giorni: s.giorni ?? null,
      giorniLavorati: s.giorni_lavorati ?? 0,
      iniziata: !!s.iniziata_il,
      fatta: s.fatta,
      percentuale: s.fatta ? 100 : Number(s.percentuale) || 0,
      quantitaFatta: s.quantita_fatta ?? null,
      costoManodopera: 0,
      costoMateriali: 0,
      iniziataIl: s.iniziata_il ?? null,
      risorse: s.risorse ?? null,
      inParallelo: !!s.in_parallelo,
      venduto: null,
      previsto: null,
    }));
    // Prima le righe con la sottofase, nel loro ordine: è quello che Su e Giù cambiano. Poi le voci ancora senza.
    const posto = new Map(sottofasi.map((x) => [x.id, x.position]));
    const conPosto = [...daVoci.filter((r) => r.sottofaseId), ...soloSottofasi]
      .sort((a, b) => (posto.get(a.sottofaseId!) ?? 0) - (posto.get(b.sottofaseId!) ?? 0));
    return [...conPosto, ...daVoci.filter((r) => !r.sottofaseId)];
  });
}

const piuGiorni = (giorno: string, n: number) => {
  const d = new Date(`${giorno}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Le date spostate di N giorni di calendario; senza data la riga resta com'è. */
export function dateSpostate(
  righe: ReadonlyArray<Pick<RigaDistinta, "sottofaseId" | "inizio" | "fine" | "giorni" | "fatta">>,
  giorni: number,
): Array<{ id: string; data_inizio: string | null; data_fine: string | null; giorni: number | null }> {
  return righe
    .filter((r) => r.sottofaseId && !r.fatta && (r.inizio || r.fine))
    .map((r) => ({ id: r.sottofaseId!, data_inizio: r.inizio ? piuGiorni(r.inizio, giorni) : null, data_fine: r.fine ? piuGiorni(r.fine, giorni) : null, giorni: r.giorni }));
}

/** La fine che vale per la riga: la sua, altrimenti quella della fase. */
export const fineEffettiva = (r: Pick<RigaDistinta, "fine" | "fineFase">): string | null => r.fine ?? r.fineFase ?? null;
const inizioEffettivo = (r: Pick<RigaDistinta, "inizio" | "inizioFase">): string | null => r.inizio ?? r.inizioFase ?? null;

export function rispettaFiltro(r: RigaDistinta, filtro: FiltroDistinta, oggi: string): boolean {
  const fine = fineEffettiva(r);
  const inizio = inizioEffettivo(r);
  switch (filtro) {
    case "da_fare": return !r.fatta;
    // Da fare e già cominciata, oppure in programma entro sette giorni: quello su cui si lavora adesso.
    case "settimana": return !r.fatta && (r.percentuale > 0 || r.iniziata || (!!inizio && inizio <= piuGiorni(oggi, 7)));
    case "senza_date": return !r.fatta && !fine;
    case "senza_previsto": return r.voceId !== null && r.previsto === null;
    case "in_ritardo": return !r.fatta && !!fine && fine < oggi;
    default: return true;
  }
}

const normalizza = (s: string) => s.toLocaleLowerCase("it-IT").normalize("NFD").replace(/\p{M}/gu, "");

/** Ogni parola cercata deve comparire, in qualunque ordine, nella descrizione o nel codice. */
export function filtraDistinta(
  righe: ReadonlyArray<RigaDistinta>,
  opzioni: { testo?: string; faseId?: string | null; filtro?: FiltroDistinta; oggi: string },
): RigaDistinta[] {
  const parole = normalizza(opzioni.testo ?? "").split(/\s+/).filter(Boolean);
  return righe.filter((r) => {
    if (opzioni.faseId && r.faseId !== opzioni.faseId) return false;
    if (!rispettaFiltro(r, opzioni.filtro ?? "tutte", opzioni.oggi)) return false;
    if (parole.length === 0) return true;
    const testo = normalizza(`${r.codice ?? ""} ${r.descrizione}`);
    return parole.every((p) => testo.includes(p));
  });
}

export interface TotaliDistinta {
  righe: number;
  fatte: number;
  venduto: number;
  previsto: number;
  /** Righe con una voce ma senza costo previsto: il previsto è parziale. */
  senzaPrevisto: number;
}

export function totaliDistinta(righe: ReadonlyArray<RigaDistinta>): TotaliDistinta {
  const t: TotaliDistinta = { righe: righe.length, fatte: 0, venduto: 0, previsto: 0, senzaPrevisto: 0 };
  for (const r of righe) {
    if (r.fatta) t.fatte += 1;
    t.venduto += r.venduto ?? 0;
    t.previsto += r.previsto ?? 0;
    if (r.voceId !== null && r.previsto === null) t.senzaPrevisto += 1;
  }
  t.venduto = arrotonda(t.venduto);
  t.previsto = arrotonda(t.previsto);
  return t;
}

export function contaFiltri(righe: ReadonlyArray<RigaDistinta>, oggi: string): Record<FiltroDistinta, number> {
  const conti: Record<FiltroDistinta, number> = { tutte: righe.length, da_fare: 0, settimana: 0, senza_date: 0, senza_previsto: 0, in_ritardo: 0 };
  for (const r of righe) {
    for (const f of ["da_fare", "settimana", "senza_date", "senza_previsto", "in_ritardo"] as const) {
      if (rispettaFiltro(r, f, oggi)) conti[f] += 1;
    }
  }
  return conti;
}

/** Oltre questa soglia si parte dalla distinta: le schede una sotto l'altra non si scorrono più. */
export const SOGLIA_DISTINTA = 30;

export const distintaConsigliata = (righe: number) => righe > SOGLIA_DISTINTA;

/** Una data scritta a mano è valida se la fine non viene prima dell'inizio. */
export function dateValide(inizio: string | null, fine: string | null): boolean {
  return !inizio || !fine || fine >= inizio;
}

/**
 * Le date in blocco: quelle scritte sostituiscono, le altre restano. Il database rifiuta una
 * riga incoerente e il salvataggio si fermerebbe a metà: si controlla tutto prima di inviare.
 */
export function pianoInBlocco(
  righe: ReadonlyArray<Pick<RigaDistinta, "sottofaseId" | "descrizione" | "inizio" | "fine" | "giorni">>,
  inizio: string | null,
  fine: string | null,
): { passi: Array<{ id: string; data_inizio: string | null; data_fine: string | null; giorni: number | null }>; incoerenti: string[] } {
  const passi: Array<{ id: string; data_inizio: string | null; data_fine: string | null; giorni: number | null }> = [];
  const incoerenti: string[] = [];
  for (const r of righe) {
    if (!r.sottofaseId) continue;
    const dataInizio = inizio ?? r.inizio;
    const dataFine = fine ?? r.fine;
    if (!dateValide(dataInizio, dataFine)) incoerenti.push(r.descrizione);
    else passi.push({ id: r.sottofaseId, data_inizio: dataInizio, data_fine: dataFine, giorni: r.giorni });
  }
  return { passi, incoerenti };
}

/**
 * Le righe scelte una dopo l'altra, dalla data indicata, contando solo i giorni di lavoro. I giorni
 * scritti valgono per tutte; altrimenti quelli della riga. Le righe già fatte e quelle senza giorni restano fuori.
 */
export function dateInFila(
  righe: ReadonlyArray<Pick<RigaDistinta, "sottofaseId" | "descrizione" | "giorni" | "fatta">>,
  inizio: string,
  giorni: number | null,
  lavorativo: GiornoLavorativo,
): { passi: Array<{ id: string; data_inizio: string; data_fine: string; giorni: number }>; senzaGiorni: string[] } {
  const passi: Array<{ id: string; data_inizio: string; data_fine: string; giorni: number }> = [];
  const senzaGiorni: string[] = [];
  let cursore = primoLavorativo(inizio, lavorativo);
  for (const r of righe) {
    if (!r.sottofaseId || r.fatta) continue;
    const durata = giorni ?? r.giorni;
    if (!durata || durata < 1) { senzaGiorni.push(r.descrizione); continue; }
    const fine = fineLavorativa(cursore, durata, lavorativo);
    passi.push({ id: r.sottofaseId, data_inizio: cursore, data_fine: fine, giorni: durata });
    cursore = primoLavorativo(fineDaGiorni(fine, 2), lavorativo);
  }
  return { passi, senzaGiorni };
}

/** La fase su cui si lavora oggi: la prima in corso o in ritardo, altrimenti la prima ancora da finire. */
export function faseDiOggi(fasi: ReadonlyArray<Pick<FaseDistinta, "id" | "status" | "percentuale"> & { end_date?: string | null }>, oggi: string): string | null {
  const daFinire = fasi.filter((f) => f.status !== "completata" && !(Number(f.percentuale) >= 100));
  return (daFinire.find((f) => f.status === "in_corso" || (!!f.end_date && f.end_date < oggi)) ?? daFinire[0])?.id ?? null;
}

/** Il nuovo ordine di una fase spostando una sottofase di un posto; null se è già in cima o in fondo. */
export function ordineSpostando(ids: ReadonlyArray<string>, id: string, verso: -1 | 1): string[] | null {
  const i = ids.indexOf(id);
  const j = i + verso;
  if (i < 0 || j < 0 || j >= ids.length) return null;
  const nuovo = [...ids];
  [nuovo[i], nuovo[j]] = [nuovo[j], nuovo[i]];
  return nuovo;
}

/** Lo stato di una voce in parole: quello che ne dicono spunta e rapportini. */
export function statoVoce(r: Pick<RigaDistinta, "fatta" | "iniziata" | "giorniLavorati" | "giorni"> & { percentuale?: number }): { testo: string; tono: "fatta" | "corso" | "fare" } {
  if (r.fatta) return { testo: "Fatta", tono: "fatta" };
  if (r.percentuale) return { testo: `${r.percentuale}%`, tono: "corso" };
  if (r.iniziata || r.giorniLavorati > 0) return { testo: r.giorni ? `${r.giorniLavorati}/${r.giorni} gg` : `${r.giorniLavorati} gg`, tono: "corso" };
  return { testo: r.giorni ? `${r.giorni} gg` : "Da fare", tono: "fare" };
}
