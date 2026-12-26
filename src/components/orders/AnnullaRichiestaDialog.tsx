import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { OperazioneSubappalto, RichiestaDaLavorazioni } from "@/lib/subappaltatori/richiesteDaLavorazioni";

/** Una bozza mai uscita si elimina; una richiesta già inviata si annulla, resta nello storico e si può riaprire. */
export function AnnullaRichiestaDialog({ richiesta, aggiorna, onChiudi }: {
  richiesta: RichiestaDaLavorazioni; aggiorna: (op: OperazioneSubappalto) => Promise<unknown>; onChiudi: () => void;
}) {
  const t = useT();
  const [motivo, setMotivo] = useState("");
  const [inCorso, setInCorso] = useState(false);
  const bozza = !richiesta.inviataIl && !richiesta.offerta;
  const conferma = async () => {
    setInCorso(true);
    try {
      await aggiorna(bozza ? { tipo: "elimina", id: richiesta.id } : { tipo: "annulla", id: richiesta.id, motivo: motivo.trim() || null });
      toast.success(bozza ? t("Bozza eliminata.") : t("Richiesta annullata."));
      onChiudi();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("Operazione non riuscita. Riprova."));
      setInCorso(false);
    }
  };
  return <Dialog open onOpenChange={(aperto) => { if (!aperto && !inCorso) onChiudi(); }}>
    <DialogContent className="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{bozza ? t("Eliminare la bozza per {ditta}?", { ditta: richiesta.ditta }) : t("Annullare la richiesta a {ditta}?", { ditta: richiesta.ditta })}</DialogTitle>
        <DialogDescription>{bozza
          ? t("La ditta non ha ricevuto nulla. La bozza non si può recuperare.")
          : t("Resta nello storico e la puoi riaprire. La ditta non riceve avvisi: se serve, avvisala tu.")}</DialogDescription>
      </DialogHeader>
      {!bozza && <label className="space-y-1 text-sm">{t("Motivo (facoltativo)")}
        <Textarea rows={2} maxLength={500} value={motivo} onChange={(e) => setMotivo(e.target.value)} /></label>}
      <DialogFooter>
        <Button variant="outline" disabled={inCorso} onClick={onChiudi}>{t("Indietro")}</Button>
        <Button variant="destructive" disabled={inCorso} onClick={() => void conferma()}>
          {inCorso && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}{bozza ? t("Elimina bozza") : t("Annulla richiesta")}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
