import { GraficoConto } from "./GraficoConto";
import type { FontiAndamento } from "./AndamentoConto";
import { VerificaRisultato, type FontiRisultato } from "./VerificaRisultato";
import { ComposizioneConto } from "./ComposizioneConto";
import { GraficoRisultato } from "./GraficoRisultato";
import { SintesiCommessa } from "./SintesiCommessa";
import { StrumentiPrevisione, type IndicatoriCommessa } from "./StrumentiPrevisione";
import { useIsMobile } from "@/hooks/use-mobile";
import { filtroDelDettaglio } from "@/lib/orders/filtroDettaglioConto";
/**
 * Previsione a fine lavori: budget, consuntivo ad oggi, a finire, finale e
 * scostamento, con «Perché è cambiato il margine?». I numeri li calcola
 * previsioneAFinire (src/lib/orders): qui si mostrano soltanto.
 *
 * Le stime «ancora da spendere» si salvano sulla commessa (order_stime_a_finire):
 * le vedono i colleghi e ne resta lo storico. Non cambiano il piano ufficiale.
 * Senza commessa (simulazione) restano solo in pagina.
 */
import type { Ripartizione } from "@/lib/orders/prospettoDocumenti";
import { Fragment, lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { FiltroCostiVoce } from "@/lib/orders/filtroDettaglioConto";
import type { VoceConto } from "@/lib/orders/contoEconomicoCommessa";
import { SpiegazionePrevisioneDialog, type RigaSpiegazione } from "@/components/orders/SpiegazionePrevisioneDialog";
import { AlertTriangle, ChevronRight } from "lucide-react";
import { formatCurrency } from "@/lib/formatters";
import { margineDopoTrattenuta, notaTrattenuta, type TrattenutaConto } from "@/lib/orders/ritenutaCommessa";
import { cn } from "@/lib/utils";
import { OfficeSelect } from "./OfficeSelect";
import { FiltriSezione } from "./SezioneCommessa";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { usePermissions } from "@/hooks/usePermissions";
import { useSalvaStimeAFinire, useStimeAFinire } from "@/hooks/useStimeAFinire";
import { toast } from "sonner";
import { RigaApribile } from "@/components/ui/riga-apribile";
import {
  previsioneAFinire, vociDaConto,
  type ColonnePrevisione, type InputPrevisione, type PrevisioneAFinire, type RigaPrevisione,
} from "@/lib/orders/previsioneAFinire";

type Vista = "oggi" | "fine";
const eur = (v: number | null | undefined) => (v == null ? "—" : formatCurrency(v));
const pct = (v: number | null | undefined) => (v == null ? "—" : `${v.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`);
const segno = (v: number) => (v > 0 ? "+" : v < 0 ? "−" : "");

/** La freccia segue il segno del numero; colore, suggerimento e testo dicono se è sfavorevole (`costo`: in più lo è). */
function Delta({ v, costo, punti }: { v: number | null; costo?: boolean; punti?: boolean }) {
  const t = useT();
  if (v == null) return <span className="text-muted-foreground">—</span>;
  if (Math.abs(v) < 0.005) return <span className="text-muted-foreground">{t("in linea")}</span>;
  const sfavorevole = costo ? v > 0 : v < 0;
  const testo = punti
    ? `${segno(v)}${Math.abs(v).toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} p.p.`
    : `${segno(v)}${formatCurrency(Math.abs(v))}`;
  return (
    <span title={sfavorevole ? t("sfavorevole") : t("favorevole")} className={cn("font-medium", sfavorevole ? "text-red-700" : "text-emerald-700")}>
      <span aria-hidden="true">{v > 0 ? "▲ " : "▼ "}</span>{testo}
      <span className="sr-only"> {sfavorevole ? t("sfavorevole") : t("favorevole")}</span>
    </span>
  );
}

type Totale = "ricavi" | "costi" | "margineDiretto" | "struttura" | "margineDopo" | "marginePct" | "trattenuta" | "margineTrattenuta";

const DettaglioCostiVoceDialog = lazy(() => import("@/components/orders/DettaglioCostiVoceDialog").then((m) => ({ default: m.DettaglioCostiVoceDialog })));

/** I ricavi di chi non ha «Venduto e importi»: il contratto non arriva dal database, e non vale zero. */
const RICAVI_RISERVATI: ColonnePrevisione = { budget: null, consuntivo: null, aFinire: null, finale: null, delta: null };
/** Le voci fatte di fatture e costi dei fornitori: si aprono in finestra, senza lasciare la commessa. */
const VOCI_DA_FATTURE = new Set(["materiali", "subappalti", "professionisti", "noleggi", "cantiere", "struttura", "da_classificare"]);
/**
 * Fino al 19/12/2026 le stime restavano su questo browser. Quelle rimaste qui si portano
 * sulla commessa la prima volta che la apre chi può modificarla, poi si cancellano.
 */
const chiaveStime = (orderId: string) => `eic:previsione-fine-lavori:${orderId}`;
function leggiStime(orderId?: string): Record<string, number | undefined> {
  if (!orderId) return {};
  try {
    const v = JSON.parse(localStorage.getItem(chiaveStime(orderId)) ?? "{}") as Record<string, unknown>;
    return Object.fromEntries(Object.entries(v).filter(([, n]) => typeof n === "number" && Number.isFinite(n) && n >= 0)) as Record<string, number>;
  } catch { return {}; }
}

export interface PrevisioneFineLavoriProps {
  aperturaConto?: { chiave: string; voci: Set<string> };
  /** La commessa: per tenere le stime e collegare ogni voce alle sue uscite. */
  orderId?: string;
  fontiGrafico?: FontiAndamento;
  righe: Parameters<typeof vociDaConto>[0];
  ricavi: InputPrevisione["ricavi"];
  struttura: InputPrevisione["struttura"];
  /** ODA aperti già dentro il consuntivo dei materiali. */
  /** Impegni degli ordini aperti, per voce (acquistiPerVoce). */
  impegniOda: Record<string, number>;
  /** Contratti di subappalto: la parte non ancora maturata. */
  subappaltiDaMaturare: number;
  righeSubappalti?: (voce: ColonnePrevisione | null, colonne: number, celle: (v: ColonnePrevisione) => ReactNode) => ReactNode;
  periodoStruttura?: React.ComponentProps<typeof ComposizioneConto>["intervallo"];
  spese?: import("@/lib/controlloGestione/strutturaStorica").StoricoQuota["spese"];
  riparto?: ReadonlyMap<string, number>;
  dettagliTotali?: Partial<Record<Totale, ReactNode>>;
  perFase?: (totale: number) => ReactNode;
  elencoCosti?: (voce: RigaPrevisione, modo: Ripartizione) => ReactNode;
  approfondimenti?: Partial<Record<string, ReactNode>>;
  riepilogoAcquisti?: React.ReactNode;
  lavoriTerminati?: boolean;
  /** Riceve la previsione mostrata, senza il ritardo simulato: è quella che va nel documento. */
  suPrevisione?: (p: PrevisioneAFinire | null) => void;
  indicatori?: IndicatoriCommessa;
  verifica?: FontiRisultato;
  quotaMensile?: number | null;
  /** Il ricavo maturato è una stima sull'avanzamento, non un SAL confermato. */
  maturatoStimato: boolean;
  /** Commessa chiusa senza SAL e fatturata per intero: il ricavo di oggi è il contratto. */
  maturatoDaContratto?: boolean;
  /** Commessa con bonus: quanto trattiene la banca sui bonifici del cliente. */
  trattenuta?: TrattenutaConto | null;
  mostraMargini: boolean;
  /** Chi guarda non ha «Venduto e importi»: nella riga dei ricavi va «—», non 0,00 €. */
  ricaviRiservati?: boolean;
  /** Da dove arriva il consuntivo di una voce (fasi, fatture, scarichi): si vede aprendo la riga. */
  dettagli?: Partial<Record<string, Array<{ id: string; label: string; value: number }>>>;
}

export function PrevisioneFineLavori(props: PrevisioneFineLavoriProps) {
  const t = useT();
  const permessi = usePermissions();
  const salvate = useStimeAFinire(props.orderId, permessi.canViewCosts);
  const salva = useSalvaStimeAFinire(props.orderId);
  const companyId = salvate.data?.companyId ?? null;
  // Si salva solo sulla commessa, con il permesso di modificarla e la tabella raggiungibile.
  const puoSalvare = !!props.orderId && !!companyId && permessi.canEditOrders && salvate.isSuccess;
  // Quello che si sta scrivendo e non è ancora salvato; senza salvataggio resta solo in pagina.
  const [bozze, setBozze] = useState<Record<string, number | undefined>>({});
  // Le stime rimaste su questo browser dai giorni prima: valgono per le voci che sulla
  // commessa non hanno ancora nessuna stima (neppure una tolta).
  const [locali] = useState(() => leggiStime(props.orderId));
  const localiVisibili = useMemo(() => Object.fromEntries(Object.entries(locali)
    .filter(([voce, n]) => n != null && salvate.isSuccess && !(voce in salvate.data.quando))) as Record<string, number>,
  [locali, salvate.isSuccess, salvate.data]);
  const stime = useMemo<Record<string, number | undefined>>(
    () => ({ ...localiVisibili, ...(salvate.data?.stime ?? {}), ...bozze }), [localiVisibili, salvate.data?.stime, bozze]);
  const scriviStime = (voci: Array<{ voce: string; importo: number | null }>) => {
    if (!puoSalvare || voci.length === 0) return;
    salva.mutate({ companyId: companyId!, stime: voci }, {
      onSuccess: () => setBozze((b) => { const n = { ...b }; for (const v of voci) delete n[v.voce]; return n; }),
      onError: () => toast.error(t("Stima non salvata: riprova.")),
    });
  };
  const confermaStima = (voce: string) => {
    if (!(voce in bozze)) return;
    const nuova = bozze[voce] ?? null, attuale = salvate.data?.stime[voce] ?? null;
    if (nuova === attuale) { setBozze((b) => { const n = { ...b }; delete n[voce]; return n; }); return; }
    scriviStime([{ voce, importo: nuova }]);
  };
  // ...e si portano sulla commessa una volta sola, appena chi può modificarla la apre.
  const portate = useRef(false);
  const { mutate: salvaStime } = salva;
  useEffect(() => {
    if (portate.current || !props.orderId || !salvate.isSuccess) return;
    const daPortare = Object.entries(localiVisibili);
    if (daPortare.length > 0 && !puoSalvare) return;
    portate.current = true;
    const orderId = props.orderId;
    const pulisci = () => { try { localStorage.removeItem(chiaveStime(orderId)); } catch { /* browser senza memoria locale */ } };
    if (daPortare.length === 0) { if (Object.keys(locali).length > 0) pulisci(); return; }
    salvaStime({ companyId: companyId!, stime: daPortare.map(([voce, importo]) => ({ voce, importo })) }, { onSuccess: pulisci });
  }, [props.orderId, salvate.isSuccess, localiVisibili, locali, puoSalvare, companyId, salvaStime]);
  const memoria = props.aperturaConto?.voci;
  const [aperte, setAperte] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(Array.from(memoria ?? [], k => [k, true])));
  useEffect(() => {
    if (!memoria) return;
    memoria.clear();
    for (const [k, visibile] of Object.entries(aperte)) {
      if (visibile && !k.startsWith("stima-")) memoria.add(k);
    }
  }, [aperte, memoria]);
  const [finestra, setFinestra] = useState<{ titolo: string; filtro: FiltroCostiVoce; manodopera?: number; nelConto?: number } | null>(null);
  const [spiegato, setSpiegato] = useState<Totale | null>(null);
  const [ritardo, setRitardo] = useState(0);
  const colonne = useIsMobile() ? 3 : 6;
  const espandi = (key: string, label: string) => (
    <button type="button" className="flex w-full min-w-0 flex-1 items-center gap-1.5 text-left hover:text-primary"
      id={"ce-riga-" + key} aria-expanded={!!aperte[key]} onClick={() => setAperte(s => ({ ...s, [key]: !s[key] }))}>
      <ChevronRight className={cn("h-3.5 w-3.5 shrink-0 text-muted-foreground", aperte[key] && "rotate-90")} aria-hidden="true" />
      {label}
      {key === "totale-costi" && <span aria-hidden="true" className="rounded bg-slate-200 px-1.5 text-[10px] font-medium text-slate-700 max-sm:hidden">Σ Totale</span>}
    </button>
  );
  const apriRiga = (key: string) => {
    setAperte(s => ({ ...s, [key]: true }));
    requestAnimationFrame(() => document.getElementById("ce-riga-" + key)?.scrollIntoView({ block: "center" }));
  };
  const impatto = Math.round(ritardo * (props.quotaMensile ?? 0) * 100) / 100;
  const { previsione, approssimate, daStampare } = useMemo(() => {
    const { voci, approssimate } = vociDaConto(props.righe, {
      lavoriTerminati: props.lavoriTerminati,
      impegniInclusi: props.impegniOda,
      impegniAggiuntivi: { subappalti: { label: "Subappalti e ditte", importo: props.subappaltiDaMaturare } },
      stime,
    });
    const con = (ritardoSimulato: number) => previsioneAFinire({ ricavi: props.ricavi, voci, budgetIncompleto: props.indicatori?.budgetIncompleto,
      struttura: { ...props.struttura, futura: props.struttura.futura == null ? null : props.struttura.futura + ritardoSimulato } });
    const previsione = con(impatto);
    return { previsione, approssimate, daStampare: impatto === 0 ? previsione : con(0) };
  }, [props.indicatori?.budgetIncompleto, props.righe, props.ricavi, props.struttura, props.lavoriTerminati, props.impegniOda, props.subappaltiDaMaturare, stime, impatto]);
  const p = previsione;
  const [analisi, impostaAnalisi] = useState(false);
  const { suPrevisione } = props;
  useEffect(() => {
    suPrevisione?.(daStampare);
    return () => suPrevisione?.(null);
  }, [suPrevisione, daStampare]);
  const [estesa, estendi] = useState(false);
  useEffect(()=>{
    if(!estesa) return;
    const prima=document.body.style.overflow;
    const esci=(e:KeyboardEvent)=>{if(e.key==="Escape" && !e.defaultPrevented && !document.querySelector('[role="dialog"]')) estendi(false)};
    document.body.style.overflow="hidden";
    window.addEventListener("keydown",esci);
    return ()=>{document.body.style.overflow=prima;window.removeEventListener("keydown",esci)};
  },[estesa]);
  const [confronto, confronta] = useState(false);
  const scala = Math.max(1,...p.voci.flatMap(v=>[v.budget??0,v.consuntivo??0,v.finale??0]).map(Math.abs));
  const [modo, cambiaModo] = useState<Ripartizione>("Documento");
  const [mostraVuote, setMostraVuote] = useState(false);
  const vuote = new Set(p.voci.filter(v => props.elencoCosti && v.budget === 0 && v.consuntivo === 0 && v.aFinire === 0 && v.finale === 0 && !aperte[v.key] && !stime[v.key] && v.key !== "subappalti" && !props.dettagli?.[v.key]?.some(d=>d.value!==0)).map(v=>v.key));
  // Fine lavori è la vista predefinita solo se la stima è completa.
  const [vistaScelta, setVista] = useState<Vista | null>(null);
  const vista: Vista = vistaScelta ?? (p.stimaCompleta ? "fine" : "oggi");
  const haStime = Object.values(stime).some((v) => v != null);
  const haBozze = Object.keys(bozze).length > 0 || (!puoSalvare && Object.keys(localiVisibili).length > 0);
  const periodo = vista === "fine" ? "finale" : "consuntivo";
  const ricaviInVista = props.ricaviRiservati ? RICAVI_RISERVATI : p.ricavi;
  const limiteGrafico = vista === "fine" && p.margineDiretto.finale == null;
  const strutturaNota = p.struttura[periodo] != null;
  const risultatoFinale = p.margineDopoStruttura.finale ?? p.margineDopoStrutturaMassimo ?? p.margineDiretto.finale ?? p.margineDirettoMassimo;
  // A finale aperto si mostra il limite già certo: una perdita certa non diventa un trattino.
  const limiti = {
    costi: `≥ ${formatCurrency(p.costiFinaliNoti)}`,
    diretto: `≤ ${formatCurrency(p.margineDirettoMassimo)}`,
    dopo: p.margineDopoStrutturaMassimo == null ? undefined : `≤ ${formatCurrency(p.margineDopoStrutturaMassimo)}`,
  };
  const titoloMargine = strutturaNota ? t("Margine dopo struttura") : t("Margine diretto");
  const margine = strutturaNota ? p.margineDopoStruttura : p.margineDiretto;
  const trattenuta = props.trattenuta ?? null;
  const dopoTrattenuta = trattenuta ? margineDopoTrattenuta(margine, trattenuta.colonne) : margine;
  const massimo = strutturaNota ? p.margineDopoStrutturaMassimo : p.margineDirettoMassimo;
  const limiteTrattenuta = massimo == null || trattenuta?.colonne.finale == null ? null : massimo - trattenuta.colonne.finale;
  const percento = (m: number | null, r: number | null) => (m == null || r == null || r <= 0 ? null : Math.round((m / r) * 10000) / 100);

  // Colonne a larghezza fissa: ogni riga sta su una riga, e il dettaglio di
  // una voce cade sotto la colonna a cui appartiene.
  const cella = "whitespace-nowrap px-1 py-1.5 text-right tabular-nums max-md:text-[11px] md:px-2";
  const nasc = { budget: "max-md:hidden", oggi: vista === "fine" ? "max-md:hidden" : "", finire: "max-md:hidden", finale: vista === "oggi" ? "max-md:hidden" : "" };
  const valori = ({ c, forte, costo, margineRiga, limite, perdita, senzaBudget, daStimare, parziale }: { parziale?: number; c: ColonnePrevisione; forte?: boolean; costo?: boolean; margineRiga?: boolean; limite?: string; perdita?: boolean;
    /** Al posto del trattino, nella colonna a cui si riferisce: accanto al nome lo coprivano. */
    senzaBudget?: boolean; daStimare?: boolean }) => {
    const tono = (v: number | null) => (margineRiga && v != null ? (v >= 0 ? "text-emerald-700" : "text-red-700") : "");
    return (
      <>
        <td className={cn(cella, nasc.budget, tono(c.budget))}>{parziale != null && parziale > 0 && c.budget == null
          ? <span className="text-xs text-orange-800 dark:text-orange-300">{t("{importo} · Parziale", {importo:eur(parziale)})}</span>
          : senzaBudget && !c.budget ? <span className="text-xs text-orange-800 dark:text-orange-300">{t("senza budget")}</span> : eur(c.budget)}</td>
        <td className={cn(cella, nasc.oggi, tono(c.consuntivo))}>{eur(c.consuntivo)}</td>
        <td className={cn(cella, nasc.finire, "text-muted-foreground")}>{daStimare && c.aFinire == null ? <span className="text-xs">{t("da stimare")}</span> : eur(c.aFinire)}</td>
        <td className={cn(cella, nasc.finale, forte && "font-semibold", tono(c.finale), c.finale == null && limite && (perdita ? "text-red-700" : "text-muted-foreground"))}
          title={c.finale == null && limite ? t("Solo i costi già certi: mancano le stime delle voci da stimare.") : undefined}>{c.finale == null && limite ? limite : eur(c.finale)}</td>
        <td className={cn(cella,"ce-delta-cella")}>{margineRiga && c.delta === 0 && (c.finale ?? 0) < 0
            ? <span className="text-red-700">Perdita a budget</span>
            : <Delta v={c.delta} costo={costo} />}
          {c.delta!=null && c.delta!==0 && c.budget!=null && c.budget>0 && !margineRiga && <span className="ce-scarto-riga" title="Scostamento sul budget">
            {segno(c.delta)}{pct(Math.abs(100*c.delta/c.budget))}
            <span className="ce-scarto-barra"><i style={{width:Math.min(100,Math.abs(100*c.delta/c.budget))+"%",background:(costo?c.delta>0:c.delta<0)?"#be423a":"#087d69"}}/></span>
          </span>}</td>
      </>
    );
  };
  const pill = "shrink-0 rounded px-1 text-[11px] font-normal";
  /** Riga di dettaglio: l'etichetta rientrata e il valore sotto la sua colonna. */
  const sotto = (key: string, label: ReactNode, col: "oggi" | "finire", valore: ReactNode, titolo?: string) => (
    <tr key={key} className="text-muted-foreground" title={titolo}>
      <th scope="row" className="break-words py-1.5 pl-7 pr-2 text-left text-xs font-normal max-md:whitespace-normal">{label}</th>
      {colonne === 3 ? (
        <td colSpan={2} className={cn(cella, "text-foreground")}>
          {valore != null && <span className="mr-2 text-muted-foreground">{col === "oggi" ? t("Ad oggi") : t("A finire")}</span>}{valore}
        </td>
      ) : <>
        <td />
        <td className={cella}>{col === "oggi" && valore}</td>
        <td className={cella}>{col === "finire" && valore}</td>
        <td /><td />
      </>}
    </tr>
  );

  const apriVoce = (v: RigaPrevisione) =>
    setFinestra({ titolo: t(v.label), nelConto: v.key === "subappalti" ? v.consuntivo ?? undefined : undefined, filtro: { per: "voce", voce: v.key as Extract<FiltroCostiVoce, { per: "voce" }>["voce"] } });

  const contratti = (voce: ColonnePrevisione | null) =>
    props.righeSubappalti?.(voce, colonne, c => valori({ c, costo: true }));

  const rigaVoce = ({ v }: { v: RigaPrevisione }) => {
    const aperta = !!aperte[v.key];
    const approssimata = approssimate.includes(v.key) && stime[v.key] == null;
    const stimaChiusa = props.lavoriTerminati && v.libero === 0 && stime[v.key] == null;
    const modifica = "stima-" + v.key;
    const elenco = aperta && VOCI_DA_FATTURE.has(v.key) ? props.elencoCosti?.(v,modo) : null;
    const provenienza = elenco ? [] : (props.dettagli?.[v.key] ?? []).map(d =>
      d.id === "acquisti" && v.coperto > 0
        ? { ...d, label: t("Acquisti al netto degli ordini aperti"), value: d.value - v.coperto }
        : d
    ).filter(d => Math.abs(d.value) >= 0.005);
    return (
      <Fragment key={v.key}>
        <tr className={cn("border-t hover:bg-muted/30", aperta && "bg-blue-50/60 dark:bg-muted")}>
          <th scope="row" className="py-2.5 pl-2 pr-2 text-left font-medium max-md:whitespace-normal">
            <div className="flex w-full min-w-0 items-center gap-1 max-md:flex-col max-md:items-start">
              {espandi(v.key, t(v.label))}
              {v.libero == null && (colonne === 3 || v.aFinire != null) && <span className={cn(pill, "bg-slate-100 text-slate-700 dark:bg-muted dark:text-foreground")}>{t("da stimare")}</span>}
            </div>
          </th>
          {valori({ c: v, parziale: props.indicatori?.parziale?.[v.key], costo: true, senzaBudget: v.fuoriBudget, daStimare: v.libero == null })}
        </tr>
        {aperta && <>
          {elenco && <tr><td colSpan={colonne} className="bg-muted/20 py-2 pl-7 pr-3 text-left text-xs max-md:pl-2">{elenco}</td></tr>}
          {v.key === "subappalti" && contratti(v)}
          {v.key === "subappalti" && provenienza.length > 0 && (
            <tr><th colSpan={colonne} className="border-t pl-7 pt-2 text-left text-xs font-medium">{t("Origine del costo ad oggi")}</th></tr>
          )}
          {!elenco && v.key !== "subappalti" && !provenienza.length && !props.approfondimenti?.[v.key] && v.consuntivo === 0 && (
            <tr><td colSpan={colonne} className="bg-muted/30 py-2 pl-7 text-xs text-muted-foreground">{t("Nessun costo ad oggi")}</td></tr>
          )}
          {provenienza.map((d) => {
            const filtro = props.orderId && v.key !== "manodopera" ? filtroDelDettaglio(d.id, v.key as VoceConto) : null;
            return sotto(`${v.key}-p-${d.id}`,
              filtro
                ? <button type="button" className="max-w-full truncate text-left text-primary underline decoration-dotted underline-offset-2 hover:decoration-solid"
                    title={t("Apri fatture e costi")}
                    onClick={() => setFinestra({ titolo: `${t(v.label)} · ${d.label}`, filtro, ...(filtro.per === "fase" ? { manodopera: d.value } : filtro.per === "ordini" ? { nelConto: d.value } : {}) })}>{d.label}</button>
                : d.label,
              "oggi", d.id === "acquisti" && props.riepilogoAcquisti && v.coperto === 0 && provenienza.length === 1 && d.value === v.consuntivo
                ? null : formatCurrency(d.value));
          })}
          {props.approfondimenti?.[v.key] && <tr><td className="bg-muted/20 py-2 pl-7 pr-3" colSpan={colonne}>
            {!elenco && v.key === "materiali" && props.riepilogoAcquisti}
            {props.approfondimenti[v.key]}
          </td></tr>}
          {v.coperto !== 0 && sotto(`${v.key}-coperto`, t("Coperto da ordini e contratti"), "finire", eur(v.coperto),
            t("Ordini ai fornitori ancora aperti e contratti di subappalto non ancora maturati."))}
          {stimaChiusa && !aperte[modifica] ? (
            <tr className="bg-muted/20">
              <td colSpan={colonne} className="py-1.5 pl-7 pr-2 text-xs">
                <button type="button" className="text-primary hover:underline" onClick={() => {
                  setAperte(s => ({ ...s, [modifica]: true }));
                  requestAnimationFrame(() => document.getElementById(modifica)?.focus({ preventScroll: true }));
                }}>
                  + Aggiungi spesa a finire
                </button>
                {v.budget != null && v.budget > (v.finale ?? v.budget) &&
                  <span className="ml-2 text-muted-foreground">Lavori conclusi · risparmio escluso</span>}
              </td>
            </tr>
          ) : sotto(`${v.key}-libero`,
            <label htmlFor={`stima-${v.key}`} className="cursor-pointer">
              {t("Ancora da spendere")}
              {stime[v.key] === 0 && <span className="ml-1.5 text-[11px]">· nessuna spesa aggiuntiva stimata</span>}
              {props.lavoriTerminati && v.budget != null && stime[v.key] == null && (v.budget > (v.finale ?? v.budget)) &&
                <span className="ml-1.5 text-[11px]"> · lavori conclusi, risparmio escluso</span>}
              {approssimata && <span className="ml-1.5 text-[11px]">{t("· dal budget")}</span>}
            </label>,
            "finire",
            <input id={`stima-${v.key}`} type="number" min={0} step="0.01" inputMode="decimal"
              className="h-7 w-full max-w-[8rem] min-w-[5.5rem] rounded-md border bg-white px-2 text-right tabular-nums text-foreground dark:bg-background"
              placeholder={v.libero == null ? t("stima") : String(v.libero)}
              value={stime[v.key] ?? ""}
              title={salvate.data?.quando[v.key] ? t("Ultima stima: {data}", { data: new Date(salvate.data.quando[v.key]).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" }) }) : undefined}
              onChange={(e) => { const val = e.target.value === "" ? undefined : Math.max(0, Number(e.target.value) || 0); setBozze((b) => ({ ...b, [v.key]: val })); }}
              onBlur={() => confermaStima(v.key)}
              onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} />,
            approssimata
              ? t("Senza una tua stima uso quello che resta del budget: è un'approssimazione, un cantiere già oltre budget può avere ancora da spendere.")
              : t("Finale = maturato + coperto + ancora da spendere."))}
          {!elenco && props.orderId && VOCI_DA_FATTURE.has(v.key) && (
            <tr className="bg-slate-50/70 dark:bg-muted/20">
              <td colSpan={colonne} className="py-1.5 pl-7 pr-2 text-xs">
                <button type="button" className="text-primary hover:underline"
                  onClick={() => apriVoce(v)}>
                  {t("Vedi fatture e costi di questa voce")}
                </button>
              </td>
            </tr>
          )}
        </>}
      </Fragment>
    );
  };

  const totale = ({ label, sottotitolo, c, nota, forte, costo, margineRiga, limite, perdita, spiega }: { label: string; sottotitolo?: string; c: ColonnePrevisione; nota?: string; forte?: boolean; costo?: boolean; margineRiga?: boolean; limite?: string; perdita?: boolean; spiega: Totale }) => {
    const mostraCause = !props.indicatori?.budgetIncompleto && periodo === "finale" && spiega === (strutturaNota ? "margineDopo" : "margineDiretto");
    const extra = mostraCause ? <>
          <div className="max-w-xl py-1">
            <p className="text-xs text-muted-foreground">{t("Scostamenti previsti a fine lavori")}</p>
            {p.struttura.budget == null && p.struttura.finale != null && (
              <p className="my-1 text-xs text-muted-foreground">Confronto sul margine diretto. Manca il budget di struttura.</p>
            )}
            {p.cause.length === 0 ? (
              <p className="mt-1 text-xs text-muted-foreground">{t("Nessuno scostamento dal budget con i dati presenti.")}</p>
            ) : (
              <ul className="mt-1 space-y-0.5 text-xs">
                {p.cause.map((c) => (
                  <li key={c.key} className="flex items-baseline justify-between gap-3">
                    <button type="button" className="truncate text-primary hover:underline" onClick={()=>{
                      if(c.key === "ricavi" || c.key === "struttura") {
                        const tipo = c.key === "ricavi" ? "ricavi" : "struttura";
                        if(props.dettagliTotali?.[tipo]) apriRiga("totale-" + tipo);
                        else setSpiegato(tipo);
                      } else apriRiga(c.key === "struttura-diretta" ? "struttura" : c.key);
                    }}>{t(c.label)}{p.voci.find((v) => v.key === c.key)?.fuoriBudget ? ` · ${t("senza budget")}` : ""}</button>
                    <span className="shrink-0 tabular-nums"><Delta v={c.impatto} /></span>
                  </li>
                ))}
              </ul>
            )}
            {p.vociDaStimare.length > 0 && p.cause.length > 0 && (
              <p className="mt-1 text-[11px] text-muted-foreground">{t("Solo scostamenti già certi: le voci da stimare possono aggiungerne altri.")}</p>
            )}
          </div>
      {props.dettagliTotali?.[spiega]}
    </> : props.dettagliTotali?.[spiega];
    const composizione = props.dettagliTotali && spiega !== "ricavi" && spiega !== "marginePct" && spiega !== "trattenuta" && spiega !== "margineTrattenuta"
      ? <ComposizioneConto tipo={spiega} periodo={periodo} p={p} riparto={props.riparto} intervallo={props.periodoStruttura} spese={props.spese} apri={apriRiga} />
      : null;
    const contenuto = composizione || extra;
    const key = "totale-" + spiega;
    return <Fragment key={key}>
    <tr className={cn("border-t", forte && (margineRiga && c.consuntivo != null && c.consuntivo >= 0 ? "border-t-2 border-emerald-200 dark:border-emerald-900" : "border-t-2 border-slate-200 dark:border-white/15"))} title={nota}>
      <th scope="row" className={cn("py-2.5 px-2 text-left max-md:whitespace-normal", forte ? "font-semibold" : "font-medium")}>
        {contenuto ? espandi(key, label) : (
          <button type="button" className="pl-5 text-left underline decoration-dotted decoration-muted-foreground/60 underline-offset-2 hover:text-primary"
            title={t("Come si arriva a questo numero")} onClick={() => setSpiegato(spiega)}>{label}</button>
        )}
        {sottotitolo && <span className="block pl-5 text-[11px] font-normal text-muted-foreground">{sottotitolo}</span>}
      </th>
      {valori({ c, parziale: props.indicatori?.parziale?.[spiega], forte, costo, margineRiga, limite, perdita })}
    </tr>
    {contenuto && aperte[key] && (
      <tr className="bg-muted/20">
        <td colSpan={colonne} className="space-y-2 py-2 pl-7 pr-3">
          {composizione}
          {spiega === "costi" && c.consuntivo != null && props.perFase?.(c.consuntivo)}
          {extra}
          <button type="button" className="text-xs text-primary hover:underline" onClick={() => setSpiegato(spiega)}>
            {t("Come si calcola")}
          </button>
        </td>
      </tr>
    )}
    </Fragment>;
  };

  if (salvate.isLoading) return <p role="status">{t("Caricamento delle stime…")}</p>;
  if (salvate.isError) return <p role="alert">{t("Stime non disponibili. Previsione sospesa.")} <button type="button" onClick={()=>void salvate.refetch()}>{t("Riprova")}</button></p>;
  const quota = p.struttura.consuntivo;
  const incidenza = quota != null && p.ricavi.finale != null && p.ricavi.finale > 0
    ? (quota / p.ricavi.finale).toLocaleString(intlCampo(), {style:"percent",maximumFractionDigits:1}) : null;
  const avvisiMargine = <>
            {risultatoFinale < 0 && (
              <p role="status" className="flex items-center gap-1 text-xs font-semibold text-red-700 dark:text-red-300">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
                {p.margineDiretto.finale == null ? (p.margineDopoStrutturaMassimo == null ? "Perdita minima sui costi noti" : t("Perdita minima dopo struttura")) :
                  p.margineDopoStruttura.finale == null ? "Perdita diretta prevista" : "Perdita prevista dopo struttura"}
                {" · "}{eur(-risultatoFinale)}
              </p>
            )}
            {risultatoFinale<0 && p.cause.length>0 && <details className="text-xs">
              <RigaApribile className="w-fit font-medium text-primary">Impatto sul margine previsto</RigaApribile>
              {p.cause.map(c=><button type="button" key={c.key} className="flex w-full justify-between gap-2 py-1 text-left hover:underline" onClick={()=>apriRiga(c.key==="ricavi"||c.key==="struttura"?"totale-"+c.key:c.key==="struttura-diretta"?"struttura":c.key)}>
              <span>{c.label}</span><span className={cn("whitespace-nowrap tabular-nums",c.impatto<0?"text-red-700":"text-emerald-700")}>{eur(c.impatto)}</span></button>)}
            </details>}
            {p.vociDaStimare.length > 0 && (props.verifica ? (
              <button type="button" className="py-1 text-xs font-medium text-orange-800 hover:underline dark:text-orange-300"
                onClick={()=>impostaAnalisi(true)}>{t("Da stimare")} · {p.vociDaStimare.length}</button>
            ) :
              <p className="mt-1 flex items-start gap-1 text-xs text-orange-800 dark:text-orange-300">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{t("Per chiudere il finale manca la stima di: {voci}.", { voci: p.vociDaStimare.map((l) => t(l)).join(", ") })}</span>
              </p>
            )}
  </>;
  return (
    <section aria-labelledby="ce-fine-lavori" className={cn("text-sm",estesa?"ce-estesa fixed inset-0 z-40 overflow-auto overscroll-contain bg-white p-3 dark:bg-background":props.indicatori?"":"mb-3 rounded-xl border bg-white p-3 dark:bg-background")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="ce-fine-lavori" className="mr-auto text-[15px] font-bold max-sm:sr-only">{t("Previsione a fine lavori")}</h3>
        {!props.lavoriTerminati && props.quotaMensile != null && props.struttura.futura != null && (
          <OfficeSelect label={t("Simula un ritardo")} className="h-8 w-auto gap-1.5 text-xs" value={String(ritardo)}
            onValueChange={v=>{setRitardo(Number(v)); setVista("fine");}}
            options={Array.from({length:13},(_,i)=>({ value:String(i), label:i===0?t("Nessun ritardo"):i===1?t("Ritardo di 1 mese"):t("Ritardo di {n} mesi",{n:i}) }))} />
        )}
        {props.mostraMargini && props.indicatori && <StrumentiPrevisione p={p} trattenuta={trattenuta} mensile={props.quotaMensile ?? null} note={[
          "Celle vuote = dati non disponibili",
          ...(ritardo ? [ritardo === 1 ? "Simulazione con ritardo di 1 mese" : `Simulazione con ritardo di ${ritardo} mesi`] : []),
          ...(props.maturatoStimato ? ["Ricavo ad oggi stimato da avanzamento"] : []),
          ...(props.indicatori.budgetIncompleto ? ["Budget incompleto"] : []),
          ...(props.indicatori.consegneAperte ? ["Verificare consegne e fatture"] : []),
          ...(p.vociDaStimare.map(v => "Stima mancante · " + v)),
        ]}/>}
        <button type="button" className={cn(!estesa && "max-sm:hidden","ce-espandi tap-compact inline-flex h-8 items-center rounded-md border px-3 text-xs font-medium hover:bg-muted")} aria-pressed={estesa} onClick={()=>estendi(!estesa)}>{estesa?t("Esci da schermo intero"):t("Schermo intero")}</button>
        <FiltriSezione modi etichetta={t("Vista")} scelto={vista} onScegli={setVista}
          voci={[{ valore: "oggi", nome: t("Ad oggi") }, { valore: "fine", nome: t("Fine lavori") }]} />
      </div>

      {props.quotaMensile != null && props.struttura.futura != null && ritardo > 0 && <p className="mt-2 text-xs">
        <strong role="status" className="text-orange-800 dark:text-orange-300">{t("Simulazione temporanea")} · +{eur(impatto)} {t("di struttura")}</strong> <span className="text-muted-foreground">· {t("Quota mensile")} {eur(props.quotaMensile)}</span>
      </p>}

      {props.indicatori && <SintesiCommessa p={p} vista={vista} dati={props.indicatori} stimato={props.maturatoStimato}
        margine={props.mostraMargini ? { titolo: titoloMargine, budget: margine.budget, oggi: margine.consuntivo, finale: margine.finale,
          massimo: strutturaNota && p.margineDopoStrutturaMassimo != null ? p.margineDopoStrutturaMassimo : p.margineDirettoMassimo } : null}
        apri={(tipo) => apriRiga("totale-" + (tipo === "margine" ? (strutturaNota ? "margineDopo" : "margineDiretto") : tipo))} />}
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 empty:hidden">
      {/* Gli avvisi restano sempre in vista: sono la cosa da fare, non un dettaglio. */}
      {props.indicatori && props.mostraMargini && <div className="contents">{avvisiMargine}
        {props.dettagliTotali?.struttura && (incidenza || !!props.indicatori.escluse) &&
          <button type="button" className="flex flex-wrap gap-x-2 py-1 text-left text-xs font-medium text-primary hover:underline"
            onClick={()=>apriRiga("totale-struttura")}>
            <span>{t("Quota struttura")}{incidenza && " · " + incidenza + " " + t("del contratto")}</span>
            {!!props.indicatori.escluse && <span className="text-orange-800 dark:text-orange-300">
              {t("Date da verificare · {n} commesse escluse",{n:props.indicatori.escluse})}
            </span>}
          </button>}
        {props.indicatori.consegneAperte && <button type="button" className="flex items-center gap-1 text-xs font-medium text-orange-800 underline-offset-2 hover:underline dark:text-orange-300" onClick={() => apriRiga("totale-costi")}>
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{t("Verifica consegne e fatture")}</button>}
      </div>}
      {props.mostraMargini && props.verifica && <div className="contents">
        <button type="button" className="inline-flex items-center gap-1.5 rounded-md border bg-background px-2 py-1.5 text-xs font-medium text-primary hover:bg-muted sm:ml-auto"
          aria-expanded={analisi} onClick={()=>impostaAnalisi(!analisi)}>
          <span aria-hidden="true">{analisi ? "−" : "+"}</span>
          {props.lavoriTerminati ? t("Verifica chiusura") : t("Verifica SAL e costi")}<span className="sr-only"> · {t("Margine dopo struttura")}</span>
        </button>
        {analisi && <div className="min-w-0 basis-full"><VerificaRisultato key={props.verifica.ordine} fonti={props.verifica} p={p}
          chiusa={!!props.lavoriTerminati} apri={key=>{
            apriRiga(key);
            requestAnimationFrame(()=>document.getElementById("stima-"+key)?.focus({preventScroll:true}));
          }} bozze={!salvate.isSuccess || Object.keys(bozze).length>0 || ritardo>0}/></div>}
      </div>}
      </div>
      {props.mostraMargini && !props.ricaviRiservati && props.indicatori && props.fontiGrafico &&
        <GraficoConto key={props.fontiGrafico.ambito} p={p} finale={vista==="fine"} apri={apriRiga} fonti={props.fontiGrafico} budget={props.indicatori.parziale}/>}
      {props.mostraMargini && !props.ricaviRiservati && (!props.indicatori || !props.fontiGrafico) && (
        <div className={cn("ce-sintesi rounded-xl border px-3 py-3 md:px-4", props.indicatori ? "mt-2" : "mt-3")}>
          <div className="ce-risultato">
          <div className="space-y-1">
            {vista === "fine" && !props.indicatori ? (
              p.stimaCompleta || margine.finale != null ? (
                <>
                  <p className="text-xs text-muted-foreground">{titoloMargine} · {t("a fine lavori")}</p>
                  <p className={cn("text-2xl font-bold tabular-nums", (margine.finale ?? 0) >= 0 ? "text-emerald-700" : "text-red-700")}>
                    {eur(margine.finale)} <span className="text-sm font-semibold">{pct(percento(margine.finale, p.ricavi.finale))}</span>
                  </p>
                  {margine.budget != null ? <p className="text-xs">{t("Budget {importo}", { importo: eur(margine.budget) })} · {margine.delta === 0 && (margine.finale ?? 0) < 0 ? "Perdita a budget" : <Delta v={margine.delta} />}</p>
                    : p.margineDiretto.delta != null ? <p className="text-xs">{t("Scarto sul margine diretto")} · <Delta v={p.margineDiretto.delta} /></p>
                    : <p className="text-xs text-muted-foreground">{t("Budget del margine non disponibile")}</p>}
                </>
              ) : (
                <>
                  <p className="text-xs text-muted-foreground">{t("Margine diretto a fine lavori · al massimo")}</p>
                  <p className={cn("text-2xl font-bold tabular-nums", p.margineDirettoMassimo >= 0 ? "text-orange-800" : "text-red-700")}>
                    {eur(p.margineDirettoMassimo)} <span className="text-sm font-semibold">{pct(percento(p.margineDirettoMassimo, p.ricavi.finale))}</span>
                  </p>
                  <p className="text-xs text-muted-foreground">{t("Costi già certi {importo}: maturati, ordinati e a contratto.", { importo: eur(p.costiFinaliNoti) })}</p>
                </>
              )
            ) : (
              <>
                {props.indicatori ? <p className="text-xs font-semibold">{t("Base di calcolo")}</p> : <><p className="text-xs text-muted-foreground">{titoloMargine} · {t("sul lavoro fatto ad oggi")}</p>
                <p className={cn("text-2xl font-bold tabular-nums", (margine.consuntivo ?? 0) >= 0 ? "text-emerald-700" : "text-red-700")}>
                  {eur(margine.consuntivo)} <span className="text-sm font-semibold">{pct(percento(margine.consuntivo, p.ricavi.consuntivo))}</span>
                </p></>}
                <p className="text-xs text-muted-foreground">
                  {p.ricavi.consuntivo == null
                    ? t("Ricavo maturato da confermare: senza avanzamento o SAL il margine ad oggi resta sospeso.")
                    : props.maturatoStimato ? t("Ricavo maturato stimato sull'avanzamento dei lavori, non su un SAL confermato.") : props.maturatoDaContratto ? t("Ricavo dal contratto, fatturato per intero.") : t("Ricavo maturato dall'ultimo SAL confermato.")}
                </p>
              </>
            )}
            {!props.indicatori && avvisiMargine}
            {!strutturaNota && <p className="text-xs text-muted-foreground">{t("Quota di struttura non disponibile.")}</p>}
          </div>
          <div className="min-w-0">
          <button type="button" className="mb-1 text-xs text-primary" aria-pressed={confronto} onClick={()=>confronta(!confronto)}>{confronto?"Torna al margine":"Confronta costi per voce"}</button>
          {confronto ? <div className="space-y-2 text-xs">
            <div className="flex flex-wrap gap-3"><span><span className="text-slate-400">■</span> Budget</span><span><span className="text-blue-600 dark:text-blue-400">■</span> Ad oggi</span><span><span className="text-orange-500">■</span> Finale previsto</span></div>
            {p.voci.filter(v=>!vuote.has(v.key)).map(v=><button type="button" key={v.key} onClick={()=>apriRiga(v.key)} className="grid w-full grid-cols-[36%_1fr_auto] items-center gap-2 text-left">
              <span>{v.label}</span>
              <span className="space-y-1">{[v.budget,v.consuntivo,v.finale].map((n,i)=><span className="block h-1.5 rounded bg-slate-200/70" key={i} title={["Budget","Ad oggi","Finale"][i]+" · "+eur(n)}><span className={cn("block h-1.5 rounded",n!=null&&n<0?"bg-orange-600":["bg-slate-400","bg-blue-600 dark:bg-blue-400","bg-orange-500"][i])} style={{width:Math.abs(n??0)/scala*100+"%"}}/></span>)}</span>
              <span className="tabular-nums">{eur(v[periodo])}</span>
            </button>)}
          </div> : <GraficoRisultato euro={eur} traduci={t} limite={limiteGrafico}
            valori={{
              ricavi:p.ricavi[periodo],
              costi:limiteGrafico ? p.costiFinaliNoti : p.costiDiretti[periodo],
              margineDiretto:limiteGrafico ? p.margineDirettoMassimo : p.margineDiretto[periodo],
              struttura:p.struttura[periodo],
              margineDopo:p.margineDopoStruttura[periodo]
            }}
            apri={key => {
              const id = "totale-"+key;
              if (document.getElementById("ce-riga-"+id)) apriRiga(id);
              else setSpiegato(key);
            }}/>}
          </div>
          </div>
        </div>
      )}

      {props.elencoCosti && <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="flex items-center gap-2 text-muted-foreground"><span aria-hidden="true">{t("Raggruppa i dettagli di costo per")}</span> <OfficeSelect label={t("Raggruppa i dettagli di costo per")} className="h-8 w-36 text-xs text-foreground" value={modo} onValueChange={v=>cambiaModo(v as Ripartizione)} options={["Documento","Conto","Fase","Fornitore","Mese"].map(x=>({value:x,label:t(x)}))} /></span>
        <span className="text-muted-foreground">Impegni residui {eur(p.voci.reduce((s,v)=>s+v.coperto,0))} · Altre spese previste {p.voci.some(v=>v.libero==null)?"da stimare":eur(p.voci.reduce((s,v)=>s+(v.libero??0),0))}</span>
      </div>}
      <div className="ce-foglio mt-3 overflow-auto rounded-lg border" role="region" aria-labelledby="ce-fine-lavori" tabIndex={0}>
        <table className="w-full table-fixed text-xs md:min-w-[940px] md:text-sm">
          <thead>
            <tr className="h-10 bg-muted/50 text-[11px] uppercase tracking-wide text-muted-foreground">
              <th scope="col" className="pl-2 text-left font-medium">{t("Voce")}</th>
              <th scope="col" className={cn("w-[13%] whitespace-nowrap px-2 pb-1 text-right font-medium", nasc.budget)}>{t("Budget")}</th>
              <th scope="col" className={cn("w-[29%] whitespace-nowrap px-2 pb-1 text-right font-medium md:w-[13%]", nasc.oggi)}>{t("Ad oggi")}</th>
              <th scope="col" className={cn("w-[13%] whitespace-nowrap px-2 pb-1 text-right font-medium", nasc.finire)}>{t("A finire")}</th>
              <th scope="col" className={cn("w-[29%] whitespace-nowrap px-2 pb-1 text-right font-medium md:w-[15%]", nasc.finale)}>{t("Finale")}</th>
              <th scope="col" className="w-[31%] whitespace-nowrap pb-1 px-2 text-right font-medium md:w-[14%]">{t("Δ budget")}</th>
            </tr>
          </thead>
          <tbody>
            {totale({ label: t("Ricavi"), c: ricaviInVista, forte: true, spiega: "ricavi",
              nota: props.maturatoStimato && ricaviInVista.consuntivo != null ? t("ad oggi: stima sull'avanzamento") : undefined })}
            {p.voci.filter(v=>mostraVuote || !vuote.has(v.key)).map((v) => rigaVoce({ v }))}
            {vuote.size>0 && <tr><td colSpan={colonne} className="px-3 py-1 text-xs"><button type="button" className="text-muted-foreground hover:text-primary" aria-expanded={mostraVuote} onClick={()=>setMostraVuote(!mostraVuote)}>{mostraVuote?"Nascondi voci a zero":"Mostra voci a zero"} ({vuote.size})</button></td></tr>}
            {!p.voci.some(v => v.key === "subappalti") && props.righeSubappalti && <>
              <tr className="border-t">
                <th scope="row" colSpan={colonne} className="p-2 text-left font-medium">
                  {espandi("subappalti", t("Subappalti e ditte"))}
                </th>
              </tr>
              {aperte.subappalti && contratti(null)}
            </>}
            {totale({ label: t("Costi diretti"), c: p.costiDiretti, forte: true, costo: true, spiega: "costi", limite: limiti.costi })}
            {props.mostraMargini && <>
              {totale({ label: t("Margine diretto"), c: p.margineDiretto, forte: true, margineRiga: true, spiega: "margineDiretto", limite: limiti.diretto, perdita: p.margineDirettoMassimo < 0 })}
              <tr className="border-t text-muted-foreground">
                <th scope="row" className="pl-7 py-2 text-left font-medium max-md:whitespace-normal">{t("Margine diretto %")}</th>
                {(["budget", "consuntivo", "aFinire", "finale"] as const).map((key, i) => (
                  <td key={key} className={cn(cella, [nasc.budget, nasc.oggi, nasc.finire, nasc.finale][i])}>
                    {pct(percento(p.margineDiretto[key], p.ricavi[key]))}
                  </td>
                ))}
                <td className={cella}>—</td>
              </tr>
              {totale({ label: t("Quota struttura"), c: p.struttura, costo: true, spiega: "struttura" })}
              {totale({ label: t("Margine dopo struttura"), c: p.margineDopoStruttura, forte: true, margineRiga: true, spiega: "margineDopo", limite: limiti.dopo, perdita: (p.margineDopoStrutturaMassimo ?? 0) < 0,
                nota: t("gestionale, non l'utile dell'azienda") })}
              {strutturaNota && (
              <tr className="border-t">
                <th scope="row" className="pl-2 py-1.5 pr-2 text-left font-medium max-md:whitespace-normal">
                  <button type="button" className="text-left underline decoration-dotted decoration-muted-foreground/60 underline-offset-2 hover:text-primary hover:decoration-solid"
                    title={t("Come si arriva a questo numero")} onClick={() => setSpiegato("marginePct")}>{t("Margine dopo struttura %")}</button>
                </th>
                <td className={cn(cella, nasc.budget)}>{pct(p.marginePct.budget)}</td>
                <td className={cn(cella, nasc.oggi)}>{pct(p.marginePct.consuntivo)}</td>
                <td className={cn(cella, nasc.finire, "text-muted-foreground")}>{pct(p.marginePct.aFinire)}</td>
                <td className={cn(cella, nasc.finale, "font-semibold")}>{pct(p.marginePct.finale)}</td>
                <td className={cella}><Delta v={p.marginePct.delta} punti /></td>
              </tr>
              )}

            </>}
            {trattenuta && totale({ label: t("Trattenuta bancaria"), c: trattenuta.colonne, costo: true, spiega: "trattenuta",
              sottotitolo: notaTrattenuta(trattenuta, t) })}
            {trattenuta && props.mostraMargini && totale({ label: t("Margine dopo trattenuta"), c: dopoTrattenuta, forte: true, margineRiga: true, spiega: "margineTrattenuta", limite: limiteTrattenuta == null ? undefined : `≤ ${formatCurrency(limiteTrattenuta)}`, perdita: (limiteTrattenuta ?? 0) < 0 })}
          </tbody>
        </table>
      </div>
      <p className="mt-1.5 text-[11px] text-muted-foreground">
        {t("Importi senza IVA. Ad oggi: lavoro eseguito e materiali impiegati. A finire: ordini e contratti già firmati più quello che resta da spendere. Apri una voce per il dettaglio.")}
        {haStime && (
          puoSalvare ? (
            <>
              {" "}{salva.isPending ? t("Salvo la stima…") : t("Le stime sono salvate sulla commessa: le vedono i colleghi.")}{" "}
              <button type="button" className="underline" disabled={salva.isPending}
                onClick={() => {
                  const piene = Object.keys(salvate.data?.stime ?? {});
                  setBozze({});
                  scriviStime(piene.map((voce): { voce: string; importo: number | null } => ({ voce, importo: null })));
                }}>{t("Togli le stime")}</button>
            </>
          ) : haBozze ? (
            <>
              {" "}<strong className="text-orange-800">{!props.orderId
                ? t("Stai simulando: le stime scritte qui non sono salvate.")
                : salvate.isError
                  ? t("Le stime non si possono salvare adesso: valgono finché la pagina resta aperta.")
                  : t("Senza il permesso di modificare la commessa le stime scritte qui non si salvano.")}</strong>{" "}
              <button type="button" className="underline"
                onClick={() => setBozze(Object.fromEntries(Object.keys(stime).map((voce): [string, number | undefined] => [voce, undefined])))}>{t("Togli le stime")}</button>
            </>
          ) : null
        )}
      </p>
      {spiegato && (() => {
        const contr: ColonnePrevisione = { ...ricaviInVista, delta: null };
        const fonteMaturato = p.ricavi.consuntivo == null
          ? t("Ad oggi: il ricavo maturato manca, perché non c'è né un SAL confermato né l'avanzamento dei lavori.")
          : props.maturatoStimato ? t("Ad oggi: ricavo maturato stimato sull'avanzamento dei lavori, non su un SAL confermato.") : props.maturatoDaContratto ? t("Ricavo dal contratto, fatturato per intero.") : t("Ad oggi: ricavo maturato dall'ultimo SAL confermato.");
        const r = (key: string, label: string, c: ColonnePrevisione, extra: Partial<RigaSpiegazione> = {}): RigaSpiegazione => ({ key, label, c, ...extra });
        const pctC: ColonnePrevisione = { ...p.marginePct, delta: null };
        const spieg: Record<Totale, { titolo: string; descrizione: string; righe: RigaSpiegazione[]; note: string[] }> = {
          ricavi: { titolo: t("Ricavi"), descrizione: t("Quanto vale il lavoro per il committente, senza IVA."),
            righe: [r("ricavi", t("Ricavi"), contr, { forte: true })],
            note: props.ricaviRiservati ? [t("Solo chi vede gli importi di vendita")]
              : [t("Budget: il valore del contratto della commessa."), fonteMaturato, t("A finire: la parte del contratto ancora da maturare.")] },
          costi: { titolo: t("Costi diretti"), descrizione: t("La somma delle voci di costo del cantiere. Clicca una voce per vederne fatture e costi."),
            righe: [...p.voci.map((v, i) => r(v.key, t(v.label), v, { segno: i === 0 ? "" : "+", ...(props.orderId && VOCI_DA_FATTURE.has(v.key) ? { onApri: () => apriVoce(v) } : {}) })),
              r("totale", t("Costi diretti"), p.costiDiretti, { segno: "=", forte: true, limite: limiti.costi })],
            note: [t("Ad oggi: costi già maturati. A finire: ordini e contratti già firmati più quello che resta da spendere.")] },
          margineDiretto: { titolo: t("Margine diretto"), descrizione: t("Ricavi meno costi diretti, prima delle spese di struttura."),
            righe: [r("ricavi", t("Ricavi"), contr), r("costi", t("Costi diretti"), p.costiDiretti, { segno: "−", limite: limiti.costi }), r("margine", t("Margine diretto"), p.margineDiretto, { segno: "=", forte: true, limite: limiti.diretto })],
            note: [fonteMaturato] },
          struttura: { titolo: t("Quota struttura"), descrizione: t("La parte delle spese fisse dell'azienda che tocca a questa commessa."),
            righe: [r("struttura", t("Quota struttura"), p.struttura, { forte: true })],
            note: [t("Le spese fisse (ufficio, affitti, personale non di cantiere) si dividono tra le commesse secondo le date dei lavori."), t("Ad oggi: la parte del periodo già trascorsa. A finire: quella che manca fino a fine lavori.")] },
          margineDopo: { titolo: t("Margine dopo struttura"), descrizione: t("Margine diretto meno la quota di struttura: è un dato gestionale, non l'utile dell'azienda."),
            righe: [r("diretto", t("Margine diretto"), p.margineDiretto, { limite: limiti.diretto }), r("struttura", t("Quota struttura"), p.struttura, { segno: "−" }), r("dopo", t("Margine dopo struttura"), p.margineDopoStruttura, { segno: "=", forte: true, limite: limiti.dopo })],
            note: [fonteMaturato] },
          trattenuta: { titolo: t("Trattenuta bancaria"), descrizione: t("L'11% che la banca trattiene sui bonifici per i bonus edilizi, calcolato sull'importo diviso 1,22."),
            righe: [r("trattenuta", t("Trattenuta bancaria"), trattenuta?.colonne ?? margine, { forte: true })],
            note: [t("Ad oggi: sui bonifici già incassati. A finire: su quello che il cliente deve ancora pagare."), t("Se il bonifico è già registrato vale la cifra della contabile."), t("È un anticipo di imposte: si recupera nella dichiarazione dei redditi.")] },
          margineTrattenuta: { titolo: t("Margine dopo trattenuta"), descrizione: t("Quello che resta tolta anche la trattenuta della banca."),
            righe: [r("margine", titoloMargine, { ...margine, delta: null }), r("trattenuta", t("Trattenuta bancaria"), trattenuta?.colonne ?? margine, { segno: "−" }), r("dopo", t("Margine dopo trattenuta"), dopoTrattenuta, { segno: "=", forte: true })],
            note: [fonteMaturato] },
          marginePct: { titolo: t("Margine %"), descrizione: t("Margine dopo struttura diviso i ricavi della stessa colonna."),
            righe: [r("dopo", t("Margine dopo struttura"), p.margineDopoStruttura, { limite: limiti.dopo }), r("ricavi", t("Ricavi"), contr, { segno: "÷" }), r("pct", t("Margine %"), pctC, { segno: "=", forte: true, percentuale: true })],
            note: [fonteMaturato] },
        };
        const s = spieg[spiegato];
        return <SpiegazionePrevisioneDialog titolo={s.titolo} descrizione={s.descrizione} righe={s.righe} note={s.note} onClose={() => setSpiegato(null)} />;
      })()}
      {finestra && props.orderId && (
        <Suspense fallback={null}>
          <DettaglioCostiVoceDialog riepilogoAcquisti={(finestra.filtro.per === "ordini" && (finestra.filtro.voce ?? "materiali") === "materiali") || (finestra.filtro.per === "voce" && finestra.filtro.voce === "materiali") ? props.riepilogoAcquisti : undefined} orderId={props.orderId} titolo={finestra.titolo} filtro={finestra.filtro} manodopera={finestra.manodopera} nelConto={finestra.nelConto} onClose={() => setFinestra(null)} />
        </Suspense>
      )}
    </section>
  );
}
