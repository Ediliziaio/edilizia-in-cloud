import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/queryKeys";
import { invokeAdminFunction } from "@/lib/admin/invokeAdminFunction";
import { BottoneAggiorna } from "@/components/admin/BottoneAggiorna";
import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Trash2, KeyRound, Loader2, Users, X, Search } from "lucide-react";
import { toast } from "sonner";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { logAdminAuditAction } from "@/lib/admin/auditLog";
import { EmptyState } from "@/components/ui/empty-state";
import { ConfirmWithPasswordDialog } from "@/components/admin/ConfirmWithPasswordDialog";
import { AvvisoArancio } from "./AvvisoArancio";
import { LetturaFallita } from "./LetturaFallita";
import { Iniziali, UltimoAccesso } from "./PezziTeam";
import { CampoRicerca } from "@/components/admin/CampoRicerca";
import ResetPasswordDialog from "./ResetPasswordDialog";
import CreateMultiCompanyUserDialog from "./CreateMultiCompanyUserDialog";
import AddCompanyAccessForm from "./AddCompanyAccessForm";

interface MultiCompanyAccess {
  id: string;
  company_id: string;
  access_role: string;
  companies: { id: string; name: string; logo_url: string | null } | null;
}

interface MultiCompanyUser {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  created_at: string;
  last_login_at?: string | null;
  accesses: MultiCompanyAccess[];
}

const ACCESS_ROLE_LABELS: Record<string, string> = {
  company_admin: "Admin",
  company_staff: "Operatore",
  salesperson: "Venditore",
  call_center: "Call Center",
};
const ACCESS_ROLE_OPTIONS = [
  { value: "company_admin", label: "Admin" },
  { value: "company_staff", label: "Operatore" },
  { value: "salesperson", label: "Venditore" },
  { value: "call_center", label: "Call Center" },
] as const;

const nomeDi = (u: MultiCompanyUser) => `${u.first_name} ${u.last_name}`;

export default function MultiCompanyUsersTab() {
  const { permissions: saPermissions } = useSuperAdminPermissions();
  const queryClient = useQueryClient();
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<MultiCompanyUser | null>(null);
  const [resetTarget, setResetTarget] = useState<MultiCompanyUser | null>(null);
  const [selectedUser, setSelectedUser] = useState<MultiCompanyUser | null>(null);
  // Confirm dialog per "Rimuovi accesso azienda" — destructive senza undo
  const [removeAccessTarget, setRemoveAccessTarget] = useState<{
    userId: string; userName: string; companyId: string; companyName: string;
  } | null>(null);
  // Search per la lista utenti
  const [userSearch, setUserSearch] = useState("");
  // Search per le aziende dentro al detail panel (utile su utenti con molti accessi)
  const [accessSearch, setAccessSearch] = useState("");
  // Track quali companyId stanno facendo remove/update per spinner per-row.
  // Set invece di stringa singola → niente collisioni se l'utente fa 2 azioni
  // concorrenti su righe diverse (race condition fix).
  const [removingCompanyIds, setRemovingCompanyIds] = useState<Set<string>>(() => new Set());
  const [updatingRoleCompanyIds, setUpdatingRoleCompanyIds] = useState<Set<string>>(() => new Set());

  const trackBusy = (
    setter: React.Dispatch<React.SetStateAction<Set<string>>>,
    companyId: string,
    busy: boolean,
  ) =>
    setter((prev) => {
      const next = new Set(prev);
      if (busy) next.add(companyId);
      else next.delete(companyId);
      return next;
    });

  const { data: users = [], isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: [...queryKeys.admin.superAdmins, "multi-company"],
    queryFn: async () => {
      const data = await invokeAdminFunction<{ users?: MultiCompanyUser[] }>(
        "manage-platform-users",
        { action: "list-multi-company" },
      );
      return (data?.users ?? []) as MultiCompanyUser[];
    },
  });

  // Keep selectedUser in sync con i dati live (prevents stale data dopo invalidate)
  const activeUser = selectedUser ? users.find((u) => u.id === selectedUser.id) || null : null;

  // Filtered list users (search by name, email, OR azienda accessibile).
  // Estensione: cerchi "Acme" → vedi tutti gli utenti con accesso ad Acme.
  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) => {
      const name = `${u.first_name} ${u.last_name}`.toLowerCase();
      if (name.includes(q) || u.email.toLowerCase().includes(q)) return true;
      // Cerca anche tra le aziende accessibili dell'utente
      return u.accesses.some((a) =>
        (a.companies?.name ?? "").toLowerCase().includes(q),
      );
    });
  }, [users, userSearch]);

  // Filtered company accesses — match anche su ruolo (label IT).
  const filteredAccesses = useMemo(() => {
    if (!activeUser) return [];
    const q = accessSearch.trim().toLowerCase();
    if (!q) return activeUser.accesses;
    return activeUser.accesses.filter((a) => {
      const companyName = (a.companies?.name ?? "").toLowerCase();
      const roleLabel = (ACCESS_ROLE_LABELS[a.access_role] ?? a.access_role).toLowerCase();
      return companyName.includes(q) || roleLabel.includes(q);
    });
  }, [activeUser, accessSearch]);

  const deleteMutation = useMutation({
    mutationFn: async (userId: string) => {
      await invokeAdminFunction("manage-platform-users", { action: "delete", userId });
    },
    onSuccess: (_data, userId) => {
      const target = deleteTarget;
      void logAdminAuditAction({
        action: "multi_company_user.delete",
        targetType: "multi_company_user",
        targetId: userId,
        details: target
          ? {
              email: target.email,
              name: `${target.first_name} ${target.last_name}`,
              accesses_revoked: target.accesses.length,
              companies: target.accesses.map((a) => a.companies?.name).filter(Boolean),
            }
          : { id: userId },
      });
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.superAdmins });
      queryClient.invalidateQueries({ queryKey: ["admin-companies-summary"] });
      setDeleteTarget(null);
      setSelectedUser(null);
      toast.success("Utente multi-azienda rimosso");
    },
    onError: (e: Error) => {
      setDeleteTarget(null);
      toast.error(e.message);
    },
  });

  // Update role di un singolo accesso (Asana-style inline edit, no remove+re-add)
  const updateRoleMutation = useMutation({
    mutationFn: async ({ companyId, userId, newRole }: { companyId: string; userId: string; newRole: string }) => {
      trackBusy(setUpdatingRoleCompanyIds, companyId, true);
      try {
        await invokeAdminFunction("manage-platform-users", {
          action: "update-company-access",
          userId,
          companyId,
          accessRole: newRole,
          operation: "update-role",
        });
      } finally {
        trackBusy(setUpdatingRoleCompanyIds, companyId, false);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.superAdmins });
      toast.success("Ruolo accesso aggiornato");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const removeAccessMutation = useMutation({
    mutationFn: async ({ companyId, userId }: { companyId: string; userId: string }) => {
      trackBusy(setRemovingCompanyIds, companyId, true);
      try {
        await invokeAdminFunction("manage-platform-users", {
          action: "update-company-access",
          userId,
          companyId,
          operation: "remove",
        });
      } finally {
        trackBusy(setRemovingCompanyIds, companyId, false);
      }
    },
    onSuccess: (_data, vars) => {
      const target = removeAccessTarget;
      void logAdminAuditAction({
        action: "multi_company_access.revoke",
        targetType: "multi_company_access",
        targetId: `${vars.userId}:${vars.companyId}`,
        details: target
          ? {
              user_name: target.userName,
              company_name: target.companyName,
              user_id: vars.userId,
              company_id: vars.companyId,
            }
          : { user_id: vars.userId, company_id: vars.companyId },
      });
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.superAdmins });
      setRemoveAccessTarget(null);
      toast.success("Accesso azienda rimosso");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  /**
   * Reset password — tenta prima `manage-platform-users` con action
   * `reset-password`, fallback su legacy `manage-super-admins`.
   * Vedi PlatformTeamTab per lo stesso pattern.
   */
  const resetMutation = useMutation({
    mutationFn: async ({ userId, newPassword }: { userId: string; newPassword: string }) => {
      try {
        await invokeAdminFunction("manage-platform-users", {
          action: "reset-password",
          userId,
          newPassword,
        });
      } catch (err) {
        const msg = (err as Error).message?.toLowerCase() ?? "";
        const isUnknownAction =
          msg.includes("unknown action") ||
          msg.includes("invalid action") ||
          msg.includes("not implemented") ||
          msg.includes("action not supported") ||
          // Vedi PlatformTeamTab: la edge nuova dà "Azione non valida" (IT).
          msg.includes("azione non valida");
        if (!isUnknownAction) throw err;
        await invokeAdminFunction("manage-super-admins", {
          action: "reset-password",
          userId,
          newPassword,
        });
      }
    },
    onSuccess: () => {
      setResetTarget(null);
      toast.success("Password reimpostata");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Da telefono il dettaglio sta dentro la riga: un tocco qui (anche nelle tendine) non deve richiuderla.
  const accessi = activeUser && (
    <div onClick={(e) => e.stopPropagation()} className="max-w-2xl space-y-2 whitespace-normal pb-1 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">Aziende accessibili ({activeUser.accesses.length})</p>
        {activeUser.accesses.length > 1 && (
          <div className="flex w-64 max-w-full"><CampoRicerca etichetta="Filtra azienda o ruolo…" valore={accessSearch} onCambia={setAccessSearch} /></div>
        )}
      </div>

      {activeUser.accesses.length === 0 ? (
        <AvvisoArancio>Questo utente non ha accessi configurati. Aggiungine almeno uno.</AvvisoArancio>
      ) : filteredAccesses.length === 0 ? (
        <p className="py-2 text-muted-foreground">Nessuna azienda corrisponde a &quot;{accessSearch}&quot;</p>
      ) : (
        <ul aria-label={`Aziende di ${nomeDi(activeUser)}`} className="max-h-[320px] divide-y overflow-y-auto rounded-lg border bg-background">
          {filteredAccesses.map((a) => {
            const isRemoving = removingCompanyIds.has(a.company_id);
            const isUpdatingRole = updatingRoleCompanyIds.has(a.company_id);
            const azienda = a.companies?.name || "Azienda non disponibile";
            return (
              <li key={a.id} className="flex items-center justify-between gap-2 px-3 py-1.5">
                <span className="min-w-0 flex-1 truncate text-sm" title={azienda}>{azienda}</span>
                {saPermissions.can_manage_admins ? (
                  <div className="flex shrink-0 items-center gap-1">
                    <Select
                      value={a.access_role}
                      onValueChange={(v) => {
                        if (v !== a.access_role) {
                          updateRoleMutation.mutate({
                            userId: activeUser.id,
                            companyId: a.company_id,
                            newRole: v,
                          });
                        }
                      }}
                      disabled={isUpdatingRole || isRemoving}
                    >
                      <SelectTrigger className="h-8 w-32 text-xs" aria-label={`Ruolo per ${a.companies?.name ?? ""}`}>
                        {isUpdatingRole ? <Loader2 className="h-3 w-3 animate-spin" /> : <SelectValue />}
                      </SelectTrigger>
                      <SelectContent>
                        {ACCESS_ROLE_OPTIONS.map((r) => (
                          <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 shrink-0 text-destructive hover:text-destructive"
                      onClick={() => setRemoveAccessTarget({
                        userId: activeUser.id,
                        userName: nomeDi(activeUser),
                        companyId: a.company_id,
                        companyName: a.companies?.name ?? "questa azienda",
                      })}
                      disabled={isRemoving}
                      title={`Rimuovi accesso a ${a.companies?.name ?? ""}`}
                      aria-label={`Rimuovi accesso a ${a.companies?.name ?? ""}`}
                    >
                      {isRemoving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <X className="h-3.5 w-3.5" />}
                    </Button>
                  </div>
                ) : (
                  <span className="shrink-0 text-muted-foreground">{ACCESS_ROLE_LABELS[a.access_role] ?? a.access_role}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {saPermissions.can_manage_admins && (
        <AddCompanyAccessForm
          userId={activeUser.id}
          existingCompanyIds={activeUser.accesses.map((a) => a.company_id)}
        />
      )}
    </div>
  );
  const apri = (u: MultiCompanyUser) => { setSelectedUser(activeUser?.id === u.id ? null : u); setAccessSearch(""); };

  return (
    <div className="space-y-3">
      <ComandiPagina
        azioni={<BottoneAggiorna onClick={() => void refetch()} inCorso={isFetching} />}
        nuovo={saPermissions.can_manage_admins ? { etichetta: "Nuovo Utente", breve: "Nuovo", onClick: () => setCreateOpen(true) } : undefined} />

      {!isLoading && !isError && users.length > 0 && (
        <BarraElenco label="Cerca gli utenti multi-azienda"
          destra={<span className="text-xs tabular-nums text-muted-foreground">
            {filteredUsers.length !== users.length && `${filteredUsers.length} di `}{users.length} {users.length === 1 ? "utente" : "utenti"} · {users.reduce((s, u) => s + u.accesses.length, 0)} accessi configurati
          </span>}>
          <CampoRicerca etichetta="Cerca per nome, email o azienda…" valore={userSearch} onCambia={setUserSearch} />
        </BarraElenco>
      )}

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {isLoading ? (
            <div className="space-y-2 p-3">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
          ) : isError ? (
            <LetturaFallita testo="Errore nel caricamento degli utenti." onRiprova={() => void refetch()} />
          ) : users.length === 0 ? (
            <StatoVuoto icona={Users} titolo="Nessun utente multi-azienda configurato"
              testo="Crea un utente che può accedere a più aziende contemporaneamente"
              azione={saPermissions.can_manage_admins && (
                <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => setCreateOpen(true)}><Plus aria-hidden="true" />Crea il primo utente</Button>
              )} />
          ) : filteredUsers.length === 0 ? (
            <EmptyState
              icon={Search}
              size="sm"
              title={<>Nessun utente corrisponde a &quot;{userSearch}&quot;</>}
              action={{ label: "Pulisci ricerca", onClick: () => setUserSearch(""), icon: X, variant: "ghost" }}
            />
          ) : (
            <ElencoTabella nome="Utenti multi-azienda" righe={filteredUsers} chiave={(u) => u.id}
              onRiga={apri} onApri={(id) => { const u = users.find((x) => x.id === id); if (u) apri(u); }}
              aperte={new Set(activeUser ? [activeUser.id] : [])}
              dettaglio={(u) => u.id === activeUser?.id ? accessi : <></>}
              comandi={(u) => saPermissions.can_manage_admins && (
                <>
                  <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setResetTarget(u)} title="Reset password" aria-label={`Reset password di ${nomeDi(u)}`}>
                    <KeyRound className="h-4 w-4" />
                  </Button>
                  <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive" onClick={() => setDeleteTarget(u)} title="Elimina utente" aria-label={`Elimina ${nomeDi(u)}`}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </>
              )}
              colonne={[
                { titolo: "Nome", cella: (u) => <span className="flex items-center gap-2"><Iniziali nome={u.first_name} cognome={u.last_name} />{nomeDi(u)}</span> },
                { titolo: "Email", cella: (u) => u.email, classe: "max-w-72 truncate text-muted-foreground", suggerimento: (u) => u.email, telefono: "intera" },
                {
                  titolo: "Aziende",
                  numero: true,
                  cella: (u) => u.accesses.length || <span className="font-medium text-orange-700 dark:text-orange-300" title="Utente senza accessi — anomalia">0</span>,
                },
                { titolo: "Ultimo accesso", cella: (u) => <UltimoAccesso quando={u.last_login_at} mai="Mai connesso" /> },
                { titolo: "Creato il", cella: (u) => format(new Date(u.created_at), "dd MMM yyyy", { locale: it }), classe: "tabular-nums text-muted-foreground" },
              ]} />
          )}
        </CardContent>
      </Card>

      <CreateMultiCompanyUserDialog open={createOpen} onOpenChange={setCreateOpen} />

      <ResetPasswordDialog
        open={!!resetTarget}
        onOpenChange={(o) => !o && setResetTarget(null)}
        onSubmit={(pw) => resetTarget && resetMutation.mutate({ userId: resetTarget.id, newPassword: pw })}
        isPending={resetMutation.isPending}
        userName={resetTarget ? `${resetTarget.first_name} ${resetTarget.last_name}` : ""}
      />

      {/* Confirm dialog: delete utente intero — con re-auth password */}
      <ConfirmWithPasswordDialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
        title="Rimuovere utente multi-azienda?"
        description={
          deleteTarget ? (
            <>
              L&apos;utente <strong>{deleteTarget.first_name} {deleteTarget.last_name}</strong>{" "}
              ({deleteTarget.email}) perderà l&apos;accesso a tutte le{" "}
              <strong>{deleteTarget.accesses.length}</strong> aziende associate.
              Questa azione è <strong>irreversibile</strong>.
            </>
          ) : null
        }
        destructiveLabel="Rimuovi utente"
        onConfirmed={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
      />

      {/* Confirm dialog: rimuovi singolo accesso azienda — prima era no-confirm + irreversibile */}
      <AlertDialog
        open={!!removeAccessTarget}
        onOpenChange={(o) => { if (!o) setRemoveAccessTarget(null); }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Rimuovere accesso azienda?</AlertDialogTitle>
            <AlertDialogDescription>
              <strong>{removeAccessTarget?.userName}</strong> non potrà più accedere a <strong>{removeAccessTarget?.companyName}</strong>.
              L'utente continuerà ad avere accesso alle altre aziende a cui è associato.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removeAccessMutation.isPending}>Annulla</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => removeAccessTarget && removeAccessMutation.mutate({
                userId: removeAccessTarget.userId,
                companyId: removeAccessTarget.companyId,
              })}
              disabled={removeAccessMutation.isPending}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {removeAccessMutation.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Rimuovi accesso
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
