/**
 * Pezzi del pannello di configurazione che riguardano il CALCOLO del widget:
 *  - `OrigineValore`: metrica del catalogo oppure formula (KPI calcolato);
 *  - `BloccoPeriodo`: il widget resta sul suo periodo;
 *  - `NotaConfronto`: perché il confronto non è disponibile per certe metriche.
 */
import { useMemo, useState } from "react";
import { Calculator, Lock } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { controllaFormula } from "@/lib/dashboardBuilder/formulaEngine";
import { confrontabile, definizioneMetrica, nomeMetrica, seguePeriodo } from "@/lib/dashboardBuilder/metricRegistry";
import type { MetricCatalogItem, WidgetConfig } from "@/lib/dashboardBuilder/types";
import { formulaLeggibile } from "../widgets/SpiegazioneMetrica";

/** Formule pronte: i rapporti che si chiedono più spesso. */
export const FORMULE_PRONTE: Array<{ nome: string; formula: string; suffisso?: string; valuta?: boolean; decimali: number }> = [
  { nome: "Opportunità vinte ogni 100 contatti", formula: "{opportunities_won} / {leads_new} * 100", suffisso: "%", decimali: 1 },
  { nome: "Appuntamenti svolti su quelli in calendario", formula: "{appointments_completed} / {appointments_count} * 100", suffisso: "%", decimali: 1 },
  { nome: "Appuntamenti ogni 100 contatti", formula: "{appointments_count} / {leads_new} * 100", suffisso: "%", decimali: 1 },
  { nome: "Incassato meno costi pagati", formula: "{revenue_real} - {payments_real}", valuta: true, decimali: 0 },
  { nome: "Entrate meno uscite in banca", formula: "{bank_inflows} - {bank_outflows}", valuta: true, decimali: 0 },
  { nome: "Margine sul valore delle commesse", formula: "{margin_total} / {revenue_total} * 100", suffisso: "%", decimali: 1 },
];

interface PropsOrigine {
  cfg: WidgetConfig;
  catalog: MetricCatalogItem[];
  setCfg: (patch: Partial<WidgetConfig>) => void;
}

/** Interruttore «valore calcolato» + editor della formula. Solo per i widget a numero singolo. */
export function OrigineValore({ cfg, catalog, setCfg }: PropsOrigine) {
  const t = useT();
  const calcolato = !cfg.metric && cfg.formula !== undefined;
  const [daInserire, setDaInserire] = useState("");
  const esito = useMemo(
    () => (cfg.formula ? controllaFormula(cfg.formula, catalog.map((m) => m.id)) : null),
    [cfg.formula, catalog],
  );
  const fotografie = (esito?.metriche ?? []).filter((m) => !seguePeriodo(m));

  return (
    <div className="rounded-lg border bg-muted/30 p-2.5 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <Label className="text-xs flex items-center gap-1.5">
          <Calculator className="h-3.5 w-3.5 text-muted-foreground" />
          {t("Valore calcolato da una formula")}
        </Label>
        <Switch
          checked={calcolato}
          onCheckedChange={(on) =>
            on
              ? setCfg({ metric: undefined, formula: cfg.formula ?? "", breakdown: undefined, aggregation: undefined })
              : setCfg({ formula: undefined })
          }
          aria-label={t("Valore calcolato da una formula")}
        />
      </div>

      {calcolato && (
        <>
          <Textarea
            value={cfg.formula ?? ""}
            onChange={(e) => setCfg({ formula: e.target.value })}
            placeholder="{opportunities_won} / {leads_new} * 100"
            rows={2}
            spellCheck={false}
            className="font-mono text-xs min-h-0"
            aria-label={t("Formula")}
            aria-invalid={!!cfg.formula && esito?.ok === false}
          />
          <div className="flex items-center gap-1.5">
            <Select value={daInserire} onValueChange={(id) => { setCfg({ formula: `${cfg.formula ?? ""}{${id}}` }); setDaInserire(""); }}>
              <SelectTrigger className="h-7 text-xs flex-1">
                <SelectValue placeholder={t("Inserisci una metrica…")} />
              </SelectTrigger>
              <SelectContent>
                {catalog.map((m) => (
                  <SelectItem key={m.id} value={m.id}>{t(nomeMetrica(m.id, m.name))}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {(["+", "-", "*", "/"] as const).map((op) => (
              <Button
                key={op} type="button" variant="outline" size="sm" className="h-7 w-7 p-0 font-mono"
                onClick={() => setCfg({ formula: `${cfg.formula ?? ""} ${op} ` })}
                aria-label={t("Aggiungi {operatore}", { operatore: op })}
              >
                {op === "*" ? "×" : op === "/" ? "÷" : op}
              </Button>
            ))}
          </div>

          {cfg.formula && esito?.ok && (
            <p className="text-[11px] text-muted-foreground leading-snug">{formulaLeggibile(cfg.formula)}</p>
          )}
          {cfg.formula && esito && !esito.ok && (
            <p role="alert" className="text-[11px] text-destructive leading-snug">{t(esito.erroreModello ?? "Formula non valida.", esito.erroreParametri)}</p>
          )}
          {fotografie.length > 0 && (
            <p className="text-[11px] text-amber-700 dark:text-amber-400 leading-snug">
              {t("Attenzione: {nomi} è una fotografia a oggi e non segue il periodo. Mescolarla con numeri del periodo può dare un rapporto che non significa niente.", {
                nomi: fotografie.map((m) => `«${t(nomeMetrica(m))}»`).join(", "),
              })}
            </p>
          )}

          <div className="space-y-1">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">{t("Formule pronte")}</p>
            <div className="flex flex-col gap-1">
              {FORMULE_PRONTE.map((f) => (
                <button
                  key={f.formula}
                  type="button"
                  onClick={() =>
                    setCfg({
                      formula: f.formula,
                      title: cfg.title && cfg.title !== "KPI calcolato" ? cfg.title : f.nome,
                      format: f.valuta
                        ? { currency: "EUR", decimals: f.decimali }
                        : { decimals: f.decimali, suffix: f.suffisso },
                    })
                  }
                  className="text-left text-[11px] rounded-md border bg-background px-2 py-1 hover:bg-accent"
                >
                  {t(f.nome)}
                </button>
              ))}
            </div>
          </div>
          <p className="text-[10px] text-muted-foreground leading-snug">
            {t("Si possono usare numeri, metriche fra graffe, + − × ÷, parentesi e min, max, abs, round. Se il divisore è zero il risultato è «n.d.».")}
          </p>
        </>
      )}
    </div>
  );
}

interface PropsBlocco {
  cfg: WidgetConfig;
  setCfg: (patch: Partial<WidgetConfig>) => void;
}

/** Sotto la scelta del periodo: blocco del periodo e avviso per le fotografie. */
export function BloccoPeriodo({ cfg, setCfg }: PropsBlocco) {
  const t = useT();
  const def = definizioneMetrica(cfg.metric);
  if (def && !seguePeriodo(def.id)) {
    return (
      <p className="text-[11px] text-muted-foreground leading-snug mt-1.5">
        {t("«{nome}» è una fotografia a oggi: il periodo non cambia questo numero.", { nome: t(def.nome) })}
      </p>
    );
  }
  if (!cfg.filter?.period) return null;
  return (
    <div className="flex items-start justify-between gap-2 mt-2">
      <Label className="text-xs flex items-start gap-1.5 leading-snug">
        <Lock className="h-3.5 w-3.5 mt-0.5 text-muted-foreground shrink-0" />
        <span>
          {t("Blocca su questo periodo")}
          <span className="block text-[11px] font-normal text-muted-foreground">
            {t("Resta così anche quando chi guarda sceglie un altro periodo per la dashboard.")}
          </span>
        </span>
      </Label>
      <Switch
        checked={!!cfg.filter.lockPeriod}
        onCheckedChange={(on) => setCfg({ filter: { ...(cfg.filter ?? {}), lockPeriod: on || undefined } })}
        aria-label={t("Blocca su questo periodo")}
      />
    </div>
  );
}

/** Sotto la scelta del confronto: quando non si può confrontare, si dice perché. */
export function NotaConfronto({ cfg }: { cfg: WidgetConfig }) {
  const t = useT();
  if (!cfg.compareTo || cfg.compareTo === "none") return null;
  if (cfg.metric && !confrontabile(cfg.metric)) {
    return (
      <p className="text-[11px] text-amber-700 dark:text-amber-400 leading-snug mt-1">
        {t("Questa metrica è una fotografia a oggi: non esiste un «periodo prima» con cui confrontarla, quindi la variazione non compare.")}
      </p>
    );
  }
  return (
    <p className="text-[11px] text-muted-foreground leading-snug mt-1">
      {t("Il colore segue il senso della metrica: un aumento dei crediti scaduti è rosso, uno degli incassi è verde.")}
    </p>
  );
}
