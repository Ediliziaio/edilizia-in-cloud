import { ElencoTelefono, RigaElenco, StatoRiga, note, type TonoStato } from "@/components/shared/ElencoTelefono";
import { maturatoMenoCosti } from "@/lib/orders/baseMargine";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BarraElenco, RICERCA_ELENCO } from "@/components/orders/BarraElenco";
import { TestataScheda, BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { Fragment, useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useColonneTabella } from "@/hooks/useColonneTabella";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { Risposta } from "@/components/controllo-gestione/ui/Risposta";
import { format } from "date-fns";
import MargineVociDetail from "@/components/marginalita/MargineVociDetail";
import { supabase } from "@/integrations/supabase/client";
import { leggiEconomiaAzienda } from "@/lib/economiaCommesse";
import { leggiTutteLeRighe } from "@/lib/impostazioni/usoTag";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { formatCurrency } from "@/lib/formatters";
import { scaricaCsv, scaricaXlsx } from "@/lib/controlloGestione/esportaTutto";
import { SedeFilterBar } from "@/components/sedi/SedeFilterBar";
import { SedeMargineCard } from "@/components/sedi/SedeMargineCard";
import { useSediAnalytics } from "@/hooks/useSediAnalytics";
import { useCompanyStructure } from "@/hooks/controlloGestione/useCompanyStructure";
import { useMarginalitaCommesse } from "@/hooks/controlloGestione/useMarginalitaCommesse";
import { calculateOrderStructureImpact, strutturaResidua } from "@/lib/controlloGestione/strutturaCommessa";
import { leggiCostoPrevistoCommesse } from "@/lib/orders/costoPrevistoCommesse";
import { lavoroFinito, margineFineLavori } from "@/lib/marginalita/statoLavoro";
import { leggiMaterialiDaComprare } from "@/lib/marginalita/materialiDaComprare";
import { leggiOreSenzaCosto } from "@/lib/marginalita/oreSenzaCosto";
import { CompletaDatiMargine } from "@/components/marginalita/CompletaDatiMargine";
import { useSedeFilter } from "@/store/sedeFilterStore";
import { toast } from "sonner";
import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { PieChart,
  Search,
  BarChart3,
  ArrowUpRight,
  Info,
  HardHat,
  RefreshCw,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  FileDown,
  Lightbulb,
  ShieldAlert,
  Target,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  fasciaMargine,
  margineAffidabile,
  margineRealeSedi,
  nomeClienteCommessa,
  notaAvanzamento,
  type FasciaMargine,
} from "@/lib/marginalita/fasceMargine";
import { formatNumero, formatPct } from "@/lib/controlloGestione/formatCG";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { italiano, type Traduttore } from "@/lib/campo/lingua/traduttore";

const MARGINALITA_FETCH_LIMIT = 1000;

interface MarginalitaRow {
  id: string;
  company_id: string;
  order_code: string | null;
  description: string;
  preventivo_contratto: number;
  variazioni_approvate: number;
  preventivo_totale: number;
  costo_acquisti: number;
  costo_materiali_magazzino: number;
  movimenti_magazzino_senza_costo: number;
  costo_manodopera: number;
  costo_provvigioni: number;
  costo_diretto: number;
  costo_rimborsi_km: number;
  costo_errori: number;
  consuntivo: number;
  margine: number;
  margine_perc: number;
  cliente_nome: string;
  work_start_date: string | null;
  work_end_date: string | null;
  percentuale_avanzamento: number | null;
  created_at: string;
}

interface MarginAnomaly {
  id: string;
  order_id: string;
  amount: number | null;
  description: string | null;
  error_type: string | null;
  error_category: string | null;
  detailed_cause?: string | null;
  process_origin?: string | null;
  verify_role?: string | null;
  review_status?: string | null;
}

interface MarginSettings {
  overhead_percentuale?: number | null;
  // Colonna reale di preventivo_impostazioni: prima si chiedevano
  // margine_minimo/target_percentuale (inesistenti → 400, KPI margine muto).
  margine_target_default?: number | null;
  soglia_margine_visibile?: number | null;
}

interface VehicleEstimateRow {
  order_id: string;
  costo_mezzi_stimato: number | null;
  mezzi_usati: number | null;
  giorni_mezzo: number | null;
  mezzi_senza_costo: number | null;
  dati_mezzi_visibili: boolean | null;
}

interface AdjustedMargin {
  /** none: né ripartizione automatica né percentuale dell'azienda, quindi nessuna quota. */
  source: "automatic" | "fallback" | "none";
  structureAmount: number;
  structurePct: number;
  adjustedMargin: number;
  adjustedMarginPct: number;
  months: number | null;
}

type SortDirection = "asc" | "desc";
type MarginalitaSortKey =
  | "order"
  | "cliente"
  | "stato"
  | "preventivo"
  | "consuntivo"
  | "margine"
  | "marginePerc"
  | "overhead"
  | "margineNetto"
  | "acquisti"
  | "errori";

function compareSortValues(
  a: string | number | null | undefined,
  b: string | number | null | undefined,
) {
  const normalizedA = typeof a === "number" ? a : String(a ?? "").toLowerCase();
  const normalizedB = typeof b === "number" ? b : String(b ?? "").toLowerCase();
  if (normalizedA < normalizedB) return -1;
  if (normalizedA > normalizedB) return 1;
  return 0;
}

function safeNumber(value: number | null | undefined): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

/** Senza ricavo e almeno un costo registrato il 100% e' solo un falso positivo. */
function hasReliableMargin(row: Pick<MarginalitaRow, "preventivo_totale" | "consuntivo" | "costo_provvigioni" | "movimenti_magazzino_senza_costo">): boolean {
  return margineAffidabile(row);
}

/**
 * La vista conosce il cliente solo dal profilo collegato: le commesse senza profilo
 * hanno il nome scritto sulla commessa. Se questa lettura fallisce restano i nomi di prima.
 */
async function completaNomiClienti(companyId: string, rows: MarginalitaRow[]): Promise<MarginalitaRow[]> {
  if (!rows.some((row) => !row.cliente_nome?.trim())) return rows;
  let data: { id: string; client_company: string | null; client_name: string | null }[];
  try {
    data = await leggiTutteLeRighe((da, a, opzioniPagina) => supabase
      .from("orders")
      .select("id, client_company, client_name", opzioniPagina)
      .eq("company_id", companyId)
      .is("customer_id", null)
      .order("id").range(da, a));
  } catch { return rows; }
  const perCommessa = new Map(data.map((order) => [order.id, order]));
  return rows.map((row) => (row.cliente_nome?.trim()
    ? row
    : { ...row, cliente_nome: nomeClienteCommessa(null, perCommessa.get(row.id)) }));
}

function clampPercentage(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

function normalizeReviewStatus(value: string | null | undefined) {
  const normalized = String(value ?? "aperta").toLowerCase();
  if (["risolta", "non_imputabile"].includes(normalized)) return normalized;
  if (["in_verifica", "assegnata"].includes(normalized)) return normalized;
  return "aperta";
}

function extractStructuredField(description: string | null | undefined, label: string) {
  if (!description) return null;
  const prefix = `${label}:`;
  const line = description
    .split(/\r?\n/)
    .find((item) => item.toLowerCase().startsWith(prefix.toLowerCase()));
  if (!line) return null;
  const value = line.slice(prefix.length).trim();
  return value || null;
}

function SortIcon({ active, direction }: { active: boolean; direction: SortDirection }) {
  if (!active) return <ArrowUpDown className="h-3.5 w-3.5 opacity-45" />;
  return direction === "asc"
    ? <ArrowUp className="h-3.5 w-3.5" />
    : <ArrowDown className="h-3.5 w-3.5" />;
}

function SortableTableHead({
  children,
  active,
  direction,
  onClick,
  className,
  align = "left",
}: {
  children: React.ReactNode;
  active: boolean;
  direction: SortDirection;
  onClick: () => void;
  className?: string;
  align?: "left" | "center" | "right";
}) {
  return (
    <TableHead className={className} aria-sort={active ? (direction === "asc" ? "ascending" : "descending") : "none"}>
      <button
        type="button"
        onClick={onClick}
        className={cn(
          "inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground",
          align === "center" && "mx-auto justify-center",
          align === "right" && "ml-auto justify-end",
        )}
      >
        {children}
        <SortIcon active={active} direction={direction} />
      </button>
    </TableHead>
  );
}

function MargineColorClass(perc: number): string {
  if (perc >= 25) return "text-green-600";
  if (perc >= 10) return "text-orange-600";
  return "text-red-600";
}



/** `neutro`: il lavoro è aperto e il numero può solo scendere, un verde sarebbe una promessa. */
function MargineBadge({ perc, neutro }: { perc: number; neutro?: boolean }) {
  return (
    <Badge
      className={cn(
        "text-xs font-semibold tabular-nums",
        neutro && perc >= 10 && "border border-slate-200 bg-slate-100 text-slate-700",
        !neutro && perc >= 25 && "bg-green-100 text-green-800 border-green-200 border",
        !neutro && perc >= 10 && perc < 25 && "bg-orange-100 text-orange-800 border-orange-200 border",
        perc < 10 && "bg-red-100 text-red-800 border-red-200 border",
      )}
    >
      {formatPct(perc, 1, true)}
    </Badge>
  );
}

/** Nome e colori di ogni stato: gli stessi nella tabella e nell'elenco da telefono. */
const STATO_MARGINE: Record<FasciaMargine, { nome: string; pillola: string; tono: TonoStato }> = {
  perdita: { nome: "In perdita", pillola: "border-red-200 bg-red-100 text-red-800", tono: "rosso" },
  a_rischio: { nome: "A rischio perdita", pillola: "border-red-200 bg-red-50 text-red-700", tono: "rosso" },
  sotto_target: { nome: "Sotto target", pillola: "border-allerta-200 bg-allerta-100 text-allerta-800", tono: "arancio" },
  provvisorio: { nome: "Provvisorio", pillola: "border-slate-200 bg-slate-100 text-slate-700", tono: "grigio" },
  da_monitorare: { nome: "Da monitorare", pillola: "border-orange-200 bg-orange-100 text-orange-800", tono: "arancio" },
  sano: { nome: "Sano", pillola: "border-green-200 bg-green-100 text-green-800", tono: "verde" },
  incompleto: { nome: "Dati incompleti", pillola: "border-allerta-200 bg-allerta-50 text-allerta-700", tono: "arancio" },
};

function MarginHealthBadge({ fascia }: { fascia: FasciaMargine }) {
  const t = useT();
  return <Badge className={cn("whitespace-nowrap border", STATO_MARGINE[fascia].pillola)}>{t(STATO_MARGINE[fascia].nome)}</Badge>;
}

/** Un lavoro provvisorio non è un problema da risolvere: non entra tra quelli «da controllare». */
const daControllare = (tone: string) => tone !== "green" && tone !== "slate";

const STATI_MARGINE = ["perdita", "a_rischio", "sotto_target", "provvisorio", "da_monitorare", "sano", "incompleto"] as const satisfies readonly FasciaMargine[];

export default function MarginalitaCantieri() {
  const companyId = useEffectiveCompanyId();
  return <MarginalitaAzienda key={companyId ?? "nessuna-azienda"} companyId={companyId} />;
}

function MarginalitaAzienda({ companyId }: { companyId: string | null }) {
  const t = useT();
  const isMobile = useIsMobile();
  const [refreshing, setRefreshing] = useState(false);
  const [showCostColumns, setShowCostColumns] = useState(false);
  // Anno e stato stanno nell'indirizzo: aprendo una commessa e tornando indietro si ritrovano.
  const [parametri, setParametri] = useSearchParams();
  const annoFilter = parametri.get("margine_anno") ?? "tutti";
  const healthFilter = STATI_MARGINE.find((x) => x === parametri.get("margine_stato")) ?? "tutti";
  const filtra = (nuovi: { anno?: string; stato?: string; cerca?: string }) => setParametri((prima) => {
    const q = new URLSearchParams(prima);
    for (const [k, v] of [["margine_anno", nuovi.anno], ["margine_stato", nuovi.stato], ["margine_cerca", nuovi.cerca]] as const) {
      if (v === undefined) continue;
      if (!v || v === "tutti") q.delete(k); else q.set(k, v);
    }
    return q;
  }, { replace: true });
  // La ricerca si scrive subito e arriva nell'indirizzo appena ci si ferma.
  const cercata = parametri.get("margine_cerca") ?? "";
  const [search, setSearch] = useState(cercata);
  useEffect(() => {
    if (search.trim() === cercata) return;
    const attesa = window.setTimeout(() => filtra({ cerca: search.trim() }), 300);
    return () => window.clearTimeout(attesa);
    // `filtra` cambia a ogni disegno: conta solo il testo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, cercata]);
  const [overheadPctOverride, setOverheadPct] = useState<number | null>(null);
  const [targetMarginPctOverride, setTargetMarginPct] = useState<number | null>(null);
  const [drillRow, setDrillRow] = useState<MarginalitaRow | null>(null);
  const [sort, setSort] = useState<{ key: MarginalitaSortKey; direction: SortDirection }>({
    key: "margineNetto",
    direction: "asc",
  });

  const { data: righeLette, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ["marginalita-cantieri", "without-exact-count", companyId],
    queryFn: async () => {
      // Senza conteggio: rifarebbe permessi e conti una seconda volta. Quando si raggiunge il limite lo dichiariamo nella UI.
      // Fuori anche le commesse interne: hanno costi e nessun ricavo, sembrerebbero cantieri in perdita.
      const righe = await leggiEconomiaAzienda<MarginalitaRow>(companyId!, {
        interne: false,
        ultime: MARGINALITA_FETCH_LIMIT,
        colonne: "id, company_id, order_code, description, preventivo_contratto, variazioni_approvate, preventivo_totale, costo_acquisti, costo_materiali_magazzino, movimenti_magazzino_senza_costo, costo_manodopera, costo_provvigioni, costo_diretto, costo_rimborsi_km, costo_errori, consuntivo, margine, margine_perc, cliente_nome, work_start_date, work_end_date, percentuale_avanzamento, created_at",
      });
      return completaNomiClienti(companyId!, righe);
    },
    enabled: !!companyId,
    staleTime: 2 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
  });

  const rows = useMemo(() => righeLette ?? [], [righeLette]);
  const hasMoreRows = rows.length >= MARGINALITA_FETCH_LIMIT;

  const {
    data: vehicleEstimates = [],
    isLoading: isLoadingVehicleEstimates,
    error: vehicleEstimatesError,
    refetch: refetchVehicleEstimates,
  } = useQuery({
    queryKey: ["marginalita-costi-mezzi-stimati", companyId],
    queryFn: async () => {
      return await leggiTutteLeRighe<VehicleEstimateRow>((da, a, opzioniPagina) => supabase
        .from("v_ordine_costi_mezzi_stimati")
        .select("order_id, costo_mezzi_stimato, mezzi_usati, giorni_mezzo, mezzi_senza_costo, dati_mezzi_visibili", opzioniPagina)
        .eq("company_id", companyId!)
        .order("order_id").range(da, a));
    },
    enabled: !!companyId,
    staleTime: 2 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
  });

  const vehicleEstimateByOrder = useMemo(
    () => new Map(vehicleEstimates.map((row) => [row.order_id, row])),
    [vehicleEstimates],
  );
  // Senza il permesso sui mezzi la vista risponde 0: non è un costo zero, è un dato non visibile.
  const vehicleDataHidden = vehicleEstimates.some((row) => row.dati_mezzi_visibili === false);
  // La quota interna dei mezzi nostri: accanto al margine diretto, mai dopo la struttura, che le rate le contiene già.
  const quotaMezzi = useCallback((orderId: string): number =>
    vehicleDataHidden || vehicleEstimatesError || isLoadingVehicleEstimates ? 0 : safeNumber(vehicleEstimateByOrder.get(orderId)?.costo_mezzi_stimato),
    [vehicleDataHidden, vehicleEstimatesError, isLoadingVehicleEstimates, vehicleEstimateByOrder]);

  const { data: marginSettings, error: marginSettingsError, refetch: refetchMarginSettings } = useQuery({
    queryKey: ["preventivo-impostazioni-margin", companyId],
    queryFn: async () => {
      const { data, error } = await (supabase.from("preventivo_impostazioni") as any)
        .select("overhead_percentuale, margine_target_default, soglia_margine_visibile")
        .eq("company_id", companyId!)
        .maybeSingle();
      if (error) throw error;
      return (data ?? null) as MarginSettings | null;
    },
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
  });

  const configuredOverheadPct = marginSettings?.overhead_percentuale;
  const configuredTargetMarginPct = marginSettings?.margine_target_default
    ?? marginSettings?.soglia_margine_visibile;
  // Nessuna percentuale di ripiego inventata: vale solo quella scelta dall'azienda.
  const overheadPct = overheadPctOverride
    ?? (configuredOverheadPct === null || configuredOverheadPct === undefined
      ? null
      : clampPercentage(Number(configuredOverheadPct)));
  const targetMarginPct = targetMarginPctOverride
    ?? clampPercentage(Number(configuredTargetMarginPct ?? 10));
  // Le letture economiche complete non competono per il medesimo caricamento.
  // Prima arrivano le righe; poi la struttura e infine le note del CdG.
  const puoLeggereApprofondimenti = !!companyId && !!righeLette && !isFetching && !refreshing;
  const structure = useCompanyStructure(puoLeggereApprofondimenti);

  // Avanzamento e proiezione del Controllo di gestione. Se il modulo non è attivo non si mostra
  // nessuna nota: il numero dell'avanzamento sull'ordine da solo non è affidabile.
  const commesseCdg = useMarginalitaCommesse(null, null, puoLeggereApprofondimenti && !structure.isFetching);
  const avanzamentoPerCommessa = useMemo(
    () => new Map((commesseCdg.data?.righe ?? []).map((riga) => [riga.id, riga])),
    [commesseCdg.data],
  );

  const getAdjustedMargin = useCallback((row: MarginalitaRow): AdjustedMargin => {
    const revenue = safeNumber(row.preventivo_totale);
    const directMargin = safeNumber(row.margine);
    const automatic = calculateOrderStructureImpact({
      storico: structure.data?.storico?.perOrdine.get(row.id) ?? null,
      directMargin,
      revenue,
      monthlyPerActiveOrder: structure.data?.monthlyPerActiveOrder ?? null,
      workStartDate: row.work_start_date,
      workEndDate: row.work_end_date,
      progressPercent: row.percentuale_avanzamento,
      today: structure.data?.today ?? new Date().toLocaleDateString("en-CA"),
    });

    if (
      automatic.allocatedStructure !== null
      && automatic.marginAfterStructure !== null
      && automatic.marginAfterStructurePct !== null
    ) {
      return {
        source: "automatic" as const,
        structureAmount: automatic.allocatedStructure,
        structurePct: revenue > 0 ? (automatic.allocatedStructure / revenue) * 100 : 0,
        adjustedMargin: automatic.marginAfterStructure,
        adjustedMarginPct: automatic.marginAfterStructurePct,
        months: automatic.months,
      };
    }

    if (overheadPct === null) {
      return {
        source: "none" as const,
        structureAmount: 0,
        structurePct: 0,
        adjustedMargin: directMargin,
        adjustedMarginPct: revenue > 0 ? (directMargin / revenue) * 100 : 0,
        months: null,
      };
    }

    const structureAmount = revenue * (overheadPct / 100);
    const adjustedMargin = directMargin - structureAmount;
    return {
      source: "fallback" as const,
      structureAmount,
      structurePct: overheadPct,
      adjustedMargin,
      adjustedMarginPct: revenue > 0 ? (adjustedMargin / revenue) * 100 : 0,
      months: null,
    };
  }, [overheadPct, structure.data]);

  // Il costo previsto serve solo dove il lavoro è aperto e il margine si può calcolare.
  const daStimare = useMemo(
    () => (commesseCdg.data ? rows.filter((row) => hasReliableMargin(row) && !lavoroFinito(row, avanzamentoPerCommessa.get(row.id))).map((row) => row.id).sort() : []),
    [rows, commesseCdg.data, avanzamentoPerCommessa],
  );
  const { data: previsti, error: previstiError, isLoading: isLoadingPrevisti, refetch: refetchPrevisti } = useQuery({
    queryKey: ["marginalita-costo-previsto", companyId, daStimare],
    queryFn: () => leggiCostoPrevistoCommesse(daStimare),
    enabled: !!companyId && daStimare.length > 0,
    staleTime: 2 * 60 * 1000,
  });

  // Dove manca il costo previsto la stima parte dall'avanzamento, e serve sapere quanta merce è ancora da comprare.
  const senzaPrevisto = useMemo(
    () => (previsti || previstiError ? daStimare.filter((id) => {
      const previsto = previsti?.get(id);
      return !(previsto && previsto.costo > 0 && !previsto.parziale) && (avanzamentoPerCommessa.get(id)?.margine_atteso_perc ?? null) !== null;
    }) : []),
    [daStimare, previsti, previstiError, avanzamentoPerCommessa],
  );
  const { data: materiali, error: materialiError, isLoading: isLoadingMateriali, refetch: refetchMateriali } = useQuery({
    queryKey: ["marginalita-materiali-da-comprare", companyId, senzaPrevisto],
    queryFn: () => leggiMaterialiDaComprare(companyId!, senzaPrevisto),
    enabled: !!companyId && senzaPrevisto.length > 0,
    staleTime: 2 * 60 * 1000,
  });

  // Struttura, avanzamento e costi previsti arrivano dopo le righe. Finché mancano, stati e totali che ne dipendono
  // restano in attesa: prima si leggeva un numero che dopo qualche secondo cambiava senza dirlo.
  const inArrivo = !!righeLette && rows.length > 0 && !error && (!!structure.isLoading || !!commesseCdg.isLoading || isLoadingPrevisti || isLoadingMateriali);

  const { data: oreSenzaCosto, error: oreSenzaCostoError, refetch: refetchOreSenzaCosto } = useQuery({
    queryKey: ["marginalita-ore-senza-costo", companyId],
    queryFn: () => leggiOreSenzaCosto(companyId!),
    enabled: !!companyId,
    staleTime: 2 * 60 * 1000,
  });

  /** Stato della commessa: uno solo per tabella, filtri, elenco da telefono, azioni e frase in testata. */
  const statoMargine = useCallback((row: MarginalitaRow) => {
    const avanzamento = avanzamentoPerCommessa.get(row.id);
    const adjusted = getAdjustedMargin(row);
    const affidabile = hasReliableMargin(row);
    const aperto = !lavoroFinito(row, avanzamento);
    const fineLavoriPct = margineFineLavori(row, avanzamento, previsti?.get(row.id), materiali?.get(row.id));
    const ricavo = safeNumber(row.preventivo_totale);
    // Alla struttura di oggi si aggiunge quella che manca fino alla fine lavori, se le date la dicono.
    const futura = adjusted.source === "automatic" && ricavo > 0
      ? strutturaResidua(row.work_start_date, row.work_end_date, structure.data?.today ?? "", structure.data?.monthlyPerActiveOrder ?? null, !aperto) ?? 0
      : 0;
    const stimaNettaPct = fineLavoriPct === null ? null : fineLavoriPct - adjusted.structurePct - (futura > 0 ? (futura / ricavo) * 100 : 0);
    return {
      adjusted, aperto, fineLavoriPct,
      /** Il margine su cui si giudica: la stima a fine lavori se c'è, altrimenti quello di oggi. */
      giudicatoPct: stimaNettaPct === null ? adjusted.adjustedMarginPct : Math.min(stimaNettaPct, adjusted.adjustedMarginPct),
      fascia: fasciaMargine({ affidabile, nettoPct: adjusted.adjustedMarginPct, targetPct: targetMarginPct, aperto, stimaNettaPct }),
    };
  }, [avanzamentoPerCommessa, getAdjustedMargin, previsti, materiali, structure.data, targetMarginPct]);

  const {
    data: anomalies = [],
    isFetching: isFetchingAnomalies,
    isError: anomaliesError,
    refetch: refetchAnomalies,
  } = useQuery({
    queryKey: ["marginalita-anomalie-collegate", companyId],
    // Per azienda, non per elenco di commesse: oltre qualche centinaio di id l'indirizzo
    // della richiesta diventa troppo lungo e il server la rifiuta.
    queryFn: async () => {
      const pagina = 1000;
      const tutte: MarginAnomaly[] = [];
      for (let da = 0; ; da += pagina) {
        const { data, error } = await (supabase.from("order_errors") as any)
          .select("id, order_id, amount, description, error_type, error_category, detailed_cause, process_origin, verify_role, review_status")
          .eq("company_id", companyId!)
          .order("id")
          .range(da, da + pagina - 1);
        if (error) throw error;
        tutte.push(...((data || []) as MarginAnomaly[]));
        if ((data?.length ?? 0) < pagina) return tutte;
      }
    },
    enabled: !!companyId,
    staleTime: 2 * 60 * 1000,
  });

  const anomaliesByOrder = useMemo(() => {
    const map = new Map<string, {
      total: number;
      count: number;
      openTotal: number;
      openCount: number;
      causes: Map<string, { amount: number; count: number }>;
    }>();

    anomalies.forEach((item) => {
      const key = item.order_id;
      if (!key) return;
      const amount = safeNumber(item.amount);
      const status = normalizeReviewStatus(item.review_status);
      const isOpen = status !== "risolta" && status !== "non_imputabile";
      const cause =
        item.detailed_cause ||
        extractStructuredField(item.description, "Causa precisa") ||
        item.error_category ||
        item.error_type ||
        "Non classificata";
      const current = map.get(key) ?? {
        total: 0,
        count: 0,
        openTotal: 0,
        openCount: 0,
        causes: new Map<string, { amount: number; count: number }>(),
      };
      current.total += amount;
      current.count += 1;
      if (isOpen) {
        current.openTotal += amount;
        current.openCount += 1;
      }
      if (isOpen) {
        const causeStats = current.causes.get(cause) ?? { amount: 0, count: 0 };
        causeStats.amount += amount;
        causeStats.count += 1;
        current.causes.set(cause, causeStats);
      }
      map.set(key, current);
    });

    return map;
  }, [anomalies]);

  const getOrderAnomalySummary = useCallback((orderId: string) => {
    const summary = anomaliesByOrder.get(orderId);
    if (!summary) return null;
    const topCause = [...summary.causes.entries()]
      .sort((a, b) => b[1].amount - a[1].amount || b[1].count - a[1].count)[0];
    return {
      ...summary,
      topCause: topCause?.[0] ?? null,
      topCauseAmount: topCause?.[1].amount ?? 0,
      topCauseCount: topCause?.[1].count ?? 0,
    };
  }, [anomaliesByOrder]);

  // tr: senza traduttore resta l'italiano (serve al CSV); a schermo si passa la t della pagina.
  const getMarginDecision = useCallback((row: MarginalitaRow, tr: Traduttore = italiano) => {
    const preventivoTotale = safeNumber(row.preventivo_totale);
    const consuntivo = safeNumber(row.consuntivo);
    const { adjusted, fascia, giudicatoPct: margineNetto } = statoMargine(row);
    const conStruttura = adjusted.source !== "none";
    const anomaly = getOrderAnomalySummary(row.id);
    const targetGapPct = Math.max(0, targetMarginPct - margineNetto);
    const recoveryAmount = preventivoTotale * (targetGapPct / 100);

    if (preventivoTotale <= 0) {
      return {
        label: tr("Ricavo mancante"),
        detail: tr("Ordine senza valore contrattuale: margine non affidabile."),
        tone: "red" as const,
        recoveryAmount,
      };
    }
    if (!hasReliableMargin(row)) {
      return {
        label: tr("Costi da completare"),
        detail: safeNumber(row.movimenti_magazzino_senza_costo) > 0
          ? tr(safeNumber(row.movimenti_magazzino_senza_costo) === 1 ? "{n} prelievo di magazzino con costo mancante o provvisorio: verifica la valorizzazione." : "{n} prelievi di magazzino con costo mancante o provvisorio: verifica la valorizzazione.", { n: safeNumber(row.movimenti_magazzino_senza_costo) })
          : tr("Nessun costo registrato: il margine non è ancora calcolabile."),
        tone: "orange" as const,
        recoveryAmount: 0,
      };
    }
    if (fascia === "perdita") {
      return {
        label: tr("Perdita netta"),
        detail: anomaly?.topCause
          ? tr("Prima causa da chiudere: {causa}.", { causa: String(anomaly.topCause ?? "") })
          : adjusted.source === "none"
            ? tr("I costi diretti superano il ricavo.")
            : tr("Costi diretti e struttura stimata superano il ricavo."),
        tone: "red" as const,
        recoveryAmount,
      };
    }
    if (fascia === "a_rischio") {
      return {
        label: tr("A rischio perdita"),
        detail: tr("Con i costi che mancano a fine lavori la stima è sotto zero ({percento}%): controlla costi previsti e lavori extra.", { percento: formatNumero(margineNetto) }),
        tone: "red" as const,
        recoveryAmount,
      };
    }
    const ore = oreSenzaCosto?.get(row.id) ?? 0;
    if (ore > 0) {
      return {
        label: tr("Ore senza costo"),
        detail: tr("{n} ore lavorate senza costo: il margine vero è più basso. Inserisci il costo orario di chi ha lavorato.", { n: formatNumero(ore) }),
        tone: "orange" as const,
        recoveryAmount,
      };
    }
    if ((anomaly?.openCount ?? 0) > 0) {
      return {
        label: tr("Anomalie aperte"),
        detail: tr("{n} anomalie non chiuse impattano per {importo}.", { n: anomaly?.openCount ?? 0, importo: formatCurrency(anomaly?.openTotal ?? 0) }),
        tone: "orange" as const,
        recoveryAmount,
      };
    }
    if (fascia === "sotto_target") {
      return {
        label: tr("Sotto target"),
        detail: conStruttura
          ? tr("Mancano {importo} per arrivare al target dopo struttura {percento}%.", { importo: formatCurrency(recoveryAmount), percento: formatNumero(targetMarginPct) })
          : tr("Mancano {importo} per arrivare al target {percento}%.", { importo: formatCurrency(recoveryAmount), percento: formatNumero(targetMarginPct) }),
        tone: "amber" as const,
        recoveryAmount,
      };
    }
    if (fascia === "provvisorio") {
      return {
        label: tr("Provvisorio"),
        detail: tr("Lavoro aperto senza stima a fine lavori: mancano i costi ancora da sostenere. Aggiorna l'avanzamento o i costi previsti."),
        tone: "slate" as const,
        recoveryAmount: 0,
      };
    }
    if (fascia === "da_monitorare") {
      return {
        label: tr("Da monitorare"),
        detail: conStruttura
          ? tr("Margine dopo struttura {percento}%: controlla costi e lavori extra per mantenere il margine.", { percento: formatNumero(margineNetto) })
          : tr("Margine {percento}%: controlla costi e lavori extra per mantenere il margine.", { percento: formatNumero(margineNetto) }),
        tone: "amber" as const,
        recoveryAmount,
      };
    }
    if (consuntivo > preventivoTotale * 0.75) {
      return {
        label: tr("Costi alti"),
        detail: tr("Consuntivo oltre il 75% del ricavo: controlla acquisti e lavori extra."),
        tone: "amber" as const,
        recoveryAmount,
      };
    }
    return {
      label: tr("Sano"),
      detail: conStruttura ? tr("Margine dopo struttura sopra target nella vista corrente.") : tr("Margine sopra target nella vista corrente."),
      tone: "green" as const,
      recoveryAmount,
    };
  }, [statoMargine, getOrderAnomalySummary, oreSenzaCosto, targetMarginPct]);

  // ── Anni disponibili per il filtro ───────────────────────────
  const anniDisponibili = useMemo(() => {
    const anni = new Set(rows.map((r) => new Date(r.created_at).getFullYear().toString()));
    return ["tutti", ...Array.from(anni).sort((a, b) => Number(b) - Number(a))];
  }, [rows]);

  // La sede arriva dall'indirizzo («Apri la marginalità di questa sede») e filtra tutta la pagina.
  const sedeScelta = parametri.get("sede");
  const { sediSelezionate, periodo, tipoSede } = useSedeFilter();
  const { data: sediData, error: sediError, refetch: refetchSediData } = useSediAnalytics({
    da: periodo.da,
    a:  periodo.a,
  }, { commesseGiaLette: true });
  // Con una sola sede il blocco ripeterebbe i totali della pagina: si vede solo con più sedi.
  const piuSedi = (sediData?.sedi?.length ?? 0) > 1;
  const { data: sedePerCommessa, error: sedePerCommessaError, refetch: refetchSedePerCommessa } = useQuery({
    queryKey: ["marginalita-sede-commesse", companyId],
    queryFn: async () => {
      const mappa = new Map<string, string | null>();
      const pagina = 1000;
      for (let da = 0; ; da += pagina) {
        const { data, error } = await supabase
          .from("orders")
          .select("id, sede_id")
          .eq("company_id", companyId!)
          .order("id")
          .range(da, da + pagina - 1);
        if (error) throw error;
        (data ?? []).forEach((order) => mappa.set(order.id, order.sede_id));
        if ((data?.length ?? 0) < pagina) return mappa;
      }
    },
    enabled: !!companyId && (piuSedi || !!sedeScelta),
    staleTime: 2 * 60 * 1000,
  });
  // ── Filtro ───────────────────────────────────────────────────
  const filtered = useMemo(() => {
    let result = rows;
    if (sedeScelta && sedePerCommessa) {
      result = result.filter((r) => sedePerCommessa.get(r.id) === sedeScelta);
    }
    if (annoFilter !== "tutti") {
      result = result.filter((r) => new Date(r.created_at).getFullYear().toString() === annoFilter);
    }
    if (search.trim()) {
      const s = search.trim().toLowerCase().replace(/^#/, "");
      result = result.filter(
        (r) =>
          r.order_code?.toLowerCase().includes(s) ||
          r.description?.toLowerCase().includes(s) ||
          r.cliente_nome?.toLowerCase().includes(s),
      );
    }
    result = result.filter((r) => {
      if (healthFilter === "tutti") return true;
      return statoMargine(r).fascia === healthFilter;
    });
    const getSortValue = (row: MarginalitaRow, key: MarginalitaSortKey) => {
      const adjusted = getAdjustedMargin(row);
      switch (key) {
        case "order":
          return row.order_code ?? row.description ?? "";
        case "cliente":
          return row.cliente_nome ?? "";
        case "stato":
          return hasReliableMargin(row) ? statoMargine(row).giudicatoPct : -Infinity;
        case "preventivo":
          return safeNumber(row.preventivo_totale);
        case "consuntivo":
          return safeNumber(row.consuntivo);
        case "margine":
          return safeNumber(row.margine);
        case "marginePerc":
          return safeNumber(row.margine_perc);
        case "overhead":
          return adjusted.structureAmount;
        case "margineNetto":
          return adjusted.adjustedMargin;
        case "acquisti":
          return safeNumber(row.costo_acquisti) + safeNumber(row.costo_materiali_magazzino);
        case "errori":
          return safeNumber(row.costo_errori);
        default:
          return "";
      }
    };

    // Le righe senza margine mostrano «—»: in fondo, altrimenti le commesse senza ricavo
    // coprono quelle davvero in perdita, che sono il primo motivo per aprire la pagina.
    const ordinaPerMargine = ["margine", "marginePerc", "margineNetto"].includes(sort.key);
    return [...result].sort((a, b) => {
      if (ordinaPerMargine && hasReliableMargin(a) !== hasReliableMargin(b)) {
        return hasReliableMargin(a) ? -1 : 1;
      }
      const order = compareSortValues(getSortValue(a, sort.key), getSortValue(b, sort.key));
      return sort.direction === "asc" ? order : -order;
    });
  }, [rows, sedeScelta, sedePerCommessa, annoFilter, search, healthFilter, sort, getAdjustedMargin, statoMargine]);

  // Colonne a scelta (07/12/2026): l'ordinamento resta quello delle teste che c'era già.
  // Materiali ed errori restano dietro «Dettagli costi», come prima.
  const colonneMarginalita = useColonneTabella("marginalita_commesse", [
    { chiave: "ordine", etichetta: t("Ordine"), fissa: true, ancorata: "inizio" },
    { chiave: "descrizione", etichetta: t("Descrizione") },
    { chiave: "cliente", etichetta: t("Cliente") },
    { chiave: "stato", etichetta: t("Stato") },
    { chiave: "ricavi", etichetta: t("Ricavi") },
    { chiave: "costi", etichetta: t("Costi diretti") },
    { chiave: "margine", etichetta: t("Contratto − costi €") },
    { chiave: "marginePerc", etichetta: t("Contratto − costi %") },
    { chiave: "avanzamento", etichetta: t("Avanzamento") },
    { chiave: "fineLavori", etichetta: t("Margine a fine lavori") },
    { chiave: "maturato", etichetta: t("Maturato − costi") },
    { chiave: "mezzi", etichetta: t("Con i mezzi") },
    { chiave: "struttura", etichetta: t("Struttura stimata") },
    { chiave: "dopoStruttura", etichetta: t("Dopo struttura") },
    { chiave: "dopoStrutturaPerc", etichetta: t("Dopo struttura %") },
    ...(showCostColumns ? [{ chiave: "materiali", etichetta: t("Materiali") }, { chiave: "errori", etichetta: t("Errori") }] : []),
  ]);
  const inOrdineMarginalita = (celle: Record<string, ReactNode>) =>
    colonneMarginalita.colonne.map((c) => <Fragment key={c.chiave}>{celle[c.chiave]}</Fragment>);

  const handleSort = (key: MarginalitaSortKey) => {
    setSort((current) => ({
      key,
      direction: current.key === key && current.direction === "asc" ? "desc" : "asc",
    }));
  };

  /** I cantieri filtrati, coi numeri veri: gli stessi per Excel e CSV. */
  const scaricaVista = (formato: "xlsx" | "csv") => {
    const colonne = [
      "Commessa",
      "Cliente",
      "Preventivo (€)",
      "Consuntivo (€)",
      "Contratto − costi registrati (€)",
      "Contratto − costi registrati %",
      "Metodo struttura",
      "Quota struttura (€)",
      "Quota struttura %",
      "Target dopo struttura %",
      "Margine dopo struttura %",
      "Margine dopo struttura (€)",
      "Acquisti (€)",
      "Materiali da scorta (€)",
      "Prelievi da valorizzare",
      "Mezzi stimati fuori consuntivo (€)",
      "Mezzi assegnati",
      "Mezzi senza costo configurato",
      "Margine con i mezzi (€)",
      "Costo errori e anomalie (€)",
      "Anomalie aperte",
      "Motivo rischio",
      "Azione",
      "Stato",
      "Margine a fine lavori %",
      "Manodopera e ditte (€)",
      "Altri costi diretti (€)",
      "Provvigioni (€)",
      "Rimborsi chilometrici (€)",
      "Errori ancora da verificare (€)",
      "Ore senza costo",
    ];
    const righe = filtered.map((row) => {
      const preventivoTotale = safeNumber(row.preventivo_totale);
      const adjusted = getAdjustedMargin(row);
      const decision = getMarginDecision(row);
      const anomaly = getOrderAnomalySummary(row.id);
      const reliable = hasReliableMargin(row);
      return [
        row.order_code ?? "",
        row.cliente_nome ?? "",
        preventivoTotale,
        safeNumber(row.consuntivo),
        reliable ? safeNumber(row.margine) : null,
        reliable ? safeNumber(row.margine_perc) : null,
        adjusted.source === "automatic" ? "Automatica per tempo" : adjusted.source === "fallback" ? "Percentuale aziendale" : "Non calcolabile",
        adjusted.source === "none" ? null : adjusted.structureAmount,
        adjusted.source === "none" ? null : adjusted.structurePct,
        targetMarginPct,
        reliable && adjusted.source !== "none" ? adjusted.adjustedMarginPct : null,
        reliable && adjusted.source !== "none" ? adjusted.adjustedMargin : null,
        safeNumber(row.costo_acquisti),
        safeNumber(row.costo_materiali_magazzino),
        safeNumber(row.movimenti_magazzino_senza_costo),
        vehicleDataHidden || vehicleEstimatesError || isLoadingVehicleEstimates ? null : safeNumber(vehicleEstimateByOrder.get(row.id)?.costo_mezzi_stimato),
        vehicleDataHidden || vehicleEstimatesError || isLoadingVehicleEstimates ? null : safeNumber(vehicleEstimateByOrder.get(row.id)?.mezzi_usati),
        vehicleDataHidden || vehicleEstimatesError || isLoadingVehicleEstimates ? null : safeNumber(vehicleEstimateByOrder.get(row.id)?.mezzi_senza_costo),
        vehicleDataHidden || vehicleEstimatesError || isLoadingVehicleEstimates || !reliable ? null : (safeNumber(row.margine) - quotaMezzi(row.id)),
        safeNumber(row.costo_errori),
        anomaliesError || isFetchingAnomalies ? null : anomaly?.openCount ?? 0,
        decision.label,
        decision.detail,
        STATO_MARGINE[statoMargine(row).fascia].nome,
        statoMargine(row).fineLavoriPct,
        safeNumber(row.costo_manodopera),
        safeNumber(row.costo_diretto),
        safeNumber(row.costo_provvigioni),
        safeNumber(row.costo_rimborsi_km),
        anomaliesError || isFetchingAnomalies ? null : anomaly?.openTotal ?? 0,
        oreSenzaCosto ? oreSenzaCosto.get(row.id) ?? 0 : null,
      ];
    });
    const vista = [{ chiave: "cantieri", titolo: "Marginalità cantieri", dati: null as unknown, tabelle: [{ titolo: "Marginalità cantieri", colonne, righe: righe.map((x) => x.map((v) => (typeof v === "number" ? Math.round(v * 100) / 100 : v))) }] }];
    const intestazione = { titolo: "Marginalità cantieri", anno: annoFilter === "tutti" ? format(new Date(), "yyyy-MM-dd") : annoFilter };
    void (formato === "xlsx" ? scaricaXlsx(vista, intestazione) : scaricaCsv(vista, intestazione))
      .catch(() => toast.error(t("Esportazione non riuscita")));
  };

  // ── KPI aggregati (su filtered) ──────────────────────────────
  const kpi = useMemo(() => {
    const reliableRows = filtered.filter(hasReliableMargin);
    const totPreventivo = filtered.reduce((s, r) => s + safeNumber(r.preventivo_totale), 0);
    const totConsuntivo = filtered.reduce((s, r) => s + safeNumber(r.consuntivo), 0);
    const reliableRevenue = reliableRows.reduce((s, r) => s + safeNumber(r.preventivo_totale), 0);
    const totMargine = reliableRows.reduce((s, r) => s + safeNumber(r.margine), 0);
    // Un lavoro finito ha tutti i costi, uno aperto no: insieme danno una percentuale che non è di nessuno dei due.
    const percentoDi = (aperte: boolean) => {
      const righe = reliableRows.filter((r) => statoMargine(r).aperto === aperte);
      const ricavo = righe.reduce((s, r) => s + safeNumber(r.preventivo_totale), 0);
      return ricavo > 0 ? (righe.reduce((s, r) => s + safeNumber(r.margine), 0) / ricavo) * 100 : null;
    };
    const finitiPerc = percentoDi(false);
    const apertiPerc = percentoDi(true);
    const avgMarginePerc = reliableRevenue > 0 ? (totMargine / reliableRevenue) * 100 : 0;
    // «Dopo struttura» somma solo le commesse che una quota di struttura ce l'hanno davvero.
    const structuredRows = reliableRows.filter((row) => getAdjustedMargin(row).source === "automatic");
    const simulatedRows = reliableRows.filter((row) => getAdjustedMargin(row).source === "fallback");
    const structuredRevenue = structuredRows.reduce((s, r) => s + safeNumber(r.preventivo_totale), 0);
    const adjustedMarginTotal = structuredRows.reduce((sum, row) => sum + getAdjustedMargin(row).adjustedMargin, 0);
    const allocatedStructureTotal = structuredRows.reduce((sum, row) => sum + getAdjustedMargin(row).structureAmount, 0);
    const avgMargineNettoPerc = structuredRevenue > 0 ? (adjustedMarginTotal / structuredRevenue) * 100 : 0;
    const incompleteCount = filtered.length - reliableRows.length;
    // Stessa regola dell'elenco «Azioni operative» e della frase in testata.
    const riskCount = filtered.filter((r) => daControllare(getMarginDecision(r).tone)).length;
const perdite = reliableRows.filter((r) => statoMargine(r).fascia === "perdita");
    const inPerdita = perdite.length;
    // La frase in testata nomina la struttura solo se la quota è stata calcolata per tutte le commesse in perdita.
    const perditeConStruttura = perdite.filter((r) => getAdjustedMargin(r).source !== "none").length;
    const aRischio = reliableRows.filter((r) => statoMargine(r).fascia === "a_rischio").length;
    const provvisorie = reliableRows.filter((r) => statoMargine(r).fascia === "provvisorio").length;
    const errorCost = filtered.reduce((s, r) => s + safeNumber(r.costo_errori), 0);
    const purchaseCost = filtered.reduce(
      (s, r) => s + safeNumber(r.costo_acquisti) + safeNumber(r.costo_materiali_magazzino),
      0,
    );
    const vehicleEstimateTotal = filtered.reduce(
      (sum, row) => sum + safeNumber(vehicleEstimateByOrder.get(row.id)?.costo_mezzi_stimato),
      0,
    );
    const margineConMezzi = totMargine - reliableRows.reduce((sum, row) => sum + quotaMezzi(row.id), 0);
    const vehiclesUsed = filtered.reduce(
      (sum, row) => sum + safeNumber(vehicleEstimateByOrder.get(row.id)?.mezzi_usati),
      0,
    );
    const vehiclesWithoutCost = filtered.reduce(
      (sum, row) => sum + safeNumber(vehicleEstimateByOrder.get(row.id)?.mezzi_senza_costo),
      0,
    );
    const targetRecovery = filtered.reduce((sum, row) => sum + getMarginDecision(row).recoveryAmount, 0);
    const openAnomalyCost = filtered.reduce((sum, row) => sum + (getOrderAnomalySummary(row.id)?.openTotal ?? 0), 0);
    const openAnomalyCount = filtered.reduce((sum, row) => sum + (getOrderAnomalySummary(row.id)?.openCount ?? 0), 0);
    return {
      totPreventivo,
      totConsuntivo,
      totMargine,
      avgMarginePerc,
      finitiPerc,
      apertiPerc,
      avgMargineNettoPerc,
      adjustedMarginTotal,
      allocatedStructureTotal,
      reliableCount: reliableRows.length,
      structuredCount: structuredRows.length,
      simulatedCount: simulatedRows.length,
      simulatedMargin: simulatedRows.reduce((s,r)=>s+getAdjustedMargin(r).adjustedMargin,0),
      incompleteCount,
      riskCount,
      inPerdita,
      perditeConStruttura,
      aRischio,
      provvisorie,
      errorCost,
      purchaseCost,
      vehicleEstimateTotal,
      margineConMezzi,
      vehiclesUsed,
      vehiclesWithoutCost,
      targetRecovery,
      openAnomalyCost,
      openAnomalyCount,
    };
  }, [filtered, vehicleEstimateByOrder, quotaMezzi, getAdjustedMargin, getMarginDecision, getOrderAnomalySummary, statoMargine]);

  const marginControl = useMemo(() => {
    const riskRows = filtered
      .map((row) => {
        const decision = getMarginDecision(row, t);
        const margineNetto = statoMargine(row).giudicatoPct;
        return { row, decision, margineNetto };
      })
      .filter((item) => daControllare(item.decision.tone))
      .sort((a, b) => b.decision.recoveryAmount - a.decision.recoveryAmount || a.margineNetto - b.margineNetto);

    const insight = filtered.length === 0
      ? t("Nessuna commessa nella vista corrente. Modifica i filtri per visualizzare i risultati.")
      : riskRows.length > 0
      ? `${t(riskRows.length === 1 ? "{n} commessa richiede attenzione." : "{n} commesse richiedono attenzione.", { n: riskRows.length })} ${kpi.reliableCount > 0 ? t("Gap economico calcolabile rispetto al target dopo struttura {percento}%: {importo}.", { percento: formatNumero(targetMarginPct), importo: formatCurrency(kpi.targetRecovery) }) : t("Gap non calcolabile con dati incompleti.")}${kpi.incompleteCount > 0 ? ` ${t("{n} senza costi completi.", { n: kpi.incompleteCount })}` : ""}`
      : kpi.provvisorie > 0
      ? t(kpi.provvisorie === 1 ? "{n} lavoro aperto è ancora provvisorio: mancano i costi da sostenere." : "{n} lavori aperti sono ancora provvisori: mancano i costi da sostenere.", { n: kpi.provvisorie })
      : t("Le commesse filtrate sono sopra il target dopo struttura {percento}%.", { percento: formatNumero(targetMarginPct) });

    return { riskRows: riskRows.slice(0, 5), insight };
  }, [filtered, targetMarginPct, kpi.incompleteCount, kpi.reliableCount, kpi.provvisorie, kpi.targetRecovery, statoMargine, getMarginDecision, t]);

  // Ricavi e margine dalle commesse della tabella; preventivi e conversione restano quelli della sede.
  const sediVisibili = useMemo(() => {
    if (!piuSedi || !sedePerCommessa) return [];
    const reali = margineRealeSedi(rows, sedePerCommessa, periodo);
    return (sediData?.sedi ?? [])
      .filter((s) => (sediSelezionate.length === 0 || sediSelezionate.includes(s.sede_id)) && (!tipoSede || s.tipo === tipoSede))
      .flatMap((s) => {
        const margine = reali.get(s.sede_id);
        return margine ? [{ ...s, ...margine }] : [];
      })
      .sort((a, b) => b.margine_pct - a.margine_pct);
  }, [piuSedi, sedePerCommessa, rows, periodo, sediData, sediSelezionate, tipoSede]);

  const percento = (n: number) => `${n.toLocaleString(intlCampo(), { maximumFractionDigits: 1 })}%`;
  const separati = inArrivo || kpi.apertiPerc === null ? null
    : kpi.finitiPerc === null ? t("solo lavori aperti: provvisorio")
    : t("finiti {finiti} · aperti {aperti}, provvisorio", { finiti: percento(kpi.finitiPerc), aperti: percento(kpi.apertiPerc) });

  const rigaDettaglio = drillRow ? rows.find((row) => row.id === drillRow.id) ?? drillRow : null;
  const dettaglio = rigaDettaglio ? statoMargine(rigaDettaglio) : null;

  return (
    <div className="space-y-3">
      {/* Testata comune delle schede di Commesse (25/11/2026): «Esporta vista» nel «⋯»; «Aggiorna dati»
          resta in vista perché gli avvisi di errore dicono di premerlo. */}
      <TestataScheda
        icona={PieChart} titolo={t("Marginalità Cantieri")}
        azioni={
          <Button
            variant="outline"
            size="sm"
            onClick={async () => {
              setRefreshing(true);
              try {
                await Promise.allSettled([
                  refetch(), refetchVehicleEstimates(), refetchAnomalies(), refetchOreSenzaCosto(), refetchMarginSettings(),
                  refetchSediData(), ...(piuSedi ? [refetchSedePerCommessa()] : []),
                ]);
                await structure.refetch();
                await commesseCdg.refetch();
                if (daStimare.length > 0) await refetchPrevisti();
                if (senzaPrevisto.length > 0) await refetchMateriali();
              } finally { setRefreshing(false); }
            }}
            disabled={isFetching || refreshing}
            className={BOTTONE_SECONDARIO}
            aria-label={t("Aggiorna dati")}
          >
            <RefreshCw className={cn((isFetching || refreshing) && "animate-spin")} />
            <span className="hidden sm:inline">{t("Aggiorna dati")}</span>
          </Button>
        }
        altre={([["xlsx", t("Scarica in Excel")], ["csv", t("Scarica in CSV")]] as const).map(([formato, etichetta]) => ({
          gruppo: t("Esporta"), soloComputer: true, etichetta, icona: FileDown, onSelect: () => scaricaVista(formato), disabled: isLoading || inArrivo || !!error || filtered.length === 0,
        }))}
      />

      {(structure.error || marginSettingsError) && <div role="alert" className="rounded-lg border bg-card px-4 py-3 text-sm text-foreground">
        {structure.error ? `${t("Struttura aziendale non caricata: la quota automatica non è disponibile.")} ` : ""}
        {marginSettingsError ? `${t("Impostazioni di margine non caricate: verifica target e percentuale prima di usare la simulazione.")} ` : ""}
        {t("Premi Aggiorna dati per riprovare.")}
      </div>}

      {!!structure.data && structure.data.daAttribuire.righe > 0 && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-4 py-3 text-sm text-foreground">
          <span>
            {t("{n} costi per {importo} appartengono a un cantiere ma non hanno una commessa: non sono in nessuna di queste righe e non sono nella struttura.", {
              n: structure.data.daAttribuire.righe,
              importo: formatCurrency(structure.data.daAttribuire.totale),
            })}
          </span>
          <Link to="/azienda/costi?tab=spese" className="shrink-0 font-semibold underline">{t("Apri i costi")}</Link>
        </div>
      )}

      {/* Riepilogo basso (25/11/2026): da 1600px titolo e target a sinistra, quattro riquadri compatti a destra (era 121px, ora ~62). */}
      {error && <p role="alert" className="rounded-lg bg-red-50 dark:bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">{t("Dati non caricati: premi Aggiorna dati per riprovare.")}</p>}
      {anomaliesError && <p role="alert" className="text-xs text-orange-700 dark:text-orange-300">{t("Anomalie non caricate: premi Aggiorna dati per riprovare.")}</p>}
      {oreSenzaCostoError && <p role="alert" className="text-xs text-orange-700 dark:text-orange-300">{t("Ore senza costo non controllate: premi Aggiorna dati per riprovare.")}</p>}
      {inArrivo && <p role="status" className="rounded-lg border bg-card px-4 py-3 text-sm text-muted-foreground">{t("Sto leggendo avanzamento e costi fissi: stati e totali si completano tra poco.")}</p>}
      {!isLoading && !inArrivo && !error && filtered.length > 0 && (
        <Risposta
          tono={kpi.inPerdita > 0 ? "male" : kpi.aRischio > 0 ? "attenzione" : kpi.reliableCount === kpi.provvisorie ? "manca" : "bene"}
          frase={kpi.inPerdita > 0
            ? kpi.perditeConStruttura === kpi.inPerdita
              ? kpi.inPerdita === 1 ? t("Un cantiere su {tot} perde soldi, contando anche la struttura.", { tot: filtered.length }) : t("{n} cantieri su {tot} perdono soldi, contando anche la struttura.", { n: kpi.inPerdita, tot: filtered.length })
              : kpi.inPerdita === 1 ? t("Un cantiere su {tot} perde soldi.", { tot: filtered.length }) : t("{n} cantieri su {tot} perdono soldi.", { n: kpi.inPerdita, tot: filtered.length })
            : kpi.aRischio > 0 ? kpi.aRischio === 1 ? t("Un cantiere su {tot} rischia di chiudere in perdita.", { tot: filtered.length }) : t("{n} cantieri su {tot} rischiano di chiudere in perdita.", { n: kpi.aRischio, tot: filtered.length })
            : kpi.reliableCount === 0 ? t("Non si può ancora dire: mancano i costi o i lavori sono appena iniziati.") : t("Nessun cantiere perde soldi, con i costi registrati finora.")}
          perche={<>
            {kpi.structuredCount + kpi.simulatedCount > 0
              ? t("Lo stato conta anche l'affitto, l'ufficio e gli altri costi fissi: per questo un cantiere può essere in perdita con un margine positivo.")
              : kpi.reliableCount > 0 ? t("Affitto, ufficio e altri costi fissi non sono contati: mancano le date dei lavori o la percentuale dell'azienda.") : null}
            {kpi.provvisorie > 0 && ` ${t(kpi.provvisorie === 1 ? "{n} lavoro aperto è ancora provvisorio: mancano i costi da sostenere." : "{n} lavori aperti sono ancora provvisori: mancano i costi da sostenere.", { n: kpi.provvisorie })}`}
          </>}
          {...(kpi.inPerdita > 0 && healthFilter !== "perdita"
            ? { to: "?tab=marginalita&margine_stato=perdita", cta: t("Vedi solo quelli in perdita") }
            : kpi.inPerdita === 0 && kpi.aRischio > 0 && healthFilter !== "a_rischio"
              ? { to: "?tab=marginalita&margine_stato=a_rischio", cta: t("Vedi solo quelli a rischio") } : {})}
        />
      )}
      {previstiError && <p role="alert" className="text-xs text-orange-700 dark:text-orange-300">{t("Costi previsti non caricati: la stima a fine lavori usa solo l'avanzamento. Premi Aggiorna dati per riprovare.")}</p>}
      {materialiError && <p role="alert" className="text-xs text-orange-700 dark:text-orange-300">{t("Materiali da comprare non caricati: la stima a fine lavori è più prudente del vero. Premi Aggiorna dati per riprovare.")}</p>}
      <FasciaNumeri label={t("Riepilogo marginalità")} titolo={t("Marginalità della vista")} nota={t("Importi imponibili · percentuali ponderate sui ricavi")}
        destra={<span className="text-xs">{t("Target dopo struttura {percento}%", { percento: targetMarginPct.toLocaleString(intlCampo(), {maximumFractionDigits:1}) })}</span>}>
        <Dato nome={t("Contratto − costi")} icona={BarChart3}
            valore={error || kpi.reliableCount === 0 ? "—" : formatCurrency(kpi.totMargine)} inAttesa={isLoading}
            spiega={separati ?? t("{n} commesse calcolabili", { n: String(kpi.reliableCount ?? "") })} dettaglio={separati ?? t("{n} commesse calcolabili", { n: String(kpi.reliableCount ?? "") })}
            extra={!error && kpi.reliableCount > 0 && <span title={t("Contratto − costi")}>{kpi.avgMarginePerc.toLocaleString(intlCampo(), { maximumFractionDigits: 1 })}%</span>}
            info={t("Ricavi contrattuali meno costi diretti registrati, senza IVA. La percentuale è ponderata sui ricavi. Le commesse senza costi completi sono escluse; sulle commesse aperte il dato è provvisorio.")} />
        <Dato nome={t("Dopo struttura")} icona={HardHat}
            valore={error || kpi.structuredCount === 0 ? "—" : formatCurrency(kpi.adjustedMarginTotal)} inAttesa={isLoading || inArrivo}
            spiega={kpi.simulatedCount > 0
              ? t("Storico {n} · Stime escluse {s} ({valore} dopo struttura)", {n:String(kpi.structuredCount),s:String(kpi.simulatedCount),valore:formatCurrency(kpi.simulatedMargin)})
              : kpi.structuredCount === 0 ? (kpi.reliableCount === 0 ? t("margine non calcolabile") : t("struttura non disponibile")) : t("{n} commesse con quota di struttura", { n: String(kpi.structuredCount ?? "") })}
            extra={!error && kpi.structuredCount > 0 && <span title={t("Margine dopo struttura ponderato")}>{kpi.avgMargineNettoPerc.toLocaleString(intlCampo(), { maximumFractionDigits: 1 })}%</span>}
            info={t("Margine diretto meno quota di struttura stimata. Si usano soltanto le commesse con una quota calcolabile. La struttura e i mezzi stimati restano separati dal consuntivo contabile.")} />
        <Dato nome={t("Gap dal target")} icona={Target}
            valore={error || kpi.reliableCount === 0 ? "—" : formatCurrency(kpi.targetRecovery)} inAttesa={isLoading || inArrivo}
            spiega={t("da recuperare o compensare")} dettaglio={t("da recuperare o compensare")}
            info={t("Somma degli importi da recuperare per raggiungere il target dopo struttura sulle commesse della vista. È una distanza gestionale dal target, non un debito o un costo già sostenuto.")} />
        <Dato nome={t("Da controllare")} icona={ShieldAlert}
            valore={error ? "—" : String(kpi.riskCount)} inAttesa={isLoading || inArrivo}
            spiega={t("{n} con dati incompleti", { n: String(kpi.incompleteCount ?? "") })} dettaglio={t("{n} con dati incompleti", { n: String(kpi.incompleteCount ?? "") })}
            info={error ? t("Dati non caricati: premi Aggiorna dati per riprovare.") : `${marginControl.insight}${isFetchingAnomalies ? ` ${t("Aggiornamento anomalie in corso.")}` : ""}${anomaliesError ? ` ${t("Anomalie non caricate: premi Aggiorna dati per riprovare.")}` : ""}`} />
      </FasciaNumeri>

      {/* Barra comune delle schede (23/12/2026): filtri a sinistra, dettagli costi e colonne a destra. Le due
          percentuali non filtrano l'elenco: stanno con le ipotesi di calcolo, qui sotto. */}
      <BarraElenco label={t("Filtri")} classeFiltri="max-sm:flex-wrap"
        destra={!isMobile && <>
          <Button type="button" variant="outline" size="sm" className={cn(BOTTONE_SECONDARIO, "rounded-lg shadow-none", showCostColumns && "border-orange-200 bg-orange-50 text-[color:var(--blu)] dark:text-white")} aria-pressed={showCostColumns} onClick={() => setShowCostColumns(value => !value)}>{showCostColumns ? t("Nascondi dettagli costi") : t("Dettagli costi")}</Button>
          <SceltaColonne colonne={colonneMarginalita} compatto />
        </>}>
        <div className={cn(RICERCA_ELENCO, "max-sm:basis-full")}>
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            placeholder={t("Cerca ordine, cliente...")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-8 border-slate-200 pl-8 text-xs shadow-none"
          />
        </div>
        {/* Lo stato del margine sta in una tendina, come nelle altre pagine: niente pillole sopra la tabella (24/12/2026). */}
        <Select value={healthFilter} onValueChange={(stato) => filtra({ stato })}>
          <SelectTrigger aria-label={t("Stato del margine")} className={cn("h-8 w-auto shrink-0 gap-1 text-xs max-sm:flex-1", healthFilter !== "tutti" && "border-orange-200 bg-orange-50 text-[color:var(--blu)] dark:text-white")}><SelectValue /></SelectTrigger>
          <SelectContent>
            {[
              { key: "tutti", label: t("Tutti gli stati") },
              { key: "perdita", label: t("In perdita") },
              { key: "a_rischio", label: t("A rischio perdita") },
              { key: "sotto_target", label: t("Sotto target") },
              { key: "provvisorio", label: t("Provvisori") },
              { key: "da_monitorare", label: t("Da monitorare") },
              { key: "sano", label: t("Sani") },
              { key: "incompleto", label: t("Dati incompleti") },
            ].map((item) => <SelectItem key={item.key} value={item.key}>{item.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={annoFilter} onValueChange={(anno) => filtra({ anno })}>
          <SelectTrigger aria-label={t("Anno di creazione")} className="h-8 w-auto shrink-0 gap-1 text-xs max-sm:flex-1"><SelectValue /></SelectTrigger>
          <SelectContent>
            {anniDisponibili.map((anno) => <SelectItem key={anno} value={anno}>{anno === "tutti" ? t("Tutti gli anni") : anno}</SelectItem>)}
          </SelectContent>
        </Select>
      </BarraElenco>

      {/* Azioni e dettagli chiusi affiancati (25/11/2026): una riga invece di due; chi si apre prende tutta la larghezza. */}
      <div className="grid items-start gap-3 lg:grid-cols-2">
        <details className="group rounded-xl border bg-card lg:open:col-span-2">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm font-medium text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-orange-400">
            <span className="inline-flex items-center gap-2"><Lightbulb className="h-4 w-4 text-orange-600" />{t("Azioni operative")} <span className="rounded bg-orange-100 px-1.5 text-xs text-orange-800">{error || isLoading || inArrivo ? "—" : kpi.riskCount}</span></span>
            <span className="text-xs font-normal text-muted-foreground group-open:hidden">{t("Mostra priorità")}</span><span className="hidden text-xs font-normal text-muted-foreground group-open:inline">{t("Nascondi")}</span>
          </summary>
          <div className="grid gap-2 border-t p-3 lg:grid-cols-3">
            {!isLoading && !inArrivo && !error && <p className="text-xs text-muted-foreground lg:col-span-3">{marginControl.insight}</p>}
              {isLoading || inArrivo || error ? (
                <div className="rounded-xl border bg-card p-3 text-sm text-muted-foreground">
                  {isLoading || inArrivo ? t("Sto caricando le commesse...") : t("Dati non caricati: nessuna indicazione disponibile.")}
                </div>
              ) : filtered.length === 0 ? (
                <p className="rounded-xl border bg-card p-3 text-sm text-muted-foreground">{t("Nessuna azione disponibile: la vista non contiene commesse.")}</p>
              ) : marginControl.riskRows.length === 0 ? (
                <div className="rounded-xl border border-green-200 bg-green-50 p-3 text-sm text-green-800">
                  {t("Nessuna commessa sotto soglia nella vista corrente. Mantieni aggiornati acquisti e anomalie.")}
                </div>
              ) : (
                marginControl.riskRows.slice(0, 3).map(({ row, decision }) => (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => setDrillRow(row)}
                    className="w-full rounded-xl border bg-card p-2.5 text-left transition-all hover:-translate-y-0.5 hover:border-orange-200 hover:shadow-sm"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-foreground">
                          {row.order_code ? `#${row.order_code}` : t("Commessa")} · {row.cliente_nome || t("Cliente non indicato")}
                        </p>
                        <p className="mt-1 text-xs text-muted-foreground">{decision.detail}</p>
                      </div>
                      <Badge className="shrink-0 border border-allerta-200 bg-allerta-50 text-allerta-700">
                        {!hasReliableMargin(row) ? t("Da completare") : decision.recoveryAmount > 0 ? formatCurrency(decision.recoveryAmount) : decision.label}
                      </Badge>
                    </div>
                  </button>
                ))
              )}
          </div>
        </details>
        <details className="group rounded-xl border bg-card lg:open:col-span-2">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-2 text-sm font-medium text-foreground">
            <span>{t("Dettagli economici e ipotesi di calcolo")}</span>
            <span className="text-xs font-normal text-muted-foreground group-open:hidden">{t("Mostra")}</span>
            <span className="hidden text-xs font-normal text-muted-foreground group-open:inline">{t("Nascondi")}</span>
          </summary>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t px-4 pt-3">
        <div className="flex items-center gap-2">
          <label htmlFor="marginalita-overhead" className="text-xs text-muted-foreground whitespace-nowrap">{t("Struttura % se mancano dati")}</label>
          <Input
            type="number"
            min={0}
            max={100}
            step={1}
            id="marginalita-overhead"
            value={overheadPct ?? ""}
            placeholder="—"
            onChange={(e) => setOverheadPct(e.target.value === "" ? null : clampPercentage(Number(e.target.value)))}
            className="w-14 h-8 text-xs"
          />
          <Popover>
            <PopoverTrigger asChild>
              <button type="button" aria-label={t("Informazioni sulla quota di struttura")} className="shrink-0 text-muted-foreground"><Info className="h-3.5 w-3.5" /></button>
            </PopoverTrigger>
            <PopoverContent>
              <p className="text-xs max-w-[240px]">{t("Usato solo quando la ripartizione automatica non può essere calcolata, per esempio se manca la data di inizio commessa.")}</p>
            </PopoverContent>
          </Popover>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="marginalita-target" className="text-xs text-muted-foreground whitespace-nowrap">{t("Target dopo struttura %")}</label>
          <Input
            type="number"
            min={0}
            max={100}
            step={1}
            id="marginalita-target"
            value={targetMarginPct}
            onChange={(e) => setTargetMarginPct(clampPercentage(Number(e.target.value)))}
            className="w-14 h-8 text-xs"
          />
          <Popover>
            <PopoverTrigger asChild>
              <button type="button" aria-label={t("Informazioni sul target di margine")} className="shrink-0 text-muted-foreground"><Target className="h-3.5 w-3.5" /></button>
            </PopoverTrigger>
            <PopoverContent>
              <p className="text-xs max-w-[220px]">{t("Soglia minima dopo l'incidenza stimata della struttura, usata per calcolare il gap e ordinare le priorità operative.")}</p>
            </PopoverContent>
          </Popover>
        </div>
          </div>
          <div className="grid gap-4 p-4 text-sm sm:grid-cols-2 xl:grid-cols-4">
            <div>
              <p className="text-xs font-semibold uppercase text-muted-foreground">{t("Ricavi e consuntivo")}</p>
              <p className="mt-1 font-semibold">{formatCurrency(kpi.totPreventivo)} · {formatCurrency(kpi.totConsuntivo)}</p>
              <p className="text-xs text-muted-foreground">{t("preventivo totale · costi registrati")}</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase text-muted-foreground">{t("Materiali")}</p>
              <p className="mt-1 font-semibold">{formatCurrency(kpi.purchaseCost)}</p>
              <p className="text-xs text-muted-foreground">{t("acquisti e prelievi da scorta")}</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase text-sky-700">{t("Mezzi stimati")}</p>
              <p className="mt-1 font-semibold">{isLoadingVehicleEstimates || vehicleDataHidden || vehicleEstimatesError ? "—" : formatCurrency(kpi.vehicleEstimateTotal)}</p>
              <p className="text-xs text-muted-foreground">
                {vehicleEstimatesError ? t("dati non caricati: premi Aggiorna dati") : vehicleDataHidden
                  ? t("non visibili con i tuoi permessi")
                  : `${t("margine con i mezzi {importo} · {n} assegnazioni", { importo: formatCurrency(kpi.margineConMezzi), n: kpi.vehiclesUsed })}${kpi.vehiclesWithoutCost > 0 ? ` · ${t("{n} senza costo", { n: kpi.vehiclesWithoutCost })}` : ""}`}
              </p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase text-red-700">{t("Errori e anomalie")}</p>
              <p className="mt-1 font-semibold">{formatCurrency(kpi.errorCost)}</p>
              <p className="text-xs text-muted-foreground">{anomaliesError ? t("Anomalie non caricate") : `${t("{n} ancora da verificare", { n: String(kpi.openAnomalyCount ?? "") })}${kpi.openAnomalyCost > 0 ? ` · ${formatCurrency(kpi.openAnomalyCost)}` : ""}`}</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase text-blue-700">{t("Struttura mensile")}</p>
              <p className="mt-1 font-semibold">{structure.data ? formatCurrency(structure.data.monthlyStructure) : "—"}</p>
              <p className="text-xs text-muted-foreground">{t("costi fissi e personale d'ufficio")}</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase text-blue-700">{t("Quota per commessa")}</p>
              <p className="mt-1 font-semibold">{structure.data?.monthlyPerActiveOrder ? formatCurrency(structure.data.monthlyPerActiveOrder) : "—"}</p>
              <p className="text-xs text-muted-foreground">{structure.data?.activeOrders ?? "—"} {t("commesse attive")}</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase text-orange-700">{t("Da attribuire a un cantiere")}</p>
              <p className="mt-1 font-semibold">{structure.data ? formatCurrency(structure.data.daAttribuire.totale) : "\u2014"}</p>
              <p className="text-xs text-muted-foreground">{structure.data ? t("{n} costi di cantiere senza commessa: fuori dalla struttura e fuori da ogni commessa", { n: structure.data.daAttribuire.righe }) : t("subappalti, merci, ditte")}</p>
            </div>
            <div>
              <p className="text-xs font-semibold uppercase text-muted-foreground">{t("Gi\u00e0 contati altrove")}</p>
              <p className="mt-1 font-semibold">{structure.data ? formatCurrency(structure.data.giaContati.totale) : "\u2014"}</p>
              <p className="text-xs text-muted-foreground">{structure.data ? t("{n} costi tenuti fuori dalla struttura per non contarli due volte", { n: structure.data.giaContati.righe }) : t("stipendi, contributi, ordini d\u2019acquisto")}</p>
            </div>
            <div className="sm:col-span-2">
              <p className="text-xs font-semibold uppercase text-muted-foreground">{t("Metodo")}</p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {t("La struttura viene ripartita automaticamente nel tempo.")} {overheadPct === null ? t("Se mancano date o dati la quota non viene calcolata: puoi impostare una percentuale aziendale.") : t("Se mancano date o dati viene applicata la percentuale del {percento}%.", { percento: formatNumero(overheadPct) })} {t("Mezzi e struttura sono letture gestionali e non modificano il consuntivo contabile.")}
              </p>
            </div>
          </div>
        </details>
      </div>

      {!isLoading && !inArrivo && !error && <CompletaDatiMargine
        righe={filtered} avanzamenti={avanzamentoPerCommessa} oggi={structure.data?.today ?? new Date().toLocaleDateString("en-CA")}
        senzaPercentuale={!!righeLette && !marginSettingsError && marginSettings !== undefined && configuredOverheadPct == null}
        senzaObiettivo={!!righeLette && !marginSettingsError && marginSettings !== undefined && configuredTargetMarginPct == null}
      />}

      {/* ── Performance per Sede ───────────────────────────── */}
      {sediError && <p role="alert" className="text-sm text-orange-800">{t("Analisi delle sedi non caricata. Premi Aggiorna dati per riprovare.")}</p>}
      {piuSedi && (
        <section className="space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <h2 className="text-lg font-semibold text-eic-navy">{t("Performance per Sede")}</h2>
            <SedeFilterBar />
          </div>
          {sedePerCommessaError ? <p role="alert" className="text-sm text-orange-800">{t("Dati delle sedi non caricati. Premi Aggiorna dati per riprovare.")}</p> : sediVisibili.length === 0 && <p className="text-sm text-muted-foreground">{t("Nessuna sede con commesse calcolabili corrisponde ai filtri. Modifica i filtri delle sedi.")}</p>}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {sediVisibili.map((sede) => (
              <SedeMargineCard
                key={sede.sede_id}
                sede={sede}
              />
            ))}
          </div>
        </section>
      )}

      {sedeScelta && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-4 py-2 text-sm">
          <p role="status">
            {sedePerCommessaError ? t("Elenco non filtrato: le sedi delle commesse non si sono caricate.")
              : !sedePerCommessa ? t("Filtro per sede in corso…")
              : t("Solo le commesse della sede «{sede}».", { sede: sediData?.sedi?.find((x) => x.sede_id === sedeScelta)?.nome ?? "—" })}
          </p>
          <Button variant="outline" size="sm" onClick={() => setParametri((prima) => { const dopo = new URLSearchParams(prima); dopo.delete("sede"); return dopo; }, { replace: true })}>
            {t("Mostra tutte le sedi")}
          </Button>
        </div>
      )}

      {hasMoreRows && (
        <div className="rounded-lg border bg-card px-4 py-3 text-sm text-foreground">
          {t("Vista limitata alle prime {n} commesse: potrebbero esserci altre commesse. Ricerca, filtri e CSV riguardano solo queste commesse caricate.", { n: rows.length.toLocaleString(intlCampo()) })}
        </div>
      )}

      {isMobile && <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <p role="status">{t(filtered.length === 1 ? "{n} commessa visualizzata su {totale} caricate" : "{n} commesse visualizzate su {totale} caricate", { n: filtered.length, totale: rows.length })}</p>
        <div className="flex flex-wrap items-center gap-2">
          {(search || annoFilter !== "tutti" || healthFilter !== "tutti") && <Button variant="ghost" size="sm" onClick={() => {setSearch(""); filtra({ anno: "tutti", stato: "tutti", cerca: "" });}}>{t("Azzera filtri")}</Button>}
          {(overheadPctOverride !== null || targetMarginPctOverride !== null) && <>
            <span>{t("Simulazione locale: le impostazioni aziendali sono invariate.")}</span>
            <Button variant="outline" size="sm" onClick={() => {setOverheadPct(null); setTargetMarginPct(null);}}>{t("Ripristina valori aziendali")}</Button>
          </>}
        </div>
      </div>}

      {/* ── Tabella Desktop ────────────────────────────────── */}
      <Card className="hidden md:block">
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0 px-3 py-1.5">
          <CardTitle className="text-base flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-primary" />
            {t("Dettaglio per cantiere")}
            {filtered.length !== rows.length && (
              <Badge variant="secondary" className="text-xs">{filtered.length} / {rows.length}</Badge>
            )}
          </CardTitle>
          {/* Conteggio e azzera nella testata della tabella (25/11/2026): era una riga a sé sopra la tabella. */}
          {!isMobile && <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <p role="status">{t(filtered.length === 1 ? "{n} commessa visualizzata su {totale} caricate" : "{n} commesse visualizzate su {totale} caricate", { n: filtered.length, totale: rows.length })}</p>
            {(search || annoFilter !== "tutti" || healthFilter !== "tutti") && <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={() => {setSearch(""); filtra({ anno: "tutti", stato: "tutti", cerca: "" });}}>{t("Azzera filtri")}</Button>}
            {(overheadPctOverride !== null || targetMarginPctOverride !== null) && <>
              <span>{t("Simulazione locale: le impostazioni aziendali sono invariate.")}</span>
              <Button variant="outline" size="sm" className="h-7 px-2 text-xs" onClick={() => {setOverheadPct(null); setTargetMarginPct(null);}}>{t("Ripristina valori aziendali")}</Button>
            </>}
          </div>}
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">{t("Diretto: ricavi − costi")}</span>
            <span className="inline-flex items-center gap-1.5">{t("Dopo struttura: diretto − quota stimata")}</span>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-4 space-y-3">
              {[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-12 w-full" />)}
            </div>
          ) : error ? (
            <div className="flex flex-col items-center gap-3 p-6 text-center">
              <p className="text-sm text-destructive">{t("Errore nel caricamento dati.")}</p>
              <Button variant="outline" size="sm" onClick={() => refetch()}>
                {t("Riprova")}
              </Button>
            </div>
          ) : filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 gap-3 text-center">
              <HardHat className="h-12 w-12 text-muted-foreground/40" aria-hidden="true" />
              <div>
                <p className="text-sm font-medium text-foreground">{t("Nessun cantiere trovato")}</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {rows.length === 0
                    ? t("I dati di marginalità appariranno qui una volta creati gli ordini.")
                    : t("Prova a modificare i filtri di ricerca.")}
                </p>
              </div>
              {rows.length === 0 && (
                <Link to="/azienda/ordini/nuovo" className="text-xs font-medium text-primary hover:underline flex items-center gap-1">
                  <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("Crea il primo ordine")}
                </Link>
              )}
            </div>
          ) : (
            <Table aria-label={t("Marginalità per commessa, importi IVA esclusa")} wrapperClassName="max-h-[65vh]" className="text-xs [&_td]:px-2.5 [&_td]:py-2 [&_th]:h-10 [&_th]:px-2.5">
              <TableHeader className="sticky top-0 z-20 bg-muted shadow-sm">
                <TableRow>
                  {inOrdineMarginalita({
                    ordine: <SortableTableHead active={sort.key === "order"} direction={sort.direction} onClick={() => handleSort("order")}>{t("Ordine")}</SortableTableHead>,
                    descrizione: <TableHead>{t("Descrizione")}</TableHead>,
                    avanzamento: <TableHead className="text-right">{t("Avanzamento")}</TableHead>,
                    fineLavori: <TableHead className="text-right">{t("Margine a fine lavori")}</TableHead>,
                    maturato: <TableHead className="text-right">{t("Maturato − costi")}</TableHead>,
                    mezzi: <TableHead className="text-right">{t("Con i mezzi")}</TableHead>,
                    dopoStrutturaPerc: <TableHead className="text-right">{t("Dopo struttura %")}</TableHead>,
                    cliente: <SortableTableHead active={sort.key === "cliente"} direction={sort.direction} onClick={() => handleSort("cliente")}>{t("Cliente")}</SortableTableHead>,
                    stato: <SortableTableHead active={sort.key === "stato"} direction={sort.direction} onClick={() => handleSort("stato")}>{t("Stato")}</SortableTableHead>,
                    ricavi: <SortableTableHead className="text-right" align="right" active={sort.key === "preventivo"} direction={sort.direction} onClick={() => handleSort("preventivo")}>{t("Ricavi")}</SortableTableHead>,
                    costi: <SortableTableHead className="text-right" align="right" active={sort.key === "consuntivo"} direction={sort.direction} onClick={() => handleSort("consuntivo")}>{t("Costi diretti")}</SortableTableHead>,
                    margine: <SortableTableHead className="text-right" align="right" active={sort.key === "margine"} direction={sort.direction} onClick={() => handleSort("margine")}>{t("Contratto − costi €")}</SortableTableHead>,
                    marginePerc: <SortableTableHead className="text-center" align="center" active={sort.key === "marginePerc"} direction={sort.direction} onClick={() => handleSort("marginePerc")}>{t("Contratto − costi %")}</SortableTableHead>,
                    struttura: <SortableTableHead className="text-right" align="right" active={sort.key === "overhead"} direction={sort.direction} onClick={() => handleSort("overhead")}>{t("Struttura stimata")}</SortableTableHead>,
                    dopoStruttura: <SortableTableHead className="text-right" align="right" active={sort.key === "margineNetto"} direction={sort.direction} onClick={() => handleSort("margineNetto")}>{t("Dopo struttura")}</SortableTableHead>,
                    materiali: <SortableTableHead className="text-right" align="right" active={sort.key === "acquisti"} direction={sort.direction} onClick={() => handleSort("acquisti")}>{t("Materiali")}</SortableTableHead>,
                    errori: <SortableTableHead className="text-right" align="right" active={sort.key === "errori"} direction={sort.direction} onClick={() => handleSort("errori")}>{t("Errori")}</SortableTableHead>,
                  })}
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((row) => {
                  const preventivoTotale = safeNumber(row.preventivo_totale);
                  const consuntivo = safeNumber(row.consuntivo);
                  const margine = safeNumber(row.margine);
                  const marginePerc = safeNumber(row.margine_perc);
                  const costoAcquisti = safeNumber(row.costo_acquisti);
                  const costoMagazzino = safeNumber(row.costo_materiali_magazzino);
                  const costoErrori = safeNumber(row.costo_errori);
                  const { adjusted, fascia, fineLavoriPct } = statoMargine(row);
                  const neutro = fascia === "provvisorio" || fascia === "a_rischio";
                  const margineNetto = adjusted.adjustedMarginPct;
                  const margineNettoAbs = adjusted.adjustedMargin;
                  const overheadAllocato = adjusted.structureAmount;
                  const decision = getMarginDecision(row, t);
                  const anomaly = getOrderAnomalySummary(row.id);
                  const reliable = hasReliableMargin(row);
                  const cdg = avanzamentoPerCommessa.get(row.id);
                  // Su un lavoro chiuso la percentuale delle fasi non dice niente: si mostra solo sugli aperti.
                  const aperta = cdg && (!cdg.work_state || cdg.work_state === "open") ? cdg : null;
                  const sulFatto = reliable && (!cdg?.work_state || cdg.work_state === "open")
                    ? maturatoMenoCosti({ contratto: preventivoTotale, costi: consuntivo, avanzamentoPct: cdg == null ? null : cdg.pct_avanzamento * 100 }) : null;
                  return (
                    <TableRow
                      key={row.id}
                      className="group cursor-pointer transition-colors hover:bg-muted/50"
                      onClick={() => setDrillRow(row)}
                    >
                      {inOrdineMarginalita({
                        ordine: (
                      <TableCell>
                        <div className="flex items-center gap-1 font-medium text-primary">
                          <button type="button" className="text-left hover:underline focus-visible:underline" aria-label={t("Dettaglio margine {commessa}", { commessa: String(row.order_code ?? row.description ?? "") })} onClick={(event) => { event.stopPropagation(); setDrillRow(row); }}>{row.order_code ? `#${row.order_code}` : "–"}</button>
                          <ArrowUpRight className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-opacity" />
                        </div>
                      </TableCell>
                        ),
                        descrizione: (
                      <TableCell><span title={row.description || undefined} className="block max-w-[260px] truncate text-muted-foreground">{row.description || "–"}</span></TableCell>
                        ),
                        avanzamento: (
                      <TableCell className="text-right tabular-nums text-muted-foreground" title={notaAvanzamento(cdg) ?? undefined}>{inArrivo ? "…" : !aperta ? "—" : `${Math.round(aperta.pct_avanzamento * 100)}%`}</TableCell>
                        ),
                        fineLavori: (
                      <TableCell className={cn("text-right tabular-nums", fineLavoriPct !== null && fineLavoriPct < 0 ? "text-red-700" : "text-muted-foreground")}>{inArrivo ? "…" : fineLavoriPct !== null ? `${fineLavoriPct.toLocaleString(intlCampo(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%` : "—"}</TableCell>
                        ),
                        cliente: (
                      <TableCell><span title={row.cliente_nome || undefined} className="block max-w-[200px] truncate text-muted-foreground">{row.cliente_nome || "–"}</span></TableCell>
                        ),
                        stato: (
                      <TableCell>
                        <div title={inArrivo ? undefined : [decision.detail, notaAvanzamento(avanzamentoPerCommessa.get(row.id))].filter(Boolean).join(" · ")} className="flex items-center gap-1.5 [&_.inline-flex]:text-[10px]">
                          {inArrivo ? <Skeleton className="h-5 w-20" /> : <MarginHealthBadge fascia={fascia} />}
                          {!inArrivo && reliable && marginePerc > 0 && margineNetto < 0 && <span className="whitespace-nowrap text-[11px] text-muted-foreground">{t("{percento}% dopo struttura", { percento: margineNetto.toLocaleString(intlCampo(), { maximumFractionDigits: 0 }) })}</span>}
                          {anomaly?.openCount ? <span className="text-[11px] text-orange-700">{t("{n} anomalie aperte", { n: String(anomaly.openCount ?? "") })}{anomaly.openTotal > 0 && ` · ${formatCurrency(anomaly.openTotal)}`}</span> : null}
                          {oreSenzaCosto?.get(row.id) ? <span className="whitespace-nowrap text-[11px] text-orange-700">{t("{n} ore senza costo", { n: formatNumero(oreSenzaCosto.get(row.id)) })}</span> : null}
                        </div>
                      </TableCell>
                        ),
                        ricavi: (
                      <TableCell className="whitespace-nowrap text-right font-medium tabular-nums">{formatCurrency(preventivoTotale)}</TableCell>
                        ),
                        costi: (
                      <TableCell className="whitespace-nowrap text-right tabular-nums">{formatCurrency(consuntivo)}</TableCell>
                        ),
                        margine: (
                      <TableCell className={cn("text-right font-semibold tabular-nums whitespace-nowrap", neutro && marginePerc >= 10 ? "text-foreground" : MargineColorClass(marginePerc))}>
                        {reliable ? formatCurrency(margine) : "—"}
                      </TableCell>
                        ),
                        maturato: (
                      <TableCell className={cn("text-right tabular-nums", sulFatto != null && sulFatto < 0 ? "text-red-700" : "text-muted-foreground")}
                        title={sulFatto != null ? t("Stima: contratto × avanzamento ({n}%) meno i costi registrati. Con i SAL vale la scheda della commessa.", { n: String(Math.round((cdg?.pct_avanzamento ?? 0) * 100)) }) : undefined}>
                        {inArrivo ? "…" : sulFatto != null ? formatCurrency(sulFatto) : "—"}
                      </TableCell>
                        ),
                        mezzi: (
                      <TableCell className="text-right tabular-nums text-muted-foreground">
                        {reliable && quotaMezzi(row.id) > 0 ? formatCurrency(margine - quotaMezzi(row.id)) : "—"}
                      </TableCell>
                        ),
                        marginePerc: (
                      <TableCell className="text-center">
                        {reliable ? <MargineBadge perc={marginePerc} neutro={neutro} /> : <span className="text-muted-foreground">—</span>}
                      </TableCell>
                        ),
                        struttura: (
                      <TableCell className="text-right tabular-nums text-muted-foreground">
                        {inArrivo ? "…" : adjusted.source === "none" ? (
                          <span title={t("Mancano le date della commessa o i costi di struttura")}>—</span>
                        ) : (
                          <>
                            <span title={adjusted.source === "automatic"
                              ? t("{mesi} mesi × quota mensile automatica", { mesi: formatNumero(adjusted.months) })
                              : t("Percentuale aziendale del {percento}% sul ricavo", { percento: formatNumero(adjusted.structurePct) })}>
                              {formatCurrency(overheadAllocato)}
                            </span>
                            <span className="ml-1.5 text-[10px] text-muted-foreground">
                              {adjusted.source === "automatic" ? t("auto") : t("% azienda")}
                            </span>
                          </>
                        )}
                      </TableCell>
                        ),
                        dopoStruttura: (
                      <TableCell className={cn("text-right font-semibold tabular-nums whitespace-nowrap", neutro && margineNetto >= 10 ? "text-foreground" : MargineColorClass(margineNetto))}>
                        {inArrivo ? "…" : reliable && adjusted.source !== "none" ? formatCurrency(margineNettoAbs) : "—"}
                      </TableCell>
                        ),
                        dopoStrutturaPerc: (
                      <TableCell className={cn("text-right tabular-nums", neutro && margineNetto >= 10 ? "text-foreground" : MargineColorClass(margineNetto))}>
                        {inArrivo ? "…" : reliable && adjusted.source !== "none" ? `${margineNetto.toLocaleString(intlCampo(), { maximumFractionDigits: 1 })}%` : "—"}
                      </TableCell>
                        ),
                        materiali: (
                      <TableCell className="text-right text-sm text-muted-foreground">
                        {costoAcquisti + costoMagazzino > 0 ? (
                          <span title={t("{acquisti} ODA · {scorta} scorta", { acquisti: formatCurrency(costoAcquisti), scorta: formatCurrency(costoMagazzino) })}>
                            {formatCurrency(costoAcquisti + costoMagazzino)}
                          </span>
                        ) : "–"}
                      </TableCell>
                        ),
                        errori: (
                      <TableCell className="text-right text-sm">
                        {costoErrori > 0 ? (
                          <span className="text-red-600">{formatCurrency(costoErrori)}</span>
                        ) : (
                          <span className="text-muted-foreground">–</span>
                        )}
                      </TableCell>
                        ),
                      })}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* ── Card Mobile ────────────────────────────────────── */}
      <div className="md:hidden space-y-3">
        {isLoading ? (
          [1, 2, 3].map((i) => <Skeleton key={i} className="h-28 w-full" />)
        ) : error ? (
          <div className="flex flex-col items-center gap-3 py-8 text-center">
            <p className="text-sm text-destructive">{t("Errore nel caricamento dati.")}</p>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              {t("Riprova")}
            </Button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 gap-3 text-center">
            <HardHat className="h-10 w-10 text-muted-foreground/40" aria-hidden="true" />
            <p className="text-sm text-muted-foreground">
              {rows.length === 0 ? t("Crea il primo ordine per vedere i dati di marginalità.") : t("Nessun cantiere corrisponde ai filtri.")}
            </p>
          </div>
        ) : (
          // Da telefono la riga è quella di tutti gli elenchi: si tocca e si apre il dettaglio dei costi, col collegamento alla commessa.
          <ElencoTelefono etichetta={t("Commesse")}>
            {filtered.map((row) => {
              const marginePerc = safeNumber(row.margine_perc);
              const { adjusted, fascia } = statoMargine(row);
              const neutro = fascia === "provvisorio" || fascia === "a_rischio";
              const reliable = hasReliableMargin(row);
              const conStruttura = reliable && adjusted.source !== "none";
              return (
                <RigaElenco key={row.id} onApri={() => setDrillRow(row)} etichetta={t("Dettaglio costi {commessa}", { commessa: String(row.order_code ?? "") })}
                  titolo={row.description || (row.order_code ? `#${row.order_code}` : "–")}
                  nota={note(row.order_code && `#${row.order_code}`, reliable ? `${formatCurrency(safeNumber(row.margine))} ${t("Contratto − costi")}` : `${t("Contratto − costi")} —`, oreSenzaCosto?.get(row.id) ? t("{n} ore senza costo", { n: formatNumero(oreSenzaCosto.get(row.id)) }) : null)}
                  // L'importo prima dell'etichetta: se accanto allo stato manca posto si taglia la parola, non la cifra.
                  altraNota={<>{t("Dopo struttura stimata")} <span className={conStruttura && !(neutro && adjusted.adjustedMarginPct >= 10) ? MargineColorClass(adjusted.adjustedMarginPct) : undefined}>{inArrivo ? "…" : conStruttura ? formatCurrency(adjusted.adjustedMargin) : "—"}</span></>}
                  valore={reliable ? <MargineBadge perc={marginePerc} neutro={neutro} /> : undefined}
                  stato={inArrivo ? <Skeleton className="h-5 w-20" /> : <StatoRiga tono={STATO_MARGINE[fascia].tono}>{t(STATO_MARGINE[fascia].nome)}</StatoRiga>} />
              );
            })}
          </ElencoTelefono>
        )}
      </div>

      {/* Drill-down sheet */}
      <MargineVociDetail
        open={!!drillRow}
        onClose={() => setDrillRow(null)}
        row={rows.find((row) => row.id === drillRow?.id) ?? null}
        structureImpact={dettaglio?.adjusted}
        targetMarginPct={targetMarginPct}
        stato={dettaglio ? { fascia: dettaglio.fascia, fineLavoriPct: dettaglio.fineLavoriPct } : undefined}
      />
    </div>
  );
}
