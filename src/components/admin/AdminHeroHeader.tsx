/**
 * AdminHeroHeader — header riusabile per le pagine admin, stesso linguaggio del
 * Cruscotto Aziendale (brand): fascia navy #173b67, icona in box gradient
 * arancione→ambra, titolo grande, sottotitolo, azioni a destra.
 *
 * Coerenza UX cross-pagina: l'utente impara la shell una volta e la riconosce
 * ovunque (Aziende, Fatturato, Operazioni, CS, AI, …). I bottoni delle actions
 * hanno sfondo proprio (outline chiaro / primary) → restano leggibili su navy.
 */
import type { LucideIcon } from "lucide-react";
import { HeroAurora } from "@/components/admin/HeroAurora";
import { cn } from "@/lib/utils";

interface AdminHeroHeaderProps {
  icon: LucideIcon;
  title: string;
  subtitle?: string;
  /** Slot per i bottoni (Filtri, Esporta, Nuova X, ecc.). */
  actions?: React.ReactNode;
  /** Slot opzionale per badge/info inline accanto al titolo (es. "33 aziende"). */
  inlineBadge?: React.ReactNode;
  /** Fascia bassa, per le pagine dove conta l'elenco sotto. */
  compact?: boolean;
  /** Numeri chiave nella fascia, dal computer in su: riempiono spazio che era vuoto. */
  numeri?: { nome: string; valore: string; spiega?: string; variazione?: { testo: string; su: boolean } }[];
}

export function AdminHeroHeader({
  icon: Icon,
  title,
  subtitle,
  actions,
  inlineBadge,
  compact = false,
  numeri = [],
}: AdminHeroHeaderProps) {
  return (
    <div className={cn("relative overflow-hidden rounded-2xl border border-slate-200 bg-eic-navy-deep text-white shadow-sm dark:border-slate-800", compact ? "px-3 py-2.5 md:px-4" : "p-4 md:p-5")}>
      <HeroAurora />
      <div className={cn("relative z-10 flex gap-3 md:flex-row md:items-center md:justify-between md:gap-4", compact ? "flex-row items-center justify-between" : "flex-col")}>
        <div className={cn("flex gap-3 min-w-0", compact ? "items-center" : "items-start")}>
          <div
            aria-hidden="true"
            className={cn("grid shrink-0 place-items-center rounded-xl bg-gradient-to-br from-orange-500 to-eic-amber text-white shadow-sm", compact ? "h-9 w-9" : "h-11 w-11")}
          >
            <Icon className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-bold tracking-tight text-white md:text-xl">{title}</h1>
              {inlineBadge}
            </div>
            {subtitle ? (
              <p className="mt-1 text-sm leading-5 text-blue-50/80">{subtitle}</p>
            ) : null}
          </div>
        </div>
        {numeri.length > 0 && (
          <dl className="hidden min-w-0 flex-1 items-center justify-end gap-6 lg:flex">
            {numeri.map(({ nome, valore, spiega, variazione }, i) => (
              <div key={nome} title={spiega} className={cn("flex flex-col-reverse whitespace-nowrap text-right leading-tight", i > 2 && "hidden xl:flex")}>
                <dt className="text-[11px] text-blue-50/80">{nome}</dt>
                <dd className="text-sm font-semibold tabular-nums text-white">{valore}{variazione && <span className={cn("ml-1.5 text-[11px]", variazione.su ? "text-emerald-300" : "text-red-300")}>{variazione.testo}</span>}</dd>
              </div>
            ))}
          </dl>
        )}
        {actions ? (
          <div className="flex flex-wrap items-center justify-end gap-2 md:shrink-0 [&_button.bg-background]:!border-white/25 [&_button.bg-background]:!bg-white/10 [&_button.bg-background]:!text-white [&_button.bg-background:hover]:!bg-white/20">
            {actions}
          </div>
        ) : null}
      </div>
    </div>
  );
}
