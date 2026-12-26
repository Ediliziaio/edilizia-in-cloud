/**
 * Il grafico del cronoprogramma (25/12/2026). Scorre dentro il suo riquadro: i nomi delle fasi restano fermi a sinistra e
 * le date in alto, così in un computo da cento fasi si sa sempre quale riga e quale giorno si sta guardando. La griglia e
 * la linea di oggi si disegnano una volta sola dietro a tutte le righe, non riga per riga.
 *
 * Un colore, un significato: grigio da fare, blu in corso, verde fatta, arancio in ritardo (come nelle Lavorazioni).
 */
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { format, parseISO } from "date-fns";
import { Check, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  aggiungiGiorni, barra, giorniTra, intervalloPrevistoFase as previsto, intervalloRealeFase as reale, ritardoFase,
  type Asse, type FaseCrono, type SottofaseCrono, type Traguardo,
} from "@/lib/orders/cronoprogramma";
import { realeSottofase, type Sottofase } from "@/lib/orders/sottofasi";
import { giorniTestata, larghezzaTempo, mesiAsse, settimanaDi, type FaseVisibile, type ScalaCrono } from "@/lib/orders/vistaCronoprogramma";
import { ETICHETTA_STATO, formatiCrono } from "./formatiCronoprogramma";
import { TrascinaFase } from "./SpostaGantt";

type Traduttore = ReturnType<typeof useT>;
const TRAGUARDO_BREVE: Record<Traguardo["tipo"], string> = {
  contratto: "Contratto",
  apertura: "Commessa aperta",
  inizio_lavori: "Inizio lavori",
  fine_lavori: "Fine lavori",
  consegna: "Consegna",
};

const COLORE = {
  da_fare: { barra: "border-slate-400 bg-card", pieno: "bg-slate-400", punto: "bg-muted-foreground/40", linea: "bg-slate-400" },
  in_corso: { barra: "border-blue-600 bg-blue-100 dark:border-blue-400 dark:bg-blue-500/25", pieno: "bg-blue-600 dark:bg-blue-400", punto: "bg-blue-600 dark:bg-blue-400", linea: "bg-blue-600 dark:bg-blue-400" },
  fatta: { barra: "border-emerald-600 bg-emerald-500", pieno: "bg-emerald-500", punto: "bg-emerald-600", linea: "bg-emerald-600" },
} as const;
/** La parte oltre la fine prevista: piena finché la fase è aperta, tenue se è storia. */
const OLTRE = { aperta: "border border-orange-500 bg-orange-300 dark:border-orange-400 dark:bg-orange-500/60", chiusa: "border border-orange-300 bg-orange-100 dark:border-orange-500/50 dark:bg-orange-500/20" } as const;
type Stato = keyof typeof COLORE;
const statoFase = (f: Pick<FaseCrono, "stato">): Stato => f.stato === "completata" ? "fatta" : f.stato === "in_corso" ? "in_corso" : "da_fare";
/** Dal computer largo la colonna porta anche le date; sotto restano nome e percentuale. */
const COLONNA = "w-[var(--nomi)]";
const DATE = "w-[5.75rem] shrink-0 text-right text-[11px] tabular-nums text-muted-foreground max-xl:hidden";

/** Una riga di sottofase: con le date (salvate o stimate) o, se non ne ha, solo il suo reale. */
type RigaSotto = Omit<SottofaseCrono, "previstoInizio" | "previstoFine"> & { previstoInizio: string | null; previstoFine: string | null };

/** Le sottofasi di una fase per il grafico: tutte, anche senza date (31/10/2026). */
function righeSottofasi(tutte: ReadonlyArray<Sottofase>, conDate: ReadonlyArray<SottofaseCrono>): RigaSotto[] {
  const perId = new Map(conDate.map((d) => [d.id, d]));
  return tutte.map((s): RigaSotto => {
    const d = perId.get(s.id);
    if (d) return d;
    const reale = realeSottofase(s);
    return {
      id: s.id, nome: s.name, fatta: s.fatta, previstoInizio: null, previstoFine: null, giorni: s.giorni ?? null,
      ritardo: 0, fuoriDallaFase: false, stimata: false, realeInizio: s.iniziata_il ?? null,
      giorniLavorati: s.giorni_lavorati ?? 0, realeFine: reale?.finita ?? null, scarto: 0,
    };
  });
}

/** Una barra tenuta dentro il grafico: quello che esce si taglia al bordo. */
function dentro(b: { left: number; width: number } | null): { left: number; width: number } | null {
  if (!b) return null;
  const da = Math.max(0, b.left), a = Math.min(100, b.left + b.width);
  return a > da ? { left: da, width: a - da } : null;
}

/**
 * Dove mettere l'etichetta di ogni traguardo: centrata sul rombo, ma tutta
 * dentro il grafico vicino ai bordi, e su una seconda riga se il traguardo
 * prima è troppo vicino (contratto e inizio lavori a pochi giorni): `vicini`, in
 * percento del grafico, è quanto occupa un'etichetta.
 */
function posizioniTraguardi(traguardi: ReadonlyArray<Traguardo>, asse: Asse, vicini: number) {
  let precedente: { centro: number; riga: 0 | 1 } | null = null;
  return traguardi.map((t) => {
    const pos = barra(t.data, t.data, asse);
    const centro = pos.left + pos.width / 2;
    const riga: 0 | 1 = precedente && precedente.riga === 0 && centro - precedente.centro < vicini ? 1 : 0;
    precedente = { centro, riga };
    const lato = centro < 10 ? "sinistra" : centro > 90 ? "destra" : "centro";
    return { t, centro, riga, lato } as const;
  });
}


/** Le misure di una fase sul grafico: uguali da computer e da telefono. */
function misureFase(f: FaseCrono, asse: Asse, oggi: string, confronto: boolean) {
  const p = previsto(f);
  const r = reale(f, oggi);
  const pb = p ? barra(p[0], p[1], asse) : null;
  const aperta = f.stato !== "completata";
  // Oltre la fine prevista: fino alla chiusura reale, o fino a oggi se la fase è ancora aperta (anche senza rapportini:
  // è passata la fine e non è chiusa). Parte da dove è cominciato il lavoro, se dopo.
  const fineOltre = aperta ? oggi : r?.[1] ?? null;
  const coda = p && !f.dateIncoerenti && fineOltre && fineOltre > p[1]
    ? barra(r && r[0] > p[1] ? r[0] : aggiungiGiorni(p[1], 1), fineOltre, asse) : null;
  const oltre = coda && coda.width > 0 ? coda : null;
  const entro = r ? barra(r[0], coda && p ? p[1] : r[1], asse) : null;
  // Nel confronto la barra è il REALE e il previsto una linea sottile sotto; altrimenti la barra è il previsto.
  const conReale = confronto && !!entro && entro.width > 0;
  const principale = conReale ? entro : pb;
  return { p, r, pb: pb && pb.width > 0 ? pb : null, aperta, oltre, conReale, principale: principale && principale.width > 0 ? principale : null };
}

/** Le stesse regole per una sottofase: il lavoro vero va dal primo giorno alla fine, o a oggi se è ancora aperta. */
function misureSottofase(s: RigaSotto, asse: Asse, oggi: string, confronto: boolean) {
  const stato: Stato = s.fatta ? "fatta" : s.realeInizio ? "in_corso" : "da_fare";
  const pb = dentro(s.previstoInizio && s.previstoFine ? barra(s.previstoInizio, s.previstoFine, asse) : null);
  const inizioReale = s.realeInizio ?? (s.fatta ? s.realeFine : null);
  const fineReale = s.realeFine ?? (s.realeInizio && oggi > s.realeInizio ? oggi : s.realeInizio);
  const fineOltre = s.fatta ? s.realeFine : s.previstoFine && oggi > s.previstoFine ? oggi : null;
  const gOltre = s.previstoFine && fineOltre && fineOltre > s.previstoFine && !s.stimata ? giorniTra(s.previstoFine, fineOltre) : 0;
  const rb = confronto && inizioReale && fineReale
    ? dentro(barra(inizioReale, gOltre && fineReale > s.previstoFine! ? (inizioReale > s.previstoFine! ? inizioReale : s.previstoFine!) : fineReale, asse))
    : null;
  const oltre = gOltre > 0 ? dentro(barra(inizioReale && confronto && inizioReale > s.previstoFine! ? inizioReale : aggiungiGiorni(s.previstoFine!, 1), fineOltre!, asse)) : null;
  return { stato, pb, rb, principale: rb ?? pb, oltre, gOltre };
}

function titoloSottofase(tr: Traduttore, s: RigaSotto, gOltre: number) {
  const { lunga, giorni } = formatiCrono(tr);
  const esito = s.realeFine ? ` · ${s.scarto > 0 ? tr("finita il {data}, {durata} dopo", { data: lunga(s.realeFine), durata: giorni(s.scarto) }) : s.scarto < 0 ? tr("finita il {data}, {durata} prima", { data: lunga(s.realeFine), durata: giorni(-s.scarto) }) : tr("finita il {data}, in tempo", { data: lunga(s.realeFine) })}` : "";
  const quando = s.previstoInizio && s.previstoFine
    ? `${lunga(s.previstoInizio)}${s.previstoFine !== s.previstoInizio ? ` → ${lunga(s.previstoFine)}` : ""}${s.giorni ? ` · ${tr("{durata} necessari", { durata: giorni(s.giorni) })}` : ""}`
    : tr("senza date");
  return `${tr("{nome}: previsto {quando}", { nome: s.nome, quando })}${s.realeInizio ? ` · ${tr("lavorata dal {data}, {durata} di lavoro", { data: lunga(s.realeInizio), durata: giorni(s.giorniLavorati) })}` : ""}${s.fatta ? esito || ` · ${tr("fatta")}` : ""}${gOltre ? ` · ${tr("+{durata} oltre la fine prevista", { durata: giorni(gOltre) })}` : ""}${s.stimata ? ` · ${tr("stimata: date non salvate")}` : ""}${s.fuoriDallaFase ? ` · ${tr("fuori dalle date della fase")}` : ""}`;
}

const periodoBreve = (breve: (d: string) => string, da: string | null, a: string | null) =>
  da && a ? (da === a ? breve(da) : `${breve(da)} – ${breve(a)}`) : da || a ? `${da ? breve(da) : "…"} – ${a ? breve(a) : "…"}` : "—";

interface Riga {
  f: FaseCrono; numero: string; sottofasi: (RigaSotto & { numero: string })[]; quante: number; aperte: boolean;
}

export interface PropsGrafico {
  fasi: ReadonlyArray<FaseVisibile>;
  sottofasiDi: ReadonlyMap<string, ReadonlyArray<Sottofase>>;
  sotto: ReadonlyMap<string, ReadonlyArray<SottofaseCrono>>;
  traguardi: ReadonlyArray<Traguardo>;
  asse: Asse;
  oggi: string;
  confronto: boolean;
  scala: ScalaCrono;
  telefono: boolean;
  /** Il contenuto del pannello che si apre toccando una fase. */
  dettaglio: (f: FaseCrono) => ReactNode;
  /** Le azioni sulle date: senza permesso non arrivano e il grafico si legge soltanto. */
  modificabile: (f: FaseCrono) => boolean;
  pianificabile: (f: FaseCrono) => boolean;
  sottofasePianificabile: (f: FaseCrono, s: { fatta: boolean; realeInizio: string | null }) => boolean;
  onPianifica: (f: FaseCrono) => void;
  onPianificaSottofase: (f: FaseCrono, id: string) => void;
  onSposta: (f: FaseCrono, delta: number) => void;
  onAllunga: (f: FaseCrono, delta: number) => void;
  anteprima: (f: FaseCrono, modo: "sposta" | "allunga", delta: number) => { dal: string; al: string } | null;
  /** Cambia quando si chiede di tornare a oggi, o di andare alla prima fase trovata. */
  vaiA: { oggi: number; prima: number };
}

export function GraficoCronoprogramma(props: PropsGrafico) {
  const { fasi, sottofasiDi, sotto, telefono } = props;
  // Sottofasi: di base aperte solo nelle fasi in corso; la freccia di una fase inverte la sua scelta.
  const [tutte, setTutte] = useState<boolean | null>(null);
  const [invertite, setInvertite] = useState<ReadonlySet<string>>(new Set());
  const inverti = (id: string) => setInvertite((prev) => { const n = new Set(prev); if (!n.delete(id)) n.add(id); return n; });
  const righe = useMemo(() => fasi.map(({ fase: f, numero, soloSottofasi }): Riga => {
    const sue = sottofasiDi.get(f.id) ?? [];
    const base = soloSottofasi ? true : tutte ?? f.stato === "in_corso";
    const aperte = sue.length > 0 && base !== invertite.has(f.id);
    return {
      f, numero: String(numero), quante: sue.length, aperte,
      sottofasi: aperte ? righeSottofasi(sue, sotto.get(f.id) ?? []).map((s, k) => ({ ...s, numero: `${numero}.${k + 1}` })).filter((s) => !soloSottofasi || soloSottofasi.has(s.id)) : [],
    };
  }), [fasi, sottofasiDi, sotto, tutte, invertite]);
  const comuni = { ...props, righe, inverti };
  if (telefono) return <GraficoTelefono {...comuni} />;
  return <GraficoComputer {...comuni} tutteAperte={righe.some((r) => r.quante > 0) && righe.every((r) => !r.quante || r.aperte)} onTutte={(v) => { setTutte(v); setInvertite(new Set()); }} />;
}

type PropsVista = PropsGrafico & { righe: Riga[]; inverti: (id: string) => void };

function FrecciaSottofasi({ r, inverti, className }: { r: Riga; inverti: (id: string) => void; className?: string }) {
  const tr = useT();
  if (!r.quante) return <span className={cn("w-5 shrink-0", className)} />;
  return (
    <button type="button" onClick={() => inverti(r.f.id)} aria-expanded={r.aperte}
      aria-label={tr(r.aperte ? "Nascondi le sottofasi di {nome}" : "Mostra le sottofasi di {nome}", { nome: r.f.nome })}
      title={tr("{n} sottofasi", { n: r.quante })}
      className={cn("tap-compact flex h-6 w-5 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted", className)}>
      {r.aperte ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
    </button>
  );
}

/** Verde se finita, arancio se in ritardo: come nella colonna delle fasi delle Lavorazioni. */
const classePercentuale = (f: FaseCrono) => f.stato === "completata" ? "text-emerald-700 dark:text-emerald-400"
  : ritardoFase(f) ? "font-semibold text-orange-800 dark:text-orange-300" : "text-muted-foreground";
const classePunto = (f: FaseCrono) => f.stato !== "completata" && ritardoFase(f) ? "bg-orange-600" : COLORE[statoFase(f)].punto;

function etichettaFase(tr: Traduttore, f: FaseCrono) {
  const rit = ritardoFase(f);
  const durata = rit ? formatiCrono(tr).giorni(rit.giorni) : "";
  return `${f.nome}: ${tr(ETICHETTA_STATO[f.stato])}, ${f.avanzamento}%${rit ? `, ${tr(f.stato === "completata" ? "scostamento storico di {durata}" : rit.su === "fine" ? "in ritardo di {durata}" : "inizio in ritardo di {durata}", { durata })}` : ""}`;
}
const scrittaRitardo = (tr: Traduttore, f: FaseCrono) => {
  const rit = ritardoFase(f);
  return rit ? tr(rit.su === "inizio" ? "inizio +{n} gg" : "+{n} gg", { n: rit.giorni }) : null;
};

/** Le barre di una fase: la principale con l'avanzamento dentro, il previsto sotto nel confronto, la coda oltre la fine. */
function BarreFase({ f, m, aperte, bassa }: { f: FaseCrono; m: ReturnType<typeof misureFase>; aperte: boolean; bassa?: boolean }) {
  const tr = useT();
  const { lunga, giorni } = formatiCrono(tr);
  const stato = statoFase(f);
  const { p, r, pb, conReale, principale, oltre, aperta } = m;
  const titolo = conReale ? (f.realeFine ? tr("Reale: dal {da} al {a}", { da: lunga(r![0]), a: lunga(f.realeFine) }) : tr("Reale: dal {da}", { da: lunga(r![0]) }))
    : p ? tr("Previsto: {da} → {a} · {perc}%", { da: lunga(p[0]), a: lunga(p[1]), perc: f.avanzamento }) : tr("Date da verificare"); // con date incoerenti p è null
  const posto = bassa ? "top-0.5 h-2" : aperte ? "top-3 h-[3px]" : "top-1.5 h-4";
  // La coda è più sottile della barra: dieci fasi in ritardo non devono coprire tutto il resto.
  const postoCoda = bassa ? "top-1 h-1" : aperte ? posto : "top-[11px] h-1.5";
  return <>
    {principale && (aperte && !bassa ? (
      // Fase aperta: una parentesi che abbraccia le sue sottofasi.
      <span data-testid={conReale ? `reale-${f.id}` : `previsto-${f.id}`} className={cn("absolute rounded-full", posto, COLORE[stato].linea)} style={{ left: `${principale.left}%`, width: `${principale.width}%` }} title={titolo}>
        <span aria-hidden="true" className={cn("absolute left-0 top-0 h-2 w-[3px] rounded-b", COLORE[stato].linea)} />
        <span aria-hidden="true" className={cn("absolute right-0 top-0 h-2 w-[3px] rounded-b", COLORE[stato].linea)} />
      </span>
    ) : (
      <span data-testid={conReale ? `reale-${f.id}` : `previsto-${f.id}`} className={cn("absolute overflow-hidden rounded border", posto, COLORE[stato].barra)}
        style={{ left: `${principale.left}%`, width: `${principale.width}%` }} title={titolo}>
        {stato !== "fatta" && !conReale && <span className={cn("block h-full", COLORE[stato].pieno)} style={{ width: `${f.avanzamento}%` }} />}
      </span>
    ))}
    {conReale && pb && (
      <span data-testid={`previsto-${f.id}`} aria-hidden="true" className={cn("absolute h-[3px] rounded-full bg-slate-400", bassa ? "top-3" : "top-[25px]")} style={{ left: `${pb.left}%`, width: `${pb.width}%` }} />
    )}
    {oltre && (
      <span data-testid={`oltre-${f.id}`} className={cn("absolute rounded-r", postoCoda, aperta ? OLTRE.aperta : OLTRE.chiusa)}
        style={{ left: `${oltre.left}%`, width: `${oltre.width}%` }}
        title={tr(aperta ? "Oltre la fine prevista: +{durata}, ancora aperta" : "Oltre la fine prevista: +{durata}", { durata: giorni(f.ritardoFine) })} />
    )}
  </>;
}

/** Una sottofase: una barra sola, piena se fatta, tratteggiata se stimata; la coda arancio va oltre la fine prevista. */
function BarreSottofase({ s, m, titolo, bassa }: { s: RigaSotto; m: ReturnType<typeof misureSottofase>; titolo: string; bassa?: boolean }) {
  const posto = bassa ? "top-0.5 h-1.5" : "top-1.5 h-3";
  return <>
    {m.principale && (
      <span data-testid={m.rb ? `sottofase-lavoro-${s.id}` : `sottofase-barra-${s.id}`}
        className={cn("absolute rounded border", posto, COLORE[m.stato].barra, !m.rb && s.stimata && "border-dashed bg-card", s.fuoriDallaFase && "ring-1 ring-orange-400")}
        style={{ left: `${m.principale.left}%`, width: `${m.principale.width}%` }} title={titolo} />
    )}
    {m.rb && m.pb && (
      <span data-testid={`sottofase-barra-${s.id}`} aria-hidden="true" className={cn("absolute h-0.5 rounded-full bg-slate-400", bassa ? "top-2.5" : "top-5")}
        style={{ left: `${m.pb.left}%`, width: `${m.pb.width}%` }} title={titolo} />
    )}
    {m.oltre && (
      <span data-testid={`sottofase-oltre-${s.id}`} aria-hidden="true" className={cn("absolute rounded-r", bassa ? "top-1 h-0.5" : "top-[9px] h-1.5", s.fatta ? OLTRE.chiusa : OLTRE.aperta)}
        style={{ left: `${m.oltre.left}%`, width: `${m.oltre.width}%` }} />
    )}
  </>;
}

function GraficoComputer(props: PropsVista & { tutteAperte: boolean; onTutte: (aperte: boolean) => void }) {
  const { righe, inverti, traguardi, asse, oggi, confronto, scala, vaiA, tutteAperte, onTutte } = props;
  const tr = useT();
  const { breve, lunga } = formatiCrono(tr);
  const riquadro = useRef<HTMLDivElement>(null);
  const testa = useRef<HTMLDivElement>(null);
  const larghezza = larghezzaTempo(scala, asse.giorni);
  const mesi = useMemo(() => mesiAsse(asse), [asse]);
  const numeri = useMemo(() => giorniTestata(asse, scala), [asse, scala]);
  const fineSettimana = useMemo(() => {
    if (asse.giorni > 430) return [];
    return Array.from({ length: asse.giorni }, (_, i) => aggiungiGiorni(asse.da, i))
      .filter((d, i) => { const g = new Date(`${d}T12:00:00Z`).getUTCDay(); return g === 6 || (g === 0 && i === 0); });
  }, [asse]);
  const settimana = settimanaDi(oggi);
  // I numeri che finirebbero sotto l'etichetta «oggi».
  const copertiDaOggi = Math.max(1, (36 * asse.giorni) / larghezza);
  const oggiDentro = oggi >= asse.da && oggi <= asse.a;
  const mezzo = (d: string) => { const b = barra(d, d, asse); return b.left + b.width / 2; };
  const fineLavori = traguardi.find((t) => t.tipo === "fine_lavori" && t.data >= asse.da && t.data <= asse.a);
  const etichette = posizioniTraguardi(traguardi.filter((t) => t.tipo !== "consegna" && t.data >= asse.da && t.data <= asse.a), asse, Math.min(32, (130 / larghezza) * 100));

  /** Porta un giorno in vista a un terzo del riquadro; con `soloSeFuori` non si muove se già si vede. */
  const alGiorno = useCallback((giorno: string, soloSeFuori = false) => {
    const el = riquadro.current, colonna = testa.current?.firstElementChild as HTMLElement | null;
    if (!el || !colonna) return;
    const vista = el.clientWidth - colonna.offsetWidth;
    const x = (giorniTra(asse.da, giorno) / asse.giorni) * (el.scrollWidth - colonna.offsetWidth);
    if (soloSeFuori && x >= el.scrollLeft && x <= el.scrollLeft + vista - 24) return;
    el.scrollLeft = Math.max(0, x - vista / 3);
  }, [asse]);
  const allaFase = useCallback((id: string | undefined) => {
    const el = riquadro.current, riga = id ? el?.querySelector<HTMLElement>(`[data-fase="${CSS.escape(id)}"]`) : null;
    if (el && riga) el.scrollTop = Math.max(0, riga.offsetTop - (testa.current?.offsetHeight ?? 0));
  }, []);

  // Si apre su oggi e, dopo le fasi già fatte, sulla prima da chiudere. Un cantiere finito parte dall'inizio.
  const primaAperta = righe.find((r) => r.f.stato !== "completata")?.f.id;
  const aperto = useRef(false);
  useEffect(() => {
    if (oggiDentro && (primaAperta || righe.length === 0)) alGiorno(oggi); else if (riquadro.current) riquadro.current.scrollLeft = 0;
    if (!aperto.current) { aperto.current = true; allaFase(primaAperta); }
    // Solo quando cambia il disegno del tempo: un salvataggio o un filtro non devono spostare niente.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scala, confronto, asse.da, asse.giorni]);
  useEffect(() => {
    if (!vaiA.oggi) return;
    alGiorno(oggi);
    allaFase((righe.find((r) => r.f.stato !== "completata" && r.f.previstoInizio && r.f.previstoFine && r.f.previstoInizio <= settimana.a && r.f.previstoFine >= settimana.da) ?? righe.find((r) => r.f.stato !== "completata"))?.f.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vaiA.oggi]);
  useEffect(() => {
    const prima = righe[0]?.f;
    const giorno = prima && (prima.realeInizio && confronto ? prima.realeInizio : prima.previstoInizio);
    if (vaiA.prima && giorno) alGiorno(giorno, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vaiA.prima]);

  const cella = cn("sticky left-0 z-10 flex shrink-0 items-center border-r bg-card", COLONNA);
  return (
    <div ref={riquadro} role="region" aria-label={tr("Grafico delle fasi, scorrimento orizzontale")} tabIndex={0}
      className="relative max-h-[max(24rem,calc(100dvh-17rem))] overflow-auto overscroll-x-contain rounded-xl border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <div className="relative w-full [--nomi:20rem] xl:[--nomi:26rem]" style={{ minWidth: `calc(${larghezza}px + var(--nomi))` }}>
        {/* Testata: i mesi e sotto i giorni; resta ferma mentre si scorre. */}
        <div ref={testa} className="sticky top-0 z-20 flex border-b bg-card text-[11px] text-muted-foreground">
          <div className={cn(cella, "z-30 gap-1 px-2 font-semibold")}>
            <span className="min-w-0 flex-1 truncate">{tr("Fase")}</span>
            {righe.some((r) => r.quante > 0) && (
              <button type="button" onClick={() => onTutte(!tutteAperte)} title={tr(tutteAperte ? "Chiudi tutte le sottofasi" : "Apri tutte le sottofasi")} aria-label={tr(tutteAperte ? "Chiudi tutte le sottofasi" : "Apri tutte le sottofasi")}
                className="tap-compact flex size-6 shrink-0 items-center justify-center rounded hover:bg-muted hover:text-foreground">
                {tutteAperte ? <ChevronsDownUp className="size-3.5" /> : <ChevronsUpDown className="size-3.5" />}
              </button>
            )}
            <span className={DATE}>{tr("Previsto")}</span>
            <span className="w-11 shrink-0 pr-1 text-right">%</span>
          </div>
          <div className="relative h-11 flex-1">
            {mesi.map((m) => (
              <span key={m.data} className="absolute top-0 flex h-5 items-center border-l" style={{ left: `${m.left}%`, width: `${m.width}%` }}>
                {(m.width / 100) * larghezza >= 34 && <span className="sticky left-[var(--nomi)] truncate px-1.5 font-semibold capitalize text-foreground">{format(parseISO(m.data), "MMM yy", { locale: dateFnsCampo() })}</span>}
              </span>
            ))}
            {numeri.map((d) => (
              <span key={d} className={cn("absolute top-[22px] -translate-x-1/2 tabular-nums", Math.abs(giorniTra(oggi, d)) < copertiDaOggi && "invisible")} style={{ left: `${mezzo(d)}%` }}>{Number(d.slice(8))}</span>
            ))}
            {oggiDentro && <span className="absolute top-[21px] -translate-x-1/2 whitespace-nowrap rounded bg-primary px-1.5 text-[11px] font-semibold leading-[18px] text-primary-foreground" style={{ left: `${mezzo(oggi)}%` }}>{tr("oggi")} {Number(oggi.slice(8))}</span>}
          </div>
        </div>

        <div className="relative">
          {/* La griglia, una volta sola dietro a tutte le righe */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 flex">
            <div className={cn("shrink-0", COLONNA)} />
            <div className="relative flex-1 overflow-hidden">
              {fineSettimana.map((d) => { const b = barra(d, new Date(`${d}T12:00:00Z`).getUTCDay() === 6 ? aggiungiGiorni(d, 1) : d, asse); return <span key={d} className="absolute inset-y-0 bg-muted/50" style={{ left: `${b.left}%`, width: `${b.width}%` }} />; })}
              {oggiDentro && (() => { const b = dentro(barra(settimana.da < asse.da ? asse.da : settimana.da, settimana.a, asse)); return b && <span className="absolute inset-y-0 bg-primary/[0.06]" style={{ left: `${b.left}%`, width: `${b.width}%` }} />; })()}
              {mesi.map((m) => <span key={m.data} className="absolute inset-y-0 w-px bg-border" style={{ left: `${m.left}%` }} />)}
            </div>
          </div>

          {etichette.length > 0 && <div className="relative flex border-b">
            <div className={cn(cella, "px-2 text-xs text-muted-foreground")}>{tr("Traguardi")}</div>
            <div className={cn("relative flex-1", etichette.some((x) => x.riga === 1) ? "h-11" : "h-8")}>
              {etichette.map(({ t, centro, riga, lato }) => (
                <span key={`${t.tipo}-${t.data}`} title={`${tr(t.etichetta)}: ${lunga(t.data)}`}
                  className={cn("absolute top-1 flex flex-col", lato === "centro" ? "items-center" : lato === "sinistra" ? "items-start" : "items-end")}
                  // il rombo (10 px) resta sul suo giorno; l'etichetta non esce dal grafico
                  style={{ left: `${centro}%`, transform: lato === "centro" ? "translateX(-50%)" : lato === "sinistra" ? "translateX(-5px)" : "translateX(calc(-100% + 5px))" }}>
                  <span aria-hidden="true" className={cn("size-2.5 rotate-45", t.tipo === "contratto" || t.tipo === "apertura" ? "bg-primary" : "bg-slate-500")} />
                  <span className={cn("whitespace-nowrap text-[10px] leading-3 text-muted-foreground", riga === 1 ? "mt-3.5" : "mt-0.5")}>{tr(TRAGUARDO_BREVE[t.tipo])} {breve(t.data)}</span>
                </span>
              ))}
            </div>
          </div>}

          {righe.map((r) => <RigaFase key={r.f.id} r={r} inverti={inverti} {...props} cella={cella} alGiorno={alGiorno} />)}

          {/* Oggi e la fine lavori promessa: due linee sopra le barre, da cima a fondo */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[1] flex">
            <div className={cn("shrink-0", COLONNA)} />
            <div className="relative flex-1">
              {fineLavori && <span className="absolute inset-y-0 border-l border-dashed border-slate-500" style={{ left: `${mezzo(fineLavori.data)}%` }} />}
              {oggiDentro && <span className="absolute inset-y-0 -ml-px w-0.5 bg-primary" style={{ left: `${mezzo(oggi)}%` }} />}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function RigaFase({ r, inverti, cella, alGiorno, ...props }: PropsVista & { r: Riga; cella: string; alGiorno: (giorno: string, soloSeFuori?: boolean) => void }) {
  const { asse, oggi, confronto, dettaglio, modificabile, pianificabile, sottofasePianificabile, onPianifica, onPianificaSottofase, onSposta, onAllunga, anteprima } = props;
  const tr = useT();
  const { breve, lunga } = formatiCrono(tr);
  const { f, numero, aperte } = r;
  const m = misureFase(f, asse, oggi, confronto);
  const ritardo = scrittaRitardo(tr, f);
  const fineEtichetta = m.oltre ? m.oltre.left + m.oltre.width : m.pb ? m.pb.left + m.pb.width : null;
  return (
    <Fragment>
      <div data-fase={f.id} className="group/fase relative flex h-8 border-b last:border-b-0">
        <div className={cn(cella, "px-1")}>
          <FrecciaSottofasi r={r} inverti={inverti} />
          <Popover>
            <PopoverTrigger asChild>
              <button type="button" aria-label={etichettaFase(tr, f)} title={f.nome} onClick={() => { const g = confronto && f.realeInizio ? f.realeInizio : f.previstoInizio; if (g) alGiorno(g, true); }}
                className="tap-compact flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded px-1 text-left text-[13px] outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">
                <span className="w-5 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">{numero}</span>
                <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", classePunto(f))} />
                <span className="min-w-0 flex-1 truncate font-medium">{f.nome}</span>
                <span className={DATE}>{periodoBreve(breve, f.previstoInizio, f.previstoFine)}</span>
                <span className={cn("w-10 shrink-0 text-right text-xs tabular-nums", classePercentuale(f))}>{f.avanzamento}%</span>
              </button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-80">{dettaglio(f)}</PopoverContent>
          </Popover>
        </div>
        <div data-tempo className="relative flex-1 group-hover/fase:bg-muted/40">
          {modificabile(f) && m.pb && (
            <TrascinaFase fase={f} left={m.pb.left} width={m.pb.width} giorni={asse.giorni} proponi={(d) => onSposta(f, d)} allunga={(d) => onAllunga(f, d)}
              anteprima={(modo, d) => anteprima(f, modo, d)} />
          )}
          {!m.p && !f.realeInizio && !f.realeFine && (
            <span className="sticky left-[var(--nomi)] z-[2] ml-1 inline-flex h-full items-center">
              {pianificabile(f)
                ? <button type="button" className="tap-compact rounded px-2 py-0.5 text-xs font-medium text-blue-700 hover:underline dark:text-blue-300"
                    aria-label={tr("Pianifica {nome}", { nome: f.nome })} onClick={() => onPianifica(f)}>{tr("Pianifica")}</button>
                : <span className="px-2 text-xs text-muted-foreground">{tr("Senza date")}</span>}
            </span>
          )}
          <BarreFase f={f} m={m} aperte={aperte} />
          {ritardo && fineEtichetta != null && (
            <span className={cn("absolute top-1.5 whitespace-nowrap text-[11px] font-semibold leading-4 tabular-nums", m.aperta ? "text-orange-800 dark:text-orange-300" : "text-muted-foreground", modificabile(f) && !m.oltre ? "pl-3" : "pl-1.5")}
              style={fineEtichetta > 92 ? { right: `${100 - (m.oltre ?? m.pb)!.left}%`, paddingRight: 6 } : { left: `${fineEtichetta}%` }} title={m.aperta ? tr("Ritardo aperto") : tr("Scostamento storico")}>{ritardo}</span>
          )}
          {f.realeFine && !f.realeInizio && (
            <span data-testid={`chiusura-${f.id}`} title={tr("Chiusura registrata {data} · inizio non rilevato", { data: lunga(f.realeFine) })} className="absolute top-[18px] flex items-center gap-1 text-[10px] text-emerald-800 dark:text-emerald-400"
              style={{ left: `${Math.min(98, barra(f.realeFine, f.realeFine, asse).left)}%`, transform: f.realeFine > asse.a ? "translateX(-100%)" : undefined }}>
              <span aria-hidden="true" className="size-2 shrink-0 rotate-45 bg-emerald-700" />
              {(f.realeFine < asse.da || f.realeFine > asse.a) && <span className="whitespace-nowrap">{f.realeFine > asse.a ? "→" : "←"} {lunga(f.realeFine)}</span>}
            </span>
          )}
        </div>
      </div>
      {r.sottofasi.map((s) => {
        const ms = misureSottofase(s, asse, oggi, confronto);
        const titolo = titoloSottofase(tr, s, ms.gOltre);
        const puo = sottofasePianificabile(f, s);
        const apri = () => onPianificaSottofase(f, s.id);
        const scritto = <>
          <span className="w-8 shrink-0 text-right text-[11px] tabular-nums text-muted-foreground">{s.numero}</span>
          <span aria-hidden="true" className={cn("size-1.5 shrink-0 rounded-full", ms.gOltre > 0 && !s.fatta ? "bg-orange-600" : COLORE[ms.stato].punto)} />
          <span className="min-w-0 flex-1 truncate">{s.nome}</span>
          <span className={cn(DATE, s.stimata && "italic")}>{periodoBreve(breve, s.previstoInizio, s.previstoFine)}</span>
          <span className="flex w-10 shrink-0 justify-end">{s.fatta && <Check aria-label={tr("fatta")} className="size-3.5 text-emerald-600" />}</span>
        </>;
        return (
          <div key={s.id} data-testid={`sottofase-${s.id}`} className="relative flex h-6 border-b last:border-b-0">
            <div className={cn(cella, "pl-6 pr-1 text-xs text-foreground/80")}>
              {puo
                ? <button type="button" onClick={apri} title={titolo} className="tap-compact flex h-5 min-w-0 flex-1 items-center gap-1.5 rounded px-1 text-left outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring">{scritto}</button>
                : <span title={titolo} className="flex min-w-0 flex-1 items-center gap-1.5 px-1">{scritto}</span>}
            </div>
            <div className="relative flex-1" title={titolo}>
              {puo && (ms.principale || ms.oltre
                ? <button type="button" aria-label={tr("Pianifica sottofase {nome}", { nome: s.nome })} onClick={apri}
                    className="tap-compact absolute inset-y-0.5 z-[2] min-w-3 rounded outline-none hover:ring-2 hover:ring-primary/50 focus-visible:ring-2 focus-visible:ring-ring" style={{ left: `${(ms.principale ?? ms.oltre)!.left}%`, width: `${(ms.principale ?? ms.oltre)!.width}%` }} />
                : <button type="button" aria-label={tr("Pianifica sottofase {nome}", { nome: s.nome })} onClick={apri}
                    className="tap-compact sticky left-[var(--nomi)] z-[2] ml-1 inline-flex h-full items-center rounded px-2 text-[11px] font-medium text-blue-700 hover:underline dark:text-blue-300">{tr("Pianifica")}</button>)}
              {!puo && !ms.principale && !ms.oltre && <span className="sticky left-[var(--nomi)] ml-1 inline-flex h-full items-center px-2 text-[11px] text-muted-foreground">{tr("senza date")}{s.fatta ? ` · ${tr("fatta")}` : ""}</span>}
              <BarreSottofase s={s} m={ms} titolo={titolo} />
            </div>
          </div>
        );
      })}
    </Fragment>
  );
}

/** Quante fasi si vedono subito sul telefono: le altre con un tocco, così sotto si arriva al resto della pagina. */
const FASI_TELEFONO = 20;

/**
 * Da telefono il nome sta sopra la barra, su tutta la larghezza: prima aveva 112 px e si spezzava a metà parola. Le date
 * si leggono in ogni riga, quindi la testata non serve; la linea di oggi passa da una riga all'altra.
 */
function GraficoTelefono({ righe, inverti, asse, oggi, confronto, dettaglio }: PropsVista) {
  const tr = useT();
  const { breve } = formatiCrono(tr);
  const [tutte, setTutte] = useState(false);
  const posto = barra(oggi, oggi, asse);
  const dentroAsse = oggi >= asse.da && oggi <= asse.a;
  // Le prime che si vedono partono da quelle ancora aperte: le finite prima di loro restano col tocco su «Mostra tutte».
  const primaAperta = Math.max(0, righe.findIndex((r) => r.f.stato !== "completata"));
  const da = righe.length > FASI_TELEFONO && !tutte ? Math.min(primaAperta, righe.length - FASI_TELEFONO) : 0;
  const mostrate = tutte ? righe : righe.slice(da, da + FASI_TELEFONO);
  const lineaOggi = dentroAsse && <span aria-hidden="true" className="absolute inset-y-0 z-[1] -ml-px w-0.5 bg-primary" style={{ left: `${posto.left + posto.width / 2}%` }} />;
  return (
    <div role="region" aria-label={tr("Grafico delle fasi, scorrimento orizzontale")}>
      <div className="relative mx-2 flex h-6 items-start justify-between text-[11px] tabular-nums text-muted-foreground">
        <span className={cn(dentroAsse && posto.left < 22 && "invisible")}>{breve(asse.da)}</span>
        <span className={cn(dentroAsse && posto.left > 78 && "invisible")}>{breve(asse.a)}</span>
        {dentroAsse && <span className="absolute -translate-x-1/2 rounded bg-primary px-1.5 font-semibold leading-[18px] text-primary-foreground" style={{ left: `${Math.min(92, Math.max(8, posto.left + posto.width / 2))}%` }}>{tr("oggi")}</span>}
      </div>
      <ul className="divide-y rounded-xl border">
        {mostrate.map((r) => {
          const { f, aperte } = r;
          const m = misureFase(f, asse, oggi, confronto);
          const ritardo = scrittaRitardo(tr, f);
          return (
            <li key={f.id} className="px-2 py-1.5">
              <div className="flex items-center gap-1">
                <Popover>
                  <PopoverTrigger asChild>
                    <button type="button" aria-label={etichettaFase(tr, f)} className="min-w-0 flex-1 rounded text-left outline-none focus-visible:ring-2 focus-visible:ring-ring">
                      <span className="flex items-baseline gap-1.5 text-[13px]">
                        <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">{r.numero}</span>
                        <span className="min-w-0 flex-1 truncate font-medium">{f.nome}</span>
                        <span className={cn("shrink-0 text-xs tabular-nums", classePercentuale(f))}>{f.avanzamento}%</span>
                      </span>
                      <span className="flex items-center justify-between gap-2 text-[11px] tabular-nums text-muted-foreground">
                        <span>{f.previstoInizio || f.previstoFine ? periodoBreve(breve, f.previstoInizio, f.previstoFine) : tr("Senza date")}</span>
                        {ritardo && <span className={m.aperta ? "font-semibold text-orange-800 dark:text-orange-300" : undefined}>{ritardo}</span>}
                      </span>
                    </button>
                  </PopoverTrigger>
                  <PopoverContent align="start" className="w-80 max-w-[calc(100vw-2rem)]">{dettaglio(f)}</PopoverContent>
                </Popover>
                {r.quante > 0 && <FrecciaSottofasi r={r} inverti={inverti} className="size-9" />}
              </div>
              <div className="relative mt-0.5 h-4"><BarreFase f={f} m={m} aperte={false} bassa />{lineaOggi}</div>
              {aperte && <ul className="space-y-1 pt-1">
                {r.sottofasi.map((s) => {
                  const ms = misureSottofase(s, asse, oggi, confronto);
                  const titolo = titoloSottofase(tr, s, ms.gOltre);
                  return (
                    <li key={s.id} data-testid={`sottofase-${s.id}`}>
                      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        <span className="shrink-0 text-[11px] tabular-nums">{s.numero}</span>
                        <span className="min-w-0 flex-1 truncate">{s.nome}</span>
                        {s.fatta && <Check aria-label={tr("fatta")} className="size-3.5 shrink-0 text-emerald-600" />}
                        <span className={cn("shrink-0 text-[11px] tabular-nums", ms.gOltre > 0 && !s.fatta && "font-semibold text-orange-800 dark:text-orange-300")}>
                          {s.previstoInizio ? periodoBreve(breve, s.previstoInizio, s.previstoFine) : tr("senza date")}
                        </span>
                      </span>
                      <div className="relative h-3"><BarreSottofase s={s} m={ms} titolo={titolo} bassa />{lineaOggi}</div>
                    </li>
                  );
                })}
              </ul>}
            </li>
          );
        })}
      </ul>
      {mostrate.length < righe.length && <Button variant="outline" size="sm" className="mt-2 w-full" onClick={() => setTutte(true)}>{tr("Mostra tutte ({n})", { n: righe.length })}</Button>}
    </div>
  );
}

/** Un colore, un significato. */
export function LegendaCronoprogramma({ confronto, stimate }: { confronto: boolean; stimate: boolean }) {
  const tr = useT();
  const voce = (segno: ReactNode, testo: string) => <span className="inline-flex items-center gap-1.5">{segno}{testo}</span>;
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground max-md:hidden">
      {voce(<span aria-hidden="true" className={cn("h-3 w-6 rounded border", COLORE.da_fare.barra)} />, tr("Da fare"))}
      {voce(<span aria-hidden="true" className={cn("h-3 w-6 overflow-hidden rounded border", COLORE.in_corso.barra)}><span className={cn("block h-full w-1/2", COLORE.in_corso.pieno)} /></span>, tr("In corso"))}
      {voce(<span aria-hidden="true" className={cn("h-3 w-6 rounded border", COLORE.fatta.barra)} />, tr("Fatta"))}
      {voce(<span aria-hidden="true" className={cn("h-3 w-6 rounded", OLTRE.aperta)} />, tr("Ritardo (chiaro se già chiusa)"))}
      {confronto && voce(<span aria-hidden="true" className="h-[3px] w-6 rounded-full bg-slate-400" />, tr("Previsto (la barra è il reale)"))}
      {stimate && voce(<span aria-hidden="true" className="h-3 w-6 rounded border border-dashed border-slate-400" />, tr("Stimata"))}
      {voce(<span aria-hidden="true" className="h-3 w-0.5 bg-primary" />, tr("Oggi"))}
    </div>
  );
}
