import { useState } from "react";
import { quoteMarginCents, type CommercialQuoteRow } from "@/lib/reporting/commercialPerformanceReport";
import type { FinestraAds } from "@/lib/reporting/reportRows";
import {
  AlertTriangle,
  CalendarCheck,
  Euro,
  Target,
  Trophy,
  Users,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/contexts/AuthContext";
import { useAdsSalesReport } from "@/hooks/useAdsSalesReport";
import { cn } from "@/lib/utils";
import type { AdsSalesPlatform, AdsSalesProviderFilter } from "@/lib/reporting/adsSalesReport";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

const PROVIDER_LABEL: Record<AdsSalesProviderFilter, string> = {
  all: "Meta + Google",
  meta: "Meta Ads",
  google: "Google Ads",
};

export function AdsSalesReportPanel({
  provider = "all",
  daysBack = 180, finestra,
  compact = false, offerte,
  className,
}: {
  provider?: AdsSalesProviderFilter;
  daysBack?: number; finestra?: FinestraAds;
  compact?: boolean; offerte?: CommercialQuoteRow[];
  className?: string;
}) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const { rows, totals, isLoading, error, refetch } = useAdsSalesReport({ companyId, provider, daysBack, finestra });
  const [tutte,espandi]=useState(false);
  const visibleRows = compact && !tutte ? rows.slice(0, 6) : rows;

  if (error) return <div role="alert" className="flex items-center gap-2 rounded-lg border p-3 text-sm">
    <AlertTriangle className="size-4" /> {t("Dati delle campagne non disponibili")}
    <button className="underline" onClick={() => void refetch()}>{t("Riprova")}</button>
  </div>;
  return (
    <Card className={cn("border-emerald-100 bg-emerald-50/20", className)}>
      <CardHeader className="pb-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-lg">
              <Trophy className="h-5 w-5 text-emerald-600" />
              {t("CRM e vendite attribuite")}
            </CardTitle>
            <CardDescription>{t("Valore opportunità vinte, appuntamenti e vendite ricondotti alle campagne {piattaforma}.", { piattaforma: PROVIDER_LABEL[provider] })}</CardDescription>
          </div>
          <Badge variant="outline" className="w-fit border-emerald-200 bg-white text-emerald-700">{finestra ? [finestra.da, finestra.a].map(d => new Date(d).toLocaleDateString("it-IT")).join(" – ") : t("Ultimi {daysBack} giorni", { daysBack })}</Badge>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">


        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <MetricTile icon={Euro} label={t("Valore opportunità vinte")} value={formatMoney(totals.revenueCents)} loading={isLoading} />
          <MetricTile icon={Trophy} label={t("Vendite vinte")} value={String(totals.won)} loading={isLoading} />
          <MetricTile icon={CalendarCheck} label={t("Costo appuntamento")} value={formatCostMetric(totals.costPerAppointmentCents, totals.spendCents, totals.appointments)} loading={isLoading} />
          <MetricTile icon={Target} label={t("Costo per vendita")} value={formatCostMetric(totals.costPerSaleCents, totals.spendCents, totals.won)} loading={isLoading} />
          {!compact && (
            <>
              <MetricTile icon={Users} label={t("Lead CRM")} value={String(totals.leads)} loading={isLoading} />
              <MetricTile icon={Target} label={t("Opportunità")} value={String(totals.opportunities)} loading={isLoading} />
              <MetricTile icon={CalendarCheck} label={t("Appuntamenti")} value={String(totals.appointments)} loading={isLoading} />
              <MetricTile icon={Euro} label={t("ROAS vendite")} value={formatRoas(totals)} loading={isLoading} />
            </>
          )}
        </div>

        {offerte && <p className="text-xs text-muted-foreground">{t("Margine stimato dei preventivi creati e firmati nel periodo dai nuovi lead, al netto della spesa registrata. N/D se mancano costi, firme o margini. Verifica le revisioni prima di confrontare le campagne.")}</p>}
        {isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : visibleRows.length === 0 ? (
          <div className="rounded-lg border bg-white p-4 text-sm text-slate-600">
            {t("Nessuna vendita attribuita nel periodo. Quando i contatti hanno UTM, ID Meta, GCLID o campagna Google, qui compaiono costo appuntamento, costo vendita e valore venduto.")}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border bg-white">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("Piattaforma")}</TableHead>
                  <TableHead>{t("Campagna")}</TableHead>
                  <TableHead>{t("Sorgente")}</TableHead>
                  <TableHead className="text-right">Lead</TableHead>
                  <TableHead className="text-right">{t("App.")}</TableHead>
                  <TableHead className="text-right">{t("Vendite")}</TableHead>
                  <TableHead className="text-right">{t("Spesa")}</TableHead>
                  <TableHead className="text-right">{t("Valore vinto")}</TableHead>
                  <TableHead className="text-right">CPL</TableHead>
                  <TableHead className="text-right">{t("Costo vendita")}</TableHead>
                  {offerte && <TableHead className="text-right">{t("Margine stimato dopo Ads")}</TableHead>}
                  <TableHead className="text-right">ROAS</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleRows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>
                      <PlatformBadge platform={row.platform} />
                    </TableCell>
                    <TableCell><span className="block max-w-[22rem] truncate font-medium text-slate-900" title={row.campaignName}>{row.campaignName}</span></TableCell>
                    <TableCell className="text-xs text-slate-500">{row.sourceLabel}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.metrics.leads}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.metrics.appointments}</TableCell>
                    <TableCell className="text-right tabular-nums font-medium">{row.metrics.won}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.metrics.spendCents ? formatMoney(row.metrics.spendCents) : "N/D"}</TableCell>
                    <TableCell className="text-right tabular-nums font-semibold text-emerald-700">
                      {formatMoney(row.metrics.revenueCents)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatCostMetric(row.metrics.costPerLeadCents, row.metrics.spendCents, row.metrics.leads)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatCostMetric(row.metrics.costPerSaleCents, row.metrics.spendCents, row.metrics.won)}
                    </TableCell>
                    {offerte && <TableCell className="text-right tabular-nums">{(()=>{
                      const ids=new Set(row.leadIds);
                      const firmate=offerte.filter(q=>q.contact_id && ids.has(q.contact_id) && q.signed_at && !q.refused_at &&
                        !/^(cancelled|annullata|expired|scaduta|lost|rejected)$/.test(q.status??"") &&
                        (!finestra || (Date.parse(q.signed_at)>=Date.parse(finestra.da) && Date.parse(q.signed_at)<=Date.parse(finestra.a))));
                      const margini=firmate.map(quoteMarginCents);
                      const linked=firmate.map(q=>q.opportunity_id).filter(Boolean);
                      if(!row.metrics.spendCents || !margini.length || margini.includes(null) || new Set(linked).size!==linked.length) return "N/D";
                      return formatMoney(margini.reduce<number>((s,m)=>s+(m??0),0)-row.metrics.spendCents);
                    })()}</TableCell>}
                    <TableCell className="text-right tabular-nums">{formatRoas(row.metrics)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {compact && rows.length>6 && <button className="p-3 text-primary underline" onClick={()=>espandi(!tutte)}>{t(tutte?"Mostra le prime sei":"Mostra tutte le campagne")} · {rows.length}</button>}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function MetricTile({
  icon: Icon,
  label,
  value,
  loading,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  loading: boolean;
}) {
  return (
    <div className="rounded-lg border bg-white p-3">
      <div className="mb-2 flex items-center gap-2 text-xs font-medium uppercase text-slate-500">
        <Icon className="h-4 w-4 text-slate-400" />
        {label}
      </div>
      {loading ? <Skeleton className="h-7 w-24" /> : <p className="text-xl font-semibold text-slate-950">{value}</p>}
    </div>
  );
}

function PlatformBadge({ platform }: { platform: AdsSalesPlatform }) {
  if (platform === "google") {
    return <Badge className="bg-blue-100 text-blue-700 hover:bg-blue-100">Google</Badge>;
  }
  return <Badge className="bg-indigo-100 text-indigo-700 hover:bg-indigo-100">Meta</Badge>;
}

function formatMoney(cents: number) {
  if (!cents) return "0 €";
  return new Intl.NumberFormat(intlCampo(), {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: cents % 100 === 0 ? 0 : 2, useGrouping: "always" }).format(cents / 100);
}

function formatCostMetric(cents: number, spendCents: number, denominator: number) {
  if (denominator > 0 && spendCents === 0) return "N/D";
  return formatMoney(cents);
}

function formatRoas(metrics: { spendCents: number; roas: number }) {
  if (metrics.spendCents === 0) return "N/D";
  return `${metrics.roas.toFixed(2)}x`;
}
