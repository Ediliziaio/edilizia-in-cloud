import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { Pannello, Vuoto } from "@/components/dashboard/PezziCruscotti";
import { CosaConta, Piattaforma, TABELLA_REPORT, numeroReport, percentoReport, useDurata } from "@/components/reporting/PezziReport";
import type { FinestraAds } from "@/lib/reporting/reportRows";
import { AlertTriangle, Clock, PhoneCall, Target, Timer, Users } from "lucide-react";

import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/contexts/AuthContext";
import { useAdsCallCenterReport } from "@/hooks/useAdsCallCenterReport";
import type {
  AdsCallCenterProviderFilter,
} from "@/lib/reporting/adsCallCenterReport";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function AdsCallCenterReportPanel({
  provider = "all",
  daysBack = 180, finestra,
  compact = false,
  className,
}: {
  provider?: AdsCallCenterProviderFilter;
  daysBack?: number; finestra?: FinestraAds;
  compact?: boolean;
  className?: string;
}) {
  const t = useT();
  const durata = useDurata();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const { rows, totals, isLoading, error, refetch } = useAdsCallCenterReport({ companyId, provider, daysBack, finestra });
  const visibleRows = compact ? rows.slice(0, 6) : rows;

  if (error) return <div role="alert" className="flex items-center gap-2 rounded-lg border p-3 text-sm">
    <AlertTriangle className="size-4" /> {t("Dati delle campagne non disponibili")}
    <button className="underline" onClick={() => void refetch()}>{t("Riprova")}</button>
  </div>;
  return (
    <Pannello icona={PhoneCall} titolo={t("Chiamate ai contatti delle campagne")} nota={finestra ? undefined : t("Ultimi {daysBack} giorni", { daysBack })} tinta="arancio" className={className}>
      <div className="space-y-3">
        <FasciaNumeri>
          <MetricTile icon={Users} label={t("Contatti")} value={String(totals.leads)} loading={isLoading} />
          <MetricTile icon={PhoneCall} label={t("Chiamati")} value={conQuota(totals.calledLeads, totals.calledRatePct)} loading={isLoading} />
          <MetricTile icon={Target} label={t("Risposte")} value={conQuota(totals.answeredLeads, totals.contactRatePct)} loading={isLoading} />
          <MetricTile icon={Clock} label={t("Tempo alla prima chiamata")} value={totals.speedSamples ? durata(totals.avgSpeedToLeadMin) : "—"} loading={isLoading} />
          {!compact && (
            <>
              <MetricTile icon={PhoneCall} label={t("Tentativi per contatto")} value={numeroReport(totals.attemptsPerLead)} loading={isLoading} />
              <MetricTile icon={Timer} label={t("Durata media risposta")} value={totals.answeredDurationSamples ? durata(totals.avgAnsweredDurationMin) : "—"} loading={isLoading} />
              <MetricTile icon={Target} label={t("Appuntamenti")} value={String(totals.appointments)} loading={isLoading} />
              <MetricTile icon={Target} label={t("% appuntamenti")} value={percentoReport(totals.appointmentRatePct)} loading={isLoading} />
            </>
          )}
        </FasciaNumeri>
        <CosaConta voci={["contattiCampagne"]} />

        {isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : visibleRows.length === 0 ? (
          <Vuoto>
            {t("Nessun contatto arrivato dalle campagne nel periodo.")}
          </Vuoto>
        ) : (
          <div className={TABELLA_REPORT}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("Piattaforma")}</TableHead>
                  <TableHead>{t("Campagna")}</TableHead>
                  <TableHead>{t("Sorgente")}</TableHead>
                  <TableHead className="text-right">{t("Contatti")}</TableHead>
                  <TableHead className="text-right">{t("Chiamati")}</TableHead>
                  <TableHead className="text-right">{t("Risposte")}</TableHead>
                  <TableHead className="text-right" title={t("Contatti che hanno risposto ogni 100")}>{t("% risposta")}</TableHead>
                  <TableHead className="text-right">{t("Tentativi")}</TableHead>
                  <TableHead className="text-right">{t("Prima chiamata")}</TableHead>
                  <TableHead className="text-right">{t("Appuntamenti")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleRows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>
                      <Piattaforma nome={row.platform} />
                    </TableCell>
                    <TableCell><span className="block max-w-[22rem] truncate font-medium" title={row.campaignName}>{row.campaignName}</span></TableCell>
                    <TableCell className="text-xs text-muted-foreground">{row.sourceLabel}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.metrics.leads}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.metrics.calledLeads}</TableCell>
                    <TableCell className="text-right tabular-nums font-medium">{row.metrics.answeredLeads}</TableCell>
                    <TableCell className="text-right tabular-nums">{percentoReport(row.metrics.contactRatePct)}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.metrics.totalCalls}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.metrics.speedSamples ? durata(row.metrics.avgSpeedToLeadMin) : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.metrics.appointments}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </Pannello>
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
  return <Dato nome={label} valore={value} icona={Icon} inAttesa={loading} />;
}

/** «12 (40%)», oppure solo «0» quando non ci sono lead su cui calcolare la quota. */
function conQuota(n: number, quota: number | null) {
  return quota == null ? String(n) : `${n} (${percentoReport(quota)})`;
}
