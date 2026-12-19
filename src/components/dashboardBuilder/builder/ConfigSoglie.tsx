/**
 * Sezione «Obiettivo e soglie» del pannello: scheda KPI e riquadro numero.
 *
 * Tutto opzionale. L'obiettivo è `config.target`, le soglie `config.thresholds`; un campo
 * svuotato sparisce dalla configurazione, così una dashboard senza soglie resta com'era.
 * I conti e i controlli stanno in `lib/dashboardBuilder/soglie.ts`.
 */
import { Target } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { controllaSoglie, piuBassoMeglio, soglieDaSalvare } from "@/lib/dashboardBuilder/soglie";
import type { WidgetConfig, WidgetThresholds } from "@/lib/dashboardBuilder/types";
import { formatValue } from "../formatValue";

interface Props {
  cfg: WidgetConfig;
  setCfg: (patch: Partial<WidgetConfig>) => void;
}

const leggi = (testo: string): number | undefined => {
  if (testo.trim() === "") return undefined;
  const n = Number(testo);
  return Number.isFinite(n) ? n : undefined;
};

export function ConfigSoglie({ cfg, setCfg }: Props) {
  const t = useT();
  const soglie = cfg.thresholds ?? {};
  const verso = piuBassoMeglio(cfg);
  const esito = controllaSoglie(cfg.thresholds);
  const obiettivoNonValido = cfg.target != null && !(cfg.target > 0);

  const setSoglie = (patch: Partial<WidgetThresholds>) =>
    setCfg({ thresholds: soglieDaSalvare({ ...soglie, ...patch }) });

  return (
    <section>
      <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground mb-2">
        {t("Obiettivo e soglie")}
      </p>
      <div className="space-y-2">
        <div className="space-y-1">
          <Label htmlFor="soglie-obiettivo" className="text-xs flex items-center gap-1.5">
            <Target className="h-3.5 w-3.5 text-muted-foreground" />
            {t("Obiettivo")}
          </Label>
          <Input
            id="soglie-obiettivo"
            type="number"
            inputMode="decimal"
            value={cfg.target ?? ""}
            onChange={(e) => {
              const target = leggi(e.target.value);
              // Con un obiettivo il verso si scrive: così la scheda non deve indovinarlo.
              setCfg(target == null ? { target } : { target, thresholds: soglieDaSalvare({ ...soglie, lowerIsBetter: verso }) });
            }}
            placeholder={t("nessuno")}
            className="h-8 text-sm"
            aria-invalid={obiettivoNonValido}
          />
          {obiettivoNonValido ? (
            <p role="alert" className="text-[11px] text-destructive leading-snug">
              {t("L'obiettivo deve essere maggiore di zero: senza, la percentuale non si può calcolare.")}
            </p>
          ) : (
            <p className="text-[11px] text-muted-foreground leading-snug">
              {t("Sotto il numero compare quanta parte dell'obiettivo è stata raggiunta.")}
            </p>
          )}
        </div>

        <div className="flex items-start justify-between gap-2">
          <Label htmlFor="soglie-verso" className="text-xs leading-snug">
            {t("Più basso è meglio")}
            <span className="block text-[11px] font-normal text-muted-foreground">
              {t("Per costi, scaduto, costo per contatto: il verso dei colori si rovescia.")}
            </span>
          </Label>
          <Switch
            id="soglie-verso"
            checked={verso}
            onCheckedChange={(on) => setSoglie({ lowerIsBetter: on })}
            aria-label={t("Più basso è meglio")}
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label htmlFor="soglie-bassa" className="text-xs">
              {verso ? t("Bene fino a") : t("Male sotto")}
            </Label>
            <Input
              id="soglie-bassa"
              type="number"
              inputMode="decimal"
              value={soglie.low ?? ""}
              onChange={(e) => setSoglie({ low: leggi(e.target.value) })}
              className="h-8 text-sm"
              aria-invalid={!esito.ok && !esito.vuote}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="soglie-alta" className="text-xs">
              {verso ? t("Male sopra") : t("Bene da")}
            </Label>
            <Input
              id="soglie-alta"
              type="number"
              inputMode="decimal"
              value={soglie.high ?? ""}
              onChange={(e) => setSoglie({ high: leggi(e.target.value) })}
              className="h-8 text-sm"
              aria-invalid={!esito.ok && !esito.vuote}
            />
          </div>
        </div>

        {esito.errore && (
          <p role="alert" className="text-[11px] text-destructive leading-snug">{t(esito.errore)}</p>
        )}
        {esito.ok && (
          <p className="text-[11px] text-muted-foreground leading-snug" data-testid="soglie-riepilogo">
            {t(
              verso
                ? "Bene fino a {bassa}, attenzione fino a {alta}, male oltre: lì la scheda mostra un avviso."
                : "Male sotto {bassa}, attenzione fino a {alta}, bene da lì in su. In fascia «male» la scheda mostra un avviso.",
              { bassa: formatValue(soglie.low, cfg), alta: formatValue(soglie.high, cfg) },
            )}
          </p>
        )}
        {esito.vuote && (
          <p className="text-[11px] text-muted-foreground leading-snug">
            {t("Senza soglie il numero resta del colore normale.")}
          </p>
        )}
      </div>
    </section>
  );
}
