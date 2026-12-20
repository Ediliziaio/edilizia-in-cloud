import { ConsumiCantiere, FasiConto, OreFasi } from "./DettagliOperativi";
import { totaliQuadro } from "@/lib/orders/quadroPagamenti";
import { Flussi, type IndicatoriCommessa } from "./StrumentiPrevisione";
import { QuadroCantiere } from "./QuadroCantiere";
import { LottiCommessa } from "./LottiCommessa";
import { confrontoSal, simulaStruttura } from "@/lib/orders/consuntivoCommessa";
import { useImpegniAcquisti } from "@/hooks/useImpegniAcquisti";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useOrderEconomicsBase } from "@/hooks/useOrderEconomicsBase";
import { useOrderControlTasks } from "@/hooks/useOrderControlTasks";
import { useCompanyStructure } from "@/hooks/controlloGestione/useCompanyStructure";
import { residuoSubappaltiNetto } from "@/lib/orders/quadroPagamenti";
import { calculateOrderStructureImpact, strutturaResidua } from "@/lib/controlloGestione/strutturaCommessa";
import { fmtMesi, mesiApertura } from "@/lib/controlloGestione/tempoCommessa";
import { useCostoPrevistoCommessa } from "@/hooks/useCostoPrevistoCommessa";
import { leggiSalIncluso, scartoDiretti, useCostiDirettiPerTipo, useCostiDirettiPerVoce } from "@/hooks/useCostiDirettiPerTipo";
import { useMerceDaFatturare } from "@/hooks/useMerceDaFatturare";
import { contoEconomicoCommessa } from "@/lib/orders/contoEconomicoCommessa";
import { ContoEconomicoMacroVoci } from "@/components/orders/ContoEconomicoMacroVoci";
import { AffidabilitaConto } from "@/components/orders/AffidabilitaConto";
import { PrevisioneFineLavori } from "@/components/orders/PrevisioneFineLavori";
import { useQuadroPagamenti } from "@/components/orders/QuadroPagamentiCommessa";
import { PrintPreviewModal } from "@/components/shared/PrintPreviewModal";
import { caricaDossierEconomico } from "@/lib/orders/dossierEconomico";
import { htmlContoEconomico } from "@/lib/orders/contoEconomicoHtml";
import { usePermissions } from "@/hooks/usePermissions";
import { toast } from "sonner";
import type { OrderControlCheck } from "@/lib/orders/controlWorkflow";
import { materialCostVariance } from "@/lib/orders/materialCostVariance";
import { formatCurrency, formatCurrencyCompact, percentualeSincera } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { DonutChart, type DonutChartSegment } from "@/components/ui/donut-chart";
import { TrendingUp, TrendingDown, AlertTriangle, CheckCircle2, Circle, ArrowRight, ListChecks, Loader2, Download } from "lucide-react";

/**
 * OrderEconomicsSummary — conto economico "a colpo d'occhio" in cima alla commessa.
 *
 * Legge ricavi, costi e margine dalla stessa vista usata dal Controllo di
 * Gestione. Il preventivo articoli resta un confronto pianificato; non viene
 * usato per sostituire il consuntivo ufficiale.
 *
 * Donut in CSS puro (conic-gradient): nessuna libreria grafica → non può crashare
 * il rendering (lezione: recharts ResponsiveContainer height="100%" buttava giù la
 * pagina). Componente OrderEconomics originale lasciato intatto (no regressioni).
 */

interface EconItem {
  name?: string;
  purchase_price?: number | null;
  quantity: number;
  vat_rate?: number | null;
}

interface OrderEconomicsSummaryProps {
  salConfermato?: number | null;
  orderId: string;
  totalAmount: number;
  vatRate: number;
  items: EconItem[];
  collectedAmount: number; // NET già incassato (usato per margini/provvigioni)
  /** Cassa LORDA (IVA inclusa) = stesso numero del piano rate. Se presenti, la barra
   *  "Incassato / Da incassare" li usa al posto del netto, così non c'è un incassato
   *  diverso da quello mostrato in "€ Riepilogo" e "Avanzamento incassi". I margini
   *  sopra restano netti (non vengono toccati). */
  cashCollected?: number;
  cassaIncerta?: boolean;
  cashTotal?: number;
  /** true mentre la query order_items del genitore è in corso: evita di mostrare
   *  un "Margine 100% / Costi 0" fuorviante prima che i costi articoli arrivino. */
  itemsLoading?: boolean;
  /** Avanzamento fisico (media % fasi lavorazione). Con ≥15% sblocca la
   *  proiezione del margine a fine lavori: costi a finire = consuntivo/avanzamento. */
  avanzamentoPct?: number | null;
  workStartDate?: string | null;
  workEndDate?: string | null;
  /** Stato di evasione: «completed» chiude il cantiere anche con l'avanzamento sotto il 100%. */
  fulfillmentStatus?: string | null;
  /** Fase della commessa: l'ultima operativa e quelle di supporto chiudono il cantiere. */
  currentStatusId?: string | null;
}

/** Percentuale it-IT a 1 decimale: 36,1 (virgola, non punto). */
const pct1 = percentualeSincera;

const CHART: Record<string, string> = {
  materiali: "hsl(var(--chart-1))",
  subappalti: "hsl(215 72% 45%)",
  manodopera: "hsl(var(--chart-4))",
  provvigioni: "hsl(var(--chart-3))",
  rimborsi: "hsl(199 89% 48%)",
  errori: "hsl(var(--chart-5))",
  diretti: "hsl(var(--chart-6, var(--chart-3)))",
  professionisti: "hsl(var(--chart-2))",
  noleggi: "hsl(260 56% 55%)",
  struttura: "hsl(176 57% 33%)",
  cantiere: "hsl(34 80% 47%)",
};

export function OrderEconomicsSummary({
  salConfermato = null,
  orderId,
  totalAmount,
  vatRate,
  items,
  collectedAmount,
  cashCollected,
  cassaIncerta,
  cashTotal,
  itemsLoading = false,
  avanzamentoPct = null,
  workStartDate = null,
  workEndDate = null,
  fulfillmentStatus = null,
  currentStatusId = null,
}: OrderEconomicsSummaryProps) {
  const t = useT();
  void vatRate; // tenuto per parità d'interfaccia col conto economico esistente

  const {
    actual,
    quality: baseQuality,
    vehicleCosts,
    vehicleCostsError,
    isPending: basePending,
    isError: baseError,
    employees,
  } = useOrderEconomicsBase(orderId, totalAmount, items);
  const previsto = useCostoPrevistoCommessa(orderId, true);
  const direttiPerTipo = useCostiDirettiPerTipo(orderId, true);
  // La voce di un costo la decide il suo conto (scelta dell'azienda, poi di serie), non più solo il fornitore.
  const direttiPerVoce = useCostiDirettiPerVoce(orderId, true);
  const permessi = usePermissions();
  const scarto = scartoDiretti(actual.directCosts, direttiPerVoce.data);
  const maturato = useQuery({
    queryKey: ["company-costs", "sal-incluso", orderId, scarto],
    enabled: scarto > 0 && !!permessi.canViewCosts && !!permessi.canViewSubappaltatori && !!permessi.canViewSubappaltatoriAmministrazione,
    queryFn: () => leggiSalIncluso(orderId, scarto),
  });
  const salIncluso = maturato.isEnabled ? maturato.data ?? 0 : 0;
  const { data: daFatturare } = useMerceDaFatturare(orderId);
  const structure = useCompanyStructure();
  const storico = structure.data?.storico?.perOrdine.get(orderId) ?? null;
  const mensileSimulazione = storico?.totale != null && storico.mesi > 0 &&
    ((avanzamentoPct ?? 0) >= 100 || fulfillmentStatus === "completed" || !!(currentStatusId && structure.data?.statiChiusi?.has(currentStatusId)))
    ? storico.totale / storico.mesi : structure.data?.monthlyPerActiveOrder;
  const structureImpact = useMemo(
    () => calculateOrderStructureImpact({
      storico,
      directMargin: actual.margin,
      revenue: actual.revenue,
      monthlyPerActiveOrder: structure.data?.monthlyPerActiveOrder ?? null,
      workStartDate,
      workEndDate,
      progressPercent: avanzamentoPct,
      fulfillmentStatus,
      currentStatusId,
      statiChiusi: structure.data?.statiChiusi,
      today: structure.data?.today ?? "",
    }),
    [storico, actual.margin, actual.revenue, avanzamentoPct, currentStatusId, fulfillmentStatus, structure.data, workEndDate, workStartDate],
  );
  // La manodopera interna arriva come aggregato: per aprire la riga serve la
  // ripartizione per fase, dalla stessa funzione che il documento già usa.
  const manodoperaPerFase = useQuery({
    queryKey: ["oes-manodopera-per-fase", orderId],
    enabled: !!orderId,
    staleTime: 2 * 60 * 1000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = supabase as any;
      const [perFase, fasi] = await Promise.all([
        db.rpc("commessa_costo_personale_per_fase", { p_order_id: orderId }),
        db.from("order_work_phases_visibili").select("id, name, position").eq("order_id", orderId),
      ]);
      if (perFase.error) throw perFase.error;
      const nomi = new Map<string, { nome: string; position: number }>(
        ((fasi.data ?? []) as Array<{ id: string | null; name: string | null; position: number | null }>)
          .filter((f) => !!f.id)
          .map((f) => [f.id as string, { nome: f.name ?? "", position: Number(f.position) || 0 }]),
      );
      return ((perFase.data ?? []) as Array<{ phase_id: string | null; total_cost: number | null }>)
        .map((r) => ({
          id: r.phase_id ?? "senza-fase",
          nome: (r.phase_id && nomi.get(r.phase_id)?.nome) || "",
          position: (r.phase_id && nomi.get(r.phase_id)?.position) || 0,
          costo: Number(r.total_cost) || 0,
        }))
        .sort((a, b) => a.position - b.position);
    },
  });
  const budgetIncompleto = previsto.isError || previsto.senzaFaseIncompleto || previsto.lavorazioniSenzaPrevisto > 0 || !previsto.costo;
  const conto = useMemo(() => contoEconomicoCommessa({
    ricavi: actual.revenue,
    salConfermato,
    avanzamentoPct,
    consuntivo: {
      acquisti: actual.purchases,
      magazzino: actual.warehouseMaterials,
      manodopera: actual.labor,
      persone: employees.reduce((s, e) => s + (Number(e.total_cost) || 0), 0),
      provvigioni: actual.commissions,
      rimborsi: actual.mileageReimbursements,
      errori: actual.errors,
      salIncluso,
      diretti: actual.directCosts,
      direttiPerTipo: direttiPerTipo.data ?? {},
      direttiPerVoce: direttiPerVoce.data,
    },
    previsto: budgetIncompleto ? null : { ...previsto.previsto, provvigioni: actual.commissions },
    struttura: {
      mensile: structure.data?.monthlyPerActiveOrder ?? null,
      mesiPrevisti: workStartDate && workEndDate ? mesiApertura(workStartDate, workEndDate, workEndDate) : null,
      quotaStorica: structureImpact.allocatedStructure,
      mesiMaturati: structureImpact.months,
    },
  }), [actual, salIncluso, budgetIncompleto, salConfermato, avanzamentoPct, employees, direttiPerTipo.data, previsto.previsto, structure.data, structureImpact.allocatedStructure, structureImpact.months, workEndDate, workStartDate, direttiPerVoce.data]);
  // Da dove arriva ogni macro-voce del consuntivo: la riga si apre e lo mostra.
  // Nessun numero nuovo — sono le stesse fonti che compongono il totale.
  const dettagliVoci = useMemo(() => {
    // Le fatture e i costi diretti si contano per voce, come il conto: dal conto di costo.
    const perVoce = direttiPerVoce.data ?? {};
    const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
    const vivi = (righe: Array<{ id: string; label: string; value: number; nota?: string }>) =>
      righe.filter((r) => Math.abs(r.value) >= 0.005);
    const materiali = vivi([
      { id: "acquisti", label: t("Acquisti e ordini ai fornitori"), value: n(actual.purchases) },
      { id: "magazzino", label: t("Scarichi di magazzino"), value: n(actual.warehouseMaterials) },
      { id: "fatture-materiali", label: t("Fatture e costi di materiali"), value: n(perVoce.materiali) },
    ]);
    // La manodopera interna si apre per fase: la somma delle fasi non copre
    // sempre il totale (ore non ancora assegnate a una fase), e il residuo
    // diventa una riga sua, così il dettaglio chiude sempre sul totale.
    const totaleManodopera = n(conto.righe.find((r) => r.key === "manodopera")?.consuntivo);
    const fasi = (manodoperaPerFase.data ?? []).filter((f) => Math.abs(f.costo) >= 0.005);
    const sommaFasi = fasi.reduce((somma, f) => somma + f.costo, 0);
    // Stipendi e buste paga registrati come costo sulla commessa, se l'azienda ha messo il loro conto in «Manodopera».
    const personaleRegistrato = n(perVoce.manodopera);
    const residuo = totaleManodopera - sommaFasi - personaleRegistrato;
    const manodopera = totaleManodopera !== 0 && !manodoperaPerFase.isLoading && !manodoperaPerFase.isError
      ? vivi([
        ...fasi.map((f, i) => ({ id: `fase-${f.id}-${i}`, label: f.nome || t("Fase senza nome"), value: f.costo })),
        { id: "fuori-fase", label: t("Ore non assegnate a una fase"), value: residuo },
        { id: "costi-personale", label: t("Costi di personale registrati"), value: personaleRegistrato },
      ])
      : [];
    // Ripartiamo solo quanto è già nel conto. Una squadra coperta da una
    // fattura può comparire nell'anagrafica senza contribuire al costo.
    const squadre = actual.labor - conto.risorseDedicate.consuntivo;
    const sub = n(conto.righe.find(r => r.key === "subappalti")?.consuntivo);
    const salNellaVoce = sub - squadre - n(perVoce.subappalti);
    const ditte = vivi([
      { id: "ditte", label: t("Ditte esterne (squadre assegnate)"), value: squadre },
      { id: "sal-incluso", label: t("SAL maturati non coperti da fatture o squadre"), value: salNellaVoce },
      { id: "fatture-subappalti", label: t("Fatture e costi di subappalto"), value: n(perVoce.subappalti) },
    ]);
    return {
      ...(materiali.length > 0 ? { materiali } : {}),
      ...(manodopera.length > 0 ? { manodopera } : {}),
      ...(ditte.length > 1 || salNellaVoce >= 0.005 ? { subappalti: ditte } : {}),
    };
  }, [actual.purchases, actual.warehouseMaterials, conto.righe, direttiPerVoce.data, manodoperaPerFase.data, manodoperaPerFase.isLoading, manodoperaPerFase.isError, actual.labor, conto.risorseDedicate.consuntivo, t]);
  // Previsione a fine lavori: gli ODA aperti già dentro il consuntivo e i
  // subappalti a contratto non ancora maturati, tenuti fuori dal maturato.
  const impegniOda = useImpegniAcquisti(orderId, !!permessi.canViewCosts);
  const quadroPagamenti = useQuadroPagamenti(orderId);
  const subappaltiDaMaturare = useMemo(() => residuoSubappaltiNetto(quadroPagamenti.data?.uscite ?? []), [quadroPagamenti.data]);
  const ricaviPrevisione = useMemo(() => ({
    budget: actual.baseRevenue,
    // Con i SAL (regola del main): vale l'ultimo confermato; senza nessun SAL confermato il maturato
    // non si inventa. Solo le commesse senza SAL restano sulla stima dall'avanzamento.
    maturati: salConfermato === undefined ? (avanzamentoPct == null ? null : conto.ricavoMaturato) : salConfermato === null ? null : conto.ricavoMaturato,
    finali: actual.revenue,
  }), [actual.baseRevenue, actual.revenue, avanzamentoPct, conto.ricavoMaturato, salConfermato]);
  const strutturaPrevisione = useMemo(() => ({
    budget: conto.struttura.preventivo,
    maturata: conto.struttura.consuntivo,
    futura: strutturaResidua(workStartDate, workEndDate, structure.data?.today ?? "",
      structure.data?.monthlyPerActiveOrder ?? null,
      (avanzamentoPct ?? 0) >= 100 || fulfillmentStatus === "completed" ||
        !!(currentStatusId && structure.data?.statiChiusi?.has(currentStatusId))),
  }), [conto.struttura, workStartDate, workEndDate, structure.data, avanzamentoPct, fulfillmentStatus, currentStatusId]);
  const [controlliAperti, setControlliAperti] = useState(false);
  // «Scarica conto economico»: macro-voci, fasi, incassi e pagamenti in un documento da stampare o salvare in PDF.

  const quality = { ...baseQuality, canShowMargin: baseQuality.canShowMargin && permessi.canViewMargins };
  const impegno = permessi.canViewCosts && impegniOda.isSuccess ? impegniOda.data.impegno : null;
  const confronto = quality.canShowMargin ? confrontoSal(salConfermato, actual.costs, impegno) : null;
  const [documento, setDocumento] = useState<{ html: string; nome: string } | null>(null);
  const [preparando, setPreparando] = useState(false);
  const scaricaConto = async () => {
    if (preparando) return;
    setPreparando(true);
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = supabase as any;
      const [dossier, azienda] = await Promise.all([
        caricaDossierEconomico(db, orderId, { strutturaMensile: structure.data?.monthlyPerActiveOrder ?? null, conUscite: permessi.canViewCosts }),
        db.from("orders").select("company_id").eq("id", orderId).maybeSingle()
          .then(async (r: { data: { company_id: string } | null }) => r.data?.company_id
            ? (await db.from("companies").select("name, logo_url").eq("id", r.data.company_id).maybeSingle()).data
            : null),
      ]);
      const html = htmlContoEconomico({ ...dossier, conto }, { ragione_sociale: azienda?.name ?? "", logo_url: azienda?.logo_url ?? null },
        { strutturaPerCategoria: storico?.voci, baseSal: salConfermato, mostraMargini: !!confronto && impegno === 0, mostraIncassi: permessi.canViewOrderAmounts && !cassaIncerta });
      setDocumento({ html, nome: `conto-economico-${dossier.ordine.codice ?? orderId.slice(0, 8)}` });
    } catch (e) {
      console.error("[conto economico] documento non preparato:", e);
      toast.error(t("Non riesco a preparare il conto economico. Riprova."));
    } finally {
      setPreparando(false);
    }
  };

  // CONSUNTIVO materiali = somma degli ordini fornitore (ODA) realmente emessi.
  const { data: oda = [], isPending: odaPending } = useQuery({
    queryKey: ["oes-oda", orderId], // chiave DEDICATA
    enabled: !!orderId,
    staleTime: 2 * 60 * 1000,
    queryFn: async () => {
      // Solo ODA realmente emessi: escludi bozza (e annullato) dal consuntivo
      // materiali, altrimenti una bozza mai inviata gonfia costo/margine.
      const { data, error } = await supabase
        .from("purchase_orders")
        .select("subtotal")
        .eq("order_id", orderId)
        .in("status", ["inviato", "confermato", "parziale", "ricevuto"]);
      if (error) throw error;
      return (data ?? []) as { subtotal: number | null }[];
    },
  });

  // ── PIANIFICATO vs IMPEGNATO (costi materiali) ──────────────────────────────
  // L'ODA emesso e' un impegno verso il fornitore, non consumo di cantiere.
  const consuntivo = useMemo(() => {
    const materialiPianificati = (items ?? []).reduce(
      (s, i) => s + (Number(i.purchase_price) || 0) * (Number(i.quantity) || 0),
      0,
    );
    const materialiOrdinati = oda.reduce((s, o) => s + (Number(o.subtotal) || 0), 0);
    const odaCount = oda.length;
    const variance = materialCostVariance(materialiPianificati, materialiOrdinati, actual.warehouseMaterials);
    const scostamento = variance.amount;
    const scostamentoPct = variance.percent;

    return {
      materialiPianificati, materialiOrdinati, odaCount, scostamento, scostamentoPct,
    };
  }, [items, oda, actual.warehouseMaterials]);

  const controlChecks = useMemo<OrderControlCheck[]>(() => [
    {
      key: "revenue",
      label: t("Contratto valorizzato"),
      taskLabel: "Valorizza il contratto",
      done: actual.revenue > 0,
      priority: "alta",
      fixTo: `/azienda/ordini/${orderId}/modifica`,
    },
    {
      key: "costs",
      label: t("Almeno un costo diretto registrato"),
      taskLabel: "Registra i costi diretti",
      done: actual.costs > 0,
      priority: "alta",
      fixTo: `/azienda/ordini/${orderId}?tab=articoli`,
    },
    {
      key: "materials",
      label: t("Materiali previsti con acquisti o consumi registrati"),
      taskLabel: "Verifica gli acquisti dei materiali previsti",
      done: consuntivo.materialiPianificati <= 0 || actual.purchases + actual.warehouseMaterials > 0,
      priority: "alta",
      fixTo: `/azienda/ordini/${orderId}?tab=articoli&vista_materiali=acquisti`,
    },
    {
      key: "dates",
      label: t("Data di inizio lavori impostata"),
      taskLabel: "Imposta la data di inizio lavori",
      done: Boolean(workStartDate),
      priority: "normale",
      fixTo: `/azienda/ordini/${orderId}?tab=panoramica&section=section-pianificazione`,
    },
    {
      key: "labor-budget",
      label: t("Costi previsti della manodopera definiti"),
      taskLabel: "Completa i costi previsti della manodopera",
      done: !quality.issues.some(issue => issue.code === "labor_without_budget"),
      priority: "alta",
      fixTo: `/azienda/ordini/${orderId}?tab=costi&vista_costi=manodopera`,
    },
    {
      key: "vehicles",
      label: vehicleCosts.vehiclesUsed > 0 ? t("Costi dei mezzi configurati") : t("Nessun mezzo da valorizzare"),
      taskLabel: "Completa i costi dei mezzi",
      done: vehicleCosts.vehiclesUsed === 0 || vehicleCosts.vehiclesWithoutCost === 0,
      priority: "normale",
      fixTo: `/azienda/ordini/${orderId}?tab=panoramica`,
    },
    {
      key: "mileage",
      label: actual.pendingMileageReimbursementsCount > 0
        ? t("{n} rimborsi km da approvare", { n: actual.pendingMileageReimbursementsCount })
        : t("Rimborsi km verificati"),
      taskLabel: "Verifica i rimborsi chilometrici",
      done: actual.pendingMileageReimbursementsCount === 0,
      priority: "alta",
      fixTo: "/azienda/personale?tab=richieste",
    },
  ], [actual.costs, actual.purchases, actual.warehouseMaterials, actual.pendingMileageReimbursementsCount, actual.revenue, consuntivo.materialiPianificati, quality.issues, orderId, vehicleCosts, workStartDate, t]);
  const controlWorkflow = useOrderControlTasks(orderId, controlChecks);
  const completedControlChecks = controlWorkflow.controls.filter((check) => check.resolved).length;

  // Stesse voci del prospetto, compresi gli ordini aperti. In presenza
  // di rettifiche negative una torta darebbe percentuali fuorvianti.
  const composition = useMemo(() => conto.righe
    .filter(r => r.consuntivo !== 0)
    .map(r => ({
      key: r.key,
      label: t(r.label),
      value: r.consuntivo,
      color: CHART[r.key] ?? CHART.diretti,
    })), [conto.righe, t]);
  const rettifiche = composition.some(d => d.value < 0);

  // Donut interattivo: hover su segmento (o sulla legenda) → dettaglio al centro.
  const compositionTotal = useMemo(
    () => composition.reduce((s, d) => s + d.value, 0),
    [composition],
  );
  const [hoverSeg, setHoverSeg] = useState<DonutChartSegment | null>(null);

  const marginColor = !confronto ? "text-slate-600" : confronto.margine < 0 ? "text-red-600" :
    quality.status === "partial" ? "text-amber-700" : "text-emerald-700";
  const marginBadge = marginColor;

  // Cassa: usa il LORDO (IVA inclusa) quando fornito → stesso incassato del piano rate
  // ("€ Riepilogo" / "Avanzamento incassi"). Fallback al netto per retro-compatibilità.
  const cashColl = cashCollected ?? collectedAmount;
  const cashTot = cashTotal ?? totalAmount;
  const quadro = quadroPagamenti.data;
  const indicatori: IndicatoriCommessa = {
    avanzamento: avanzamentoPct,
    budgetIncompleto,
    consegneAperte: !!daFatturare && (daFatturare.importo > 0 || daFatturare.importoFuori > 0 || daFatturare.righeSenzaValore > 0),
    cassa: !cassaIncerta && permessi.canViewOrderAmounts && permessi.canViewOrderPayables && quadro ? totaliQuadro(quadro) : null,
    fatturato: quadro?.crediti_misura?.fatturato,
  };

  // Finché una qualsiasi fonte di costo è in caricamento (articoli dal genitore,
  // o dipendenti/squadre/provvigioni/errori), i costi sarebbero parziali → il
  // margine apparirebbe gonfiato (es. "100%"). Mostriamo uno skeleton: la card
  // di testata non deve MAI lampeggiare numeri sbagliati.
  const costsLoading = maturato.isLoading || itemsLoading || basePending || odaPending || previsto.isLoading || direttiPerTipo.isLoading || direttiPerVoce.isLoading;
  if (baseError || direttiPerVoce.isError || direttiPerTipo.isError) return <Card id="section-conto-economico" className="scroll-mt-24"><CardContent className="p-4 text-sm text-muted-foreground">{t("Conto economico non disponibile: impossibile caricare tutti i costi.")}</CardContent></Card>;
  if (costsLoading) {
    return (
      <Card id="section-conto-economico" className="scroll-mt-24">
        <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <TrendingUp className="h-4 w-4 text-muted-foreground" />
            {t("Conto economico")}
          </CardTitle>
          <Skeleton className="h-5 w-20 rounded-full" />
        </CardHeader>
        <CardContent>
          <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_240px] md:items-center xl:grid-cols-[minmax(0,1fr)_300px]">
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2 sm:gap-3">
                <Skeleton className="h-16 rounded-lg" />
                <Skeleton className="h-16 rounded-lg" />
                <Skeleton className="h-16 rounded-lg" />
              </div>
              <Skeleton className="h-2 w-full rounded-full" />
            </div>
            <div className="flex h-[160px] items-center justify-center">
              <Skeleton className="h-[140px] w-[140px] rounded-full" />
            </div>
          </div>


      </CardContent>
      </Card>
    );
  }

  // Mobile: i tre numeri, gli avvisi e le voci di costo in riga. Grafico,
  // pianificato/consuntivo e barra incassi (già in testata) al computer.
  return (
    <Card id="section-conto-economico" className="scroll-mt-24">
      <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-3 max-sm:p-3 max-sm:pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          {confronto && confronto.margine >= 0 ? (
            <TrendingUp className="h-4 w-4 text-emerald-500" />
          ) : (
            confronto
              ? <TrendingDown className="h-4 w-4 text-red-500" />
              : <AlertTriangle className="h-4 w-4 text-amber-500" />
          )}
          {t("Conto economico")}
        </CardTitle>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => void scaricaConto()} disabled={preparando}
            className="inline-flex h-7 items-center gap-1 rounded-md border bg-white px-2 text-xs font-medium hover:bg-muted disabled:opacity-60 max-sm:hidden"
            title={t("Conto per voce, fasi, incassi e pagamenti: da stampare o salvare in PDF")}>
            {preparando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}{t("Scarica conto economico")}
          </button>
          <Badge variant="outline" className={`text-xs font-semibold ${marginBadge}`}>
            {confronto ? t("Margine su SAL {percentuale}%", { percentuale: pct1(confronto.pct) }) : t("Margine da verificare")}
          </Badge>
        </div>
        {documento && (
          <PrintPreviewModal htmlContent={documento.html} fileName={documento.nome} title={t("Conto economico della commessa")}
            open onOpenChange={(o) => { if (!o) setDocumento(null); }} />
        )}
      </CardHeader>
      <CardContent className="max-sm:p-3 max-sm:pt-0">
        {/* Controlli della commessa: una riga sola. Se sono tutti a posto basta
            il segno di spunta; quelli da sistemare si leggono come pillole e il
            dettaglio si apre a richiesta (prima erano sette riquadri grandi). */}
        {(() => {
          const totale = controlWorkflow.controls.length;
          const daFare = controlWorkflow.controls.filter((c) => !c.resolved);
          const tuttoOk = daFare.length === 0;
          return (
            <div className="mb-3 rounded-lg border border-slate-200 bg-slate-50/60 px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-950/30">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="inline-flex items-center gap-1 font-medium text-foreground">
                  {tuttoOk ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> : <ListChecks className="h-3.5 w-3.5 text-orange-500" />}
                  {t("Controllo commessa")}
                </span>
                <span className={tuttoOk ? "text-emerald-700" : "text-orange-700"}>{completedControlChecks}/{totale}</span>
                {daFare.slice(0, 3).map((check) => (
                  <Link key={check.key} to={check.state === "scheduled" ? "/azienda/attivita" : check.fixTo}
                    className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] hover:bg-white",
                      check.state === "scheduled" ? "border-blue-200 text-blue-700" : "border-orange-200 text-orange-700")}
                    title={check.state === "scheduled" ? t("In agenda: apri l'attività") : t("Da sistemare: apri dove si corregge")}>
                    <Circle className="h-2 w-2 fill-current" />{check.label}
                  </Link>
                ))}
                {daFare.length > 3 && <span className="text-muted-foreground">+{daFare.length - 3}</span>}
                <span className="ml-auto flex items-center gap-2">
                  {controlWorkflow.controlsToCreate.length > 0 && !controlWorkflow.isError && (
                    <button type="button" onClick={controlWorkflow.createMissing}
                      disabled={controlWorkflow.isCreating || controlWorkflow.isLoading}
                      className="inline-flex items-center gap-1 font-semibold text-orange-700 hover:underline disabled:opacity-60">
                      {controlWorkflow.isCreating && <Loader2 className="h-3 w-3 animate-spin" />}
                      {t("Metti in agenda ({n})", { n: controlWorkflow.controlsToCreate.length })}
                    </button>
                  )}
                  <button type="button" onClick={() => setControlliAperti((v) => !v)} aria-expanded={controlliAperti}
                    className="text-muted-foreground hover:text-foreground hover:underline">
                    {controlliAperti ? t("Chiudi") : t("Dettaglio")}
                  </button>
                </span>
              </div>
              {controlliAperti && (
                <ul className="mt-1.5 grid gap-x-4 gap-y-0.5 border-t pt-1.5 sm:grid-cols-2">
                  {controlWorkflow.controls.map((check) => {
                    const state = CONTROL_STATE[check.state];
                    const Icon = check.resolved ? CheckCircle2 : Circle;
                    return (
                      <li key={check.key} className="flex min-w-0 items-center gap-1.5">
                        <Icon className={cn("h-3 w-3 shrink-0", state.icon)} />
                        <span className="truncate text-foreground">{check.label}</span>
                        <span className={cn("shrink-0 text-[10px]", state.text)}>· {t(state.label)}</span>
                        {!check.resolved && (
                          <Link to={check.state === "scheduled" ? "/azienda/attivita" : check.fixTo}
                            className="ml-auto inline-flex shrink-0 items-center gap-0.5 text-[11px] font-semibold text-orange-700 hover:underline">
                            {check.state === "scheduled" ? t("Apri") : t("Sistema")}<ArrowRight className="h-3 w-3" />
                          </Link>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
              {controlWorkflow.isError && (
                <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">{t("Le attività non sono disponibili; i controlli automatici restano attivi.")}</p>
              )}
            </div>
          );
        })()}

          {vehicleCostsError && (
          <p className="mt-3 rounded-lg border border-dashed px-3 py-2 text-xs text-muted-foreground">
            {t("La stima dei mezzi non è disponibile; ricavi, costi diretti e margine restano invariati.")}
          </p>
        )}

        {/* Conto economico per macro-voci: preventivo, consuntivo, incidenze,
            struttura e margine netto (contoEconomicoCommessa). */}
        <div className="mt-3">
          {maturato.isError && <p role="alert">{t("Ripartizione SAL non disponibile. La differenza resta tra i costi da classificare.")}</p>}
          <AffidabilitaConto soloAvvisi orderId={orderId} className="mb-3" />
          {quadroPagamenti.isError || impegniOda.isError || subappaltiDaMaturare == null ?
            <p role="alert">{t("Previsione sospesa. Verifica gli ordini e gli importi dei subappalti.")}</p>
          : quadroPagamenti.isLoading || impegniOda.isLoading ? <Skeleton className="h-24" /> :
          <PrevisioneFineLavori indicatori={permessi.canViewOrderAmounts && permessi.canViewCosts ? indicatori : undefined} key={orderId} quotaMensile={mensileSimulazione} orderId={orderId} righe={conto.righe} ricavi={ricaviPrevisione} struttura={strutturaPrevisione}
            approfondimenti={previsto.fonti && permessi.canViewCosts ? {
              manodopera: permessi.canViewEmployees && <OreFasi fonti={previsto.fonti}/>,
              materiali: permessi.canViewWarehouse && <ConsumiCantiere orderId={orderId} fonti={previsto.fonti}/>,
            } : undefined}
            perFase={previsto.fonti && permessi.canViewCosts && permessi.canViewOrderAmounts && permessi.canViewEmployees &&
              permessi.canViewWarehouse && permessi.canViewSubappaltatoriAmministrazione && quality.canShowMargin
              ? totale => <FasiConto orderId={orderId} fonti={previsto.fonti} totale={totale}/> : undefined}
            righeSubappalti={permessi.canViewCosts && permessi.canViewOrderAmounts && quality.canShowMargin &&
              permessi.canViewSubappaltatori && permessi.canViewSubappaltatoriAmministrazione && permessi.canViewOrderPayables
              ? (voce, colonne, celle) => <LottiCommessa orderId={orderId} voce={voce} colonne={colonne} celle={celle}
                  modifica={!!permessi.canEditOrders && !permessi.solaLettura} />
              : undefined}
            dettagliTotali={{
              ricavi: <>
                <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs">
                  <span>{t("Contratto iniziale")} <strong>{formatCurrency(actual.baseRevenue)}</strong></span>
                  <span>{t("SAL confermato")} <strong>{salConfermato == null ? "—" : formatCurrency(salConfermato)}</strong></span>
                </div>
                {actual.approvedVariations !== 0 && (
                  <p className="text-xs text-muted-foreground">
                    {t("Varianti approvate incluse nei ricavi:")}{" "}
                    <strong className={actual.approvedVariations >= 0 ? "text-emerald-600" : "text-red-600"}>
                      {actual.approvedVariations > 0 ? "+" : ""}{formatCurrency(actual.approvedVariations)}
                    </strong>
                  </p>
                )}

                {cassaIncerta ? <p className="text-sm text-amber-700">{t("Incassi da riconciliare · verifica fatture e note di credito")}</p> :
                  indicatori.cassa ? <Flussi dati={indicatori}/> : permessi.canViewOrderAmounts &&
                    <p className="text-xs">Incassato {formatCurrency(cashColl)} · residuo contratto {formatCurrency(Math.max(0,cashTot-cashColl))}</p>}
              </>,
              costi: <>
                <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_240px] md:items-center xl:grid-cols-[minmax(0,1fr)_300px] max-sm:gap-2">
                  {/* KPI + cassa */}
                  <div className="space-y-3">
                    <div className="grid grid-cols-3 gap-2 sm:gap-3">
                      <Kpi label={t("SAL confermato")} value={salConfermato == null ? "—" : formatCurrency(salConfermato)} valueCompact={salConfermato == null ? "—" : formatCurrencyCompact(salConfermato)} hint={t("Cumulativo senza IVA")} />
                      <Kpi label={t("Costi e impegni")} value={formatCurrency(actual.costs)} valueCompact={formatCurrencyCompact(actual.costs)} hint={impegno == null ? t("Impegni da verificare") : t("Di cui ordini aperti {importo}",{importo:formatCurrency(impegno)})} />
                      <Kpi label={t("Margine su SAL")} value={confronto ? formatCurrency(confronto.margine) : "—"}
                        valueCompact={confronto ? formatCurrencyCompact(confronto.margine) : "—"} valueClass={marginColor}
                        hint={confronto ? t("Esclusi gli ordini aperti") : t("Verifica SAL e costi")} />
                    </div>

                    {/* Merce consegnata e non ancora fatturata: fuori dal margine di proposito.
                        È una spesa già certa che il consuntivo non conosce finché la fattura non arriva. */}
                    {!!daFatturare && (daFatturare.importo > 0 || daFatturare.righeSenzaValore > 0) && (
                      <p className="text-xs text-muted-foreground">
                        {t("Consegnato in cantiere, fattura non ancora arrivata:")}{" "}
                        <strong className="text-foreground">{formatCurrency(daFatturare.importo)}</strong>
                        {" "}<span>{daFatturare.bolle === 1
                          ? t("(1 bolla, fuori dal margine)")
                          : t("({n} bolle, fuori dal margine)", { n: daFatturare.bolle })}</span>
                        {daFatturare.righeSenzaValore > 0 && (
                          <>{" "}<span className="text-amber-700 dark:text-amber-400">
                            {daFatturare.righeSenzaValore === 1
                              ? t("1 riga senza prezzo: il totale è per difetto.")
                              : t("{n} righe senza prezzo: il totale è per difetto.", { n: daFatturare.righeSenzaValore })}
                          </span></>
                        )}
                      </p>
                    )}

                    {/* La fattura è arrivata ma il suo costo non è su questa commessa: quasi sempre una
                        fattura che copre più cantieri, che un costo solo non sa dividere. Senza questa riga
                        il materiale spariva da tutte e due le parti — non nel margine, non nell'attesa
                        (simulato su Demo 2 il 09/12/2026; sui dati veri erano 15 fatture, circa 21.300 €). */}
                    {!!daFatturare && daFatturare.importoFuori > 0 && (
                      <p className="text-xs text-amber-700 dark:text-amber-400">
                        {t("Fattura arrivata, ma il costo non è su questa commessa:")}{" "}
                        <strong>{formatCurrency(daFatturare.importoFuori)}</strong>
                        {" "}<span>{daFatturare.bolleFuori === 1
                          ? t("(1 bolla da sistemare)")
                          : t("({n} bolle da sistemare)", { n: daFatturare.bolleFuori })}</span>
                      </p>
                    )}

                    {quality.status !== "ready" && quality.issues.length > 0 && (
                      <p className="flex items-start gap-1.5 text-xs text-amber-600 dark:text-amber-400">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                          <strong>{quality.label}</strong>: {quality.issues.map((issue) => issue.label).join(" · ")}.
                          {!quality.canShowMargin && t(" Il margine resta nascosto finché non esiste almeno un costo registrato.")}
                        </span>
                      </p>
                    )}
                    {actual.errors > 0 && (
                      <p className="flex items-center gap-1.5 text-xs text-red-600 dark:text-red-400">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        {t("Errori/perdite registrati: {importo} — incidono sul margine.", { importo: formatCurrency(actual.errors) })}
                      </p>
                    )}
                    {confronto && confronto.margine < 0 && (
                      <p className="flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        {t("I costi registrati superano il SAL confermato.")}
                      </p>
                    )}
                  </div>

                  {/* Donut composizione interattivo (SVG a dimensioni fisse, niente
                      ResponsiveContainer → non può rompere il layout). Hover su
                      segmento o legenda → dettaglio della voce al centro. */}
                  <div className="flex min-h-[190px] items-center justify-center rounded-xl border bg-muted/20 p-3 md:h-full max-sm:hidden">
                    {!rettifiche && compositionTotal > 0 ? (
                      <DonutChart
                        data={composition}
                        size={168}
                        strokeWidth={20}
                        animationDuration={0.9}
                        activeLabel={hoverSeg?.label ?? null}
                        onSegmentHover={setHoverSeg}
                        aria-label={t("Composizione dei costi e impegni")}
                        centerContent={
                          hoverSeg ? (
                            <div className="flex flex-col items-center text-center">
                              <span className="max-w-[90px] truncate text-[10px] text-muted-foreground">
                                {hoverSeg.label}
                              </span>
                              <span className="text-sm font-bold leading-tight">
                                {formatCurrency(hoverSeg.value)}
                              </span>
                              <span className="text-[10px] text-muted-foreground">
                                {((hoverSeg.value / compositionTotal) * 100).toFixed(0)}%
                              </span>
                            </div>
                          ) : (
                            <div className="flex flex-col items-center">
                              <span className={`text-lg font-bold leading-none ${marginColor}`}>
                                {formatCurrencyCompact(compositionTotal)}
                              </span>
                              <span className="text-[10px] text-muted-foreground">{t("costi e impegni")}</span>
                            </div>
                          )
                        }
                      />
                    ) : (
                      <span className="text-xs text-muted-foreground">{rettifiche ? t("Totale con rettifiche") + " · " + formatCurrency(compositionTotal) : t("Dati costi non ancora disponibili")}</span>
                    )}
                  </div>
                </div>
                {/* Legenda composizione: hover su una voce → highlight del segmento nel donut */}
                {composition.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-x-2 gap-y-1 text-[11px] max-sm:mt-2">
                    {composition.map((d) => (
                      <span
                        key={d.key}
                        className={`flex cursor-default items-center gap-1.5 rounded-md px-1.5 py-0.5 transition-colors ${
                          hoverSeg?.label === d.label ? "bg-muted" : ""
                        }`}
                        onMouseEnter={() => setHoverSeg(d)}
                        onMouseLeave={() => setHoverSeg(null)}
                      >
                        <span className="h-2.5 w-2.5 rounded-sm" style={{ background: d.color }} />
                        <span className="text-muted-foreground">{d.label}</span>
                        <span className="font-medium">{formatCurrency(d.value)}</span>
                      </span>
                    ))}
                  </div>
                )}
                  <details className="max-md:hidden">
                    <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">{t("Confronto col previsto a questo punto dei lavori (vista precedente)")}</summary>
                    <div className="mt-2"><ContoEconomicoMacroVoci baseSal={salConfermato} conto={conto} mostraMargini={!!confronto && impegno === 0} mezziStimati={vehicleCosts.dataVisible && vehicleCosts.vehiclesUsed > 0 ? vehicleCosts : null} dettagli={dettagliVoci} /></div>
                  </details>

              </>,
              struttura: <>
                {structure.isLoading && <Skeleton className="h-8" />}
                {quality.canShowMargin && structure.data && storico?.totale == null && structure.data.fixedCostsMonthly === 0 && (
                  <p className="mt-2 text-sm text-amber-800">{t("Nessuna spesa fissa residua in struttura. Verifica affitti, ufficio e magazzino prima di usare la stima.")}</p>
                )}
                {quality.canShowMargin && structure.data?.storico && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Stima sulle date lavori. Retribuzioni e aliquote attuali, spese fisse dalla data documento o scadenza.
                    In assenza di data iniziale il costo copre tutto il periodo.
                    {structure.data.storico.esclusi > 0 && <strong className="text-amber-800"> Riparto parziale · {structure.data.storico.esclusi} commesse escluse per date mancanti o incoerenti.</strong>}
                  </p>
                )}
                {quality.canShowMargin && !structure.isLoading && (!storico || storico.totale == null) && (
                  <p className="mt-2 text-sm">{structure.isError ? t("Struttura non disponibile") : !storico ? t("Verifica le date di inizio e fine lavori.") : t("Nessun costo di struttura disponibile per il periodo.")}</p>
                )}
                {quality.canShowMargin && storico && storico.totale != null && (
                  <details className="mt-3 rounded-lg border p-3 text-sm">
                    <summary className="cursor-pointer font-semibold">Ripartizione mensile · {formatCurrency(storico.totale)}</summary>
                    {storico.voci && storico.voci.size > 0 && (
                      <dl className="my-2 divide-y">
                        {[...storico.voci].sort((a,b) => b[1]-a[1]).map(([nome, importo]) => (
                          <div key={nome} className="flex justify-between gap-2 py-1">
                            <dt className="min-w-0 break-words">{nome}</dt>
                            <dd className="whitespace-nowrap font-medium tabular-nums">{formatCurrency(importo)}</dd>
                          </div>
                        ))}
                      </dl>
                    )}
                    <p className="my-2">Ogni giorno la quota di struttura è divisa tra i cantieri attivi. L’intervallo indica il minimo e il massimo giornaliero.</p>
                    <table className="w-full text-right tabular-nums">
                      <thead><tr><th className="text-left">Mese</th><th>Giorni</th><th>Cantieri</th><th>Quota</th></tr></thead>
                      <tbody>{storico.righe.map(r => <tr key={r.mese} className="border-t">
                        <td className="py-1 text-left">{r.mese}</td><td>{r.giorni}</td><td>{r.min === r.max ? r.min : r.min + "–" + r.max}</td><td>{formatCurrency(r.quota)}</td>
                      </tr>)}</tbody>
                    </table>
                  </details>
                )}

              </>,
              margineDopo: permessi.canViewCosts && permessi.canViewOrderAmounts && quality.canShowMargin && (
                <div className="ce23">
                      <QuadroCantiere key={orderId} preferenze={orderId} conto={conto} compatto
                        base={confronto && impegno === 0 ? salConfermato ?? null : null}
                        etichetta={confronto && impegno === 0 ? "Su SAL confermato" : "In attesa di SAL o verifica impegni"} />
                  {confronto && storico && storico.mesi > 0 && (
                    <ScenarioStruttura key={orderId} sal={salConfermato!} margine={confronto.margine} mesi={storico.mesi} mensile={storico.totale == null ? null : storico.totale / storico.mesi} />
                  )}

                </div>
              ),
            }}
            impegniOda={impegniOda.data?.impegno ?? 0} subappaltiDaMaturare={subappaltiDaMaturare}
            maturatoStimato={salConfermato === undefined} mostraMargini={quality.canShowMargin} dettagli={dettagliVoci} />}
        </div>
      </CardContent>
    </Card>
  );
}

const CONTROL_STATE = {
  automatic: {
    label: "Automatico",
    card: "border-emerald-100",
    icon: "text-emerald-600",
    text: "text-emerald-700 dark:text-emerald-300",
  },
  verified: {
    label: "Verificato",
    card: "border-emerald-100",
    icon: "text-emerald-600",
    text: "text-emerald-700 dark:text-emerald-300",
  },
  scheduled: {
    label: "In agenda",
    card: "border-blue-200 bg-blue-50/40 dark:border-blue-900/60 dark:bg-blue-950/20",
    icon: "text-blue-600",
    text: "text-blue-700 dark:text-blue-300",
  },
  missing: {
    label: "Da sistemare",
    card: "border-orange-200 bg-orange-50/50 dark:border-orange-900/60 dark:bg-orange-950/20",
    icon: "text-orange-500",
    text: "text-orange-700 dark:text-orange-300",
  },
} as const;

function Kpi({
  label,
  value,
  valueCompact,
  hint,
  valueClass,
}: {
  label: string;
  value: string;
  /** Variante corta per mobile (es. "€85k"): 3 colonne a 375px non reggono
      l'importo pieno. Se assente, si usa `value` con truncate di sicurezza. */
  valueCompact?: string;
  hint?: string;
  valueClass?: string;
}) {
  return (
    <div className="rounded-lg border bg-muted/30 p-2 sm:p-2.5 min-w-0">
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground truncate">{label}</p>
      <p className={`text-sm sm:text-base font-bold leading-tight tabular-nums truncate ${valueClass ?? ""}`} title={value}>
        {valueCompact ? (
          <>
            <span className="sm:hidden">{valueCompact}</span>
            <span className="hidden sm:inline">{value}</span>
          </>
        ) : value}
      </p>
      {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
    </div>
  );
}

function ScenarioStruttura({ margine, mesi, mensile, sal }: { sal: number; margine: number; mesi: number; mensile: number | null }) {
  const [quota, setQuota] = useState("");
  const [extra, setExtra] = useState("0");
  const importo = (v: string) => /^\d+(?:[,.]\d{1,2})?$/.test(v.trim()) ? Number(v.trim().replace(",", ".")) : NaN;
  const base = simulaStruttura(margine, mensile ?? NaN, mesi, 0);
  const scenario = simulaStruttura(margine, quota === "" ? mensile ?? NaN : importo(quota), mesi, importo(extra));
  const delta = scenario && base ? Math.round((scenario.residuo - base.residuo) * 100) / 100 : null;
  const campo = "mt-1 block w-full rounded-md border bg-background px-3 py-2 text-right tabular-nums";
  return (
    <details className="mt-3 rounded-lg border p-4 text-sm">
      <summary className="cursor-pointer font-semibold">Simula il margine dopo i costi di struttura</summary>
      <p className="my-2 text-muted-foreground">Importi senza IVA. Le prove restano in questa finestra e non modificano la commessa.</p>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-3">
          <label className="block">Quota mensile della commessa (€)
            <input className={campo} inputMode="decimal" placeholder={mensile == null ? "Da definire" : formatCurrency(mensile)} value={quota} onChange={e => setQuota(e.target.value)} />
            <span className="text-xs text-muted-foreground">Lascia vuoto per usare il riparto storico di {fmtMesi(mesi)} mesi.</span>
          </label>
          <label className="block">Costi diretti aggiuntivi totali (€)
            <input className={campo} inputMode="decimal" value={extra} onChange={e => setExtra(e.target.value)} />
            <span className="text-xs text-muted-foreground">Solo spese ancora assenti dai costi registrati.</span>
          </label>
          <button type="button" className="underline" onClick={() => { setQuota(""); setExtra("0"); }}>Ripristina stima</button>
        </div>
        <output className="block rounded-lg bg-muted/50 p-4 tabular-nums" aria-live="polite">
          {scenario ? <>
            <span className="block">Margine simulato sul SAL</span>
            <strong className={scenario.residuo < 0 ? "text-xl text-red-700" : "text-xl"}>{formatCurrency(scenario.residuo)} · {(scenario.residuo * 100 / sal).toLocaleString("it-IT", { maximumFractionDigits: 1 })}%</strong>
            <span className="mb-3 block text-xs">{delta == null ? "Stima iniziale non disponibile" : delta === 0 ? "In linea con la stima iniziale" : (delta > 0 ? "+" : "") + formatCurrency(delta) + " rispetto alla stima iniziale"}</span>
            <span className="flex justify-between border-t py-1">Margine diretto <b>{formatCurrency(margine)}</b></span>
            <span className="flex justify-between">Struttura <b>− {formatCurrency(scenario.quota)}</b></span>
            <span className="flex justify-between">Costi aggiuntivi <b>− {formatCurrency(importo(extra))}</b></span>
          </> : "Indica importi positivi o zero, con al massimo due decimali e senza separatori delle migliaia."}
        </output>
      </div>
    </details>
  );
}
