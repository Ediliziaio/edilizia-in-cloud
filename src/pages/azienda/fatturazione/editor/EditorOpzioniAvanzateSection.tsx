import { useEffect, useRef, useState } from "react";
import { ChevronDown, Settings2, Stamp, Truck, Percent } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { CampoDecimale } from "@/components/ui/campo-decimale";
import { Switch } from "@/components/ui/switch";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { shouldSuggestBollo } from "@/lib/fatturazione/calcoli";
import { numeriIlleggibili, numeroDelCampo } from "@/lib/fatturazione/numeriIlleggibili";
import { numeroScritto } from "@/lib/parseDecimalIT";
import { useAnagraficaAzienda } from "@/hooks/useAnagraficaAzienda";
import type { EditorState } from "./useEditorState";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  state: EditorState;
  dispatch: React.Dispatch<any>;
  disabled?: boolean;
}

/** Il bollo vuoto, o zero, vale i 2 € di legge. */
const importoBollo = (testo: string): number => {
  const n = numeroScritto(testo);
  return Number.isNaN(n) ? Number.NaN : n || 2;
};

export function EditorOpzioniAvanzateSection({ state, dispatch, disabled }: Props) {
  const t = useT();
  const [open, setOpen] = useState(false);

  function setField(field: string, value: unknown) {
    dispatch({ type: "SET_FIELD", field, value });
  }

  const { data: azienda } = useAnagraficaAzienda();
  const bolloDovuto = shouldSuggestBollo(state.righe ?? [], state.totale_documento ?? 0);
  const suggestBollo = !state.bollo_virtuale && bolloDovuto;

  // «Bollo virtuale automatico» (Impostazioni, acceso di serie): il bollo si
  // mette da solo quando è dovuto e si toglie se non lo è più, ma solo se l'ha
  // messo questa pagina. Chi lo spegne a mano decide lui. Fino al 24/09/2026
  // l'interruttore non faceva niente e il bollo restava un suggerimento.
  const tipoConBollo = !["nota_credito", "preventivo", "proforma", "ddt"].includes(String(state.tipo ?? ""));
  const bolloMessoDaNoi = useRef(false);
  const bolloToltoAMano = useRef(false);
  useEffect(() => {
    if (disabled || !tipoConBollo || !azienda || azienda.bollo_virtuale_auto === false) return;
    if (bolloToltoAMano.current) return;
    if (bolloDovuto && !state.bollo_virtuale) {
      bolloMessoDaNoi.current = true;
      dispatch({ type: "SET_FIELD", field: "bollo_virtuale", value: true });
    } else if (!bolloDovuto && state.bollo_virtuale && bolloMessoDaNoi.current) {
      bolloMessoDaNoi.current = false;
      dispatch({ type: "SET_FIELD", field: "bollo_virtuale", value: false });
    }
  }, [disabled, tipoConBollo, azienda, bolloDovuto, state.bollo_virtuale, dispatch]);
  // Booleano vero: con arrotondamento 0 l'espressione valeva 0 e React scriveva «0» accanto al titolo.
  const hasAdvancedActive = !!(state.bollo_virtuale
    || (state.sconto_globale_percentuale && state.sconto_globale_percentuale > 0)
    || (state.arrotondamento && state.arrotondamento !== 0));
  const daCorreggere = numeriIlleggibili(state).some((e) => /^(sconto_globale|arrotondamento|bollo)/.test(e.field));

  return (
    <div className="rounded-lg border bg-card shadow-sm overflow-hidden">
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger asChild>
          <button className="flex items-center justify-between w-full px-4 py-3 hover:bg-accent/30 transition-colors">
            <div className="flex items-center gap-2">
              <Settings2 className="h-4 w-4 text-violet-500" />
              <span className="text-[11px] font-bold uppercase tracking-wider text-violet-600/80 dark:text-violet-400/80">
                {t("Opzioni avanzate")}
              </span>
              {hasAdvancedActive && (
                <span className="ml-1 inline-flex items-center justify-center h-4 min-w-[1rem] px-1 rounded-full bg-violet-100 dark:bg-violet-900/40 text-[9px] font-bold text-violet-700 dark:text-violet-300">
                  {t("attive")}
                </span>
              )}
              {!open && daCorreggere && <span className="ml-1 text-[10px] font-medium text-destructive">{t("Numero non valido")}</span>}
            </div>
            <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
          </button>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="px-4 pb-4 space-y-4 border-t pt-3">
            {/* ─── Bollo Virtuale ─── */}
            <div className="space-y-2">
              <div className="flex items-center gap-3">
                <div className="flex items-center gap-2 flex-1">
                  <Stamp className="h-3.5 w-3.5 text-muted-foreground" />
                  <Label className="text-xs font-medium">{t("Imposta di bollo virtuale")}</Label>
                </div>
                <Switch
                  checked={state.bollo_virtuale ?? false}
                  onCheckedChange={(v) => {
                    bolloToltoAMano.current = !v;
                    bolloMessoDaNoi.current = false;
                    setField("bollo_virtuale", v);
                  }}
                  disabled={disabled}
                />
              </div>
              {state.bollo_virtuale && (
                <div className="pl-6">
                  <Label className="text-[10px] text-muted-foreground">{t("Importo bollo")}</Label>
                  <CampoDecimale
                    value={state.bollo_importo ?? 2}
                    leggi={importoBollo}
                    onCommit={(...letto) => setField("bollo_importo", numeroDelCampo(...letto))}
                    className="h-7 text-xs w-24"
                    aria-label={t("Importo bollo")}
                    disabled={disabled}
                  />
                </div>
              )}
              {suggestBollo && (
                <div className="flex items-center gap-1.5 text-[10px] text-amber-600 bg-amber-50 dark:bg-amber-950/20 rounded px-2 py-1.5 ml-6">
                  <Stamp className="h-3 w-3 shrink-0" />
                  <span>{t("Bollo obbligatorio per operazioni esenti/escluse > €77,47")}</span>
                </div>
              )}
            </div>

            {/* ─── Sconto / Maggiorazione Globale ─── */}
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <Percent className="h-3.5 w-3.5 text-muted-foreground" />
                <Label className="text-xs font-medium">{t("Sconto / Maggiorazione globale")}</Label>
              </div>
              <div className="grid grid-cols-2 gap-3 pl-6">
                <div>
                  <Label className="text-[10px] text-muted-foreground">{t("Sconto %")}</Label>
                  <CampoDecimale
                    value={state.sconto_globale_percentuale ?? 0}
                    onCommit={(...letto) => setField("sconto_globale_percentuale", numeroDelCampo(...letto))}
                    className="h-7 text-xs"
                    aria-label={t("Sconto %")}
                    disabled={disabled}
                  />
                </div>
                <div>
                  <Label className="text-[10px] text-muted-foreground">{t("Arrotondamento (€)")}</Label>
                  <CampoDecimale
                    value={state.arrotondamento ?? 0}
                    onCommit={(...letto) => setField("arrotondamento", numeroDelCampo(...letto))}
                    className="h-7 text-xs"
                    aria-label={t("Arrotondamento (€)")}
                    disabled={disabled}
                  />
                </div>
              </div>
            </div>

            {/* ─── DDT / Fattura accompagnatoria ─── */}
            {["fattura", "fattura_pa", "fattura_accompagnatoria"].includes(state.tipo) && (
              <div className="space-y-2 pt-2 border-t">
                <div className="flex items-center gap-2">
                  <Truck className="h-3.5 w-3.5 text-muted-foreground" />
                  <Label className="text-xs font-medium">{t("Trasporto")}</Label>
                </div>
                <div className="grid grid-cols-2 gap-3 pl-6">
                  <div>
                    <Label className="text-[10px] text-muted-foreground">{t("Causale trasporto")}</Label>
                    <Input
                      value={state.ddt_causale_trasporto ?? ""}
                      onChange={(e) => setField("ddt_causale_trasporto", e.target.value)}
                      className="h-7 text-xs"
                      placeholder={t("Vendita")}
                      disabled={disabled}
                    />
                  </div>
                  <div>
                    <Label className="text-[10px] text-muted-foreground">{t("N. colli")}</Label>
                    <Input
                      type="number"
                      value={state.ddt_numero_colli ?? ""}
                      onChange={(e) => setField("ddt_numero_colli", parseInt(e.target.value) || undefined)}
                      className="h-7 text-xs"
                      disabled={disabled}
                    />
                  </div>
                  <div>
                    <Label className="text-[10px] text-muted-foreground">{t("Peso (kg)")}</Label>
                    <Input
                      value={state.ddt_peso ?? ""}
                      onChange={(e) => setField("ddt_peso", e.target.value)}
                      className="h-7 text-xs"
                      disabled={disabled}
                    />
                  </div>
                  <div>
                    <Label className="text-[10px] text-muted-foreground">{t("Aspetto beni")}</Label>
                    <Input
                      value={state.ddt_aspetto_beni ?? ""}
                      onChange={(e) => setField("ddt_aspetto_beni", e.target.value)}
                      className="h-7 text-xs"
                      placeholder={t("Scatole")}
                      disabled={disabled}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}
