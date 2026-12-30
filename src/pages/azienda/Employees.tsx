import { rileggiProfili } from "@/hooks/useOrganigramma";
import { chiaviOperai } from "@/hooks/useOperai";
import { MagazzinoCampoPermission } from "@/components/users/MagazzinoCampoPermission";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ErrorBoundary } from "@/components/error/ErrorBoundary";
import { Users, Building2, Clock, Loader2, Check, Copy, Palmtree } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { dimenticaAccesso, ricordaAccesso, useAccessoAppenaCreato } from "@/lib/utenti/accessoAppenaCreato";
import { dipendentiCosti } from "@/lib/authorization/consultazioniAccess";
import { usePermissions } from "@/hooks/usePermissions";
import { toast } from "sonner";
import { queryKeys } from "@/lib/queryKeys";
import { StaffPermissions } from "@/components/users/PermissionsDialog";
import {
  ALL_PERMISSION_SECTIONS, isBlockedBySolaLettura, syncLegacyMarketingFlags, SOLA_LETTURA_BLOCKED_NOTE,
} from "@/components/users/permissionsDefaults";
import { SolaLetturaToggle } from "@/components/users/SolaLetturaToggle";
import { messaggioErrorePersone } from "@/lib/users/erroriPersone";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Link } from "react-router-dom";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { EmployeeDialog, EmployeeFormData } from "@/components/employees/EmployeeDialog";
import { ValoriCostoPersonale } from "@/components/employees/ValoriCostoPersonale";
import { ExternalTeamDialog, ExternalTeamFormData } from "@/components/employees/ExternalTeamDialog";
import { EmployeeAttachments } from "@/components/employees/EmployeeAttachments";
import { ExternalTeamAttachments } from "@/components/employees/ExternalTeamAttachments";
import { WorkLogsAdminTab } from "@/components/employees/WorkLogsAdminTab";
import { EmployeesTab } from "@/components/employees/EmployeesTab";
import { invalidaSquadreCollegate } from "@/lib/manodopera/cacheSquadre";
import { ExternalTeamsTab } from "@/components/employees/ExternalTeamsTab";
import type { Employee, ExternalTeam } from "@/types/employees";

import { DEFAULT_PERMISSIONS } from "@/components/users/permissionsDefaults";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const MARKETING_SECTION_KEYS = [
  "can_view_marketing_dashboard", "can_view_callcenter_dashboard", "can_view_marketing_contacts", "can_view_marketing_opportunities",
  "can_view_marketing_activities", "can_view_marketing_appointments", "can_view_marketing_automations",
  "can_view_marketing_ai_agent", "can_view_marketing_email", "can_view_marketing_whatsapp", "can_view_marketing_reports",
];
const INTERNAL_SECTIONS = ALL_PERMISSION_SECTIONS.filter(s => !MARKETING_SECTION_KEYS.includes(s.viewKey as string));
const MARKETING_SECTIONS = ALL_PERMISSION_SECTIONS.filter(s => MARKETING_SECTION_KEYS.includes(s.viewKey as string));

interface EmployeesProps {
  /** Dipendenti e operai: si scrivono solo da amministratore. */
  soloLettura?: boolean;
  /** Squadre esterne: le modifica anche chi ha «Configurazione Ordini — Modifica». */
  soloLetturaSquadre?: boolean;
}

// €/h scritto a mano, se c'è. Altrimenti resta vuoto e il costo lo calcola il database
// (costo_orario_dipendente: lordo, mensilità e oneri del tipo di dipendente sulle ore
// produttive del mese). Prima si salvava lordo ÷ ore, senza i contributi, e contava come
// tariffa scritta a mano: la formula giusta non scattava mai e i costi risultavano bassi.
function costiDelModulo(data: EmployeeFormData) {
  return {
    gross_salary: data.gross_salary, net_salary: data.net_salary,
    costo_orario: (data.costo_orario && data.costo_orario > 0) ? data.costo_orario : null,
    monthly_hours: data.monthly_hours,
    profilo_costo: data.profilo_costo === "auto" ? null : data.profilo_costo,
  };
}

function EmployeesInner({ soloLettura = false, soloLetturaSquadre = false }: EmployeesProps) {
  const t = useT();
  const { effectiveCompany, user } = useAuth();
  const permessi = usePermissions();
  const { canViewCosts, canViewPersone } = permessi;
  // Tariffe (.2) e retribuzioni (.3) della scheda dipendente: la tabella le mostra insieme.
  const canViewIndividualCosts = canViewCosts && (dipendentiCosti(permessi) || canViewPersone);

  const queryClient = useQueryClient();
  const effectiveCompanyId = effectiveCompany?.id;

  const [employeeDialogOpen, setEmployeeDialogOpen] = useState(false);
  const [teamDialogOpen, setTeamDialogOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<Employee | null>(null);
  const [editingTeam, setEditingTeam] = useState<ExternalTeam | null>(null);
  const [attachmentsEmployee, setAttachmentsEmployee] = useState<Employee | null>(null);
  const [attachmentsTeam, setAttachmentsTeam] = useState<ExternalTeam | null>(null);
  const [createUserDialogOpen, setCreateUserDialogOpen] = useState(false);
  const [createUserEmployee, setCreateUserEmployee] = useState<Employee | null>(null);
  const [createUserEmail, setCreateUserEmail] = useState("");
  const [createUserPhone, setCreateUserPhone] = useState("");
  const [createUserPassword, setCreateUserPassword] = useState("");
  const [createUserPermissions, setCreateUserPermissions] = useState<StaffPermissions>({ ...DEFAULT_PERMISSIONS });
  const chiaveAccesso = `dipendente:${effectiveCompany?.id ?? ""}:${user?.id ?? ""}`;
  const accesso = useAccessoAppenaCreato(chiaveAccesso);
  const createdPassword = accesso?.password ?? null;
  const [activeRoleType, setActiveRoleType] = useState<'operaio' | 'staff_interno'>('operaio');

  const { data: employees = [], isLoading: loadingEmployees } = useQuery({
    queryKey: [...queryKeys.employees.list(effectiveCompanyId), canViewIndividualCosts ? "costi" : "senza-costi"],
    queryFn: async () => {
      const { data, error } = await supabase.from("employees")
        // Stipendi e tariffe solo a chi li può vedere: nascosti a schermo non basta.
        .select(canViewIndividualCosts
          ? "id, company_id, first_name, last_name, email, phone, phone_whatsapp, gross_salary, net_salary, monthly_hours, costo_orario, inps_rate, is_active, user_id, role_type, area, qualifica, profilo_costo"
          : "id, company_id, first_name, last_name, email, phone, phone_whatsapp, is_active, user_id, role_type, area, qualifica")
        .eq("company_id", effectiveCompanyId!).order("last_name");
      if (error) {
        // Fallback if area column doesn't exist yet
        if (error.message?.includes("area")) {
          const { data: fallbackData, error: fallbackError } = await supabase.from("employees")
            .select(canViewIndividualCosts ? "*" : "id, company_id, first_name, last_name, email, phone, is_active, user_id, role_type")
            .eq("company_id", effectiveCompanyId!).order("last_name");
          if (fallbackError) throw fallbackError;
          return fallbackData as unknown as Employee[];
        }
        throw error;
      }
      return data as unknown as Employee[];
    },
    enabled: !!effectiveCompanyId,
    staleTime: 5 * 60 * 1000,
  });

  const { data: externalTeams = [], isLoading: loadingTeams } = useQuery({
    queryKey: queryKeys.externalTeams.list(effectiveCompanyId),
    queryFn: async () => {
      const { data, error } = await supabase.from("external_teams").select("*")
        .eq("company_id", effectiveCompanyId!).order("name");
      if (error) throw error;
      return data as ExternalTeam[];
    },
    enabled: !!effectiveCompanyId,
    staleTime: 5 * 60 * 1000,
  });

  const saveEmployeeMutation = useMutation({
    mutationFn: async (data: EmployeeFormData & { id?: string; role_type?: string }) => {
      if (data.id) {
        const { data: updated, error } = await supabase.from("employees").update({
          first_name: data.first_name, last_name: data.last_name,
          email: data.email || null, phone: data.phone || null,
          phone_whatsapp: data.phone_whatsapp?.trim() || null,
          // Chi non vede i costi non li ha nel modulo: non li sovrascrive.
          ...(canViewIndividualCosts ? costiDelModulo(data) : {}),
          is_active: data.is_active,
          area: data.area || null,
        }).eq("id", data.id).eq("company_id", effectiveCompanyId!).select("id");
        if (error) throw error;
        if (!updated || updated.length === 0) throw new Error("Non è stato aggiornato nessun dipendente: controlla di avere i permessi per farlo.");
      } else {
        const { error } = await supabase.from("employees").insert({
          company_id: effectiveCompanyId!,
          first_name: data.first_name, last_name: data.last_name,
          email: data.email || null, phone: data.phone || null,
          phone_whatsapp: data.phone_whatsapp?.trim() || null,
          // Chi non vede i costi non li ha nel modulo: non li sovrascrive.
          ...(canViewIndividualCosts ? costiDelModulo(data) : {}),
          is_active: data.is_active,
          role_type: data.role_type || 'operaio',
          area: data.area || null,
        });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      for (const key of ["user-detail","company-users","staff-users","employees","wa-rubrica","wa-personale","telefono-hr-utente","hr-profili-all","hr-organigramma"]) {
        void queryClient.invalidateQueries({queryKey:[key]});
      }
      queryClient.invalidateQueries({ queryKey: queryKeys.employees.all });
      toast.success(editingEmployee ? t("Dipendente aggiornato") : t("Dipendente creato"), { description: t("I dati sono stati salvati.") });
      setEmployeeDialogOpen(false); setEditingEmployee(null);
    },
    onError: (err: Error) => {
      toast.error(t("Non sono riuscito a salvare il dipendente"), {
        description: messaggioErrorePersone(err, "Riprova tra un attimo."),
      });
    },
  });

  const deleteEmployeeMutation = useMutation({
    mutationFn: async (id: string) => {
      const { data, error } = await supabase.from("employees").delete()
        .eq("id", id).eq("company_id", effectiveCompanyId!).select("id").maybeSingle();
      if (error) throw error;
      if (!data) throw new Error(t("Dipendente non trovato o permessi insufficienti."));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.employees.all });
      rileggiProfili(queryClient, effectiveCompanyId);
      void queryClient.invalidateQueries({ queryKey: chiaviOperai.tutti });
      toast.success(t("Dipendente eliminato"), { description: t("Il dipendente è stato rimosso.") });
    },
    onError: (err: Error) => {
      toast.error(t("Non sono riuscito a eliminare il dipendente"), {
        description: messaggioErrorePersone(err, "Se è assegnato a delle commesse, impostalo come «Inattivo»."),
      });
    },
  });

  const saveTeamMutation = useMutation({
    mutationFn: async (data: ExternalTeamFormData & { id?: string }) => {
      if (!effectiveCompanyId) throw new Error(t("Azienda non disponibile"));
      // Il dialogo Dipendenti non gestisce i collegamenti a responsabili o subappaltatori.
      const squadra = {
        name: data.name, contact_name: data.contact_name || null,
        phone: data.phone || null, email: data.email || null,
        notes: data.notes || null, is_active: data.is_active, vat_rate: data.vat_rate,
        kind: data.kind, color: data.color || null,
      };
      const richiesta = data.id
        ? supabase.from("external_teams").update(squadra).eq("id", data.id).eq("company_id", effectiveCompanyId)
        : supabase.from("external_teams").insert({ ...squadra, company_id: effectiveCompanyId });
      const { error } = await richiesta.select("id").single();
      if (error) throw error;
    },
    onSuccess: () => {
      void invalidaSquadreCollegate(queryClient);
      toast.success(editingTeam ? t("Squadra aggiornata") : t("Squadra creata"), { description: t("I dati sono stati salvati.") });
      setTeamDialogOpen(false); setEditingTeam(null);
    },
    onError: (err: Error) => {
      toast.error(t("Non sono riuscito a salvare la squadra"), {
        description: messaggioErrorePersone(err, "Riprova tra un attimo."),
      });
    },
  });

  const deleteTeamMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("external_teams").delete().eq("id", id).eq("company_id", effectiveCompanyId!);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.externalTeams.all });
      toast.success(t("Squadra eliminata"), { description: t("La squadra esterna è stata rimossa.") });
    },
    onError: (err: Error) => {
      toast.error(t("Non sono riuscito a eliminare la squadra"), {
        description: messaggioErrorePersone(err, "Se è assegnata a delle commesse, impostala come «Inattiva»."),
      });
    },
  });

  const createUserMutation = useMutation({
    mutationFn: async ({ employeeId, email, password, phone, permissions }: {
      employeeId: string; email: string; password?: string; phone?: string; permissions?: StaffPermissions;
    }) => {
      const { data, error } = await supabase.functions.invoke("create-employee-user", {
        body: { employee_id: employeeId, email, password: password || undefined, phone: phone || undefined, permissions },
      });
      if (error) {
        let errBody: any = null;
        try { const ctx = (error as any).context; if (ctx instanceof Response) errBody = await ctx.json(); } catch { /* intentionally ignored */ }
        throw new Error(errBody?.error ?? errBody?.message ?? error.message ?? "");
      }
      if (!data.success) throw new Error(data.error);
      // Qui e non in onSuccess: la pagina può ricrearsi mentre la funzione risponde.
      if (data.temp_password) {
        ricordaAccesso({ chiave: chiaveAccesso, nome: createUserEmployee?.first_name ?? "", cognome: createUserEmployee?.last_name ?? "", email, ruolo: "dipendente", password: data.temp_password });
      }
      return data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.employees.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.staffUsers.all });
      if (!data.temp_password) {
        setCreateUserDialogOpen(false);
        resetCreateUserForm();
        toast.success(t("Accesso creato"), { description: data.message });
      }
    },
    onError: (error: unknown) => {
      toast.error(t("Non sono riuscito a creare l'accesso"), {
        description: messaggioErrorePersone(error, "Riprova tra un attimo."),
      });
    },
  });

  const resetCreateUserForm = () => {
    setCreateUserEmail(""); setCreateUserPhone(""); setCreateUserPassword("");
    setCreateUserPermissions({ ...DEFAULT_PERMISSIONS }); dimenticaAccesso();
  };

  const handleEditEmployee = (employee: Employee) => { setEditingEmployee(employee); setEmployeeDialogOpen(true); };
  const handleEditTeam = (team: ExternalTeam) => { setEditingTeam(team); setTeamDialogOpen(true); };

  const handleSaveEmployee = (data: EmployeeFormData) => {
    saveEmployeeMutation.mutate({ ...data, id: editingEmployee?.id, role_type: editingEmployee?.role_type ?? activeRoleType });
  };

  const operai = employees.filter(e => (e.role_type || 'operaio') === 'operaio');
  const staffInterno = employees.filter(e => e.role_type === 'staff_interno');
  const handleSaveTeam = (data: ExternalTeamFormData) => { saveTeamMutation.mutate({ ...data, id: editingTeam?.id }); };

  const handleCreateUser = (employee: Employee) => {
    setCreateUserEmployee(employee);
    setCreateUserEmail(employee.email || "");
    setCreateUserPhone(employee.phone || "");
    setCreateUserPassword("");
    setCreateUserPermissions({ ...DEFAULT_PERMISSIONS });
    dimenticaAccesso();
    setCreateUserDialogOpen(true);
  };

  const handleTogglePermission = (key: keyof StaffPermissions, value: boolean) => {
    setCreateUserPermissions((prev) => {
      const updated = { ...prev, [key]: value };
      const section = ALL_PERMISSION_SECTIONS.find((s) => s.viewKey === key);
      if (section?.editKey && !value) updated[section.editKey] = false;
      return updated;
    });
  };

  const handleSelectAllPerms = () => {
    setCreateUserPermissions((prev) => {
      const allTrue: Partial<StaffPermissions> = {};
      ALL_PERMISSION_SECTIONS.forEach(s => {
        (allTrue as any)[s.viewKey] = true;
        if (s.editKey) (allTrue as any)[s.editKey] = true;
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
    setCreateUserPermissions((prev) => ({ ...DEFAULT_PERMISSIONS, only_assigned: prev.only_assigned, sola_lettura: prev.sola_lettura }));
  };

  // In sola lettura le azioni speciali restano spente (lo impone anche il trigger).
  const permBloccato = (key: typeof ALL_PERMISSION_SECTIONS[0]["viewKey"]) =>
    !!createUserPermissions.sola_lettura && isBlockedBySolaLettura(key);

  const renderPermSection = (section: typeof ALL_PERMISSION_SECTIONS[0]) => (
    <div key={section.viewKey} className="space-y-1.5">
      <div className="flex items-center space-x-2">
        <Checkbox id={`emp-${section.viewKey}`} checked={createUserPermissions[section.viewKey] as boolean}
          disabled={permBloccato(section.viewKey)}
          onCheckedChange={(checked) => handleTogglePermission(section.viewKey, checked as boolean)} />
        <Label htmlFor={`emp-${section.viewKey}`} className="font-medium text-sm">{t(section.label)}</Label>
        {(permBloccato(section.viewKey) || (section.editKey && permBloccato(section.editKey))) && (
          <span className="text-[11px] text-amber-600">{SOLA_LETTURA_BLOCKED_NOTE}</span>
        )}
      </div>
      {section.editKey && createUserPermissions[section.viewKey] && (
        <div className="ml-6 flex items-center space-x-2">
          <Checkbox id={`emp-${section.editKey}`} checked={createUserPermissions[section.editKey] as boolean}
            disabled={permBloccato(section.editKey)}
            onCheckedChange={(checked) => handleTogglePermission(section.editKey!, checked as boolean)} />
          <Label htmlFor={`emp-${section.editKey}`} className="text-xs text-muted-foreground">{t("Può modificare")}</Label>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-bold">{t("Dipendenti e squadre")}</h2>
          <p className="text-muted-foreground">{t("Operai, squadre esterne e staff interno.")}</p>
        </div>
        {canViewCosts && <ValoriCostoPersonale />}
      </div>

      <Tabs defaultValue="employees" className="space-y-4">
        <TabsList className="flex flex-nowrap h-auto gap-1 p-1 w-full justify-start overflow-x-auto scrollbar-none">
          <TabsTrigger value="employees" className="gap-1.5 shrink-0"><Users className="h-4 w-4" aria-hidden="true" />{t("Operai ({n})", { n: operai.length })}</TabsTrigger>
          <TabsTrigger value="teams" className="gap-1.5 shrink-0"><Building2 className="h-4 w-4" aria-hidden="true" />{t("Squadre ({n})", { n: externalTeams.length })}</TabsTrigger>
          <TabsTrigger value="staff-interno" className="gap-1.5 shrink-0"><Users className="h-4 w-4" aria-hidden="true" /><span className="hidden sm:inline">{t("Staff interno")}</span><span className="sm:hidden">{t("Staff")}</span> ({staffInterno.length})</TabsTrigger>
          <TabsTrigger value="worklogs" className="gap-1.5 shrink-0"><Clock className="h-4 w-4" aria-hidden="true" />{t("Rapportini")}</TabsTrigger>
          <TabsTrigger value="leave" className="gap-1.5 shrink-0"><Palmtree className="h-4 w-4" aria-hidden="true" /><span className="hidden sm:inline">{t("Ferie e permessi")}</span><span className="sm:hidden">{t("Ferie")}</span></TabsTrigger>
        </TabsList>

        <TabsContent value="employees">
          <EmployeesTab canViewIndividualCosts={canViewIndividualCosts} employees={operai} isLoading={loadingEmployees} roleType="operaio"
            onNew={() => { setEditingEmployee(null); setActiveRoleType('operaio'); setEmployeeDialogOpen(true); }}
            onEdit={handleEditEmployee} onDelete={(id) => deleteEmployeeMutation.mutate(id)}
            onViewAttachments={setAttachmentsEmployee} onCreateUser={handleCreateUser} soloLettura={soloLettura} />
        </TabsContent>
        <TabsContent value="teams">
          <ExternalTeamsTab teams={externalTeams} isLoading={loadingTeams} soloLettura={soloLetturaSquadre}
            onNew={() => { setEditingTeam(null); setTeamDialogOpen(true); }}
            onEdit={handleEditTeam} onDelete={(id) => deleteTeamMutation.mutate(id)}
            onViewAttachments={setAttachmentsTeam} />
        </TabsContent>
        <TabsContent value="staff-interno">
          <EmployeesTab canViewIndividualCosts={canViewIndividualCosts} employees={staffInterno} isLoading={loadingEmployees} roleType="staff_interno"
            onNew={() => { setEditingEmployee(null); setActiveRoleType('staff_interno'); setEmployeeDialogOpen(true); }}
            onEdit={handleEditEmployee} onDelete={(id) => deleteEmployeeMutation.mutate(id)}
            onViewAttachments={setAttachmentsEmployee} onCreateUser={handleCreateUser} soloLettura={soloLettura} />
        </TabsContent>
        <TabsContent value="worklogs"><WorkLogsAdminTab /></TabsContent>
        <TabsContent value="leave">
          {/* Il sistema ferie legacy (leave_requests) non è mai stato usato:
              rimosso. La gestione vive nel sistema HR, unica fonte anche per
              i calendari. */}
          <Card>
            <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
              <Palmtree className="h-10 w-10 text-muted-foreground" aria-hidden="true" />
              <div>
                <p className="font-medium">{t("Ferie e permessi si gestiscono in Personale e HR")}</p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t("Richieste, approvazioni e saldi (ferie, permessi, ROL) sono nella scheda «Richieste» del modulo Personale.")}
                </p>
              </div>
              <Button asChild>
                <Link to="/azienda/personale?tab=richieste">{t("Apri Richieste HR")}</Link>
              </Button>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <EmployeeDialog open={employeeDialogOpen}
        onOpenChange={(open) => { setEmployeeDialogOpen(open); if (!open) setEditingEmployee(null); }}
        employee={editingEmployee} onSave={handleSaveEmployee} isSaving={saveEmployeeMutation.isPending} roleType={activeRoleType}
        mostraCosti={!!canViewIndividualCosts} />

      <ExternalTeamDialog open={teamDialogOpen}
        onOpenChange={(open) => { setTeamDialogOpen(open); if (!open) setEditingTeam(null); }}
        team={editingTeam} onSave={handleSaveTeam} isSaving={saveTeamMutation.isPending} />

      {attachmentsEmployee && (
        <EmployeeAttachments employee={attachmentsEmployee} open={!!attachmentsEmployee}
          onOpenChange={(open) => { if (!open) setAttachmentsEmployee(null); }} />
      )}
      {attachmentsTeam && (
        <ExternalTeamAttachments team={attachmentsTeam} open={!!attachmentsTeam}
          onOpenChange={(open) => { if (!open) setAttachmentsTeam(null); }} />
      )}

      {/* Create User Dialog - Extended */}
      <Dialog open={createUserDialogOpen || !!accesso} onOpenChange={(open) => {
        if (!open) { setCreateUserDialogOpen(false); resetCreateUserForm(); }
        else setCreateUserDialogOpen(open);
      }}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t("Crea l'accesso del dipendente")}</DialogTitle>
            <DialogDescription>
              {createUserEmployee && t("Crea l'accesso all'app per {first_name} {last_name}", { first_name: String(createUserEmployee.first_name ?? ""), last_name: String(createUserEmployee.last_name ?? "") })}
            </DialogDescription>
          </DialogHeader>

          {createdPassword ? (
            <div className="space-y-4">
              <div className="p-4 bg-green-50 border border-green-200 rounded-lg dark:bg-green-900/20 dark:border-green-800">
                <p className="font-medium text-green-800 dark:text-green-200 flex items-center gap-2">
                  <Check className="h-4 w-4" aria-hidden="true" /> {t("Accesso creato")}
                </p>
                <p className="text-sm text-green-700 dark:text-green-300 mt-2">
                  {t("Password temporanea:")} <code className="bg-green-100 dark:bg-green-800 px-2 py-1 rounded font-mono">{createdPassword}</code>
                  <Button variant="ghost" size="icon" className="h-9 w-9 md:h-6 md:w-6 ml-1" onClick={() => {
                    navigator.clipboard.writeText(createdPassword);
                    toast.success(t("Copiato"), { description: t("Password copiata") });
                  }} aria-label={t("Copia la password")}><Copy className="h-3 w-3" aria-hidden="true" /></Button>
                </p>
                <p className="text-xs text-green-600 dark:text-green-400 mt-2">
                  {t("Comunica questa password al dipendente: gli è arrivata anche per email. Gli consigliamo di cambiarla al primo accesso.")}
                </p>
              </div>
              <DialogFooter>
                <Button onClick={() => { setCreateUserDialogOpen(false); resetCreateUserForm(); }}>{t("Chiudi")}</Button>
              </DialogFooter>
            </div>
          ) : (
            <form onSubmit={(e) => {
              e.preventDefault();
              if (createUserEmployee && createUserEmail) {
                createUserMutation.mutate({
                  employeeId: createUserEmployee.id,
                  email: createUserEmail,
                  password: createUserPassword || undefined,
                  phone: createUserPhone || undefined,
                  permissions: syncLegacyMarketingFlags({ ...createUserPermissions, magazzino_campo: createUserPermissions.magazzino_campo ?? "nessuno" }),
                });
              }
            }} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="user-email">{t("Email *")}</Label>
                <Input id="user-email" type="email" value={createUserEmail}
                  onChange={(e) => setCreateUserEmail(e.target.value)} placeholder="email@esempio.com" required />
              </div>
              <div className="space-y-2">
                <Label htmlFor="user-phone">{t("Cellulare")}</Label>
                <Input id="user-phone" type="tel" value={createUserPhone}
                  onChange={(e) => setCreateUserPhone(e.target.value)} placeholder="+39 333 1234567" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="user-password">{t("Password")}</Label>
                <Input id="user-password" type="password" autoComplete="new-password" value={createUserPassword}
                  onChange={(e) => setCreateUserPassword(e.target.value)} placeholder={t("Lascia vuoto per generarla da solo")} />
                <p className="text-xs text-muted-foreground">{t("Se lasci vuoto, la password viene generata e te la mostriamo dopo la creazione.")}</p>
              </div>

              <MagazzinoCampoPermission creation value={createUserPermissions.magazzino_campo} soloLettura={createUserPermissions.sola_lettura}
                onChange={(magazzino_campo) => setCreateUserPermissions((prev) => ({ ...prev, magazzino_campo }))} />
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
                    id="emp-sola_lettura"
                    checked={createUserPermissions.sola_lettura || false}
                    onCheckedChange={(checked) => setCreateUserPermissions((prev) => syncLegacyMarketingFlags({ ...prev, sola_lettura: checked }))}
                  />
                  <div className="space-y-1.5">
                    <div className="flex items-center space-x-2">
                      <Checkbox id="emp-only_assigned" checked={createUserPermissions.only_assigned || false}
                        onCheckedChange={(checked) => setCreateUserPermissions((prev) => ({ ...prev, only_assigned: checked as boolean }))} />
                      <Label htmlFor="emp-only_assigned" className="font-medium text-sm">{t("Solo i dati assegnati a lui")}</Label>
                    </div>
                    <p className="text-xs text-muted-foreground ml-6">{t("Vede solo commesse, attività e appuntamenti assegnati a lui.")}</p>
                  </div>
                </div>
              </div>

              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => { setCreateUserDialogOpen(false); resetCreateUserForm(); }}>{t("Annulla")}</Button>
                <Button type="submit" disabled={createUserMutation.isPending}>
                  {createUserMutation.isPending ? (<><Loader2 className="h-4 w-4 mr-2 animate-spin" aria-hidden="true" />{t("Creazione…")}</>) : t("Crea l'accesso")}
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function Employees(props: EmployeesProps = {}) {
  const t = useT();
  return (
    <ErrorBoundary title={t("Non riesco a mostrare i dipendenti")}>
      <EmployeesInner {...props} />
    </ErrorBoundary>
  );
}
