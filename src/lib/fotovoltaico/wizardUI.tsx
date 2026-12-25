/**
 * Componenti UI condivisi del wizard Fotovoltaico (replica mockup v2 EiC).
 * Estratti dal wizard principale per mantenere FotovoltaicoWizard.tsx leggibile.
 *
 * Convenzione colori (allineata al mockup):
 *   navy   = #1E3A5F  (primario)
 *   navy-l = #2C5184  (gradiente)
 *   orange = #F97316  (accent + CTA)
 *   green  = #16A34A  (success / completato)
 *   red    = #DC2626  (errore)
 *   yellow = #FACC15  (warning)
 */

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

// ─── FASI ─────────────────────────────────────────────────────────────────────

export interface FvTabDef {
  /** Numero fase 1..N */
  num: number;
  /** Etichetta breve (es. "Cliente") */
  label: string;
  /** Categoria (es. "Fase 1") */
  small?: string;
  /** Telefono: nome corto nella pillola (es. «Finanza» per «Anteprima finanziaria»). */
  breve?: string;
}

/**
 * Le fasi che non si aprono ancora: aperte quelle fatte, quella dopo la corrente e quella dopo una già fatta
 * (chi torna indietro a correggere rientra da dov'era).
 */
export function fasiChiuseFv(tabs: readonly FvTabDef[], corrente: number, fatte: ReadonlySet<number>): Set<string> {
  const dopo = tabs.find((f) => f.num > corrente)?.num;
  return new Set(tabs
    .filter((f, i) => !(fatte.has(f.num) || f.num <= corrente || f.num === dopo || (i > 0 && fatte.has(tabs[i - 1].num))))
    .map((f) => String(f.num)));
}

// ─── PANNELLO STEP (titolo + sottotitolo dei contenuti) ───────────────────────

interface FvPanelTitleProps {
  step: number;
  totalSteps: number;
  title: string;
  subtitle?: ReactNode;
}

export function FvPanelTitle({ step, totalSteps: _totalSteps, title, subtitle }: FvPanelTitleProps) {
  const t = useT();
  return (
    // Telefono no: «Fase N — …» ripete il passo già acceso in alto.
    <div className="mb-4 max-lg:sr-only">
      <h2 className="text-lg font-semibold text-slate-900 mb-0.5 max-md:mb-0 max-md:text-base">
        {t("Fase {n} — {titolo}", { n: step, titolo: title })}
      </h2>
      {subtitle && <p className="text-sm text-slate-500 max-md:hidden">{subtitle}</p>}
    </div>
  );
}

// ─── CARD (replica .card mockup con orange-bar h3) ────────────────────────────

interface FvCardProps {
  title?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Padding ridotto (es. liste compatte) */
  compact?: boolean;
}

export function FvCard({ title, action, children, className, compact }: FvCardProps) {
  return (
    <div
      className={cn(
        "bg-white border border-slate-200 rounded-2xl shadow-sm",
        compact ? "p-4" : "p-5 sm:p-6",
        // Telefono: meno cornice attorno ai dati; min-w-0 perché nelle griglie a una
        // colonna un testo lungo (il nome del pannello) allargava la scheda oltre lo schermo.
        "max-md:p-3.5 max-md:min-w-0",
        className,
      )}
    >
      {(title || action) && (
        <div className="flex items-center justify-between mb-4 gap-3 flex-wrap max-md:mb-2">
          {title && (
            <h3 className="text-[15px] font-bold text-slate-900 flex items-center gap-2.5 max-md:text-sm">
              <span className="block w-1 h-4 rounded-sm bg-gradient-to-b from-orange-500 to-eic-amber" />
              {title}
            </h3>
          )}
          {action && <div className="text-xs text-orange-600 font-semibold">{action}</div>}
        </div>
      )}
      {children}
    </div>
  );
}

// ─── KPI BLOCK (replica .kpi mockup) ──────────────────────────────────────────

interface FvKpiProps {
  label: string;
  value: ReactNode;
  unit?: string;
  variant?: "default" | "orange" | "green" | "red" | "navy";
  hint?: ReactNode;
  trend?: { dir: "up" | "down"; text: string };
  className?: string;
}

export function FvKpi({ label, value, unit, variant = "default", hint, trend, className }: FvKpiProps) {
  const valueColor = {
    default: "text-slate-900",
    orange: "text-orange-600",
    green: "text-emerald-600",
    red: "text-red-600",
    navy: "text-slate-900",
  }[variant];

  return (
    <div className={cn("bg-white border border-slate-200 rounded-xl p-4 max-md:px-3 max-md:py-2.5", className)}>
      {/* Sprint 3 #20: su mobile (sm:) toglie uppercase aggressivo per leggibilità */}
      <div className="text-[11px] text-slate-500 font-semibold tracking-wider mb-1.5 sm:uppercase max-md:mb-0.5">
        {label}
      </div>
      <div className={cn("text-xl sm:text-2xl font-bold leading-tight tabular-nums max-md:text-lg xl:max-[1535px]:text-xl", valueColor)}>
        {value}
        {unit && <span className="text-sm text-slate-500 font-medium ml-1">{unit}</span>}
      </div>
      {trend && (
        <div
          className={cn(
            "mt-1 text-[11px] font-semibold flex items-center gap-1",
            trend.dir === "up" ? "text-emerald-600" : "text-red-600",
          )}
        >
          {trend.dir === "up" ? "↑" : "↓"} {trend.text}
        </div>
      )}
      {hint && !trend && <div className="text-[11px] text-slate-500 mt-1 max-md:hidden">{hint}</div>}
    </div>
  );
}

// ─── CALLOUT (info / success / warn / tip) ────────────────────────────────────

type CalloutVariant = "info" | "success" | "warn" | "tip" | "error";

interface FvCalloutProps {
  variant?: CalloutVariant;
  icon?: ReactNode;
  title?: ReactNode;
  children: ReactNode;
  action?: ReactNode;
}

export function FvCallout({ variant = "info", icon, title, children, action }: FvCalloutProps) {
  const styles: Record<CalloutVariant, string> = {
    info: "bg-blue-50 border-l-blue-500 text-blue-900",
    success: "bg-emerald-50 border-l-emerald-500 text-emerald-900",
    warn: "bg-orange-50 border-l-orange-500 text-orange-900",
    tip: "bg-orange-50 border-l-orange-500 text-orange-900",
    error: "bg-red-50 border-l-red-500 text-red-900",
  };
  const defaultIcon: Record<CalloutVariant, string> = {
    info: "ℹ",
    success: "✓",
    warn: "⚠",
    tip: "★",
    error: "✕",
  };
  return (
    <div
      role="status"
      className={cn("rounded-lg border-l-[3px] px-4 py-3 flex gap-3 items-start text-sm", styles[variant])}
    >
      <span className="text-base leading-none mt-0.5">{icon ?? defaultIcon[variant]}</span>
      <div className="flex-1 min-w-0">
        {title && <strong className="block mb-1">{title}</strong>}
        <div>{children}</div>
      </div>
      {action && <div>{action}</div>}
    </div>
  );
}

// ─── CHIP (pillola stato / etichetta) ─────────────────────────────────────────

type ChipVariant = "default" | "green" | "orange" | "red" | "navy" | "purple" | "yellow";

interface FvChipProps {
  variant?: ChipVariant;
  children: ReactNode;
  icon?: ReactNode;
}

export function FvChip({ variant = "default", children, icon }: FvChipProps) {
  const styles: Record<ChipVariant, string> = {
    default: "bg-slate-100 text-slate-700",
    green: "bg-emerald-100 text-emerald-800",
    orange: "bg-orange-100 text-orange-800",
    red: "bg-red-100 text-red-700",
    navy: "bg-blue-100 text-blue-900",
    purple: "bg-violet-100 text-violet-700",
    yellow: "bg-orange-100 text-orange-800",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold",
        styles[variant],
      )}
    >
      {icon}
      {children}
    </span>
  );
}

// ─── FADE-IN WRAPPER per tab pane ─────────────────────────────────────────────

export function FvTabPane({ children, keyValue }: { children: ReactNode; keyValue: number | string }) {
  // Re-render con key fa partire l'animazione fadeIn dal CSS globale
  return (
    <div key={keyValue} className="animate-fv-fade-in">
      {children}
    </div>
  );
}
