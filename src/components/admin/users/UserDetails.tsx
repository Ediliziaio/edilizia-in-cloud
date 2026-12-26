import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { useRef, useState, type ReactNode } from "react";
import { Copy, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Riquadro } from "@/components/admin/users/UserSection";
import { UserContactsForm } from "@/components/admin/users/UserContactsForm";
import type { AzioniUtente } from "@/components/admin/users/useAzioniUtente";
import { copiaTesto } from "@/components/admin/users/copiaTesto";
import { bloccoTemporaneo, dataBreve, dataCompleta, giorniDiAttesa, nomeMotivo, testoAttesa } from "@/lib/admin/userDirectory";
import { cn } from "@/lib/utils";
import type { AdminUserRow } from "@/hooks/superadmin/useAdminUsers";

const COPIATO = { Email: "Indirizzo email", Telefono: "Numero di telefono", "Codice utente": "Codice utente" };

function Contatto({ etichetta, valore }: { etichetta: keyof typeof COPIATO; valore: string | null }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="min-w-0">
        <dt className="text-xs text-muted-foreground">{etichetta}</dt>
        <dd className={cn("break-all font-medium", etichetta === "Codice utente" && "font-mono text-xs")}>{valore || "—"}</dd>
      </div>
      {valore && (
        <Button type="button" variant="ghost" size="icon" className="h-8 w-8 shrink-0 max-md:h-11 max-md:w-11" aria-label={`Copia ${etichetta.toLowerCase()}`}
          onClick={() => void copiaTesto(valore, COPIATO[etichetta])}>
          <Copy className="h-4 w-4" />
        </Button>
      )}
    </div>
  );
}

function Numero({ titolo, valore, tono }: { titolo: string; valore: ReactNode; tono?: "fare" }) {
  return <Dato nome={titolo} valore={valore} tono={tono} />;
}

/** I quattro numeri che si guardano per primi. */
export function UserNumbers({ utente }: { utente: AdminUserRow }) {
  const attesa = giorniDiAttesa(utente);
  return (
    <FasciaNumeri>
      <Numero titolo="Ultimo accesso" valore={utente.ultimo_accesso ? dataBreve(utente.ultimo_accesso) : attesa === null ? "Mai" : `Mai, ${testoAttesa(attesa)}`}  />
      <Numero titolo="Sessioni attive" valore={utente.sessioni_attive} />
      <Numero titolo="Tentativi falliti" valore={utente.tentativi_falliti} tono="fare" />
      <Numero titolo="Creato il" valore={dataBreve(utente.creato_il)}  />
    </FasciaNumeri>
  );
}

export function UserBlockNotice({ utente }: { utente: AdminUserRow }) {
  // Del blocco per tentativi parla già l'avviso qui sotto.
  const motivi = (utente.motivi_controllo ?? []).filter((m) => m !== "troppi_tentativi" || !bloccoTemporaneo(utente));
  return (
    <>
      {motivi.length > 0 && (
        <div className="rounded-md border border-orange-300 bg-orange-50 p-2.5 text-sm text-orange-950 dark:border-orange-700 dark:bg-orange-950 dark:text-orange-100">
          <p className="text-xs font-semibold">Da controllare</p>
          {motivi.map((m) => <p key={m} className="break-words">{nomeMotivo(m).spiega}</p>)}
        </div>
      )}
      {utente.motivo_blocco && (
        <div className="rounded-md bg-destructive/10 p-2.5 text-sm">
          <p className="text-xs font-medium">Motivo del blocco</p>
          <p className="break-words">{utente.motivo_blocco}</p>
        </div>
      )}
      {bloccoTemporaneo(utente) && (
        <p className="rounded-md bg-destructive/10 p-2.5 text-sm">Troppi tentativi di accesso falliti: non può entrare dalla rete da cui ha sbagliato fino al {dataCompleta(utente.bloccato_fino)}. Con «Sblocca» può riprovare subito.</p>
      )}
    </>
  );
}

/** I contatti; con «Modifica» i campi si aprono qui, al posto dei valori. */
export function UserContacts({ utente, azioni }: { utente: AdminUserRow; azioni: AzioniUtente }) {
  const [modifica, setModifica] = useState(false);
  const apri = useRef<HTMLButtonElement>(null);
  const chiudi = () => { setModifica(false); requestAnimationFrame(() => apri.current?.focus()); };
  if (modifica) return <UserContactsForm utente={utente} azioni={azioni} onFine={chiudi} />;
  return (
    <Riquadro titolo="Contatti" azione={azioni.superadmin && (
      <Button ref={apri} type="button" variant="ghost" size="sm" className="-my-1.5 h-7 px-2 text-xs text-blue-700 max-md:h-11 dark:text-blue-300" aria-label="Modifica contatti"
        disabled={azioni.occupato} onClick={() => setModifica(true)}>
        <Pencil aria-hidden="true" className="mr-1 h-3.5 w-3.5" />Modifica
      </Button>
    )}>
      <dl className="space-y-2 text-sm">
        <Contatto etichetta="Email" valore={utente.email} />
        <Contatto etichetta="Telefono" valore={utente.telefono} />
        <Contatto etichetta="Codice utente" valore={utente.id} />
      </dl>
    </Riquadro>
  );
}
