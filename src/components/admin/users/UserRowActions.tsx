import { useRef, type ReactNode } from "react";
import { Ban, CheckCircle2, Copy, KeyRound, LogIn, MoreHorizontal, Send, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { copiaTesto } from "@/components/admin/users/copiaTesto";
import type { AzioniUtente } from "@/components/admin/users/useAzioniUtente";
import { bloccoTemporaneo, motivoAccessoImpossibile, motivoResetImpossibile, motivoRimandoImpossibile, nomePersona } from "@/lib/admin/userDirectory";
import { cn } from "@/lib/utils";
import type { AdminUserRow } from "@/hooks/superadmin/useAdminUsers";

interface Props { utente: AdminUserRow; azioni: AzioniUtente; ripiego: () => void }

/** Una voce spenta dice perché, invece di restare grigia e basta. */
function Voce({ icona: Icona, children, perche, className, onScegli }: { icona: LucideIcon; children: ReactNode; perche?: string | null; className?: string; onScegli: () => void }) {
  return (
    <DropdownMenuItem className={cn("items-start text-xs", className)} disabled={!!perche} onSelect={onScegli}>
      <Icona aria-hidden="true" className="mr-2 mt-px h-3.5 w-3.5 shrink-0" />
      <span className="min-w-0">{children}{perche && <span className="block text-[11px] leading-snug">{perche}</span>}</span>
    </DropdownMenuItem>
  );
}

/** Chi non è mai entrato riceve credenziali nuove senza aprire la scheda. */
export function RimandaAccesso({ utente, azioni, ripiego, soloIcona = false, className }: Props & { soloIcona?: boolean; className?: string }) {
  if (!azioni.superadmin || utente.ultimo_accesso) return null;
  const perche = motivoRimandoImpossibile(utente);
  return (
    <span title={perche ?? "Manda credenziali nuove via email"} className="mr-1 inline-flex max-md:mr-0">
      <Button type="button" variant="outline" size="sm" disabled={azioni.occupato || !!perche} aria-label={`Rimanda accesso a ${nomePersona(utente)}`}
        className={cn("h-7 gap-1.5 border-blue-200 bg-blue-50 px-2 text-xs text-blue-800 hover:bg-blue-100 hover:text-blue-900 dark:border-blue-800 dark:bg-blue-950 dark:text-blue-200", className)}
        onClick={(e) => { e.stopPropagation(); azioni.chiedi({ tipo: "rimanda" }, utente, e.currentTarget, ripiego); }}>
        <Send aria-hidden="true" className="h-3.5 w-3.5" />{!soloIcona && <span className="hidden xl:inline">Rimanda</span>}
      </Button>
    </span>
  );
}

/** Le stesse icone della pagina Clienti: menu e «Accedi come» con un clic. */
export function UserRowActions({ utente, azioni, ripiego }: Props) {
  const menu = useRef<HTMLButtonElement>(null);
  const nome = nomePersona(utente);
  const { superadmin, occupato } = azioni;
  const proprio = azioni.eProprio(utente);
  const chiedi = (tipo: "blocca" | "sblocca" | "reset" | "rimanda") => { if (menu.current) azioni.chiedi({ tipo }, utente, menu.current, ripiego); };
  const entraNo = proprio ? "È il tuo account." : motivoAccessoImpossibile(utente);

  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button ref={menu} type="button" variant="ghost" size="icon" className="h-7 w-7" aria-label={`Azioni per ${nome}`} onClick={(e) => e.stopPropagation()}>
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60" onClick={(e) => e.stopPropagation()}>
          <DropdownMenuLabel className="truncate text-xs">{nome}</DropdownMenuLabel>
          <DropdownMenuSeparator />
          <Voce icona={Copy} perche={utente.email ? null : "Non ha un’email."} onScegli={() => { if (utente.email) void copiaTesto(utente.email, "Indirizzo email"); }}>Copia email</Voce>
          {superadmin && (
            <>
              {utente.ultimo_accesso
                ? <Voce icona={KeyRound} perche={motivoResetImpossibile(utente)} onScegli={() => chiedi("reset")}>Reset password</Voce>
                : <Voce icona={Send} perche={motivoRimandoImpossibile(utente)} onScegli={() => chiedi("rimanda")}>Rimanda accesso</Voce>}
              <DropdownMenuSeparator />
              {(utente.bloccato || bloccoTemporaneo(utente)) && <Voce icona={CheckCircle2} onScegli={() => chiedi("sblocca")}>Sblocca</Voce>}
              {!utente.bloccato && (
                <Voce icona={Ban} className="text-red-700 focus:text-red-700 dark:text-red-400" perche={proprio ? "È il tuo account." : null} onScegli={() => chiedi("blocca")}>Blocca</Voce>
              )}
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {superadmin && (
        <span title={entraNo ?? "Accedi come questa persona"} className="inline-flex">
          <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-primary dark:text-blue-300" aria-label={`Accedi come ${nome}`}
            disabled={occupato || !!entraNo} onClick={(e) => { e.stopPropagation(); azioni.chiedi({ tipo: "entra" }, utente, e.currentTarget, ripiego); }}>
            <LogIn className="h-4 w-4" />
          </Button>
        </span>
      )}
    </>
  );
}
