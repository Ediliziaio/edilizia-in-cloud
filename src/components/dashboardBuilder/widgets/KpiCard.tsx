/**
 * KpiCard — scheda numerica compatta con valore grande + delta opzionale.
 *
 * Design: gradient sottile, pill delta colorata (verde/rosso/grigio), icona
 * trend in alto a destra. Con `compareTo` mostra la variazione sul periodo o
 * sull'anno prima (la calcola useWidgetArricchiti), colorata secondo la
 * direzione buona della metrica: i crediti scaduti che salgono sono rossi.
 *
 * Con `thresholds` il numero prende il colore della fascia; con `target` compare
 * «N% dell'obiettivo» e una barretta; in fascia «male» un avviso con icona e testo.
 * Valore assente o errore: niente colore, niente avviso (vedi soglie.ts).
 */
import { TrendingUp, AlertTriangle } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { DashboardWidget, ResolvedWidget, WidgetConfig } from "@/lib/dashboardBuilder/types";
import { COLORE_FASCIA, esitoSoglie, type Fascia } from "@/lib/dashboardBuilder/soglie";
import { formatValue } from "../formatValue";
import { widgetLabel } from "@/lib/dashboardBuilder/widgetLabels";
import { nomeMetrica } from "@/lib/dashboardBuilder/metricRegistry";
import { ComeSiCalcola, NotaValore, Variazione } from "./SpiegazioneMetrica";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  widget: DashboardWidget;
  resolved: ResolvedWidget | undefined;
}

/** Ritorna un titolo leggibile: config.title → catalog name (se presente)
 *  → fallback amichevole per tipo. MAI esporre widget.id all'utente. */
function displayTitle(widget: DashboardWidget): string {
  const cfg = widget.config ?? {};
  if (cfg.title && cfg.title.trim()) return cfg.title.trim();
  if (cfg.metric) return nomeMetrica(cfg.metric);
  return widgetLabel(widget.type);
}

const BARRA_FASCIA: Record<Fascia, string> = {
  bene: "bg-emerald-500",
  attenzione: "bg-amber-500",
  male: "bg-rose-500",
};

const percento = (n: number) =>
  `${n.toLocaleString("it-IT", { maximumFractionDigits: Math.abs(n) < 10 ? 1 : 0 })}%`;

/**
 * Sotto il numero: quota dell'obiettivo con barretta e, in fascia «male», l'avviso.
 * La fascia è detta anche a parole (icona e testo, o testo per chi usa lo screen reader):
 * il colore da solo non basta. Usato dalla scheda KPI e dal riquadro numero.
 */
export function ObiettivoESoglie({ valore, cfg }: { valore: number | null; cfg: WidgetConfig }) {
  const t = useT();
  const esito = esitoSoglie(valore, cfg);
  if (!esito.fascia && esito.percentuale == null) return null;
  return (
    <div className="space-y-1" data-fascia={esito.fascia ?? undefined}>
      {esito.percentuale != null && esito.barra != null && (
        <div className="space-y-0.5">
          <p className="text-[11px] text-muted-foreground leading-snug tabular-nums">
            {t("{percentuale} dell'obiettivo", { percentuale: percento(esito.percentuale) })}
            <span className="opacity-70"> · {formatValue(esito.obiettivo, cfg)}</span>
          </p>
          <div
            role="progressbar"
            aria-label={t("Quota dell'obiettivo")}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(esito.barra)}
            className="h-1 w-full rounded-full bg-foreground/10 overflow-hidden"
          >
            <div
              className={cn("h-full rounded-full", esito.fascia ? BARRA_FASCIA[esito.fascia] : "bg-foreground/40")}
              style={{ width: `${esito.barra}%` }}
            />
          </div>
        </div>
      )}
      {esito.fascia === "male" && (
        <p role="status" className="flex items-start gap-1 text-[11px] font-medium leading-snug text-rose-700 dark:text-rose-400">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-px" aria-hidden />
          {t(esito.piuBassoMeglio ? "Oltre la soglia di {soglia}" : "Sotto la soglia di {soglia}", {
            soglia: formatValue(esito.sogliaSuperata, cfg),
          })}
        </p>
      )}
      {esito.fascia === "attenzione" && <span className="sr-only">{t("In fascia di attenzione")}</span>}
      {esito.fascia === "bene" && <span className="sr-only">{t("In fascia buona")}</span>}
    </div>
  );
}

export function KpiCard({ widget, resolved }: Props) {
  const t = useT();
  const cfg = widget.config ?? {};
  const title = displayTitle(widget);
  const value = resolved?.status === "ok" ? resolved.value ?? null : null;
  const error = resolved?.status === "error" ? resolved.error : null;
  const fascia = esitoSoglie(value, cfg).fascia;

  return (
    <Card className="h-full flex flex-col shadow-sm overflow-hidden relative">
      {/* Accento gradient in alto – decorativo, aggiunge profondità */}
      <div
        aria-hidden
        className="absolute inset-x-0 top-0 h-14 bg-gradient-to-b from-primary/[0.04] to-transparent pointer-events-none"
      />

      <CardContent className="relative flex-1 flex flex-col justify-between p-4">
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-0.5 min-w-0">
            <p className="text-[11px] uppercase font-medium text-muted-foreground tracking-wider leading-tight line-clamp-2">
              {title}
            </p>
            {cfg.subtitle && (
              <p className="text-[11px] text-muted-foreground/70 truncate">
                {cfg.subtitle}
              </p>
            )}
          </div>
          <ComeSiCalcola widget={widget} resolved={resolved} className="shrink-0 ml-auto" />
          <div
            className={cn(
              "w-7 h-7 rounded-lg flex items-center justify-center shrink-0",
              error
                ? "bg-destructive/10 text-destructive"
                : "bg-primary/10 text-primary",
            )}
          >
            {error ? (
              <AlertTriangle className="h-3.5 w-3.5" />
            ) : (
              <TrendingUp className="h-3.5 w-3.5" />
            )}
          </div>
        </div>

        <div className="mt-3 space-y-1.5">
          {error ? (
            <p className="text-[11px] text-destructive/90 leading-snug line-clamp-3">
              {t(error)}
            </p>
          ) : (
            <>
              <p className={cn("text-2xl font-bold tabular-nums leading-tight tracking-tight", fascia && COLORE_FASCIA[fascia])}>
                {formatValue(value, cfg)}
              </p>
              <ObiettivoESoglie valore={value} cfg={cfg} />
              <div className="flex flex-wrap items-center gap-1.5">
                <Variazione widget={widget} resolved={resolved} />
              </div>
              <NotaValore widget={widget} resolved={resolved} />
            </>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
