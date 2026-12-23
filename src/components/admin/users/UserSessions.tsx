import { format, isValid } from "date-fns";
import { it } from "date-fns/locale";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Riquadro } from "@/components/admin/users/UserSection";
import type { AdminUserSession } from "@/hooks/superadmin/useAdminUsers";

function quando(iso: string | null): string {
  return iso && isValid(new Date(iso)) ? format(new Date(iso), "d MMM yyyy HH:mm", { locale: it }) : "—";
}

/** Solo i dispositivi collegati adesso: quelli usciti stanno nella cronologia. Senza nulla da dire non occupa spazio. */
export function UserSessions({ sessioni, errore, occupato, onRiprova, onChiudi }: {
  sessioni: AdminUserSession[] | undefined;
  errore: boolean;
  occupato: boolean;
  onRiprova: () => void;
  onChiudi: (sessionId: string, dispositivo: string, origine: HTMLElement) => void;
}) {
  const attive = errore ? [] : (sessioni ?? []).filter((s) => s.attiva);
  if (!errore && attive.length === 0) return null;
  return (
    <Riquadro titolo="Dispositivi collegati">
      {errore && (
        <div role="alert" className="space-y-2 text-sm text-destructive">
          <p>Impossibile caricare le sessioni.</p>
          <Button type="button" variant="outline" size="sm" onClick={onRiprova}>Riprova sessioni</Button>
        </div>
      )}
      <ul className={cn("grid gap-2", attive.length > 1 && "md:grid-cols-2")}>
        {attive.map((s) => {
          const nome = [s.browser, s.sistema, s.dispositivo].filter(Boolean).join(" · ");
          const dispositivo = nome || "Dispositivo non riconosciuto";
          return (
            <li key={s.id} className="rounded-md border p-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate font-medium" title={dispositivo}>{dispositivo}</span>
                <span className="flex shrink-0 items-center gap-2">
                  <Badge variant="outline" className="border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">attiva</Badge>
                  {s.collegata && (
                    <Button type="button" variant="outline" size="sm" className="h-8 text-xs max-md:h-11" disabled={occupato}
                      aria-label={`Chiudi la sessione ${dispositivo} del ${quando(s.ultima_attivita)}`}
                      onClick={(e) => onChiudi(s.id, dispositivo, e.currentTarget)}>Chiudi</Button>
                  )}
                </span>
              </div>
              {!s.collegata && <p className="mt-1 text-muted-foreground">Non si può chiudere da sola: usa «Chiudi tutte le sessioni».</p>}
              {!nome && <p className="mt-1 text-muted-foreground">Browser e sistema non sono stati registrati.</p>}
              <p className="mt-1 flex flex-wrap gap-x-3 text-muted-foreground">
                <span className="font-mono">{s.ip ?? "IP non registrato"}</span>
                <span>Ultima attività {quando(s.ultima_attivita)}</span>
                {s.azienda_nome && <span>{s.azienda_nome}</span>}
              </p>
            </li>
          );
        })}
      </ul>
    </Riquadro>
  );
}
