import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { escapeCsvCell } from "@/lib/csvExport";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { Receipt, Download, Search } from "lucide-react";
import { formatCurrency } from "@/lib/formatters";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { BarraElenco, RICERCA_ELENCO } from "@/components/orders/BarraElenco";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { PagineScheda, Riquadro, SchedaInAttesa, TabellaScheda } from "./Riquadro";

/**
 * Storico unificato transazioni crediti per una singola azienda.
 *
 * Sorgente: view `credit_transactions_unified` (migration 20260417000008).
 * Unifica ai_credit_transactions + email_credits_log + whatsapp_credits_log +
 * render ledger/logs in un unico stream con schema normalizzato
 * (credit_type, direction, amount, balance_before/after, ...).
 *
 * Pensato per embed nella tab Abbonamento della pagina dettaglio azienda
 * del SuperAdmin. Paginazione server-side, filtro per tipo wallet.
 */

type CreditType = "all" | "ai" | "email" | "whatsapp" | "render" | "sms";

interface UnifiedRow {
  id: string;
  credit_type: "ai" | "email" | "whatsapp" | "render" | "sms";
  company_id: string;
  direction: "in" | "out";
  amount: number;
  balance_before: number | null;
  balance_after: number | null;
  type: string;
  description: string | null;
  reference_id: string | null;
  reference_kind: string | null;
  created_at: string;
}

const PAGE_SIZE = 25;

const TYPE_LABELS: Record<CreditType, string> = {
  all: "Tutti",
  ai: "AI Agents",
  email: "Email",
  whatsapp: "WhatsApp",
  render: "Render AI",
  sms: "SMS",
};

interface Props {
  companyId: string;
}

/**
 * Range temporali predefiniti (i custom usano dateFrom/dateTo).
 * 7d/30d/90d/all coprono i casi standard, custom range fornisce flessibilità.
 */
type DateRange = "7d" | "30d" | "90d" | "all" | "custom";

function rangeToCutoff(r: DateRange): string | null {
  if (r === "all" || r === "custom") return null;
  const days = r === "7d" ? 7 : r === "30d" ? 30 : 90;
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString();
}

/**
 * KPI aggregati delle transazioni nel periodo (TUTTE, non solo la pagina corrente).
 * Hook separato così il KPI strip non re-fetcha quando cambia solo la pagina.
 */
function useKPIs(
  companyId: string,
  type: CreditType,
  dateRange: DateRange,
  customFrom: string,
  customTo: string,
) {
  return useQuery({
    queryKey: [
      "admin-credit-transactions-kpi",
      companyId,
      type,
      dateRange,
      customFrom,
      customTo,
    ],
    queryFn: async () => {
      let q = supabase
        .from("credit_transactions_unified")
        .select("credit_type, direction, amount")
        .eq("company_id", companyId)
        .limit(10_000); // Safety cap — niente paginazione, è solo per le KPI

      if (type !== "all") q = q.eq("credit_type", type);

      if (dateRange === "custom") {
        if (customFrom) q = q.gte("created_at", `${customFrom}T00:00:00.000Z`);
        if (customTo) q = q.lte("created_at", `${customTo}T23:59:59.999Z`);
      } else {
        const cutoff = rangeToCutoff(dateRange);
        if (cutoff) q = q.gte("created_at", cutoff);
      }

      const { data, error } = await q;
      if (error) throw error;

      let totalIn = 0;
      let totalOut = 0;
      let countIn = 0;
      let countOut = 0;
      // Render e SMS sono wallet a UNITÀ (non EUR): esclusi dalla somma in euro
      for (const row of (data ?? []) as Array<
        Pick<UnifiedRow, "direction" | "amount" | "credit_type">
      >) {
        if (row.credit_type === "render") continue;
        if (row.direction === "in") {
          totalIn += row.amount;
          countIn++;
        } else {
          totalOut += row.amount;
          countOut++;
        }
      }

      return {
        totalIn,
        totalOut,
        net: totalIn - totalOut,
        countIn,
        countOut,
        totalRows: data?.length ?? 0,
      };
    },
    enabled: !!companyId,
    staleTime: 30 * 1000,
  });
}

export function CreditTransactionsTable({ companyId }: Props) {
  const [type, setType] = useState<CreditType>("all");
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState("");
  const [dateRange, setDateRange] = useState<DateRange>("30d");
  const [customFrom, setCustomFrom] = useState("");
  const [customTo, setCustomTo] = useState("");

  // FIX: prima `count: "exact"` su ogni page change faceva COUNT(*) full-scan.
  // Ora exact solo sulla prima pagina (per il totale UI), "planned" sulle altre.
  const { data, isLoading } = useQuery({
    queryKey: [
      "admin-credit-transactions-unified",
      companyId,
      type,
      page,
      dateRange,
      customFrom,
      customTo,
    ],
    queryFn: async () => {
      let q = supabase
        .from("credit_transactions_unified")
        .select("*", { count: page === 0 ? "exact" : "planned" })
        .eq("company_id", companyId)
        .order("created_at", { ascending: false })
        .range(page * PAGE_SIZE, (page + 1) * PAGE_SIZE - 1);

      if (type !== "all") q = q.eq("credit_type", type);

      if (dateRange === "custom") {
        if (customFrom) q = q.gte("created_at", `${customFrom}T00:00:00.000Z`);
        if (customTo) q = q.lte("created_at", `${customTo}T23:59:59.999Z`);
      } else {
        const cutoff = rangeToCutoff(dateRange);
        if (cutoff) q = q.gte("created_at", cutoff);
      }

      const { data, error, count } = await q;
      if (error) throw error;
      return {
        rows: (data ?? []) as unknown as UnifiedRow[],
        total: count ?? 0,
      };
    },
    enabled: !!companyId,
    staleTime: 30 * 1000,
  });

  const kpis = useKPIs(companyId, type, dateRange, customFrom, customTo);

  // FIX react-hooks/exhaustive-deps: il warning era causato da `allRows` definito
  // fuori dal useMemo come fallback `?? []`. Ogni render creava un nuovo array
  // vuoto → useMemo invalidato. Ora il fallback è dentro useMemo, dependency
  // diretta su `data?.rows` (riferimento stabile finché TanStack Query non
  // aggiorna i dati).
  const rows = useMemo(() => {
    const allRows = data?.rows ?? [];
    const q = search.trim().toLowerCase();
    if (!q) return allRows;
    return allRows.filter(
      (r) =>
        (r.description ?? "").toLowerCase().includes(q) ||
        (r.type ?? "").toLowerCase().includes(q),
    );
  }, [data?.rows, search]);

  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  // CSV export — esporta TUTTE le transazioni nel range corrente (non solo la pagina)
  const [exporting, setExporting] = useState(false);
  const handleExportCsv = async () => {
    if (!companyId) return;
    setExporting(true);
    const loadingToast = toast.loading("Preparazione export CSV...");
    try {
      let q = supabase
        .from("credit_transactions_unified")
        .select("*")
        .eq("company_id", companyId)
        .order("created_at", { ascending: false })
        .limit(10_000);

      if (type !== "all") q = q.eq("credit_type", type);
      if (dateRange === "custom") {
        if (customFrom) q = q.gte("created_at", `${customFrom}T00:00:00.000Z`);
        if (customTo) q = q.lte("created_at", `${customTo}T23:59:59.999Z`);
      } else {
        const cutoff = rangeToCutoff(dateRange);
        if (cutoff) q = q.gte("created_at", cutoff);
      }

      const { data: allData, error } = await q;
      if (error) throw error;
      const rows = (allData ?? []) as unknown as UnifiedRow[];
      if (rows.length === 0) {
        toast.dismiss(loadingToast);
        toast.warning("Nessuna transazione da esportare");
        return;
      }

      const escape = (v: string | number | null | undefined) =>
        escapeCsvCell(v, ",");

      const headers = [
        "Data",
        "Wallet",
        "Direzione",
        "Tipo movimento",
        "Importo",
        "Saldo prima",
        "Saldo dopo",
        "Descrizione",
        "Riferimento",
      ];
      const csvRows = rows.map((r) =>
        [
          escape(format(new Date(r.created_at), "yyyy-MM-dd HH:mm:ss")),
          escape(r.credit_type),
          escape(r.direction === "in" ? "ENTRATA" : "USCITA"),
          escape(r.type),
          escape(r.direction === "out" ? -r.amount : r.amount),
          escape(r.balance_before ?? ""),
          escape(r.balance_after ?? ""),
          escape(r.description ?? ""),
          escape(
            r.reference_kind
              ? `${r.reference_kind}:${r.reference_id ?? ""}`
              : "",
          ),
        ].join(","),
      );
      const csv = [headers.join(","), ...csvRows].join("\r\n");
      const blob = new Blob(["\uFEFF" + csv], {
        type: "text/csv;charset=utf-8;",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `transazioni-crediti-${companyId.slice(0, 8)}-${format(new Date(), "yyyy-MM-dd")}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast.dismiss(loadingToast);
      toast.success(`Esportate ${rows.length} transazioni`);
    } catch (e: unknown) {
      toast.dismiss(loadingToast);
      const msg = e instanceof Error ? e.message : "Errore export";
      toast.error("Errore export CSV", { description: msg });
    } finally {
      setExporting(false);
    }
  };

  const k = kpis.data;

  // Render si conta in crediti interi, non in euro.
  const valore = (r: UnifiedRow, n: number) => (r.credit_type === "render" ? String(n) : formatCurrency(n));
  const quando = (r: UnifiedRow) => format(new Date(r.created_at), "dd/MM/yy HH:mm", { locale: it });
  const importo = (r: UnifiedRow) => (
    <span className={r.direction === "out" ? "text-destructive" : "text-emerald-700 dark:text-emerald-400"}>{r.direction === "out" ? "-" : "+"}{valore(r, r.amount)}</span>
  );
  const saldo = (r: UnifiedRow) => (r.balance_after != null ? valore(r, r.balance_after) : "—");

  return (
    <section id="storico-crediti" aria-label="Storico transazioni crediti" className="scroll-mt-32 space-y-3">
      {!kpis.isLoading && k && (
        <NumeriPagina titolo="Movimenti nel periodo" icona={Receipt} numeri={[
          { nome: "Entrate", valore: formatCurrency(k.totalIn), dettaglio: `${k.countIn} movimenti` },
          { nome: "Uscite", valore: formatCurrency(k.totalOut), dettaglio: `${k.countOut} movimenti` },
          { nome: "Saldo netto", valore: `${k.net > 0 ? "+" : ""}${formatCurrency(k.net)}`, tono: k.net < 0 ? "critico" : "neutro", dettaglio: "solo wallet EUR", spiega: "I totali monetari escludono i crediti Render" },
          { nome: "Totale", valore: (k.totalRows ?? 0).toLocaleString("it-IT"), dettaglio: "transazioni nel periodo" },
        ]} />
      )}
      <BarraElenco label="Filtri transazioni" destra={
        <Button variant="outline" size="sm" className={cn(BOTTONE_SECONDARIO, "max-sm:hidden")} onClick={handleExportCsv} disabled={exporting || total === 0}>
          <Download />{exporting ? "Export..." : "CSV"}
        </Button>
      }>
        <div className={RICERCA_ELENCO}>
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Cerca nelle transazioni" placeholder="Cerca descrizione o tipo..." value={search} onChange={(e) => setSearch(e.target.value)} className="h-8 pl-8 text-xs" />
        </div>
        <Select value={type} onValueChange={(v) => { setType(v as CreditType); setPage(0); }}>
          <SelectTrigger aria-label="Wallet" className="h-8 w-32 shrink-0 text-xs max-sm:w-28"><SelectValue /></SelectTrigger>
          <SelectContent>
            {(Object.keys(TYPE_LABELS) as CreditType[]).map((t) => <SelectItem key={t} value={t}>{TYPE_LABELS[t]}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={dateRange} onValueChange={(v) => { setDateRange(v as DateRange); setPage(0); }}>
          <SelectTrigger aria-label="Periodo" className="h-8 w-36 shrink-0 text-xs max-sm:w-32"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="7d">Ultimi 7 giorni</SelectItem>
            <SelectItem value="30d">Ultimi 30 giorni</SelectItem>
            <SelectItem value="90d">Ultimi 90 giorni</SelectItem>
            <SelectItem value="all">Tutto lo storico</SelectItem>
            <SelectItem value="custom">Personalizzato</SelectItem>
          </SelectContent>
        </Select>
        {dateRange === "custom" && (
          <div className="flex items-center gap-1">
            <Input aria-label="Dal" type="date" value={customFrom} onChange={(e) => { setCustomFrom(e.target.value); setPage(0); }} className="h-8 w-32 text-xs" max={customTo || undefined} />
            <span className="text-xs text-muted-foreground">→</span>
            <Input aria-label="Al" type="date" value={customTo} onChange={(e) => { setCustomTo(e.target.value); setPage(0); }} className="h-8 w-32 text-xs" min={customFrom || undefined} />
          </div>
        )}
      </BarraElenco>
      <Riquadro titolo="Storico Transazioni Crediti" nota="Render in crediti, gli altri in euro">
        {isLoading ? <SchedaInAttesa /> : rows.length === 0 ? (
          <p className="p-3 text-sm text-muted-foreground">
            {search
              ? `Nessuna transazione corrisponde a "${search}"`
              : `Nessuna transazione crediti${type !== "all" ? ` per ${TYPE_LABELS[type]}` : ""} nel periodo selezionato`}
          </p>
        ) : (
          <>
            <TabellaScheda
              nome="Transazioni crediti"
              righe={rows}
              chiave={(r) => `${r.credit_type}-${r.id}`}
              colonne={[
                { nome: "Data", cella: quando, classe: "text-muted-foreground tabular-nums" },
                { nome: "Wallet", cella: (r) => TYPE_LABELS[r.credit_type] },
                { nome: "Tipo", cella: (r) => r.type },
                { nome: "Importo", cella: importo, destra: true, classe: "font-medium" },
                { nome: "Saldo dopo", cella: saldo, destra: true, classe: "text-muted-foreground" },
                { nome: "Descrizione", cella: (r) => r.description || "—", title: (r) => r.description ?? undefined, classe: "max-w-[14rem] truncate xl:max-w-[32rem]" },
              ]}
              telefono={(r) => (
                <>
                  <p className="flex justify-between gap-2 font-medium"><span className="min-w-0 truncate">{TYPE_LABELS[r.credit_type]} · {r.type}</span><span className="shrink-0 tabular-nums">{importo(r)}</span></p>
                  <p className="text-xs text-muted-foreground">{quando(r)} · saldo dopo {saldo(r)}{r.description && ` · ${r.description}`}</p>
                </>
              )}
            />
            <PagineScheda testo={search ? `${rows.length} di ${total} (filtrate)` : `${total} transazioni`} pagina={page} pagine={totalPages} onCambia={setPage} />
          </>
        )}
      </Riquadro>
    </section>
  );
}
