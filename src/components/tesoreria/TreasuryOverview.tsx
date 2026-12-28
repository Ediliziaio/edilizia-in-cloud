import { RiquadriControllo } from "./TreasuryChecks";
import { TreasuryDueSummary } from "./TreasuryDueSummary";
import { usePermissions } from "@/hooks/usePermissions";
import { CassaLiberaAzienda } from "@/components/tesoreria/CassaLiberaAzienda";
import TransactionsFeed from "./TransactionsFeed";
import { useEffect, useState, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { formatDistanceToNow } from "date-fns";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowRight } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  Bar, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer, Line, ComposedChart,
  Area, AreaChart, CartesianGrid, ReferenceLine,
} from "recharts";
import { formatCurrencyCompact, formatDateIt } from "@/lib/formatters";
import { formatEuroRiquadro } from "@/lib/controlloGestione/formatCG";
import { toast } from "sonner";
import { formatTreasuryCurrency, toFiniteAmount, sumTreasuryByCurrency, treasuryTransactionAmount } from "@/lib/treasury";
import { useIsMobile } from "@/hooks/use-mobile";
import { prettyTxDesc } from "./txLabel";
import { RibaFornitoriCard } from "./RibaFornitoriCard";
import { DistinteAddebitiCard } from "./DistinteAddebitiCard";
import { tutteLePagine } from "@/lib/fatturazione/registroVendite";
import { UsciteSenzaDocumentoCard } from "./UsciteSenzaDocumentoCard";
import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { VisteElenco } from "@/components/orders/BarraElenco";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

const formatEur = (val: unknown) => formatTreasuryCurrency(val, "€0,00");

const monthLabels: Record<string, string> = {
  "01": "Gen", "02": "Feb", "03": "Mar", "04": "Apr", "05": "Mag", "06": "Giu",
  "07": "Lug", "08": "Ago", "09": "Set", "10": "Ott", "11": "Nov", "12": "Dic",
};

interface Props {
  companyId: string;
  refreshKey?: number;
  onNavigateToTransactions?: () => void;
}

interface SaldoPoint { date: string; label: string; saldo: number }

/** Delta % vs mese precedente, null se non calcolabile (divisione per ~0). */
function pctDelta(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || Math.abs(previous) < 0.01) return null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

/** Riquadro della panoramica: un bordo solo, il titolo e in fondo alla riga il comando che ci lavora. */
function Pannello({ titolo, destra, children, className }: { titolo: string; destra?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section aria-label={titolo} className={`min-w-0 rounded-xl border bg-card p-3 sm:p-4 ${className ?? ""}`}>
      <div className="mb-2 flex min-h-7 flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-[color:var(--blu)] dark:text-foreground">{titolo}</h3>
        {destra}
      </div>
      {children}
    </section>
  );
}

function Vai({ children, onClick }: { children: React.ReactNode; onClick?: () => void }) {
  return <button type="button" onClick={onClick} className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline max-md:-my-2 max-md:min-h-11 max-md:text-sm">{children}<ArrowRight className="h-3 w-3" aria-hidden="true" /></button>;
}

export default function TreasuryOverview({ companyId, refreshKey = 0, onNavigateToTransactions }: Props) {
  const t = useT();
  const { canViewBankBalances } = usePermissions();
  const isMobile = useIsMobile();
  const [, vai] = useSearchParams();
  const [vista, setVista] = useState<"saldo" | "flussi">("saldo");
  /** I movimenti già filtrati: dal numero si arriva alle righe che lo fanno. */
  const vaiAiMovimenti = (filtri: Record<string, string>) => vai({ tab: "transazioni", filtri: new URLSearchParams(filtri).toString() });
  const [summary, setSummary] = useState<any>(null);
  const [cashFlow, setCashFlow] = useState<any[]>([]);
  const [byCategory, setByCategory] = useState<{ category: string; total: number }[]>([]);
  const [recentTxs, setRecentTxs] = useState<any[]>([]);
  const [saldoTrend, setSaldoTrend] = useState<SaldoPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [nativeBalances, setNativeBalances] = useState<{ currency: string; total: number }[]>([]);
  const [multiCurrency, setMultiCurrency] = useState(false);
  const [balancesUnavailable, setBalancesUnavailable] = useState(false);
  // Filtro per conto corrente: "all" = tutti i conti (comportamento di sempre).
  const [accountFilter, setAccountFilter] = useState("all");
  const [accounts, setAccounts] = useState<any[]>([]);
  const [error, setError] = useState<string | null>(null);
  const isMountedRef = useRef(true);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    isMountedRef.current = true;
    return () => { isMountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (companyId && canViewBankBalances) void loadData();
    else {
      requestSeqRef.current++;
      setSummary(null);
      setCashFlow([]);
      setRecentTxs([]);
      setSaldoTrend([]);
      setNativeBalances([]);
      setMultiCurrency(false);
      setBalancesUnavailable(false);
      setLoading(false);
    }
  }, [companyId, refreshKey, accountFilter, canViewBankBalances]);

  async function loadData() {
    if (!canViewBankBalances) return;
    const requestId = ++requestSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const since = new Date();
      since.setDate(since.getDate() - 90);
      const sinceStr = since.toISOString().slice(0, 10);

      // NULL = tutti i conti: le tre RPC accettano il conto come parametro
      // opzionale, cosi' i numeri filtrati restano gli stessi del database e
      // non una seconda definizione calcolata qui.
      const conto = accountFilter === "all" ? null : accountFilter;

      let recentiQ = supabase
        .from("bank_transactions")
        .select("id, booking_date, description, amount, currency, metadata, transaction_type, category, creditor_name, debtor_name")
        .eq("company_id", companyId);
      if (conto) recentiQ = recentiQ.eq("account_id", conto);

      // A pagine: il server dà mille righe per volta e chi ne ha di più restava senza grafico.
      const andamento = tutteLePagine<{ booking_date: string; amount: number }>((da, a) => {
        const q = supabase
          .from("bank_transactions")
          .select("booking_date, amount")
          .eq("status","booked")
          .eq("company_id", companyId)
          .gte("booking_date", sinceStr);
        return (conto ? q.eq("account_id", conto) : q).order("booking_date", { ascending: true }).order("id").range(da, a);
      }).then((data) => ({ data, error: null as { message: string } | null }), (error) => ({ data: null as null, error: error as { message: string } }));

      const [summaryRes, cashFlowRes, catRes, txRes, trendRes, accountsRes] = await Promise.all([
        supabase.rpc("get_treasury_summary", { p_company_id: companyId, p_account_id: conto } as never),
        supabase.rpc("get_cash_flow_by_month", { p_company_id: companyId, p_months: 6, p_account_id: conto } as never),
        supabase.rpc("get_expenses_by_category", { p_company_id: companyId, p_months: 3, p_account_id: conto } as never),
        recentiQ.order("booking_date", { ascending: false }).limit(5),
        // Andamento saldo: movimenti ultimi 90 giorni, cumulati a ritroso dal
        // saldo attuale → serie giornaliera (del conto scelto, se filtrato).
        andamento,
        supabase.from("bank_accounts_operativi").select("*").eq("company_id", companyId),
      ]);

      if (!isMountedRef.current || requestId !== requestSeqRef.current) return;
      setBalancesUnavailable(!!accountsRes.error);
      if (accountsRes.error) setError(t("Impossibile verificare le valute dei conti. Riprova."));
      else {
        setAccounts(accountsRes.data || []);
        setMultiCurrency((accountsRes.data || []).some(a => a.currency !== "EUR"));
        setNativeBalances(sumTreasuryByCurrency(
          (accountsRes.data || []).filter(a => a.is_active && (accountFilter === "all" || a.id === accountFilter)),
          a => a.current_balance,
        ));
      }

      let hasBlockingError = false;
      let totalBalance = 0;
      if (summaryRes.error) {
        hasBlockingError = true;
        setError(summaryRes.error.message);
      } else if (summaryRes.data && summaryRes.data.length > 0) {
        setSummary(summaryRes.data[0]);
        totalBalance = toFiniteAmount(summaryRes.data[0]?.total_balance);
      } else {
        setSummary(null);
      }

      if (cashFlowRes.error) {
        setError(t("Errore nel caricamento della tesoreria. Riprova tra qualche secondo."));
        console.error("[TreasuryOverview] Errore cash flow:", cashFlowRes.error.message);
      } else {
        setCashFlow(
          (cashFlowRes.data || [])
            // Ordine ascendente garantito localmente: i delta "vs mese prec."
            // e le sparkline assumono ultimo elemento = mese corrente.
            .slice()
            .sort((a: any, b: any) => String(a.month).localeCompare(String(b.month)))
            .map((row: any) => ({
              ...row,
              label: monthLabels[row.month?.split("-")[1]] || row.month,
            }))
        );
      }

      if (catRes.error) {
        setError(t("Errore nel caricamento della tesoreria. Riprova tra qualche secondo."));
        console.error("[TreasuryOverview] Errore spese per categoria:", catRes.error.message);
      } else {
        setByCategory((catRes.data || []).map((r: any) => ({ category: r.category, total: toFiniteAmount(r.total) })));
      }

      if (txRes.error) {
        setError(t("Errore nel caricamento della tesoreria. Riprova tra qualche secondo."));
        console.error("[TreasuryOverview] Errore ultime transazioni:", txRes.error.message);
      } else {
        setRecentTxs(txRes.data || []);
      }

      if (trendRes.error || summaryRes.error || !summaryRes.data?.length) {
        // Senza il saldo attuale (summary) la serie sarebbe ancorata a 0 →
        // grafico fuorviante: meglio nasconderlo.
        if (trendRes.error) console.error("[TreasuryOverview] Errore trend saldo:", trendRes.error.message);
        setSaldoTrend([]);
      } else {
        // Somma per giorno, poi cumulata a ritroso: l'ultimo punto è il saldo di oggi.
        const perDay = new Map<string, number>();
        for (const row of trendRes.data || []) {
          const d = String(row.booking_date).slice(0, 10);
          perDay.set(d, (perDay.get(d) ?? 0) + toFiniteAmount(row.amount));
        }
        const days = [...perDay.keys()].sort();
        const points: SaldoPoint[] = [];
        let running = totalBalance;
        for (let i = days.length - 1; i >= 0; i--) {
          const d = days[i];
          points.unshift({
            date: d,
            label: `${d.slice(8, 10)}/${d.slice(5, 7)}`,
            saldo: Math.round(running * 100) / 100,
          });
          running -= perDay.get(d) ?? 0; // saldo PRIMA dei movimenti del giorno d
        }
        setSaldoTrend(points);
      }

      if (hasBlockingError) {
        toast.error(t("Errore nel caricamento della tesoreria. Riprova tra qualche secondo."));
      }
    } catch (e: any) {
      if (!isMountedRef.current || requestId !== requestSeqRef.current) return;
      toast.error(t("Problema temporaneo. Riprova tra qualche secondo."));
      setError(e.message || t("Errore sconosciuto"));
    } finally {
      if (isMountedRef.current && requestId === requestSeqRef.current) setLoading(false);
    }
  }

  if (!canViewBankBalances) return <TransactionsFeed companyId={companyId} refreshKey={refreshKey} />;
  if (loading) {
    return (
      <div className="space-y-3">
        <FasciaNumeri label={t("Liquidità")}>
          {[t("Liquidità"), t("Entrate del mese"), t("Uscite del mese"), t("Netto del mese")].map((nome) => <Dato key={nome} nome={nome} valore="" inAttesa />)}
        </FasciaNumeri>
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
          <Skeleton className="h-80 rounded-xl" /><Skeleton className="h-80 rounded-xl max-sm:hidden" />
        </div>
      </div>
    );
  }

  if (balancesUnavailable || error) return <div role="alert" className="space-y-3"><p>{error}</p><Button variant="outline" onClick={() => void loadData()}>{t("Riprova")}</Button></div>;
  if (multiCurrency) return (
    <div className="space-y-3">
      <div><h2 className="text-lg font-semibold">{t("Liquidità per valuta")}</h2><p className="text-sm text-muted-foreground">{t("Saldi separati, senza conversioni valutarie.")}</p></div>
      <FasciaNumeri label={t("Liquidità per valuta")}>
        {nativeBalances.map(b => <Dato key={b.currency} nome={b.currency} valore={formatTreasuryCurrency(b.total, "—", b.currency)} />)}
        <RiquadriControllo companyId={companyId} refreshKey={refreshKey ?? 0} />
      </FasciaNumeri>
      <div className="flex items-center justify-between"><h3 className="font-semibold">{t("Ultime transazioni")}</h3><Button variant="outline" size="sm" onClick={onNavigateToTransactions}>{t("Vedi tutte")}</Button></div>
      <div className="divide-y">{recentTxs.map(tx => <div key={tx.id} className="flex items-start justify-between gap-4 py-3"><div className="min-w-0"><p className="text-sm break-words">{prettyTxDesc(tx)}</p><p className="text-xs text-muted-foreground">{tx.booking_date}</p></div><span className="shrink-0 text-sm font-semibold tabular-nums">{formatTreasuryCurrency(treasuryTransactionAmount(tx), "—", tx.currency)}</span></div>)}</div>
    </div>
  );

  // Delta mese corrente vs precedente dal cash flow mensile (serie ascendente).
  const cur = cashFlow.length >= 1 ? cashFlow[cashFlow.length - 1] : null;
  const prev = cashFlow.length >= 2 ? cashFlow[cashFlow.length - 2] : null;
  const variazione = (voce: "income" | "expenses") => {
    const d = cur && prev ? pctDelta(toFiniteAmount(cur[voce]), toFiniteAmount(prev[voce])) : null;
    return d === null ? undefined : `${d >= 0 ? "+" : ""}${d.toFixed(0)}%`;
  };
  const deltaEntrate = variazione("income"), deltaUscite = variazione("expenses");
  const conIlDelta = (importo: number, delta?: string) => delta ? `${formatEur(importo)} · ${t("{delta} sul mese prima", { delta })}` : formatEur(importo);

  const liquidita = toFiniteAmount(summary?.total_balance);
  const entrate = toFiniteAmount(summary?.monthly_income);
  const uscite = toFiniteAmount(summary?.monthly_expenses);
  const netMese = toFiniteAmount(summary?.monthly_net);
  const saldoNegativo = summary && liquidita < 0;
  const saldoBasso = summary && !saldoNegativo && liquidita < 1000;
  const attivi = accounts.filter((a) => a.is_active);
  const nomeConto = (a: any) => a.display_name || a.account_name || a.iban || t("Conto");
  const inizioMese = `${new Date().toLocaleDateString("en-CA").slice(0, 7)}-01`;
  const delConto = accountFilter === "all" ? {} : { account: accountFilter };
  const totaleCategorie = byCategory.reduce((s, c) => s + c.total, 0);

  const grafico = (
        <Pannello titolo={vista === "saldo" ? t("Il saldo negli ultimi 90 giorni") : t("Entrate e uscite degli ultimi 6 mesi")}
          destra={<VisteElenco valore={vista} onCambia={setVista} label={t("Cosa mostra il grafico")} viste={[{ id: "saldo", nome: t("Saldo") }, { id: "flussi", nome: t("Entrate e uscite") }]} />}>
          {vista === "saldo" ? (saldoTrend.length < 2
            ? <p className="py-16 text-center text-sm text-muted-foreground">{t("Servono movimenti in almeno due giorni diversi per disegnare l'andamento.")}</p>
            : <ResponsiveContainer width="100%" height={isMobile ? 170 : 400}>
                <AreaChart data={saldoTrend} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                  <defs>
                    <linearGradient id="saldo-fill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="hsl(var(--chart-1))" stopOpacity={0.28} />
                      <stop offset="100%" stopColor="hsl(var(--chart-1))" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={28} />
                  <YAxis tickFormatter={formatCurrencyCompact} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={66} />
                  <Tooltip formatter={(v: number) => [formatEur(v), t("Saldo")]} labelFormatter={(l) => t("Giorno {giorno}", { giorno: String(l) })} />
                  <ReferenceLine y={0} stroke="#dc2626" strokeDasharray="4 4" />
                  <Area type="monotone" dataKey="saldo" stroke="hsl(var(--chart-1))" strokeWidth={2} fill="url(#saldo-fill)" />
                </AreaChart>
              </ResponsiveContainer>
          ) : (cashFlow.length === 0
            ? <p className="py-16 text-center text-sm text-muted-foreground">{t("Collega una banca per vedere il cash flow")}</p>
            : <ResponsiveContainer width="100%" height={isMobile ? 190 : 400}>
                <ComposedChart data={cashFlow} barGap={2} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} tickFormatter={(l: string) => t(l)} />
                  <YAxis tickFormatter={formatCurrencyCompact} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} width={66} />
                  <Tooltip formatter={(v: number) => formatEur(v)} labelFormatter={(l) => t(String(l))} />
                  <Legend iconType="circle" wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="income" name={t("Entrate")} fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={32} />
                  <Bar dataKey="expenses" name={t("Uscite")} fill="#f97316" radius={[4, 4, 0, 0]} maxBarSize={32} />
                  <Line type="monotone" dataKey="net" name={t("Netto")} stroke="hsl(var(--chart-1))" strokeWidth={2} dot={{ r: 3 }} />
                </ComposedChart>
              </ResponsiveContainer>
          )}
        </Pannello>
  );
  // L'ordine è quello delle domande: quanti soldi ho, come si muovono e su quali conti, cosa devo abbinare e pagare.
  return (
    <div className="space-y-3">
      <FasciaNumeri label={t("Liquidità")} destra={
        // Con più conti il totale d'azienda può nascondere un conto in sofferenza: qui se ne guarda uno per volta.
        attivi.length > 1 && (
          <Select value={accountFilter} onValueChange={setAccountFilter}>
            <SelectTrigger className="h-8 w-44 text-xs" aria-label={t("Conto")}>
              <SelectValue placeholder={t("Tutti i conti")} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{t("Tutti i conti")}</SelectItem>
              {attivi.map((a) => <SelectItem key={a.id} value={a.id}>{nomeConto(a)}</SelectItem>)}
            </SelectContent>
          </Select>
        )}>
        <Dato nome={t("Liquidità")} valore={formatEuroRiquadro(liquidita)} spiega={`${formatEur(liquidita)} · ${accountFilter === "all" ? t("saldo di tutti i conti attivi") : t("saldo del conto scelto")}`}
          tono={saldoNegativo ? "urgente" : saldoBasso ? "fare" : undefined} />
        <Dato nome={t("Entrate del mese")} valore={formatEuroRiquadro(entrate)} dettaglio={deltaEntrate} spiega={conIlDelta(entrate, deltaEntrate)}
          onClick={() => vaiAiMovimenti({ ...delConto, direction: "credit", from: inizioMese })} />
        <Dato nome={t("Uscite del mese")} valore={formatEuroRiquadro(uscite)} dettaglio={deltaUscite} spiega={conIlDelta(uscite, deltaUscite)}
          onClick={() => vaiAiMovimenti({ ...delConto, direction: "debit", from: inizioMese })} />
        <Dato nome={t("Netto del mese")} valore={formatEuroRiquadro(netMese)} spiega={formatEur(netMese)} />
        <RiquadriControllo companyId={companyId} refreshKey={refreshKey ?? 0} />
      </FasciaNumeri>

      {saldoNegativo && <p role="alert" className="px-1 text-xs font-semibold text-red-700 dark:text-red-300">{t("Saldo negativo: controlla le uscite recenti e le scadenze in arrivo nelle Previsioni.")}</p>}

      {/* Telefono: dopo il saldo viene cosa c'è da pagare e incassare; il grafico, che si guarda e basta, va in fondo. */}
      {isMobile && <TreasuryDueSummary company={companyId} />}

      <div className="grid gap-3 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        {!isMobile && grafico}

        <div className="flex min-w-0 flex-col gap-3">
          <Pannello titolo={t("I tuoi conti")} destra={<Vai onClick={() => vai({ tab: "conti" })}>{t("Gestisci")}</Vai>}>
            <ul className="-mx-2 max-h-56 divide-y overflow-y-auto">
              {attivi.map((a) => (
                <li key={a.id}>
                  <button type="button" onClick={() => vaiAiMovimenti({ account: a.id })} className="flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left hover:bg-muted/50 max-md:min-h-12"
                    title={t("Apri i movimenti di questo conto")}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">{nomeConto(a)}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {a.balance_updated_at ? t("aggiornato {quando}", { quando: formatDistanceToNow(new Date(a.balance_updated_at), { addSuffix: true, locale: dateFnsCampo() }) })
                          : a.is_manual ? t("dal saldo di apertura e dai movimenti inseriti") : t("data del saldo non comunicata")}
                      </span>
                    </span>
                    <span className={`shrink-0 text-sm font-semibold tabular-nums ${toFiniteAmount(a.current_balance) < 0 ? "text-red-700 dark:text-red-300" : ""}`}>{formatTreasuryCurrency(a.current_balance, "—", a.currency)}</span>
                  </button>
                </li>
              ))}
              {attivi.length === 0 && <li className="px-2 py-3 text-sm text-muted-foreground">{t("Nessun conto attivo.")}</li>}
            </ul>
          </Pannello>
          {/* Quanto di quella liquidità è davvero suo. Legge sempre tutti i conti, anche col filtro su uno solo. */}
          <CassaLiberaAzienda />
        </div>
      </div>

      {!isMobile && <TreasuryDueSummary company={companyId} />}

      {/* Cosa devo abbinare: le tre code di lavoro, ognuna sparisce quando è vuota. */}
      <DistinteAddebitiCard companyId={companyId}/>
      <UsciteSenzaDocumentoCard companyId={companyId}/>
      <RibaFornitoriCard companyId={companyId} liquidita={attivi.length ? liquidita : null}/>

      {isMobile && grafico}

      {/* Telefono: niente analisi da scrivania né doppioni della scheda Movimenti. */}
      <div className="grid gap-3 max-sm:hidden lg:grid-cols-2">
        <Pannello titolo={t("Dove sono andati i soldi, ultimi 3 mesi")}>
          {byCategory.length === 0 ? (
            <p className="py-5 text-center text-sm text-muted-foreground">
              {t("Nessuna uscita nel periodo. Categorizza i movimenti dalla scheda Transazioni per vedere la ripartizione.")}
            </p>
          ) : (
            <ul>
              {byCategory.slice(0, 8).map((c) => {
                const quota = totaleCategorie ? Math.round((c.total / totaleCategorie) * 100) : 0;
                return (
                  <li key={c.category} className="flex items-center gap-3 py-1.5 text-sm">
                    <span className="w-36 shrink-0 truncate" title={c.category}>{t(c.category)}</span>
                    <span className="h-2 min-w-8 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden="true"><span className="block h-full rounded-full bg-[hsl(var(--chart-1))]" style={{ width: `${Math.min(100, quota)}%` }} /></span>
                    <span className="w-9 shrink-0 text-right text-xs tabular-nums text-muted-foreground">{quota}%</span>
                    <span className="w-28 shrink-0 text-right font-semibold tabular-nums">{formatEur(c.total)}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </Pannello>

        <Pannello titolo={t("Ultime transazioni")} destra={<Vai onClick={onNavigateToTransactions}>{t("Vedi tutte")}</Vai>}>
          {recentTxs.length === 0 ? (
            <p className="py-5 text-center text-sm text-muted-foreground">{t("Nessuna transazione")}</p>
          ) : (
            <ul className="-mx-2">
              {recentTxs.map((tx) => {
                const importo = treasuryTransactionAmount(tx);
                return (
                  <li key={tx.id}>
                    <button type="button" onClick={() => vai({ tab: "transazioni", movimento: tx.id })} className="flex w-full items-center gap-3 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted/50">
                      <span className="w-20 shrink-0 text-xs tabular-nums text-muted-foreground">{formatDateIt(tx.booking_date)}</span>
                      <span className="min-w-0 flex-1 truncate" title={prettyTxDesc(tx)}>{prettyTxDesc(tx)}</span>
                      <span className={`shrink-0 font-semibold tabular-nums ${importo >= 0 ? "text-emerald-700 dark:text-emerald-300" : "text-red-700 dark:text-red-300"}`}>{formatTreasuryCurrency(importo, "—", tx.currency)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </Pannello>
      </div>
    </div>
  );
}
