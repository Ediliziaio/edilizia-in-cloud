import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { pubblicato, type Corso } from "@/lib/formazione/corsi";

/** `assegnati` è `null` quando il conto delle persone non si è potuto leggere: si dice, invece di far finta che sia zero. */
export function EliminaCorsoDialog({ corso, assegnati, onElimina, onBozza, onClose }: {
  corso: Corso; assegnati: number | null; onElimina: () => Promise<void>; onBozza: () => void; onClose: () => void;
}) {
  const t = useT();
  const [elimino, setElimino] = useState(false);
  const elimina = async () => {
    setElimino(true);
    try {
      await onElimina();
      toast.success(t("Corso eliminato"));
      onClose();
    } catch {
      toast.error(t("Corso non eliminato. Riprova."));
      setElimino(false);
    }
  };
  return <AlertDialog open onOpenChange={(aperto) => { if (!aperto && !elimino) onClose(); }}>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>{t("Eliminare «{title}»?", { title: corso.title })}</AlertDialogTitle>
        <AlertDialogDescription>
          {assegnati === null ? t("Se qualcuno ha questo corso, si perde anche quello che ha già fatto.")
            : assegnati === 1 ? t("1 persona ha questo corso: si perde anche quello che ha già fatto.")
            : assegnati ? t("{n} persone hanno questo corso: si perde anche quello che hanno già fatto.", { n: assegnati })
            : t("Si eliminano anche i suoi contenuti.")}{" "}
          {t("Non si può annullare.")}
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel disabled={elimino}>{t("Annulla")}</AlertDialogCancel>
        {pubblicato(corso) && <Button type="button" variant="outline" disabled={elimino} onClick={onBozza}>{t("Rimetti in bozza")}</Button>}
        <Button type="button" variant="destructive" disabled={elimino} onClick={() => void elimina()}>{elimino && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{t("Elimina")}</Button>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}
