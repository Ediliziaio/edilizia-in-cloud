/**
 * /commercialista/inbox — notifiche + inviti pending.
 * Permette accept/reject invito + mark as read / dismiss per ogni notifica.
 */

import { useState } from "react";
import { Link } from "react-router-dom";
import {
  Bell,
  CheckCircle2,
  Clock,
  ExternalLink,
  Loader2,
  X,
  XCircle,
} from "lucide-react";
import { StudioPageHeader } from "@/components/accountant/StudioPageHeader";
import { ReferenteNuoviClienti, type ClienteAccettato } from "@/components/accountant/area/ReferenteNuoviClienti";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useSEO } from "@/hooks/useSEO";
import { useToast } from "@/hooks/use-toast";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { ACCESS_MODE_OPTIONS } from "@/lib/commercialista/livelliAccesso";
import {
  useAccountantCompanies,
  useAccountantNotifications,
  useAcceptCompanyInvite,
  useRejectCompanyInvite,
  useDismissNotification,
  useMarkNotificationRead,
} from "@/hooks/accountant/useAccountantPortalData";

export default function AccountantInbox() {
  useSEO({ title: "Inbox — Studio", noindex: true });

  const { toast } = useToast();
  const confirm = useConfirm();
  const { data: companies = [], isLoading: companiesLoading, isError: companiesError, refetch: refetchCompanies } = useAccountantCompanies();
  const { data: notifications = [], isLoading: notificationsLoading, isError: notificationsError, refetch: refetchNotifications } =
    useAccountantNotifications();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const unread = notifications.filter((row) => !row.is_read);
  const visibleNotifications = unreadOnly ? unread : notifications;

  const acceptInvite = useAcceptCompanyInvite();
  const rejectInvite = useRejectCompanyInvite();
  const markRead = useMarkNotificationRead();
  const dismissNotif = useDismissNotification();

  // Tracciamento per-riga: disabilita/spinner solo sull'invito in elaborazione,
  // così con più inviti pending gli altri restano cliccabili.
  const acceptingId = acceptInvite.isPending ? acceptInvite.variables : undefined;
  const rejectingId = rejectInvite.isPending ? rejectInvite.variables : undefined;

  const pendingInvites = companies.filter((c) => c.status === "invited");
  // Accettati in questa visita: si sceglie subito chi li segue.
  const [accettati, setAccettati] = useState<ClienteAccettato[]>([]);

  async function handleAccept(accessId: string, companyName?: string) {
    try {
      await acceptInvite.mutateAsync(accessId);
      const accettato = companies.find((c) => c.id === accessId);
      if (accettato) setAccettati((a) => [...a.filter((x) => x.company_id !== accettato.company_id), { company_id: accettato.company_id, nome: accettato.company?.name ?? "Azienda" }]);
      toast({
        title: "Invito accettato",
        description: companyName
          ? `Hai accettato l'accesso a ${companyName}.`
          : "Accesso attivato.",
      });
    } catch (err) {
      toast({
        title: "Errore",
        description: (err as Error).message || "Impossibile accettare l'invito.",
        variant: "destructive",
      });
    }
  }

  async function handleReject(accessId: string, companyName?: string) {
    if (!await confirm({ title: `Rifiutare l’invito di ${companyName ?? "questa azienda"}?`, confirmLabel: "Rifiuta", variant: "destructive" })) return;
    try {
      await rejectInvite.mutateAsync(accessId);
      toast({ title: "Invito rifiutato" });
    } catch (err) {
      toast({
        title: "Errore",
        description: (err as Error).message || "Impossibile rifiutare l'invito.",
        variant: "destructive",
      });
    }
  }

  return (
    <div className="space-y-5">
      <StudioPageHeader title="Inbox" icon={Bell} description="Inviti dalle aziende e notifiche dello studio." />
      <ReferenteNuoviClienti clienti={accettati} onFatto={(id) => setAccettati((a) => a.filter((x) => x.company_id !== id))} />

      {/* Inviti pending */}
      <Card>
        <CardHeader className="space-y-1 px-4 py-3 sm:px-5">
          <CardTitle className="flex items-center gap-2 text-base">
            <Clock className="h-4 w-4 text-amber-500" />
            Inviti da accettare
            {pendingInvites.length > 0 && (
              <Badge variant="secondary">{pendingInvites.length}</Badge>
            )}
          </CardTitle>
          <CardDescription>
            Aziende che ti hanno invitato come commercialista. Accetta per iniziare a operare.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {companiesLoading && (
            <div className="flex items-center justify-center p-6 text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Caricamento...
            </div>
          )}
          {companiesError && <div role="alert" className="flex flex-wrap items-center gap-2 p-4 text-sm">
            Impossibile aggiornare gli inviti.
            <Button variant="outline" size="sm" onClick={() => void refetchCompanies()}>Riprova</Button>
          </div>}
          {!companiesError && !companiesLoading && pendingInvites.length === 0 && (
            <p className="px-4 pb-4 text-sm text-muted-foreground sm:px-5">Nessun invito in attesa.</p>
          )}
          {pendingInvites.length > 0 && (
            <div className="divide-y">
              {pendingInvites.map((invite) => (
                <div
                  key={invite.id}
                  className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center"
                >
                  <div className="flex-1">
                    <p className="font-semibold">{invite.company?.name}</p>
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                      {invite.company?.vat_number && (
                        <span>P.IVA {invite.company.vat_number}</span>
                      )}
                      <span>{ACCESS_MODE_OPTIONS.find(option => option.value === invite.access_mode)?.label ?? invite.access_mode}</span>
                      {invite.invited_at && (
                        <span>
                          Invitato {new Date(invite.invited_at).toLocaleDateString("it-IT")}
                        </span>
                      )}
                    </div>
                    {invite.notes && (
                      <p className="mt-1 text-xs italic text-muted-foreground">
                        "{invite.notes}"
                      </p>
                    )}
                  </div>
                  {invite.puo_rispondere ? <div className="flex shrink-0 flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleReject(invite.id, invite.company?.name)}
                      disabled={acceptingId === invite.id || rejectingId === invite.id}
                      className="gap-2"
                    >
                      {rejectingId === invite.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <XCircle className="h-4 w-4" />
                      )}
                      Rifiuta
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => handleAccept(invite.id, invite.company?.name)}
                      disabled={acceptingId === invite.id || rejectingId === invite.id}
                      className="gap-2 bg-blue-700 hover:bg-blue-800"
                    >
                      {acceptingId === invite.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="h-4 w-4" />
                      )}
                      Accetta
                    </Button>
                  </div> : <p className="text-xs text-muted-foreground">In attesa di una risposta dello studio.</p>}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Notifiche */}
      <Card>
        <CardHeader className="space-y-1 px-4 py-3 sm:px-5">
          <CardTitle className="flex items-center gap-2 text-base">
            <Bell className="h-4 w-4 text-blue-500" />
            Notifiche
          </CardTitle>
          {notifications.length > 0 && (
            <div role="group" aria-label="Filtra le notifiche" className="flex flex-wrap gap-1.5 pt-2">
              <Button type="button" size="sm" variant={unreadOnly ? "outline" : "default"}
                aria-pressed={!unreadOnly} onClick={() => setUnreadOnly(false)}>Tutte</Button>
              <Button type="button" size="sm" variant={unreadOnly ? "default" : "outline"}
                aria-pressed={unreadOnly} onClick={() => setUnreadOnly(true)}>
                Da leggere <span className="ml-1.5 tabular-nums opacity-70">{unread.length}</span>
              </Button>
            </div>
          )}
        </CardHeader>
        <CardContent className="p-0">
          {notificationsLoading && (
            <div className="flex items-center justify-center p-6 text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              Caricamento...
            </div>
          )}
          {notificationsError && (
            <div role="alert" className="flex flex-wrap items-center gap-2 p-4 text-sm">
              Impossibile aggiornare le notifiche.
              <Button variant="outline" size="sm" onClick={() => void refetchNotifications()}>Riprova</Button>
            </div>
          )}
          {!notificationsError && !notificationsLoading && visibleNotifications.length === 0 && (
            <p className="px-4 pb-4 text-sm text-muted-foreground sm:px-5">{unreadOnly ? "Nessuna notifica da leggere." : "Nessuna notifica."}</p>
          )}
          {visibleNotifications.length > 0 && (
            <div className="divide-y border-t">
              {visibleNotifications.map((n) => {
                const Icon = n.type === "company_invite" ? Clock : Bell;
                return (
                  <div
                    key={n.id}
                    className={`flex items-start gap-3 p-4 ${
                      !n.is_read ? "bg-blue-50/30" : ""
                    }`}
                  >
                    <div
                      className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${
                        !n.is_read ? "bg-blue-100 text-blue-700" : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <p
                          className={`min-w-0 break-words text-sm ${
                            !n.is_read ? "font-semibold" : "font-medium text-muted-foreground"
                          }`}
                        >
                          {n.title}
                        </p>
                        <button
                          type="button"
                          onClick={() => void dismissNotif.mutate(n.id)}
                          className="shrink-0 text-muted-foreground hover:text-foreground"
                          aria-label="Rimuovi notifica"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                      {n.body && (
                        <p className="mt-0.5 break-words text-xs text-muted-foreground">{n.body}</p>
                      )}
                      <div className="mt-2 flex flex-wrap items-center gap-3 text-[10px] uppercase tracking-wider text-muted-foreground">
                        <span>
                          {new Date(n.created_at).toLocaleDateString("it-IT", {
                            day: "numeric",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                        {n.action_url && (
                          <Link
                            to={n.action_url}
                            onClick={() => {
                              if (!n.is_read) void markRead.mutate(n.id);
                            }}
                            className="inline-flex items-center gap-1 font-semibold normal-case tracking-normal text-blue-700 hover:underline"
                          >
                            Apri
                            <ExternalLink className="h-3 w-3" />
                          </Link>
                        )}
                        {!n.is_read && (
                          <button
                            type="button"
                            onClick={() => void markRead.mutate(n.id)}
                            className="font-semibold normal-case tracking-normal text-muted-foreground hover:text-foreground"
                          >
                            Segna come letta
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
