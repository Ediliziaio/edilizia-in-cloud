import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { useMemo } from "react";
import { Layers, AlertTriangle, CircleDot, Percent, Trophy, XCircle, Ban, Euro, TrendingUp, BellRing } from "lucide-react";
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
  { key: "all", label: "Tutte", icon: Layers },
  { key: "open", label: "Aperte", icon: CircleDot },
  { key: "won", label: "Vinte", icon: Trophy },
  { key: "lost", label: "Perse", icon: XCircle },
  { key: "abandoned", label: "Abbandonate", icon: Ban },
  { key: "pipeline_value", label: "Pipeline", icon: Euro },
  { key: "weighted_value", label: "Ponderato", icon: Percent },
  { key: "won_value", label: "Fatturato Vinto", icon: TrendingUp },
  { key: "azioni_scadute", label: "Da fare", icon: BellRing },
  { key: "stale", label: "In stallo", icon: AlertTriangle },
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
    <FasciaNumeri label={t("Riepilogo")}>
      {riquadri.map(({ key, label, icon }) => {
        const importo = IMPORTI.has(key);
        const value = stats[key];
        // Trasparenza forecast: il «Ponderato» assume 50% per le opportunità senza probabilità impostata.
        const senzaStima = key === "weighted_value" && stats.unscored > 0;
        // Percentuale accanto a «Vinte»: vinte/(vinte+perse).
        const vinte = key === "won" && stats.winRate != null ? `${stats.winRate}%` : undefined;
        // «Da fare» e «In stallo» sono FILTRI, non solo numeri: un click
        // restringe la pipeline alle opportunità da lavorare adesso.
        const filtro: FiltroStrip = key === "stale" ? "stallo" : key === "azioni_scadute" ? "azioni_scadute" : null;
        const stato = STATI.has(key);
        const cliccabile = stato ? !!onStato : !!filtro && !!onFiltro;
        const attivo = stato ? (key === "all" ? stati.length === 0 : stati.includes(key)) : !!filtro && filtroAttivo === filtro;
        return (
          <Dato key={key} nome={t(label)} valore={fmt(value, importo)} icona={icon} extra={vinte}
            dettaglio={senzaStima ? t("{n} senza stima", { n: stats.unscored }) : undefined}
            spiega={vinte ? t("{n}% delle trattative chiuse", { n: stats.winRate ?? 0 })
              : senzaStima ? `${stats.unscored} opportunità senza probabilità: stimate al 50% nel ponderato`
              : filtro && cliccabile ? (attivo ? t("Togli il filtro") : t("Mostra solo: {label}", { label: t(label) })) : undefined}
            tono={filtro ? "fare" : undefined} className={stato ? undefined : "max-lg:hidden"}
            attivo={cliccabile ? attivo : undefined} onClick={cliccabile ? () => stato ? onStato!(key) : onFiltro!(attivo ? null : filtro) : undefined} />
        );
      })}
    </FasciaNumeri>
  );
}
