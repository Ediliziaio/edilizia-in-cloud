import { useIsMobile } from "@/hooks/use-mobile";
import { TestataScheda } from "@/components/orders/TestataScheda";
import { ArrowLeft, Zap } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface RenderWizardHeaderProps {
  /** Optional handler for the "Indietro" link. If omitted, the link is hidden. */
  onBack?: () => void;
  /** Small uppercase eyebrow text above the main title. */
  eyebrow: string;
  /** Big bold title. */
  title: string;
  /**
   * Telefono: il titolo corto al posto dello slogan, che non ci sta
   * («Stesso bagno, nuove finit…»). Senza, si ricava dal badge:
   * «Render AI — Bagni» → «Render Bagni».
   */
  mobileTitle?: string;
  /** Subtitle / description below the title. */
  description?: string;
  /** Right-side pill, e.g. "Render AI — Tetti". */
  badgeLabel: string;
  /** Step labels rendered as the bottom stepper. Keep them short (1 word). */
  stepLabels: ReadonlyArray<string>;
  /** Current step (1-based). */
  currentStep: number;
  /** Accent color used for the progress dots. Defaults to orange. */
  accent?: "orange" | "red" | "blue" | "amber" | "emerald" | "violet" | "rose";
}

const ACCENT_DOT: Record<NonNullable<RenderWizardHeaderProps["accent"]>, string> = {
  orange: "bg-orange-400",
  red: "bg-red-400",
  blue: "bg-blue-400",
  amber: "bg-amber-400",
  emerald: "bg-emerald-400",
  violet: "bg-violet-400",
  rose: "bg-rose-400",
};

/**
 * Unified hero header for all "render AI" wizards: dark gradient banner with
 * back link, badge, title, description, and step indicator.
 *
 * Telefono: la testata di tutte le pagine, con «Passo · 2/6» sotto il titolo, e la barra sottile; niente
 * riquadro scuro, «Indietro» (c'è la freccia in alto), badge, occhiello,
 * descrizione né etichette dei passi che si accavallavano.
 */
export function RenderWizardHeader({
  onBack,
  eyebrow,
  title,
  mobileTitle,
  description,
  badgeLabel,
  stepLabels,
  currentStep,
  accent = "orange",
}: RenderWizardHeaderProps) {
  const t = useT();
  const telefono = useIsMobile();
  const dotClass = ACCENT_DOT[accent];
  const totalSteps = Math.max(stepLabels.length, 1);
  const safeCurrentStep = Math.min(Math.max(currentStep, 1), totalSteps);
  const visibleStepLabels = stepLabels.length > 0 ? stepLabels : [t("Step")];
  const progressValue = visibleStepLabels.length > 1
    ? ((safeCurrentStep - 1) / (visibleStepLabels.length - 1)) * 100
    : 0;

  if (telefono) return (
    <div className="mb-3">
      <TestataScheda titolo={mobileTitle ?? badgeLabel.replace(/^Render AI\s*—\s*/, "Render ")} indietro={onBack && { etichetta: t("Indietro"), onClick: onBack }}
        sotto={<span>{visibleStepLabels[safeCurrentStep - 1]} · {safeCurrentStep}/{totalSteps}</span>} />
      <Progress value={progressValue} className="mt-1.5 h-1 bg-slate-200 dark:bg-white/15" />
    </div>
  );

  return (
    <div className="eic-riepilogo mb-6 px-4 py-5 sm:px-5 max-md:mb-3 max-md:rounded-none max-md:border-0 max-md:bg-transparent max-md:p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 max-md:hidden">
        {onBack ? (
          <button
            type="button"
            onClick={onBack}
            className="flex min-h-9 items-center gap-1 rounded-md px-1 text-xs opacity-70 transition hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            {t("Indietro")}
          </button>
        ) : (
          <span />
        )}
        <Badge variant="secondary" className="max-w-full gap-1 bg-orange-50 text-orange-700 hover:bg-orange-100 dark:bg-orange-500/15 dark:text-orange-300">
          <Zap className="h-3 w-3" />
          <span className="truncate">{badgeLabel}</span>
        </Badge>
      </div>

      <div className="mt-3 flex flex-col gap-2 md:flex-row md:items-end md:justify-between max-md:mt-0 max-md:flex-row max-md:items-center max-md:justify-between">
        <div className="min-w-0">
          <div className="text-[11px] font-semibold uppercase tracking-widest opacity-70 max-md:hidden">
            {eyebrow}
          </div>
          <div className="text-2xl font-bold leading-tight break-words max-md:truncate max-md:text-lg">
            <span className="max-md:hidden">{title}</span>
            <span className="md:hidden">{mobileTitle ?? badgeLabel.replace(/^Render AI\s*—\s*/, "Render ")}</span>
          </div>
          {description && (
            <div className="mt-1 max-w-2xl text-sm text-muted-foreground max-md:hidden">{description}</div>
          )}
        </div>
        <div className="rounded-xl bg-muted px-3 py-2 text-xs text-muted-foreground shrink-0 max-md:rounded-full max-md:bg-muted max-md:px-2.5 max-md:py-1 max-md:text-[11px] max-md:font-medium max-md:text-muted-foreground">
          <span className="max-md:hidden">{t("Step {safeCurrentStep} / {totalSteps}", { safeCurrentStep: String(safeCurrentStep ?? ""), totalSteps: String(totalSteps ?? "") })}</span>
          <span className="md:hidden">
            {visibleStepLabels[safeCurrentStep - 1]} · {safeCurrentStep}/{totalSteps}
          </span>
        </div>
      </div>

      <div className="mt-4 max-md:mt-2">
        <Progress value={progressValue} className="h-1.5 bg-slate-200 dark:bg-white/15 max-md:h-1" />
        <div
          className="mt-2 grid gap-2 max-md:hidden"
          style={{ gridTemplateColumns: `repeat(${visibleStepLabels.length}, minmax(0, 1fr))` }}
        >
          {visibleStepLabels.map((label, index) => (
            <div key={`${label}-${index}`} className="min-w-0 text-center">
              <div
                className={cn(
                  "mx-auto mb-1 h-2 w-2 rounded-full transition-colors",
                  safeCurrentStep >= index + 1 ? dotClass : "bg-slate-300 dark:bg-white/30",
                )}
              />
              <div
                className={cn(
                  "truncate text-[10px] font-semibold leading-tight",
                  safeCurrentStep >= index + 1 ? "text-foreground" : "text-muted-foreground",
                )}
              >
                {label}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
