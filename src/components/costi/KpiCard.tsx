/**
 * KpiCard — il riquadro statistica della sezione Costi.
 *
 * Nato nella tab Personale, ora condiviso con Spese fisse e Spese variabili
 * così le tre schede parlano la stessa lingua visiva: pannello piano,
 * etichetta maiuscola, numero grande, sottotitolo. Con `onClick`
 * diventa un filtro cliccabile (e `active` accende l'anello).
 */
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { PillolaVariazione } from "@/components/charts/grafici/comune";

export function KpiCard({
  label,
  value,
  sub,
  icon: Icon,
  onClick,
  active = false,
  variazione,
  compatta = false,
}: {
  label: string;
  value: string;
  sub?: string;
  icon: LucideIcon;
  /** Vecchio filo colorato a sinistra: non si disegna più (stile comune, 22/12/2026). */
  accent: string;
  /** Riquadro basso (cifra a 16px, sottotitolo su una riga): per le testate delle pagine di analisi. */
  compatta?: boolean;
  onClick?: () => void;
  active?: boolean;
  /** Pillola della variazione accanto al numero (es. sull'anno prima). */
  variazione?: { pct: number | null; piuEMeglio?: boolean; neutra?: boolean; nota?: string };
}) {
  const inner = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className={cn("font-medium uppercase tracking-wide text-muted-foreground", compatta ? "truncate text-[11px]" : "text-xs")}>
          {label}
        </span>
        <Icon className={cn("text-muted-foreground", compatta ? "h-3.5 w-3.5 shrink-0" : "h-4 w-4")} />
      </div>
      <div className={cn("flex flex-wrap items-center gap-x-2 gap-y-1", compatta ? "mt-0.5" : "mt-1")}>
        <span className={cn("font-semibold tabular-nums tracking-tight text-foreground", compatta ? "text-base" : "text-lg")}>{value}</span>
        {variazione && (
          <PillolaVariazione pct={variazione.pct} piuEMeglio={variazione.piuEMeglio} neutra={variazione.neutra} titolo={variazione.nota} />
        )}
      </div>
      {sub && <p className={cn("text-muted-foreground", compatta ? "truncate text-[11px] leading-4" : "mt-1 text-xs")} title={compatta ? sub : undefined}>{sub}</p>}
    </>
  );

  // 14/11/2026: colori del tema (anche scuro) ed entrata dal basso.
  const baseClass = cn("relative overflow-hidden rounded-xl border bg-card", compatta ? "px-3 py-2" : "p-3", "motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-1 motion-safe:duration-500 motion-safe:fill-mode-both");

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={cn(
          baseClass,
          "text-left transition-colors hover:border-orange-200",
          active && "border-orange-300 bg-orange-50 dark:bg-orange-500/15",
        )}
      >
        {inner}
      </button>
    );
  }
  return <div className={baseClass}>{inner}</div>;
}

/**
 * NavyStatCard — la card dei riepiloghi di Spese fisse, Spese variabili e Personale.
 * Con `chiaro` sta in un pannello `eic-riepilogo`; senza, resta quella in vetro per le
 * testate blu navy fuori da questa sezione. Con `onClick` filtra (arancio quando attiva).
 */
export function NavyStatCard({
  label,
  value,
  sub,
  icon: Icon,
  tone = "text-blue-100",
  onClick,
  active = false,
  variazione,
  chiaro = false,
}: {
  chiaro?: boolean;
  label: string;
  value: React.ReactNode;
  sub?: string;
  icon: LucideIcon;
  /** Colore dell'icona sul navy (es. text-orange-300 per gli allarmi). */
  tone?: string;
  onClick?: () => void;
  active?: boolean;
  /** Pillola della variazione accanto al numero (es. sull'anno prima). */
  variazione?: { pct: number | null; piuEMeglio?: boolean; neutra?: boolean; nota?: string };
}) {
  // Sul chiaro conta solo se chiede attenzione: gli altri colori del vetro diventano neutri.
  const allarme = /amber|orange-300|red|rose/.test(tone);
  const inner = (
    <div className="flex items-center gap-2 sm:gap-3">
      {/* L'icona solo da 1024 px: sotto, i tre riquadri affiancati non avevano spazio per la cifra. */}
      <span className={cn("hidden h-7 w-7 shrink-0 items-center justify-center rounded-lg border lg:flex", chiaro ? cn("bg-card", allarme ? "text-orange-600 dark:text-orange-300" : "text-muted-foreground") : cn("border-white/15 bg-white/10", tone))}>
        <Icon className="h-3.5 w-3.5" />
      </span>
      <span className="min-w-0">
        <span className={cn("block text-[10px] font-semibold uppercase tracking-wide sm:text-[11px]", chiaro ? "text-muted-foreground" : "text-blue-100")}>{label}</span>
        {/* 15/11/2026: la pillola va a capo invece di tagliare la cifra («263.0…»). */}
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
          <span className={cn("block whitespace-nowrap text-base font-semibold tabular-nums tracking-tight", chiaro ? "text-[color:var(--blu)]" : "text-white")}>{value}</span>
          {variazione && (
            <PillolaVariazione pct={variazione.pct} piuEMeglio={variazione.piuEMeglio} neutra={variazione.neutra} titolo={variazione.nota} suScuro={!chiaro} className="shrink-0" />
          )}
        </span>
        {sub && <span className={cn("block text-[11px] leading-4", chiaro ? "text-muted-foreground" : "text-blue-50/70")}>{sub}</span>}
      </span>
    </div>
  );
  // Compatto come i riquadri del riepilogo di Commesse (25/11/2026): cifre a 16px, riquadro basso.
  const base = cn("rounded-lg border px-2.5 py-1.5", chiaro ? "bg-slate-50/70 dark:bg-white/5" : "border-white/12 bg-white/9");
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={cn(base, "text-left transition-colors", chiaro ? "hover:border-orange-200 hover:bg-orange-50/50 dark:hover:bg-orange-500/10" : "hover:bg-white/15", active && (chiaro ? "border-orange-300 bg-orange-50 ring-1 ring-orange-200 dark:bg-orange-500/15" : "ring-2 ring-orange-400"))}
      >
        {inner}
      </button>
    );
  }
  return <div className={base}>{inner}</div>;
}
