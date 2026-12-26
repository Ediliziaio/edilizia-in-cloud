/**
 * Tab "Commercialista" in /azienda/impostazioni/persone-e-utenti
 *
 * Permette al titolare/admin dell'azienda di:
 *  - Vedere lo stato delle deleghe (invitate / attive / sospese) verso
 *    studi commercialisti collegati.
 *  - Invitare un nuovo commercialista via email, scegliendo il livello di
 *    accesso (access_mode).
 *  - Sospendere, riattivare o revocare un accesso esistente.
 *
 * Le sette caselle dei «permessi specifici» (finanza, documenti, controllo di
 * gestione, cantieri, richieste, esportazioni, scrittura) sono state tolte dalla
 * schermata il 10/10/2026: le funzioni del server le salvavano ma non le leggeva
 * nessuno (né il portale studio, né le policy, né le funzioni del database).
 * Conta solo il livello di accesso. Il valore di riferimento continua a partire
 * perché le funzioni lo accettano e lo registrano.
 *
 * Lato server usa 2 edge functions:
 *  - invite-accountant-to-company
 *  - update-accountant-company-access
 */

import { NuovoInTestata } from "@/components/orders/TestataScheda";
import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Clock,
  Eye,
  Landmark,
  Loader2,
  Mail,
  MoreVertical,
  Pause,
  Play,
  Plus,
  Trash2,
  UserCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/AuthContext";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeFunctionError";
import { messaggioErrorePersone } from "@/lib/users/erroriPersone";
import { ACCESS_MODE_OPTIONS, type AccessMode } from "@/lib/commercialista/livelliAccesso";
import { CosaPuoFareLoStudio } from "@/components/settings/CosaPuoFareLoStudio";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

type AccessStatus = "invited" | "active" | "suspended" | "revoked";

interface AccountantPermissions {
  finance?: boolean;
  documents?: boolean;
  management_control?: boolean;
  jobs?: boolean;
  requests?: boolean;
  exports?: boolean;
  write_actions?: boolean;
}

interface AccountantAccessRow {
  access_id: string;
  firm_id: string;
  firm_name: string;
  firm_vat: string | null;
  owner_email: string | null;
  invited_email: string | null;
  status: AccessStatus;
  access_mode: AccessMode;
  permissions: AccountantPermissions;
  invited_at: string | null;
  accepted_at: string | null;
  notes: string | null;
}

const DEFAULT_PERMISSIONS: AccountantPermissions = {
  finance: true,
  documents: true,
  management_control: true,
  jobs: true,
  requests: true,
  exports: true,
  write_actions: false,
};

function getStatusBadgeProps(status: AccessStatus): {
  variant: "default" | "secondary" | "outline" | "destructive";
  label: string;
  icon: typeof CheckCircle2;
} {
  switch (status) {
    case "active":
      return { variant: "default", label: "Attivo", icon: CheckCircle2 };
    case "invited":
      return { variant: "secondary", label: "Invitato", icon: Clock };
    case "suspended":
      return { variant: "outline", label: "Sospeso", icon: Pause };
    case "revoked":
      return { variant: "destructive", label: "Revocato", icon: Trash2 };
  }
}

function getAccessModeLabel(mode: AccessMode): string {
  return ACCESS_MODE_OPTIONS.find((o) => o.value === mode)?.label || mode;
}

export function AccountantAccessTab({ soloLettura = false }: { soloLettura?: boolean } = {}) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const { toast } = useToast();
  const confirm = useConfirm();
  const companyId = effectiveCompany?.id ?? null;

  const [accesses, setAccesses] = useState<AccountantAccessRow[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Invite dialog
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteMode, setInviteMode] = useState<AccessMode>("read_only");
  const [inviteNotes, setInviteNotes] = useState("");
  const [isInviting, setIsInviting] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);

  // Cambio del livello di una delega esistente, con il riepilogo di cosa cambia.
  const [livelloDi, setLivelloDi] = useState<AccountantAccessRow | null>(null);
  const [nuovoLivello, setNuovoLivello] = useState<AccessMode>("read_only");
  const [salvaLivello, setSalvaLivello] = useState(false);
  const [erroreLivello, setErroreLivello] = useState<string | null>(null);

  const activeCount = useMemo(
    () => accesses.filter((a) => a.status === "active").length,
    [accesses],
  );
  const invitedCount = useMemo(
    () => accesses.filter((a) => a.status === "invited").length,
    [accesses],
  );

  async function loadAccesses() {
    if (!companyId) return;
    setIsLoading(true);
    setLoadError(null);
    try {
      const { data, error } = await supabase.rpc("list_company_accountant_invites", {
        p_company_id: companyId,
      });
      if (error) throw error;
      setAccesses((data as AccountantAccessRow[]) || []);
    } catch {
      setLoadError(t("Non riesco a leggere le deleghe. Controlla la connessione e riprova."));
    } finally {
      setIsLoading(false);
    }
  }

  useEffect(() => {
    void loadAccesses();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId]);

  function resetInviteForm() {
    setInviteEmail("");
    setInviteMode("read_only");
    setInviteNotes("");
    setInviteError(null);
  }

  async function handleInvite(event: React.FormEvent) {
    event.preventDefault();
    if (!companyId) return;

    setInviteError(null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(inviteEmail.trim())) {
      setInviteError(t("L'email non sembra valida: controlla di averla scritta giusta."));
      return;
    }

    setIsInviting(true);
    try {
      const { data, error } = await supabase.functions.invoke("invite-accountant-to-company", {
        body: {
          company_id: companyId,
          accountant_email: inviteEmail.trim().toLowerCase(),
          access_mode: inviteMode,
          permissions: DEFAULT_PERMISSIONS,
          notes: inviteNotes.trim() || null,
        },
      });
      if (error) throw error;
      if (!(data as { success?: boolean })?.success) {
        const msg = (data as { error?: string })?.error || t("L'invito non è partito.");
        throw new Error(msg);
      }

      toast({
        title: t("Invito inviato"),
        description:
          (data as { message?: string })?.message ||
          t("Il commercialista riceverà un'email con il link al portale."),
      });
      resetInviteForm();
      setInviteOpen(false);
      void loadAccesses();
    } catch (err) {
      setInviteError(
        messaggioErrorePersone(
          await edgeErrorMessage(err, ""),
          t("Non sono riuscito a mandare l'invito. Riprova tra un attimo."),
        ),
      );
    } finally {
      setIsInviting(false);
    }
  }

  async function handleAction(
    access: AccountantAccessRow,
    action: "revoke" | "suspend" | "reactivate",
  ) {
    const conferme: Record<typeof action, { title: string; description: string; confirmLabel: string }> = {
      revoke: {
        title: t("Revocare l'accesso a «{firm_name}»?", { firm_name: String(access.firm_name ?? "") }),
        description: t("Il commercialista non potrà più vedere i dati della tua azienda. Per riaverlo dovrai invitarlo di nuovo."),
        confirmLabel: t("Revoca l'accesso"),
      },
      suspend: {
        title: t("Sospendere l'accesso a «{firm_name}»?", { firm_name: String(access.firm_name ?? "") }),
        description: t("Per ora il commercialista non vede più i dati. Lo puoi riattivare quando vuoi."),
        confirmLabel: t("Sospendi"),
      },
      reactivate: {
        title: t("Riattivare l'accesso a «{firm_name}»?", { firm_name: String(access.firm_name ?? "") }),
        description: t("Il commercialista torna a vedere i dati della tua azienda."),
        confirmLabel: t("Riattiva"),
      },
    };
    const ok = await confirm({ ...conferme[action], variant: action === "revoke" ? "destructive" : "default" });
    if (!ok) return;

    try {
      const { data, error } = await supabase.functions.invoke(
        "update-accountant-company-access",
        {
          body: {
            access_id: access.access_id,
            action,
          },
        },
      );
      if (error) throw error;
      if (!(data as { success?: boolean })?.success) {
        throw new Error((data as { error?: string })?.error || t("L'operazione non è riuscita."));
      }
      toast({
        title:
          action === "revoke"
            ? t("Accesso revocato")
            : action === "suspend"
              ? t("Accesso sospeso")
              : t("Accesso riattivato"),
      });
      void loadAccesses();
    } catch (err) {
      toast({
        title: t("Non è andata a buon fine"),
        description: messaggioErrorePersone(
          await edgeErrorMessage(err, ""),
          t("Non sono riuscito a farlo. Riprova tra un attimo."),
        ),
        variant: "destructive",
      });
    }
  }

  async function cambiaLivello() {
    if (!livelloDi || nuovoLivello === livelloDi.access_mode) return;
    setSalvaLivello(true);
    setErroreLivello(null);
    try {
      const { data, error } = await supabase.functions.invoke("update-accountant-company-access", {
        body: { access_id: livelloDi.access_id, action: "update_permissions", access_mode: nuovoLivello },
      });
      if (error) throw error;
      if (!(data as { success?: boolean })?.success) {
        throw new Error((data as { error?: string })?.error || t("L'operazione non è riuscita."));
      }
      toast({ title: t("Livello aggiornato"), description: t(getAccessModeLabel(nuovoLivello)) });
      setLivelloDi(null);
      void loadAccesses();
    } catch (err) {
      setErroreLivello(messaggioErrorePersone(await edgeErrorMessage(err, ""), t("Non sono riuscito a farlo. Riprova tra un attimo.")));
    } finally {
      setSalvaLivello(false);
    }
  }

  if (!companyId) {
    return (
      <div className="rounded-lg border border-orange-200 bg-orange-50 p-4 text-sm text-orange-900">
        {t("Scegli prima un'azienda per gestire l'accesso del commercialista.")}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header con stats */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="text-xl font-semibold text-foreground">
            {t("Accesso del commercialista")}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {t("Dai al tuo commercialista l'accesso ai dati dell'azienda. Scegli cosa può fare e revocalo quando vuoi.")}
          </p>
        </div>
        <NuovoInTestata sempre dati={!soloLettura && { etichetta: t("Invita il commercialista"), onClick: () => setInviteOpen(true) }}>
          <Button onClick={() => setInviteOpen(true)} className="gap-2" disabled={soloLettura}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t("Invita il commercialista")}
          </Button>
        </NuovoInTestata>
      </div>

      {/* KPI cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs uppercase tracking-wider text-muted-foreground">
                  {t("Attivi")}
                </p>
                <p className="mt-1 text-2xl font-bold">{activeCount}</p>
              </div>
              <CheckCircle2 className="h-6 w-6 text-emerald-500" />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs uppercase tracking-wider text-muted-foreground">
                  {t("In attesa")}
                </p>
                <p className="mt-1 text-2xl font-bold">{invitedCount}</p>
              </div>
              <Clock className="h-6 w-6 text-orange-500" />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs uppercase tracking-wider text-muted-foreground">
                  {t("Studi collegati")}
                </p>
                <p className="mt-1 text-2xl font-bold">{accesses.length}</p>
              </div>
              <Landmark className="h-6 w-6 text-blue-600" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Lista accessi */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("Studi con accesso")}</CardTitle>
          <CardDescription>
            {t("Gli studi commercialisti che hai invitato o che hanno già accesso a questa azienda.")}
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {isLoading && (
            <div role="status" className="flex items-center justify-center py-12 text-sm text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
              {t("Caricamento delle deleghe…")}
            </div>
          )}

          {loadError && !isLoading && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-2 m-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              <span className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{loadError}</span>
              </span>
              <Button variant="outline" size="sm" onClick={() => void loadAccesses()}>{t("Riprova")}</Button>
            </div>
          )}

          {!isLoading && !loadError && accesses.length === 0 && (
            <div className="flex flex-col items-center justify-center gap-3 py-12 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted">
                <Landmark className="h-6 w-6 text-muted-foreground" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-medium">{t("Nessuno studio collegato")}</p>
                <p className="text-xs text-muted-foreground">
                  {t("Invita il tuo commercialista: entrerà nel portale studio e vedrà i dati di questa azienda.")}
                </p>
              </div>
              <Button onClick={() => setInviteOpen(true)} variant="outline" className="gap-2" disabled={soloLettura}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                {t("Invita il primo commercialista")}
              </Button>
            </div>
          )}

          {!isLoading && !loadError && accesses.length > 0 && (
            <div className="divide-y">
              {accesses.map((access) => {
                const statusProps = getStatusBadgeProps(access.status);
                const StatusIcon = statusProps.icon;
                const isInvited = access.status === "invited";
                const isActive = access.status === "active";
                const isSuspended = access.status === "suspended";

                return (
                  <div
                    key={access.access_id}
                    className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center"
                  >
                    <div className="flex flex-1 items-start gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-700">
                        <Building2 className="h-5 w-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="truncate font-medium">{access.firm_name}</p>
                          <Badge variant={statusProps.variant} className="gap-1">
                            <StatusIcon className="h-3 w-3" />
                            {t(statusProps.label)}
                          </Badge>
                          <Badge variant="outline" className="gap-1 font-normal">
                            <Eye className="h-3 w-3" />
                            {t(getAccessModeLabel(access.access_mode))}
                          </Badge>
                        </div>
                        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                          {access.owner_email && (
                            <span className="flex items-center gap-1">
                              <Mail className="h-3 w-3" />
                              {access.owner_email}
                            </span>
                          )}
                          {access.firm_vat && <span>P.IVA {access.firm_vat}</span>}
                          {isInvited && access.invited_at && (
                            <span>{t("Invitato {valore}", { valore: new Date(access.invited_at).toLocaleDateString(intlCampo()) })}</span>
                          )}
                          {isActive && access.accepted_at && (
                            <span>{t("Attivo dal {valore}", { valore: new Date(access.accepted_at).toLocaleDateString(intlCampo()) })}</span>
                          )}
                        </div>
                        {access.notes && (
                          <p className="mt-1 text-xs italic text-muted-foreground">
                            {access.notes}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center justify-end gap-2">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8"
                            disabled={soloLettura}
                            aria-label={t("Azioni per {firm_name}", { firm_name: String(access.firm_name ?? "") })}
                          >
                            <MoreVertical className="h-4 w-4" aria-hidden="true" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          {isSuspended && (
                            <DropdownMenuItem
                              onClick={() => void handleAction(access, "reactivate")}
                              className="gap-2"
                            >
                              <Play className="h-4 w-4" />
                              {t("Riattiva")}
                            </DropdownMenuItem>
                          )}
                          {(isActive || isInvited || isSuspended) && (
                            <DropdownMenuItem
                              onClick={() => { setLivelloDi(access); setNuovoLivello(access.access_mode); setErroreLivello(null); }}
                              className="gap-2"
                            >
                              <Eye className="h-4 w-4" />
                              {t("Cambia livello")}
                            </DropdownMenuItem>
                          )}
                          {isActive && (
                            <DropdownMenuItem
                              onClick={() => void handleAction(access, "suspend")}
                              className="gap-2"
                            >
                              <Pause className="h-4 w-4" />
                              {t("Sospendi")}
                            </DropdownMenuItem>
                          )}
                          {(isActive || isInvited || isSuspended) && (
                            <>
                              <DropdownMenuSeparator />
                              <DropdownMenuItem
                                onClick={() => void handleAction(access, "revoke")}
                                className="gap-2 text-red-600 focus:text-red-700"
                              >
                                <Trash2 className="h-4 w-4" />
                                {t("Revoca l'accesso")}
                              </DropdownMenuItem>
                            </>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Invite dialog */}
      <Dialog open={inviteOpen} onOpenChange={setInviteOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <UserCheck className="h-5 w-5 text-blue-700" aria-hidden="true" />
              {t("Invita il tuo commercialista")}
            </DialogTitle>
            <DialogDescription>
              {t("Scrivi l'email del commercialista: riceverà un invito per entrare nel portale studio con il livello di accesso che scegli qui sotto.")}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleInvite} className="space-y-4">
            {inviteError && (
              <div role="alert" className="flex gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{inviteError}</span>
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="acc-invite-email">{t("Email commercialista")}</Label>
              <div className="relative">
                <Mail className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id="acc-invite-email"
                  type="email"
                  inputMode="email"
                  placeholder="commercialista@studio.it"
                  value={inviteEmail}
                  onChange={(event) => setInviteEmail(event.target.value)}
                  className="pl-10"
                  required
                  autoFocus
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="acc-invite-mode">{t("Livello di accesso")}</Label>
              <Select
                value={inviteMode}
                onValueChange={(value: AccessMode) => setInviteMode(value)}
              >
                <SelectTrigger id="acc-invite-mode">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ACCESS_MODE_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      <div className="flex flex-col">
                        <span className="font-medium">{t(opt.label)}</span>
                        <span className="text-xs text-muted-foreground">
                          {t(opt.description)}
                        </span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <CosaPuoFareLoStudio livello={inviteMode} />

            <div className="space-y-2">
              <Label htmlFor="acc-invite-notes">{t("Note (facoltative)")}</Label>
              <Textarea
                id="acc-invite-notes"
                placeholder={t("Per esempio: studio che segue la contabilità dal 2024")}
                value={inviteNotes}
                onChange={(event) => setInviteNotes(event.target.value)}
                rows={2}
                maxLength={500}
              />
            </div>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setInviteOpen(false);
                  resetInviteForm();
                }}
                disabled={isInviting}
              >
                {t("Annulla")}
              </Button>
              <Button type="submit" disabled={isInviting} className="gap-2">
                {isInviting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    {t("Invio in corso…")}
                  </>
                ) : (
                  <>
                    <Mail className="h-4 w-4" aria-hidden="true" />
                    {t("Manda l'invito")}
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={!!livelloDi} onOpenChange={(o) => { if (!o && !salvaLivello) setLivelloDi(null); }}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("Cambiare il livello di «{firm_name}»?", { firm_name: String(livelloDi?.firm_name ?? "") })}</DialogTitle>
            <DialogDescription>{t("Vale da subito: lo studio non può più fare ciò che togli, anche se ha l'azienda aperta.")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="acc-nuovo-livello">{t("Livello di accesso")}</Label>
              <Select value={nuovoLivello} onValueChange={(value: AccessMode) => setNuovoLivello(value)}>
                <SelectTrigger id="acc-nuovo-livello"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {ACCESS_MODE_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>{t(opt.label)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {livelloDi && <CosaPuoFareLoStudio livello={nuovoLivello} prima={livelloDi.access_mode} />}
            {erroreLivello && (
              <div role="alert" className="flex gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{erroreLivello}</span>
              </div>
            )}
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={() => setLivelloDi(null)} disabled={salvaLivello}>{t("Annulla")}</Button>
            <Button type="button" onClick={() => void cambiaLivello()} disabled={salvaLivello || !livelloDi || nuovoLivello === livelloDi.access_mode} className="gap-2">
              {salvaLivello && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              {t("Salva il nuovo livello")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
