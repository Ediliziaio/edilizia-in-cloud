import { useState } from "react";
import { CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AlertTriangle, ArrowRight, Users } from "lucide-react";
import { NumeriPagina, type TonoNumero } from "@/components/admin/NumeriPagina";
import { VisteElenco } from "@/components/orders/BarraElenco";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { AvvisoScheda } from "./AvvisoScheda";
import { Riquadro } from "./Riquadro";
import { format, formatDistanceToNow, differenceInDays } from "date-fns";
import { it } from "date-fns/locale";
import { formatCurrency } from "@/lib/formatters";
import { ticketStatusLabels } from "@/lib/adminConstants";
import { CompanyOrdersTrend } from "./CompanyOrdersTrend";
import { CompanyConversionCard } from "./CompanyConversionCard";
import { Progress } from "@/components/ui/progress";
import { useCompanyHealthScore } from "@/hooks/useHealthScores";
import { HealthScoreBadge } from "./HealthScoreBadge";
import type { CompanyStats } from "@/hooks/useCompanyDetail";
import { getOnboardingPct } from "@/lib/companyUtils";
import { useCompanyPlanPriceOverride } from "@/hooks/useCompanyPlanPriceOverride";
import { useCompanyCreditsSnapshot, useCompanyLastActivity, useMonthlyOrdersExtended, type OverviewPeriod } from "@/hooks/useCompanyOverviewExtras";
import { getEffectivePaymentStatus, getEffectiveMRR, PAYMENT_STATUS_META } from "@/lib/paymentStatus";
import { cn } from "@/lib/utils";

const PERIODI: Record<OverviewPeriod, string> = { "3m": "3 mesi", "6m": "6 mesi", "12m": "12 mesi" };

interface MonthlyOrderData {
  month: string;
  count: number;
  value: number;
}

interface CompanyOverviewTabProps {
  companyId?: string;
  stats: CompanyStats | null;
  totalTeam: number;
  recentOrders: any[] | undefined;
  recentTickets: any[] | undefined;
  currentPlan: any | null;
  currentSubscription: any | null;
  monthlyOrders: MonthlyOrderData[];
  daysSinceLastOrder: number | null;
  companyCreatedAt: string;
  companyStatus?: string;
  trialEndsAt?: string | null;
  paymentMethod?: string;
  onExtendTrial?: (days: number) => void;
  isExtendingTrial?: boolean;
  /** Callback per navigare ad un altro tab (attiva KPI click-through). */
  onNavigateToTab?: (tab: string) => void;
}

/** Descrizioni criteri Health Score (mostrate in tooltip). */
const HEALTH_CRITERIA: Record<string, string> = {
  Login:
    "Frequenza e recency dei login del team. 25 punti se almeno 3 utenti hanno fatto login negli ultimi 7gg.",
  Ordini:
    "Volume e recency degli ordini. 25 punti se c'è almeno 1 ordine nelle ultime 4 settimane con trend positivo.",
  Funzionalità:
    "Quante funzionalità moduli sono state usate almeno una volta (CRM, Marketing, Warehouse, ecc).",
  Team:
    "Numero di membri attivi (profilo creato + almeno 1 login). Max 15 punti con 5+ membri.",
  Engagement:
    "Mix di metriche comportamentali: note CS, ticket risposti, onboarding completato, feedback lasciati.",
};

/** Quanto è recente l'ultimo ordine. */
function ultimoOrdine(days: number | null): { testo: string; tono?: TonoNumero } {
  if (days === null) return { testo: "N/A" };
  if (days < 0) return { testo: "data futura" };
  return { testo: `${days}g fa`, tono: days <= 7 ? "buono" : days <= 30 ? "attenzione" : "critico" };
}

const variazione = (v: number) => (v ? { testo: `${v > 0 ? "+" : ""}${v.toFixed(0)}%`, su: v > 0 } : undefined);
const quando = (data: string) => formatDistanceToNow(new Date(data), { addSuffix: true, locale: it });

function buildTimeline(recentOrders: any[], recentTickets: any[], companyCreatedAt: string) {
  const items: Array<{ id: string; type: string; title: string; date: string; detail?: string }> = [
    ...recentOrders.slice(0, 3).map((o) => ({ id: `o-${o.id}`, type: "Ordine", title: o.description || "Ordine", date: o.created_at, detail: formatCurrency(o.total_amount) })),
    ...recentTickets.slice(0, 3).map((t) => ({ id: `t-${t.id}`, type: "Ticket", title: t.subject, date: t.created_at, detail: ticketStatusLabels[t.status]?.label || t.status })),
    { id: "created", type: "Evento", title: "Azienda creata", date: companyCreatedAt },
  ];
  return items.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 8);
}

export function CompanyOverviewTab({
  companyId, stats, totalTeam, recentOrders, recentTickets,
  currentPlan, currentSubscription, monthlyOrders, daysSinceLastOrder,
  companyCreatedAt, companyStatus, trialEndsAt, paymentMethod,
  onExtendTrial, isExtendingTrial, onNavigateToTab,
}: CompanyOverviewTabProps) {
  const { data: serverHealth } = useCompanyHealthScore(companyId);
  const { data: credits } = useCompanyCreditsSnapshot(companyId);
  const { data: lastActivity, isLoading: isLastActivityLoading, isError: isLastActivityError } = useCompanyLastActivity(companyId);

  // Period selector per il chart principale (default 6m = comportamento legacy)
  const [chartPeriod, setChartPeriod] = useState<OverviewPeriod>("6m");
  const { monthlyOrders: extendedMonthly, isLoading: isChartLoading } =
    useMonthlyOrdersExtended(companyId, chartPeriod);
  // Se abbiamo i dati estesi li usiamo, altrimenti cadiamo sul prop (SSR safety)
  const chartData =
    extendedMonthly.length > 0 || chartPeriod !== "6m" ? extendedMonthly : monthlyOrders;

  const avgOrderValue =
    stats && stats.ordersCount > 0 ? stats.ordersValue / stats.ordersCount : 0;
  // Prezzo REALE del piano: se nel tab Billing è attivo un override
  // (custom_plan_price_eur), MRR e LTV usano quello — prima mostravano
  // sempre il listino anche con un deal scontato.
  const { data: customPlanPrice } = useCompanyPlanPriceOverride(companyId);
  const nominalMrr = customPlanPrice ?? (currentPlan?.price_monthly || 0);

  // === Stato di pagamento effettivo ===
  // Prima mostravamo sempre nominalMrr come MRR: un'azienda in trial,
  // regalata o sospesa appariva con €547/mese anche se non generava ricavo.
  // Ora calcoliamo l'MRR EFFETTIVO (0 se non pagante) e mostriamo un badge.
  const paymentShape = {
    status: companyStatus,
    payment_method: paymentMethod,
    trial_ends_at: trialEndsAt,
  };
  const effectiveStatus = getEffectivePaymentStatus(paymentShape);
  const effectiveMrr = getEffectiveMRR(paymentShape, nominalMrr);
  const paymentMeta = PAYMENT_STATUS_META[effectiveStatus];
  const isPaying = effectiveStatus === "paying";

  const ultimo = ultimoOrdine(daysSinceLastOrder);

  const [openedAt] = useState(() => new Date());
  const monthsActive = Math.max(
    1,
    Math.round(
      (openedAt.getTime() - new Date(companyCreatedAt).getTime()) /
        (30 * 24 * 60 * 60 * 1000),
    ),
  );
  const daysSinceSignup = Math.max(
    0,
    differenceInDays(openedAt, new Date(companyCreatedAt)),
  );
  // LTV = MRR effettivo × mesi. Se non pagante → LTV = 0 (coerenza con MRR).
  const ltv = effectiveMrr * monthsActive;

  // Trend MoM: usa SEMPRE monthlyOrders (6m) per stabilità — il grafico
  // può cambiare periodo, il trend no.
  const currentMonthValue =
    monthlyOrders.length > 0 ? monthlyOrders[monthlyOrders.length - 1].value : 0;
  const prevMonthValue =
    monthlyOrders.length > 1 ? monthlyOrders[monthlyOrders.length - 2].value : 0;
  const momVariation =
    prevMonthValue > 0
      ? ((currentMonthValue - prevMonthValue) / prevMonthValue) * 100
      : 0;

  const currentMonthCount =
    monthlyOrders.length > 0 ? monthlyOrders[monthlyOrders.length - 1].count : 0;
  const prevMonthCount =
    monthlyOrders.length > 1 ? monthlyOrders[monthlyOrders.length - 2].count : 0;
  const momCountVar =
    prevMonthCount > 0
      ? ((currentMonthCount - prevMonthCount) / prevMonthCount) * 100
      : 0;

  const timeline = buildTimeline(
    recentOrders || [],
    recentTickets || [],
    companyCreatedAt,
  );

  /** Il numero porta alla sua scheda solo dove c'è chi la apre. */
  const apre = (tab: string) => (onNavigateToTab ? () => onNavigateToTab(tab) : undefined);
  const vaiA = (nome: string, tab: string) => onNavigateToTab && (
    <Button variant="ghost" size="sm" className={BOTTONE_SECONDARIO} onClick={apre(tab)}>{nome}<ArrowRight /></Button>
  );

  // Onboarding reale dai numeri dell'azienda (prima era hardcoded 0 e la
  // card conversione suggeriva sempre "completa onboarding").
  const onboardingPct = getOnboardingPct(stats ? {
    order_count: stats.ordersCount,
    user_count: totalTeam,
    has_customers: stats.customersCount > 0,
    has_staff: totalTeam > 0,
  } : undefined);

  return (
    <div className="space-y-3">
      {/* Solo quando davvero in prova, non se regalata */}
      {companyStatus === "trial" && effectiveStatus === "trial" && (
        <CompanyConversionCard
          trialEndsAt={trialEndsAt || null}
          onboardingPct={onboardingPct}
          paymentMethod={paymentMethod || "none"}
          onExtendTrial={onExtendTrial}
          isExtendingTrial={isExtendingTrial}
        />
      )}

      {(effectiveStatus === "comped" || effectiveStatus === "unconfigured") && (
        <AvvisoScheda tono={effectiveStatus === "unconfigured" ? "attenzione" : "neutro"} azione={vaiA("Vai a Abbonamento", "abbonamento")}>
          {effectiveStatus === "comped" ? (
            <>
              <strong>Azienda regalata — non pagante.</strong> Questa azienda ha accesso gratuito concesso per policy (demo, partner, early adopter).
              {nominalMrr > 0 && <> Il prezzo di listino del piano è <strong>{formatCurrency(nominalMrr)}/mese</strong> ma non viene contabilizzato nel MRR.</>}
            </>
          ) : (
            <>
              <strong>Metodo di pagamento non configurato.</strong> L'azienda risulta attiva ma nessun metodo di pagamento è configurato. Il MRR è a rischio:
              vai alla scheda Abbonamento per configurare Stripe/IBAN/SEPA o marcare l'azienda come regalata.
            </>
          )}
        </AvvisoScheda>
      )}

      <NumeriPagina titolo="Ricavi" numeri={[
        { nome: "Fatturato ordini", valore: formatCurrency(stats?.ordersValue || 0), variazione: variazione(momVariation), spiega: "Variazione sul mese precedente", onClick: apre("attivita") },
        { nome: "Ordini", valore: stats?.ordersCount || 0, variazione: variazione(momCountVar), spiega: "Variazione sul mese precedente", onClick: apre("attivita") },
        { nome: "Valore medio", valore: formatCurrency(avgOrderValue) },
        { nome: "Ultimo ordine", valore: ultimo.testo, tono: ultimo.tono },
        { nome: "Piano", valore: <>{currentPlan?.name ?? "Nessun piano"}{nominalMrr > 0 && <span className="text-xs font-normal text-muted-foreground"> {formatCurrency(nominalMrr)}/mese</span>}</>, onClick: apre("abbonamento") },
        {
          nome: "MRR", spiega: paymentMeta.description, onClick: apre("abbonamento"), tono: effectiveStatus === "unconfigured" ? "attenzione" : undefined,
          valore: <>{formatCurrency(isPaying ? effectiveMrr : 0)} <span className="text-xs font-normal text-muted-foreground">{paymentMeta.label}</span></>,
        },
        { nome: "LTV", valore: <>{formatCurrency(ltv)} <span className="text-xs font-normal text-muted-foreground">in {monthsActive} mesi</span></>, spiega: "MRR effettivo per i mesi da cliente" },
      ]} />

      <NumeriPagina titolo="Cliente" icona={Users} numeri={[
        { nome: "Team", valore: `${totalTeam} membri`, onClick: apre("team") },
        { nome: "Ticket aperti", valore: stats?.openTicketsCount || 0, tono: stats?.openTicketsCount ? "attenzione" : undefined, onClick: apre("supporto") },
        { nome: "Rinnovo", valore: currentSubscription?.current_period_end ? format(new Date(currentSubscription.current_period_end), "dd MMM yyyy", { locale: it }) : "—" },
        { nome: "Crediti email", valore: credits?.email_balance_eur != null ? formatCurrency(credits.email_balance_eur) : "—", onClick: apre("billing") },
        { nome: "Crediti AI", valore: credits?.ai_balance_eur != null ? formatCurrency(credits.ai_balance_eur) : "—", onClick: apre("billing") },
        {
          nome: "Ultimo login team", spiega: lastActivity?.last_login_at ? lastActivity.last_login_user_name ?? "Accessi all’azienda" : undefined,
          valore: lastActivity?.last_login_at ? quando(lastActivity.last_login_at)
            : isLastActivityLoading ? "Caricamento accessi…" : isLastActivityError ? "Accessi non disponibili" : "Nessun login registrato",
        },
        {
          nome: "Cliente da", spiega: `Dal ${format(new Date(companyCreatedAt), "dd MMM yyyy", { locale: it })}`,
          valore: daysSinceSignup < 30
            ? `${daysSinceSignup} giorn${daysSinceSignup === 1 ? "o" : "i"}`
            : monthsActive < 12
              ? `${monthsActive} mes${monthsActive === 1 ? "e" : "i"}`
              : `${(monthsActive / 12).toLocaleString("it-IT", { maximumFractionDigits: 1 })} anni`,
        },
      ]} />

      {serverHealth && (
        <Riquadro titolo="Health Score" destra={<HealthScoreBadge companyId={companyId!} healthScore={serverHealth} />}>
          <CardContent className="space-y-2 p-3 text-sm">
            <dl className="grid grid-cols-2 gap-x-6 gap-y-2 md:grid-cols-6">
              {[
                { label: "Login", value: serverHealth.login_score, max: 25 },
                { label: "Ordini", value: serverHealth.orders_score, max: 25 },
                { label: "Funzionalità", value: serverHealth.features_score, max: 20 },
                { label: "Team", value: serverHealth.team_score, max: 15 },
                { label: "Engagement", value: serverHealth.engagement_score, max: 15 },
              ].map(({ label, value, max }) => {
                const pct = (value / max) * 100;
                return (
                  <div key={label} title={HEALTH_CRITERIA[label]} className="cursor-help space-y-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <dt className="text-muted-foreground">{label}</dt>
                      <dd className="tabular-nums"><span className={cn("font-semibold", pct < 40 ? "text-destructive" : pct < 70 && "text-orange-700 dark:text-orange-300")}>{value}</span>/{max}</dd>
                    </div>
                    <Progress value={pct} className="h-1.5" />
                  </div>
                );
              })}
              <div className="space-y-1">
                <div className="flex items-baseline justify-between gap-2">
                  <dt className="text-muted-foreground">Rischio Churn</dt>
                  <dd className={cn("font-semibold tabular-nums", serverHealth.churn_risk > 60 ? "text-destructive" : serverHealth.churn_risk > 30 && "text-orange-700 dark:text-orange-300")}>{serverHealth.churn_risk}%</dd>
                </div>
                <Progress value={serverHealth.churn_risk} className="h-1.5" />
              </div>
            </dl>
            {serverHealth.signals.length > 0 && (
              <p className="flex items-center gap-1.5 text-orange-700 dark:text-orange-300">
                <AlertTriangle className="h-4 w-4 shrink-0" />{serverHealth.signals.map((s) => s.replace(/_/g, " ")).join(" · ")}
              </p>
            )}
          </CardContent>
        </Riquadro>
      )}

      <div className="grid gap-3 lg:grid-cols-3">
        <Riquadro className="lg:col-span-2" titolo="Trend Ordini" nota={PERIODI[chartPeriod]}
          destra={<VisteElenco label="Periodo del grafico" valore={chartPeriod} onCambia={(id) => setChartPeriod(id as OverviewPeriod)} viste={(Object.keys(PERIODI) as OverviewPeriod[]).map((id) => ({ id, nome: id }))} />}>
          <CardContent className="p-3">
            {chartData.length > 0 ? (
              <CompanyOrdersTrend chartData={chartData} />
            ) : (
              <p className="py-8 text-center text-sm text-muted-foreground">{isChartLoading ? "Caricamento trend…" : "Nessun ordine nel periodo selezionato"}</p>
            )}
          </CardContent>
        </Riquadro>

        <Riquadro titolo="Attività Recente">
          <ul className="max-h-72 divide-y overflow-y-auto text-sm">
            {timeline.map((item) => (
              <li key={item.id} className="px-3 py-1.5">
                <p className="truncate font-medium" title={item.title}>{item.title}</p>
                <p className="text-xs text-muted-foreground">{[item.type, item.detail, quando(item.date)].filter(Boolean).join(" · ")}</p>
              </li>
            ))}
          </ul>
        </Riquadro>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <Riquadro titolo="Ultimi Ordini" nota={recentOrders?.length || 0} destra={vaiA("Vai a Attività", "attivita")}>
          {!recentOrders?.length ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Nessun ordine</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Descrizione</TableHead>
                  <TableHead className="text-right">Importo</TableHead>
                  <TableHead>Stato</TableHead>
                  <TableHead className="text-right">Data</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recentOrders.map((order) => (
                  <TableRow key={order.id} className="whitespace-nowrap">
                    <TableCell className="max-w-48 truncate font-medium max-sm:max-w-28" title={order.description}>{order.description}</TableCell>
                    <TableCell className="text-right font-semibold tabular-nums">{formatCurrency(order.total_amount)}</TableCell>
                    <TableCell>{(order.order_statuses as { name: string } | null)?.name ?? "—"}</TableCell>
                    <TableCell className="text-right text-muted-foreground">{quando(order.created_at)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Riquadro>

        <Riquadro titolo="Ultimi Ticket" nota={`${stats?.openTicketsCount || 0} aperti`} destra={vaiA("Vai a Supporto", "supporto")}>
          {!recentTickets?.length ? (
            <p className="py-6 text-center text-sm text-muted-foreground">Nessun ticket</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Oggetto</TableHead>
                  <TableHead>Stato</TableHead>
                  <TableHead className="text-right">Data</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {recentTickets.map((ticket) => (
                  <TableRow key={ticket.id} className="whitespace-nowrap">
                    <TableCell className="max-w-64 truncate font-medium max-sm:max-w-36" title={ticket.subject}>{ticket.subject}</TableCell>
                    <TableCell className="first-letter:uppercase">{ticketStatusLabels[ticket.status]?.label ?? ticket.status?.replace(/_/g, " ")}</TableCell>
                    <TableCell className="text-right text-muted-foreground">{quando(ticket.created_at)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Riquadro>
      </div>
    </div>
  );
}
