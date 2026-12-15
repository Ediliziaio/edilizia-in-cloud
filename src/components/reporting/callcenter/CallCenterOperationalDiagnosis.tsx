import { AlertTriangle, CheckCircle2, Clock, ListChecks, PhoneOff, Target, TimerReset } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  buildCallCenterOperationalDiagnosis,
  type CallCenterDiagnosisSeverity,
} from "@/lib/reporting/callCenterOperations";
import type { CallCenterKPI } from "@/hooks/useCallCenterReport";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const SEVERITY_STYLES: Record<CallCenterDiagnosisSeverity, { badge: string; icon: string; border: string }> = {
  good: {
    badge: "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200 dark:text-emerald-400",
    icon: "text-emerald-600",
    border: "border-emerald-200 bg-emerald-50/50 dark:border-emerald-500/30 dark:bg-emerald-500/10",
  },
  info: {
    badge: "border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-200",
    icon: "text-sky-600",
    border: "border-sky-200 bg-sky-50/50 dark:border-sky-500/30 dark:bg-sky-500/10",
  },
  warning: {
    badge: "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200",
    icon: "text-amber-600",
    border: "border-amber-200 bg-amber-50/50 dark:border-amber-500/30 dark:bg-amber-500/10",
  },
  critical: {
    badge: "border-red-200 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200 dark:text-red-400",
    icon: "text-red-600",
    border: "border-red-200 bg-red-50/50 dark:border-red-500/30 dark:bg-red-500/10",
  },
};

export function CallCenterOperationalDiagnosis({
  kpi,
  isLoading,
}: {
  kpi: CallCenterKPI | null;
  isLoading: boolean;
}) {
  const t = useT();
  if (isLoading) {
    return (
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2 text-lg max-sm:text-sm">
                <ListChecks className="h-5 w-5 text-sky-600 max-sm:hidden" />
                {t("Diagnosi operativa chiamate")}
              </CardTitle>
              <CardDescription className="max-sm:hidden">
                {t("Lettura immediata di backlog, SLA e priorità da correggere prima dei grafici.")}
              </CardDescription>
            </div>
            <Badge variant="outline" className="w-fit border-border bg-card text-muted-foreground">
              {t("Caricamento")}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-4">
            <LoadingTile label={t("Lead da lavorare")} />
            <LoadingTile label={t("Lavorati senza risposta")} />
            <LoadingTile label={t("Lead non contattati")} />
            <LoadingTile label={t("Rischio principale")} />
          </div>
          <div className="grid gap-3 lg:grid-cols-[1.2fr_0.8fr]">
            <div className="rounded-lg border bg-card p-4">
              <h3 className="mb-3 text-sm font-semibold text-foreground">{t("Azioni consigliate")}</h3>
              <Skeleton className="h-16 rounded-md" />
            </div>
            <div className="rounded-lg border bg-card p-4">
              <h3 className="mb-3 text-sm font-semibold text-foreground">{t("SLA operativo consigliato")}</h3>
              <div className="space-y-2">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-11/12" />
                <Skeleton className="h-4 w-10/12" />
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (!kpi?.lead_assegnati) return <p className="rounded-lg bg-muted p-3 text-sm">{t("Valutazione non disponibile. Nessun lead assegnato nel periodo.")}</p>;
  const diagnosis = buildCallCenterOperationalDiagnosis(kpi);
  const healthStyle = SEVERITY_STYLES[diagnosis.healthSeverity];

  return (
    // Telefono: titolo e stato su una riga, i quattro numeri 2×2, le azioni senza spiegazione; lo SLA consigliato resta al computer.
    <Card className={cn("border-border", healthStyle.border)}>
      <CardHeader className="pb-3 max-sm:p-3 max-sm:pb-2">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between max-sm:flex-row max-sm:items-center max-sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2 text-lg max-sm:text-sm">
              <ListChecks className={cn("h-5 w-5 max-sm:hidden", healthStyle.icon)} />
              {t("Diagnosi operativa chiamate")}
            </CardTitle>
            <CardDescription className="max-sm:hidden">
              {t("Lettura immediata di backlog, SLA e priorità da correggere prima dei grafici.")}
            </CardDescription>
          </div>
          <Badge variant="outline" className={cn("w-fit", healthStyle.badge)}>
            {t(diagnosis.healthLabel)} · {diagnosis.healthScore}/100
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="space-y-4 max-sm:space-y-2 max-sm:p-3 max-sm:pt-0">
        <div className="grid gap-3 md:grid-cols-4 max-sm:grid-cols-2 max-sm:gap-2">
          <DiagnosisTile
            icon={PhoneOff}
            label={t("Lead da lavorare")}
            value={String(diagnosis.unworkedLeads)}
            detail={t("Assegnati senza chiamata")}
            severity={diagnosis.unworkedLeads > 0 ? "warning" : "good"}
          />
          <DiagnosisTile
            icon={Target}
            label={t("Lavorati senza risposta")}
            value={String(diagnosis.workedNoAnswerLeads)}
            detail={t("Serve richiamo mirato")}
            severity={diagnosis.workedNoAnswerLeads > 0 ? "warning" : "good"}
          />
          <DiagnosisTile
            icon={Clock}
            label={t("Lead non contattati")}
            value={String(diagnosis.missedContactLeads)}
            detail={t("Gap sul tasso contatto")}
            severity={diagnosis.missedContactLeads > 0 ? "warning" : "good"}
          />
          <DiagnosisTile
            icon={TimerReset}
            label={t("Rischio principale")}
            value={t(diagnosis.healthLabel)}
            detail={t(diagnosis.primaryRisk)}
            severity={diagnosis.healthSeverity}
          />
        </div>

        <div className="grid gap-3 lg:grid-cols-[1.2fr_0.8fr]">
          <div className="rounded-lg border bg-card p-4 max-sm:border-0 max-sm:bg-transparent max-sm:p-0">
            <div className="mb-3 flex items-center gap-2 max-sm:mb-1.5">
              <AlertTriangle className="h-4 w-4 text-amber-600 max-sm:hidden" />
              <h3 className="text-sm font-semibold text-foreground max-sm:text-[13px]">{t("Azioni consigliate")}</h3>
            </div>
            <div className="space-y-2 max-sm:space-y-1.5">
              {diagnosis.actions.map((action) => {
                const style = SEVERITY_STYLES[action.severity];
                return (
                  <div key={action.key} className="flex gap-3 rounded-md border border-border/60 bg-muted/50/60 p-3 max-sm:gap-2 max-sm:bg-white max-sm:px-2.5 max-sm:py-2">
                    <CheckCircle2 className={cn("mt-0.5 h-4 w-4 shrink-0", style.icon)} />
                    <div className="max-sm:min-w-0 max-sm:flex-1">
                      <div className="flex flex-wrap items-center gap-2 max-sm:flex-nowrap max-sm:justify-between">
                        <p className="text-sm font-medium text-foreground max-sm:text-[13px] max-sm:leading-tight">{t(action.title)}</p>
                        <Badge variant="outline" className={cn("text-[11px] max-sm:shrink-0 max-sm:px-1.5", style.badge)}>
                          {t(severityLabel(action.severity))}
                        </Badge>
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground max-sm:hidden">{t(action.detail)}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="rounded-lg border bg-card p-4 max-sm:hidden">
            <h3 className="mb-3 text-sm font-semibold text-foreground">{t("SLA operativo consigliato")}</h3>
            <ul className="space-y-2 text-sm text-muted-foreground">
              <li className="flex items-start gap-2">
                <span className="mt-2 h-1.5 w-1.5 rounded-full bg-emerald-500" />
                {t("Prima chiamata entro 5 minuti dal lead.")}
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-2 h-1.5 w-1.5 rounded-full bg-emerald-500" />
                {t("Almeno 3 tentativi nelle prime 24 ore.")}
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-2 h-1.5 w-1.5 rounded-full bg-emerald-500" />
                {t("Tasso contatto sopra il 60%.")}
              </li>
              <li className="flex items-start gap-2">
                <span className="mt-2 h-1.5 w-1.5 rounded-full bg-emerald-500" />
                {t("Appuntamenti sopra il 20% dei contattati.")}
              </li>
            </ul>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

function DiagnosisTile({
  icon: Icon,
  label,
  value,
  detail,
  severity,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  detail: string;
  severity: CallCenterDiagnosisSeverity;
}) {
  const style = SEVERITY_STYLES[severity];
  return (
    <div className="rounded-lg border bg-card p-3 max-sm:min-w-0 max-sm:px-2.5 max-sm:py-2">
      <div className="mb-2 flex items-center justify-between gap-2 max-sm:mb-0.5">
        <p className="text-xs font-medium uppercase text-muted-foreground max-sm:line-clamp-2 max-sm:text-[11px] max-sm:normal-case max-sm:leading-tight">{label}</p>
        <Icon className={cn("h-4 w-4 max-sm:hidden", style.icon)} />
      </div>
      <p className="text-xl font-semibold text-foreground max-sm:truncate max-sm:text-base">{value}</p>
      <p className="mt-1 line-clamp-2 text-xs text-muted-foreground max-sm:hidden">{detail}</p>
    </div>
  );
}

function LoadingTile({ label }: { label: string }) {
  return (
    <div className="rounded-lg border bg-card p-3">
      <p className="mb-2 text-xs font-medium uppercase text-muted-foreground">{label}</p>
      <Skeleton className="h-7 w-16" />
      <Skeleton className="mt-2 h-3 w-28" />
    </div>
  );
}

function severityLabel(severity: CallCenterDiagnosisSeverity) {
  if (severity === "critical") return "Critico";
  if (severity === "warning") return "Attenzione";
  if (severity === "good") return "Ok";
  return "Info";
}
