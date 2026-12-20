import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

/**
 * Conferma prima di un'azione che pesa (eliminare, fermare gli invii): il testo dice
 * cosa succede davvero, coi numeri, non «sei sicuro?».
 */
export function Conferma({ aperta, onChiudi, titolo, testo, conferma, onConferma, distruttiva = true }: {
  aperta: boolean; onChiudi: () => void; titolo: string; testo: string; conferma: string;
  onConferma: () => void | Promise<void>; distruttiva?: boolean;
}) {
  return (
    <AlertDialog open={aperta} onOpenChange={(v) => { if (!v) onChiudi(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{titolo}</AlertDialogTitle>
          <AlertDialogDescription>{testo}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Annulla</AlertDialogCancel>
          <AlertDialogAction
            className={distruttiva ? "bg-destructive text-destructive-foreground hover:bg-destructive/90" : undefined}
            onClick={() => { onChiudi(); void onConferma(); }}
          >
            {conferma}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
