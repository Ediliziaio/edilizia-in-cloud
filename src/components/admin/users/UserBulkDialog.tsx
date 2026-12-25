import { useRef, useState } from "react";
import { Ban, CheckCircle2, Send } from "lucide-react";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import type { AzioniUtente } from "@/components/admin/users/useAzioniUtente";
import type { AdminUserRow, EsitoInsieme } from "@/hooks/superadmin/useAdminUsers";
import { nomePersona, type AzioneInsieme } from "@/lib/admin/userDirectory";

const persone = (n: number) => (n === 1 ? "1 persona" : `${n} persone`);

export interface RichiestaInsieme { azione: AzioneInsieme; utenti: AdminUserRow[]; esclusi: Array<{ utente: AdminUserRow; motivo: string }>; origine: HTMLElement }

// eslint-disable-next-line react-refresh/only-export-components
export const TESTI_INSIEME: Record<AzioneInsieme, { titolo: string; conferma: string; testo: string; fatto: string; icona: typeof Send }> = {
  rimanda: { titolo: "Rimanda accesso", conferma: "Rimanda a", testo: "Ognuna riceve un’email con una password nuova e il pulsante per entrare. Le password mandate prima smettono di funzionare.", fatto: "Accesso rimandato a", icona: Send },
  blocca: { titolo: "Blocca", conferma: "Blocca", testo: "Non potranno più entrare e tutti i loro dispositivi vengono disconnessi. Non si cancella nulla: puoi sbloccarle quando vuoi.", fatto: "Accesso bloccato a", icona: Ban },
  sblocca: { titolo: "Sblocca", conferma: "Sblocca", testo: "Potranno di nuovo entrare. Vengono azzerati anche i tentativi di accesso falliti.", fatto: "Accesso sbloccato a", icona: CheckCircle2 },
};

function Elenco({ voci }: { voci: Array<{ utente: AdminUserRow; motivo?: string }> }) {
  return (
    <ul className="max-h-36 overflow-y-auto rounded-md border px-2.5 py-1.5 text-sm" tabIndex={0} aria-label="Persone">
      {voci.map(({ utente, motivo }) => (
        <li key={utente.id} className="break-words py-0.5"><span className="font-medium text-foreground">{nomePersona(utente)}</span>{motivo && <span className="text-muted-foreground"> · {motivo}</span>}</li>
      ))}
    </ul>
  );
}

/**
 * Conferma, avanzamento ed esito di un'azione su più persone. Sta a livello di pagina: chi viene
 * bloccato può uscire dalla vista, e l'esito deve restare leggibile anche a elenco vuoto.
 */
export function UserBulkDialog({ richiesta, azioni, onScelti, onChiudi, ripiego }: {
  richiesta: RichiestaInsieme; azioni: AzioniUtente; onScelti: (scelti: Set<string>) => void; onChiudi: () => void; ripiego: () => void;
}) {
  const [utenti, setUtenti] = useState(richiesta.utenti);
  const [esclusi, setEsclusi] = useState(richiesta.esclusi);
  const [esito, setEsito] = useState<EsitoInsieme | null>(null);
  const [motivo, setMotivo] = useState("");
  const [fatti, setFatti] = useState<number | null>(null);
  const [fermo, setFermo] = useState(false);
  const ferma = useRef(false);
  const inCorso = fatti !== null;

  const esegui = async () => {
    if (inCorso) return;
    ferma.current = false;
    setFermo(false);
    setFatti(0);
    try {
      const nuovo = await azioni.insieme.mutateAsync({ azione: richiesta.azione, utenti, motivo, onPasso: setFatti, fermato: () => ferma.current });
      setEsito(nuovo);
      // Restano selezionate solo le persone da riprovare.
      onScelti(new Set([...nuovo.falliti.map((f) => f.utente.id), ...nuovo.saltati.map((u) => u.id)]));
    } catch {
      onChiudi(); // il motivo è già nell'avviso
    } finally {
      setFatti(null);
    }
  };

  const chiudi = () => { if (!inCorso) onChiudi(); };
  const t = TESTI_INSIEME[richiesta.azione];
  const clientiPortale = richiesta.azione === "blocca" && utenti.some((u) => u.ruoli?.includes("customer"));
  const daRiprovare = esito ? [...esito.falliti.map((f) => f.utente), ...esito.saltati] : [];

  return (
    <AlertDialog open onOpenChange={(open) => { if (!open) chiudi(); }}>
      <AlertDialogContent onCloseAutoFocus={(e) => {
        e.preventDefault();
        const da = richiesta.origine as HTMLButtonElement;
        if (da.isConnected && !da.disabled) da.focus(); else ripiego();
        }}>
        <AlertDialogHeader>
          <AlertDialogTitle>{esito ? (esito.riusciti === 0 ? "Nessuna operazione riuscita" : `${t.fatto} ${persone(esito.riusciti)}`) : `${t.titolo}: ${persone(utenti.length)}`}</AlertDialogTitle>
          <AlertDialogDescription>
            {!esito ? `${t.testo}${clientiPortale ? " I clienti del portale si sbloccano solo se la loro azienda ha il portale attivo." : ""} Ogni operazione resta nel registro attività.`
              : daRiprovare.length === 0 ? "Tutto fatto."
              : esito.falliti.length === 0 ? `Ti sei fermato prima di ${persone(esito.saltati.length)}.`
              : `Non riuscito per ${persone(esito.falliti.length)}.${esito.saltati.length ? ` Altre ${esito.saltati.length} non sono state toccate.` : ""}`}
          </AlertDialogDescription>
        </AlertDialogHeader>

        {!esito && <Elenco voci={utenti.map((utente) => ({ utente }))} />}
        {!esito && esclusi.length > 0 && (
          <div className="space-y-1">
            <p className="text-xs font-medium text-orange-800 dark:text-orange-300">{esclusi.length === 1 ? "1 resta fuori:" : `${esclusi.length} restano fuori:`}</p>
            <Elenco voci={esclusi} />
          </div>
        )}
        {!esito && richiesta.azione === "blocca" && (
          <div className="space-y-1">
            <label htmlFor="motivo-insieme" className="text-sm font-medium">Motivo, uguale per tutte (facoltativo)</label>
            <Textarea id="motivo-insieme" rows={2} value={motivo} maxLength={300} disabled={inCorso} placeholder="Bloccato dall'amministratore" onChange={(e) => setMotivo(e.target.value)} />
          </div>
        )}
        {esito && daRiprovare.length > 0 && <Elenco voci={[...esito.falliti, ...esito.saltati.map((utente) => ({ utente, motivo: "non toccata" }))]} />}
        {inCorso && (
          <div role="status" className="space-y-1 text-sm">
            <p>{fermo ? "Mi fermo dopo questa…" : `${fatti} di ${utenti.length}…`}</p>
            <Progress value={(fatti / utenti.length) * 100} className="h-1.5" />
          </div>
        )}

        <AlertDialogFooter>
          {inCorso ? (
            <Button type="button" variant="outline" disabled={fermo} onClick={() => { ferma.current = true; setFermo(true); }}>Fermati</Button>
          ) : esito ? (
            <>
              {daRiprovare.length > 0 && (
                <Button type="button" variant="outline" onClick={() => { setUtenti(daRiprovare); setEsclusi([]); setEsito(null); }}>Riprova con {persone(daRiprovare.length)}</Button>
              )}
              <Button type="button" onClick={chiudi}>Chiudi</Button>
            </>
          ) : (
            <>
              <AlertDialogCancel>Annulla</AlertDialogCancel>
              <Button type="button" variant={richiesta.azione === "blocca" ? "destructive" : "default"} onClick={() => void esegui()}>{t.conferma} {persone(utenti.length)}</Button>
            </>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
