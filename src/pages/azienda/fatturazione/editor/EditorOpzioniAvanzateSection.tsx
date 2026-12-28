import { useEffect, useRef, useState } from "react";
import { RigaImpostazione } from "./stileEditor";
import { Settings2, Stamp, Truck, Percent } from "lucide-react";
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
  // Il bollo si toglie da due pulsanti (qui e sotto le righe): conta il cambio, non il pulsante.
  const bolloPrima = useRef(state.bollo_virtuale);
  const toltoDaNoi = useRef(false);
  useEffect(() => {
    const prima = bolloPrima.current;
    bolloPrima.current = state.bollo_virtuale;
    if (prima && !state.bollo_virtuale) {
      if (!toltoDaNoi.current) {
        bolloToltoAMano.current = true;
        bolloMessoDaNoi.current = false;
      }
      toltoDaNoi.current = false;
    } else if (!prima && state.bollo_virtuale) bolloToltoAMano.current = false;
    if (disabled || !tipoConBollo || !azienda || azienda.bollo_virtuale_auto === false) return;
    if (bolloToltoAMano.current) return;
    if (bolloDovuto && !state.bollo_virtuale) {
      bolloMessoDaNoi.current = true;
      dispatch({ type: "SET_FIELD", field: "bollo_virtuale", value: true });
    } else if (!bolloDovuto && state.bollo_virtuale && bolloMessoDaNoi.current) {
      bolloMessoDaNoi.current = false;
      toltoDaNoi.current = true;
      dispatch({ type: "SET_FIELD", field: "bollo_virtuale", value: false });
    }
  }, [disabled, tipoConBollo, azienda, bolloDovuto, state.bollo_virtuale, dispatch]);
  const attive = [
    state.bollo_virtuale && t("Bollo"),
    (state.sconto_globale_percentuale ?? 0) > 0 && t("Sconto"),
    !!state.arrotondamento && t("Arrotondamento"),
  ].filter(Boolean) as string[];
  const daCorreggere = numeriIlleggibili(state).some((e) => /^(sconto_globale|arrotondamento|bollo)/.test(e.field));

  return (
    <div>
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger asChild>
          <RigaImpostazione icona={Settings2} titolo={t("Opzioni avanzate")} aperta={open} daCorreggere={daCorreggere} stato={attive.join(" · ") || t("Nessuna")} />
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
                <div className="flex items-center gap-1.5 text-[10px] text-orange-700 bg-orange-50 dark:text-orange-300 dark:bg-orange-500/10 rounded px-2 py-1.5 ml-6">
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
