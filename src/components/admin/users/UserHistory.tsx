import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Riquadro } from "@/components/admin/users/UserSection";
import { useAdminUserAudit, useAdminUserLogins } from "@/hooks/superadmin/useAdminUserHistory";
import type { AdminUserRow, AdminUserSession } from "@/hooks/superadmin/useAdminUsers";
import { dataBreve, LIMITE_SESSIONI, LIMITE_STORICO, nomeAzione, nomeEsitoAccesso } from "@/lib/admin/userDirectory";
import { motivoChiusuraLeggibile } from "@/lib/users/collegamento";
import { cn } from "@/lib/utils";

interface Voce { id: string; titolo: string; dettaglio: string; quando: string; colore: string }
const PRIMA = 8;
const unisci = (...parti: Array<string | null | undefined | false>) => parti.filter(Boolean).join(" · ");
const istante = (iso: string) => { const t = new Date(iso).getTime(); return Number.isNaN(t) ? 0 : t; };

const COLORE_AZIONE: Record<string, string> = { block_user: "bg-red-600", unblock_user: "bg-emerald-500" };

/** Accessi, dispositivi chiusi e azioni degli amministratori in un solo elenco, dal più recente. */
export function UserHistory({ utente, sessioni, sessioniInCaricamento }: {
  utente: AdminUserRow; sessioni: AdminUserSession[] | undefined; sessioniInCaricamento: boolean;
}) {
  const accessi = useAdminUserLogins(utente.id, utente.email);
  const azioni = useAdminUserAudit(utente.id);
  const [tutte, setTutte] = useState(false);

  const voci: Voce[] = [
    ...(accessi.error ? [] : accessi.data ?? []).map((a) => ({
      id: `accesso-${a.id}`, titolo: nomeEsitoAccesso(a.riuscito, a.motivo), dettaglio: unisci(a.ip && `rete ${a.ip}`), quando: a.quando,
      colore: a.riuscito ? "bg-emerald-500" : "bg-red-600",
    })),
    ...(azioni.error ? [] : azioni.data ?? []).map((a) => ({
      id: `azione-${a.id}`, titolo: nomeAzione(a.azione), dettaglio: unisci(a.autore && `da ${a.autore}`, a.motivo), quando: a.quando,
      colore: COLORE_AZIONE[a.azione] ?? "bg-blue-500",
    })),
    // Le sessioni attive stanno nel riquadro dei dispositivi: qui solo quelle finite.
    ...(sessioni ?? []).filter((s) => !s.attiva).map((s) => ({
      id: `sessione-${s.id}`, titolo: "Ultima attività",
      dettaglio: unisci(s.browser, s.sistema, s.dispositivo, s.ip && `rete ${s.ip}`, s.motivo_revoca && motivoChiusuraLeggibile(s.motivo_revoca)),
      quando: s.ultima_attivita ?? s.iniziata_il ?? "", colore: "bg-slate-400",
    })),
    ...(utente.creato_il ? [{ id: "creato", titolo: "Account creato", dettaglio: "", quando: utente.creato_il, colore: "bg-violet-500" }] : []),
  ].sort((a, b) => istante(b.quando) - istante(a.quando));

  const visibili = tutte ? voci : voci.slice(0, PRIMA);
  const caricamento = accessi.isLoading || azioni.isLoading || sessioniInCaricamento;
  const tagliato = (accessi.data?.length ?? 0) >= LIMITE_STORICO || (azioni.data?.length ?? 0) >= LIMITE_STORICO || (sessioni?.length ?? 0) >= LIMITE_SESSIONI;
  const errori = [
    { cosa: "gli accessi", fonte: accessi }, { cosa: "le azioni degli amministratori", fonte: azioni },
  ].filter((e) => e.fonte.error);

  return (
    <Riquadro titolo="Cronologia">
      {errori.map(({ cosa, fonte }) => (
        <div key={cosa} role="alert" className="mb-2 flex items-center justify-between gap-2 text-sm text-destructive">
          <p>Impossibile caricare {cosa}.</p>
          <Button type="button" variant="outline" size="sm" className="max-md:h-11" aria-label={`Riprova a caricare ${cosa}`} onClick={() => void fonte.refetch()}>Riprova</Button>
        </div>
      ))}
      {caricamento ? <Skeleton className="h-24 w-full" /> : (
        <>
          <ul className="divide-y">
            {visibili.map((v) => (
              <li key={v.id} className="flex items-baseline gap-2 py-1.5 text-sm first:pt-0 last:pb-0">
                <span aria-hidden="true" className={cn("h-2 w-2 shrink-0 self-center rounded-full", v.colore)} />
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{v.titolo}</span>
                  {v.dettaglio && <span className="break-words text-xs text-muted-foreground"> · {v.dettaglio}</span>}
                </span>
                <span className="shrink-0 whitespace-nowrap text-xs text-muted-foreground">{dataBreve(v.quando)}</span>
              </li>
            ))}
          </ul>
          {voci.length > PRIMA && (
            <Button type="button" variant="ghost" size="sm" className="mt-1 h-7 px-2 text-xs text-primary max-md:h-11 dark:text-blue-300" aria-expanded={tutte} onClick={() => setTutte(!tutte)}>
              {tutte ? "Mostra meno" : `Mostra tutte (${voci.length})`}
            </Button>
          )}
          {tutte && tagliato && <p className="mt-1 text-xs text-muted-foreground">Ci sono solo i movimenti più recenti: quelli più vecchi non compaiono.</p>}
        </>
      )}
    </Riquadro>
  );
}
