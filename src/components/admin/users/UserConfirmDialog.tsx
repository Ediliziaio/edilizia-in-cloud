import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Textarea } from "@/components/ui/textarea";
import { buttonVariants } from "@/components/ui/button";
import { nomePersona } from "@/lib/admin/userDirectory";
import type { AdminUserRow } from "@/hooks/superadmin/useAdminUsers";

export type Azione =
  | { tipo: "blocca" | "sblocca" | "chiudi-tutte" | "reset" | "rimanda" | "entra" }
  | { tipo: "chiudi-una"; sessionId: string; dispositivo: string };

function testi(azione: Azione, nome: string, email: string, proprio: boolean, maiEntrato: boolean) {
  const uscita = proprio ? " È il tuo account: potresti dover rientrare anche tu." : "";
  switch (azione.tipo) {
    case "blocca": return {
      titolo: `Bloccare ${nome}?`,
      testo: "Non potrà più entrare e tutti i suoi dispositivi vengono disconnessi. Non si cancella nulla: puoi sbloccare quando vuoi.",
      conferma: "Blocca accesso",
    };
    case "sblocca": return {
      titolo: `Sbloccare ${nome}?`,
      testo: "Potrà di nuovo entrare. Vengono azzerati anche i tentativi di accesso falliti.",
      conferma: "Sblocca accesso",
    };
    case "chiudi-tutte": return {
      titolo: `Chiudere tutte le sessioni di ${nome}?`,
      testo: `Viene disconnesso da tutti i dispositivi e dovrà rientrare con la sua password.${uscita}`,
      conferma: "Chiudi tutte",
    };
    case "chiudi-una": return {
      titolo: "Chiudere questa sessione?",
      testo: `${azione.dispositivo}: dovrà rientrare. Gli altri dispositivi restano collegati.${uscita}`,
      conferma: "Chiudi sessione",
    };
    case "entra": return {
      titolo: `Accedere come ${nome}?`,
      testo: `Lasci il tuo account e vedi l’app con i suoi permessi: quello che fai risulta fatto da questa persona. Per tornare c’è il pulsante in alto. L’accesso resta nel registro attività.${maiEntrato ? " Non è mai entrato: dopo il tuo ingresso risulterà già entrato e sparirà da «Mai entrati»." : ""}`,
      conferma: "Accedi",
    };
    case "rimanda": return {
      titolo: `Rimandare l’accesso a ${nome}?`,
      testo: `Parte un’email a ${email} con una password nuova e il pulsante per entrare. Se ne aveva già ricevuta una, quella smette di funzionare. L’operazione resta nel registro attività.`,
      conferma: "Rimanda accesso",
    };
    case "reset": return {
      titolo: `Reset password di ${nome}?`,
      testo: `Viene generata una nuova password e spedita a ${email}. La password attuale smette subito di funzionare. L’operazione resta nel registro attività.`,
      conferma: "Reset e invia",
    };
  }
}

export function UserConfirmDialog({ azione, utente, proprio, inCorso, motivo, onMotivo, onConferma, onAnnulla, onFocusRitorno }: {
  azione: Azione | null;
  utente: AdminUserRow | null;
  proprio: boolean;
  inCorso: boolean;
  motivo: string;
  onMotivo: (testo: string) => void;
  onConferma: () => void;
  onAnnulla: () => void;
  onFocusRitorno: () => void;
}) {
  const t = azione && utente ? testi(azione, nomePersona(utente), utente.email ?? "", proprio, !utente.ultimo_accesso) : null;
  return (
    <AlertDialog open={!!t} onOpenChange={(open) => { if (!open) onAnnulla(); }}>
      {t && (
        <AlertDialogContent onCloseAutoFocus={(e) => { e.preventDefault(); onFocusRitorno(); }}>
          <AlertDialogHeader>
            <AlertDialogTitle className="break-words">{t.titolo}</AlertDialogTitle>
            <AlertDialogDescription>{t.testo}</AlertDialogDescription>
          </AlertDialogHeader>
          {azione?.tipo === "blocca" && (
            <div className="space-y-1">
              <label htmlFor="motivo-blocco" className="text-sm font-medium">Motivo (facoltativo)</label>
              <Textarea id="motivo-blocco" value={motivo} maxLength={300} disabled={inCorso} aria-describedby="motivo-blocco-aiuto"
                placeholder="Bloccato dall'amministratore" onChange={(e) => onMotivo(e.target.value)} />
              <p id="motivo-blocco-aiuto" className="text-xs text-muted-foreground">
                Non compare a chi viene bloccato. Lo può leggere l’amministratore della sua azienda e resta nel registro attività.
              </p>
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={inCorso}>Annulla</AlertDialogCancel>
            <AlertDialogAction disabled={inCorso}
              className={azione?.tipo === "blocca" ? buttonVariants({ variant: "destructive" }) : undefined}
              onClick={(e) => { e.preventDefault(); onConferma(); }}>
              {inCorso ? "Operazione in corso…" : t.conferma}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      )}
    </AlertDialog>
  );
}
