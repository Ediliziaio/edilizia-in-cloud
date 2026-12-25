import { useState } from "react";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AlertTriangle, BarChart3, Mail, RefreshCw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useQuery } from "@tanstack/react-query";
import { formatEur } from "@/modules/ai-agents/lib/creditCalculator";
import { formatError } from "@/lib/errors";

interface PlatformStats {
  total_sent: number;
  total_delivered: number;
  total_opened: number;
  total_clicked: number;
  total_bounced: number;
  total_unsubscribed: number;
  total_spam: number;
  total_credits_used: number;
  total_revenue: number;
  active_companies: number;
}

interface TopCompany {
  company_id: string;
  company_name: string;
  total_spent: number;
  balance: number;
}

type PeriodKey = "today" | "7d" | "30d" | "all";

const PROVIDER_LABELS: Record<string, string> = {
  elastic_email: "Elastic Email",
  resend: "Resend",
  sendgrid: "SendGrid",
  brevo: "Brevo",
};

const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: "today", label: "Oggi" },
  { key: "7d", label: "7 giorni" },
  { key: "30d", label: "30 giorni" },
  { key: "all", label: "Tutto" },
];

function getPeriodDates(period: PeriodKey): { from: string | null; to: string | null } {
  const now = new Date();
  const to = now.toISOString();
  switch (period) {
    case "today": {
      const start = new Date(now);
      start.setHours(0, 0, 0, 0);
      return { from: start.toISOString(), to };
    }
    case "7d": {
      const start = new Date(now);
      start.setDate(start.getDate() - 7);
      return { from: start.toISOString(), to };
    }
    case "30d": {
      const start = new Date(now);
      start.setDate(start.getDate() - 30);
      return { from: start.toISOString(), to };
    }
    case "all":
    default:
      return { from: null, to: null };
  }
}

export function EmailDashboard() {
  const [period, setPeriod] = useState<PeriodKey>("30d");

  const { data: stats, isLoading: statsLoading, isError: statsError, error: statsErrorObj, refetch: refetchStats } = useQuery({
    queryKey: ["platform-email-stats", period],
    queryFn: async () => {
      const { from, to } = getPeriodDates(period);
      const { data, error } = await supabase.rpc("get_platform_email_stats" as never, {
        p_date_from: from,
        p_date_to: to,
      } as never);
      if (error) throw error;
      const arr = data as unknown as PlatformStats[];
      return arr?.[0] ?? null;
    },
  });

  const { data: topCompanies, isLoading: topLoading, isError: topError, refetch: refetchTop } = useQuery({
    queryKey: ["email-top-companies"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_top_companies_by_email" as never, { p_limit: 10 } as never);
      if (error) throw error;
      return ((data as unknown as TopCompany[]) ?? []).map((r) => ({
        company_id: r.company_id,
        company_name: r.company_name || "—",
        total_spent: r.total_spent ?? 0,
        balance: r.balance ?? 0,
      }));
    },
  });

  // Fetch provider cost from platform_settings
  const { data: providerCost } = useQuery({
    queryKey: ["email-provider-cost"],
    queryFn: async () => {
      const { data } = await supabase
        .from("platform_settings")
        .select("value")
        .eq("key", "credits_email_provider_cost")
        .maybeSingle();
      return parseFloat(data?.value || "0.001");
    },
  });

  const { data: streamProviders } = useQuery({
    queryKey: ["platform-email-provider-labels"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("platform_settings")
        .select("key, value")
        .in("key", ["email_marketing_provider", "email_transactional_provider"]);
      if (error) throw error;
      const rows = (data ?? []) as Array<{ key: string; value: string }>;
      const marketing = rows.find((row) => row.key === "email_marketing_provider")?.value ?? "elastic_email";
      const transactional = rows.find((row) => row.key === "email_transactional_provider")?.value ?? "resend";
      return { marketing, transactional };
    },
  });

  // Real volumes per stream from the unified email_delivery_log — this is the
  // SOURCE OF TRUTH for transactional emails (which never touch email_logs).
  // Conteggi via head-count exact (il fetch senza .limit() veniva troncato a
  // 1000 righe da PostgREST). Il webhook muta lo status in place
  // (delivered→spam/unsubscribed/deferred), quindi "inviate" = tutto ciò che
  // non è failed/bounced/dropped, e spam/unsubscribed sono sottoinsiemi
  // delle consegnate.
  const { data: streamBreakdown, isError: breakdownError, refetch: refetchBreakdown } = useQuery({
    queryKey: ["email-stream-breakdown", period],
    queryFn: async () => {
      const { from, to } = getPeriodDates(period);
      const FAILED_STATUSES = ["failed", "bounced", "dropped"];
      const DELIVERED_STATUSES = ["delivered", "spam", "unsubscribed"];
      const failedIn = `(${FAILED_STATUSES.join(",")})`;

      const countBase = (stream: "marketing" | "transactional") => {
        let q = supabase
          .from("email_delivery_log")
          .select("id", { count: "exact", head: true });
        if (from) q = q.gte("sent_at", from);
        if (to) q = q.lte("sent_at", to);
        // stream è nullable: le righe senza stream vanno nel bucket transazionale
        return stream === "marketing"
          ? q.eq("stream", "marketing")
          : q.or("stream.neq.marketing,stream.is.null");
      };

      const [mkSent, mkDelivered, mkFailed, trSent, trDelivered, trFailed, trUnbilled] = await Promise.all([
        countBase("marketing").not("status", "in", failedIn),
        countBase("marketing").in("status", DELIVERED_STATUSES),
        countBase("marketing").in("status", FAILED_STATUSES),
        countBase("transactional").not("status", "in", failedIn),
        countBase("transactional").in("status", DELIVERED_STATUSES),
        countBase("transactional").in("status", FAILED_STATUSES),
        countBase("transactional").not("status", "in", failedIn).or("charged_eur.is.null,charged_eur.eq.0"),
      ]);
      for (const res of [mkSent, mkDelivered, mkFailed, trSent, trDelivered, trFailed, trUnbilled]) {
        if (res.error) throw res.error;
      }

      // Somme revenue/cost: nessuna RPC di aggregazione disponibile →
      // fetch con limite esplicito ampio + flag di troncamento per la UI.
      const SUM_FETCH_LIMIT = 50000;
      let q = supabase
        .from("email_delivery_log")
        .select("stream, charged_eur, cost_eur")
        .limit(SUM_FETCH_LIMIT);
      if (from) q = q.gte("sent_at", from);
      if (to) q = q.lte("sent_at", to);
      const { data, error } = await q;
      if (error) throw error;
      const rows = (data ?? []) as Array<{
        stream: string | null;
        charged_eur: number | null;
        cost_eur: number | null;
      }>;
      const truncated = rows.length >= SUM_FETCH_LIMIT;

      const mktg = { sent: mkSent.count ?? 0, delivered: mkDelivered.count ?? 0, failed: mkFailed.count ?? 0, revenue: 0, cost: 0 };
      const trans = { sent: trSent.count ?? 0, delivered: trDelivered.count ?? 0, failed: trFailed.count ?? 0, revenue: 0, cost: 0, unbilled: trUnbilled.count ?? 0 };
      for (const r of rows) {
        const bucket = r.stream === "marketing" ? mktg : trans;
        bucket.revenue += Number(r.charged_eur ?? 0);
        bucket.cost += Number(r.cost_eur ?? 0);
      }
      return { mktg, trans, truncated };
    },
  });

  if (statsLoading) return <Skeleton className="h-[400px]" />;

  const s = stats ?? {
    total_sent: 0, total_delivered: 0, total_opened: 0, total_clicked: 0,
    total_bounced: 0, total_unsubscribed: 0, total_spam: 0,
    total_credits_used: 0, total_revenue: 0, active_companies: 0,
  };

  const openRate = s.total_delivered > 0 ? ((s.total_opened / s.total_delivered) * 100).toFixed(1) : "0";
  const clickRate = s.total_opened > 0 ? ((s.total_clicked / s.total_opened) * 100).toFixed(1) : "0";
  const bounceRate = s.total_sent > 0 ? ((s.total_bounced / s.total_sent) * 100).toFixed(1) : "0";

  // Financial KPIs
  const costPerEmail = providerCost ?? 0.001;
  const totalProviderCost = s.total_sent * costPerEmail;
  const totalRevenue = s.total_credits_used; // credits_used = revenue from clients
  const margin = totalRevenue - totalProviderCost;
  const marginPercent = totalRevenue > 0 ? ((margin / totalRevenue) * 100).toFixed(1) : "0";

  const errore = (testo: string, riprova: () => void) => (
    <Alert variant="destructive" className="p-3 [&>svg]:left-3 [&>svg]:top-3">
      <AlertTriangle className="h-4 w-4" />
      <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
        <span>{testo}</span>
        <Button variant="outline" size="sm" onClick={riprova} className="h-7 gap-1 text-xs">
          <RefreshCw className="h-3 w-3" /> Riprova
        </Button>
      </AlertDescription>
    </Alert>
  );

  const periodo = (
    <Select value={period} onValueChange={(v) => setPeriod(v as PeriodKey)}>
      <SelectTrigger aria-label="Periodo" className={TENDINA_STATO_BARRA}><SelectValue /></SelectTrigger>
      <SelectContent>{PERIODS.map((p) => <SelectItem key={p.key} value={p.key}>{p.label}</SelectItem>)}</SelectContent>
    </Select>
  );

  return (
    <div className="space-y-3">
      {/* Se la lettura fallisce non si mostrano gli zeri come se fossero dati veri. */}
      {statsError ? (
        <>
          <NumeriPagina titolo="Email" icona={Mail} numeri={[]} destra={periodo} />
          {errore(`Errore caricamento statistiche email: ${formatError(statsErrorObj)}`, () => void refetchStats())}
        </>
      ) : (
        <>
          <NumeriPagina titolo="Email" icona={Mail} destra={periodo} numeri={[
            { nome: "Inviate", valore: s.total_sent.toLocaleString("it-IT") },
            { nome: "Consegnate", valore: s.total_delivered.toLocaleString("it-IT") },
            { nome: "Tasso apertura", valore: `${openRate}%` },
            { nome: "Tasso click", valore: `${clickRate}%` },
            { nome: "Bounce rate", valore: `${bounceRate}%` },
            { nome: "Aziende attive", valore: s.active_companies.toLocaleString("it-IT") },
          ]} />
          <NumeriPagina titolo="Conti" icona={BarChart3} numeri={[
            { nome: "Ricavi lordi", valore: formatEur(totalRevenue), spiega: "Crediti spesi dai clienti" },
            { nome: "Costo provider", valore: formatEur(totalProviderCost), dettaglio: `${formatEur(costPerEmail)}/email × ${s.total_sent.toLocaleString("it-IT")}` },
            { nome: "Margine netto", valore: formatEur(margin), spiega: "Ricavi - Costi provider", dettaglio: `${marginPercent}% del ricavo`, tono: margin < 0 ? "critico" : undefined },
          ]} />
        </>
      )}

      {breakdownError && errore("Errore caricamento volumi per stream.", () => void refetchBreakdown())}
      {streamBreakdown && (
        <Card className="overflow-hidden">
          <CardHeader className="flex-row flex-wrap items-center gap-x-3 gap-y-1 space-y-0 p-3">
            <CardTitle className="text-sm font-semibold">Volumi reali per stream (email_delivery_log)</CardTitle>
            {streamBreakdown.truncated && (
              <span className="text-xs text-orange-700 dark:text-orange-300" title="Il periodo contiene più di 50.000 righe: ricavi e costi sono calcolati su un campione parziale. I conteggi restano esatti.">
                Ricavi su dati parziali
              </span>
            )}
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow className="whitespace-nowrap">
                  <TableHead>Stream</TableHead>
                  <TableHead className="text-right">Inviate</TableHead>
                  <TableHead className="text-right">Fallite</TableHead>
                  <TableHead className="text-right">Ricavi</TableHead>
                  <TableHead className="text-right" title="Email transazionali entro quota di piano: ricavo 0 ma costo provider a carico piattaforma">Non fatturate</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                <TableRow className="whitespace-nowrap">
                  <TableCell className="font-medium">Marketing — {PROVIDER_LABELS[streamProviders?.marketing ?? "elastic_email"] ?? (streamProviders?.marketing ?? "Elastic Email")}</TableCell>
                  <TableCell className="text-right tabular-nums">{streamBreakdown.mktg.sent.toLocaleString("it-IT")}</TableCell>
                  <TableCell className={cn("text-right tabular-nums", streamBreakdown.mktg.failed > 0 && "font-medium text-destructive")}>{streamBreakdown.mktg.failed.toLocaleString("it-IT")}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatEur(streamBreakdown.mktg.revenue)}</TableCell>
                  <TableCell className="text-right text-muted-foreground">—</TableCell>
                </TableRow>
                <TableRow className="whitespace-nowrap">
                  <TableCell className="font-medium">Servizio e accessi</TableCell>
                  <TableCell className="text-right tabular-nums">{streamBreakdown.trans.sent.toLocaleString("it-IT")}</TableCell>
                  <TableCell className={cn("text-right tabular-nums", streamBreakdown.trans.failed > 0 && "font-medium text-destructive")}>{streamBreakdown.trans.failed.toLocaleString("it-IT")}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatEur(streamBreakdown.trans.revenue)}</TableCell>
                  <TableCell className="text-right tabular-nums">{streamBreakdown.trans.unbilled.toLocaleString("it-IT")}</TableCell>
                </TableRow>
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      <Card className="overflow-hidden">
        <CardHeader className="p-3"><CardTitle className="text-sm font-semibold">Top 10 aziende per spesa email</CardTitle></CardHeader>
        <CardContent className="p-0">
          {topLoading ? (
            <Skeleton className="m-3 h-[200px]" />
          ) : topError ? (
            <div className="p-3 pt-0">{errore("Errore caricamento classifica aziende.", () => void refetchTop())}</div>
          ) : !topCompanies?.length ? (
            <p className="px-3 pb-3 text-sm text-muted-foreground">Nessun dato disponibile</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12">#</TableHead>
                  <TableHead>Azienda</TableHead>
                  <TableHead className="text-right">Spesi</TableHead>
                  <TableHead className="text-right">Saldo</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {topCompanies.map((c, i) => (
                  <TableRow key={c.company_id} className="whitespace-nowrap">
                    <TableCell className="tabular-nums text-muted-foreground">{i + 1}</TableCell>
                    <TableCell className="max-w-80 truncate font-medium" title={c.company_name}>{c.company_name}</TableCell>
                    <TableCell className="text-right font-medium tabular-nums">{formatEur(c.total_spent)}</TableCell>
                    <TableCell className={cn("text-right tabular-nums", c.balance <= 0 && "font-medium text-destructive")}>{formatEur(c.balance)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
