// src/components/manutenzione/RinnovaContrattoDialog.tsx
// Il rinnovo lo conferma una persona: nuova scadenza e canone. I canoni di prima non cambiano.
import { useId, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CampoNumeroIT } from "@/components/ui/campo-numero-it";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRinnovaContratto, useRinnovi } from "@/hooks/useContrattoManutenzione";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { dataIt, FATTURAZIONE, unAnnoDopo, type ContrattoManutenzione } from "@/lib/manutenzione/contratto";
import { formattaEuro } from "@/lib/orders/commesseGenerali";
import { numeroScritto } from "@/lib/parseDecimalIT";

export function RinnovaContrattoDialog({ contratto: c, onClose }: { contratto: ContrattoManutenzione; onClose: () => void }) {
  const t = useT();
  const id = useId();
  const rinnova = useRinnovaContratto();
  const { data: storico = [] } = useRinnovi(c.id, true);
  const [scadenza, setScadenza] = useState(unAnnoDopo(c.data_scadenza!));
  const [canone, setCanone] = useState(String(c.importo_canone ?? 0).replace(".", ","));

  const conferma = () => {
    const importo = numeroScritto(canone);
    if (importo === null || Number.isNaN(importo)) { toast.error(t("Il canone non è un importo valido")); return; }
    if (!scadenza || scadenza <= c.data_scadenza!) { toast.error(t("La nuova scadenza deve venire dopo quella di adesso.")); return; }
    rinnova.mutate({ contratto: c, scadenza, canone: importo }, {
      onSuccess: () => { toast.success(t("Contratto rinnovato fino al {data}", { data: dataIt(scadenza) })); onClose(); },
      onError: (e: Error) => toast.error(e.message || t("Operazione non riuscita")),
    });
  };

  return (
    <Dialog open onOpenChange={(o) => !o && !rinnova.isPending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("Rinnova il contratto")}</DialogTitle>
          <DialogDescription>{t("«{nome}» vale fino al {data}. Il canone nuovo parte da lì.", { nome: c.nome_contratto, data: dataIt(c.data_scadenza!) })}</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-scadenza`}>{t("Nuova scadenza")}</Label>
            <Input id={`${id}-scadenza`} type="date" min={c.data_scadenza!} value={scadenza} onChange={(e) => setScadenza(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-canone`}>{t("Canone, {ogni}", { ogni: t(FATTURAZIONE[c.tipo_fatturazione ?? "annuale"]?.nome ?? "ogni anno") })}</Label>
            <CampoNumeroIT id={`${id}-canone`} testo={canone} onTesto={setCanone} />
          </div>
        </div>
        {storico.length > 0 && (
          <ul aria-label={t("Rinnovi di prima")} className="space-y-1 text-xs text-muted-foreground">
            {storico.map((r) => <li key={r.id}>{t("Fino al {data}: {importo}", { data: dataIt(r.scadenza_prima), importo: formattaEuro(Number(r.canone_prima)) })}</li>)}
          </ul>
        )}
        <DialogFooter className="flex-col gap-2 sm:flex-row">
          <Button variant="outline" className="max-sm:hidden" disabled={rinnova.isPending} onClick={onClose}>{t("Annulla")}</Button>
          <Button onClick={conferma} disabled={rinnova.isPending}>{rinnova.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />}{t("Rinnova")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
