import { useSezioniSpente } from "@/hooks/useSezioni";
import { NuovoInTestata } from "@/components/orders/TestataScheda";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { UserCheck, Plus, Pencil, Trash2, Loader2, Percent, DollarSign, Receipt, UserPlus, Check, Copy, Settings2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { dimenticaAccesso, ricordaAccesso, useAccessoAppenaCreato } from "@/lib/utenti/accessoAppenaCreato";
import { toast } from "sonner";
import { queryKeys } from "@/lib/queryKeys";
import { formatCurrency } from "@/lib/formatters";
import { StaffPermissions } from "@/components/users/PermissionsDialog";
import {
  ALL_PERMISSION_SECTIONS, isBlockedBySolaLettura, syncLegacyMarketingFlags, SOLA_LETTURA_BLOCKED_NOTE,
} from "@/components/users/permissionsDefaults";
import { SolaLetturaToggle } from "@/components/users/SolaLetturaToggle";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { SalespersonDialog } from "@/components/salespeople/SalespersonDialog";
import { RegolaPagamentoProvvigioni, useRegolaProvvigioni } from "./RegolaPagamentoProvvigioni";
import type { QuandoSiPaga } from "@/lib/orders/pagamentiProvvigione";
import { CommissionRulesDialog } from "@/components/salespeople/CommissionRulesDialog";
import { messaggioErrorePersone } from "@/lib/users/erroriPersone";
import { withAbortableClientTimeout } from "@/lib/query-timeout";

export interface Salesperson {
  id: string;
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string | null;
  compensation_mode?: "only_commission" | "fixed_plus_commission" | "fixed_only";
  fixed_monthly_eur?: number | null;
  commission_type: "fixed" | "percentage_sold" | "percentage_collected";
  commission_value: number;
  quando_si_paga?: QuandoSiPaga | null;
  rapporto?: "esterno" | "dipendente" | null;
  is_active: boolean;
  user_id: string | null;
}

const COMMISSION_TYPE_LABELS: Record<string, { label: string; icon: React.ReactNode }> = {
  fixed: { label: "Fisso", icon: <DollarSign className="h-3 w-3" /> },
  percentage_sold: { label: "% sul venduto", icon: <Percent className="h-3 w-3" /> },
  percentage_collected: { label: "% sull'incassato", icon: <Receipt className="h-3 w-3" /> },
};

import { DEFAULT_PERMISSIONS, ROLE_PRESETS } from "@/components/users/permissionsDefaults";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { usePermissions } from "@/hooks/usePermissions";
import { azioneNegata } from "@/lib/authorization/consultazioniAccess";

/** Il venditore nasce col suo standard (solo Marketing & Vendita), come dalla
 *  creazione utente: prima qui partiva da tutto spento. */
const PERMESSI_NUOVO_VENDITORE: StaffPermissions = { ...DEFAULT_PERMISSIONS, ...ROLE_PRESETS.salesperson };

/** Segnale interno: il database non ha toccato nessuna riga (manca il permesso). */
const SENZA_PERMESSO = "__venditore_senza_permesso__";

const MARKETING_SECTION_KEYS = [
  "can_view_marketing_dashboard", "can_view_callcenter_dashboard", "can_view_marketing_contacts", "can_view_marketing_opportunities",
  "can_view_marketing_activities", "can_view_marketing_appointments", "can_view_marketing_automations",
  "can_view_marketing_ai_agent", "can_view_marketing_email", "can_view_marketing_whatsapp", "can_view_marketing_reports",
];
const INTERNAL_SECTIONS = ALL_PERMISSION_SECTIONS.filter(s => !MARKETING_SECTION_KEYS.includes(s.viewKey as string));
const MARKETING_SECTIONS = ALL_PERMISSION_SECTIONS.filter(s => MARKETING_SECTION_KEYS.includes(s.viewKey as string));

export function SalespeopleConfig({ soloLettura = false }: { soloLettura?: boolean } = {}) {
  // «Gestire regole provvigionali» (trasversale.9.3) negato: niente pulsante; il database lo ferma comunque.
  const regoleNegate = azioneNegata(usePermissions(), "trasversale.9.3", false);
  const t = useT();
  const senzaProvvigioni = useSezioniSpente().spenta("provvigioni");
  const { effectiveCompany, user } = useAuth();

  const queryClient = useQueryClient();
  const companyId = effectiveCompany?.id;

  const [dialogOpen, setDialogOpen] = useState(false);
  const [rulesDialogOpen, setRulesDialogOpen] = useState(false);
  const [editingSalesperson, setEditingSalesperson] = useState<Salesperson | null>(null);

  const [createAccountDialog, setCreateAccountDialog] = useState<{ open: boolean; salesperson: Salesperson | null }>({
    open: false, salesperson: null,
  });
  const [accountEmail, setAccountEmail] = useState("");
  const [accountPhone, setAccountPhone] = useState("");
  const [accountPassword, setAccountPassword] = useState("");
  const [accountPermissions, setAccountPermissions] = useState<StaffPermissions>({ ...PERMESSI_NUOVO_VENDITORE });
  // La password sta fuori dalla pagina: un utente nuovo la ricrea e la finestra sparirebbe.
  const chiaveAccesso = `venditore:${companyId ?? ""}:${user?.id ?? ""}`;
  const accesso = useAccessoAppenaCreato(chiaveAccesso);
  const passwordDialog = { open: !!accesso, password: accesso?.password ?? "", name: accesso?.nome ?? "" };

  const { data: salespeople = [], isLoading, isLoadingError, isRefetchError, isPaused, isFetching, refetch } = useQuery({
    queryKey: queryKeys.salespeople.settings(companyId),
    queryFn: ({ signal }) => withAbortableClientTimeout(async (readSignal) => {
      const { data, error } = await supabase.from("salespeople")
        .select("id, first_name, last_name, email, phone, compensation_mode, fixed_monthly_eur, commission_type, commission_value, quando_si_paga, rapporto, is_active, user_id")
        .eq("company_id", companyId!)
        .order("last_name", { ascending: true })
        .abortSignal(readSignal);
      if (error) throw error;
      return (data ?? []) as Salesperson[];
    }, "Caricamento venditori", 12_000, signal),
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
    meta: { silent: true },
  });
  const regolaAzienda = useRegolaProvvigioni(senzaProvvigioni ? undefined : companyId).data;
  const aggiornaVenditori = () => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.salespeople.all });
    void queryClient.invalidateQueries({ queryKey: queryKeys.salespeople.active(companyId) });
  };

  const saveMutation = useMutation({
    mutationFn: async (data: Partial<Salesperson> & { id?: string }) => {
      if (data.id) {
        const { data: aggiornate, error } = await supabase.from("salespeople").update({
          first_name: data.first_name, last_name: data.last_name, email: data.email,
          phone: data.phone,
          compensation_mode: data.compensation_mode ?? "only_commission",
          fixed_monthly_eur: data.fixed_monthly_eur ?? 0,
          commission_type: data.commission_type,
          commission_value: data.commission_value, is_active: data.is_active,
          quando_si_paga: data.quando_si_paga ?? null, rapporto: data.rapporto ?? null,
        }).eq("id", data.id).eq("company_id", companyId!).select("id");
        if (error) throw error;
        // Zero righe toccate = la regola del database non lo permette: prima diceva «aggiornato».
        if (!aggiornate?.length) throw new Error(SENZA_PERMESSO);
      } else {
        const { error } = await supabase.from("salespeople").insert({
          company_id: companyId!, first_name: data.first_name!, last_name: data.last_name!,
          email: data.email, phone: data.phone,
          compensation_mode: data.compensation_mode ?? "only_commission",
          fixed_monthly_eur: data.fixed_monthly_eur ?? 0,
          commission_type: data.commission_type || "percentage_sold",
          commission_value: data.commission_value || 0, is_active: true,
          quando_si_paga: data.quando_si_paga ?? null, rapporto: data.rapporto ?? null,
        });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      aggiornaVenditori();
      toast.success(editingSalesperson ? t("Venditore aggiornato") : t("Venditore creato"));
      setDialogOpen(false); setEditingSalesperson(null);
    },
    onError: (error: Error) => {
      toast.error(error.message === SENZA_PERMESSO
        ? t("Solo il titolare dell'azienda può modificare i venditori.")
        : t("Non sono riuscito a salvare il venditore. Riprova tra un attimo."));
    },
  });

  const toggleActiveMutation = useMutation({
    mutationFn: async ({ id, is_active }: { id: string; is_active: boolean }) => {
      const { data, error } = await supabase.from("salespeople").update({ is_active }).eq("id", id).eq("company_id", companyId!).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error(SENZA_PERMESSO);
    },
    onSuccess: aggiornaVenditori,
    onError: (error: Error) => {
      toast.error(error.message === SENZA_PERMESSO
        ? t("Solo il titolare dell'azienda può modificare i venditori.")
        : t("Non sono riuscito a cambiare lo stato del venditore. Riprova tra un attimo."));
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase.from("salespeople").delete().eq("id", id).eq("company_id", companyId!).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error(SENZA_PERMESSO);
    },
    onSuccess: () => {
      aggiornaVenditori();
      toast.success(t("Venditore eliminato"));
    },
    onError: (error: Error) => {
      toast.error(error.message === SENZA_PERMESSO
        ? t("Solo il titolare dell'azienda può modificare i venditori.")
        : error.message?.includes("order_salespeople") || error.message?.includes("già stata pagata")
        ? t("Non si può eliminare: il venditore ha delle commesse collegate. Disattivalo, così non compare più ma le commesse restano.")
        : t("Non sono riuscito a eliminare il venditore. Riprova tra un attimo."));
    },
  });

  const createAccountMutation = useMutation({
    mutationFn: async ({ salesperson_id, email, password, phone, permissions }: {
      salesperson_id: string; email: string; password?: string; phone?: string; permissions?: StaffPermissions;
    }) => {
      const response = await supabase.functions.invoke("create-salesperson-user", {
        body: { salesperson_id, email, password: password || undefined, phone: phone || undefined, permissions },
      });
      if (response.error) throw new Error(response.error.message || t("Errore nella creazione dell'accesso"));
      if (!response.data?.success) throw new Error(response.data?.error || t("Non sono riuscito a creare l'accesso"));
      // Qui e non in onSuccess: la pagina può ricrearsi mentre la funzione risponde.
      if (response.data.temp_password) {
        const sp = createAccountDialog.salesperson;
        ricordaAccesso({ chiave: chiaveAccesso, nome: sp ? `${sp.first_name} ${sp.last_name}` : "", cognome: "", email, ruolo: "venditore", password: response.data.temp_password });
      }
      return response.data;
    },
    onSuccess: (data) => {
      aggiornaVenditori();
      queryClient.invalidateQueries({ queryKey: queryKeys.staffUsers.all });
      setCreateAccountDialog({ open: false, salesperson: null });
      resetAccountForm();

      if (!data.temp_password) {
        toast.success(data.message || t("Accesso creato"));
      }
    },
    onError: (error: Error) => {
      toast.error(messaggioErrorePersone(error, t("Non sono riuscito a creare l'accesso. Riprova tra un attimo.")));
    },
  });

  const resetAccountForm = () => {
    setAccountEmail(""); setAccountPhone(""); setAccountPassword("");
    setAccountPermissions({ ...PERMESSI_NUOVO_VENDITORE });
  };

  const handleEdit = (salesperson: Salesperson) => { setEditingSalesperson(salesperson); setDialogOpen(true); };
  const handleCreate = () => { setEditingSalesperson(null); setDialogOpen(true); };

  const handleOpenCreateAccount = (salesperson: Salesperson) => {
    setAccountEmail(salesperson.email || "");
    setAccountPhone(salesperson.phone || "");
    setAccountPassword("");
    setAccountPermissions({ ...PERMESSI_NUOVO_VENDITORE });
    setCreateAccountDialog({ open: true, salesperson });
  };

  const handleCreateAccount = () => {
    if (!createAccountDialog.salesperson || !accountEmail) return;
    createAccountMutation.mutate({
      salesperson_id: createAccountDialog.salesperson.id,
      email: accountEmail,
      password: accountPassword || undefined,
      phone: accountPhone || undefined,
      permissions: syncLegacyMarketingFlags(accountPermissions),
    });
  };

  const handleTogglePermission = (key: keyof StaffPermissions, value: boolean) => {
    setAccountPermissions((prev) => {
      const updated = { ...prev, [key]: value };
      const section = ALL_PERMISSION_SECTIONS.find((s) => s.viewKey === key);
      if (section?.editKey && !value) updated[section.editKey] = false;
      return updated;
    });
  };

  const handleSelectAllPerms = () => {
    setAccountPermissions((prev) => {
      const allTrue: Partial<StaffPermissions> = {};
      ALL_PERMISSION_SECTIONS.forEach(s => {
        allTrue[s.viewKey] = true;
        if (s.editKey) allTrue[s.editKey] = true;
      });
      return {
        ...DEFAULT_PERMISSIONS,
        ...allTrue,
        can_view_marketing: true, can_edit_marketing: true,
        can_view_settings: true, can_edit_settings: true,
        only_assigned: prev.only_assigned,
        sola_lettura: prev.sola_lettura,
      };
    });
  };

  const handleDeselectAllPerms = () => {
    setAccountPermissions((prev) => ({ ...DEFAULT_PERMISSIONS, only_assigned: prev.only_assigned, sola_lettura: prev.sola_lettura }));
  };

  const copyPassword = () => {
    navigator.clipboard.writeText(passwordDialog.password);
    toast.success(t("Password copiata negli appunti"));
  };

  const formatCommissionValue = (type: string, value: number) => {
    const n = Number(value) || 0;
    return type === "fixed" ? formatCurrency(n) : `${n}%`;
  };

  // In sola lettura le azioni speciali restano spente (lo impone anche il trigger).
  const permBloccato = (key: typeof ALL_PERMISSION_SECTIONS[0]["viewKey"]) =>
    !!accountPermissions.sola_lettura && isBlockedBySolaLettura(key);

  const renderPermSection = (section: typeof ALL_PERMISSION_SECTIONS[0]) => (
    <div key={section.viewKey} className="space-y-1.5">
      <div className="flex items-center space-x-2">
        <Checkbox id={`sp-${section.viewKey}`} checked={accountPermissions[section.viewKey] as boolean}
          disabled={permBloccato(section.viewKey)}
          onCheckedChange={(checked) => handleTogglePermission(section.viewKey, checked as boolean)} />
        <Label htmlFor={`sp-${section.viewKey}`} className="font-medium text-sm">{section.label}</Label>
        {(permBloccato(section.viewKey) || (section.editKey && permBloccato(section.editKey))) && (
          <span className="text-[11px] text-orange-600">{SOLA_LETTURA_BLOCKED_NOTE}</span>
        )}
      </div>
      {section.editKey && accountPermissions[section.viewKey] && (
        <div className="ml-6 flex items-center space-x-2">
          <Checkbox id={`sp-${section.editKey}`} checked={accountPermissions[section.editKey] as boolean}
            disabled={permBloccato(section.editKey)}
            onCheckedChange={(checked) => handleTogglePermission(section.editKey!, checked as boolean)} />
          <Label htmlFor={`sp-${section.editKey}`} className="text-xs text-muted-foreground">{t("Può modificare")}</Label>
        </div>
      )}
    </div>
  );

  return (
    <Card>
      <CardHeader>
        {/* v8.6.74 — flex-wrap su mobile */}
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h2 className="flex items-center gap-2 text-base font-semibold leading-none"><UserCheck className="h-5 w-5 shrink-0" aria-hidden="true" />{t("Venditori")}</h2>
            <CardDescription className="mt-1.5">{senzaProvvigioni ? t("Chi vende per te.") : t("Chi vende per te e come viene pagato.")}</CardDescription>
            <p hidden={senzaProvvigioni} className="mt-1 text-xs text-muted-foreground">
              {t("La provvigione di ogni commessa si calcola con il tipo e il valore scritti su ogni venditore. Le «Regole provvigioni» (scaglioni, bonus, penali) per ora servono a provare gli scenari: non cambiano le provvigioni delle commesse.")}
            </p>
            {!senzaProvvigioni && <RegolaPagamentoProvvigioni companyId={companyId} soloLettura={soloLettura || regoleNegate} />}
          </div>
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
            {!regoleNegate && !senzaProvvigioni && (
              <Button onClick={() => setRulesDialogOpen(true)} size="sm" variant="outline" className="w-full sm:w-auto shrink-0">
                <Settings2 className="h-4 w-4 mr-2" aria-hidden="true" />{t("Regole provvigioni")}
              </Button>
            )}
            <NuovoInTestata sempre dati={{ etichetta: t("Nuovo venditore"), onClick: handleCreate, disabled: soloLettura }}>
              <Button onClick={handleCreate} size="sm" className="w-full sm:w-auto shrink-0" disabled={soloLettura}>
                <Plus className="h-4 w-4 mr-2" aria-hidden="true" />{t("Nuovo venditore")}
              </Button>
            </NuovoInTestata>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {(isLoadingError || isRefetchError || isPaused) && (
          <Alert role="alert" className="mb-3">
            <AlertDescription className="flex flex-wrap items-center gap-2">
              {isPaused ? t("Connessione assente. L’elenco si aggiornerà al ripristino della rete.") : isRefetchError
                ? t("Aggiornamento dei venditori non riuscito. Sono visibili gli ultimi dati caricati.")
                : t("Impossibile caricare i venditori.")}
              <Button size="sm" variant="outline" disabled={isFetching || isPaused} onClick={() => void refetch()}>{t("Riprova")}</Button>
            </AlertDescription>
          </Alert>
        )}
        <fieldset disabled={soloLettura} className="m-0 min-w-0 border-0 p-0">
        {isLoading ? (
          <div role="status" className="flex items-center justify-center p-8"><Loader2 className="h-8 w-8 animate-spin text-muted-foreground" aria-hidden="true" /><span className="sr-only">{t("Caricamento dei venditori…")}</span></div>
        ) : isLoadingError || (isPaused && salespeople.length === 0) ? null : salespeople.length === 0 ? (
          <div className="p-8 text-center text-muted-foreground border rounded-lg">
            <UserCheck className="h-12 w-12 mx-auto mb-4 opacity-50" aria-hidden="true" />
            <p>{t("Nessun venditore ancora.")}</p>
            {!senzaProvvigioni && <p className="text-sm">{t("Aggiungi i tuoi venditori per tenere il conto delle provvigioni.")}</p>}
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{t("Nome")}</TableHead><TableHead>{t("Contatto")}</TableHead>
                {!senzaProvvigioni && <><TableHead>{t("Modalità")}</TableHead>
                <TableHead>{t("Tipo di provvigione")}</TableHead><TableHead>{t("Valore")}</TableHead></>}
                <TableHead>{t("Attivo")}</TableHead>
                <TableHead className="text-right"><span className="sr-only">{t("Azioni")}</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {salespeople.map((sp) => (
                <TableRow key={sp.id} className={!sp.is_active ? "opacity-50" : ""}>
                  <TableCell className="font-medium">{sp.first_name} {sp.last_name}</TableCell>
                  <TableCell className="text-muted-foreground">
                    <div className="text-sm">
                      {sp.email && <div>{sp.email}</div>}
                      {sp.phone && <div>{sp.phone}</div>}
                      {!sp.email && !sp.phone && "-"}
                    </div>
                  </TableCell>
                  {!senzaProvvigioni && <>
                  <TableCell>
                    <Badge variant="secondary" className="text-xs">
                      {sp.compensation_mode === "fixed_only" ? t("Solo fisso") :
                       sp.compensation_mode === "fixed_plus_commission" ? `${t("Fisso + provvigioni")}${Number(sp.fixed_monthly_eur) > 0 ? ` (${formatCurrency(Number(sp.fixed_monthly_eur))}/${t("mese")})` : ""}` :
                       t("Solo provvigioni")}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {sp.compensation_mode === "fixed_only" ? (
                      <span className="text-xs text-muted-foreground">—</span>
                    ) : (
                      <Badge variant="outline" className="gap-1">
                        {COMMISSION_TYPE_LABELS[sp.commission_type]?.icon}
                        {t(COMMISSION_TYPE_LABELS[sp.commission_type]?.label ?? "")}
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="font-medium">
                    {sp.compensation_mode === "fixed_only" ? "—" : formatCommissionValue(sp.commission_type, sp.commission_value)}
                  </TableCell>
                  </>}
                  <TableCell>
                    <Switch checked={sp.is_active} disabled={soloLettura || toggleActiveMutation.isPending} aria-label={t("{first_name} {last_name}: attivo", { first_name: String(sp.first_name ?? ""), last_name: String(sp.last_name ?? "") })} onCheckedChange={(checked) => toggleActiveMutation.mutate({ id: sp.id, is_active: checked })} />
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex gap-1 justify-end">
                      {!sp.user_id && (
                        <Button variant="ghost" size="icon" onClick={() => handleOpenCreateAccount(sp)} disabled={createAccountMutation.isPending} title={t("Crea l'accesso")} aria-label={t("Crea l'accesso per {first_name} {last_name}", { first_name: String(sp.first_name ?? ""), last_name: String(sp.last_name ?? "") })}>
                          <UserPlus className="h-4 w-4 text-primary" aria-hidden="true" />
                        </Button>
                      )}
                      <Button variant="ghost" size="icon" onClick={() => handleEdit(sp)} title={t("Modifica")} aria-label={t("Modifica {first_name} {last_name}", { first_name: String(sp.first_name ?? ""), last_name: String(sp.last_name ?? "") })}><Pencil className="h-4 w-4" aria-hidden="true" /></Button>
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button variant="ghost" size="icon" title={t("Elimina")} aria-label={t("Elimina {first_name} {last_name}", { first_name: String(sp.first_name ?? ""), last_name: String(sp.last_name ?? "") })}><Trash2 className="h-4 w-4 text-destructive" aria-hidden="true" /></Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>{t("Eliminare il venditore?")}</AlertDialogTitle>
                            <AlertDialogDescription>{t("{first_name} {last_name} verrà eliminato e non si può recuperare. Se ha commesse collegate non si può eliminare: in quel caso disattivalo.", { first_name: String(sp.first_name ?? ""), last_name: String(sp.last_name ?? "") })}</AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
                            <AlertDialogAction onClick={() => deleteMutation.mutate(sp.id)} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">{t("Elimina")}</AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
        </fieldset>
      </CardContent>

      <SalespersonDialog regolaAzienda={regolaAzienda} open={dialogOpen}
        onOpenChange={(open) => { setDialogOpen(open); if (!open) setEditingSalesperson(null); }}
        salesperson={editingSalesperson} onSave={(data) => saveMutation.mutate(data)} isLoading={saveMutation.isPending} />

      <CommissionRulesDialog
        open={rulesDialogOpen}
        onOpenChange={setRulesDialogOpen}
        companyId={companyId}
      />

      {/* Create Account Dialog - Extended */}
      <Dialog open={createAccountDialog.open} onOpenChange={(open) => {
        if (!open) { setCreateAccountDialog({ open: false, salesperson: null }); resetAccountForm(); }
      }}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("Crea l'accesso del venditore")}</DialogTitle>
            <DialogDescription>{t("Verrà creato l'accesso all'app per {first_name} {last_name}", { first_name: String(createAccountDialog.salesperson?.first_name ?? ""), last_name: String(createAccountDialog.salesperson?.last_name ?? "") })}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="sp-email">{t("Email *")}</Label>
              <Input id="sp-email" type="email" value={accountEmail} onChange={(e) => setAccountEmail(e.target.value)} placeholder="email@esempio.com" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="sp-phone">{t("Cellulare")}</Label>
              <Input id="sp-phone" type="tel" value={accountPhone} onChange={(e) => setAccountPhone(e.target.value)} placeholder="+39 333 1234567" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="sp-password">{t("Password")}</Label>
              <Input id="sp-password" type="password" value={accountPassword} onChange={(e) => setAccountPassword(e.target.value)} placeholder={t("Lascia vuoto per generarla automaticamente")} />
              <p className="text-xs text-muted-foreground">{t("Se lasci vuoto, verrà generata automaticamente e mostrata dopo la creazione")}</p>
            </div>

            <Separator />

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <Label className="text-base font-semibold">{t("Permessi")}</Label>
                <div className="flex gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={handleSelectAllPerms}>{t("Seleziona tutti")}</Button>
                  <Button type="button" variant="outline" size="sm" onClick={handleDeselectAllPerms}>{t("Deseleziona tutti")}</Button>
                </div>
              </div>

              <div className="space-y-3 max-h-[250px] overflow-y-auto pr-2">
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("Gestione Interna")}</p>
                {INTERNAL_SECTIONS.map(renderPermSection)}
                <Separator />
                <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">{t("Marketing e Vendita")}</p>
                {MARKETING_SECTIONS.map(renderPermSection)}
                <Separator />
                <SolaLetturaToggle
                  id="sp-sola_lettura"
                  checked={accountPermissions.sola_lettura || false}
                  onCheckedChange={(checked) => setAccountPermissions((prev) => syncLegacyMarketingFlags({ ...prev, sola_lettura: checked }))}
                />
                <div className="space-y-1.5">
                  <div className="flex items-center space-x-2">
                    <Checkbox id="sp-only_assigned" checked={accountPermissions.only_assigned || false}
                      onCheckedChange={(checked) => setAccountPermissions((prev) => ({ ...prev, only_assigned: checked as boolean }))} />
                    <Label htmlFor="sp-only_assigned" className="font-medium text-sm">{t("Solo il portafoglio CRM assegnato")}</Label>
                  </div>
                  <p className="text-xs text-muted-foreground ml-6">{t("Limita contatti, opportunità e attività commerciali. Gli uffici vedono le commesse secondo i permessi salvati.")}</p>
                </div>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setCreateAccountDialog({ open: false, salesperson: null }); resetAccountForm(); }}>{t("Annulla")}</Button>
            <Button onClick={handleCreateAccount} disabled={!accountEmail || createAccountMutation.isPending}>
              {createAccountMutation.isPending ? (<><Loader2 className="h-4 w-4 mr-2 animate-spin" />{t("Creazione…")}</>) : t("Crea l'accesso")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Password Dialog */}
      <Dialog open={passwordDialog.open} onOpenChange={(open) => { if (!open) dimenticaAccesso(); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Check className="h-5 w-5 text-primary" aria-hidden="true" />{t("Accesso creato")}</DialogTitle>
            <DialogDescription>{t("L'accesso di {name} è stato creato.", { name: String(passwordDialog.name ?? "") })}</DialogDescription>
          </DialogHeader>
          <Alert>
            <AlertDescription className="space-y-3">
              <p className="font-medium">{t("Password temporanea:")}</p>
              <div className="flex items-center gap-2">
                <code className="flex-1 p-3 bg-muted rounded-md font-mono text-lg">{passwordDialog.password}</code>
                <Button variant="outline" size="icon" onClick={copyPassword} aria-label={t("Copia la password")}><Copy className="h-4 w-4" aria-hidden="true" /></Button>
              </div>
              <p className="text-sm text-muted-foreground">
                {t("Comunica questa password al venditore: gli è arrivata anche per email. Gli consigliamo di cambiarla al primo accesso.")}
              </p>
            </AlertDescription>
          </Alert>
          <DialogFooter>
            <Button onClick={() => dimenticaAccesso()}>{t("Ho capito")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
