/** Ogni azienda sceglie quali dati vuole in ogni scheda persona: da qui dipendono «Mancano…» e «Schede incomplete». */
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { DATI_SCHEDA } from "@/lib/personale/datiMancanti";
import type { useDatiRichiesti } from "@/hooks/useDatiRichiesti";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function DatiRichiestiDialog({ aperto, onAperto, regola }: { aperto: boolean; onAperto: (v: boolean) => void; regola: ReturnType<typeof useDatiRichiesti> }) {
  const t = useT();
  const [scelti, setScelti] = useState<string[]>([]);
  // Solo all'apertura: un ricaricamento non deve annullare le spunte appena messe.
  const [eraAperto, setEraAperto] = useState(false);
  if (aperto !== eraAperto) {
    setEraAperto(aperto);
    if (aperto) setScelti([...regola.richiesti]);
  }
  const salva = async () => {
    try { await regola.salva.mutateAsync(scelti); onAperto(false); } catch { /* già detto a schermo */ }
  };
  return (
    <Dialog open={aperto} onOpenChange={onAperto}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("Dati richiesti nelle schede")}</DialogTitle>
          <DialogDescription>{t("Vale per tutta l'azienda. Una scheda senza questi dati risulta incompleta, ma si salva lo stesso.")}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3 max-[380px]:grid-cols-1">
          {DATI_SCHEDA.map((d) => (
            <div key={d.chiave} className="flex items-center gap-2">
              <Checkbox id={`richiesto-${d.chiave}`} checked={scelti.includes(d.chiave)}
                onCheckedChange={(v) => setScelti((s) => v ? [...s, d.chiave] : s.filter((x) => x !== d.chiave))} />
              <Label htmlFor={`richiesto-${d.chiave}`} className="font-normal">{t(d.etichetta)}</Label>
            </div>
          ))}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onAperto(false)}>{t("Annulla")}</Button>
          <Button type="button" disabled={regola.salva.isPending} onClick={() => void salva()}>{t("Salva")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
