import { useState } from "react";
import { Trash2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useUpdateHrProfilo } from "@/hooks/useOrganigramma";
import { chiaviOperai } from "@/hooks/useOperai";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatDateIt } from "@/lib/formatters";
import type { HrProfilo } from "@/types/hr";

export function EliminaPersona({ persona, onSuccess }: { persona: HrProfilo; onSuccess: () => void }) {
  const t = useT();
  const qc = useQueryClient();
  const aggiorna = useUpdateHrProfilo();
  // Conserva la versione vista alla conferma anche se la query si aggiorna nel frattempo.
  const [scelta, scegli] = useState<HrProfilo | null>(null);

  async function conferma() {
    if (!scelta || aggiorna.isPending) return;
    try {
      await aggiorna.mutateAsync({ id: scelta.id, updated_at: scelta.updated_at, attivo: false });
    } catch {
      // L’hook mostra il motivo del rifiuto e rilegge la scheda in caso di conflitto.
      scegli(null);
      return;
    }
    void qc.invalidateQueries({ queryKey: chiaviOperai.tutti });
    scegli(null);
    onSuccess();
  }

  return (
    <AlertDialog open={!!scelta} onOpenChange={(open) => {
      if (!aggiorna.isPending) scegli(open ? persona : null);
    }}>
      <AlertDialogTrigger asChild>
        <Button type="button" size="sm" variant="outline" className="gap-1.5 text-destructive">
          <Trash2 className="h-4 w-4" aria-hidden="true" />{t("Elimina")}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("Eliminare dagli attivi {nome}?", { nome: [scelta?.nome, scelta?.cognome].join(" ") })}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2">
              {scelta?.created_at && <p>{t("Scheda creata il {data}", { data: formatDateIt(scelta.created_at) })}</p>}
              <p>{scelta?.employee_id ? t("Anche il dipendente collegato diventerà inattivo.") : t("Questa scheda non ha un dipendente collegato.")}</p>
              <p>{t("Lo storico e i documenti restano disponibili. Per ripristinare la scheda, apri Cessati e riattiva Persona attiva in Modifica → Contratto.")}</p>
              <p>{t("L’eventuale account di accesso non viene eliminato.")}</p>
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={aggiorna.isPending}>{t("Annulla")}</AlertDialogCancel>
          <Button type="button" variant="destructive" disabled={aggiorna.isPending} onClick={() => void conferma()}>
            {t("Elimina dagli attivi")}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
