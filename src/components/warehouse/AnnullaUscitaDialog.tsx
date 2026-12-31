/**
 * Annulla un'uscita registrata per sbaglio: la merce rientra al costo di quando era uscita e l'uscita
 * resta in elenco come «Annullata», col motivo. Con una bolla attiva non si può: prima si elimina quella.
 */
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { ExternalLink, Loader2, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAnnullaUscita, type UscitaRow } from "@/hooks/warehouse/useWarehouseUscita";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";

export function AnnullaUscitaDialog({ uscita, onChiudi }: { uscita: UscitaRow; onChiudi: () => void }) {
  const t = useT();
  const navigate = useNavigate();
  const annulla = useAnnullaUscita();
  const [motivo, setMotivo] = useState("");
  const conferma = () => annulla.mutate({ uscitaId: uscita.id, motivo: motivo.trim() }, {
    onSuccess: (esito) => {
      const n = (q: number) => q.toLocaleString(intlCampo(), { maximumFractionDigits: 4 });
      const avvisi = [
        esito.gia_rientrata > 0 && t("{n} erano già rientrati con un reso.", { n: n(esito.gia_rientrata) }),
        esito.prenotazione_non_ripristinata > 0 && t("{n} non sono tornati prenotati per la commessa: controlla la prenotazione.", { n: n(esito.prenotazione_non_ripristinata) }),
      ].filter(Boolean).join(" ");
      if (avvisi) toast.warning(t("Uscita {numero} annullata", { numero: uscita.numero }), { description: avvisi });
      else toast.success(t("Uscita {numero} annullata", { numero: uscita.numero }), { description: t("La merce è rientrata in magazzino.") });
      onChiudi();
    },
  });
  return (
    <Dialog open onOpenChange={(aperta) => { if (!aperta && !annulla.isPending) onChiudi(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("Annulla l'uscita {numero}", { numero: uscita.numero })}</DialogTitle>
          <DialogDescription>
            {uscita.documento_id
              ? t("Questa uscita ha una bolla. Elimina prima la bolla, poi torna qui per annullare l'uscita.")
              : t("La merce rientra in magazzino al costo di quando è uscita. L'uscita resta in elenco come annullata, col motivo.")}
          </DialogDescription>
        </DialogHeader>
        {!uscita.documento_id && (
          <div className="space-y-1.5">
            <Label htmlFor="motivo-annullo">{t("Motivo")}</Label>
            <Textarea id="motivo-annullo" rows={3} maxLength={500} value={motivo} disabled={annulla.isPending}
              placeholder={t("Es. quantità sbagliata, commessa sbagliata…")} onChange={(e) => setMotivo(e.target.value)} />
          </div>
        )}
        {annulla.isError && <p role="alert" className="text-sm text-destructive">{messaggioErrore(annulla.error)}</p>}
        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="outline" disabled={annulla.isPending} onClick={onChiudi}>{t("Chiudi")}</Button>
          {uscita.documento_id ? (
            <Button onClick={() => navigate(`/azienda/documenti/${uscita.documento_id}`)}><ExternalLink className="h-4 w-4" aria-hidden />{t("Apri bolla")}</Button>
          ) : (
            <Button variant="destructive" disabled={!motivo.trim() || annulla.isPending} onClick={conferma}>
              {annulla.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Undo2 className="h-4 w-4" aria-hidden />}{t("Annulla uscita")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
