import { Tabs } from "@/components/ui/tabs";
import { BarraConComandi } from "@/components/impostazioni/BarraImpostazioni";
import { CommercialAccessWorkspace } from "@/components/commercial/CommercialAccessWorkspace";
import { useState, useEffect } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeFunctionError";
import { queryKeys } from "@/lib/queryKeys";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { ArrowLeft, User, Shield, Clock, Calendar, Bell, Wifi, FileText, Lock, HardHat, ShieldOff, ShieldCheck, Eye } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { UserProfileTab } from "@/components/users/UserProfileTab";
import { UserRolesPermissionsTab } from "@/components/users/UserRolesPermissionsTab";
import { AuthorizationWorkspace } from '@/components/users/AuthorizationWorkspace';
import { UserAvailabilityTab } from "@/components/users/UserAvailabilityTab";
import { UserCalendarTab } from "@/components/users/UserCalendarTab";
import { UserNotificationsTab } from "@/components/users/UserNotificationsTab";
import { UserSessionsTab } from "@/components/users/UserSessionsTab";
import { useVediCome } from "@/components/visita/useVediCome";
import { UserActivityLogTab } from "@/components/users/UserActivityLogTab";
import { UserSecurityTab } from "@/components/users/UserSecurityTab";
import { BloccoAccessoCard } from "@/components/users/BloccoAccessoCard";
import { StaffPermissions } from "@/components/users/PermissionsDialog";
import { salvaPermessiUtente } from "@/lib/permessi/salvaPermessiUtente";
import { ruoloPrincipale, ruoliAggiuntivi, TESTI_RUOLO_AGGIUNTIVO, type RuoloAggiuntivo } from "@/lib/permessi/ruoliUtente";
import { usePermissions } from "@/hooks/usePermissions";
import { useIsMobile } from "@/hooks/use-mobile";
import { useSettingsDraftGuard } from "@/hooks/useSettingsDraftGuard";
import { messaggioErrorePersone } from "@/lib/users/erroriPersone";
import { normalizeCompanyAccessRole } from "@/lib/auth/multiCompany";
import { invalidaRuoliOperativi } from "@/lib/permessi/cacheRuoliOperativi";
import { isNetworkError, isTransientTimeoutError, sembraErrorePostgresGrezzo, userErrorMessage } from "@/lib/userErrorMessage";
import { withAbortableClientTimeout } from "@/lib/query-timeout";
import type { Database } from "@/integrations/supabase/types";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type CompanyUserRole = "company_admin" | "company_staff" | "salesperson" | "call_center" | "employee" | "subcontractor";
type UserAuditInsert = Database["public"]["Tables"]["user_audit_log"]["Insert"];


interface UserDetail {
  id: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string | null;
  company_id: string | null;
  password_changed_at: string | null;
  failed_login_count: number;
  locked_until: string | null;
  require_2fa: boolean;
  last_login_at: string | null;
  last_login_ip: string | null;
  is_blocked: boolean;
  blocked_at: string | null;
  blocked_by: string | null;
  block_reason: string | null;
  role: CompanyUserRole | undefined;
  access_company_id: string | null;
  is_multi_company_access: boolean;
  /** Chi comanda in questa azienda: il suo ruolo di admin non si tocca. */
  titolare_user_id: string | null;
  e_il_titolare: boolean;
  /** Ruoli «anche …»: Venditore, Call Center, Operaio quando il principale è un altro */
  additionalRoles: RuoloAggiuntivo[];
  permissions: StaffPermissions | null;
}

// Mobile: dati, permessi e sicurezza (bloccare, sbloccare, reimpostare);
// sessioni, log, disponibilità, calendario e notifiche al computer.
const SCHEDE_MOBILE = new Set<string>(["profile", "permissions", "security"]);
const ETICHETTA_MOBILE: Record<string, string> = { profile: "Dati", permissions: "Permessi", security: "Sicurezza" };

// Prima: Informazioni Utente · Ruoli & Autorizzazioni · Sessioni · Log Attività · Sicurezza…
// Chi cerca «chiudere l'accesso a chi se ne va» deve arrivare a Sicurezza: ora è la terza.
// Gli identificativi (profile, permissions, security…) non cambiano: i rimandi (?tab=permissions) li usano.
const SIDEBAR_TABS = [
  { id: "profile", label: "Dati", icon: User },
  { id: "permissions", label: "Ruolo e permessi", icon: Shield },
  { id: "security", label: "Sicurezza", icon: Lock },
  { id: "sessions", label: "Sessioni", icon: Wifi },
  { id: "activity", label: "Attività", icon: FileText },
  { id: "availability", label: "Disponibilità", icon: Clock },
  { id: "calendar", label: "Calendario", icon: Calendar },
  { id: "notifications", label: "Notifiche", icon: Bell },
] as const;

type TabId = typeof SIDEBAR_TABS[number]["id"];

/**
 * Il messaggio da mostrare quando un cambio di ruolo non riesce. Le regole
 * stanno nel database e rispondono con una frase italiana («È l'ultimo
 * amministratore…»): va mostrata così com'è. Il gestore globale la
 * trasformerebbe in un generico «Non hai i permessi» (codice 42501), per
 * questo le due mutation di ruolo sono `silent` e l'errore lo dice questa.
 */
function messaggioErroreRuolo(e: unknown, t: (testo: string) => string = (testo) => testo): string {
  const msg = (e as { message?: unknown } | null)?.message;
  if (typeof msg === "string" && msg && !sembraErrorePostgresGrezzo(msg) && !isNetworkError(e) && !isTransientTimeoutError(e)) {
    return msg;
  }
  return userErrorMessage(e, t("Non è stato possibile cambiare il ruolo. Riprova."));
}

function writeUserAuditLog(payload: UserAuditInsert) {
  supabase.from("user_audit_log").insert(payload).then(({ error: auditErr }) => {
    if (auditErr) console.error("[audit-log] insert failed:", auditErr.message);
  });
}

export default function SettingsUserDetail() {
  const tr = useT();
  const { userId } = useParams<{ userId: string }>();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { toast } = useToast();
  const { isLoading: authLoading, user: currentUser, isImpersonating, effectiveCompany, refreshAuth } = useAuth();
  const permissions = usePermissions();
  const queryClient = useQueryClient();
  const vediCome = useVediCome();

  // Aprire la scheda: l'amministratore, o chi ha «Modifica» su Persone & Accessi
  // (gestisce i team e le notifiche dei colleghi). Cambiare dati, ruolo, permessi,
  // password e accessi: solo l'amministratore, lo rifiuta il server a chiunque
  // altro. Gli altri guardano, con l'avviso, senza pulsanti che finirebbero in un errore.
  const puoAprireScheda = permissions.isAdmin || permissions.canEditSettingsPeople;
  const puoGestirePersone = permissions.isAdmin;

  // Wait for auth to resolve before checking permissions — prevents "Accesso negato"
  // flash on first render when role is still null (loading state).
  useEffect(() => {
    if (authLoading || permissions.isLoading) return;
    if (!puoAprireScheda) {
      toast({
        title: tr("Pagina riservata"),
        description: tr("Le schede delle persone le apre solo l'amministratore."),
        variant: "destructive",
      });
      // All'elenco delle persone (che chi arriva qui può aprire), non a un'altra pagina che potrebbe negarsi.
      navigate("/azienda/impostazioni/persone", { replace: true });
    }
  }, [authLoading, permissions.isLoading, puoAprireScheda, navigate, toast]);

  const isMobile = useIsMobile();
  // La scheda scelta sta nell'indirizzo (?tab=…): si può mandare il link e ricaricare la pagina.
  const tabParam = searchParams.get("tab");
  const activeTab: TabId = tabParam && SIDEBAR_TABS.some((t) => t.id === tabParam) ? (tabParam as TabId) : "profile";
  const schedaVisibile: TabId = isMobile && !SCHEDE_MOBILE.has(activeTab) ? "profile" : activeTab;

  // Modifiche non salvate nelle schede Dati e Ruolo e permessi: cambiando scheda si smontano e andrebbero perse.
  const [profiloDirty, setProfiloDirty] = useState(false);
  const [permessiDirty, setPermessiDirty] = useState(false);
  const [azioniDirty,setAzioniDirty]=useState(false);
  const confermaUscita = useSettingsDraftGuard(profiloDirty || permessiDirty || azioniDirty);
  const setActiveTab = (id: TabId) => {
    if (id === activeTab) return;
    if (!confermaUscita()) return;
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set("tab", id);
      return next;
    }, { replace: true });
  };

  const accessCompanyId = effectiveCompany?.id;
  const { data: userData, isLoading, isError, isPaused, isFetching, refetch } = useQuery<UserDetail | null>({
    queryKey: [...queryKeys.users.detail(userId), accessCompanyId],
    queryFn: ({ signal }) => withAbortableClientTimeout(async (readSignal) => {
      const [profilo, ruoli, accesso, azienda] = await Promise.all([
        supabase
          .from("profiles")
          .select("id, first_name, last_name, email, phone, company_id, password_changed_at, failed_login_count, locked_until, require_2fa, last_login_at, last_login_ip, is_blocked, blocked_at, blocked_by, block_reason")
          .eq("id", userId!)
          .abortSignal(readSignal)
          .maybeSingle(),
        supabase
          .from("user_roles")
          .select("role")
          .eq("user_id", userId!)
          .abortSignal(readSignal),
        supabase
          .from("multi_company_access")
          .select("access_role, company_id")
          .eq("user_id", userId!)
          .eq("company_id", accessCompanyId!)
          .abortSignal(readSignal)
          .maybeSingle(),
        supabase.from("companies").select("titolare_user_id").eq("id", accessCompanyId!).abortSignal(readSignal).maybeSingle(),
      ]);
      if (profilo.error) throw profilo.error;
      const profile = profilo.data;
      if (!profile) return null;
      const erroreAccessi = ruoli.error ?? accesso.error ?? azienda.error;
      if (erroreAccessi) throw erroreAccessi;
      const multiCompanyAccess = accesso.data;

      const selectedAccessRole = normalizeCompanyAccessRole(multiCompanyAccess?.access_role);
      const isMultiCompanyAccess = !!multiCompanyAccess && profile.company_id !== accessCompanyId;

      // Ruolo principale: prima l'accesso per questa azienda, poi i ruoli
      // dell'utente con la classifica di @/lib/permessi/ruoliUtente — la
      // stessa del database (ruolo_principale_utente). Gli altri fra
      // Venditore, Call Center e Operaio sono «anche …».
      const ruoliUtente = (ruoli.data ?? []).map((r) => r.role as string);
      const effectiveRole: CompanyUserRole | undefined =
        (selectedAccessRole as CompanyUserRole | null) ?? ruoloPrincipale(ruoliUtente);
      const additionalRoles = ruoliAggiuntivi(ruoliUtente, effectiveRole);

      // Chi comanda in questa azienda: il suo ruolo non si tocca, e i ruoli
      // degli altri amministratori li cambia solo lui. Il controllo vero sta
      // nel database (trigger proteggi_titolare_azienda); qui serve per non
      // far arrivare l'utente contro un errore grezzo.
      const titolareId = azienda.data?.titolare_user_id ?? null;

      let permissions: StaffPermissions | null = null;
      // Load staff_permissions for any non-admin role (staff, salesperson, call_center all use it)
      if (effectiveRole && effectiveRole !== "company_admin") {
        const { data: perms, error } = await supabase
          .from("staff_permissions")
          .select("*")
          .eq("user_id", userId!)
          .eq("company_id", accessCompanyId!)
          .abortSignal(readSignal)
          .maybeSingle();
        if (error) throw error;
        if (perms) {
          permissions = perms as unknown as StaffPermissions;
        }
      }

      return {
        ...profile,
        // `last_login_ip` in tabella è di tipo inet: i tipi generati lo danno
        // `unknown` e l'interfaccia qui lo vuole stringa. Lo si restringe una
        // volta sola, sul confine, invece di trascinarsi l'errore.
        last_login_ip: (profile.last_login_ip ?? null) as string | null,
        role: effectiveRole,
        access_company_id: accessCompanyId,
        is_multi_company_access: isMultiCompanyAccess,
        titolare_user_id: titolareId,
        e_il_titolare: !!titolareId && titolareId === userId,
        additionalRoles,
        permissions,
      };
    }, "Caricamento scheda utente", 12_000, signal),
    enabled: !!userId && !!accessCompanyId && !authLoading && !permissions.isLoading && puoAprireScheda,
    meta: { silent: true },
  });

  const { data: telefonoHr } = useQuery({
    queryKey: ["telefono-hr-utente", accessCompanyId, userId],
    enabled: !!userData && userData.company_id === accessCompanyId && !!accessCompanyId && !!userId && puoGestirePersone && !authLoading,
    queryFn: async () => {
      const { data, error } = await supabase.from("hr_profili").select("telefono")
        .eq("company_id", accessCompanyId!).eq("user_id", userId!).maybeSingle();
      if (error) throw error;
      return data?.telefono ?? null;
    },
  });
  // ── Toggle ruolo aggiuntivo (salesperson/call_center secondario) ──
  // Lo fa il database (imposta_ruolo_aggiuntivo): su user_roles scrive solo
  // il super admin, e per gli amministratori delle aziende la spunta non ha
  // mai funzionato (21/09/2026).
  const toggleAdditionalRoleMutation = useMutation({
    meta: { silent: true },
    mutationFn: async ({ role: addRole, add }: { role: RuoloAggiuntivo; add: boolean }) => {
      const companyId = userData?.access_company_id ?? userData?.company_id;
      if (!userId || !companyId) throw new Error(tr("Utente non inizializzato"));
      const { error } = await supabase.rpc("imposta_ruolo_aggiuntivo" as never, {
        p_user_id: userId,
        p_company_id: companyId,
        p_ruolo: addRole,
        p_attivo: add,
        p_impersonato: isImpersonating,
      } as never);
      if (error) throw error;
    },
    onSuccess: async (_, { role: addRole, add }) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.users.detail(userId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.users.companyUsers });
      await invalidaRuoliOperativi(queryClient, userData?.access_company_id ?? userData?.company_id ?? effectiveCompany.id);
      if (userId === currentUser?.id) await refreshAuth();
      const testi = TESTI_RUOLO_AGGIUNTIVO[addRole];
      toast({
        title: add ? tr("Ruolo \"{nome}\" aggiunto", { nome: String(testi.nome ?? "") }) : tr("Ruolo \"{nome}\" rimosso", { nome: String(testi.nome ?? "") }),
        description: add ? testi.cosaFa : testi.tolto,
      });
    },
    onError: (e: unknown) => {
      toast({
        title: tr("Impossibile aggiornare il ruolo aggiuntivo"),
        description: messaggioErroreRuolo(e, tr),
        variant: "destructive",
      });
    },
  });

  const saveProfileMutation = useMutation({
    mutationFn: async (data: { first_name: string; last_name: string; email: string; phone: string | null }) => {
      if (!userId) throw new Error("userId mancante");
      const emailChanged =
        data.email.trim().toLowerCase() !== (userData?.email ?? "").trim().toLowerCase();

      if (emailChanged) {
        // L'email di LOGIN si cambia via edge (auth + profilo + reset alla NUOVA
        // email): aggiornare solo `profiles` desincronizzerebbe l'account (il
        // login resterebbe sull'email vecchia e il reset non arriverebbe).
        const companyId = userData?.access_company_id ?? userData?.company_id;
        if (!companyId) throw new Error("company_id mancante nel profilo utente");
        const { data: res, error: fnErr } = await supabase.functions.invoke("company-access-manage", {
          body: {
            action: "change_email",
            company_id: companyId,
            user_id: userId,
            new_email: data.email.trim().toLowerCase(),
            origin: window.location.origin,
          },
        });
        // Il motivo vero (email già usata, utente di un'altra azienda…) sta nel corpo
        // della risposta: fnErr.message dice solo «non-2xx status code».
        if (fnErr) throw new Error(await edgeErrorMessage(fnErr, "Cambio email non riuscito."));
        if (res?.error) throw new Error(String(res.error));
        // Nome/telefono sul profilo (l'email l'ha già scritta l'edge su auth+profilo).
        const { error } = await supabase
          .from("profiles")
          .update({ first_name: data.first_name, last_name: data.last_name, phone: data.phone })
          .eq("id", userId);
        if (error) throw error;
        return { emailChanged: true, recoveryWarning: (res?.recovery_warning as string | null) ?? null };
      }

      const { error } = await supabase.from("profiles").update(data).eq("id", userId);
      if (error) throw error;
      return { emailChanged: false, recoveryWarning: null as string | null };
    },
    onSuccess: (r) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.users.detail(userId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.users.companyUsers });
      for (const key of ["hr-profili-all","hr-organigramma","employees","wa-rubrica","wa-personale","telefono-hr-utente","staff-users"]) {
        void queryClient.invalidateQueries({queryKey:[key]});
      }
      if (r?.emailChanged) {
        toast({
          title: tr("Email di login aggiornata"),
          description: r.recoveryWarning
            ? tr("Email cambiata, ma l'invio del reset non è riuscito: {recoveryWarning}", { recoveryWarning: String(r.recoveryWarning ?? "") })
            : tr("Inviata un'email di reset password al nuovo indirizzo."),
        });
      } else {
        toast({ title: tr("Profilo aggiornato"), description: tr("I dati dell'utente sono stati salvati.") });
      }
    },
    onError: (e: Error) => {
      toast({
        title: tr("Errore salvataggio profilo"),
        description: messaggioErrorePersone(e, tr("Impossibile salvare il profilo. Riprova tra un attimo.")),
        variant: "destructive",
      });
    },
  });

  // Cambiare l'email di login è un'azione sensibile → conferma esplicita prima.
  const [pendingProfile, setPendingProfile] = useState<
    { first_name: string; last_name: string; email: string; phone: string | null } | null
  >(null);
  const handleProfileSave = (data: { first_name: string; last_name: string; email: string; phone: string | null }) => {
    const emailChanged = data.email.trim().toLowerCase() !== (userData?.email ?? "").trim().toLowerCase();
    if (emailChanged) {
      setPendingProfile(data);
    } else {
      saveProfileMutation.mutate(data);
    }
  };

  const savePermissionsMutation = useMutation({
    mutationFn: async (permissions: StaffPermissions) => {
      if (!userId) throw new Error("userId mancante");
      const companyId = userData?.access_company_id ?? userData?.company_id;
      if (!companyId) {
        throw new Error("company_id mancante nel profilo utente");
      }

      // Filtra alle chiavi note + sincronizza i flag legacy (helper condiviso).
      await salvaPermessiUtente(userId, companyId, permissions);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.users.detail(userId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.users.companyUsers });
      // Audit log (fire-and-forget, but log errors)
      const auditCompanyId = userData?.access_company_id ?? userData?.company_id;
      if (currentUser && auditCompanyId) {
        writeUserAuditLog({
          company_id: auditCompanyId,
          actor_id: currentUser.id,
          target_user_id: userId!,
          action: "permissions_updated",
          details: {},
          is_impersonated: isImpersonating,
        });
      }
      toast({ title: tr("Permessi salvati"), description: tr("I permessi sono stati aggiornati.") });
    },
    onError: (e: Error) => {
      toast({
        title: tr("Errore salvataggio permessi"),
        description: messaggioErrorePersone(e, tr("Errore durante il salvataggio dei permessi. Riprova tra un attimo.")),
        variant: "destructive",
      });
    },
  });

  // Il cambio di ruolo lo fa il database (cambia_ruolo_utente): controlla chi
  // può, applica le regole (titolare, ultimo amministratore, sé stessi),
  // scrive il registro e cambia tutto in una transazione. Prima la scheda
  // scriveva da sé in user_roles, dove solo il super admin può scrivere: per
  // gli amministratori delle aziende il cambio non funzionava mai, e le due
  // chiamate separate potevano lasciare un utente senza ruoli (21/09/2026).
  const changeRoleMutation = useMutation({
    meta: { silent: true },
    mutationFn: async ({ ruolo, permessi }: { ruolo: CompanyUserRole; permessi: StaffPermissions | null }) => {
      if (!userId) throw new Error("userId mancante");
      const companyId = userData?.access_company_id ?? userData?.company_id;
      if (!companyId) throw new Error("company_id mancante nel profilo utente");

      const { error } = await supabase.rpc("cambia_ruolo_utente" as never, {
        p_user_id: userId,
        p_company_id: companyId,
        p_ruolo: ruolo,
        p_impersonato: isImpersonating,
      } as never);
      if (error) throw error;

      // «Conferma con i permessi del ruolo»: si salvano adesso. Prima restavano
      // solo sullo schermo, e la scheda ricaricata col ruolo nuovo li perdeva.
      if (permessi && ruolo !== "company_admin") {
        await salvaPermessiUtente(userId, companyId, permessi);
      }
    },
    onSuccess: async () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.users.detail(userId) });
      queryClient.invalidateQueries({ queryKey: queryKeys.users.companyUsers });
      await invalidaRuoliOperativi(queryClient, userData?.access_company_id ?? userData?.company_id ?? effectiveCompany.id);
      if (userId === currentUser?.id) await refreshAuth();
      toast({ title: tr("Ruolo aggiornato"), description: tr("Il ruolo dell'utente è stato modificato.") });
    },
    onError: (e: unknown) => {
      toast({
        title: tr("Impossibile cambiare il ruolo"),
        description: messaggioErroreRuolo(e, tr),
        variant: "destructive",
      });
    },
  });

  if (authLoading || permissions.isLoading || isLoading) {
    return (
      <div className="space-y-5" role="status" aria-label={tr("Caricamento scheda utente")}>
        <div className="flex items-center gap-4">
          <Skeleton className="h-14 w-14 shrink-0 rounded-full" />
          <div className="space-y-2">
            <Skeleton className="h-6 w-44" />
            <Skeleton className="h-4 w-56" />
          </div>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-48 w-full rounded-xl" />
          <Skeleton className="h-48 w-full rounded-xl" />
        </div>
      </div>
    );
  }

  if (!puoAprireScheda) return null;

  const avvisoLettura = (isError || isPaused) && (
    <Alert role="alert">
      <AlertDescription className="flex flex-wrap items-center gap-2">
        {isPaused ? tr("Connessione assente. La scheda si aggiornerà al ripristino della rete.") : userData
          ? tr("Aggiornamento della scheda non riuscito. Sono visibili gli ultimi dati caricati.")
          : tr("Impossibile caricare la scheda utente.")}
        <Button size="sm" variant="outline" disabled={isFetching || isPaused} onClick={() => void refetch()}>{tr("Riprova")}</Button>
      </AlertDescription>
    </Alert>
  );

  if (!userData) {
    return (
      <div className="text-center py-12">
        {avvisoLettura || <p className="text-muted-foreground">{accessCompanyId ? tr("Utente non trovato.") : tr("Seleziona un’azienda per aprire la scheda utente.")}</p>}
        <Button variant="outline" className="mt-4" onClick={() => navigate("/azienda/impostazioni/persone")}>
          {tr("Torna all'elenco")}
        </Button>
      </div>
    );
  }

  const contenuto = (
    <>
      {avvisoLettura}
      <div className="flex items-center gap-3 max-md:gap-1.5">
        <Button
          variant="ghost" size="icon" className="max-md:-ml-2 max-md:h-8 max-md:w-8"
          onClick={() => { if (confermaUscita()) navigate("/azienda/impostazioni/persone?tab=utenti"); }}
          aria-label={tr("Torna all'elenco delle persone")}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        </Button>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="truncate text-lg font-semibold max-md:text-base">{userData.first_name} {userData.last_name}</h2>
            {userData.e_il_titolare && (
              <Badge variant="secondary" className="gap-1 text-xs">
                <ShieldCheck className="h-3 w-3" /> {tr("Titolare")}
              </Badge>
            )}
            {userData.is_blocked && (
              <Badge variant="destructive" className="gap-1 text-xs">
                <ShieldOff className="h-3 w-3" /> {tr("Bloccato")}
              </Badge>
            )}
          </div>
          <p className="truncate text-sm text-muted-foreground max-md:text-xs">{userData.email}</p>
        </div>
        {vediCome.puoVedere({ id: userData.id, effectiveRole: userData.role, is_blocked: userData.is_blocked }) && (
          <Button variant="outline" size="sm" className="ml-auto shrink-0" onClick={() => {
            if (confermaUscita()) vediCome.apri({ id: userData.id, nome: `${userData.first_name ?? ""} ${userData.last_name ?? ""}`.trim(), ruolo: userData.role });
          }}>
            <Eye className="mr-1.5 h-4 w-4" aria-hidden="true" />{tr("Vedi come")}
          </Button>
        )}
        {vediCome.finestre}
      </div>

      {!puoGestirePersone && (
        <Alert>
          <AlertDescription>
            {tr("Stai guardando. I dati, il ruolo, i permessi e gli accessi di questa persona li cambia solo l'amministratore.")}
          </AlertDescription>
        </Alert>
      )}

      {userData.e_il_titolare && (
        <div className="flex items-start gap-3 rounded-lg border bg-muted/40 p-3 text-sm">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
          <div>
            <p className="font-medium max-md:text-xs">{tr("È il titolare dell'azienda")}<span className="md:hidden">{tr(": il ruolo di amministratore non si toglie.")}</span></p>
            <p className="mt-0.5 text-xs text-muted-foreground max-md:hidden">
              {tr("Il suo ruolo di Amministratore non si può togliere, nemmeno da un altro amministratore: serve prima indicare un altro titolare. Ed è l'unico che può cambiare il ruolo agli altri amministratori.")}
            </p>
          </div>
        </div>
      )}

      {/* Area Campo banner */}
      {(userData.role === "employee" || userData.role === "subcontractor") && (
        <div className="flex items-start gap-3 p-3 bg-orange-50 border border-orange-200 rounded-lg text-sm text-orange-900 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-200">
          <HardHat className="h-4 w-4 shrink-0 mt-0.5 text-orange-600" />
          <div>
            <p className="font-medium max-md:text-xs">{tr("Utente Area Campo")}<span className="md:hidden">{tr(": entra da lavori.ediliziaincloud.com.")}</span></p>
            <p className=" text-xs mt-0.5 max-md:hidden">
              {tr("Questo utente accede tramite")}{" "}
              <a href="https://lavori.ediliziaincloud.com" target="_blank" rel="noreferrer" className="underline font-medium">
                lavori.ediliziaincloud.com
              </a>
              {" "}{tr("— non dal portale principale.")}
            </p>
          </div>
        </div>
      )}

      {/* Mobile: tre schede su tutta la larghezza (erano otto in una fila che
          scorreva di lato). */}
      <div className="md:hidden grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
        {SIDEBAR_TABS.filter((tab) => SCHEDE_MOBILE.has(tab.id)).map((tab) => {
          const isActive = schedaVisibile === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "tap-compact rounded-md px-2 py-1.5 text-xs font-medium transition-colors",
                isActive ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {tr(ETICHETTA_MOBILE[tab.id])}
            </button>
          );
        })}
      </div>

      <div className="min-w-0">
        <div className="min-w-0">
          {schedaVisibile === "profile" && (
            <UserProfileTab
              key={`profile-${userData.id}-${userData.role}`}
              user={userData}
              telefonoHr={userData.company_id === accessCompanyId ? telefonoHr : null}
              role={userData.role}
              isBlocked={userData.is_blocked}
              onSave={handleProfileSave}
              isLoading={saveProfileMutation.isPending}
              readOnly={!puoGestirePersone}
              onDirtyChange={setProfiloDirty}
            />
          )}
          {schedaVisibile === "permissions" && (
            <div className="space-y-4">
            {/* Chi toglie i permessi a chi se ne va cerca qui come chiuderle l'accesso.
                Mobile: sta solo in «Sicurezza», niente doppione tra le schede. */}
            {!isMobile && <BloccoAccessoCard
              userId={userId!}
              isBlocked={userData.is_blocked}
              blockedAt={userData.blocked_at}
              blockReason={userData.block_reason}
              puoBloccare={puoGestirePersone && userId !== currentUser?.id && userData.role !== "company_admin"}
            />}
            <UserRolesPermissionsTab
              roleOnly
              externalDirty={azioniDirty}
              key={`perms-${userData.id}-${userData.role}-${userData.additionalRoles.join(",")}`}
              user={{
                ...userData,
                role: userData.role,
                additionalRoles: userData.additionalRoles,
              }}
              onSave={(perms) => savePermissionsMutation.mutate(perms)}
              onChangeRole={(ruolo, permessi) => changeRoleMutation.mutate({ ruolo, permessi })}
              // I ruoli aggiuntivi valgono per la persona, non per un'azienda: a
              // chi entra qui con l'accesso multi-azienda li cambia solo la
              // piattaforma (il database lo impone comunque).
              onToggleAdditionalRole={
                userData.is_multi_company_access && !isImpersonating
                  ? undefined
                  : (role, add) => toggleAdditionalRoleMutation.mutate({ role, add })
              }
              isLoading={savePermissionsMutation.isPending}
              isChangingRole={
                changeRoleMutation.isPending || toggleAdditionalRoleMutation.isPending
              }
              isCurrentUser={userId === currentUser?.id}
              readOnly={!puoGestirePersone}
              onDirtyChange={setPermessiDirty}
            />
            <AuthorizationWorkspace companyId={userData.access_company_id??userData.company_id!} userId={userData.id} userName={[userData.first_name,userData.last_name].filter(Boolean).join(' ')} role={userData.role} readOnly={!puoGestirePersone} onDirtyChange={setAzioniDirty} onOpenPerson={id=>{if(confermaUscita())navigate(`/azienda/impostazioni/utenti/${id}?tab=permissions`);}} commercial={<CommercialAccessWorkspace subjectId={userData.id} showOperationalReviews={false}/>}/>
            </div>
          )}
          {schedaVisibile === "sessions" && <UserSessionsTab userId={userId!} puoChiudere={puoGestirePersone} />}
          {schedaVisibile === "activity" && <UserActivityLogTab userId={userId!} />}
          {schedaVisibile === "security" && (
            <UserSecurityTab
              userId={userId!}
              user={{
                require_2fa: userData.require_2fa,
                password_changed_at: userData.password_changed_at,
                failed_login_count: userData.failed_login_count,
                locked_until: userData.locked_until,
                last_login_at: userData.last_login_at,
                last_login_ip: userData.last_login_ip,
                is_blocked: userData.is_blocked,
                blocked_at: userData.blocked_at,
                block_reason: userData.block_reason,
              }}
              isAdmin={puoGestirePersone}
              isCurrentUser={userId === currentUser?.id}
              isTargetAdmin={userData.role === "company_admin"}
            />
          )}
          {schedaVisibile === "availability" && <UserAvailabilityTab />}
          {schedaVisibile === "calendar" && <UserCalendarTab />}
          {schedaVisibile === "notifications" && <UserNotificationsTab />}
        </div>
      </div>

      <AlertDialog open={!!pendingProfile} onOpenChange={(open) => !open && setPendingProfile(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Cambiare l'email di login?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingProfile && (
                <>
                  {tr("L'indirizzo di accesso di")}{" "}
                  <strong>{pendingProfile.first_name} {pendingProfile.last_name}</strong> {tr("diventerà")}{" "}
                  <strong>{pendingProfile.email.trim().toLowerCase()}</strong>
                  {userData?.email ? <> {tr("(da")} <em>{userData.email}</em>)</> : null}{tr(". Invieremo un'email di reset password al nuovo indirizzo: l'utente dovrà usarla per impostare la password e accedere.")}
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (pendingProfile) {
                  saveProfileMutation.mutate(pendingProfile);
                  setPendingProfile(null);
                }
              }}
            >
              {tr("Cambia email e invia reset")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );

  if (isMobile) return <div className="space-y-3">{contenuto}</div>;
  return (
    <Tabs value={activeTab} onValueChange={(id) => setActiveTab(id as TabId)} className="space-y-3">
      <BarraConComandi schede={{
        label: tr("Schede della persona"),
        voci: SIDEBAR_TABS.map((tab) => ({ id: tab.id, label: tr(tab.label) })),
        scelta: activeTab,
        onCambia: (id) => setActiveTab(id as TabId),
      }}>
        {contenuto}
      </BarraConComandi>
    </Tabs>
  );
}
