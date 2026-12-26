import { useState } from "react";
import { RigaImpostazione } from "./stileEditor";
import { Palette, Eye } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import type { EditorState } from "./useEditorState";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  state: EditorState;
  dispatch: React.Dispatch<any>;
  disabled?: boolean;
}

export function EditorPersonalizzazioneSection({ state, dispatch, disabled }: Props) {
  const t = useT();
  const [open, setOpen] = useState(false);

  function setField(field: string, value: unknown) {
    dispatch({ type: "SET_FIELD", field, value });
  }

  return (
    <div>
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger asChild>
          <RigaImpostazione icona={Palette} titolo={t("Personalizzazione")} aperta={open} stato={t(String((state as any).modello_grafico ?? "Standard"))} />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="px-4 pb-4 space-y-3 border-t pt-3">

            {/* ─── Modello grafico ─── */}
            <div>
              <Label className="text-[10px] text-muted-foreground">{t("Modello grafico")}</Label>
              <Select
                value={(state as any).modello_grafico ?? "Standard"}
                onValueChange={(v) => setField("modello_grafico", v)}
                disabled={disabled}
              >
                <SelectTrigger className="h-7 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Standard" className="text-xs">{t("Standard")}</SelectItem>
                  <SelectItem value="Light Smoke" className="text-xs">{t("Light Smoke")}</SelectItem>
                  <SelectItem value="Professional" className="text-xs">{t("Professional")}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* ─── Margini orizzontali ─── */}
            <div>
              <Label className="text-[10px] text-muted-foreground">{t("Margini orizzontali")}</Label>
              <Select
                value={(state as any).margini_orizzontali ?? "15mm"}
                onValueChange={(v) => setField("margini_orizzontali", v)}
                disabled={disabled}
              >
                <SelectTrigger className="h-7 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="10mm" className="text-xs">{t("10 mm")}</SelectItem>
                  <SelectItem value="15mm" className="text-xs">{t("15 mm")}</SelectItem>
                  <SelectItem value="20mm" className="text-xs">{t("20 mm")}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* ─── Margini verticali ─── */}
            <div>
              <Label className="text-[10px] text-muted-foreground">{t("Margini verticali")}</Label>
              <Select
                value={(state as any).margini_verticali ?? "15mm"}
                onValueChange={(v) => setField("margini_verticali", v)}
                disabled={disabled}
              >
                <SelectTrigger className="h-7 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="10mm" className="text-xs">{t("10 mm")}</SelectItem>
                  <SelectItem value="15mm" className="text-xs">{t("15 mm")}</SelectItem>
                  <SelectItem value="16mm" className="text-xs">{t("16 mm")}</SelectItem>
                  <SelectItem value="20mm" className="text-xs">{t("20 mm")}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* ─── Mostra scadenze ─── */}
            <div className="flex items-center gap-2 pt-1">
              <Eye className="h-3.5 w-3.5 text-muted-foreground" />
              <Switch
                checked={(state as any).mostra_scadenze ?? true}
                onCheckedChange={(v) => setField("mostra_scadenze", v)}
                disabled={disabled}
              />
              <Label className="text-xs text-muted-foreground cursor-pointer">{t("Mostra scadenze nel PDF")}</Label>
            </div>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}
