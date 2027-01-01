/**
 * MioProfilo — Pagina unica "Il mio profilo" nelle impostazioni
 * Include: Dati personali, Sicurezza, Calendari, Email e (fuori dall'ufficio) Notifiche
 * Accessibile a TUTTI i ruoli
 *
 * La usano anche il campo (operai e subappaltatori: /campo/impostazioni) e il team della piattaforma
 * (/admin/impostazioni/mio-profilo): ogni modifica va provata nei tre posti.
 */
import { useState, useRef, useEffect, useMemo } from "react";
import { useLocation, useNavigate, useSearchParams, Link } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { motivoPasswordRifiutata } from "@/lib/auth/cambioPassword";
import { MessaggioPerUtente, motivoDelRifiuto } from "@/lib/impostazioni/erroriPerUtente";
import { usePermissions } from "@/hooks/usePermissions";
import { EMAIL_PRIVACY } from "@/lib/impostazioni/contattiEdiliziaInCloud";
import { logger } from "@/utils/logger";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { format } from "date-fns";
import {
  Camera, User, Loader2, Mail, Lock, Eye, EyeOff,
  Shield, Check, X, CalendarDays, RefreshCw, Bell, Languages,
} from "lucide-react";
import GoogleCalendarSyncPrefsDialog from "@/components/settings/GoogleCalendarSyncPrefsDialog";
import OutlookCalendarConnectionTab from "@/components/settings/OutlookCalendarConnectionTab";
import AppleCalendarConnectionTab from "@/components/settings/AppleCalendarConnectionTab";
import { AvvisoDaSistemare, EtichettaStato, SchedaCollegamento } from "@/components/settings/SchedaCollegamento";
import { CalendarBrand } from "@/components/integrations/CalendarBrand";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SceltaLinguaCampo } from "@/components/campo/SceltaLinguaCampo";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { EmailOAuthConnectionsCard } from "@/components/integrations/EmailOAuthConnectionsCard";
import { TwoFactorSetup } from "@/components/auth/TwoFactorSetup";
import { useIsMobile } from "@/hooks/use-mobile";
import { useSettingsDraftGuard } from "@/hooks/useSettingsDraftGuard";
import { CompanySecuritySettings } from "@/components/settings/CompanySecuritySettings";
import { BarraImpostazioni, SalvaImpostazioni } from "@/components/impostazioni/BarraImpostazioni";
import { AvvisiPerEvento } from "@/components/notifications/AvvisiPerEvento";
import { useUserCalendarPrefs } from "@/hooks/useUserCalendarPrefs";
import { useCalendariDiCasella } from "@/hooks/useCalendariEsterni";
import { direzioneDaModo, etichettaDirezione, type DirezioneSync } from "@/lib/calendar/direzioneSync";
import { testoGrezzoErrore } from "@/lib/messaggioErrore";
// v8.6.36 — MySurveysTab rimosso dal profilo (non era semantica corretta:
// è una LISTA OPERATIVA di sopralluoghi assegnati, non un'impostazione
// personale). Il componente, mai più usato, è uscito dal codice il 25/09/2026:
// se serve per un widget, è nella storia git (components/sopralluoghi/MySurveysTab).

// ── Role labels ──
const ROLE_LABELS: Record<string, string> = {
  super_admin: "Super Admin", company_admin: "Admin Azienda",
  company_staff: "Staff", customer: "Cliente", employee: "Dipendente",
  subcontractor: "Subappaltatore", salesperson: "Venditore",
  call_center: "Call Center", referrer: "Segnalatore",
};

type ProfileTab = "profilo" | "sicurezza" | "calendari" | "email" | "notifiche" | "lingua";
const PROFILE_TABS: ProfileTab[] = ["profilo", "sicurezza", "calendari", "email", "notifiche", "lingua"];

function isProfileTab(tab: string | null): tab is ProfileTab {
  return PROFILE_TABS.includes(tab as ProfileTab);
}

export default function MioProfilo({ schedeInTestata }: { /** Le schede le disegna la pagina sopra (area superadmin): qui restano solo i contenuti. */ schedeInTestata?: boolean } = {}) {
  const t = useT();
  // La pagina «Sicurezza & Privacy» non è aperta a tutti: chi non la vede continua a scrivere.
  const puoAprirePrivacy = !!usePermissions().canViewSettingsSecurity && !schedeInTestata;
  const { user, role, refreshAuth, effectiveCompany, profile: authProfile } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const companyId = effectiveCompany?.id;
  const canManageCompanySecurity = role === "company_admin" || role === "super_admin";
  const tabParam = searchParams.get("tab");
  // Mobile: collegare calendari e caselle email è una configurazione da
  // computer (25/09/2026); un indirizzo che punta lì apre il profilo.
  const isMobile = useIsMobile();
  const schedaSoloDesktop = tabParam === "calendari" || tabParam === "email";
  // Gli avvisi si regolano in un posto solo. Nell'ufficio è la pagina Impostazioni → Notifiche, a qualunque
  // larghezza (prima il profilo ne aveva una copia con ventitré interruttori, quindici dei quali non facevano
  // niente): la scheda qui non c'è e un vecchio indirizzo `?tab=notifiche` rimanda lì. Nel campo (operai e
  // subappaltatori, /campo/impostazioni) e nel team della piattaforma (/admin) non c'è una pagina Notifiche:
  // la scheda resta, con lo stesso componente della pagina.
  const { pathname } = useLocation();
  const inUfficio = pathname.startsWith("/azienda");
  const nelCampo = pathname.startsWith("/campo");
  const schedaNotifiche = !inUfficio;
  // Nell'ufficio, da tablet e computer: schede, stato e «Salva» nella barra di tutte le Impostazioni, la foto in un riquadro.
  const conBarra = inUfficio && !isMobile;
  const notificheAltrove = inUfficio && tabParam === "notifiche";
  const navigate = useNavigate();
  useEffect(() => {
    if (notificheAltrove) navigate("/azienda/impostazioni/notifiche", { replace: true });
  }, [notificheAltrove, navigate]);
  const activeTab: ProfileTab =
    isProfileTab(tabParam) && !(isMobile && schedaSoloDesktop) && !notificheAltrove && (schedaNotifiche || tabParam !== "notifiche") 
      ? tabParam
      : "profilo";
  const handleTabChange = (tab: string) => {
    const next = new URLSearchParams(searchParams);
    next.set("tab", tab);
    setSearchParams(next, { replace: true });
  };
  // v8.6.36 — surveysEnabled rimosso (la tab Sopralluoghi non era nel posto giusto).

  // ── Profile data ──
  const { data: profile, isLoading } = useQuery({
    queryKey: ["my-profile", user?.id],
    enabled: !!user?.id,
    initialData: authProfile ? {
      first_name: authProfile.first_name ?? "",
      last_name: authProfile.last_name ?? "",
      avatar_url: authProfile.avatar_url,
      phone: authProfile.phone,
      email: authProfile.email,
      created_at: authProfile.created_at,
      last_login_at: authProfile.last_login_at,
    } : undefined,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("profiles")
        .select("first_name, last_name, avatar_url, phone, email, created_at, last_login_at")
        .eq("id", user!.id).single();
      if (error) throw error;
      return data;
    },
  });

  type ProfileDraft = { userId: string; first_name?: string; last_name?: string; phone?: string };
  const [draft, setDraft] = useState<ProfileDraft | null>(null);
  const edits = draft && draft.userId === user?.id ? draft : null;
  const firstName = edits?.first_name ?? profile?.first_name ?? "";
  const lastName = edits?.last_name ?? profile?.last_name ?? "";
  const phone = edits?.phone ?? profile?.phone ?? "";
  const editProfile = (field: "first_name" | "last_name" | "phone", value: string) => {
    if (user) setDraft(previous => ({
      ...(previous?.userId === user.id ? previous : {}),
      userId: user.id, [field]: value,
    }));
  };

  // v8.6.36 — Dirty-state: il bottone "Salva Modifiche" è abilitato solo
  // se l'utente ha effettivamente cambiato qualcosa rispetto al DB.
  // Evita salvataggi inutili e dà feedback visivo immediato.
  const profileDirty = !!profile && (
    firstName !== (profile.first_name ?? "") ||
    lastName !== (profile.last_name ?? "") ||
    phone !== (profile.phone ?? "")
  );

  // ── Avatar ──
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  const handleAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user?.id) return;
    if (!file.type.startsWith("image/")) { toast.error(t("Carica un file immagine valido")); return; }
    if (file.size > 2 * 1024 * 1024) { toast.error(t("La foto può pesare al massimo 2 MB.")); return; }
    const reader = new FileReader();
    reader.onload = (ev) => setAvatarPreview(ev.target?.result as string);
    reader.readAsDataURL(file);
    setIsUploading(true);
    try {
      const ext = file.name.split(".").pop() ?? "jpg";
      const path = `users/${user.id}.${ext}`;
      const { error: uploadError } = await supabase.storage.from("avatars").upload(path, file, { upsert: true });
      if (uploadError) throw uploadError;
      const { data: { publicUrl } } = supabase.storage.from("avatars").getPublicUrl(path);
      const urlWithCache = `${publicUrl}?t=${Date.now()}`;
      const { error: erroreProfilo } = await supabase.from("profiles").update({ avatar_url: urlWithCache }).eq("id", user.id);
      if (erroreProfilo) throw erroreProfilo;
      queryClient.invalidateQueries({ queryKey: ["my-profile"] });
      queryClient.invalidateQueries({ queryKey: ["chat-profiles"] });
      refreshAuth();
      toast.success(t("Foto aggiornata!"));
    } catch (err: unknown) {
      toast.error(t("Foto non caricata"), { description: motivoDelRifiuto(err, t("Riprova tra qualche secondo.")) });
      setAvatarPreview(null);
    } finally { setIsUploading(false); }
  };

  // v8.6.39 H2 — removeAvatar con try/catch + loading state per evitare
  // toast success "Foto rimossa" anche quando il DB update fallisce
  // (RLS, rete, ecc.) → prima si vedeva ack false-positive.
  const [isRemovingAvatar, setIsRemovingAvatar] = useState(false);
  const removeAvatar = async () => {
    if (!user?.id || isRemovingAvatar) return;
    setIsRemovingAvatar(true);
    try {
      const { error } = await supabase.from("profiles").update({ avatar_url: null }).eq("id", user.id);
      if (error) throw error;
      setAvatarPreview(null);
      queryClient.invalidateQueries({ queryKey: ["my-profile"] });
      refreshAuth();
      toast.success(t("Foto rimossa"));
    } catch (err: unknown) {
      toast.error(t("Impossibile rimuovere la foto"), { description: motivoDelRifiuto(err, t("Riprova tra qualche secondo.")) });
    } finally {
      setIsRemovingAvatar(false);
    }
  };

  // ── Save profile ──
  const updateProfile = useMutation({
    mutationFn: async () => {
      if (!firstName.trim() || !lastName.trim()) throw new MessaggioPerUtente(t("Scrivi nome e cognome."));
      const owner = user!.id;
      const values = { first_name: firstName.trim(), last_name: lastName.trim(), phone: phone.trim() || null };
      const { error } = await supabase.from("profiles").update(values).eq("id", owner);
      if (error) throw error;
      return { owner, values, submitted: edits };
    },
    onSuccess: ({ owner, values, submitted }) => {
      queryClient.setQueryData<typeof profile>(["my-profile", owner], current => current ? { ...current, ...values } : current);
      setDraft(current => current === submitted ? null : current);
      queryClient.invalidateQueries({ queryKey: ["my-profile"] });
      queryClient.invalidateQueries({ queryKey: ["chat-profiles"] });
      refreshAuth();
      toast.success(t("Profilo salvato"));
    },
    onError: (err: unknown) => toast.error(t("Profilo non salvato"), { description: motivoDelRifiuto(err, t("Riprova tra qualche secondo.")) }),
  });
  // Nome, cognome e telefono scritti e non salvati: chi esce o ricarica deve poterci ripensare.
  useSettingsDraftGuard(profileDirty || updateProfile.isPending);

  // ── Password ──
  const [newPw, setNewPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [changingPw, setChangingPw] = useState(false);

  // v8.6.39 M5 — Calcolo strength score riutilizzabile (display + guard submit).
  // Prima score era inline dentro il JSX, e il bottone disabled controllava solo
  // length >= 8 — una password "aaaaaaaa" (8x 'a') passava i guard pur essendo
  // score=1 (solo lunghezza). Ora il bottone richiede score >= 2.
  const pwStrength = useMemo(() => {
    let score = 0;
    if (newPw.length >= 8) score++;
    if (newPw.length >= 12) score++;
    if (/[A-Z]/.test(newPw) && /[a-z]/.test(newPw)) score++;
    if (/\d/.test(newPw)) score++;
    if (/[^A-Za-z0-9]/.test(newPw)) score++;
    return score;
  }, [newPw]);

  const handleChangePassword = async () => {
    if (newPw.length < 8) { toast.error(t("La password deve avere almeno 8 caratteri.")); return; }
    if (newPw !== confirmPw) { toast.error(t("Le due password non coincidono.")); return; }
    setChangingPw(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPw });
      if (error) throw error;
      // Scelta da lui: se aveva una password provvisoria, non va più cambiata.
      const { error: erroreObbligo } = await supabase.rpc("staff_update_own_password_flag", { _must_change: false });
      if (erroreObbligo) logger.error("[password] obbligo di cambio non tolto:", erroreObbligo);
      setNewPw(""); setConfirmPw("");
      toast.success(t("Password aggiornata"));
    } catch (err: any) {
      toast.error(motivoPasswordRifiutata(err), { duration: 10000 });
    } finally { setChangingPw(false); }
  };

  // ── Calendar connections ──
  const { data: googleConn, isLoading: googleCaricamento, isError: googleNonLetto, refetch: rileggiGoogle } = useQuery({
    queryKey: ["google-calendar-connection", companyId, user?.id],
    enabled: !!companyId && !!user?.id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("google_calendar_connections").select("id, company_id, user_id, google_account_email, google_sub, token_expires_at, status, last_sync_at, last_error, created_at, updated_at, webhook_channel_id, webhook_resource_id, webhook_expiry_at, last_webhook_processed_at, last_sync_source")
        .eq("company_id", companyId!).eq("user_id", user!.id).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const { data: googleSettings } = useQuery({
    queryKey: ["google-calendar-settings", companyId, user?.id],
    enabled: !!companyId && !!user?.id,
    queryFn: async () => {
      const { data } = await supabase
        .from("google_calendar_settings").select("*")
        .eq("company_id", companyId!).eq("user_id", user!.id).maybeSingle();
      return data;
    },
  });

  // Direzione della sincronizzazione: comanda la riga di preferenze utente,
  // il vecchio sync_mode vale solo per chi non ne ha ancora una.
  const { data: calPrefs } = useUserCalendarPrefs(user?.id, companyId);
  // `calPrefs` torna i valori di default anche quando la riga non esiste: senza
  // guardare l'id si direbbe "Bidirezionale" a chi non ha mai scelto niente.
  const direzioneCalendario: DirezioneSync = calPrefs?.id
    ? (calPrefs.sync_direction as DirezioneSync)
    : direzioneDaModo((googleSettings as { sync_mode?: string } | null | undefined)?.sync_mode);

  // Il nome vero del calendario scelto: la scheda mostrava l'id grezzo
  // ("primary"), che non dice a nessuno dove finiscono gli appuntamenti.
  const casellaGoogle = googleConn?.id && googleConn.status === "connected"
    ? { provider: "google" as const, connectionId: googleConn.id, email: googleConn.google_account_email ?? "Account Google", status: googleConn.status }
    : null;
  const { data: calendariGoogle = [] } = useCalendariDiCasella(casellaGoogle);
  const idCalendarioScelto = (googleSettings as { primary_calendar_id?: string | null } | null | undefined)?.primary_calendar_id;
  const nomeCalendarioScelto =
    calendariGoogle.find((c) => c.id === idCalendarioScelto)?.nome ||
    (!idCalendarioScelto || idCalendarioScelto === "primary" ? t("Principale") : idCalendarioScelto);

  const [connectingGoogle, setConnectingGoogle] = useState(false);
  const [privateGoogle, setPrivateGoogle] = useState(false);
  const [scollegaGoogle, setScollegaGoogle] = useState(false);
  const connectGoogle = async () => {
    if (!companyId || !user?.id) return;
    setConnectingGoogle(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await supabase.functions.invoke("google-calendar-auth", {
        body: { action: "start", companyId, busyOnly: privateGoogle },
        headers: { Authorization: `Bearer ${session?.access_token}` },
      });
      if (res.error) throw new Error(res.error.message);
      if (res.data?.url) {
        const popup = window.open(res.data.url, "google-cal-auth", "width=500,height=700,left=400,top=100");
        // v8.6.39 H3 — Early return se popup bloccato dal browser
        if (!popup) {
          toast.error(t("Popup bloccato"), {
            description: t("Abilita i popup per questo sito nelle impostazioni del browser e riprova."),
          });
          setConnectingGoogle(false);
          return;
        }
        const pollInterval = setInterval(() => {
          if (popup.closed) {
            clearInterval(pollInterval);
            setConnectingGoogle(false);
            queryClient.invalidateQueries({ queryKey: ["google-calendar-connection"] });
          }
        }, 1000);
        setTimeout(() => { clearInterval(pollInterval); setConnectingGoogle(false); }, 300_000);
      }
    } catch (err: unknown) {
      toast.error(t("Collegamento con Google non riuscito"), { description: motivoDelRifiuto(err, t("Riprova tra qualche secondo.")) });
      setConnectingGoogle(false);
    }
  };

  // 2026-05-26 (audit fix P0): listener postMessage per esito OAuth Google
  // Calendar. Prima il polling rilevava solo popup.closed, senza distinguere
  // tra successo, errore, annullamento → utente non sapeva se aveva
  // funzionato. Ora mostra toast esplicito + invalidate query.
  useEffect(() => {
    const trustedOrigins = [window.location.origin, "https://app.ediliziaincloud.com"];
    const handler = (event: MessageEvent) => {
      if (!trustedOrigins.includes(event.origin)) return;
      if (event.data?.type !== "GOOGLE_OAUTH_RESULT") return;
      if (event.data.status === "success") {
        toast.success(t("Google Calendar collegato"), {
          description: t("Sto importando i tuoi appuntamenti delle prossime 4 settimane…"),
        });
        queryClient.invalidateQueries({ queryKey: ["google-calendar-connection"] });
        queryClient.invalidateQueries({ queryKey: ["google-calendar-settings"] });
      } else {
        toast.error(t("Collegamento non completato"), {
          description: event.data.error || t("Riprova dalle impostazioni."),
        });
      }
      setConnectingGoogle(false);
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, [queryClient, t]);

  // Passa dalla stessa funzione della scheda Impostazioni → Calendari: revoca
  // il token su Google, toglie canale push, slot occupati ed eventi mappati e
  // sgancia il calendario personale. Prima qui si cancellavano solo due righe
  // (errori ignorati): Google continuava a mandare notifiche e il calendario
  // restava agganciato a una connessione che non c'era più.
  const disconnectGoogle = async () => {
    if (!companyId || !user?.id) return;
    const res = await supabase.functions.invoke("google-calendar-auth", {
      body: { action: "disconnect", companyId },
    });
    if (res.error) {
      toast.error(t("Scollegamento non riuscito"), { description: motivoDelRifiuto(res.error, t("Riprova tra qualche secondo.")) });
      return;
    }
    queryClient.invalidateQueries({ queryKey: ["google-calendar-connection"] });
    queryClient.invalidateQueries({ queryKey: ["google-calendar-settings"] });
    toast.success(t("Google Calendar scollegato"));
  };

  const [syncing, setSyncing] = useState(false);
  // Finestra delle preferenze del calendario (verso degli appuntamenti, importazione degli eventi di Google).
  const [syncPrefsOpen, setSyncPrefsOpen] = useState(false);
  const updateGoogleSettings = useMutation({
    // La direzione vive nelle preferenze utente (e' quella che legge la sync);
    // su google_calendar_settings resta il riflesso a due valori, che le schede
    // continuano a mostrare. Prima si salvava solo il riflesso, e la direzione
    // scelta nella scheda utente non contava nulla.
    mutationFn: async (updates: Record<string, unknown>) => {
      if (!effectiveCompany?.id || !user?.id) throw new MessaggioPerUtente(t("Non trovo l'azienda attiva: ricarica la pagina."));
      const { sync_direction: direzione, ...settings } = updates as { sync_direction?: DirezioneSync };
      const { error } = await supabase
        .from("google_calendar_settings")
        .update(settings)
        .eq("company_id", effectiveCompany.id)
        .eq("user_id", user.id).select("user_id").single();
      if (error) throw new Error(error.message);
      if ("event_privacy" in settings) {
        for (const key of ["marketing-appointments","gcal-busy-slots","unified-calendar-busy-slots","calendar-origins","google-calendar-settings","team-calendars"])
          void queryClient.invalidateQueries({queryKey:[key]});
      }
      if (direzione) {
        const { error: prefErr } = await supabase
          .from("user_calendar_preferences")
          .upsert(
            { user_id: user.id, company_id: effectiveCompany.id, sync_direction: direzione, updated_at: new Date().toISOString() } as never,
            { onConflict: "user_id" },
          );
        if (prefErr) throw new Error(prefErr.message);
      }
    },
    onSuccess: () => {
      toast.success(t("Preferenze calendario aggiornate"));
      queryClient.invalidateQueries({ queryKey: ["google-calendar-settings"] });
      void queryClient.invalidateQueries({ queryKey: ["team-calendars"] });
      queryClient.invalidateQueries({ queryKey: ["user-calendar-prefs", user?.id] });
    },
    onError: (e: unknown) => toast.error(t("Preferenze non salvate"), { description: motivoDelRifiuto(e, t("Riprova tra qualche secondo.")) }),
  });
  // 2026-05-26 (audit fix P1): handling errori migliorato. Prima il catch
  // mostrava `err.message` anche se undefined → "Errore" generico senza
  // dettaglio. Ora controllo esplicito su res.error + invalidate query
  // così la UI mostra subito i nuovi busy slots.
  const syncGoogle = async () => {
    if (!companyId || !user?.id) return;
    setSyncing(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await supabase.functions.invoke("google-calendar-sync", {
        body: { action: "full-sync", companyId },
        headers: { Authorization: `Bearer ${session?.access_token}` },
      });
      if (res.error) throw new Error(res.error.message || "Aggiornamento non riuscito");
      const result = res.data as { synced?: number; skipped?: number } | null;
      const synced = result?.synced ?? 0;
      toast.success(t("Calendario aggiornato"), {
        description: synced > 0
          ? t("{n} appuntamenti dal tuo Google Calendar importati.", { n: synced })
          : t("Nessun nuovo appuntamento trovato nelle prossime 4 settimane."),
      });
      queryClient.invalidateQueries({ queryKey: ["google-calendar-connection"] });
      queryClient.invalidateQueries({ queryKey: ["gcal-busy-slots"] });
    } catch (err: unknown) {
      const msg = testoGrezzoErrore(err);
      toast.error(t("Calendario non aggiornato"), {
        description: msg.includes("token") || msg.includes("auth")
          ? t("Sembra che il collegamento sia scaduto. Scollega e ricollega Google Calendar.")
          : motivoDelRifiuto(err, t("Riprova tra qualche secondo.")),
      });
    } finally { setSyncing(false); }
  };

  const avatarUrl = avatarPreview ?? profile?.avatar_url ?? null;
  const initials = `${firstName[0] ?? ""}${lastName[0] ?? ""}`.toUpperCase();

  if (isLoading) {
    return (
      <div className="space-y-5">
        <div className="flex items-center gap-4">
          <Skeleton className="h-16 w-16 shrink-0 rounded-full" />
          <div className="space-y-2">
            <Skeleton className="h-6 w-44" />
            <Skeleton className="h-4 w-56" />
          </div>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-56 w-full rounded-xl" />
          <Skeleton className="h-56 w-full rounded-xl" />
        </div>
      </div>
    );
  }

  const chiSei = (
    <div className={conBarra ? "flex items-center gap-4" : "flex items-center gap-4 mb-6 sm:gap-5 max-sm:mb-3 max-sm:gap-3"}>
      <div className="relative group">
        <Avatar className="h-20 w-20 ring-4 ring-primary/10 max-sm:h-14 max-sm:w-14 max-sm:ring-2">
          <AvatarImage src={avatarUrl ?? undefined} />
          <AvatarFallback className="text-2xl bg-primary/10 text-primary font-bold">
            {initials || <User className="h-8 w-8" />}
          </AvatarFallback>
        </Avatar>
        {/* Il cerchietto resta piccolo; l'area di tocco la allarga il ::after fino a 44 px. */}
        <button
          type="button"
          aria-label={t("Cambia foto")}
          onClick={() => fileInputRef.current?.click()}
          disabled={isUploading}
          className="tap-compact absolute -bottom-1 -right-1 h-7 w-7 rounded-full bg-primary text-white flex items-center justify-center shadow-lg hover:bg-primary/90 transition-colors after:absolute after:-inset-2 after:content-[''] max-sm:h-6 max-sm:w-6 max-sm:after:-inset-2.5"
        >
          {isUploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Camera className="h-3.5 w-3.5" />}
        </button>
        {isUploading && (
          <div className="absolute inset-0 flex items-center justify-center rounded-full bg-background/80">
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
          </div>
        )}
      </div>
      <div className="min-w-0">
        <h2 className="break-words text-lg font-semibold max-sm:text-base max-sm:leading-tight">{profile?.first_name} {profile?.last_name}</h2>
        <p className="break-all text-sm text-muted-foreground max-sm:text-xs">{user?.email}</p>
        <div className="flex items-center gap-2 mt-1">
          <Badge variant="secondary" className="text-[10px] h-5">
            {ROLE_LABELS[role ?? ""] ? t(ROLE_LABELS[role ?? ""]) : role}
          </Badge>
          {profile?.avatar_url && (
            <button
              type="button"
              onClick={() => { if (window.confirm(t("Togliere la foto dal profilo?"))) void removeAvatar(); }}
              disabled={isRemovingAvatar}
              className="tap-compact relative text-xs text-muted-foreground underline-offset-2 after:absolute after:-inset-x-2 after:-inset-y-3 after:content-[''] hover:text-foreground hover:underline disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isRemovingAvatar ? t("Rimozione…") : t("Rimuovi foto")}
            </button>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div>
      <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleAvatarChange} />

      {/* ── Header con avatar ── */}
      {!conBarra && (!schedeInTestata || activeTab === "profilo") && chiSei}

      {/* ── Tabs ── */}
      <Tabs value={activeTab} onValueChange={handleTabChange} className={conBarra ? "w-full space-y-3" : "w-full"}>
        {conBarra && (
          <BarraImpostazioni schede={{
            label: t("Il mio profilo"),
            voci: [
              { id: "profilo", label: t("Profilo") }, { id: "sicurezza", label: t("Sicurezza") }, { id: "calendari", label: t("Calendari") },
              { id: "email", label: t("Email") }, { id: "lingua", label: t("Lingua") },
            ],
            scelta: activeTab,
            onCambia: handleTabChange,
          }}>
            {activeTab === "profilo" && <SalvaImpostazioni form="dati-personali" modificato={profileDirty} inCorso={updateProfile.isPending} onAnnulla={() => setDraft(null)} />}
          </BarraImpostazioni>
        )}
        {/* v8.6.75 — Mobile-friendly scrolling tabs con fade gradient a destra
            che indica "scroll possibile". Padding ridotto px-2 sm:px-3 +
            gap-0.5 sm:gap-1 per far stare più tab a vista su 375px. */}
        {/* Mobile: le schede visibili riempiono la riga. Calendari ed Email si collegano dal computer (sotto i
            768 px sono nascoste, come il contenuto); Notifiche c'è solo fuori dall'ufficio (campo e team della
            piattaforma), dove non esiste la pagina Notifiche. */}
        {!schedeInTestata && !conBarra && <div className="relative mb-6 max-sm:mb-3">
          <div className="-mx-1 overflow-x-auto overscroll-x-contain px-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden max-sm:mx-0 max-sm:px-0">
            <TabsList className={`inline-flex h-auto min-w-max w-max justify-start gap-0.5 sm:gap-1 bg-muted/50 text-foreground/75 p-1 max-sm:grid max-sm:w-full max-sm:min-w-0 ${nelCampo || schedaNotifiche ? "max-sm:grid-cols-4" : "max-sm:grid-cols-3"}`}>
              <TabsTrigger value="profilo" className="h-9 shrink-0 gap-1 sm:gap-1.5 whitespace-nowrap px-2 sm:px-3 text-xs sm:text-sm">
                <User className="h-3.5 w-3.5 shrink-0 max-sm:hidden" /> {t("Profilo")}
              </TabsTrigger>
              <TabsTrigger value="sicurezza" className="h-9 shrink-0 gap-1 sm:gap-1.5 whitespace-nowrap px-2 sm:px-3 text-xs sm:text-sm">
                <Shield className="h-3.5 w-3.5 shrink-0 max-sm:hidden" /> {t("Sicurezza")}
              </TabsTrigger>
              <TabsTrigger value="calendari" className="h-9 shrink-0 gap-1 sm:gap-1.5 whitespace-nowrap px-2 sm:px-3 text-xs sm:text-sm max-md:hidden">
                <CalendarDays className="h-3.5 w-3.5" /> {t("Calendari")}
              </TabsTrigger>
              <TabsTrigger value="email" className="h-9 shrink-0 gap-1 sm:gap-1.5 whitespace-nowrap px-2 sm:px-3 text-xs sm:text-sm max-md:hidden">
                <Mail className="h-3.5 w-3.5" /> {t("Email")}
              </TabsTrigger>
              {schedaNotifiche && (
                <TabsTrigger value="notifiche" className="h-9 shrink-0 gap-1 sm:gap-1.5 whitespace-nowrap px-2 sm:px-3 text-xs sm:text-sm">
                  <Bell className="h-3.5 w-3.5 shrink-0 max-sm:hidden" /> {t("Notifiche")}
                </TabsTrigger>
              )}
              {/* Lingua dell'app: area operai (23/11/2026) e, a blocchi, anche l'ufficio. */}
              <TabsTrigger value="lingua" className="h-9 shrink-0 gap-1 sm:gap-1.5 whitespace-nowrap px-2 sm:px-3 text-xs sm:text-sm">
                <Languages className="h-3.5 w-3.5 shrink-0 max-sm:hidden" /> {t("Lingua")}
              </TabsTrigger>
            </TabsList>
          </div>

        </div>}

        {/* ════════════ TAB PROFILO ════════════ */}
        {/* Gli assistenti AI (Claude, ChatGPT) si collegano solo da Integrazioni: qui non ci sono (22/12/2026). */}
        <TabsContent value="profilo" className="mt-0">
          <div className={conBarra ? "grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,1fr)]" : "grid items-start gap-5 lg:grid-cols-3"}>
          {conBarra && <Card className="flex items-center p-5">{chiSei}</Card>}
          <Card className={conBarra ? "md:max-xl:order-last md:max-xl:col-span-2" : "lg:col-span-2"}>
            <CardHeader className="pb-3 max-sm:p-4 max-sm:pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <User className="h-4 w-4" /> {t("Dati personali")}
              </CardTitle>
              <CardDescription className="max-sm:hidden">{t("Le informazioni che vengono mostrate nella chat, calendario e nel team.")}</CardDescription>
            </CardHeader>
            <CardContent className="max-sm:p-4 max-sm:pt-0">
              <form
                id="dati-personali"
                className={conBarra ? "grid gap-4 lg:grid-cols-3" : "space-y-4 max-sm:space-y-3"}
                onSubmit={(e) => { e.preventDefault(); if (profileDirty && !updateProfile.isPending) updateProfile.mutate(); }}
              >
              <div className={conBarra ? "contents" : "grid grid-cols-2 gap-4 max-sm:gap-3"}>
                <div className="space-y-1.5">
                  <Label htmlFor="fn">{t("Nome")}</Label>
                  <Input id="fn" autoComplete="given-name" value={firstName} onChange={(e) => editProfile("first_name", e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="ln">{t("Cognome")}</Label>
                  <Input id="ln" autoComplete="family-name" value={lastName} onChange={(e) => editProfile("last_name", e.target.value)} />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="phone">{t("Telefono")}</Label>
                <Input id="phone" type="tel" autoComplete="tel" value={phone} onChange={(e) => editProfile("phone", e.target.value)} placeholder="+39 333 1234567" />
              </div>
              {/* I pulsanti compaiono quando c'è qualcosa da salvare: prima «Salva modifiche» stava lì, spento, per sempre. */}
              {!conBarra && (profileDirty || updateProfile.isPending) && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
                  <p role="status" className="text-sm text-orange-800 dark:text-orange-300">{t("Modifiche non salvate")}</p>
                  <div className="flex gap-2">
                    <Button type="button" variant="ghost" onClick={() => setDraft(null)} disabled={updateProfile.isPending}>{t("Annulla")}</Button>
                    <Button type="submit" disabled={updateProfile.isPending}>
                      {updateProfile.isPending && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
                      {t("Salva modifiche")}
                    </Button>
                  </div>
                </div>
              )}
              </form>
            </CardContent>
          </Card>

          {/* Con cosa si entra (mobile no: l'email è già in cima, il resto è un dato d'archivio). */}
          <Card className="max-sm:hidden">
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <Lock className="h-4 w-4" /> {t("Il tuo accesso")}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <dl className="space-y-3 text-sm">
                <div>
                  <dt className="text-muted-foreground">{t("Email con cui entri")}</dt>
                  <dd className="break-all font-medium">{user?.email}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">{t("Ultimo accesso")}</dt>
                  <dd className="font-medium">
                    {(() => {
                      // profiles.last_login_at non viene popolato per tutti gli
                      // utenti (es. super admin): fallback al dato auth nativo.
                      const lastAccess = profile?.last_login_at ?? user?.last_sign_in_at;
                      return lastAccess ? format(new Date(lastAccess), "d MMM yyyy, HH:mm", { locale: dateFnsCampo() }) : "—";
                    })()}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">{t("Account creato")}</dt>
                  <dd className="font-medium">
                    {profile?.created_at ? format(new Date(profile.created_at), "d MMMM yyyy", { locale: dateFnsCampo() }) : "—"}
                  </dd>
                </div>
              </dl>
              {/* All'amministratore si dà la strada, non «contatta l'amministratore»: è lui. */}
              {inUfficio && role === "company_admin" ? (
                <Button asChild variant="outline" className="h-auto min-h-10 w-full whitespace-normal">
                  <Link to={`/azienda/impostazioni/utenti/${user?.id}`}>{t("Cambia l'email di accesso")}</Link>
                </Button>
              ) : (
                <p className="border-t pt-3 text-sm text-muted-foreground">
                  {role === "super_admin"
                    ? t("L'email di accesso del super admin si gestisce dal pannello Supabase (Auth → Users).")
                    : t("Per modificare l'email contatta l'amministratore della tua azienda.")}
                </p>
              )}
            </CardContent>
          </Card>
          </div>
        </TabsContent>

        {/* ════════════ TAB SICUREZZA ════════════ */}
        {/* v8.6.37 — Grid 2 colonne su lg+: cambio password + privacy GDPR */}
        <TabsContent value="sicurezza" className="mt-0">
          <div className={conBarra ? "grid items-start gap-3 lg:grid-cols-2" : "grid items-start gap-5 lg:grid-cols-2"}>
          <Card>
            <CardHeader className="pb-3 max-sm:p-4 max-sm:pb-2">
              <CardTitle className="text-base flex items-center gap-2">
                <Lock className="h-4 w-4" /> {t("Cambia password")}
              </CardTitle>
              <CardDescription className="max-sm:hidden">{t("Scegli una password sicura con almeno 8 caratteri.")}</CardDescription>
            </CardHeader>
            <CardContent className="max-sm:p-4 max-sm:pt-0">
              <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void handleChangePassword(); }}>
              {/* Dice al gestore di password di quale account si tratta. */}
              <input type="email" autoComplete="username" value={user?.email ?? ""} readOnly hidden />
              <div className="space-y-1.5">
                <Label htmlFor="new-pw">{t("Nuova password")}</Label>
                <div className="relative">
                  <Input id="new-pw" className="pr-11" autoComplete="new-password" type={showPw ? "text" : "password"} value={newPw}
                    onChange={(e) => setNewPw(e.target.value)} placeholder={t("Minimo 8 caratteri")} />
                  <button onClick={() => setShowPw(!showPw)}
                    className="tap-compact absolute inset-y-0 right-0 grid w-11 place-items-center rounded-md text-muted-foreground hover:text-foreground"
                    type="button" aria-label={showPw ? t("Nascondi password") : t("Mostra password")}>
                    {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {/* v8.6.36 — Password strength indicator (5 livelli) */}
                {newPw.length > 0 && (() => {
                  const labels = ["Troppo debole", "Debole", "Media", "Buona", "Forte"];
                  const colors = ["bg-red-500", "bg-orange-500", "bg-amber-500", "bg-lime-500", "bg-emerald-500"];
                  return (
                    <div className="space-y-1 pt-0.5">
                      <div className="flex gap-1">
                        {[0, 1, 2, 3, 4].map((i) => (
                          <div
                            key={i}
                            className={`h-1 flex-1 rounded-full transition-colors ${i < pwStrength ? colors[pwStrength - 1] : "bg-muted"}`}
                          />
                        ))}
                      </div>
                      <p className="text-xs text-muted-foreground">
                        {t("Sicurezza:")} <span className="font-medium">{t(labels[Math.max(0, pwStrength - 1)] ?? "Troppo debole")}</span>
                        {pwStrength < 3 && newPw.length >= 8 && (
                          <span className="ml-2 text-orange-800 dark:text-orange-300">· {t("aggiungi maiuscole, numeri o simboli")}</span>
                        )}
                      </p>
                    </div>
                  );
                })()}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="confirm-pw">{t("Conferma password")}</Label>
                <Input id="confirm-pw" autoComplete="new-password" type={showPw ? "text" : "password"} value={confirmPw}
                  onChange={(e) => setConfirmPw(e.target.value)} placeholder={t("Ripeti la password")} />
                {newPw && confirmPw && newPw !== confirmPw && (
                  <p className="text-xs text-destructive flex items-center gap-1">
                    <X className="h-3 w-3" /> {t("Le password non coincidono")}
                  </p>
                )}
                {newPw && confirmPw && newPw === confirmPw && newPw.length >= 8 && (
                  <p className="text-xs text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                    <Check className="h-3 w-3" /> {t("Le password coincidono")}
                  </p>
                )}
              </div>
              <div className="flex justify-end pt-2">
                <Button type="submit"
                  /* v8.6.39 M5 — guard score>=2: prima "aaaaaaaa" (8x 'a',
                     score=1) passava il check. Ora richiede almeno 2 criteri
                     soddisfatti (es. lunghezza + numero/maiuscole/simbolo). */
                  disabled={changingPw || !newPw || newPw !== confirmPw || newPw.length < 8 || pwStrength < 2}>
                  {changingPw ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : null}
                  {t("Aggiorna password")}
                </Button>
              </div>
              </form>
            </CardContent>
          </Card>

          <TwoFactorSetup />

          {canManageCompanySecurity && !!companyId && (inUfficio ? (
            // Mobile no: le regole di sicurezza dell'azienda si impostano al computer.
            <Card id="regole-azienda" className="flex flex-wrap items-center justify-between gap-4 p-5 max-sm:hidden lg:col-span-2">
              <div className="min-w-0 flex-1 basis-72 space-y-1">
                <CardTitle className="text-base">{t("Sicurezza dell’azienda")}</CardTitle>
                <CardDescription>{t("Blocco dei tentativi e reti autorizzate si gestiscono insieme alle altre regole aziendali.")}</CardDescription>
              </div>
              <Button asChild variant="outline"><Link to="/azienda/impostazioni/sicurezza-privacy?tab=regole#regole-azienda">{t("Apri le regole aziendali")}</Link></Button>
            </Card>
          ) : (
            <div className="max-sm:hidden lg:col-span-2"><CompanySecuritySettings /></div>
          ))}

          {/* Mobile no: è un testo informativo, non un'azione. */}
          <Card className="flex flex-wrap items-center justify-between gap-4 p-5 max-sm:hidden lg:col-span-2">
            <div className="min-w-0 flex-1 basis-72 space-y-1">
              <CardTitle className="text-base">{t("Privacy e dati personali")}</CardTitle>
              <CardDescription>{puoAprirePrivacy
                ? t("Scarica una copia dei tuoi dati o chiedi la cancellazione del tuo account.")
                : t("Puoi chiedere una copia dei tuoi dati o la cancellazione del tuo account: scrivici a {email}.", { email: EMAIL_PRIVACY })}</CardDescription>
            </div>
            <Button asChild variant="outline">{puoAprirePrivacy
              ? <Link to="/azienda/impostazioni/sicurezza-privacy?tab=privacy&sezione=dati">{t("Apri «I miei dati»")}</Link>
              : <a href={`mailto:${EMAIL_PRIVACY}`}>{t("Scrivi una email")}</a>}</Button>
          </Card>
          </div>
        </TabsContent>

        {/* ════════════ TAB CALENDARI ════════════ */}
        {/* Tre schede uguali (SchedaCollegamento). Outlook e Apple sono gli stessi componenti di
            Impostazioni → Calendari → Collegamenti. */}
        <TabsContent value="calendari" className="mt-0 space-y-3">
          <p className="text-sm text-muted-foreground">
            {t("Collega il calendario che usi già: gli appuntamenti si aggiornano da soli e nessuno ti prenota quando sei occupato.")}
          </p>

          <div className="grid items-start gap-3 lg:grid-cols-2 2xl:grid-cols-3">
          <SchedaCollegamento
            icona={<CalendarBrand provider="google" />}
            titolo="Google Calendar"
            descrizione={googleConn ? googleConn.google_account_email?.trim() : t("Per chi usa Gmail o un calendario Google.")}
            caricamento={googleCaricamento}
            stato={googleNonLetto
              ? <EtichettaStato tono="attenzione">{t("Stato non disponibile")}</EtichettaStato>
              : !googleConn
                ? <EtichettaStato tono="spento">{t("Non collegato")}</EtichettaStato>
                : googleConn.status === "connected"
                  ? <EtichettaStato tono="attivo">{t("Collegato")}</EtichettaStato>
                  : <EtichettaStato tono="attenzione">{t("Da ricollegare")}</EtichettaStato>}
            azione={googleNonLetto
              ? <Button variant="outline" onClick={() => void rileggiGoogle()}>{t("Riprova")}</Button>
              : googleConn
                ? (
                  <>
                    {googleConn.status === "connected" ? (
                      <Button variant="outline" onClick={syncGoogle} disabled={syncing}>
                        <RefreshCw className={`mr-2 h-4 w-4 ${syncing ? "animate-spin" : ""}`} /> {t("Aggiorna ora")}
                      </Button>
                    ) : (
                      <Button variant="outline" onClick={connectGoogle} disabled={connectingGoogle}>
                        {connectingGoogle && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} {t("Ricollega")}
                      </Button>
                    )}
                    <Button variant="ghost" className="text-muted-foreground" onClick={() => setScollegaGoogle(true)}>{t("Scollega")}</Button>
                  </>
                )
                : (
                  <Button variant="outline" onClick={connectGoogle} disabled={connectingGoogle}>
                    {connectingGoogle && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} {t("Collega")}
                  </Button>
                )}
          >
            {googleNonLetto ? null : googleConn ? (
              <>
                {googleConn.status !== "connected" && (
                  <AvvisoDaSistemare titolo={t("Google non ci fa più leggere questo calendario.")}>
                    {t("Succede quando cambi la password. Premi «Ricollega» e conferma: ci vuole un minuto.")}
                  </AvvisoDaSistemare>
                )}
                {googleSettings && (
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0 flex-1 basis-72 text-sm">
                      <h4 className="font-medium">{t("Come funziona il collegamento")}</h4>
                      <dl className="mt-2 space-y-1.5">
                        <div className="flex flex-wrap gap-x-2">
                          <dt className="text-muted-foreground">{t("Calendario:")}</dt>
                          <dd className="font-medium" dir="auto">{nomeCalendarioScelto}</dd>
                        </div>
                        <div className="flex flex-wrap gap-x-2">
                          <dt className="text-muted-foreground">{t("Modalità:")}</dt>
                          <dd className="font-medium">{t(etichettaDirezione(direzioneCalendario))}</dd>
                        </div>
                      </dl>
                      <p className="mt-2 text-muted-foreground">
                        {googleSettings.event_privacy === "busy_only"
                          ? t("Gli impegni occupati non mostrano il titolo. Gli appuntamenti CRM restano visibili.")
                          : t("Per ora i colleghi dell'azienda vedono il titolo degli eventi di Google nel calendario.")}
                      </p>
                    </div>
                    <Button variant="outline" onClick={() => setSyncPrefsOpen(true)}>{t("Preferenze del calendario")}</Button>
                  </div>
                )}
                <p className="text-sm text-muted-foreground">
                  {googleConn.last_sync_at
                    ? t("Ultimo aggiornamento: {data}", { data: format(new Date(googleConn.last_sync_at), "d MMM yyyy, HH:mm", { locale: dateFnsCampo() }) })
                    : googleConn.status === "connected"
                      ? t("Mai aggiornato: premi «Aggiorna ora» per la prima importazione.")
                      : null}
                </p>
              </>
            ) : (
              <label className="flex cursor-pointer items-start gap-3 text-sm">
                <Checkbox className="mt-0.5" checked={privateGoogle} onCheckedChange={(v) => setPrivateGoogle(v === true)} />
                <span>{t("Ai colleghi mostra solo «Occupato», senza il titolo dei miei impegni")}</span>
              </label>
            )}
          </SchedaCollegamento>

          <OutlookCalendarConnectionTab />
          <AppleCalendarConnectionTab />
          </div>

          <AlertDialog open={scollegaGoogle} onOpenChange={setScollegaGoogle}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{t("Scollegare Google Calendar?")}</AlertDialogTitle>
                <AlertDialogDescription>
                  {t("Si spengono anche i calendari di appuntamenti di cui sei responsabile e quelli delle squadre collegate a questo account. Gli impegni nel tuo Google restano dove sono.")}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
                <AlertDialogAction onClick={() => void disconnectGoogle()}>{t("Scollega")}</AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          {/* Preferenze del collegamento con Google Calendar: verso degli appuntamenti e importazione degli eventi. */}
          <GoogleCalendarSyncPrefsDialog
            busyOnly={googleSettings?.event_privacy === "busy_only"}
            open={syncPrefsOpen}
            onOpenChange={setSyncPrefsOpen}
            syncMode={googleSettings?.sync_mode || "one_way"}
            direzione={direzioneCalendario}
            importGoogleEvents={Boolean((googleSettings as { import_google_events_to_crm?: boolean } | null | undefined)?.import_google_events_to_crm)}
            allowTwoWay={true}
            allowGoogleToImport={true}
            onSave={(prefs) => {
              updateGoogleSettings.mutate(prefs);
              setSyncPrefsOpen(false);
            }}
            isSaving={updateGoogleSettings.isPending}
          />
        </TabsContent>

        {/* ════════════ TAB EMAIL — connessioni personali ════════════ */}
        <TabsContent value="email" className="mt-0">
          <EmailOAuthConnectionsCard />
        </TabsContent>

        {/* v8.6.36 — tab Sopralluoghi rimossa (era una lista operativa,
            non un'impostazione personale). Per vedere i tuoi sopralluoghi
            assegnati vai a /azienda/sopralluoghi. */}

        {/* ════════════ TAB NOTIFICHE (campo e team della piattaforma) ════════════ */}
        {/* Lo stesso componente della pagina Impostazioni → Notifiche. Nel campo la riga «Su questo dispositivo»
            sta già in cima alla pagina (CampoImpostazioni): qui non si ripete. */}
        {schedaNotifiche && (
          <TabsContent value="notifiche" className="mt-0">
            <AvvisiPerEvento conDispositivo={!nelCampo} nelCampo={nelCampo} />
          </TabsContent>
        )}
        <TabsContent value="lingua" className="mt-0">
          <SceltaLinguaCampo
            nota={nelCampo ? undefined : t("Nell'app dell'ufficio le traduzioni arrivano a blocchi: prima rumeno e albanese. Le pagine non ancora tradotte restano in italiano.")}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}
