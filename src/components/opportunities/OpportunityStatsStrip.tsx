import { useMemo } from "react";
import { Layers, AlertTriangle, CircleDot, Percent, Trophy, XCircle, Ban, Euro, TrendingUp, BellRing } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatCount } from "@/lib/formatters";
import type { OpportunityStage } from "@/types/opportunities";
import type { RiepilogoOpportunita } from "@/hooks/useOpportunitiesData";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

/** I due filtri azionabili della strip: si attivano/spengono col click. */
export type FiltroStrip = "stallo" | "azioni_scadute" | null;

interface Props {
  /** I numeri li calcola il database su TUTTE le opportunità filtrate: prima
   *  la striscia contava solo quelle già scaricate (al massimo 1.500). */
  riepilogo: RiepilogoOpportunita | null | undefined;
  stati?: string[];
  onStato?: (key: string) => void;
  filtroAttivo?: FiltroStrip;
  onFiltro?: (filtro: FiltroStrip) => void;
}

const STATS_CONFIG = [
  { key: "all", label: "Tutte", icon: Layers, colorClass: "border-l-orange-500 text-orange-600" },
  { key: "open", label: "Aperte", icon: CircleDot, colorClass: "border-l-blue-500 text-blue-600 dark:text-blue-400" },
  { key: "won", label: "Vinte", icon: Trophy, colorClass: "border-l-green-500 text-green-600 dark:text-green-400" },
  { key: "lost", label: "Perse", icon: XCircle, colorClass: "border-l-red-500 text-red-600 dark:text-red-400" },
  { key: "abandoned", label: "Abbandonate", icon: Ban, colorClass: "border-l-muted-foreground/50 text-muted-foreground" },
  { key: "pipeline_value", label: "Pipeline", icon: Euro, colorClass: "border-l-blue-500 text-blue-600 dark:text-blue-400" },
  { key: "weighted_value", label: "Ponderato", icon: Percent, colorClass: "border-l-violet-500 text-violet-600 dark:text-violet-400" },
  { key: "won_value", label: "Fatturato Vinto", icon: TrendingUp, colorClass: "border-l-green-500 text-green-600 dark:text-green-400" },
  { key: "azioni_scadute", label: "Da fare", icon: BellRing, colorClass: "border-l-red-500 text-red-600 dark:text-red-400" },
  { key: "stale", label: "In stallo", icon: AlertTriangle, colorClass: "border-l-amber-500 text-amber-600 dark:text-amber-400" },
] as const;

export const SOGLIA_STALLO_DEFAULT_GG = 14;

/** Un'opportunità aperta è in stallo se ferma nella fase oltre la soglia DELLA FASE (default 14gg). */
export function opportunitaInStallo(o: any, soglie: Map<string, number>): boolean {
  if (o.status !== "open") return false;
  const soglia = soglie.get(o.stage_id) ?? SOGLIA_STALLO_DEFAULT_GG;
  const ultimoTocco = new Date(o.stage_changed_at || o.updated_at || o.created_at || 0).getTime();
  return !!ultimoTocco && ultimoTocco < Date.now() - soglia * 24 * 60 * 60 * 1000;
}

/** Prossima azione compilata e scaduta (fino a ieri compreso), su opportunità aperta. */
export function azioneScaduta(o: any): boolean {
  if (o.status !== "open" || !o.next_action_date) return false;
  const oggi = new Date(); oggi.setHours(0, 0, 0, 0);
  return new Date(o.next_action_date).getTime() < oggi.getTime();
}

export function costruisciSoglieStallo(stages?: OpportunityStage[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const s of stages ?? []) {
    m.set(s.id, Number(s.stalled_threshold_days ?? SOGLIA_STALLO_DEFAULT_GG) || SOGLIA_STALLO_DEFAULT_GG);
  }
  return m;
}

/** Sotto queste chiuse la percentuale di vinte inganna: con una sola era «100%». */
const CHIUSE_MINIME = 5;

const IMPORTI = new Set<string>(["pipeline_value", "weighted_value", "won_value"]);

/** Su tablet e telefono rimangono i cinque pulsanti di stato. */
const STATI = new Set<string>(["all", "open", "won", "lost", "abandoned"]);

export function OpportunityStatsStrip({ riepilogo, filtroAttivo, onFiltro, stati = [], onStato }: Props) {
  const t = useT();
  const stats = useMemo(() => {
    const r = riepilogo;
    const won = r?.vinte ?? 0;
    const lost = r?.perse ?? 0;
    const closed = won + lost;
    return {
      all: r?.totale ?? 0,
      open: r?.aperte ?? 0,
      won,
      lost,
      abandoned: r?.abbandonate ?? 0,
      pipeline_value: r?.valore_pipeline ?? 0,
      weighted_value: r?.valore_ponderato ?? 0,
      won_value: r?.valore_vinto ?? 0,
      stale: r?.in_stallo ?? 0,
      // prob. non impostata → il ponderato assume 50%
      unscored: r?.senza_stima ?? 0,
      winRate: closed >= CHIUSE_MINIME ? Math.round((won / closed) * 100) : null,
      azioni_scadute: r?.azioni_scadute ?? 0,
    };
  }, [riepilogo]);

  const fmt = (v: number, isCurrency: boolean) =>
    // Senza centesimi: nella strip compatta "814.695,50 €" troncava a
    // "814.695,...". I decimali qui non decidono niente. I conteggi col punto
    // delle migliaia: «16.406», non «16406».
    isCurrency
      ? new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(v)
      : formatCount(v);

  // Nessuna trattativa con un valore (o importi riservati): tre riquadri a
  // «0 €» non dicono niente, e gli altri hanno più posto.
  const senzaImporti = !!riepilogo && !stats.pipeline_value && !stats.weighted_value && !stats.won_value;
  const riquadri = senzaImporti ? STATS_CONFIG.filter(({ key }) => !IMPORTI.has(key)) : STATS_CONFIG;

  return (
    <div className={cn("grid grid-cols-5 gap-1.5", senzaImporti ? "lg:grid-cols-7" : "xl:grid-cols-10")}>
      {riquadri.map(({ key, label, icon: Icon, colorClass }) => {
        const isCurrency = key === "pipeline_value" || key === "weighted_value" || key === "won_value";
        const value = stats[key];
        // Trasparenza forecast: il "Ponderato" assume 50% per le opportunità senza
        // probabilità impostata → lo segnaliamo per non mostrare un dato finto-preciso.
        const weightedHint =
          key === "weighted_value" && stats.unscored > 0
            ? `${stats.unscored} opportunità senza probabilità: stimate al 50% nel ponderato`
            : undefined;
        // Percentuale accanto a "Vinte": vinte/(vinte+perse) — prima il tasso di
        // conversione esisteva solo nella Reportistica separata.
        const winRateHint =
          key === "won" && stats.winRate != null ? `${stats.winRate}%` : undefined;
        // "Da fare" e "In stallo" sono FILTRI, non solo numeri: un click
        // restringe la pipeline alle opportunità da lavorare adesso.
        const filtro: FiltroStrip = key === "stale" ? "stallo" : key === "azioni_scadute" ? "azioni_scadute" : null;
        const stato = STATI.has(key);
        const cliccabile = stato ? !!onStato : !!filtro && !!onFiltro;
        const attivo = stato
          ? (key === "all" ? stati.length === 0 : stati.includes(key))
          : !!filtro && filtroAttivo === filtro;

        const contenuto = (
          <>
            <Icon className={`hidden sm:block h-3.5 w-3.5 shrink-0 ${colorClass.split(" ").slice(1).join(" ")}`} />
            <div className="min-w-0 text-left">
              <p className="text-sm font-bold leading-tight text-foreground truncate">
                {fmt(value, isCurrency)}
                {winRateHint && <span className="ml-1 text-[10px] font-medium text-green-700 sm:hidden dark:text-green-400">{winRateHint}</span>}
              </p>
              {/* Le note («senza stima», percentuale di vinte) sulla riga dell'etichetta: prima erano una
                  terza riga e alzavano tutti i riquadri a 49px (25/11/2026). */}
              <p className="text-[10px] text-muted-foreground leading-tight truncate max-sm:text-[9px]">
                {key === "abandoned" ? <><span className="sm:hidden">{t("Abband.")}</span><span className="hidden sm:inline">{t(label)}</span></> : t(label)}
                {weightedHint && (
                  <span className="text-amber-600 dark:text-amber-400"> · {t("{n} senza stima", { n: stats.unscored ?? 0 })}</span>
                )}
                {winRateHint && (
                  <span className="text-green-600 max-sm:hidden dark:text-green-400"> · {winRateHint}</span>
                )}
              </p>
            </div>
          </>
        );

        const classi = cn(
          "flex items-center gap-2 rounded-md border-l-2 bg-muted/30 px-2 py-1 min-w-0 max-sm:gap-1.5 max-sm:px-1.5",
          !stato && "max-lg:hidden",
          colorClass.split(" ")[0],
          cliccabile && "cursor-pointer transition-colors hover:bg-muted/60",
          attivo && "ring-1 ring-primary bg-primary/5",
        );

        return cliccabile ? (
          <button
            key={key}
            type="button"
            title={winRateHint ? t("{n}% delle trattative chiuse", { n: stats.winRate ?? 0 }) : stato ? t(label) : attivo ? t("Togli il filtro") : t("Mostra solo: {label}", { label: t(label) })}
            aria-label={stato ? `${fmt(value, false)} ${t(label)}` : undefined}
            aria-pressed={attivo}
            className={classi}
            onClick={() => stato ? onStato!(key) : onFiltro!(attivo ? null : filtro)}
          >
            {contenuto}
          </button>
        ) : (
          <div key={key} title={weightedHint} className={classi}>
            {contenuto}
          </div>
        );
      })}
    </div>
  );
}
