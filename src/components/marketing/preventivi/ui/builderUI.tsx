/**
 * Componenti UI condivisi per il preventivatore "classico" (lista, builder,
 * dettaglio). Replica la palette + struttura del wizard Fotovoltaico
 * (`src/lib/fotovoltaico/wizardUI.tsx`) ma con naming module-neutral, così
 * gli stessi pattern grafici sono utilizzabili anche dagli altri moduli vendita
 * (serramenti, tetti, ecc.) senza dipendenze cross-modulo.
 *
 * Convenzione colori (allineata al brand EiC):
 *   navy   = #1E3A5F  (primario / hero)
 *   orange = #F97316  (accent + CTA)
 *   amber  = #FBBF24  (gradiente CTA)
 *   green  = #16A34A  (success / margine ok)
 *   red    = #DC2626  (errore / margine sotto soglia)
 *   yellow = #FACC15  (warning)
 */

import { useIsMobile } from "@/hooks/use-mobile";
import { TestataScheda } from "@/components/orders/TestataScheda";
import { PostoComandi, type DatiNuovo } from "@/components/shared/TestataTelefono";
import { isValidElement, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { SelettoreFase } from "@/components/preventivatore/SelettoreFase";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

// ─── PAGE HEADER (titolo + chips + actions) ───────────────────────────────────

interface QuotePageHeaderProps {
  /** Numero progetto (es. "PV-2026-00128") */
  numero?: string | null;
  /** Stato badge (es. "Bozza", "Inviata") */
  stato?: ReactNode;
  /** Titolo principale */
  title: ReactNode;
  /** Sottotitolo (cliente · indirizzo) */
  subtitle?: ReactNode;
  /** Icona lead (lucide) wrappata in chip orange */
  icon?: ReactNode;
  /** Comando di navigazione accanto al titolo. */
  leading?: ReactNode;
  /** Action buttons (Salva, Invia, Modifica, ecc.) */
  actions?: ReactNode;
  /** Chip extra (in linea con numero/stato) */
  chips?: ReactNode;
  /** Stringa info ultima modifica */
  lastModified?: ReactNode;
  /** Tailwind extra */
  className?: string;
  /** Telefono: azioni sulla riga del titolo (per una o due icone), non su una riga loro. */
  azioniInRiga?: boolean;
  /** Telefono: niente titolo quando ripete la scheda già accesa in alto; restano le azioni. */
  titoloSoloDaComputer?: boolean;
  /** Telefono: niente etichetta col numero quando il titolo lo dice già. */
  numeroSoloDaComputer?: boolean;
  /** Mantiene il titolo su una riga dedicata quando le azioni sono numerose. */
  azioniSottoTitolo?: boolean;
  /** Testata bassa, con stato e cliente sulla stessa riga sotto il titolo. */
  compatta?: boolean;
  /** Senza riquadro, con l'icona e il titolo delle pagine dell'area azienda (`PaginaAzienda`). */
  pagina?: boolean;
  /** Da telefono: l'azione in evidenza, all'ultimo posto a destra come in tutte le pagine; `actions` va nel «⋯». */
  principale?: DatiNuovo | ReactNode;
}

/** La freccia della pagina, da dare alla testata da telefono. */
const frecciaDi = (n: ReactNode) => isValidElement<{ onClick?: () => void; "aria-label"?: string }>(n) && n.props.onClick
  ? { etichetta: n.props["aria-label"] ?? "", onClick: () => n.props.onClick?.() } : undefined;

export function QuotePageHeader({
  numero,
  stato,
  title,
  subtitle,
  icon,
  leading,
  actions,
  chips,
  lastModified,
  className,
  azioniInRiga,
  titoloSoloDaComputer,
  numeroSoloDaComputer,
  azioniSottoTitolo,
  compatta = false,
  pagina = false,
  principale,
}: QuotePageHeaderProps) {
  const telefono = useIsMobile();
  const dettagli = <>
    {numero && <span className={cn("font-mono bg-slate-100 text-slate-800 font-semibold px-2 py-0.5 rounded text-[11px]", numeroSoloDaComputer && "max-sm:hidden")}>{numero}</span>}
    {stato}{chips}{lastModified && <span>· {lastModified}</span>}
  </>;
  const conDettagli = numero || stato || chips || lastModified;
  if (telefono) return (
    <div data-ui="document-header" className="testata-documento">
      <PostoComandi.Provider value={null}>
        <TestataScheda titolo={title} indietro={frecciaDi(leading)} azioni={actions} nuovo={principale}
          sotto={(conDettagli || subtitle) && <>{dettagli}{subtitle && <span className="min-w-0 max-w-full">{subtitle}</span>}</>} />
      </PostoComandi.Provider>
    </div>
  );
  return (
    <div data-ui="document-header"
      className={cn(
        "rounded-2xl border border-slate-200 bg-white px-3 sm:px-6 pt-3 sm:pt-5 pb-3 sm:pb-5 shadow-sm",
        compatta && "rounded-xl px-3 py-2 sm:px-3 sm:py-2",
        pagina && "rounded-none border-0 bg-transparent p-0 shadow-none sm:p-0",
        className,
      )}
    >
      {!compatta && conDettagli && (
        <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500 mb-2">
          {dettagli}
        </div>
      )}
      <div className={cn("flex items-start justify-between gap-3 sm:gap-4 flex-wrap", azioniInRiga && "max-sm:flex-nowrap max-sm:items-center", azioniSottoTitolo && "flex-col")}>
        <div className={cn("flex items-start gap-2.5 sm:gap-3 min-w-0 flex-1 sm:min-w-[18rem]", pagina && "items-center gap-2 sm:gap-2", titoloSoloDaComputer && "max-sm:hidden")}>
          {leading && <div className="shrink-0 self-center">{leading}</div>}
          {icon && pagina && <span aria-hidden="true" className="eic-workspace-icon eic-icona-pagina max-sm:!hidden">{icon}</span>}
          {icon && !pagina && (
            // Sul telefono il quadratino-icona non dice niente e toglie spazio al titolo.
            <div className={cn("h-9 w-9 sm:h-10 sm:w-10 rounded-xl bg-gradient-to-br from-orange-500 to-eic-amber text-white flex items-center justify-center shrink-0 shadow-[0_4px_12px_rgba(249,115,22,0.3)] max-sm:hidden", compatta && "sm:h-9 sm:w-9")}>
              {icon}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <h1 className={cn("text-lg sm:text-2xl font-bold text-slate-900 tracking-tight leading-tight", compatta && "text-base sm:text-lg", pagina && "text-lg sm:text-xl", azioniSottoTitolo ? "whitespace-normal break-words" : compatta ? "break-words line-clamp-2" : "truncate")}>
              {title}
            </h1>
            {compatta && (conDettagli || subtitle) && <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">{dettagli}{subtitle && <span className="min-w-0 max-w-full">{subtitle}</span>}</div>}
            {!compatta && subtitle && (
              <p className="hidden sm:block text-slate-500 text-sm mt-1 truncate max-w-xl">
                {subtitle}
              </p>
            )}
          </div>
        </div>
        {actions && (
          <div className={cn("flex w-full sm:w-auto shrink-0 flex-wrap items-center justify-end gap-1.5 sm:gap-2", azioniInRiga && "max-sm:w-auto", azioniSottoTitolo && "sm:w-full border-t border-slate-100 pt-3")}>{actions}</div>
        )}
      </div>
    </div>
  );
}

// ─── CARD con accent orange (replica FvCard) ──────────────────────────────────

interface QuoteCardProps {
  title?: ReactNode;
  /** Icona accanto al titolo */
  icon?: ReactNode;
  /** Action a destra del titolo (link/bottone) */
  action?: ReactNode;
  /** Sottotitolo riga successiva al titolo */
  subtitle?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Padding ridotto */
  compact?: boolean;
  /** Nasconde l'header anche se title fornito (debug) */
  noHeader?: boolean;
  /** Telefono: niente titolo quando ripete il passo già acceso in alto. */
  titoloSoloDaComputer?: boolean;
}

export function QuoteCard({
  title,
  icon,
  action,
  subtitle,
  children,
  className,
  compact,
  noHeader,
  titoloSoloDaComputer,
}: QuoteCardProps) {
  return (
    <div data-ui="document-card"
      className={cn(
        "bg-white border border-slate-200 rounded-2xl shadow-sm transition-shadow hover:shadow-md",
        compact ? "p-4" : "p-4 sm:p-6",
        className,
      )}
    >
      {!noHeader && (title || action) && (
        <div className={cn("flex items-center justify-between gap-3 flex-wrap mb-3 sm:mb-4", titoloSoloDaComputer && "max-sm:hidden")}>
          {title && (
            <div className="min-w-0">
              <h3 className="text-[15px] font-bold text-slate-900 flex items-center gap-2.5">
                <span data-ui="card-barra" className="block w-1 h-4 rounded-sm bg-gradient-to-b from-orange-500 to-eic-amber" />
                {icon && <span className="text-orange-500">{icon}</span>}
                {title}
              </h3>
              {subtitle && (
                <p className="text-xs text-slate-500 mt-1 ml-3.5">{subtitle}</p>
              )}
            </div>
          )}
          {action && <div className="text-xs text-orange-600 font-semibold">{action}</div>}
        </div>
      )}
      {children}
    </div>
  );
}

// ─── KPI metric card (replica FvKpi) ──────────────────────────────────────────

type KpiVariant =
  | "default"
  | "orange"
  | "green"
  | "red"
  | "navy"
  | "blue"
  | "slate";

interface QuoteKpiProps {
  label: ReactNode;
  value: ReactNode;
  unit?: string;
  variant?: KpiVariant;
  hint?: ReactNode;
  icon?: ReactNode;
  /** Trend "up" verde / "down" rosso */
  trend?: { dir: "up" | "down"; text: string };
}

export function QuoteKpi({
  label,
  value,
  unit,
  variant = "default",
  hint,
  icon,
  trend,
}: QuoteKpiProps) {
  const valueColor: Record<KpiVariant, string> = {
    default: "text-slate-900",
    orange: "text-orange-600",
    green: "text-emerald-600",
    red: "text-red-600",
    navy: "text-slate-900",
    blue: "text-blue-600",
    slate: "text-slate-700",
  };
  const accentBar: Record<KpiVariant, string> = {
    default: "bg-slate-300",
    orange: "bg-gradient-to-b from-orange-500 to-eic-amber",
    green: "bg-emerald-500",
    red: "bg-red-500",
    navy: "bg-eic-navy",
    blue: "bg-blue-500",
    slate: "bg-slate-400",
  };
  const iconColor: Record<KpiVariant, string> = {
    default: "text-slate-400",
    orange: "text-orange-500",
    green: "text-emerald-500",
    red: "text-red-500",
    navy: "text-eic-navy",
    blue: "text-blue-500",
    slate: "text-slate-400",
  };

  return (
    <div
      className={cn(
        "relative bg-white border border-slate-200 rounded-xl p-4 transition-all overflow-hidden",
        "hover:-translate-y-0.5 hover:shadow-md hover:border-slate-300",
      )}
    >
      <span
        className={cn(
          "absolute left-0 top-3 bottom-3 w-1 rounded-r-sm",
          accentBar[variant],
        )}
      />
      <div className="pl-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="text-[11px] text-slate-500 font-semibold tracking-wider sm:uppercase">
            {label}
          </div>
          {icon && (
            <span className={cn("h-4 w-4 shrink-0", iconColor[variant])}>{icon}</span>
          )}
        </div>
        <div
          className={cn(
            "text-xl sm:text-2xl font-bold leading-tight tabular-nums mt-1",
            valueColor[variant],
          )}
        >
          {value}
          {unit && (
            <span className="text-sm text-slate-500 font-medium ml-1">{unit}</span>
          )}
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
        {hint && !trend && (
          <div className="text-[11px] text-slate-500 mt-1 truncate">{hint}</div>
        )}
      </div>
    </div>
  );
}

// ─── CALLOUT colored alert (replica FvCallout) ────────────────────────────────

type CalloutVariant = "info" | "success" | "warn" | "tip" | "error";

interface QuoteCalloutProps {
  variant?: CalloutVariant;
  icon?: ReactNode;
  title?: ReactNode;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}

export function QuoteCallout({
  variant = "info",
  icon,
  title,
  children,
  action,
  className,
}: QuoteCalloutProps) {
  const styles: Record<CalloutVariant, string> = {
    info: "bg-blue-50 border-l-blue-500 text-blue-900",
    success: "bg-emerald-50 border-l-emerald-500 text-emerald-900",
    warn: "bg-amber-50 border-l-amber-500 text-amber-900",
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
      className={cn(
        "rounded-lg border-l-[3px] px-4 py-3 flex gap-3 items-start text-sm",
        styles[variant],
        className,
      )}
    >
      <span className="text-base leading-none mt-0.5 shrink-0">
        {icon ?? defaultIcon[variant]}
      </span>
      <div className="flex-1 min-w-0">
        {title && <strong className="block mb-1">{title}</strong>}
        <div>{children}</div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

// ─── CHIP (pillola colore) — replica FvChip ───────────────────────────────────

type ChipVariant =
  | "default"
  | "green"
  | "orange"
  | "red"
  | "navy"
  | "purple"
  | "yellow"
  | "blue";

interface QuoteChipProps {
  variant?: ChipVariant;
  children: ReactNode;
  icon?: ReactNode;
  className?: string;
}

export function QuoteChip({
  variant = "default",
  children,
  icon,
  className,
}: QuoteChipProps) {
  const styles: Record<ChipVariant, string> = {
    default: "bg-slate-100 text-slate-700",
    green: "bg-emerald-100 text-emerald-800",
    orange: "bg-orange-100 text-orange-800",
    red: "bg-red-100 text-red-700",
    navy: "bg-blue-100 text-blue-900",
    purple: "bg-violet-100 text-violet-700",
    yellow: "bg-amber-100 text-amber-800",
    blue: "bg-blue-100 text-blue-700",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold",
        styles[variant],
        className,
      )}
    >
      {icon}
      {children}
    </span>
  );
}

// ─── STEPPER (replica visual del FvTabBar ma per inline form steps) ───────────

export interface QuoteStep {
  key: string;
  label: string;
  /** Etichetta corta per il telefono (tre passi affiancati senza scorrere). */
  labelBreve?: string;
  icon?: ReactNode;
}

interface QuoteStepperProps {
  completedSteps?: boolean[];
  steps: QuoteStep[];
  current: number;
  onSelect?: (idx: number) => void;
  /** Permette di saltare ai successivi (default: solo precedenti + corrente) */
  allowJumpForward?: boolean;
  className?: string;
  compatta?: boolean;
}

export function QuoteStepper({
  completedSteps,
  steps,
  current,
  onSelect,
  allowJumpForward,
  className,
  compatta = false,
}: QuoteStepperProps) {
  const t = useT();
  const completedCount = completedSteps?.filter(Boolean).length;
  const selezionabile = (indice: number) => indice <= current + 1 || Boolean(allowJumpForward);
  const pct = Math.round(((completedCount ?? (current + 1)) / steps.length) * 100);
  return (
    <div
      className={cn(
        "rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden",
        className,
      )}
    >
      <div className="flex lg:hidden">
        <SelettoreFase corrente={steps[current]?.key ?? ""} onSelect={(key) => onSelect?.(steps.findIndex((step) => step.key === key))}
          passi={steps.map((step, i) => ({
            ...step, breve: step.labelBreve, bloccato: !selezionabile(i),
            completato: completedSteps ? Boolean(completedSteps[i]) : i < current,
          }))} />
      </div>
      <div className="hidden gap-0 overflow-x-auto lg:flex">
        {steps.map((s, i) => {
          const isActive = i === current;
          const isCompleted = completedSteps ? !!completedSteps[i] : i < current;
          const isClickable = selezionabile(i);
          return (
            <button
              key={s.key}
              type="button"
              onClick={() => isClickable && onSelect?.(i)}
              disabled={!isClickable}
              className={cn(
                "shrink-0 flex items-center gap-2 sm:gap-2.5 px-3 sm:px-4 py-2.5 sm:py-3 border-b-[3px] border-transparent whitespace-nowrap transition-all text-sm font-medium",
                "tap-compact max-sm:min-w-0 max-sm:flex-1 max-sm:shrink max-sm:justify-center max-sm:gap-1.5 max-sm:px-1.5 max-sm:py-2 max-sm:text-xs",
                "hover:bg-slate-50",
                isActive && "border-orange-500 text-slate-900 bg-white font-semibold",
                isCompleted && !isActive && "text-slate-700",
                !isActive && !isCompleted && "text-slate-500",
                !isClickable &&
                  "opacity-45 cursor-not-allowed hover:bg-transparent",
                compatta && "min-h-11 gap-2 px-3 py-2 sm:gap-2 sm:px-3 sm:py-2",
              )}
              aria-current={isActive ? "step" : undefined}
            >
              <span
                className={cn(
                  "flex items-center justify-center w-6 h-6 rounded-full border text-[11px] font-bold flex-shrink-0 transition-all max-sm:h-5 max-sm:w-5 max-sm:text-[11px]",
                  !isActive &&
                    !isCompleted &&
                    "bg-slate-100 border-slate-300 text-slate-500",
                  isActive &&
                    "border-orange-500 text-white shadow-[0_2px_8px_rgba(249,115,22,0.4)] bg-gradient-to-br from-orange-500 to-eic-amber",
                  isCompleted &&
                    "bg-emerald-600 border-emerald-600 text-white",
                  compatta && "h-5 w-5",
                )}
              >
                {isCompleted ? "✓" : i + 1}
              </span>
              <span className="flex flex-col items-start leading-tight text-left">
                {!compatta && <span className="text-[10px] font-medium text-slate-400 uppercase tracking-wider hidden sm:inline">{t("Step {i}", { i: i + 1 })}</span>}
                <span className={s.labelBreve ? "max-sm:hidden" : undefined}>{s.label}</span>
                {s.labelBreve && <span className="sm:hidden">{s.labelBreve}</span>}
              </span>
            </button>
          );
        })}
      </div>
      {!compatta && <div className="hidden items-center gap-3 border-t border-slate-100 bg-slate-50 px-6 py-2 text-xs text-slate-500 lg:flex">
        <span className="shrink-0">
          <strong className="text-slate-900">{t("Step {current} di {n}", { current: current + 1, n: steps.length })}</strong>
          <span className="hidden sm:inline"> · {steps[current]?.label}</span>
        </span>
        <div className="flex-1 max-w-[240px] h-1 bg-slate-200 rounded-full overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-orange-500 to-eic-amber rounded-full transition-all duration-500"
            style={{ width: `${pct}%` }}
          />
        </div>
        <span className="hidden sm:inline">{completedCount == null ? t("{pct}% completato", { pct: String(pct ?? "") }) : t("{completedCount} di {n} sezioni compilate", { completedCount: String(completedCount ?? ""), n: steps.length })}</span>
      </div>}
    </div>
  );
}

// ─── HUB TAB BAR (la nav tab della pagina lista preventivi) ───────────────────

export interface HubTab {
  key: string;
  label: string;
  icon?: ReactNode;
  count?: number;
  badge?: ReactNode;
}

interface QuoteHubTabsProps {
  tabs: HubTab[];
  active: string;
  onSelect: (key: string) => void;
  className?: string;
}

export function QuoteHubTabs({
  tabs,
  active,
  onSelect,
  className,
}: QuoteHubTabsProps) {
  const tr = useT();
  // Pillole da 32px come le sezioni di Commesse (25/11/2026): prima linguette sottolineate
  // alte 65px. Il conteggio resta dentro la pillola.
  return (
    <div className={cn("rounded-xl border bg-card p-1", className)}>
      <nav
        className="flex min-h-0 flex-wrap items-center gap-1 px-0.5"
        role="tablist"
        aria-label={tr("Sezioni preventivi")}
      >
        {tabs.map((t) => {
          const isActive = t.key === active;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onSelect(t.key)}
              className={cn(
                "tap-compact relative flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm font-medium whitespace-nowrap transition-all",
                isActive
                  ? "bg-orange-50 text-[color:var(--blu)] font-semibold ring-1 ring-orange-100 dark:bg-orange-500/15 dark:text-white dark:ring-orange-500/40"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {t.icon && (
                <span
                  className={cn(
                    "flex h-4 w-4 shrink-0 items-center justify-center",
                    isActive ? "segno-marchio text-orange-500" : "text-slate-400",
                  )}
                >
                  {t.icon}
                </span>
              )}
              <span>{t.label}</span>
              {typeof t.count === "number" && (
                <span
                  className={cn(
                    "text-[10px] font-bold px-1.5 py-0.5 rounded-full tabular-nums",
                    isActive
                      ? "bg-orange-100 text-orange-700"
                      : "bg-slate-100 text-slate-500",
                  )}
                >
                  {t.count}
                </span>
              )}
              {t.badge}
            </button>
          );
        })}
      </nav>
    </div>
  );
}

// ─── STICKY ACTION BAR (sticky bottom con prev/next/save) ─────────────────────

interface QuoteActionBarProps {
  /** Lato sinistro (es. info save / total) */
  left?: ReactNode;
  /** Lato destro (azioni) */
  right?: ReactNode;
  /** Stato auto-save */
  saveState?: "idle" | "saving" | "saved" | "error";
  /** Tailwind extra (es. lg:left-[280px]) */
  className?: string;
  /** Indicatore numero progetto in alto a sx */
  numero?: string | null;
  /** Stringa "Ultimo salvataggio…" */
  lastSaveText?: string;
}

export function QuoteActionBar({
  left,
  right,
  saveState,
  className,
  numero,
  lastSaveText,
}: QuoteActionBarProps) {
  const t = useT();
  return (
    <div
      className={cn(
        "fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 shadow-[0_-4px_12px_rgba(15,23,42,0.06)]",
        className,
      )}
    >
      <div className="max-w-[1600px] mx-auto px-4 sm:px-6 py-3 flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3 text-xs text-slate-500 min-w-0 flex-wrap">
          {saveState === "saving" && (
            <span className="flex items-center gap-1.5 text-blue-600 font-medium">
              <Loader2 className="h-3 w-3 animate-spin" /> {t("Salvataggio…")}
            </span>
          )}
          {saveState === "saved" && (
            <span className="flex items-center gap-1.5 text-emerald-600 font-medium">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              {t("Salvato automaticamente")}
            </span>
          )}
          {saveState === "error" && (
            <span className="flex items-center gap-1.5 text-red-600 font-medium">
              <span className="w-2 h-2 rounded-full bg-red-500" /> {t("Errore salvataggio")}
            </span>
          )}
          {saveState === "idle" && (
            <span className="flex items-center gap-1.5 text-slate-400">
              <span className="w-2 h-2 rounded-full bg-slate-300" /> {t("Pronto")}
            </span>
          )}
          {lastSaveText && <span>· {lastSaveText}</span>}
          {numero && (
            <span>
              · <code className="font-mono text-[11px]">{numero}</code>
            </span>
          )}
          {left}
        </div>
        <div className="flex gap-2 items-center flex-wrap">{right}</div>
      </div>
    </div>
  );
}

// ─── PRIMARY CTA gradient orange ──────────────────────────────────────────────

interface QuotePrimaryButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  loading?: boolean;
  size?: "sm" | "md" | "lg";
}

/** Bottone principale gradient orange→amber, usabile come "Avanti", "Salva", "Genera PDF" */
export function QuotePrimaryButton({
  loading,
  size = "md",
  className,
  children,
  disabled,
  ...rest
}: QuotePrimaryButtonProps) {
  const t = useT();
  const sizeCls =
    size === "sm"
      ? "px-3 py-1.5 text-xs"
      : size === "lg"
        ? "px-6 py-3 text-base"
        : "px-4 py-2 text-sm";
  return (
    <button
      type="button"
      disabled={loading || disabled}
      className={cn(
        "inline-flex items-center gap-2 font-bold rounded-lg text-white transition-all",
        "bg-gradient-to-br from-orange-500 to-eic-amber shadow-[0_4px_12px_rgba(249,115,22,0.3)]",
        "hover:-translate-y-px hover:shadow-[0_6px_16px_rgba(249,115,22,0.4)]",
        "disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:translate-y-0 disabled:shadow-none",
        sizeCls,
        className,
      )}
      {...rest}
    >
      {loading ? (
        <>
          <Loader2 className="h-4 w-4 animate-spin" />
          <span>{t("Attendere…")}</span>
        </>
      ) : (
        children
      )}
    </button>
  );
}
