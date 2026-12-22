import { useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { useSalvaRegoleRichieste, type RegoleRichieste } from "@/hooks/useRichiesteEstese";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Chi decide sulle richieste. Gli amministratori sempre; i responsabili solo se l'azienda lo sceglie. */
export function ChiApprovaDialog({ companyId, regole, onClose }: { companyId: string; regole: RegoleRichieste; onClose: () => void }) {
  const t = useT();
  const salva = useSalvaRegoleRichieste(companyId);
  const [scelta, setScelta] = useState<RegoleRichieste>({ responsabile_ufficio: regole.responsabile_ufficio, responsabile_squadra: regole.responsabile_squadra });
  const voci: { chiave: keyof RegoleRichieste; titolo: string; testo: string }[] = [
    { chiave: "responsabile_ufficio", titolo: t("Responsabile dell'ufficio"), testo: t("Decide per le persone del suo ufficio.") },
    { chiave: "responsabile_squadra", titolo: t("Responsabile della squadra"), testo: t("Decide per gli operai della sua squadra, anche dal telefono.") },
  ];
  return (
    <Dialog open onOpenChange={(aperto) => { if (!aperto) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{t("Chi approva le richieste")}</DialogTitle>
          <DialogDescription>{t("Gli amministratori possono sempre decidere. Puoi aggiungere:")}</DialogDescription>
        </DialogHeader>
        <div className="divide-y rounded-lg border">
          {voci.map((v) => (
            <label key={v.chiave} className="flex cursor-pointer items-center justify-between gap-4 p-3">
              <span><span className="block text-sm font-medium">{v.titolo}</span><span className="block text-xs text-muted-foreground">{v.testo}</span></span>
              <Switch aria-label={v.titolo} checked={scelta[v.chiave]} onCheckedChange={(si) => setScelta((s) => ({ ...s, [v.chiave]: si }))} />
            </label>
          ))}
        </div>
        <p className="text-xs text-muted-foreground">
          {t("Un responsabile non approva le proprie richieste. Motivo e documenti di malattia, 104 e simili restano visibili solo all'ufficio.")}{" "}
          <Link className="text-primary underline" to="/azienda/personale?tab=uffici" onClick={onClose}>{t("Scegli i responsabili degli uffici")}</Link>
        </p>
        <DialogFooter className="gap-2 sm:space-x-0">
          <Button variant="outline" onClick={onClose}>{t("Annulla")}</Button>
          <Button disabled={salva.isPending} onClick={() => salva.mutate(scelta, { onSuccess: onClose })}>{t("Salva")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
