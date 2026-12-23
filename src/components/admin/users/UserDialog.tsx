import { useEffect, useRef } from "react";
import { Ban, CheckCircle2, KeyRound, LogIn, MonitorSmartphone, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useAdminUsers, useAdminUserSessions, type AdminUserRow } from "@/hooks/superadmin/useAdminUsers";
import { Riquadro as Iniziali, RuoloBadge, StatoBadge } from "@/components/admin/users/UserBadges";
import { UserBlockNotice, UserContacts, UserNumbers } from "@/components/admin/users/UserDetails";
import { UserCompany } from "@/components/admin/users/UserCompany";
import { UserHistory } from "@/components/admin/users/UserHistory";
import { UserSessions } from "@/components/admin/users/UserSessions";
import type { Azione } from "@/components/admin/users/UserConfirmDialog";
import type { AzioniUtente } from "@/components/admin/users/useAzioniUtente";
import { bloccoTemporaneo, motivoAccessoImpossibile, motivoResetImpossibile, motivoRimandoImpossibile, nomePersona } from "@/lib/admin/userDirectory";

/** Finestra di un utente: tutti i suoi dati, gli accessi e le azioni, sempre con conferma. */
export function UserDialog({ userId, righe, azioni, onClose }: { userId: string | null; righe: AdminUserRow[]; azioni: AzioniUtente; onClose: () => void }) {
  // L'ultimo id resta in memoria: serve a restituire il focus alla sua riga.
  const ultimoId = useRef(userId);
  useEffect(() => { if (userId) ultimoId.current = userId; }, [userId]);

  // Stessa RPC dell'elenco cercando l'id esatto: serve per i link diretti e per chi esce dalla vista.
  const scheda = useAdminUsers({ search: userId ?? "", page: 0, pageSize: 1 }, { enabled: !!userId });
  const utente = userId
    ? righe.find((r) => r.id === userId) ?? scheda.data?.rows.find((r) => r.id === userId) ?? null
    : null;
  const sessioni = useAdminUserSessions(userId);
  const titolo = useRef<HTMLHeadingElement>(null);
  const { occupato } = azioni;
  const proprio = !!utente && azioni.eProprio(utente);
  const chiedi = (azione: Azione, da: HTMLElement) => { if (utente) azioni.chiedi(azione, utente, da, () => titolo.current?.focus()); };

  const sbloccabile = !!utente && (utente.bloccato || bloccoTemporaneo(utente));
  const maiEntrato = !!utente && !utente.ultimo_accesso;
  const resetImpossibile = !utente ? null : maiEntrato ? motivoRimandoImpossibile(utente) : motivoResetImpossibile(utente);
  // Come il pulsante in testata: solo un Superadmin, e mai verso il proprio account.
  const mostraEntra = azioni.superadmin && !!utente && !proprio;
  const entraImpossibile = utente ? motivoAccessoImpossibile(utente) : null;
  const haSessioni = !!utente && (utente.sessioni_attive > 0 || (sessioni.data ?? []).some((s) => s.attiva));

  return (
    <Dialog open={!!userId} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent overlayClassName="bg-slate-900/40" className="max-w-5xl sm:w-[calc(100%-2rem)]"
        onOpenAutoFocus={(e) => { e.preventDefault(); titolo.current?.focus(); }}
        onCloseAutoFocus={(e) => {
          const riga = document.querySelector<HTMLElement>(`[data-utente="${ultimoId.current}"]`);
          if (riga) { e.preventDefault(); riga.focus(); }
        }}>
        <DialogHeader className="pr-10">
          <div className="flex items-center gap-3">
            {utente && <Iniziali utente={utente} grande />}
            <div className="min-w-0 space-y-1.5">
              <DialogTitle ref={titolo} tabIndex={-1} className="break-words leading-tight outline-none sm:text-xl">
                {utente ? nomePersona(utente) : "Scheda utente"}
              </DialogTitle>
              <DialogDescription className="sr-only">Dati, accessi e azioni sull’account</DialogDescription>
              {utente && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <StatoBadge utente={utente} />
                  {(utente.ruoli ?? []).map((r) => <RuoloBadge key={r} ruolo={r} />)}
                  {!utente.ruoli?.length && <span className="text-xs text-muted-foreground">Nessun ruolo</span>}
                </div>
              )}
            </div>
          </div>
        </DialogHeader>

        {!utente && (
          <div>
            {scheda.error ? (
              <div role="alert" className="space-y-2 text-sm text-destructive">
                <p>Impossibile caricare l’utente.</p>
                <Button type="button" variant="outline" size="sm" onClick={() => void scheda.refetch()}>Riprova scheda</Button>
              </div>
            ) : scheda.isLoading ? (
              <div aria-busy="true" aria-label="Caricamento utente" className="space-y-3"><Skeleton className="h-6 w-1/2" /><Skeleton className="h-32 w-full" /></div>
            ) : (
              <p className="text-sm text-muted-foreground">Utente non trovato. Il collegamento potrebbe essere vecchio.</p>
            )}
          </div>
        )}

        {utente && (
          <div className="space-y-4">
            <div className="space-y-2">
              <div className="grid grid-cols-1 gap-2 sm:flex sm:flex-wrap">
                {mostraEntra && (
                  <Button type="button" className="max-md:h-11" size="sm" disabled={occupato || !!entraImpossibile}
                    aria-describedby={entraImpossibile ? "entra-impossibile" : undefined} onClick={(e) => chiedi({ tipo: "entra" }, e.currentTarget)}>
                    <LogIn aria-hidden="true" className="mr-1.5 h-4 w-4" />Accedi come utente
                  </Button>
                )}
                {sbloccabile && (
                  <Button type="button" className="max-md:h-11" variant="outline" size="sm" disabled={occupato} onClick={(e) => chiedi({ tipo: "sblocca" }, e.currentTarget)}>
                    <CheckCircle2 aria-hidden="true" className="mr-1.5 h-4 w-4" />Sblocca
                  </Button>
                )}
                {!utente.bloccato && (
                  <Button type="button" className="max-md:h-11" variant="destructive" size="sm" disabled={occupato || proprio}
                    aria-describedby={proprio ? "blocco-proprio" : undefined}
                    onClick={(e) => chiedi({ tipo: "blocca" }, e.currentTarget)}>
                    <Ban aria-hidden="true" className="mr-1.5 h-4 w-4" />Blocca
                  </Button>
                )}
                <Button type="button" className="max-md:h-11" variant="outline" size="sm" disabled={occupato || !!resetImpossibile}
                  aria-describedby={resetImpossibile ? "reset-impossibile" : undefined} onClick={(e) => chiedi({ tipo: maiEntrato ? "rimanda" : "reset" }, e.currentTarget)}>
                  {maiEntrato ? <Send aria-hidden="true" className="mr-1.5 h-4 w-4" /> : <KeyRound aria-hidden="true" className="mr-1.5 h-4 w-4" />}
                  {maiEntrato ? "Rimanda accesso" : "Reset password"}
                </Button>
                {haSessioni && (
                  <Button type="button" className="max-md:h-11" variant="outline" size="sm" disabled={occupato} onClick={(e) => chiedi({ tipo: "chiudi-tutte" }, e.currentTarget)}>
                    <MonitorSmartphone aria-hidden="true" className="mr-1.5 h-4 w-4" />Chiudi tutte le sessioni
                  </Button>
                )}
              </div>
              {mostraEntra && entraImpossibile && <p id="entra-impossibile" className="text-xs text-muted-foreground">{entraImpossibile}</p>}
              {proprio && !utente.bloccato && <p id="blocco-proprio" className="text-xs text-muted-foreground">È il tuo account: non puoi bloccarlo.</p>}
              {resetImpossibile && <p id="reset-impossibile" className="text-xs text-muted-foreground">{resetImpossibile}</p>}
            </div>
            <UserBlockNotice utente={utente} />
            <UserNumbers utente={utente} />
            <div className="grid gap-4 md:grid-cols-2 [&>section]:min-w-0">
              <UserContacts key={utente.id} utente={utente} azioni={azioni} />
              <UserCompany utente={utente} />
            </div>
            <UserSessions sessioni={sessioni.data} errore={!!sessioni.error} occupato={occupato}
              onRiprova={() => void sessioni.refetch()}
              onChiudi={(sessionId, dispositivo, da) => chiedi({ tipo: "chiudi-una", sessionId, dispositivo }, da)} />
            <UserHistory key={utente.id} utente={utente} sessioni={sessioni.error ? undefined : sessioni.data} sessioniInCaricamento={!!sessioni.isLoading} />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
