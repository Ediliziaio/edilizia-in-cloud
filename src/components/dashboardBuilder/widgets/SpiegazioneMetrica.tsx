/**
 * «Come viene calcolato?» — la definizione di un numero, a un clic dal numero.
 *
 * Legge il registro delle metriche (metricRegistry.ts): che cosa misura, la
 * formula, la data che conta, l'IVA, i limiti, il periodo applicato e dove
 * vedere le righe. Per un KPI calcolato mostra la formula e i suoi operandi.
 */
import { lazy, Suspense, useState } from "react";
import { Info, ArrowUpRight, ArrowDownRight, Minus, Rows3 } from "lucide-react";
import { Link } from "react-router-dom";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  ETICHETTE_IVA,
  definizioneMetrica,
  esitoVariazione,
  nomeMetrica,
  seguePeriodo,
} from "@/lib/dashboardBuilder/metricRegistry";
import { leggiFormula, metricheDellaFormula } from "@/lib/dashboardBuilder/formulaEngine";
import { dettaglioDellaMetrica, intervalloDettaglio } from "@/lib/dashboardBuilder/dettaglioMetrica";
import type { DashboardWidget, ResolvedWidget } from "@/lib/dashboardBuilder/types";

// Il pannello delle righe si scarica solo quando qualcuno lo apre.
const DettaglioMetricaSheet = lazy(() => import("./DettaglioMetricaSheet"));

const giorno = (iso: string | null | undefined) => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString("it-IT", { timeZone: "UTC" });
};

function Riga({ etichetta, children }: { etichetta: string; children: React.ReactNode }) {
  return (
    <div className="space-y-0.5">
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">{etichetta}</p>
      <div className="text-xs leading-snug">{children}</div>
    </div>
  );
}

function operandiDi(formula: string | undefined): string[] {
  if (!formula) return [];
  try { return metricheDellaFormula(leggiFormula(formula)); } catch { return []; }
}

/** Formula leggibile: i nomi al posto degli id. */
export function formulaLeggibile(formula: string): string {
  return formula.replace(/\{([a-z0-9_]+)\}/g, (_, id: string) => `«${nomeMetrica(id)}»`);
}

interface Props {
  widget: DashboardWidget;
  resolved: ResolvedWidget | undefined;
  className?: string;
}

export function ComeSiCalcola({ widget, resolved, className }: Props) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  const [righeAperte, setRigheAperte] = useState(false);
  const cfg = widget.config ?? {};
  const def = definizioneMetrica(cfg.metric);
  const operandi = !cfg.metric ? operandiDi(cfg.formula) : [];
  if (!def && operandi.length === 0) return null;

  const dal = giorno(resolved?.meta?.period_from);
  const al = giorno(resolved?.meta?.period_to);
  const aggiornato = resolved?.meta?.generated_at
    ? new Date(resolved.meta.generated_at).toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" })
    : null;
  const fotografia = def ? !seguePeriodo(def.id) : false;
  // «Vedi le righe» solo dove la lettura dal browser è la stessa del numero, e il periodo è noto.
  const haRighe = !!def && !!dettaglioDellaMetrica(cfg.metric) && resolved?.status === "ok"
    && !!intervalloDettaglio(widget, resolved);

  return (
    <>
    <Popover open={aperto} onOpenChange={setAperto}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={t("Come viene calcolato questo indicatore?")}
          title={t("Come viene calcolato?")}
          onMouseDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className={cn(
            "no-drag print:hidden h-5 w-5 inline-flex items-center justify-center rounded-full text-muted-foreground/60 hover:text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            className,
          )}
        >
          <Info className="h-3.5 w-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" collisionPadding={12} className="w-80 max-w-[calc(100vw-2rem)] max-h-[min(32rem,calc(100vh-2rem))] overflow-y-auto space-y-3 p-4" onMouseDown={(e) => e.stopPropagation()}>
        {def ? (
          <>
            <div>
              <p className="text-sm font-semibold leading-tight">{t(def.nome)}</p>
              <p className="text-xs text-muted-foreground leading-snug mt-1">{t(def.significato)}</p>
            </div>
            <Riga etichetta={t("Formula")}>{t(def.formula)}</Riga>
            <Riga etichetta={t("Da dove viene")}>{t(def.fonte)}</Riga>
            <Riga etichetta={t("Periodo")}>
              {fotografia
                ? t("Fotografia a oggi: il periodo scelto non cambia questo numero.")
                : dal && al
                  ? t("Dal {dal} al {al}, sulla {data}.", { dal, al, data: t(def.dataRiferimento ?? "").toLowerCase() })
                  : t(def.dataRiferimento ?? "")}
            </Riga>
            {def.iva !== "non_applicabile" && <Riga etichetta={t("IVA")}>{t(ETICHETTE_IVA[def.iva])}</Riga>}
            {def.limiti && def.limiti.length > 0 && (
              <Riga etichetta={t("Da sapere")}>
                <ul className="list-disc pl-4 space-y-0.5">
                  {def.limiti.map((l) => <li key={l}>{t(l)}</li>)}
                </ul>
              </Riga>
            )}
            {haRighe && (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); setAperto(false); setRigheAperte(true); }}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Rows3 className="h-3.5 w-3.5" />
                {t("Vedi le righe")}
              </button>
            )}
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 pt-2 border-t">
              <span className="text-[10px] text-muted-foreground">
                {aggiornato ? `${t("Aggiornato alle {ora}", { ora: aggiornato })} · ` : ""}{t("Definizione v{n}", { n: def.versione })}
              </span>
              {def.dettaglio && (
                <Link to={def.dettaglio.href} className="text-xs font-medium text-primary hover:underline whitespace-nowrap">
                  {t(def.dettaglio.etichetta)} →
                </Link>
              )}
            </div>
          </>
        ) : (
          <>
            <div>
              <p className="text-sm font-semibold leading-tight">{t("Indicatore calcolato")}</p>
              <p className="text-xs text-muted-foreground leading-snug mt-1">{formulaLeggibile(cfg.formula ?? "")}</p>
            </div>
            {operandi.map((id) => {
              const d = definizioneMetrica(id);
              return (
                <Riga key={id} etichetta={t(nomeMetrica(id))}>
                  {d ? t(d.formula) : id}
                  {d && !seguePeriodo(id) && (
                    <span className="block text-muted-foreground">{t("Fotografia a oggi: non segue il periodo.")}</span>
                  )}
                </Riga>
              );
            })}
            {dal && al && <Riga etichetta={t("Periodo")}>{t("Dal {dal} al {al}.", { dal, al })}</Riga>}
            <p className="text-[11px] text-muted-foreground leading-snug">
              {t("Se un dato manca o il divisore è zero il risultato è «n.d.», non zero.")}
            </p>
          </>
        )}
      </PopoverContent>
    </Popover>
    {haRighe && righeAperte && (
      <Suspense fallback={null}>
        <DettaglioMetricaSheet widget={widget} resolved={resolved} aperto={righeAperte} onChiudi={() => setRigheAperte(false)} />
      </Suspense>
    )}
    </>
  );
}

/** Sotto il valore: «A oggi» per le fotografie, il motivo quando il calcolo non è possibile. */
export function NotaValore({ widget, resolved }: Props) {
  const t = useT();
  const cfg = widget.config ?? {};
  if (resolved?.nonDisponibile) {
    return <p className="text-[11px] text-muted-foreground leading-snug line-clamp-2">{t(resolved.nonDisponibile)}</p>;
  }
  if (cfg.metric && !seguePeriodo(cfg.metric)) {
    return <p className="text-[10px] text-muted-foreground/80">{t("A oggi · non segue il periodo")}</p>;
  }
  if (cfg.filter?.lockPeriod && cfg.filter.period) {
    return <p className="text-[10px] text-muted-foreground/80">{t("Periodo bloccato")}</p>;
  }
  return null;
}

/** La variazione sul periodo di confronto, colorata secondo la direzione buona della metrica. */
export function Variazione({ widget, resolved }: Props) {
  const t = useT();
  const cfg = widget.config ?? {};
  if (!cfg.compareTo || cfg.compareTo === "none" || resolved?.status !== "ok") return null;
  const valore = resolved.value;
  const prima = resolved.meta?.previous_value;
  if (typeof valore !== "number" || prima === undefined) return null;

  const rispetto = cfg.compareTo === "prev_year" ? t("sull'anno prima") : t("sul periodo prima");
  const dal = giorno(resolved.meta?.previous_from);
  const al = giorno(resolved.meta?.previous_to);
  const titolo = dal && al ? t("Confronto col periodo dal {dal} al {al}", { dal, al }) : undefined;

  if (prima == null || prima === 0) {
    // Senza una base la percentuale non esiste: si dice, non si inventa un +100%.
    return (
      <span title={titolo} className="inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded-md bg-muted text-muted-foreground">
        {t("Nessun dato {rispetto}", { rispetto })}
      </span>
    );
  }
  const delta = ((valore - prima) / Math.abs(prima)) * 100;
  const esito = esitoVariazione(cfg.metric, delta);
  const Icona = Math.abs(delta) <= 0.5 ? Minus : delta > 0 ? ArrowUpRight : ArrowDownRight;
  // Sopra il 999% la percentuale non si legge: si dice quante volte.
  const testo = Math.abs(delta) > 999
    ? `×${(valore / prima).toLocaleString("it-IT", { maximumFractionDigits: 1 })}`
    : `${delta > 0 ? "+" : ""}${delta.toLocaleString("it-IT", { maximumFractionDigits: 1 })}%`;
  return (
    <span
      title={titolo}
      className={cn(
        "inline-flex items-center gap-0.5 text-[11px] font-semibold px-1.5 py-0.5 rounded-md border",
        esito === "meglio" && "bg-emerald-50 text-emerald-700 border-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900",
        esito === "peggio" && "bg-rose-50 text-rose-700 border-rose-100 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-900",
        (esito === "uguale" || esito === "neutro") && "bg-muted text-muted-foreground border-transparent",
      )}
    >
      <Icona className="h-3 w-3" />
      {testo}
      <span className="ml-1 font-normal opacity-80">{rispetto}</span>
    </span>
  );
}
