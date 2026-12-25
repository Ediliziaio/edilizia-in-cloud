import { useState } from "react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Switch } from "@/components/ui/switch";

export interface TestoConferma {
  titolo: string;
  /** A chi si applica: è la prima cosa che si legge. */
  chi: string;
  /** Che cosa cambia. */
  effetto: string;
  conferma: string;
}

/**
 * Un interruttore che salva subito e vale per più aziende: prima di salvare si legge a chi si applica e che cosa cambia.
 * `testo` riceve il valore nuovo, così accendere e spegnere hanno parole proprie.
 */
export function InterruttoreConferma({ acceso, nome, testo, onConferma, disabled, className }: {
  acceso: boolean;
  /** Nome dell'interruttore per i lettori di schermo. */
  nome: string;
  testo: (nuovo: boolean) => TestoConferma;
  onConferma: (nuovo: boolean) => void;
  disabled?: boolean;
  className?: string;
}) {
  const [aperta, setAperta] = useState(false);
  // Il verso si ferma all'apertura: se intanto il valore cambia da un'altra parte, i pulsanti dicono ancora il vero.
  const [nuovo, setNuovo] = useState(!acceso);
  const t = testo(nuovo);
  return (
    <>
      <Switch checked={acceso} disabled={disabled} className={className} aria-label={nome} onCheckedChange={(v) => { setNuovo(v); setAperta(true); }} />
      <AlertDialog open={aperta} onOpenChange={setAperta}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.titolo}</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <dl className="space-y-1.5 text-left text-sm">
                <div><dt className="inline font-medium text-foreground">Vale per: </dt><dd className="inline">{t.chi}</dd></div>
                <div><dt className="inline font-medium text-foreground">Che cosa cambia: </dt><dd className="inline">{t.effetto}</dd></div>
              </dl>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction onClick={() => onConferma(nuovo)}>{t.conferma}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
