import { durataDaDate } from "@/lib/orders/durataGantt";
import { AnteprimaGantt } from "./SpostaGantt";
import { ETICHETTA_STATO, formatiCrono } from "./formatiCronoprogramma";
import { GraficoCronoprogramma, LegendaCronoprogramma } from "./GraficoCronoprogramma";
import { fasiVisibili, fineAllungata, rispondeAlFiltro, scalaDiBase, settimanaDi, ultimaFase, type FiltroCrono, type ScalaCrono } from "@/lib/orders/vistaCronoprogramma";
import { Input } from "@/components/ui/input";
import { modificabile, pianificabile, spostaGantt } from "@/lib/orders/spostaGantt";
import type { Vincolo } from "@/lib/orders/scenarioCantiere";
import { ScenarioCantiere } from "./ScenarioCantiere";
import { previsioneFase } from "@/lib/orders/previsioneFase";
import { PianoDalPreventivo } from "./PianoDalPreventivo";
import { EmptyRow } from "./EmptyRow";
import { BarraSezione, FiltriSezione, NumeriSezione, type VoceFiltro } from "./SezioneCommessa";
import { RiquadroCommessa } from "./TabellaCommessa";
import { useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, CalendarRange, Download, Loader2, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatCurrency } from "@/lib/formatters";
import { usePermissions } from "@/hooks/usePermissions";
import { useOrderWorkPhases } from "@/hooks/useOrderWorkPhases";
import { useAvanzamentoCommessa } from "@/hooks/useAvanzamentoCommessa";
import { useIsMobile } from "@/hooks/use-mobile";
import { planningDay } from "@/lib/orders/planning";
import { useCronoprogramma } from "@/hooks/useCronoprogramma";
import { useSottofasi } from "@/hooks/useSottofasi";
import { useCalendarioCantiere } from "@/hooks/useCalendarioCantiere";
import { TabellaCronoprogramma } from "./TabellaCronoprogramma";
import { righeTabellaCronoprogramma } from "@/lib/orders/tabellaCronoprogramma";
import { vociDelleSottofasi, type Sottofase } from "@/lib/orders/sottofasi";
import { useCostiMaterialiFasi } from "@/hooks/useCostiMaterialiFasi";
import { useCostiDirettiFasi } from "@/hooks/useCostiDirettiFasi";
import { ripartisciCostiDiretti } from "@/lib/orders/costiDirettiFasi";
import { posaPerFaseDi } from "@/lib/distinta/consumiMateriali";
import { useVociPrevisteFasi } from "@/hooks/useVociPrevisteFasi";
import { economiaFasi, type EconomiaFase } from "@/lib/orders/economiaFasi";
import {
  avanzamentoComplessivo,
  fasiCronoprogramma,
  giornoLocale,
  giorniTra,
  intervalloCronoprogramma,
  intervalloRealeFase as reale,
  lavoroRealeFasi,
  ritardoFase,
  riepilogoCronoprogramma,
  sottofasiCronoprogramma,
  traguardiCommessa,
  type FaseCrono,
  type SottofaseCrono,
} from "@/lib/orders/cronoprogramma";
import { Button } from "@/components/ui/button";
import { costoSforato, fontePrevistoTesto } from "./EconomiaFaseRiga";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

/** Sotto questo numero le fasi si vedono tutte: come nella colonna delle Lavorazioni. */
const FASI_CON_RICERCA = 8;

export interface CommessaCronoprogramma {
  quote_id?: string | null;
  created_at: string;
  work_start_date: string | null;
  work_end_date: string | null;
  expected_date: string | null;
  /** Per l'intestazione del PDF. */
  order_code?: string | null;
  description?: string | null;
  work_description?: string | null;
  client_name?: string | null;
  indirizzo_lavori?: string | null;
}

function Dettaglio({
  fase,
  oggi,
  economia,
  vedeVenduto,
  vedeCosti,
}: {
  fase: FaseCrono;
  oggi: string;
  economia?: EconomiaFase;
  vedeVenduto: boolean;
  vedeCosti: boolean;
}) {
  const tr = useT();
  const { lunga, giorni } = formatiCrono(tr);
  const r = reale(fase, oggi);
  return (
    <div className="space-y-2 text-sm">
      <p className="break-words font-semibold">{fase.nome}</p>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs [&_dd]:break-words">
        <dt className="text-muted-foreground">{tr("Stato")}</dt>
        <dd>{tr(ETICHETTA_STATO[fase.stato])} · {fase.avanzamento}%</dd>
        <dt className="text-muted-foreground">{tr("Previsto")}</dt>
        <dd>{fase.dateIncoerenti ? tr("Date da verificare") : fase.previstoInizio && fase.previstoFine ? tr("dal {da} al {a} ({durata})", { da: lunga(fase.previstoInizio), a: lunga(fase.previstoFine), durata: giorni(giorniTra(fase.previstoInizio, fase.previstoFine) + 1) }) : fase.previstoInizio ? tr("Inizio {data} · fine da definire", { data: lunga(fase.previstoInizio) }) : fase.previstoFine ? tr("Fine {data} · inizio da definire", { data: lunga(fase.previstoFine) }) : tr("Da pianificare")}</dd>
        <dt className="text-muted-foreground">{tr("Reale")}</dt>
        <dd>
          {fase.dateIncoerenti ? tr("Date da verificare") : fase.realeFine && !fase.realeInizio
            ? tr(fase.chiusuraRegistrata ? "Chiusura registrata {data} · inizio non rilevato" : "Ultimo rapportino {data} · inizio non rilevato", { data: lunga(fase.realeFine) })
            : r
            ? fase.realeFine
              ? tr(fase.chiusuraRegistrata ? "dal {da} al {a}" : "dal {da} al {a} (ultimo rapportino, chiusura non datata)", { da: lunga(r[0]), a: lunga(fase.realeFine) })
              : tr(fase.stato === "in_corso" ? "dal {da}, in corso" : "dal {da}, senza chiusura registrata", { da: lunga(r[0]) })
            : fase.stato === "da_iniziare" ? tr("Non ancora rilevato") : fase.stato === "completata" ? tr("Completata · data di chiusura non disponibile") : tr("Nessun rapportino sulla fase")}
        </dd>
        {(fase.ritardoInizio > 0 || fase.ritardoFine > 0) && <>
          <dt className="text-muted-foreground">{fase.stato === "completata" ? tr("Scostamento storico") : tr("Ritardo")}</dt>
          <dd className={cn("font-medium", fase.stato === "completata" ? "text-muted-foreground" : "text-orange-800 dark:text-orange-300")}>
            {[fase.ritardoInizio > 0 ? tr("inizio +{durata}", { durata: giorni(fase.ritardoInizio) }) : null, fase.ritardoFine > 0 ? tr("fine +{durata}", { durata: giorni(fase.ritardoFine) }) : null].filter(Boolean).join(" · ")}
          </dd>
        </>}
        {fase.ore > 0 && <>
          <dt className="text-muted-foreground">{tr("Ore")}</dt>
          <dd>{tr("{ore} h dichiarate nei rapportini inviati/approvati", { ore: fase.ore.toLocaleString(intlCampo()) })}</dd>
        </>}
        {economia && vedeVenduto && <>
          <dt className="text-muted-foreground">{tr("Venduto")}</dt>
          <dd className="tabular-nums">{economia.fonteVenduto !== null ? formatCurrency(economia.venduto) : "—"}</dd>
        </>}
        {economia && vedeCosti && <>
          <dt className="text-muted-foreground">{tr("Costo previsto")}</dt>
          <dd className="tabular-nums">{formatCurrency(economia.costoPrevisto)}{fontePrevistoTesto(economia) && <span className="ml-1 text-xs text-muted-foreground">({fontePrevistoTesto(economia)})</span>}</dd>
          <dt className="text-muted-foreground">{tr("Costo consuntivo")}</dt>
          <dd className={cn("tabular-nums", costoSforato(economia) && "font-medium text-rose-700")}>
            {formatCurrency(economia.costoConsuntivo)}
            {costoSforato(economia) && ` (+${formatCurrency(economia.scostamento)})`}
          </dd>
        </>}
      </dl>
    </div>
  );
}

/**
 * Cronoprogramma della commessa (06/10/2026): un Gantt con la firma del
 * contratto, le fasi con le date previste (barra chiara, con l'avanzamento
 * dentro) e reali (barra piena sotto, rossa oltre la fine prevista), oggi e i
 * ritardi. Le date reali vengono dai rapportini e dalla chiusura delle fasi;
 * i numeri economici seguono i permessi. Da telefono si usa l'agenda delle fasi.
 */
export function CronoprogrammaCommessa({
  orderId,
  order,
  onOpenLavorazioni,
  onOpenDate,
}: {
  orderId: string;
  order: CommessaCronoprogramma;
  onOpenLavorazioni?: () => void;
  onOpenDate?: () => void;
}) {
  const tr = useT();
  const { breve, lunga, giorni } = formatiCrono(tr);
  const { canViewOrderAmounts, canViewCosts, canEditOrders, solaLettura, canViewMezzi } = usePermissions();
  const [vincoli,setVincoli]=useState<Record<string,Vincolo>>({});
  const puoModificare = canEditOrders && !solaLettura;
  const [bozza,setBozza]=useState<{ordine:string;id:string;delta:number;fine?:string|null;fasi:FaseCrono[]}|null>(null);
  const { phases, spostaDate, piano:condiviso, modificaPiano, materials = [], allAssignments = [], isLoading, isError, refetch } = useOrderWorkPhases(orderId,true);
  const crono = useCronoprogramma(orderId, order.quote_id ?? null);
  const [sub,setSub]=useState<{ordine:string;fase:FaseCrono;voce:Sottofase}|null>(null);
  const { perFase: sottofasiDi, pianifica:salvaSub } = useSottofasi(orderId);
  const standard = useCalendarioCantiere();
  const settimana=useMemo(()=>condiviso?.data?.giorni??[1,2,3,4,5],[condiviso?.data?.giorni]);
  const occupato=!condiviso?.data || condiviso.isError || modificaPiano.isPending;
  const lavorativo = useMemo(()=> (iso:string)=>settimana.includes(new Date(iso+"T12:00:00Z").getUTCDay()) &&
    !(standard.chiusure?.has(iso)??false),[settimana,standard.chiusure]);
  const calendario = {...standard,lavorativo};
  const isMobile = useIsMobile();
  const [periodoScelto, setPeriodo] = useState<"previsto" | "confronto" | null>(null);
  const [scalaScelta, setScala] = useState<ScalaCrono | null>(null);
  const [filtro, setFiltro] = useState<FiltroCrono>("tutte");
  const [cerca, setCerca] = useState("");
  const [vaiA, setVaiA] = useState({ oggi: 0, prima: 0 });
  const [vista, setVista] = useState<"grafico" | "tabella">("grafico");
  const [stampa, setStampa] = useState<"pronta" | "in_corso">("pronta");
  // Due versioni del PDF: con chi lavora (responsabile, capocantiere, squadre, ditte) o senza.
  const [conPersone, setConPersone] = useState(false);
  const { data: costiMateriali } = useCostiMaterialiFasi(orderId, canViewCosts);
  const posaPerFase = useMemo(() => posaPerFaseDi(costiMateriali?.rapportini, materials), [costiMateriali, materials]);
  const { data: vociPreviste } = useVociPrevisteFasi(orderId, canViewCosts);
  // Lo stesso consuntivo delle Lavorazioni: anche fatture e spese della commessa.
  const { data: costiDiretti } = useCostiDirettiFasi(orderId, canViewCosts);
  const quoteCosti = useMemo(
    () => (costiDiretti?.costi ? ripartisciCostiDiretti({ costi: costiDiretti.costi, fasi: phases, ditte: costiDiretti.ditte, contratti: costiDiretti.contratti }) : []),
    [costiDiretti, phases],
  );
  const { daMostrare: avanzamentoDellaCommessa } = useAvanzamentoCommessa(orderId);

  const oggi = giornoLocale(new Date().toISOString());
  const economia = useMemo(
    () => economiaFasi({ fasi: phases, righe: materials, assegnazioni: allAssignments, acquisti: costiMateriali?.acquisti, registrazioniOda: costiMateriali?.registrazioniOda, movimenti: costiMateriali?.movimenti, posaPerFase, vociPreviste, costiDiretti: quoteCosti }),
    [phases, materials, allAssignments, costiMateriali, posaPerFase, vociPreviste, quoteCosti],
  );
  const fasi = useMemo(
    () => fasiCronoprogramma(
      phases.map((p) => ({ id: p.id, name: p.name, status: p.status, percentuale: p.percentuale, start_date: p.start_date, end_date: p.end_date, completata_il: p.completata_il, iniziata_il: p.iniziata_il ?? null })),
      lavoroRealeFasi(crono.rapportini),
      oggi,
    ),
    [phases, crono.rapportini, oggi],
  );
  // Le sottofasi datate di ogni fase: una riga sottile ciascuna, sotto la fase.
  const sotto = useMemo(() => {
    const mappa = new Map<string, SottofaseCrono[]>();
    for (const f of fasi) {
      const righe = sottofasiCronoprogramma(f, sottofasiDi.get(f.id) ?? [], oggi, lavorativo);
      if (righe.length) mappa.set(f.id, righe);
    }
    return mappa;
  }, [fasi, sottofasiDi, oggi, lavorativo]);
  const traguardi = useMemo(() => traguardiCommessa({
    firmaPreventivo: crono.firmaPreventivo,
    aperturaCommessa: giornoLocale(order.created_at),
    inizioLavori: order.work_start_date,
    fineLavori: order.work_end_date,
    consegna: order.expected_date,
  }), [crono.firmaPreventivo, order.created_at, order.work_start_date, order.work_end_date, order.expected_date]);

  // Active work opens on the comparison including today; completed jobs open on
  // their readable planned period. An explicit selection always wins.
  const periodo = periodoScelto ?? (fasi.some(f => f.stato !== "completata") ? "confronto" : "previsto");
  const dateSottofasi = useMemo(
    // Solo il previsto delle sottofasi: una spunta lontana (dati vecchi) non allunga il grafico.
    () => [...sotto.values()].flat().flatMap((s) => [s.previstoInizio, s.previstoFine]),
    [sotto],
  );
  // La tabella: fasi e sottofasi con date, giorni, persone, quantità e costi della voce del computo.
  const righeTabella = useMemo(() => righeTabellaCronoprogramma(fasi, sottofasiDi, sotto, {
    economia: economia.perFase, voci: vociDelleSottofasi(vociPreviste ?? []).perSottofase,
  }), [fasi, sottofasiDi, sotto, economia, vociPreviste]);
  const visibili = useMemo(() => fasiVisibili(fasi, sottofasiDi, { filtro, cerca, oggi }), [fasi, sottofasiDi, filtro, cerca, oggi]);
  const righeVisibili = useMemo(() => {
    const quali = new Map(visibili.map((v) => [v.fase.id, v]));
    const righe: typeof righeTabella = [];
    let fase: (typeof visibili)[number] | undefined;
    for (const r of righeTabella) {
      if (r.livello === 0) fase = quali.get(r.id);
      if (fase && (r.livello === 0 || !fase.soloSottofasi || fase.soloSottofasi.has(r.id))) righe.push(r);
    }
    return righe;
  }, [righeTabella, visibili]);
  // Il PDF da stampare: tutte le fasi con tutte le sottofasi, sullo stesso periodo del grafico.
  const asse = useMemo(() => intervalloCronoprogramma(fasi, traguardi, oggi, periodo, dateSottofasi), [fasi, traguardi, oggi, periodo, dateSottofasi]);
  const scaricaPdf = async () => {
    setStampa("in_corso");
    try {
      const { pdfCronoprogramma } = await import("@/lib/orders/pdfCronoprogramma");
      const { aziendaPerStampa, personePerStampa } = await import("@/lib/orders/datiStampaCronoprogramma");
      const [azienda, persone] = await Promise.all([
        aziendaPerStampa(orderId).catch((): null => null),
        conPersone ? personePerStampa(orderId, allAssignments).catch((): null => null) : Promise.resolve(null),
      ]);
      const blob = await pdfCronoprogramma({
        azienda, persone,
        descrizione: order.work_description || order.description || null,
        // «Periodo previsto» stampa il previsionale da dare al cliente; «Previsto e reale» lo stato dei lavori.
        modo: periodo === "previsto" ? "previsionale" : "avanzamento",
        titolo: `${periodo === "previsto" ? "Cronoprogramma previsionale" : "Avanzamento lavori"}${order.order_code ? ` · ${order.order_code}` : ""}`,
        dettagli: [order.client_name, order.indirizzo_lavori].filter(Boolean).join(" · ") || undefined,
        righe: righeTabella, da: asse.da, a: asse.a, oggi,
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url; link.download = `${periodo === "previsto" ? "cronoprogramma" : "avanzamento-lavori"}${order.order_code ? `-${order.order_code}` : ""}.pdf`; link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } finally {
      setStampa("pronta");
    }
  };
  const scala = scalaScelta ?? scalaDiBase(asse.giorni);
  const avanzamento = avanzamentoDellaCommessa(avanzamentoComplessivo(fasi));
  const riepilogo = riepilogoCronoprogramma(fasi);
  const sullaFine = riepilogo.aperteInRitardo.map(ritardoFase).filter((r) => r?.su === "fine");
  const sullInizio = riepilogo.aperteInRitardo.map(ritardoFase).filter((r) => r?.su === "inizio");
  const ritardoMassimo = Math.max(0, ...sullaFine.map((r) => r!.giorni));
  const contratto = traguardi.find((t) => t.tipo === "contratto" || t.tipo === "apertura");
  const datePreviste = fasi.flatMap((f) => [f.previstoInizio, f.previstoFine]).filter((d): d is string => !!d).sort();
  const lavoriDa = planningDay(order.work_start_date) || datePreviste[0] || null;
  const lavoriA = planningDay(order.work_end_date) || datePreviste[datePreviste.length - 1] || null;
  const ultima = ultimaFase(fasi, planningDay(order.work_end_date) || null);
  const conta = (f: FiltroCrono) => fasi.filter((x) => rispondeAlFiltro(x, f, oggi)).length;
  const inRitardo = conta("ritardo"), senzaDate = conta("senza_date"), laSettimana = settimanaDi(oggi);
  const filtri: VoceFiltro<FiltroCrono>[] = [
    { valore: "tutte", nome: tr("Tutte"), n: fasi.length },
    { valore: "ritardo", nome: tr("In ritardo"), n: inRitardo, daFare: inRitardo > 0 },
    { valore: "settimana", nome: tr("Questa settimana"), n: conta("settimana"), voce: `${tr("Questa settimana")} ${conta("settimana")}, ${breve(laSettimana.da)} – ${breve(laSettimana.a)}` },
    ...(senzaDate > 0 || filtro === "senza_date" ? [{ valore: "senza_date" as const, nome: tr("Senza date"), n: senzaDate, daFare: true }] : []),
    { valore: "fatte", nome: tr("Fatte"), n: riepilogo.completate },
  ];
  const fuoriPeriodo = fasi.filter(f => [f.realeInizio, f.realeFine].some(d => d && (d < asse.da || d > asse.a)));

  const proiezioni = useMemo(() => fasi.flatMap(f => {
    const stima = previsioneFase(f, oggi, lavorativo);
    return stima ? [{ ...stima, fase: f }] : [];
  }).sort((a,b) => (b.scarto ?? 0) - (a.scarto ?? 0)), [fasi,oggi,lavorativo]);
  const piano = canEditOrders && !solaLettura
    ? <PianoDalPreventivo key={orderId} orderId={orderId} fasi={phases} calendario={calendario} /> : null;
  // La testata è quella di tutte le schede della commessa, anche mentre carica o quando è vuoto.
  const cornice = (contenuto: ReactNode, testata?: { riassunto?: ReactNode; avvisi?: ReactNode; azioni?: ReactNode; numeri?: ReactNode }) => (
    <section aria-label={tr("Cronoprogramma della commessa")}>
      <RiquadroCommessa vista icona={<CalendarRange />} titolo={tr("Cronoprogramma")} {...testata}>{contenuto}</RiquadroCommessa>
    </section>
  );
  if (isLoading || crono.isLoading) {
    return cornice(
      <p role="status" className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
        <Loader2 className="h-5 w-5 animate-spin" />{tr("Preparo il cronoprogramma…")}
      </p>
    );
  }
  if (isError || crono.isError) {
    return cornice(
      <div role="alert"><EmptyRow icon={AlertTriangle} action={<Button variant="outline" size="sm" onClick={() => { void refetch(); void crono.refetch(); }}>{tr("Riprova")}</Button>}>
        {tr("Il cronoprogramma non si è caricato. Controlla la connessione e riprova.")}
      </EmptyRow></div>
    );
  }
  if (fasi.length === 0) {
    return cornice(
      <div className="space-y-3">
        <EmptyRow icon={CalendarRange} action={onOpenLavorazioni && <Button size="sm" variant="outline" onClick={onOpenLavorazioni}>{tr("Vai alle lavorazioni")}</Button>}>
          {tr("Per vedere il cronoprogramma servono le fasi di lavoro con le loro date.")}
        </EmptyRow>
        {piano}
      </div>
    );
  }

  return cornice(
    <div className="space-y-3">
      {/* Cosa guardare: ricerca e filtri. Da telefono ci sono solo questi, il resto è da scrivania. */}
      <BarraSezione>
        {fasi.length > FASI_CON_RICERCA && <div className="relative min-w-48 flex-1 sm:max-w-60">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground sm:top-2" aria-hidden="true" />
          <Input type="search" value={cerca} onChange={(e) => setCerca(e.target.value)} aria-label={tr("Cerca una fase")} placeholder={tr("Cerca una fase")} className="h-9 pl-8 sm:h-8 md:text-[13px]"
            onKeyDown={(e) => {
              if (e.key === "Escape") setCerca("");
              else if (e.key === "Enter") setVaiA((v) => ({ ...v, prima: v.prima + 1 }));
            }} />
        </div>}
        <FiltriSezione etichetta={tr("Filtra le fasi")} scelto={filtro} onScegli={setFiltro} voci={filtri} />
        {!isMobile && <FiltriSezione modi className="ml-auto" etichetta={tr("Vista")} scelto={vista} onScegli={setVista}
          voci={[{ valore: "grafico", nome: tr("Grafico") }, { valore: "tabella", nome: tr("Tabella") }]} />}
      </BarraSezione>
      {!isMobile && <BarraSezione>
        <FiltriSezione modi etichetta={tr("Periodo del grafico")} scelto={periodo} onScegli={setPeriodo}
          voci={[{ valore: "previsto", nome: tr("Periodo previsto") }, { valore: "confronto", nome: tr("Previsto e reale") }]} />
        {vista === "grafico" && <>
          <FiltriSezione modi etichetta={tr("Scala del cronoprogramma")} scelto={scala} onScegli={setScala}
            voci={[{ valore: "adatta", nome: tr("Tutto"), voce: tr("Adatta al riquadro") }, { valore: "mesi", nome: tr("Mesi") }, { valore: "settimane", nome: tr("Settimane") }, { valore: "giorni", nome: tr("Giorni") }]} />
          {!riepilogo.tutteChiuse && oggi >= asse.da && oggi <= asse.a && <Button size="sm" variant="outline" onClick={() => setVaiA((v) => ({ ...v, oggi: v.oggi + 1 }))}>{tr("Vai a oggi")}</Button>}
          {(() => {
            const testo = tr("Periodo visualizzato: {da} → {a} · giorni di calendario", { da: lunga(asse.da), a: lunga(asse.a) });
            return <span className="min-w-40 flex-1 truncate text-right text-xs text-muted-foreground max-lg:hidden" title={testo}>{testo}</span>;
          })()}
        </>}
      </BarraSezione>}

      {visibili.length === 0 && <div role="status"><EmptyRow icon={CalendarRange} action={<Button size="sm" variant="outline" onClick={() => { setCerca(""); setFiltro("tutte"); }}>{tr("Mostra tutte le fasi")}</Button>}>
        {tr(cerca.trim() ? "Nessuna fase con questo nome." : "Nessuna fase")}
      </EmptyRow></div>}

      {vista === "grafico" && visibili.length > 0 && <>
      {fuoriPeriodo.length > 0 && <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs text-muted-foreground">
        <span>{tr("{n} fasi hanno date reali fuori dal periodo visualizzato. Le date restano disponibili nei dettagli.", { n: fuoriPeriodo.length })}</span>
        <Button size="sm" variant="outline" onClick={() => setPeriodo("confronto")}>{tr("Mostra tutto il confronto")}</Button>
      </div>}

      <GraficoCronoprogramma fasi={visibili} sottofasiDi={sottofasiDi} sotto={sotto} traguardi={traguardi} asse={asse} oggi={oggi}
        confronto={periodo === "confronto"} scala={scala} telefono={isMobile} vaiA={vaiA}
        modificabile={(f) => puoModificare && modificabile(f)} pianificabile={(f) => puoModificare && pianificabile(f)}
        sottofasePianificabile={(f, s) => puoModificare && !s.fatta && !s.realeInizio && f.stato !== "completata"}
        onPianifica={(f) => setBozza({ ordine: orderId, id: f.id, delta: 0, fasi })}
        onSposta={(f, delta) => setBozza({ ordine: orderId, id: f.id, delta, fasi })}
        onAllunga={(f, delta) => setBozza({ ordine: orderId, id: f.id, delta: 0, fine: delta ? fineAllungata(f, delta, lavorativo) : null, fasi })}
        onPianificaSottofase={(f, id) => { const voce = (sottofasiDi.get(f.id) ?? []).find((v) => v.id === id); if (voce) setSub({ ordine: orderId, fase: f, voce }); }}
        anteprima={(f, modo, delta) => {
          if (modo === "allunga") { const al = fineAllungata(f, delta, lavorativo); return al ? { dal: f.previstoInizio!, al } : null; }
          // Le stesse regole del salvataggio; se lo spostamento non è ammesso lo spiega la finestra di conferma.
          try { return spostaGantt(fasi, f.id, delta, lavorativo, vincoli).find((c) => c.id === f.id) ?? null; } catch { return null; }
        }}
        dettaglio={(f) => {
          const eco = economia.perFase.get(f.id);
          return <>
            {canViewCosts && eco && costoSforato(eco) && <p className="mb-2 rounded bg-rose-50 px-2 py-1 text-xs font-medium text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">{tr("costo +{importo}", { importo: formatCurrency(eco.scostamento) })}</p>}
            {puoModificare && pianificabile(f) && <Button size="sm" variant="outline" className="mb-2"
              onClick={() => setBozza({ ordine: orderId, id: f.id, delta: 0, fasi })}>{tr("Modifica date previste")}</Button>}
            <Dettaglio fase={f} oggi={oggi} economia={eco} vedeVenduto={canViewOrderAmounts} vedeCosti={canViewCosts} />
          </>;
        }} />

      {bozza && bozza.ordine===orderId && canEditOrders && !solaLettura &&
        <AnteprimaGantt sottofasi={sottofasiDi} id={bozza.id} delta={bozza.delta} fine={bozza.fine} fasi={bozza.fasi} lav={lavorativo}
          vincoli={vincoli} scadenza={order.work_end_date} salva={spostaDate.mutateAsync} chiudi={()=>setBozza(null)} />}
      {sub && sub.ordine===orderId && canEditOrders && !solaLettura &&
        <AnteprimaGantt figlia id={sub.voce.id} delta={0} lav={lavorativo} vincoli={{}}
          fasi={[{...sub.fase,id:sub.voce.id,nome:sub.voce.name,stato:"da_iniziare",avanzamento:0,
            realeInizio:null,realeFine:null,previstoInizio:sub.voce.data_inizio??null,previstoFine:sub.voce.data_fine??null}]}
          salva={async ([c])=>salvaSub.mutateAsync({id:c.id,attesa:sub.voce,data_inizio:c.dal,data_fine:c.al,giorni:Number(durataDaDate(c.dal,c.al,lavorativo))})}
          chiudi={()=>setSub(null)} />}
      <LegendaCronoprogramma confronto={periodo === "confronto"} stimate={[...sotto.values()].some((r) => r.some((s) => s.stimata))} />
      {puoModificare && fasi.some(modificabile) && <p className="text-xs text-muted-foreground max-md:hidden">{tr("Trascina una barra da iniziare per spostarla, dal bordo destro per allungarla. Prima di salvare vedi le nuove date.")}</p>}
      </>}

      {!isMobile && vista === "tabella" && visibili.length > 0 && <TabellaCronoprogramma righe={righeVisibili} vediCosti={canViewCosts} vediVenduto={canViewOrderAmounts}
        onEsporta={async () => {
          const { esportaCronoprogrammaExcel } = await import("@/lib/orders/esportaCronoprogramma");
          const blob = await esportaCronoprogrammaExcel(righeTabella, "Cronoprogramma", { costi: canViewCosts, venduto: canViewOrderAmounts });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a"); a.href = url; a.download = "cronoprogramma.xlsx"; a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }} />}

      {piano}
      {canEditOrders && !solaLettura && <div className="space-y-2">
        <details className="rounded-xl border px-3 py-2 text-sm">
          <summary className="cursor-pointer font-medium">Giorni di lavoro · {settimana.length} su 7</summary>
          <fieldset className="mt-2">
          <legend className="sr-only">Giorni lavorativi</legend>
          <div className="flex flex-wrap gap-1">
            {["Lunedì","Martedì","Mercoledì","Giovedì","Venerdì","Sabato","Domenica"].map((nome,i)=>{
              const d=(i+1)%7, attivo=settimana.includes(d);
              return <button key={nome} type="button" aria-pressed={attivo} disabled={occupato || (attivo&&settimana.length===1)}
                className={cn("rounded-lg border px-3 py-1.5",attivo?"border-orange-200 bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300 dark:border-orange-500/40":"text-muted-foreground")}
                onClick={()=>{
                  const giorni=attivo?settimana.filter(x=>x!==d):[...settimana,d];
                  modificaPiano.mutate({giorni});
                }}>{attivo?"✓ ":""}{nome}</button>;
            })}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">Seleziona i giorni in cui lavori. Festività e chiusure sono escluse. Giorni condivisi con gli operatori della commessa. Le date salvate restano invariate.</p>
        </fieldset>
        </details>
        {condiviso?.isError && <button type="button" className="text-sm underline" onClick={()=>condiviso.refetch()}>Calendario non disponibile · Riprova</button>}
        <ScenarioCantiere dopo={condiviso?.data?.dopo} occupato={occupato} collega={(fase,dopo)=>modificaPiano.mutate({fase,dopo})} suVincoli={setVincoli} key={orderId} orderId={orderId} fasi={fasi} assegnazioni={allAssignments} materiali={materials} oggi={oggi} lav={lavorativo} mezzi={!!canViewMezzi}/>
      </div>}
      {periodo !== "previsto" && proiezioni.length > 0 && (
        <details className="rounded-xl border px-3 py-2 text-sm">
          <summary className="cursor-pointer font-semibold">{tr("Fine stimata al ritmo attuale")} · {proiezioni.length}</summary>
          <p className="my-2 text-xs text-muted-foreground">{tr("Proiezione lineare dalle giornate lavorative trascorse e dalla percentuale dichiarata. Servono almeno due giornate e il 5% di avanzamento. Le date del piano restano invariate.")}</p>
          {proiezioni.map(({fase, fine, restanti, scarto, trascorsi})=><div key={fase.id} className="flex flex-wrap items-center gap-3 border-t py-2">
            <strong className="min-w-40 flex-1">{fase.nome}</strong>
            <span>{fase.avanzamento}% · {trascorsi} {tr("giorni trascorsi")}</span>
            <span>{restanti} {tr("giorni lavorativi residui")}</span>
            <b>{lunga(fine)}</b>
            {scarto !== null && scarto > 0 && <span className="font-medium text-orange-800 dark:text-orange-300">+{scarto} {tr("giorni di calendario sul piano")}</span>}
          </div>)}
        </details>
      )}
      <details className="rounded-md border px-3 py-2 text-xs max-md:hidden"><summary className="cursor-pointer text-muted-foreground">{tr("Traguardi della commessa ({n})", { n: traguardi.length })}</summary><dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-2">{traguardi.map(t => <div key={`${t.tipo}-${t.data}`} className="contents"><dt>{tr(t.etichetta)}</dt><dd className="tabular-nums">{lunga(t.data)}</dd></div>)}</dl></details>

    </div>,
    {
      riassunto: riepilogo.tutteChiuse ? tr("Lavori completati · {fatte}/{totale} fasi", { fatte: riepilogo.completate, totale: fasi.length })
        : sullaFine.length === 0 && sullInizio.length === 0 ? tr("Nessun ritardo aperto rilevato") : undefined,
      avvisi: (sullaFine.length > 0 || sullInizio.length > 0) && <>
        {sullaFine.length > 0 && <span className="text-xs font-semibold text-orange-800 dark:text-orange-300">
          {tr(sullaFine.length === 1 ? "{n} fase in ritardo, fino a {durata}" : "{n} fasi in ritardo, fino a {durata}", { n: sullaFine.length, durata: giorni(ritardoMassimo) })}
        </span>}
        {sullInizio.length > 0 && <span className="text-xs font-semibold text-orange-800 dark:text-orange-300">
          {tr(sullInizio.length === 1 ? "{n} fase con l'inizio in ritardo" : "{n} fasi con l'inizio in ritardo", { n: sullInizio.length })}
        </span>}
      </>,
      azioni: <>
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground max-md:hidden" title={tr("Responsabile, capocantiere, chi lavora in ogni fase e le ditte esterne")}>
          <input type="checkbox" checked={conPersone} onChange={(e) => setConPersone(e.target.checked)} className="h-4 w-4 accent-orange-600" />{tr("con chi lavora")}
        </label>
        <Button size="sm" variant="outline" className="max-md:hidden" disabled={stampa === "in_corso"} onClick={scaricaPdf}
          title={periodo === "previsto" ? tr("Il piano da dare al cliente: un colore per fase, senza stati né ritardi") : tr("Lo stato dei lavori: fatte, in corso, da fare e ritardi")}>
          {stampa === "in_corso" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}{periodo === "previsto" ? tr("PDF previsionale") : tr("PDF avanzamento")}
        </Button>
        {onOpenDate && <Button size="sm" variant="outline" className="max-md:hidden" onClick={onOpenDate}><CalendarRange className="h-4 w-4" aria-hidden="true" />{tr("Date della commessa")}</Button>}
        {onOpenLavorazioni && <Button size="sm" className="max-md:hidden" onClick={onOpenLavorazioni}>{tr("Gestisci fasi e date")}</Button>}
      </>,
      numeri: <NumeriSezione etichetta={tr("Riepilogo")}
        prima={<span className="inline-flex min-w-[min(100%,15rem)] flex-1 items-center gap-2 text-sm lg:max-w-[21rem]">
          <span className="text-xs text-muted-foreground">{tr("Avanzamento")}</span>
          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <span className="block h-full rounded-full bg-primary" style={{ width: `${avanzamento}%` }} />
          </span>
          <b className="font-semibold tabular-nums text-primary" aria-label={tr("Avanzamento {perc}%", { perc: avanzamento })}>{avanzamento}%</b>
        </span>}
        voci={[
          ...(contratto && !isMobile ? [{ nome: tr(contratto.etichetta), valore: lunga(contratto.data) }] : []),
          { nome: tr("Lavori previsti"), valore: lavoriDa && lavoriA ? `${lunga(lavoriDa)} → ${lunga(lavoriA)}` : tr("Da pianificare"), daFare: !lavoriDa || !lavoriA },
          // Quando finisce davvero il cantiere: la fine dell'ultima fase, contro la fine lavori promessa.
          ...(ultima && !riepilogo.tutteChiuse ? [{ nome: tr("Ultima fase"), valore: lunga(ultima.data), daFare: ultima.oltre > 0, nota: ultima.oltre > 0 ? tr("+{n} gg oltre la fine lavori", { n: ultima.oltre }) : undefined }] : []),
        ]} />,
    },
  );
}
