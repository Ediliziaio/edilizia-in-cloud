import { useState } from "react";
import { RigaImpostazione } from "./stileEditor";
import { Receipt } from "lucide-react";
import { Label } from "@/components/ui/label";
import { CampoDecimale } from "@/components/ui/campo-decimale";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { numeriIlleggibili, numeroDelCampo } from "@/lib/fatturazione/numeriIlleggibili";
import { formatCurrency } from "@/lib/formatters";
import { numeroScritto } from "@/lib/parseDecimalIT";
import { etichettaNaturaIva } from "@/lib/fatturazione/etichetteIva";
import { CAUSALI_RITENUTA, TIPI_CASSA_PREVIDENZIALE, NATURE_IVA } from "@/types/fatturazione";
import type { EditorState } from "./useEditorState";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  state: EditorState;
  dispatch: React.Dispatch<any>;
  disabled?: boolean;
}

export function EditorContributiRitenuteSection({ state, dispatch, disabled }: Props) {
  const t = useT();
  const [open, setOpen] = useState(false);

  function setField(field: string, value: unknown) {
    dispatch({ type: "SET_FIELD", field, value });
  }

  // Accendendo una voce entrano davvero i valori che il modulo mostra (20%, 4%…):
  // prima erano solo a video, il dato restava vuoto e il calcolo faceva zero. Lo stesso vale
  // per un'aliquota che non si leggeva quando la voce è stata spenta.
  function accendi(voce: string, attiva: boolean, predefiniti: Record<string, unknown>) {
    const pieni = Object.fromEntries(
      Object.entries(predefiniti).filter(([campo]) => {
        const valore = (state as Record<string, unknown>)[campo];
        return valore == null || Number.isNaN(valore);
      }),
    );
    dispatch({ type: "SET_PAGAMENTO", fields: { [voce]: attiva, ...(attiva ? pieni : {}) } });
  }

  const attive = [
    state.cassa_previdenziale && t("Cassa previdenziale"),
    state.rivalsa_inps && t("Rivalsa"),
    state.ritenuta_acconto && t("Ritenuta d'acconto"),
    state.altra_ritenuta && t("Altra ritenuta"),
  ].filter(Boolean) as string[];
  const daCorreggere = numeriIlleggibili(state).some((e) => /^(cassa|rivalsa|ritenuta|altra_ritenuta)/.test(e.field));

  return (
    <div>
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger asChild>
          <RigaImpostazione icona={Receipt} titolo={t("Contributi e Ritenute")} aperta={open} daCorreggere={daCorreggere} stato={attive.join(" · ") || t("Nessuna")} />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="px-4 pb-4 space-y-4 border-t pt-3">

            {/* ─── Cassa professionisti ─── */}
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <Switch
                  id="opz-cassa_previdenziale"
                  checked={state.cassa_previdenziale ?? false}
                  onCheckedChange={(v) => accendi("cassa_previdenziale", v, { cassa_tipo: "TC06", cassa_aliquota: 4 })}
                  disabled={disabled}
                  className="scale-75"
                />
                <Label htmlFor="opz-cassa_previdenziale" className="text-xs text-muted-foreground">{t("Cassa previdenziale")}</Label>
              </div>
              {state.cassa_previdenziale && (
                <div className="space-y-2 pl-5 border-l-2 border-muted ml-1">
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <Label className="text-[10px] text-muted-foreground">{t("Tipo cassa")}</Label>
                      <Select value={state.cassa_tipo ?? "TC06"} onValueChange={(v) => setField("cassa_tipo", v)} disabled={disabled}>
                        <SelectTrigger className="h-7 text-[10px]"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {Object.entries(TIPI_CASSA_PREVIDENZIALE).map(([k, v]) => (
                            <SelectItem key={k} value={k} className="text-xs">{k} – {v}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label className="text-[10px] text-muted-foreground">{t("Aliquota %")}</Label>
                      <CampoDecimale
                        value={state.cassa_aliquota ?? 4}
                        leggi={numeroScritto}
                        onCommit={(...letto) => setField("cassa_aliquota", numeroDelCampo(...letto))}
                        aria-label={t("Aliquota %")}
                        className="h-7 text-xs text-right"
                        disabled={disabled}
                      />
                    </div>
                    <div>
                      <Label className="text-[10px] text-muted-foreground">{t("Contributo")}</Label>
                      <div className="h-7 flex items-center text-xs font-medium px-2 bg-muted/50 rounded border">
                        +{formatCurrency(state.cassa_importo ?? 0)}
                      </div>
                    </div>
                  </div>
                  <div>
                    <Label className="text-[10px] text-muted-foreground">{t("IVA del contributo cassa")}</Label>
                    <Select value={state.cassa_aliquota_iva ?? "22"} onValueChange={v => setField("cassa_aliquota_iva", v)} disabled={disabled}>
                      <SelectTrigger className="h-7 text-xs" aria-label={t("IVA del contributo cassa")}><SelectValue /></SelectTrigger>
                      <SelectContent>{["22","10","5","4"].map(v => <SelectItem key={v} value={v}>{v}%</SelectItem>)}{Object.keys(NATURE_IVA).map((k) => <SelectItem key={k} value={k}>0% · {etichettaNaturaIva(k, state.data_emissione)}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                  <div className="flex items-center gap-2">
                    <Switch
                      id="opz-cassa_ritenuta"
                      checked={state.cassa_ritenuta ?? false}
                      onCheckedChange={(v) => setField("cassa_ritenuta", v)}
                      disabled={disabled}
                      className="scale-75"
                    />
                    <Label htmlFor="opz-cassa_ritenuta" className="text-[10px] text-muted-foreground">{t("Soggetta a ritenuta")}</Label>
                  </div>
                </div>
              )}
            </div>

            {/* ─── Rivalsa INPS ─── */}
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <Switch
                  id="opz-rivalsa_inps"
                  checked={state.rivalsa_inps ?? false}
                  onCheckedChange={(v) => accendi("rivalsa_inps", v, { rivalsa_tipo: "TC22", rivalsa_aliquota: 4 })}
                  disabled={disabled}
                  className="scale-75"
                />
                <Label htmlFor="opz-rivalsa_inps" className="text-xs text-muted-foreground">{t("Rivalsa INPS (Gestione Separata)")}</Label>
              </div>
              {state.rivalsa_inps && (
                <div className="space-y-2 pl-5 border-l-2 border-muted ml-1">
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <Label className="text-[10px] text-muted-foreground">{t("Tipo")}</Label>
                      <Select value={state.rivalsa_tipo ?? "TC22"} onValueChange={(v) => setField("rivalsa_tipo", v)} disabled={disabled}>
                        <SelectTrigger className="h-7 text-[10px]"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {Object.entries(TIPI_CASSA_PREVIDENZIALE).map(([k, v]) => (
                            <SelectItem key={k} value={k} className="text-xs">{k} – {v}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label className="text-[10px] text-muted-foreground">{t("Aliquota %")}</Label>
                      <CampoDecimale
                        value={state.rivalsa_aliquota ?? 4}
                        leggi={numeroScritto}
                        onCommit={(...letto) => setField("rivalsa_aliquota", numeroDelCampo(...letto))}
                        aria-label={t("Aliquota %")}
                        className="h-7 text-xs text-right"
                        disabled={disabled}
                      />
                    </div>
                    <div>
                      <Label className="text-[10px] text-muted-foreground">{t("Rivalsa")}</Label>
                      <div className="h-7 flex items-center text-xs font-medium px-2 bg-muted/50 rounded border">
                        +{formatCurrency(state.rivalsa_importo ?? 0)}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* ─── Ritenuta d'acconto ─── */}
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <Switch
                  id="opz-ritenuta_acconto"
                  checked={state.ritenuta_acconto ?? false}
                  onCheckedChange={(v) => accendi("ritenuta_acconto", v, { ritenuta_tipo: "RT01", ritenuta_aliquota: 20, ritenuta_causale: "A" })}
                  disabled={disabled}
                  className="scale-75"
                />
                <Label htmlFor="opz-ritenuta_acconto" className="text-xs text-muted-foreground">{t("Ritenuta d'acconto")}</Label>
              </div>
              {state.ritenuta_acconto && (
                <div className="space-y-2 pl-5 border-l-2 border-muted ml-1">
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <Label className="text-[10px] text-muted-foreground">{t("Tipo")}</Label>
                      <Select value={state.ritenuta_tipo ?? "RT01"} onValueChange={(v) => setField("ritenuta_tipo", v)} disabled={disabled}>
                        <SelectTrigger className="h-7 text-[10px]"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="RT01" className="text-xs">{t("RT01 – Persone fisiche")}</SelectItem>
                          <SelectItem value="RT02" className="text-xs">{t("RT02 – Persone giuridiche")}</SelectItem>
                          <SelectItem value="RT03" className="text-xs">{t("RT03 – Contributo INPS")}</SelectItem>
                          <SelectItem value="RT04" className="text-xs">{t("RT04 – Contributo ENASARCO")}</SelectItem>
                          <SelectItem value="RT05" className="text-xs">{t("RT05 – Contributo ENPAM")}</SelectItem>
                          <SelectItem value="RT06" className="text-xs">{t("RT06 – Altro contributo")}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label className="text-[10px] text-muted-foreground">{t("Aliquota %")}</Label>
                      <CampoDecimale
                        value={state.ritenuta_aliquota ?? 20}
                        leggi={numeroScritto}
                        onCommit={(...letto) => setField("ritenuta_aliquota", numeroDelCampo(...letto))}
                        aria-label={t("Aliquota %")}
                        className="h-7 text-xs text-right"
                        disabled={disabled}
                      />
                    </div>
                    <div>
                      <Label className="text-[10px] text-muted-foreground">{t("Importo")}</Label>
                      <div className="h-7 flex items-center text-xs text-destructive font-medium px-2 bg-muted/50 rounded border">
                        -{formatCurrency(state.ritenuta_importo ?? 0)}
                      </div>
                    </div>
                  </div>
                  <div>
                    <Label className="text-[10px] text-muted-foreground">{t("Causale pagamento")}</Label>
                    <Select
                      value={state.ritenuta_causale ?? "A"}
                      onValueChange={(v) => {
                        setField("ritenuta_causale", v);
                        // Condominio (art. 25-ter DPR 600/73): la ritenuta è del 4%.
                        if (v === "W") setField("ritenuta_aliquota", 4);
                      }}
                      disabled={disabled}
                    >
                      <SelectTrigger className="h-7 text-[10px]"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {Object.entries(CAUSALI_RITENUTA).map(([k, v]) => (
                          <SelectItem key={k} value={k} className="text-xs">{k} – {v}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              )}
            </div>

            {/* ─── Altra ritenuta ─── */}
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <Switch
                  id="opz-altra_ritenuta"
                  checked={state.altra_ritenuta ?? false}
                  onCheckedChange={(v) => setField("altra_ritenuta", v)}
                  disabled={disabled}
                  className="scale-75"
                />
                <Label htmlFor="opz-altra_ritenuta" className="text-xs text-muted-foreground">{t("Altra ritenuta")}</Label>
              </div>
              {state.altra_ritenuta && (
                <div className="space-y-2 pl-5 border-l-2 border-muted ml-1">
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <Label className="text-[10px] text-muted-foreground">{t("Tipo")}</Label>
                      <Select value={state.altra_ritenuta_tipo ?? "RT03"} onValueChange={(v) => setField("altra_ritenuta_tipo", v)} disabled={disabled}>
                        <SelectTrigger className="h-7 text-[10px]"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="RT03" className="text-xs">{t("RT03 – Contributo INPS")}</SelectItem>
                          <SelectItem value="RT04" className="text-xs">{t("RT04 – Contributo ENASARCO")}</SelectItem>
                          <SelectItem value="RT05" className="text-xs">{t("RT05 – Contributo ENPAM")}</SelectItem>
                          <SelectItem value="RT06" className="text-xs">{t("RT06 – Altro contributo")}</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label className="text-[10px] text-muted-foreground">{t("Aliquota %")}</Label>
                      <CampoDecimale
                        value={state.altra_ritenuta_aliquota ?? 0}
                        leggi={numeroScritto}
                        onCommit={(...letto) => setField("altra_ritenuta_aliquota", numeroDelCampo(...letto))}
                        aria-label={t("Aliquota %")}
                        className="h-7 text-xs text-right"
                        disabled={disabled}
                      />
                    </div>
                    <div>
                      <Label className="text-[10px] text-muted-foreground">{t("Importo")}</Label>
                      <div className="h-7 flex items-center text-xs text-destructive font-medium px-2 bg-muted/50 rounded border">
                        -{formatCurrency(state.altra_ritenuta_importo ?? 0)}
                      </div>
                    </div>
                  </div>
                  <div>
                    <Label className="text-[10px] text-muted-foreground">{t("Causale pagamento")}</Label>
                    <Select value={state.altra_ritenuta_causale ?? "A"} onValueChange={(v) => setField("altra_ritenuta_causale", v)} disabled={disabled}>
                      <SelectTrigger className="h-7 text-[10px]"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {Object.entries(CAUSALI_RITENUTA).map(([k, v]) => (
                          <SelectItem key={k} value={k} className="text-xs">{k} – {v}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              )}
            </div>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}
