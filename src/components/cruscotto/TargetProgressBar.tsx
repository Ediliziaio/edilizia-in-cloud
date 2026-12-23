import { memo } from "react";
import { cn } from "@/lib/utils";
import { fmtCur } from "@/components/marketing/dashboard/utils";
import { safeNumber } from "@/hooks/useCruscottoData";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  current: number;
  target: number;
  label: string;
}

export const TargetProgressBar = memo(function TargetProgressBar({ current, target, label }: Props) {
  const t = useT();
  const pct = target > 0 ? Math.min(100, (safeNumber(current) / target) * 100) : 0;
  const reached = current >= target;

  // Riquadro scuro dell'obiettivo, come nel Controllo di Gestione: la
  // percentuale grande, la barra che cresce, fatto / obiettivo / manca.
  const manca = Math.max(0, target - safeNumber(current));
  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{label}</span>
        <span className="text-xs text-muted-foreground">
          {reached ? t("Target raggiunto") : t("Mancano {manca}", { manca: fmtCur(manca) })}
        </span>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="text-3xl font-bold tabular-nums tracking-tight">{safeNumber(pct).toFixed(0)}%</span>
        <div
          className="h-2.5 min-w-[160px] flex-1 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(pct)}
          aria-label={label}
        >
          <div
            className={cn("cg-barra-cresce h-full rounded-full", reached ? "bg-emerald-500" : "bg-blue-500")}
            style={{ width: `${Math.max(2, pct)}%` }}
          />
        </div>
        <dl className="flex gap-5 text-[11px]">
          <div><dt className="text-muted-foreground">{t("Fatto")}</dt><dd className="font-semibold tabular-nums">{fmtCur(safeNumber(current))}</dd></div>
          <div><dt className="text-muted-foreground">{t("Obiettivo")}</dt><dd className="font-semibold tabular-nums">{fmtCur(target)}</dd></div>
        </dl>
      </div>
    </div>
  );
});
