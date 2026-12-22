/** Le versioni salvate di un modello: si rileggono e si rimettono nell'editor (22/12/2026). */
import { useState } from "react";
import DOMPurify from "dompurify";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useVersioniModello, type VersioneModello } from "@/hooks/useCondizioniStoria";
import { htmlDelModello } from "@/lib/condizioni/archivio";
import { htmlPerEditorContratto } from "@/lib/preventivi/contrattoEditor";
import { cn } from "@/lib/utils";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

export function CronologiaModello({ modelloId, attuale, puoRipristinare, onRipristina, onChiudi }: {
  modelloId: string; attuale: number; puoRipristinare: boolean; onRipristina: (v: VersioneModello) => void; onChiudi: () => void;
}) {
  const t = useT();
  const { data: versioni = [], isLoading, isError, refetch } = useVersioniModello(modelloId);
  const [scelta, setScelta] = useState<number | null>(null);
  const vista = versioni.find((v) => v.versione === scelta) ?? versioni[0] ?? null;
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onChiudi(); }}>
      <DialogContent className="flex max-h-[88dvh] flex-col sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{t("Cronologia del modello")}</DialogTitle>
          <DialogDescription>{t("Ogni salvataggio resta qui. I documenti già partiti tengono la versione con cui sono usciti.")}</DialogDescription>
        </DialogHeader>
        {isLoading ? <p role="status" className="text-sm text-muted-foreground">{t("Carico…")}</p>
          : isError ? <p role="alert" className="flex items-center gap-2 text-sm">{t("Le versioni non si leggono.")}<Button size="sm" variant="outline" onClick={() => void refetch()}>{t("Riprova")}</Button></p>
          : !vista ? <p className="text-sm text-muted-foreground">{t("Ancora nessuna versione salvata.")}</p> : (
          <div className="grid min-h-0 flex-1 gap-3 sm:grid-cols-[13rem_minmax(0,1fr)]">
            <ul className="max-h-40 space-y-1 overflow-y-auto sm:max-h-[60dvh]">
              {versioni.map((v) => (
                <li key={v.versione}>
                  <button type="button" aria-pressed={v.versione === vista.versione} onClick={() => setScelta(v.versione)}
                    className={cn("w-full rounded-md border px-2.5 py-1.5 text-left text-sm", v.versione === vista.versione ? "border-primary bg-primary/5" : "hover:bg-muted/50")}>
                    <span className="font-medium">{t("Versione {n}", { n: v.versione })}</span>
                    {v.versione === attuale && <span className="ml-1.5 text-[11px] text-emerald-700">{t("attuale")}</span>}
                    <span className="block text-[11px] text-muted-foreground">
                      {v.created_at ? new Date(v.created_at).toLocaleString(intlCampo(), { dateStyle: "medium", timeStyle: "short" }) : ""}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            <div className="flex min-h-0 min-w-0 flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <p className="truncate text-sm font-medium">{vista.nome}</p>
                {puoRipristinare && vista.versione !== attuale && (
                  <Button size="sm" variant="outline" onClick={() => onRipristina(vista)}>{t("Rimetti questa versione")}</Button>
                )}
              </div>
              <div className="max-h-[56dvh] overflow-y-auto rounded-md border p-3 text-sm [&_h3]:mt-3 [&_h3]:font-semibold [&_p]:my-1"
                dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(htmlPerEditorContratto(htmlDelModello({ clausole: vista.clausole }))) }} />
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
