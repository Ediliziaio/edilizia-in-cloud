import { useId, useRef, useState, type FormEvent } from "react";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Riquadro } from "@/components/admin/users/UserSection";
import type { AzioniUtente } from "@/components/admin/users/useAzioniUtente";
import { useAdminUserContacts, type ContattiSalvati } from "@/hooks/superadmin/useAdminUserHistory";
import type { AdminUserRow } from "@/hooks/superadmin/useAdminUsers";
import { controllaContatti, emailCambiata, motivoEmailBloccata, nomePersona, type DatiContatti } from "@/lib/admin/userDirectory";

const CAMPI: Array<{ id: keyof DatiContatti; label: string; tipo: string; largo?: boolean }> = [
  { id: "nome", label: "Nome", tipo: "text" },
  { id: "cognome", label: "Cognome", tipo: "text" },
  { id: "email", label: "Email di accesso", tipo: "email", largo: true },
  { id: "telefono", label: "Telefono", tipo: "tel", largo: true },
];

interface Props { utente: AdminUserRow; azioni: AzioniUtente; onFine: () => void }

/** Correzione dei contatti: parte dai dati salvati adesso, non da quelli dell'elenco. */
export function UserContactsForm(props: Props) {
  const salvati = useAdminUserContacts(props.utente.id);
  return (
    <Riquadro titolo="Correggi i contatti">
      {salvati.data ? (
        <Campi {...props} prima={salvati.data} />
      ) : salvati.error ? (
        <div role="alert" className="space-y-2 text-sm text-destructive">
          <p>Impossibile leggere i dati da correggere.</p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => void salvati.refetch()}>Riprova</Button>
            <Button type="button" variant="ghost" size="sm" onClick={props.onFine}>Annulla</Button>
          </div>
        </div>
      ) : (
        <div aria-busy="true" aria-label="Caricamento contatti" className="space-y-2"><Skeleton className="h-9 w-full" /><Skeleton className="h-9 w-full" /><Skeleton className="h-9 w-full" /></div>
      )}
    </Riquadro>
  );
}

function Campi({ utente, azioni, onFine, prima }: Props & { prima: ContattiSalvati }) {
  const base = useId();
  const salva = useRef<HTMLButtonElement>(null);
  const [dati, setDati] = useState<DatiContatti>({ nome: prima.nome, cognome: prima.cognome, telefono: prima.telefono, email: prima.email });
  const [provato, setProvato] = useState(false);
  const [conferma, setConferma] = useState(false);
  const inCorso = azioni.correggi.isPending;
  const errori = controllaContatti(dati, prima);
  const nuovaEmail = emailCambiata(dati, prima);
  const cambiato = CAMPI.some((c) => dati[c.id].trim() !== prima[c.id].trim());
  const emailBloccata = motivoEmailBloccata(utente);
  const maiEntrato = !utente.ultimo_accesso;

  const invia = () => {
    if (inCorso) return;
    azioni.correggi.mutate({ userId: utente.id, prima, dopo: dati, maiEntrato }, { onSuccess: onFine, onError: () => setConferma(false) });
  };
  const controlla = (e: FormEvent) => {
    e.preventDefault();
    setProvato(true);
    const sbagliato = CAMPI.find((c) => errori[c.id]);
    if (sbagliato) { document.getElementById(`${base}-${sbagliato.id}`)?.focus(); return; }
    if (nuovaEmail) setConferma(true); else invia();
  };

  return (
    <form noValidate onSubmit={controlla} className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        {CAMPI.map((c, i) => {
          const id = `${base}-${c.id}`;
          const errore = provato ? errori[c.id] : undefined;
          const nota = errore ?? (c.id === "email" ? emailBloccata : null);
          return (
            <div key={c.id} className={c.largo ? "col-span-2 space-y-1" : "space-y-1"}>
              <Label htmlFor={id} className="text-xs text-muted-foreground">{c.label}</Label>
              <Input id={id} type={c.tipo} value={dati[c.id]} autoFocus={i === 0} autoComplete="off" maxLength={c.id === "email" ? 254 : 100}
                className="h-9 max-md:h-11" disabled={inCorso || (c.id === "email" && !!emailBloccata)}
                aria-invalid={!!errore} aria-describedby={nota ? `${id}-nota` : undefined}
                onChange={(e) => setDati((d) => ({ ...d, [c.id]: e.target.value }))} />
              {nota && <p id={`${id}-nota`} className={errore ? "text-xs text-destructive" : "text-xs text-muted-foreground"}>{nota}</p>}
            </div>
          );
        })}
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" className="max-md:h-11" disabled={inCorso} onClick={onFine}>Annulla</Button>
        <Button ref={salva} type="submit" size="sm" className="max-md:h-11" disabled={!cambiato || azioni.occupato}>{inCorso ? "Salvataggio…" : "Salva"}</Button>
      </div>

      <AlertDialog open={conferma} onOpenChange={(open) => { if (!open && !inCorso) setConferma(false); }}>
        <AlertDialogContent onCloseAutoFocus={(e) => { e.preventDefault(); salva.current?.focus(); }}>
          <AlertDialogHeader>
            <AlertDialogTitle className="break-words">Cambiare l’email di {nomePersona(utente)}?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2">
                <p className="break-all"><span className="line-through">{prima.email || "nessuna"}</span> → <strong className="text-foreground">{dati.email.trim().toLowerCase()}</strong></p>
                <p>
                  Da adesso entra solo con il nuovo indirizzo. {maiEntrato
                    ? "Non parte nessuna email: dopo usa «Rimanda accesso» per mandare le credenziali."
                    : "La password resta la stessa e non parte nessuna email: avvisa tu la persona."}
                </p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={inCorso}>Annulla</AlertDialogCancel>
            <AlertDialogAction disabled={inCorso} onClick={(e) => { e.preventDefault(); invia(); }}>{inCorso ? "Salvataggio…" : "Cambia email"}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  );
}
