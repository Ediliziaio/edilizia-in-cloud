import { Activity, Bot, FileSignature, FileText, Receipt, Settings, StickyNote, Target } from "lucide-react";
import { WorkspaceTabs } from "@/components/ui/workspace-tabs";
import { useIsMobile } from "@/hooks/use-mobile";
import { TestataScheda } from "@/components/orders/TestataScheda";
import { TestataScheda as TestataPersona } from "@/components/clients/TestataScheda";
import { IconaScheda } from "@/components/clients/AzioniContattoScheda";
import { RigaNumeri } from "@/components/clients/RigaNumeri";
import { usePannelloDestro } from "@/hooks/usePannelloDestro";
import { ColonneScheda } from "@/components/clients/ColonneScheda";
import { SEZIONE_ANAGRAFICA, type SezioneLaterale } from "@/components/clients/PannelloLateraleScheda";
import { euro, oggiRoma } from "@/lib/clienti/schedaCliente";
import { ContactWaFiles } from "@/components/marketing/ContactWaFiles";
import { useCrmContactsAccess } from "@/hooks/useCrmContactsAccess";
import { crmCommand, contactAssignmentField, contactMutationName } from "@/lib/authorization/crmAdapter";
import { GruppoAnagrafica } from "@/components/shared/GruppoAnagrafica";
import { regole, trova } from "@/lib/custom-fields/anagrafica";
import { campiPerSezione, type SezioneContatto as SezioneCampi } from "@/lib/custom-fields/schedaContatto";
import { companyWaInvoke, useCompanyWhatsappLocale } from "@/hooks/useCompanyWhatsappLocale";
import { useState, useMemo, useLayoutEffect, useRef, forwardRef } from "react";
import { ApiHealthBanner } from "@/components/marketing/ApiHealthBanner";
import { useContactCustomFields } from "@/hooks/useOpportunityDetailData";
import { CustomFieldInput } from "@/components/shared/CustomFieldInput";
import { useBozzaCampiContatto } from "@/hooks/useBozzaCampiContatto";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { useMarketingRoutePrefix } from "@/hooks/useMarketingRoutePrefix";
import { RigaMobile } from "@/components/mobile/FiltriMobile";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { refreshCrmContacts } from "@/lib/refreshCrmContacts";
import { supabase } from "@/integrations/supabase/client";
import { readInvokeError } from "@/lib/readInvokeError";
import { useAuth } from "@/contexts/AuthContext";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { usePermissions } from "@/hooks/usePermissions";
import { format } from "date-fns";
import { toast } from "sonner";
import {
  ArrowLeft, MapPin, Trash2, Phone, Mail, ChevronDown, ChevronLeft, ChevronRight, Plus, Send, Search,
  Bell, User, X, Filter,
  Loader2, AlertCircle, MessageSquare, Smartphone, Merge, UserCheck, MoreHorizontal,
} from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NotaModificabile } from "@/components/marketing/NotaModificabile";
import { puoModificareNota } from "@/lib/marketing/modificaNota";
import { Badge } from "@/components/ui/badge";
import { TestoCheCresce } from "@/components/ui/testo-che-cresce";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { ListinoClienteCard } from "@/components/crm/ListinoClienteCard";
import { WhatsAppComposer } from "@/components/whatsapp/WhatsAppComposer";
import { requireWhatsAppReceipt } from "../../../../supabase/functions/_shared/whatsappReceipt";
import { NewPreventivoMenu } from "@/components/marketing/preventivi/NewPreventivoMenu";
import { MessageTemplatePicker } from "@/components/templates/MessageTemplatePicker";
import { buildTemplateVars } from "@/lib/messageTemplateVars";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { TagSelector } from "@/components/marketing/TagSelector";
import { cn } from "@/lib/utils";
import { syncTagsToOpportunities, removeTagFromOpportunities } from "@/hooks/useTagSync";
import { LinkedTasks } from "@/components/tasks/LinkedTasks";
import { LinkedRendersList } from "@/components/render/LinkedRendersList";
import { SopralluoghiVendita } from "@/components/sopralluoghi/SopralluoghiVendita";
import { PlanimetrieAssociate } from "@/components/planimetrie/PlanimetrieAssociate";
import { ContactTrackingPanel } from "@/components/marketing/contacts/ContactTrackingPanel";
import { MarketingDocumentsPanel } from "@/components/marketing/MarketingDocumentsPanel";
import { ContactAIConversations } from "@/modules/ai-agents/components/ContactAIConversations";
import { ContactCallHistory } from "@/components/telephony/ContactCallHistory";
import { ContactDndTab } from "@/components/marketing/ContactDndTab";
import { ContactActionsTab } from "@/components/marketing/ContactActionsTab";
import { ContactMergeDialog } from "@/components/marketing/ContactMergeDialog";
import { ContactSmsLog } from "@/components/marketing/ContactSmsLog";
import { ContactAttributionTab } from "@/components/contacts/ContactAttributionTab";
import { ContactInvoicesPanel } from "@/components/marketing/ContactInvoicesPanel";
import { UnifiedContactTimeline } from "@/components/marketing/UnifiedContactTimeline";
import { LogCallButton } from "@/components/marketing/LogCallButton";
import { normalizeTagList, normalizeTagName } from "@/lib/marketingTags";
import { RefreshCw, CalendarDays, Sparkles, Radar, Building2, Globe, AtSign } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";

// ── Extracted sub-components ──
import { InlineField } from "@/components/marketing/contacts/InlineField";
import { AzioniPersonaTelefono } from "@/components/shared/ContattoTelefono";
import { linkNaviga } from "@/lib/crm/telefono";
import { ContactAppointmentsPanel } from "@/components/marketing/contacts/ContactAppointmentsPanel";
import { OpportunitiesPanel } from "@/components/marketing/contacts/OpportunitiesPanel";
import { ContactQuotesPanel } from "@/components/marketing/contacts/ContactQuotesPanel";
import { getDateLabel, RIGHT_TABS, type RightTab } from "@/components/marketing/contacts/activityHelpers";
import { getAvatarColor } from "@/lib/contactUtils";
import { sottoLarghezza, useSottoLarghezza } from "@/hooks/useSottoLarghezza";
import { useT, intlCampo, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";

// 2026-05-27 (richiesta utente CC/CCN): parser email CSV/space-separated,
// lowercase, dedup, validazione basica. Restituisce undefined se input vuoto
// per evitare di mandare `cc: []` inutile alla edge function.
function parseEmailList(raw: string): string[] | undefined {
  if (!raw || !raw.trim()) return undefined;
  const seen = new Set<string>();
  const list = raw
    .split(/[,;\s]+/)
    .map((e) => e.trim().toLowerCase())
    .filter((e) => {
      if (!e || !e.includes("@") || !e.includes(".")) return false;
      if (seen.has(e)) return false;
      seen.add(e);
      return true;
    });
  return list.length > 0 ? list : undefined;
}

/**
 * Sotto i 1024px (telefono e tablet) la scheda usa l'impianto a sezioni:
 * nome e azioni in alto, Attività / Dati / Collegati, pannelli in un foglio
 * dal basso. Le tre colonne del computer lì non ci stanno: a 820px la colonna
 * di icone e il pannello Note finivano impilati in mezzo alla pagina.
 */
function useSchedaCompatta() {
  // Una regola sola per la larghezza: ignota = computer, non telefono.
  return useSottoLarghezza(1024);
}

// La fonte arriva come codice («google_ads», «meta_lead»): prima si leggeva così.
const FONTI_NOTE: Record<string, string> = {
  google_ads: "Google Ads",
  meta_ads: "Meta Ads",
  meta_lead: "Modulo Meta",
  facebook: "Facebook",
  facebook_ads: "Facebook Ads",
  instagram: "Instagram",
  whatsapp: "WhatsApp",
  website: "Sito web",
  sito: "Sito web",
  sito_web: "Sito web",
  referral: "Passaparola",
  manual: "Inserito a mano",
  manuale: "Inserito a mano",
  import: "Importato",
  cold_import: "Importato",
};
function etichettaFonte(fonte: string): string {
  const chiave = fonte.trim().toLowerCase();
  return FONTI_NOTE[chiave] ?? fonte.replace(/_/g, " ");
}

const AZIONE_TELEFONO = "tap-compact h-10 min-w-0 flex-1 gap-1.5 px-1.5 md:h-9 text-xs font-medium";

/** I pannelli del contatto, più l'anagrafica. */
type SezioneContatto = RightTab | typeof SEZIONE_ANAGRAFICA | "diario";

/** Le sezioni da computer: prima quello che ha in corso, poi i dati, in fondo i registri. */
const SEZIONI: SezioneLaterale[] = [
  { key: "opportunities", icona: Target, label: "Opportunità" },
  { key: "notes", icona: StickyNote, label: "Note" },
  { key: "quotes", icona: FileSignature, label: "Preventivi" },
  { key: "appointments", icona: CalendarDays, label: "Appuntamenti" },
  { key: "activities", icona: Activity, label: "Attività" },
  { key: "documents", icona: FileText, label: "Documenti" },
  { key: "invoices", icona: Receipt, label: "Fatture" },
  { key: "calls", icona: Phone, label: "Chiamate" },
  { key: "ai_conversations", icona: Bot, label: "Conversazioni AI", corto: "AI" },
  { key: "sms_log", icona: Smartphone, label: "Log SMS", corto: "SMS" },
  { key: "tracking", icona: Radar, label: "Tracciamento" },
  { key: "settings", icona: Settings, label: "Impostazioni" },
];

const MarketingContactDetail = forwardRef<HTMLDivElement>(function MarketingContactDetail(_props, _ref) {
  const tr = useT();
  const telefono = useIsMobile();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const routePrefix = useMarketingRoutePrefix();
  const { effectiveCompany, user, role, viewAsUserId } = useAuth();
  const permissions = usePermissions();
  const queryClient = useQueryClient();
  const companyId = effectiveCompany?.id;
  const contactAccess = useCrmContactsAccess();
  const puoLeggere = !!user?.id && !permissions.isLoading && !permissions.loadError && (permissions.isAdmin || permissions.canViewMarketingContacts);
  const canEditContacts = puoLeggere && !permissions.solaLettura && contactAccess.modify;
  const scope = JSON.stringify([companyId, user?.id, role, viewAsUserId, permissions.isAdmin, permissions.onlyAssigned, puoLeggere, canEditContacts, contactAccess.key]);

  const compatta = useSchedaCompatta();
  // Telefono e tablet: il pannello Note si apriva da solo a ogni scheda e
  // copriva la pagina (sul computer è la colonna di destra, lì aperto ha senso).
  const [destraAperta, setDestraAperta] = usePannelloDestro(searchParams.get("pannello") === "chiamate");
  const [rightTab, scegliRightTab] = useState<SezioneContatto | null>(() =>
    searchParams.get("pannello") === "chiamate" ? "calls"
      : sottoLarghezza(1024) ? null : "opportunities",
  );
  /** Aprire una sezione da un numero o da un pulsante riapre anche la colonna, se era chiusa. */
  const setRightTab = (tab: SezioneContatto | null) => {
    scegliRightTab(tab);
    if (tab && !sottoLarghezza(1024)) setDestraAperta(true);
  };
  // Mobile: una sezione per volta (Attività, Dati, Collegati) invece di
  // timeline, anagrafica e pannelli impilati in una pagina lunghissima.
  const [sezioneMobile, setSezioneMobile] = useState<"attivita" | "dati" | "collegati">("attivita");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [newNote, setNewNote] = useState("");
  const [expandedTags, setExpandedTags] = useState<string | null>(null);
  const [tagPopoverOpen, setTagPopoverOpen] = useState(false);
  const [fieldSearch, setFieldSearch] = useState("");
  const [messageText, setMessageText] = useState("");
  const [selectedMessageChannel, setMessageChannel] = useState<"whatsapp" | "whatsapp_locale" | "email" | "sms" | null>(null);
  // Contesto piattaforma (superadmin): niente Preventivo (l'opzione non esiste lì)
  // e in più il canale WhatsApp Locale (pool numeri non-ufficiali, solo piattaforma).
  const isPlatformContext = effectiveCompany?.id === PLATFORM_ADMIN_COMPANY_ID;
  const companyWa = useCompanyWhatsappLocale(effectiveCompany?.id, !isPlatformContext);
  const preferLocal = companyWa.data?.preferred_provider === "openwa" && companyWa.data.enabled !== false && !companyWa.data.suspended && !companyWa.data.record_only;
  const messageChannel = selectedMessageChannel ?? (preferLocal ? "whatsapp_locale" : "whatsapp");
  const companyWaRequest = useRef<{key:string;id:string}|null>(null);
  const companyWaInFlight = useRef(false);
  const companyWaScope = useRef({ companyId: effectiveCompany?.id, contactId: id });
  useLayoutEffect(() => {
    companyWaScope.current = { companyId: effectiveCompany?.id, contactId: id };
  }, [effectiveCompany?.id, id]);
  const canSendCompanyLocal = !companyWa.data?.record_only && !permissions.isLoading && (permissions.canEditMarketing || permissions.canEditMarketingContacts || permissions.canEditSettingsIntegrations);
  const [waLocaleSending, setWaLocaleSending] = useState(false);
  // Il campo del messaggio cresce col testo, anche quando lo riempie un modello: si rilegge intero prima di inviare.
  const righeMessaggio = compatta ? 2 : 3;
  const altezzaMassimaMessaggio = compatta ? 250 : 280;
  // Arricchimento dati via motore lead-scraper (solo piattaforma):
  // pre-flight (conferma/ricerca sito) → scraping sito + VIES (visura light)
  // + firmografici/PEC openapi.it → verifica di coerenza P.IVA sito↔contatto.
  const [enriching, setEnriching] = useState(false);
  const [enrichResult, setEnrichResult] = useState<Record<string, unknown> | null>(null);
  const [enrichOpen, setEnrichOpen] = useState(false);
  const [enrichSetupOpen, setEnrichSetupOpen] = useState(false);
  const [enrichWebsite, setEnrichWebsite] = useState("");
  const [enrichPiva, setEnrichPiva] = useState("");
  const [enrichName, setEnrichName] = useState("");
  const [findingSite, setFindingSite] = useState(false);
  const [siteCandidates, setSiteCandidates] = useState<Array<{ url: string; domain: string; title: string }> | null>(null);
  // Visura camerale on-demand (openapi.it IT-advanced): anagrafica completa,
  // bilancio, soci, amministratori, PEC, ATECO. Consuma crediti openapi.
  const [visuraLoading, setVisuraLoading] = useState(false);
  const [visuraResult, setVisuraResult] = useState<{ ok: boolean; fields?: Record<string, unknown>; error?: string; contact_updated?: string[] } | null>(null);
  const [visuraOpen, setVisuraOpen] = useState(false);
  // Trova/verifica email (solo piattaforma)
  const [findingEmail, setFindingEmail] = useState(false);
  const [verifyingEmail, setVerifyingEmail] = useState(false);
  const [emailStatus, setEmailStatus] = useState<string | null>(null);
  const [emailSubject, setEmailSubject] = useState("");
  // 2026-05-27 (richiesta utente): CC + BCC (CCN) per channel=email.
  // Toggle stile Gmail. Stringa CSV/space parsata in submit.
  const [emailCc, setEmailCc] = useState("");
  const [emailBcc, setEmailBcc] = useState("");
  const [emailCcVisible, setEmailCcVisible] = useState(false);
  const [emailBccVisible, setEmailBccVisible] = useState(false);

  // ── Fetch calendars for appointment dialog ──
  const { data: calendarsList = [] } = useQuery({
    queryKey: ["marketing-calendars-for-contact", companyId],
    queryFn: async () => {
      if (!companyId) return [];
      const { data } = await supabase
        .from("marketing_calendars")
        .select("id, name, base_lat, base_lng, base_formatted_address, duration_minutes, default_meeting_provider, default_meeting_enabled, link_videochiamata")
        .eq("company_id", companyId)
        .eq("is_active", true)
        .order("name");
      return data || [];
    },
    enabled: !!companyId,
    staleTime: 300_000,
  });

  // FIX: scope "sales" — mostra solo ruoli commerciali (admin, salesperson,
  // call_center). Esclude clienti, referrer, operai generici.
  // Prima le 4 query prendevano tutti gli staff_permissions, incluso i
  // clienti con riga orfana.
  const { data: allStaff = [] } = useCompanyStaffUsers(companyId, "sales");
  const staffUsers = allStaff;

  // ── Fetch contact ──
  const { data: contact, isLoading, isError, refetch } = useQuery({
    queryKey: ["marketing_contact", id, scope],
    queryFn: async () => {
      if (!companyId) throw new Error("Azienda non selezionata");
      const intent = contactAccess.sourceIntent === "modify" ? "modify" : "read";
      return await crmCommand(supabase as never, "authorization_crm_record", { _company: companyId, _resource: "contacts", _id: id, _intent: intent }, async () => {
      const { data, error } = await supabase
        .from("marketing_contacts")
        .select("*")
        .eq("id", id!)
        .eq("company_id", companyId)
        .single();
      if (error) throw error;
      return data;
      });
    },
    enabled: puoLeggere && !!id && !!companyId,
    staleTime: 2 * 60 * 1000,
    gcTime: 8 * 60 * 1000,
  });

  // ── Fetch all contact IDs for navigation ──
  const { data: contactIds = [] } = useQuery({
    queryKey: ["marketing_contact_ids", companyId],
    queryFn: async () => {
      if (!companyId) return [];
      const { data, error } = await supabase
        .from("marketing_contacts")
        .select("id")
        .eq("company_id", companyId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data.map((c: any) => c.id);
    },
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });

  const currentIdx = contactIds.indexOf(id || "");
  const totalContacts = contactIds.length;
  const prevId = currentIdx > 0 ? contactIds[currentIdx - 1] : null;
  const nextId = currentIdx < contactIds.length - 1 ? contactIds[currentIdx + 1] : null;

  // FIX: allStaff centralizzato — alias sulle 3 liste che erano duplicate
  const staff = allStaff;
  const salespeople = allStaff;
  const callCenterUsers = allStaff;

  // ── Fetch custom fields (solo tipo "contact") ──
  const definizioni = useContactCustomFields(puoLeggere, scope);
  const customFields = useMemo(() => definizioni.data ?? [], [definizioni.data]);

  // ── Fetch custom field values ──
  const letturaCampi = useQuery({
    queryKey: ["marketing_contact_field_values", id, scope],
    queryFn: async () => {
      if (!id) return [];
      const { data, error } = await supabase
        .from("marketing_contact_field_values")
        .select("*")
        .eq("contact_id", id);
      if (error) throw error;
      return data;
    },
    enabled: puoLeggere && !!id && contact?.company_id === companyId,
    staleTime: 2 * 60 * 1000,
    gcTime: 8 * 60 * 1000,
  });
  const fieldValues = useMemo(() => letturaCampi.data ?? [], [letturaCampi.data]);

  // Campi del contatto risolti per le variabili dei template WhatsApp
  // (chiavi allineate al catalogo templateVariableFields + cf:<id> personalizzati).
  const waContactFields = useMemo<Record<string, string>>(() => {
    const c = contact as Record<string, unknown> | undefined;
    if (!c) return {};
    const get = (k: string) => { const v = c[k]; return v == null ? "" : String(v); };
    const fields: Record<string, string> = {
      nome: get("first_name"),
      cognome: get("last_name"),
      nome_completo: `${get("first_name")} ${get("last_name")}`.trim(),
      telefono: get("phone"),
      email: get("email"),
      azienda: get("company_name"),
      citta: get("city"),
      provincia: get("province"),
      indirizzo: get("address"),
      cap: get("postal_code"),
    };
    const attivi = new Set(customFields.map(c => c.id));
    for (const fv of fieldValues as Array<{ field_id?: string; value?: string | null }>) {
      if (fv?.field_id && attivi.has(fv.field_id)) fields[`cf:${fv.field_id}`] = fv.value ?? "";
    }
    return fields;
  }, [contact, fieldValues, customFields]);

  // ── Fetch activities ──
  const { data: activities = [] } = useQuery({
    queryKey: ["marketing_contact_activities", id],
    queryFn: async () => {
      if (!id || !companyId) return [];
      const { data, error } = await supabase
        .from("marketing_contact_activities")
        .select("*, profiles:created_by(first_name, last_name)")
        .eq("contact_id", id)
        .eq("company_id", companyId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
    enabled: !!id && !!companyId,
    staleTime: 2 * 60 * 1000,
    gcTime: 8 * 60 * 1000,
  });

  // ── Fetch notes ──
  const { data: notes = [] } = useQuery({
    queryKey: ["marketing_contact_notes", id],
    queryFn: async () => {
      if (!id || !companyId) return [];
      const { data, error } = await supabase
        .from("marketing_contact_notes")
        .select("*, profiles:created_by(first_name, last_name)")
        .eq("contact_id", id)
        .eq("company_id", companyId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
    enabled: !!id && !!companyId,
    staleTime: 2 * 60 * 1000,
    gcTime: 8 * 60 * 1000,
  });

  // ── Fetch contact messages ──
  useQuery({
    queryKey: ["contact_messages", id],
    queryFn: async () => {
      if (!id || !companyId) return [];
      const { data, error } = await supabase
        .from("contact_messages")
        .select("*")
        .eq("contact_id", id)
        .eq("company_id", companyId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
    enabled: !!id && !!companyId,
    staleTime: 2 * 60 * 1000,
    gcTime: 8 * 60 * 1000,
  });

  // ── Fetch KPI consolidati per Hero header (opportunità + valore) ──
  const { data: kpis } = useQuery({
    queryKey: ["marketing_contact_kpis", id],
    queryFn: async () => {
      if (!id || !companyId) return null;
      const [oppsRes, apptRes, prossimoRes] = await Promise.all([
        supabase
          .from("marketing_opportunities")
          .select("id, name, status, value, next_action, next_action_date")
          .eq("contact_id", id)
          .eq("company_id", companyId)
          // Le opportunità eliminate (con note o documenti restano in archivio) non contano.
          .is("deleted_at", null),
        supabase
          // "marketing_appointments" non esiste: la tabella e' "appointments".
          .from("appointments")
          .select("id, status", { count: "exact", head: true })
          .eq("contact_id", id)
          .eq("company_id", companyId),
        supabase
          .from("appointments")
          .select("id, title, appointment_date, appointment_time, status")
          .eq("contact_id", id)
          .eq("company_id", companyId)
          .gte("appointment_date", oggiRoma())
          .order("appointment_date")
          .order("appointment_time")
          .limit(10),
      ]);
      // Una lettura fallita non è «zero opportunità»: i numeri restano «—».
      const fallita = oppsRes.error ?? apptRes.error ?? prossimoRes.error;
      if (fallita) throw fallita;
      const opps = (oppsRes.data ?? []) as Array<{ id: string; name: string | null; status: string; value: number | null; next_action: string | null; next_action_date: string | null }>;
      const openOpps = opps.filter((o) => o.status === "open");
      const wonOpps = opps.filter((o) => o.status === "won");
      const openValue = openOpps.reduce((s, o) => s + (Number(o.value) || 0), 0);
      const wonValue = wonOpps.reduce((s, o) => s + (Number(o.value) || 0), 0);
      return {
        totalOpps: opps.length,
        openOppsCount: openOpps.length,
        // Una sola aperta: il preventivo fatto da qui è suo. Con più d'una non si indovina.
        opportunitaUnica: openOpps.length === 1 ? openOpps[0].id : null,
        wonOppsCount: wonOpps.length,
        openValue,
        wonValue,
        apptsCount: apptRes.count ?? 0,
        // La prossima cosa da fare: l'azione con la data più vicina fra le opportunità aperte.
        prossimaAzione: openOpps
          .filter((o) => o.next_action?.trim())
          .sort((a, b) => (a.next_action_date ?? "9999").localeCompare(b.next_action_date ?? "9999"))[0] ?? null,
        prossimoAppuntamento: (prossimoRes.data ?? []).find((a) => !/annull|cancel|complet/i.test(a.status ?? "")) ?? null,
      };
    },
    enabled: !!id && !!companyId,
    staleTime: 60_000,
  });

  // ── Send message mutation ──
  // 2026-05-27: supporto CC/BCC per channel=email.
  // Edge function `send-contact-message` riceve cc[] e bcc[] opzionali.
  const sendMessage = useMutation({
    mutationFn: async (params: { channel: string; content: string; idempotency_key?: string; subject?: string; cc?: string[]; bcc?: string[]; wa_number_id?: string | null; template?: { name: string; language: string; variables: string[] } | null }) => {
      const { data, error } = await supabase.functions.invoke("send-contact-message", {
        body: { contact_id: id, ...params },
      });
      // Il motivo vero (finestra delle 24 ore, credito, carta) sta nel corpo
      // della risposta: error.message è il generico «non-2xx status code».
      if (error) throw new Error(await readInvokeError(error));
      if (data?.success === false) throw new Error(data?.error || "Invio fallito");
      if (params.channel === "whatsapp") requireWhatsAppReceipt(data);
      return data;
    },
    onSuccess: (_data, vars) => {
      queryClient.invalidateQueries({ queryKey: ["contact_messages", id] });
      queryClient.invalidateQueries({ queryKey: ["marketing_contact_activities", id] });
      // La cronologia della scheda: email e SMS in contact_messages, il
      // WhatsApp in whatsapp_messages (lo registra whatsapp-send).
      queryClient.invalidateQueries({ queryKey: ["unified_messages", id] });
      queryClient.invalidateQueries({ queryKey: ["unified_wa", companyId, id] });
      setMessageText("");
      setEmailSubject("");
      setEmailCc("");
      setEmailBcc("");
      setEmailCcVisible(false);
      setEmailBccVisible(false);
      const channelLabel = vars.channel === "whatsapp" ? "WhatsApp" : vars.channel === "email" ? "Email" : "SMS";
      toast.success(vars.channel === "whatsapp" ? tr("Messaggio accettato da WhatsApp") : tr("Messaggio {channelLabel} inviato", { channelLabel: String(channelLabel ?? "") }));
    },
    onError: (e: any) => {
      // Un invio rifiutato dal fornitore resta in cronologia come «Non inviato»: si vede subito.
      queryClient.invalidateQueries({ queryKey: ["unified_messages", id] });
      toast.error(e.message || tr("Errore invio messaggio"));
    },
  });

  // Invio WhatsApp Locale (OpenWA, solo contesto piattaforma): passa dal
  // gateway con rotazione numero per tag/capacità, bypass quiet-hours (manuale).
  const sendWaLocale = async () => {
    const text = messageText.trim();
    const to = (contact?.phone ?? "").replace(/\D/g, "");
    if (!text || to.length < 6 || waLocaleSending || companyWaInFlight.current || (!isPlatformContext && (!canSendCompanyLocal || companyWa.data?.record_only))) return;
    companyWaInFlight.current = true;
    setWaLocaleSending(true);
    try {
      // Dalla scheda contatto si scrive col numero commerciale: il numero
      // operativo è del bot dei cantieri (07/12/2026), resta l'ultima scelta.
      const collegati=companyWa.data?.sessions.filter(s=>s.state==='connected')??[];
      const localSession=collegati.find(s=>(s.purpose??'marketing')==='marketing')??collegati.find(s=>s.purpose!=='operativo')??collegati[0];
      const requestKey=`${effectiveCompany?.id}:${id}:${text}`;
      if(companyWaRequest.current?.key!==requestKey) companyWaRequest.current={key:requestKey,id:crypto.randomUUID()};
      const { data, error } = isPlatformContext
        ? await supabase.functions.invoke("openwa-gateway", {body:{action:"send_text",contact_id:id??null,to,text}})
        : {data:await companyWaInvoke('send_text',effectiveCompany!.id,{contact_id:id,to,text,session_id:localSession?.id,request_id:companyWaRequest.current.id}),error:null};
      if (error) throw error;
      if (data?.error) throw new Error(String(data.error));
      companyWaRequest.current = null;
      if (companyWaScope.current.companyId === effectiveCompany?.id && companyWaScope.current.contactId === id) {
        setMessageText(current => current === messageText ? "" : current);
      }
      toast.success(tr("Messaggio inviato"), { description: "WhatsApp QR Code" });
      queryClient.invalidateQueries({ queryKey: ["contact_messages", id] });
      queryClient.invalidateQueries({ queryKey: ["marketing_contact_activities", id] });
      // Il messaggio vive in openwa_messages: senza questa invalidazione la
      // bolla appena inviata non comparirebbe in timeline fino al refetch.
      queryClient.invalidateQueries({ queryKey: ["unified_wa_locale", id] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tr("Invio non riuscito"));
    } finally {
      companyWaInFlight.current = false;
      setWaLocaleSending(false);
    }
  };

  // Pre-flight arricchimento: apre il dialog con i dati del contatto, così
  // l'operatore VERIFICA (o trova) il sito giusto prima di lanciare lo scraping.
  const openEnrichSetup = () => {
    if (!contact) return;
    setEnrichWebsite(contact.website?.trim() || "");
    setEnrichPiva((contact as { vat_number?: string | null }).vat_number?.trim() || "");
    setEnrichName(
      contact.company_name?.trim()
        || [contact.first_name, contact.last_name].filter(Boolean).join(" ").trim()
        || "",
    );
    setSiteCandidates(null);
    setEnrichSetupOpen(true);
  };

  // Ricerca del sito ufficiale dal nome (DuckDuckGo filtrato dagli aggregatori):
  // restituisce candidati, la scelta resta all'operatore.
  const findWebsite = async () => {
    if (findingSite || !enrichName.trim()) return;
    setFindingSite(true);
    setSiteCandidates(null);
    try {
      const { data, error } = await supabase.functions.invoke("lead-scraper", {
        body: { action: "find_website", business_name: enrichName.trim(), city: contact?.city || null, province: (contact as { province?: string | null })?.province || null },
      });
      if (error) throw error;
      setSiteCandidates(Array.isArray(data?.candidates) ? data.candidates : []);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tr("Ricerca sito fallita"));
      setSiteCandidates([]);
    } finally {
      setFindingSite(false);
    }
  };

  // Esecuzione: usa i valori CONFERMATI nel pre-flight (non i campi grezzi del
  // contatto); il motore compila da solo i campi CRM vuoti.
  const runEnrich = async () => {
    if (enriching) return;
    const website = enrichWebsite.trim() || null;
    const piva = enrichPiva.replace(/\s/g, "") || null;
    const businessName = enrichName.trim() || null;
    if (!website && !piva && !businessName) {
      toast.error(tr("Servono almeno sito web, P.IVA o ragione sociale"));
      return;
    }
    setEnriching(true);
    try {
      const { data, error } = await supabase.functions.invoke("lead-scraper", {
        body: { action: "enrich_company", website, partita_iva: piva, business_name: businessName, vies: true, contactId: id },
      });
      if (error) throw error;
      if (data?.error) throw new Error(String(data.error));
      setEnrichResult(data as Record<string, unknown>);
      setEnrichSetupOpen(false);
      setEnrichOpen(true);
      // Traccia in timeline + ricarica il contatto (il motore può aver riempito campi)
      const updated = Array.isArray(data?.contact_updated) ? data.contact_updated as string[] : [];
      await supabase.from("marketing_contact_activities").insert({
        contact_id: id!,
        company_id: companyId!,
        activity_type: "updated",
        description: updated.length
          ? `Arricchimento scraper: compilati ${updated.join(", ")}`
          : "Arricchimento scraper eseguito",
        created_by: user?.id,
        metadata: { source: "lead-scraper", fields: updated, website },
      });
      void refreshCrmContacts(queryClient, companyId, id);
      queryClient.invalidateQueries({ queryKey: ["marketing_contact_activities", id] });
      toast.success(updated.length ? tr("Contatto arricchito: {n} campi compilati", { n: updated.length }) : tr("Arricchimento completato"));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tr("Errore arricchimento"));
    } finally {
      setEnriching(false);
    }
  };

  // Visura camerale on-demand: usa la P.IVA (dal campo o dal contatto) e
  // chiama enrich_visura (openapi.it IT-advanced). Consuma crediti openapi.
  const runVisura = async () => {
    if (visuraLoading) return;
    const piva = (enrichPiva.replace(/\D/g, "") || (contact as { vat_number?: string | null })?.vat_number?.replace(/\D/g, "")) || "";
    if (piva.length !== 11) {
      toast.error(tr("Serve una P.IVA valida (11 cifre) per la visura"));
      return;
    }
    setVisuraLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("lead-scraper", {
        body: { action: "enrich_visura", partita_iva: piva, contactId: id },
      });
      if (error) throw error;
      setVisuraResult(data as { ok: boolean; fields?: Record<string, unknown>; error?: string; contact_updated?: string[] });
      setEnrichSetupOpen(false);
      setVisuraOpen(true);
      if (data?.ok) {
        const updated = Array.isArray(data?.contact_updated) ? data.contact_updated as string[] : [];
        await supabase.from("marketing_contact_activities").insert({
          contact_id: id!,
          company_id: companyId!,
          activity_type: "updated",
          description: updated.length ? `Visura openapi: compilati ${updated.join(", ")}` : "Visura camerale openapi scaricata",
          created_by: user?.id,
          metadata: { source: "openapi-visura", fields: updated, piva },
        });
        void refreshCrmContacts(queryClient, companyId, id);
        queryClient.invalidateQueries({ queryKey: ["marketing_contact_activities", id] });
        toast.success(updated.length ? tr("Visura ok: {n} campi compilati", { n: updated.length }) : tr("Visura scaricata"));
      } else {
        toast.error(data?.error || tr("Visura non disponibile"));
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tr("Errore visura"));
    } finally {
      setVisuraLoading(false);
    }
  };

  // Trova email: scraping sito + guess pattern + MX (gratis)
  const runFindEmail = async () => {
    if (findingEmail) return;
    setFindingEmail(true);
    try {
      const { data, error } = await supabase.functions.invoke("lead-scraper", {
        body: { action: "find_contact_email", contactId: id },
      });
      if (error) throw error;
      if (data?.email) {
        toast.success(data.status === "guessed" ? tr("Email probabile trovata: {email} (ipotesi su dominio valido)", { email: String(data.email ?? "") }) : tr("Email trovata: {email}", { email: String(data.email ?? "") }));
        void refreshCrmContacts(queryClient, companyId, id);
      } else {
        toast.error(tr("Nessuna email trovata: aggiungi il sito web e riprova."));
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tr("Errore ricerca email"));
    } finally {
      setFindingEmail(false);
    }
  };

  // Verifica email: sintassi + MX (+ provider se configurato)
  const runVerifyEmail = async () => {
    if (verifyingEmail || !contact?.email) return;
    setVerifyingEmail(true);
    setEmailStatus(null);
    try {
      const { data, error } = await supabase.functions.invoke("lead-scraper", {
        body: { action: "verify_contact_email", email: contact.email },
      });
      if (error) throw error;
      const s = String(data?.status || "");
      setEmailStatus(s);
      const msg: Record<string, string> = {
        valid: "Email valida e consegnabile ✓",
        mx_ok: "Dominio riceve email (MX ok) — probabilmente valida",
        invalid: "Email non valida ✗",
        no_mx: "Il dominio NON riceve email — probabilmente non valida",
        invalid_syntax: "Formato email non valido",
      };
      if (s === "invalid" || s === "no_mx" || s === "invalid_syntax") toast.error(msg[s] || s);
      else toast.success(msg[s] || s);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tr("Errore verifica email"));
    } finally {
      setVerifyingEmail(false);
    }
  };

  const updateField = useMutation({
    mutationFn: async ({ field, value, extra }: { field: string; value: any; extra?: Record<string, any> }) => {
      if (contactAssignmentField(field) ? !contactAccess.assign : !contactAccess.modify) throw new Error("Non hai i permessi per modificare i contatti");
      const patch = { [field]: value, ...(extra ?? {}) };
      const command = contactMutationName(patch);
      await crmCommand(supabase as never, command, { _company: companyId, ...(command === "authorization_crm_modify" ? { _resource: "contacts" } : {}), _id: id, _patch: patch }, async () => {
      const { data, error } = await supabase
        .from("marketing_contacts")
        .update({ [field]: value, ...(extra ?? {}), updated_at: new Date().toISOString() })
        .eq("id", id!)
        .eq("company_id", companyId!).select("id").single();
      if (error) throw error;
      if (!data) throw new Error("Il server non ha confermato il salvataggio.");
        return {};
      });
      // Activity logging for field updates (except assigned_to which has a DB trigger)
      if (companyId && field !== "assigned_to" && contactAccess.nativeModify) {
        await supabase.from("marketing_contact_activities").insert({
          contact_id: id!,
          company_id: companyId,
          activity_type: "updated",
          description: `Campo "${field}" aggiornato`,
          created_by: user?.id,
          metadata: { field, value },
        });
      }
    },
    onSuccess: () => {
      void refreshCrmContacts(queryClient, companyId, id);
      queryClient.invalidateQueries({ queryKey: ["marketing_contact_activities", id] });
    },
    onError: (e: any) => toast.error(e.message),
  });

  const valoriPerId = new Map(fieldValues.map(fv => [fv.field_id, fv.value]));
  const bozza = useBozzaCampiContatto(scope + id, customFields, valoriPerId);
  const modificaCampi = canEditContacts && contactAccess.nativeModify;
  const lasciaScheda = (destinazione: string) => {
    if (bozza.pending) return;
    if (bozza.totale && !window.confirm(tr("Modifiche non salvate") + ". " + tr("Esci senza salvare") + "?")) return;
    navigate(destinazione);
  };
  const salvaCampi = () => bozza.salva(async righe => {
    if (!modificaCampi || !id) throw new Error("Accesso negato");
    const { data, error } = await supabase
      .from("marketing_contact_field_values")
      .upsert(righe.map(r => ({ ...r, contact_id: id })), { onConflict: "contact_id,field_id" })
      .select("*");
    if (error || !data || data.length !== righe.length || righe.some(r => !data.some(d => d.field_id === r.field_id))) {
      throw error ?? new Error("Salvataggio incompleto");
    }
    const queryKey = ["marketing_contact_field_values", id, scope];
    await queryClient.cancelQueries({ queryKey });
    queryClient.setQueryData<typeof fieldValues>(queryKey, prev => {
      const aggiornati = new Map((prev ?? fieldValues).map(r => [r.field_id, r]));
      for (const r of data) aggiornati.set(r.field_id, r);
      return Array.from(aggiornati.values());
    });
    void refreshCrmContacts(queryClient, companyId, id);
    toast.success(tr("Modifiche salvate"));
  });

  // ── Add note ──
  const addNote = useMutation({
    mutationFn: async (content: string) => {
      if (!companyId || !user?.id) return;
      const { error } = await supabase.from("marketing_contact_notes").insert({
        contact_id: id!,
        company_id: companyId,
        content,
        created_by: user.id,
      });
      if (error) throw error;
      // Note activity is now logged automatically via DB trigger
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["marketing_contact_notes", id] });
      queryClient.invalidateQueries({ queryKey: ["marketing_contact_activities", id] });
      setNewNote("");
      toast.success(tr("Nota aggiunta"));
    },
    onError: (e: any) => toast.error(e.message),
  });

  // ── Delete contact ──
  const deleteContact = useMutation({
    mutationFn: async () => {
      if (!companyId) throw new Error("Azienda non selezionata");
      if (!contactAccess.delete) throw new Error("Non hai i permessi per eliminare i contatti");
      const { error } = await (supabase as any).rpc("authorization_crm_contacts_delete", { _company: companyId, _ids: [id] });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(tr("Contatto eliminato"));
      void refreshCrmContacts(queryClient, companyId, id);
      navigate(`${routePrefix}/contatti`);
    },
    onError: (e: any) => toast.error(e.message),
  });

  // Il canale parte da WhatsApp: a un contatto con la sola email si apriva lo
  // scrittore WhatsApp («Nessun numero attivo») con la pillola Email spenta.
  // Si sceglie una volta per contatto, durante il render (niente effetto).
  const [canaleSceltoPer, setCanaleSceltoPer] = useState<string | null>(null);
  if (contact && canaleSceltoPer !== contact.id) {
    setCanaleSceltoPer(contact.id);
    setMessageChannel(!contact.phone && contact.email ? "email" : null);
  }

  if (isLoading || permissions.isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="flex flex-col items-center justify-center h-64 gap-4 px-4">
        <Alert variant="destructive" className="max-w-md">
          <AlertCircle className="h-4 w-4" />
          <AlertTitle>{tr("Errore di caricamento")}</AlertTitle>
          <AlertDescription>{tr("Impossibile caricare il contatto. Verifica la connessione e riprova.")}</AlertDescription>
        </Alert>
        <Button variant="outline" onClick={() => refetch()}>
          <RefreshCw className="h-4 w-4 mr-2" /> {tr("Riprova")}
        </Button>
      </div>
    );
  }

  if (!contact) {
    return (
      <div className="flex flex-col items-center justify-center h-64 gap-4">
        <p className="text-muted-foreground">{tr("Contatto non trovato")}</p>
        <Button variant="outline" className="hidden md:inline-flex" onClick={() => navigate(`${routePrefix}/contatti`)}>
          <ArrowLeft className="h-4 w-4 mr-2" /> {tr("Torna ai contatti")}
        </Button>
      </div>
    );
  }

  const fullName = `${contact.first_name} ${contact.last_name || ""}`.trim();
  const initials = `${contact.first_name?.[0] || ""}${contact.last_name?.[0] || ""}`.toUpperCase();


  const getFieldValue = (fieldId: string) => valoriPerId.get(fieldId) ?? "";

  const baseCampi: Record<string, unknown> = {
    "Nome": contact.first_name,
    "Cognome": contact.last_name,
    "Email": contact.email,
    "Telefono": contact.phone,
    "Data di nascita": contact.date_of_birth,
    "Fonte": contact.source,
    "Tipo contatto": contact.contact_type ?? "lead",
    "Azienda": contact.company_name,
    "Partita IVA": contact.vat_number,
    "Codice fiscale": contact.fiscal_code,
    "Indirizzo": contact.address,
    "Città": contact.city,
    "Provincia": contact.province,
    "Regione": contact.region,
    "CAP": contact.postal_code,
    "Paese": contact.country,
    "Sito web": contact.website
  };
  const corrisponde = (nome: string) => trova(fieldSearch, tr(nome), baseCampi[nome]);
  const perSezione = campiPerSezione(customFields, bozza.valore, baseCampi);
  const visibili = new Set(Object.values(perSezione).flat().filter(c => trova(fieldSearch, c.name, regole(c).gruppo, bozza.valore(c.id))));
  const campiPronti = definizioni.isSuccess && letturaCampi.isSuccess;
  const campiDi = (sezione: SezioneCampi | "altri") => campiPronti && perSezione[sezione].map(cf => (
    <div key={cf.id} hidden={!visibili.has(cf)} className="space-y-1 py-1 [&_label]:text-xs [&_label]:font-normal [&_label]:leading-tight [&_label]:text-muted-foreground lg:[&_input:not([type=checkbox])]:h-8 lg:[&_input]:text-xs lg:[&_[role=combobox]]:h-8 lg:[&_[role=combobox]]:text-xs lg:[&_textarea]:text-xs"><CustomFieldInput
      key={scope + id + cf.id}
      fieldId={cf.id}
      label={[regole(cf).gruppo, cf.name].filter(Boolean).join(" · ")} required={cf.is_required} helpText={cf.help_text}
      value={bozza.valore(cf.id)}
      onChange={v => bozza.cambia(cf.id, v)}
      type={cf.field_type}
      options={cf.options}
      disabled={!modificaCampi || bozza.pending}
    /></div>
  ));
  // Group activities by date for date separators
  const groupedActivities: { label: string; items: any[] }[] = [];
  activities.forEach((act: any) => {
    const label = getDateLabel(act.created_at);
    const lastGroup = groupedActivities[groupedActivities.length - 1];
    if (lastGroup && lastGroup.label === label) {
      lastGroup.items.push(act);
    } else {
      groupedActivities.push({ label, items: [act] });
    }
  });

  const rightPanelOpen = rightTab !== null;
  // Mobile, sezione Attività con qualcosa da scrivere: pagina alta quanto lo
  // spazio tra le due barre, cronologia che scorre dentro e scrittore in fondo,
  // come una chat. Senza, sotto lo scrittore restava mezzo schermo bianco.
  const chatMobile = compatta && !isPlatformContext && sezioneMobile === "attivita" && !!(contact.phone || contact.email);

  // Ultima attività (per Hero stat)
  const lastActivity = activities[0]?.created_at ?? contact.updated_at ?? contact.created_at;
  const lastActivityLabel = lastActivity
    ? format(new Date(lastActivity), "d MMM yyyy", { locale: dateFnsCampo() })
    : "—";

  const aiScore = contact.ai_score as number | null | undefined;
  const aiTier = contact.ai_score_tier as string | null | undefined;
  const leadScore = (contact.lead_score ?? 0) as number;
  const icpTier = (contact.icp_tier as string | null) || "D";

  // Chi può solo eliminare trova comunque il menu: ogni voce ha il suo permesso.
  const menuContatto = (canEditContacts || (puoLeggere && !permissions.solaLettura && contactAccess.delete)) && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="tap-compact h-8 w-8 shrink-0" aria-label={tr("Altre azioni")}>
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {canEditContacts && (<DropdownMenuItem onClick={() => setMergeOpen(true)}><Merge className="h-3.5 w-3.5 mr-2" /> {tr("Unisci contatti")}</DropdownMenuItem>)}
                {contactAccess.delete && (<DropdownMenuItem onClick={() => setDeleteOpen(true)} className="text-destructive"><Trash2 className="h-3.5 w-3.5 mr-2" /> {tr("Elimina contatto")}</DropdownMenuItem>)}
              </DropdownMenuContent>
            </DropdownMenu>
  );

  const colonnaDati = (
          <div className="space-y-4 p-3 lg:p-1">
            {/* Titolare, Follower & Call Center — tablet: tre in fila, c'è posto. */}
            <div className="grid grid-cols-2 gap-2 md:max-lg:grid-cols-3">
              <div>
                <div className="flex items-center gap-1 mb-0.5">
                  <User className="h-3 w-3 text-muted-foreground" />
                  <Label className="text-xs text-muted-foreground">{tr("Titolare")}</Label>
                </div>
                <Select
                  value={contact.assigned_to || ""}
                  onValueChange={(v) => updateField.mutate({ field: "assigned_to", value: v || null })}
                  disabled={!contactAccess.assign}
                >
                  <SelectTrigger className="tap-compact h-7 text-xs border-dashed"><SelectValue placeholder={tr("Non assegnato")} /></SelectTrigger>
                  <SelectContent>
                    {salespeople.map((s: any) => (
                      <SelectItem key={s.id} value={s.id} className="text-xs">{s.first_name} {s.last_name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <div className="flex items-center gap-1 mb-0.5">
                  <User className="h-3 w-3 text-muted-foreground" />
                  <Label className="text-xs text-muted-foreground">{tr("Follower")}</Label>
                </div>
                <Select
                  value={contact.follower_id || ""}
                  onValueChange={(v) => updateField.mutate({ field: "follower_id", value: v || null })}
                  disabled={!contactAccess.assign}
                >
                  <SelectTrigger className="tap-compact h-7 text-xs border-dashed"><SelectValue placeholder={tr("Nessuno")} /></SelectTrigger>
                  <SelectContent>
                    {staff.map((s: any) => (
                      <SelectItem key={s.id} value={s.id} className="text-xs">{s.first_name} {s.last_name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <div className="flex items-center gap-1 mb-0.5">
                  <Phone className="h-3 w-3 text-muted-foreground" />
                  <Label className="text-xs text-muted-foreground">{tr("Call Center")}</Label>
                </div>
                <Select
                  value={(contact as any).call_center_id || ""}
                  onValueChange={(v) => updateField.mutate({ field: "call_center_id", value: v || null })}
                  disabled={!contactAccess.assign}
                >
                  <SelectTrigger className="tap-compact h-7 text-xs border-dashed"><SelectValue placeholder={tr("Nessuno")} /></SelectTrigger>
                  <SelectContent>
                    {callCenterUsers.map((s: any) => (
                      <SelectItem key={s.id} value={s.id} className="text-xs">{s.first_name} {s.last_name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Tags / Etichette */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <Label className="text-xs text-muted-foreground">{tr("Etichette ({n})", { n: (contact.tags || []).length })}</Label>
                {(contact.tags?.length ?? 0) > 2 && (
                  <button type="button" className="ml-auto mr-2 text-xs text-primary hover:underline"
                    aria-expanded={expandedTags === id} onClick={() => setExpandedTags(expandedTags === id ? null : id ?? null)}>
                    {expandedTags === id ? tr("Mostra meno") : `+${contact.tags.length - 2} · ${tr("Mostra tutte")}`}
                  </button>
                )}
                {canEditContacts && (
                <Popover open={tagPopoverOpen} onOpenChange={setTagPopoverOpen}>
                  <PopoverTrigger asChild>
                    <Button aria-label={tr("Aggiungi")} variant="ghost" size="icon" className="h-5 w-5">
                      <Plus className="h-3 w-3" />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent className="w-64 p-0" align="end">
                    <div className="p-2">
                    <TagSelector
                      selectedTags={contact.tags || []}
                      onTagsChange={async (tags) => {
                        updateField.mutate({ field: "tags", value: tags });
                        // Sync new tags to linked opportunities
                        if (tags.length > 0 && id) {
                          await syncTagsToOpportunities(id, tags, companyId);
                          queryClient.invalidateQueries({ queryKey: ["marketing-opportunities"] });
                        }
                      }}
                    />
                    </div>
                  </PopoverContent>
                </Popover>
                )}
              </div>
              {(contact.tags || []).length > 0 && (
                <div className={expandedTags === id ? "flex max-h-32 flex-wrap gap-1 overflow-y-auto" : "grid grid-cols-2 gap-1"}>
                  {(expandedTags === id ? contact.tags : contact.tags.slice(0, 2)).map((tag: string) => (
                    <Badge key={tag} variant="secondary" className="min-w-0 max-w-full justify-self-start text-[11px] px-1.5 py-0 gap-1 h-5">
                      <span className="truncate" title={tag}>{tag}</span>
                      {canEditContacts && (
                      <X className="h-2.5 w-2.5 shrink-0 cursor-pointer max-sm:box-content max-sm:p-2 max-sm:-mr-1 max-sm:-my-1" onClick={async () => {
                        updateField.mutate({
                          field: "tags",
                          value: normalizeTagList(contact.tags).filter((currentTag) => currentTag !== normalizeTagName(tag)),
                        });
                        // Remove tag from linked opportunities too
                        if (id) {
                          await removeTagFromOpportunities(id, tag, companyId);
                          queryClient.invalidateQueries({ queryKey: ["marketing-opportunities"] });
                        }
                      }} />
                      )}
                    </Badge>
                  ))}
                </div>
              )}
            </div>

            {/* Left column tabs */}
            <Tabs defaultValue="all_fields" className="w-full">
              <TabsList className="w-full h-8 p-0.5">
                <TabsTrigger value="all_fields" className="tap-compact flex-1 text-xs h-7 lg:flex-auto lg:px-2">{tr("Tutti i campi")}</TabsTrigger>
                <TabsTrigger value="dnd" className="tap-compact flex-1 text-xs h-7 lg:flex-auto lg:px-2">DND</TabsTrigger>
                {/* Mobile: due schede. Azioni (automazioni sul contatto) e Listino
                    sono lavoro da scrivania. */}
                <TabsTrigger value="actions" className="flex-1 text-xs h-7 lg:flex-auto lg:px-2 max-lg:hidden">{tr("Azioni")}</TabsTrigger>
                <TabsTrigger value="listino" className="flex-1 text-xs h-7 lg:flex-auto lg:px-2 max-lg:hidden">{tr("Listino")}</TabsTrigger>
              </TabsList>

              <TabsContent value="listino" className="mt-2">
                {id && <ListinoClienteCard contactId={id} />}
              </TabsContent>

              <TabsContent value="all_fields" className="mt-2 space-y-2">
                <div className="relative">
                  <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3 w-3 text-muted-foreground" />
                  <Input
                    placeholder={tr("Cerca campi o valori")}
                    value={fieldSearch}
                    onChange={(e) => setFieldSearch(e.target.value)}
                    className="h-7 text-[11px] pl-7 pr-7"
                  />
                  <Filter className="absolute right-2 top-1/2 -translate-y-1/2 h-3 w-3 text-muted-foreground" />
                </div>

                {/* Collapsible: Contatto */}
                <GruppoAnagrafica defaultOpen ricerca={!!fieldSearch.trim()} hidden={!['Nome', 'Cognome', 'Email', 'Telefono', 'Data di nascita', 'Fonte', 'Tipo contatto'].some(corrisponde) && !perSezione.contatto.some(c => visibili.has(c))}>
                  <CollapsibleTrigger className="flex items-center gap-1 text-xs font-semibold w-full group py-1 hover:bg-muted/50 rounded px-1">
                    <ChevronDown className="h-3 w-3 transition-transform group-data-[state=closed]:-rotate-90" />
                    {tr("Contatto")}
                  </CollapsibleTrigger>
                  <CollapsibleContent className="px-1 space-y-0">
                    {corrisponde("Nome") && <InlineField label={tr("Nome")} value={contact.first_name} onSave={(v) => updateField.mutate({ field: "first_name", value: v })} disabled={!canEditContacts} />}
                    {corrisponde("Cognome") && <InlineField label={tr("Cognome")} value={contact.last_name || ""} onSave={(v) => updateField.mutate({ field: "last_name", value: v })} disabled={!canEditContacts} />}
                    {corrisponde("Email") && <InlineField label="Email" value={contact.email || ""} onSave={(v) => updateField.mutate({ field: "email", value: v })} type="email" disabled={!canEditContacts} />}
                    {corrisponde("Telefono") && <InlineField label={tr("Telefono")} value={contact.phone || ""} onSave={(v) => updateField.mutate({ field: "phone", value: v })} type="tel" disabled={!canEditContacts} />}
                    {corrisponde("Data di nascita") && <InlineField label={tr("Data di nascita")} value={contact.date_of_birth || ""} onSave={(v) => updateField.mutate({ field: "date_of_birth", value: v || null })} type="date" disabled={!canEditContacts} />}
                    {corrisponde("Fonte") && <InlineField label={tr("Fonte")} value={contact.source || ""} onSave={(v) => updateField.mutate({ field: "source", value: v })} disabled={!canEditContacts} />}
                    {corrisponde("Tipo contatto") && <InlineField
                      label={tr("Tipo contatto")}
                      value={contact.contact_type || "lead"}
                      onSave={(v) => updateField.mutate({ field: "contact_type", value: v })}
                      type="select"
                      options={["lead", "cliente", "partner", "fornitore", "altro"]}
                      disabled={!canEditContacts}
                    />}
                    {campiDi("contatto")}
                  </CollapsibleContent>
                </GruppoAnagrafica>

                {/* Collapsible: General Info */}
                <GruppoAnagrafica defaultOpen ricerca={!!fieldSearch.trim()} hidden={!['Azienda', 'Partita IVA', 'Codice fiscale', 'Indirizzo', 'Città', 'Provincia', 'Regione', 'CAP', 'Paese', 'Sito web'].some(corrisponde) && !perSezione.generali.some(c => visibili.has(c))}>
                  <CollapsibleTrigger className="flex items-center gap-1 text-xs font-semibold w-full group py-1 hover:bg-muted/50 rounded px-1">
                    <ChevronDown className="h-3 w-3 transition-transform group-data-[state=closed]:-rotate-90" />
                    {tr("Informazioni generali")}
                  </CollapsibleTrigger>
                  <CollapsibleContent className="px-1 space-y-0">
                    {corrisponde("Azienda") && <InlineField label={tr("Azienda")} value={contact.company_name || ""} onSave={(v) => updateField.mutate({ field: "company_name", value: v })} disabled={!canEditContacts} />}
                    {/* Codice fiscale e partita IVA (30/10/2026): c'erano nel database ma non nella scheda; i preventivi li prendono da qui. */}
                    {corrisponde("Partita IVA") && <InlineField label={tr("Partita IVA")} value={contact.vat_number || ""} onSave={(v) => updateField.mutate({ field: "vat_number", value: v.replace(/\s+/g, "").toUpperCase().replace(/^IT/, "") || null })} disabled={!canEditContacts} />}
                    {corrisponde("Codice fiscale") && <InlineField label={tr("Codice fiscale")} value={contact.fiscal_code || ""} onSave={(v) => updateField.mutate({ field: "fiscal_code", value: v.replace(/\s+/g, "").toUpperCase() || null })} disabled={!canEditContacts} />}
                    {corrisponde("Indirizzo") && <InlineField label={tr("Indirizzo")} value={contact.address || ""} onSave={(v) => updateField.mutate({ field: "address", value: v })} disabled={!canEditContacts}
                      indirizzo
                      onSelectIndirizzo={(a) => {
                        const extra: Record<string, string | null> = {};
                        if (a.citta) extra.city = a.citta;
                        if (a.cap) extra.postal_code = a.cap;
                        // Provincia nuova: la regione si svuota e la ricalcola il trigger dalla provincia.
                        if (a.provincia && a.provincia !== (contact.province || "").trim().toUpperCase()) {
                          extra.province = a.provincia;
                          extra.region = null;
                        }
                        updateField.mutate({ field: "address", value: a.via || null, extra });
                      }}
                    />}
                    {corrisponde("Città") && <InlineField label={tr("Città")} value={contact.city || ""} onSave={(v) => updateField.mutate({ field: "city", value: v })} disabled={!canEditContacts}
                      comuneMode="comune"
                      onSelectComune={(c) => {
                        updateField.mutate({ field: "city", value: c.comune });
                        updateField.mutate({ field: "province", value: c.provinciaSigla });
                        updateField.mutate({ field: "region", value: c.regione });
                        if (!contact.postal_code) updateField.mutate({ field: "postal_code", value: c.cap });
                      }}
                    />}
                    {corrisponde("Provincia") && <InlineField label={tr("Provincia")} value={contact.province || ""} onSave={(v) => updateField.mutate({ field: "province", value: v })} disabled={!canEditContacts} />}
                    {corrisponde("Regione") && <InlineField label={tr("Regione")} value={(contact as any).region || ""} onSave={(v) => updateField.mutate({ field: "region", value: v })} disabled={!canEditContacts} />}
                    {corrisponde("CAP") && <InlineField label="CAP" value={contact.postal_code || ""} onSave={(v) => updateField.mutate({ field: "postal_code", value: v })} disabled={!canEditContacts}
                      comuneMode="cap"
                      onSelectComune={(c) => {
                        updateField.mutate({ field: "postal_code", value: c.cap });
                        updateField.mutate({ field: "city", value: c.comune });
                        updateField.mutate({ field: "province", value: c.provinciaSigla });
                        updateField.mutate({ field: "region", value: c.regione });
                      }}
                    />}
                    {corrisponde("Paese") && <InlineField label={tr("Paese")} value={contact.country || ""} onSave={(v) => updateField.mutate({ field: "country", value: v })} disabled={!canEditContacts} />}
                    {corrisponde("Sito web") && <InlineField label={tr("Sito web")} value={contact.website || ""} onSave={(v) => updateField.mutate({ field: "website", value: v })} disabled={!canEditContacts} />}
                    {campiDi("generali")}
                  </CollapsibleContent>
                </GruppoAnagrafica>

                {/* Campi personalizzati: quelli senza sezione scelta, più quelli delle «Informazioni aggiuntive» */}
                {(definizioni.isError || letturaCampi.isError) ? <div role="alert">{tr("Campi personalizzati non disponibili")} <Button size="sm" variant="outline" onClick={() => { if (definizioni.isError) void definizioni.refetch(); if (letturaCampi.isError) void letturaCampi.refetch(); }}>{tr("Riprova")}</Button></div>
                  : definizioni.isLoading || letturaCampi.isLoading ? <p role="status">{tr("Caricamento campi…")}</p>
                  : ([["aggiuntive", "Informazioni aggiuntive"], ["altri", "Campi personalizzati"]] as const).map(([sezione, titolo]) => perSezione[sezione].length > 0 && (
                  <GruppoAnagrafica key={sezione} defaultOpen ricerca={!!fieldSearch.trim()} hidden={!perSezione[sezione].some(c => visibili.has(c))}>
                    <CollapsibleTrigger className="flex items-center gap-1 text-xs font-semibold w-full group py-1 hover:bg-muted/50 rounded px-1">
                      <ChevronDown className="h-3 w-3 transition-transform group-data-[state=closed]:-rotate-90" />
                      {tr(titolo)}
                    </CollapsibleTrigger>
                    <CollapsibleContent className="px-1 space-y-0">{campiDi(sezione)}</CollapsibleContent>
                  </GruppoAnagrafica>
                ))}

                {modificaCampi && bozza.totale > 0 && (
                  <div className="sticky bottom-0 z-10 space-y-1 border-t bg-background py-2">
                    {bozza.errore && <p role="alert" className="text-xs text-destructive">{bozza.errore}</p>}
                    <div className="flex flex-wrap gap-1">
                      <Button type="button" size="sm" disabled={bozza.pending || !campiPronti} onClick={() => void salvaCampi()}>
                        {bozza.pending ? tr("Salvataggio…") : tr("Salva modifiche")} ({bozza.totale})
                      </Button>
                      <Button type="button" size="sm" variant="ghost" disabled={bozza.pending} onClick={bozza.annulla}>{tr("Annulla")}</Button>
                    </div>
                  </div>
                )}
                {!!fieldSearch.trim() && !visibili.size && !Object.keys(baseCampi).some(corrisponde) && definizioni.isSuccess && letturaCampi.isSuccess && <p role="status">{tr("Nessun campo trovato")}</p>}
                <div hidden={!!fieldSearch.trim()}>
                {/* Collapsible: Lead Score */}
                <Collapsible defaultOpen>
                  <CollapsibleTrigger className="flex items-center gap-1 text-xs font-semibold w-full group py-1 hover:bg-muted/50 rounded px-1">
                    <ChevronDown className="h-3 w-3 transition-transform group-data-[state=closed]:-rotate-90" />
                    {tr("Lead Score")}
                  </CollapsibleTrigger>
                  <CollapsibleContent className="px-1 space-y-2 pt-1">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted-foreground">{tr("Punteggio totale")}</span>
                      <span className="text-sm font-bold">{contact.lead_score ?? 0}/100</span>
                    </div>
                    <Progress value={contact.lead_score ?? 0} className="h-2" />
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted-foreground">{tr("ICP Score")}</span>
                      <span className="text-xs font-medium">{contact.icp_score ?? 0}/50</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted-foreground">{tr("ICP Tier")}</span>
                      <Badge variant={
                        contact.icp_tier === "A" ? "default" :
                        contact.icp_tier === "B" ? "secondary" : "outline"
                      } className="text-[10px] h-4 px-1.5">
                        {contact.icp_tier || "D"}
                      </Badge>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full h-7 text-xs gap-1 mt-1"
                      onClick={async () => {
                        if (!id || !companyId) return;
                        try {
                          // Fetch data for scoring
                          const [{ count: activitiesCount }, { count: oppsCount }, { data: openOpps }] = await Promise.all([
                            supabase.from("marketing_contact_activities").select("*", { count: "exact", head: true }).eq("contact_id", id),
                            supabase.from("marketing_opportunities").select("*", { count: "exact", head: true }).eq("contact_id", id).is("deleted_at", null),
                            supabase.from("marketing_opportunities").select("id").eq("contact_id", id).eq("status", "open").is("deleted_at", null),
                          ]);
                          const { data: recentActs } = await supabase.from("marketing_contact_activities")
                            .select("id").eq("contact_id", id)
                            .gte("created_at", new Date(Date.now() - 14 * 86400000).toISOString())
                            .limit(1);

                          const { calculateLeadScore, getIcpTier } = await import("@/utils/leadScoring");
                          const result = calculateLeadScore({
                            hasCompanyName: !!contact.company_name,
                            hasPhone: !!contact.phone,
                            hasAddress: !!contact.address,
                            source: contact.source,
                            city: contact.city,
                            icpOverride: null,
                            activitiesCount: activitiesCount || 0,
                            hasOpenOpportunity: (openOpps?.length || 0) > 0,
                            hasRecentActivity: (recentActs?.length || 0) > 0,
                            opportunitiesCount: oppsCount || 0,
                          });
                          const tier = getIcpTier(result.icpScore);
                          await supabase.from("marketing_contacts").update({
                            lead_score: result.leadScore,
                            icp_score: result.icpScore,
                            icp_tier: tier,
                            last_score_update: new Date().toISOString(),
                          }).eq("id", id).eq("company_id", companyId);
                          void refreshCrmContacts(queryClient, companyId, id);
                          toast.success(tr("Lead Score aggiornato: {leadScore}/100 (Tier {tier})", { leadScore: String(result.leadScore ?? ""), tier: String(tier ?? "") }));
                        } catch (err: any) {
                          toast.error(err.message || tr("Errore ricalcolo"));
                        }
                      }}
                    >
                      <RefreshCw className="h-3 w-3" /> {tr("Ricalcola")}
                    </Button>

                    {/* AI Score Silvio (FASE D) */}
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full h-7 text-xs gap-1 mt-1 border-violet-300 text-violet-700 hover:bg-violet-50"
                      onClick={async () => {
                        if (!id || !companyId) return;
                        try {
                          toast.info(tr("AI sta analizzando il contatto..."));
                          const { data, error } = await supabase.functions.invoke("ai-lead-score", {
                            body: { contact_id: id, company_id: companyId },
                          });
                          if (error) throw error;
                          if (!data?.success) throw new Error(data?.error ?? "Scoring fallito");
                          const sc = data.scored?.[0];
                          if (sc?.error) throw new Error(sc.error);
                          void refreshCrmContacts(queryClient, companyId, id);
                          toast.success(
                            `AI Score: ${sc?.score}/100 (${sc?.tier}) · ${sc?.next_action ?? ""}`,
                          );
                        } catch (err) {
                          toast.error(`AI: ${messaggioErrore(err)}`);
                        }
                      }}
                    >
                      <Sparkles className="h-3 w-3 text-violet-600" /> {tr("AI Score Silvio")}
                    </Button>

                    {/* AI Score result display */}
                    {contact.ai_score !== null && contact.ai_score !== undefined && (
                      <div className="mt-2 rounded border border-violet-200 bg-violet-50/50 p-2 space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-violet-700 font-medium flex items-center gap-1">
                            <Sparkles className="h-3 w-3" /> {tr("AI Score")}
                          </span>
                          <Badge variant="outline" className="text-[10px] h-4 px-1.5 bg-white">
                            {contact.ai_score}/100 · {contact.ai_score_tier ?? "—"}
                          </Badge>
                        </div>
                        {contact.ai_score_reasoning && (
                          <p className="text-[11px] text-violet-900 italic">
                            "{contact.ai_score_reasoning}"
                          </p>
                        )}
                        {contact.ai_next_action && (
                          <p className="text-[11px] text-violet-900">
                            <strong>{tr("Azione:")}</strong> {contact.ai_next_action}
                          </p>
                        )}
                      </div>
                    )}
                  </CollapsibleContent>
                </Collapsible>

                {/* Collapsible: Attribuzione UTM */}
                <Collapsible>
                  <CollapsibleTrigger className="flex items-center gap-1 text-xs font-semibold w-full group py-1 hover:bg-muted/50 rounded px-1">
                    <ChevronDown className="h-3 w-3 transition-transform group-data-[state=closed]:-rotate-90" />
                    {tr("Attribuzione")}
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    {companyId && id && (
                      <ContactAttributionTab contactId={id} companyId={companyId} />
                    )}
                  </CollapsibleContent>
                </Collapsible>

                {/* Created info */}
                <div className="pt-2 text-[10px] text-muted-foreground px-1 max-md:text-[11px]">
                  <p>{tr("Creato il: {valore}", { valore: format(new Date(contact.created_at), "dd MMM yyyy, HH:mm", { locale: dateFnsCampo() }) })}</p>
                  {contact.source && <p>{tr("Fonte: {source}", { source: String(etichettaFonte(contact.source) ?? "") })}</p>}
                </div>
              </div>
              </TabsContent>

              <TabsContent value="dnd" className="mt-2">
                <ContactDndTab
                  contact={contact}
                  onUpdate={(field, value, extra) => updateField.mutate({ field, value, extra })}
                />
              </TabsContent>

              <TabsContent value="actions" className="mt-2">
                <ContactActionsTab campi={customFields} pronti={definizioni.isSuccess && letturaCampi.isSuccess} valori={Object.fromEntries(customFields.map(c => [c.id, getFieldValue(c.id)]))} contact={contact} companyId={companyId!} />
              </TabsContent>
            </Tabs>
          </div>
  );

  const colonnaDiario = (
    <>
        {/* «Registra chiamata» è stato spostato nelle azioni di testata: qui non
            serve più una riga intera dedicata (recuperato spazio per la timeline). */}
        {/* Unified Timeline — min-h-0 così il timeline si restringe e scrolla
            invece di spingere il composer fuori dal contenitore (bug flexbox). */}
        <div className={cn("flex-1 min-h-0 overflow-hidden", compatta && !chatMobile && "overflow-y-auto")}>
          <UnifiedContactTimeline contactId={id!} companyId={companyId!} contactPhone={contact.phone} contactEmail={contact.email} />
        </div>

        {/* Message input bar */}
        {/* Mobile: senza telefono né email non c'è niente da scrivere (restavano
            «Template» e un avviso WhatsApp a quattro righe). */}
        <div className={cn("border-t shrink-0 bg-muted/20", compatta && !contact.phone && !contact.email && "hidden")}>
          {/* Selettore canale a pillole. Il canale attivo ha pillola piena +
              anello colorato; gli altri sono muti. Solo i canali disponibili
              per i recapiti del contatto (email/telefono). */}
          {/* Mobile: senza telefono resta solo l'email, una pillola da sola non sceglie niente. */}
          <div className={cn("flex items-center gap-1.5 px-3 pt-2.5 flex-wrap", compatta && !contact.phone && "hidden")}>
            {([
              contact.email && { key: "email" as const, icon: Mail, label: "Email", active: "bg-violet-100 text-violet-700 ring-1 ring-violet-300" },
              contact.phone && { key: "whatsapp" as const, icon: MessageSquare, label: "WhatsApp", active: "bg-emerald-100 text-emerald-700 ring-1 ring-emerald-300" },
              contact.phone && (isPlatformContext || (companyWa.data?.enabled && !companyWa.data.record_only)) && { key: "whatsapp_locale" as const, icon: MessageSquare, label: "WhatsApp QR Code", active: "bg-teal-100 text-teal-700 ring-1 ring-teal-300", title: isPlatformContext ? "WhatsApp QR Code della piattaforma" : "WhatsApp QR Code della tua azienda" },
              contact.phone && { key: "sms" as const, icon: Smartphone, label: "SMS", active: "bg-sky-100 text-sky-700 ring-1 ring-sky-300" },
            ].filter(Boolean) as Array<{ key: typeof messageChannel; icon: typeof Mail; label: string; active: string; title?: string }>).map((ch) => {
              const Icon = ch.icon;
              const isActive = messageChannel === ch.key;
              return (
                <button
                  key={ch.key}
                  type="button"
                  onClick={() => setMessageChannel(ch.key)}
                  title={ch.title}
                  className={cn(
                    "tap-compact inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-all",
                    isActive ? ch.active : "text-muted-foreground hover:bg-muted",
                  )}
                >
                  <Icon className="h-3.5 w-3.5" /> {ch.label}
                </button>
              );
            })}
          </div>
          {/* Riga contestuale: spiega il canale attivo (e per SMS/WA il limite). */}
          {messageChannel === "whatsapp_locale" && (
            <p className="px-3.5 pt-1.5 text-[11px] text-teal-700 flex items-center gap-1">
              <MessageSquare className="h-3 w-3 shrink-0" /> {tr(isPlatformContext ? "Canale non ufficiale · numeri piattaforma" : "Canale non ufficiale · numero WhatsApp della tua azienda")}
            </p>
          )}
          {messageChannel === "sms" && (
            <p className="px-3.5 pt-1.5 text-[11px] text-muted-foreground flex items-center justify-between">
              <span className="flex items-center gap-1"><Smartphone className="h-3 w-3" /> {tr("Messaggio breve")}</span>
              <span className={cn("tabular-nums", messageText.length > 160 && "text-amber-600 font-medium")}>{tr("{n} caratteri · {valore} SMS", { n: messageText.length, valore: Math.max(1, Math.ceil(messageText.length / 160)) })}</span>
            </p>
          )}
          {messageChannel === "email" && (
            <div className="px-3 pt-2 space-y-1.5">
              {/* Riga oggetto + toggle Cc/Ccn (stile Gmail) */}
              <div className="flex items-center gap-2">
                <Input
                  placeholder={tr("Oggetto email...")}
                  value={emailSubject}
                  onChange={(e) => setEmailSubject(e.target.value.slice(0, 200))}
                  className="border-0 bg-muted/50 shadow-none h-7 text-xs flex-1"
                />
                {/* Mobile no: copia e copia nascosta sono da scrivania. */}
                <div className="flex items-center gap-1.5 text-[10px] shrink-0 max-md:hidden max-md:text-[11px]">
                  {!emailCcVisible && (
                    <button
                      type="button"
                      className="text-blue-600 hover:underline font-medium"
                      onClick={() => setEmailCcVisible(true)}
                    >
                      {tr("+ Cc")}
                    </button>
                  )}
                  {!emailBccVisible && (
                    <button
                      type="button"
                      className="text-blue-600 hover:underline font-medium"
                      onClick={() => setEmailBccVisible(true)}
                    >
                      {tr("+ Ccn")}
                    </button>
                  )}
                </div>
              </div>
              {/* Cc input (visible only on toggle) */}
              {emailCcVisible && (
                <div className="flex items-center gap-1">
                  <Label className="text-[10px] uppercase tracking-wider text-muted-foreground w-8 shrink-0 max-md:text-[11px]">{tr("Cc")}</Label>
                  <Input
                    placeholder="email1@esempio.it, email2@esempio.it"
                    value={emailCc}
                    onChange={(e) => setEmailCc(e.target.value)}
                    className="border-0 bg-muted/50 shadow-none h-7 text-xs flex-1"
                  />
                  <button
                    type="button"
                    className="text-[10px] text-muted-foreground hover:text-foreground shrink-0 max-md:text-[11px]"
                    onClick={() => { setEmailCcVisible(false); setEmailCc(""); }}
                  >
                    {tr("Rimuovi")}
                  </button>
                </div>
              )}
              {/* Ccn (Bcc) input (visible only on toggle) */}
              {emailBccVisible && (
                <div className="flex items-center gap-1">
                  <Label className="text-[10px] uppercase tracking-wider text-muted-foreground w-8 shrink-0 max-md:text-[11px]">{tr("Ccn")}</Label>
                  <Input
                    placeholder="nascosti@esempio.it (gli altri non vedono questi)"
                    value={emailBcc}
                    onChange={(e) => setEmailBcc(e.target.value)}
                    className="border-0 bg-muted/50 shadow-none h-7 text-xs flex-1"
                  />
                  <button
                    type="button"
                    className="text-[10px] text-muted-foreground hover:text-foreground shrink-0 max-md:text-[11px]"
                    onClick={() => { setEmailBccVisible(false); setEmailBcc(""); }}
                  >
                    {tr("Rimuovi")}
                  </button>
                </div>
              )}
            </div>
          )}
          <div className="flex items-start px-3 pb-2.5 pt-1.5 gap-2">
            {/* Template picker — applica già le variabili; per email imposta
                oggetto+testo, per sms e WA locale imposta il testo. Non sul
                WhatsApp ufficiale: lì i modelli sono quelli approvati da Meta,
                nel «Testo libero / Template» del compositore — due pulsanti
                «Template» uno accanto all'altro confondevano (25/09/2026). */}
            {messageChannel !== "whatsapp" && <MessageTemplatePicker
              channel={messageChannel === "whatsapp_locale" ? "whatsapp" : messageChannel}
              vars={buildTemplateVars({
                firstName: contact.first_name,
                lastName: contact.last_name,
                email: contact.email,
                phone: contact.phone,
                city: contact.city,
                address: contact.address,
                companyName: effectiveCompany?.name,
                custom: waContactFields,
              })}
              onInsert={({ subject, body }) => {
                if (messageChannel === "email" && subject != null) setEmailSubject(subject.slice(0, 200));
                setMessageText(body.slice(0, 5000)); // vale anche per whatsapp_locale
              }}
              align="start"
              triggerClassName="tap-compact h-9 md:h-7 gap-1.5 text-xs shrink-0 max-md:w-9 max-md:px-0"
              soloIconaSuTelefono
            />}
            {messageChannel === "whatsapp" ? (
              <WhatsAppComposer
                phone={contact.phone}
                isSending={sendMessage.isPending}
                className="flex-1"
                contactFields={waContactFields}
                onSend={async ({ waNumberId, content, template, idempotencyKey }) => {
                  await sendMessage.mutateAsync({
                    channel: "whatsapp",
                    content,
                    wa_number_id: waNumberId,
                    idempotency_key: idempotencyKey,
                    template,
                  });
                }}
              />
            ) : messageChannel === "whatsapp_locale" ? (
              <>
                {!isPlatformContext && companyWa.data?.record_only && <p className="text-xs text-muted-foreground" role="status">WhatsApp QR Code è disponibile soltanto dalle schede autorizzate. Scegli esplicitamente un altro canale per questo invio.</p>}
                <TestoCheCresce
                  minRighe={righeMessaggio}
                  maxAltezza={altezzaMassimaMessaggio}
                  placeholder={tr("Scrivi il messaggio WhatsApp…")}
                  disabled={!isPlatformContext && !canSendCompanyLocal}
                  aria-label={`${tr("Scrivi un messaggio")} · WhatsApp QR Code`}
                  value={messageText}
                  onChange={(e) => setMessageText(e.target.value.slice(0, 4096))}
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendWaLocale(); } }}
                  className="border bg-background shadow-none text-sm leading-relaxed py-2 flex-1"
                />
                <Button
                  size="icon"
                  className="h-9 w-9 shrink-0 self-end bg-teal-600 hover:bg-teal-700"
                  aria-label={`${tr("Invia messaggio")} · WhatsApp QR Code`}
                  disabled={!messageText.trim() || waLocaleSending || (!isPlatformContext && !canSendCompanyLocal)}
                  onClick={sendWaLocale}
                >
                  {waLocaleSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                </Button>
              </>
            ) : (
              <>
                <TestoCheCresce
                  minRighe={righeMessaggio}
                  maxAltezza={altezzaMassimaMessaggio}
                  placeholder={messageChannel === "email" ? tr("Scrivi l'email…") : tr("Scrivi l'SMS…")}
                  value={messageText}
                  onChange={(e) => setMessageText(e.target.value.slice(0, 5000))}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey && messageText.trim() && !sendMessage.isPending) {
                      e.preventDefault();
                      const cc = messageChannel === "email" ? parseEmailList(emailCc) : undefined;
                      const bcc = messageChannel === "email" ? parseEmailList(emailBcc) : undefined;
                      sendMessage.mutate({
                        channel: messageChannel,
                        content: messageText.trim(),
                        subject: messageChannel === "email" ? emailSubject.trim() || undefined : undefined,
                        cc, bcc,
                      });
                    }
                  }}
                  className="border bg-background shadow-none text-sm leading-relaxed py-2 flex-1"
                />
                <Button aria-label={tr("Invia")}
                  size="icon"
                  className="h-9 w-9 shrink-0 self-end"
                  disabled={!messageText.trim() || sendMessage.isPending}
                  onClick={() => {
                    const cc = messageChannel === "email" ? parseEmailList(emailCc) : undefined;
                    const bcc = messageChannel === "email" ? parseEmailList(emailBcc) : undefined;
                    sendMessage.mutate({
                      channel: messageChannel,
                      content: messageText.trim(),
                      subject: messageChannel === "email" ? emailSubject.trim() || undefined : undefined,
                      cc, bcc,
                    });
                  }}
                >
                  {sendMessage.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                </Button>
              </>
            )}
          </div>
          {messageChannel !== "whatsapp" && !compatta && (
            <p className="px-3 pb-2 text-right text-xs text-muted-foreground">{tr("Invio per spedire, Maiusc+Invio per andare a capo")}</p>
          )}

        </div>
    </>
  );

  const contenutoPannello = (
            <div className="p-2.5 lg:p-1">
              {/* Tracking panel — resoconto storico attribuzione + richieste */}
              {rightTab === "tracking" && id && (
                <ContactTrackingPanel contactId={id} />
              )}

              {/* Documents panel */}
              {rightTab === "documents" && id && companyId && (
                <>
                {!isPlatformContext && companyWa.data && !companyWa.data.record_only && (
                  <ContactWaFiles companyId={companyId} contactId={id} />
                )}
                <MarketingDocumentsPanel
                  contactId={id}
                  companyId={companyId}
                  compact
                />
                </>
              )}

              {/* AI Conversations panel */}
              {rightTab === "ai_conversations" && id && (
                <ContactAIConversations contactId={id} />
              )}
              {rightTab === "calls" && id && (
                <ContactCallHistory contactId={id} customerId={contact.customer_profile_id} showActions={false} />
              )}

              {/* SMS Log panel */}
              {rightTab === "sms_log" && id && companyId && (
                <ContactSmsLog contactId={id} companyId={companyId} />
              )}

              {/* Activities panel - LinkedTasks (compatto: il pannello ha già
                  la sua intestazione, niente Card+titolo doppio) */}
              {rightTab === "activities" && id && companyId && (
                <div className="space-y-3">
                  <PlanimetrieAssociate companyId={companyId} tipo="contatto" schedaId={id} nascondiSeVuoto />
                  {/* Sopralluoghi del contatto (piano sopralluoghi, lotto 3). */}
                  <SopralluoghiVendita companyId={companyId} contactId={id} />
                  <LinkedTasks
                    contactId={id}
                    category="contatti"
                    companyId={companyId}
                    embedded
                  />
                  <LinkedRendersList contactId={id} />
                </div>
              )}

              {/* Notes panel */}
              {rightTab === "notes" && (
                <div className="space-y-2.5">
                  <TestoCheCresce
                    placeholder={tr("Scrivi una nota...")}
                    value={newNote}
                    onChange={(e) => setNewNote(e.target.value)}
                    minRighe={3} maxAltezza={280}
                    className="text-[11px]"
                  />
                  <Button
                    size="sm"
                    className="w-full h-7 text-[11px]"
                    // La nota va su marketing_contact_notes: la RLS chiede can_edit_marketing_contacts.
                    disabled={!newNote.trim() || addNote.isPending || !canEditContacts}
                    title={!canEditContacts ? (permissions.solaLettura ? tr("Sei in sola lettura") : tr("Non hai il permesso di modifica")) : undefined}
                    onClick={() => addNote.mutate(newNote.trim())}
                  >
                    <Plus className="h-3 w-3 mr-1" /> {tr("Aggiungi nota")}
                  </Button>
                  <div className="space-y-2 pt-1">
                    {notes.map((note: any) => (
                      <NotaModificabile
                        key={note.id}
                        nota={note}
                        compatta
                        className="rounded bg-muted/50 p-2 space-y-0.5"
                        puoModificare={puoModificareNota(note, {
                          userId: user?.id,
                          isAdmin: permissions.isAdmin,
                          puoModificareContatti: permissions.canEditMarketingContacts,
                          soloAssegnati: permissions.onlyAssigned,
                        })}
                        intestazione={
                          note.opportunity_id ? (
                            <Badge variant="outline" className="text-[9px] h-4 px-1.5 mb-0.5">{tr("Opportunità")}</Badge>
                          ) : null
                        }
                      />
                    ))}
                    {notes.length === 0 && (
                      <p className="text-[11px] text-muted-foreground text-center py-4">{tr("Nessuna nota")}</p>
                    )}
                  </div>
                </div>
              )}

              {/* Appointments panel */}
              {rightTab === "appointments" && id && companyId && (
                <ContactAppointmentsPanel
                  contactId={id}
                  companyId={companyId}
                  contactName={fullName}
                  calendars={calendarsList}
                  users={staffUsers}
                />
              )}

              {rightTab === "opportunities" && (
                <OpportunitiesPanel contactId={id!} companyId={companyId!} />
              )}

              {/* Quotes panel */}
              {rightTab === "quotes" && id && companyId && (
                <ContactQuotesPanel contactId={id} companyId={companyId} />
              )}

              {/* Invoices panel */}
              {rightTab === "invoices" && id && companyId && (
                <ContactInvoicesPanel contactId={id} companyId={companyId} />
              )}

              {/* Settings panel */}
              {rightTab === "settings" && (
                <div className="space-y-4">
                  <div>
                    <Label className="text-[11px] font-medium">{tr("Lingua preferita")}</Label>
                    <Select
                      value={(contact as any).preferred_language || "italiano"}
                      onValueChange={(val) => updateField.mutate({ field: "preferred_language", value: val })}
                    >
                      <SelectTrigger className="h-8 text-xs mt-1">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="italiano">{tr("Italiano")}</SelectItem>
                        <SelectItem value="inglese">{tr("Inglese")}</SelectItem>
                        <SelectItem value="tedesco">{tr("Tedesco")}</SelectItem>
                        <SelectItem value="francese">{tr("Francese")}</SelectItem>
                        <SelectItem value="spagnolo">{tr("Spagnolo")}</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <Label className="text-[11px] font-medium">{tr("Canale preferito")}</Label>
                    <Select
                      value={(contact as any).preferred_channel || "whatsapp"}
                      onValueChange={(val) => updateField.mutate({ field: "preferred_channel", value: val })}
                    >
                      <SelectTrigger className="h-8 text-xs mt-1">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="whatsapp">WhatsApp</SelectItem>
                        <SelectItem value="email">Email</SelectItem>
                        <SelectItem value="sms">SMS</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-3 pt-2 border-t">
                    <Label className="text-[11px] font-medium">{tr("Opt-out comunicazioni")}</Label>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <MessageSquare className="h-3.5 w-3.5 text-emerald-600" />
                        <span className="text-[11px]">WhatsApp</span>
                      </div>
                      <Switch
                        checked={(contact as any).optout_whatsapp || false}
                        onCheckedChange={(checked) => updateField.mutate({ field: "optout_whatsapp", value: checked })}
                      />
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Mail className="h-3.5 w-3.5 text-violet-600" />
                        <span className="text-[11px]">Email</span>
                      </div>
                      <Switch
                        checked={(contact as any).optout_email || false}
                        onCheckedChange={(checked) => updateField.mutate({ field: "optout_email", value: checked })}
                      />
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Smartphone className="h-3.5 w-3.5 text-blue-600" />
                        <span className="text-[11px]">SMS</span>
                      </div>
                      <Switch
                        checked={(contact as any).optout_sms || false}
                        onCheckedChange={(checked) => updateField.mutate({ field: "optout_sms", value: checked })}
                      />
                    </div>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Phone className="h-3.5 w-3.5 text-orange-600" />
                        <span className="text-[11px]">{tr("Chiamate")}</span>
                      </div>
                      <Switch
                        checked={(contact as any).optout_call || false}
                        onCheckedChange={(checked) => updateField.mutate({ field: "optout_call", value: checked })}
                      />
                    </div>
                    {(contact as any).unsubscribed && (
                      <div className="text-[10px] text-destructive flex items-center gap-1 mt-1 max-md:text-[11px]">
                        <AlertCircle className="h-3 w-3" />
                        {tr("Disiscritto il")} {(contact as any).unsubscribed_at ? format(new Date((contact as any).unsubscribed_at), "dd/MM/yyyy", { locale: dateFnsCampo() }) : tr("data sconosciuta")}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
  );

  const azione = kpis?.prossimaAzione ?? null;
  const appuntamento = kpis?.prossimoAppuntamento ?? null;
  const oggi = oggiRoma();
  const giorno = (ymd: string) => ymd.split("-").reverse().join("/");
  const inRitardo = !!azione?.next_action_date && azione.next_action_date < oggi;
  /** La prossima cosa da fare: una riga per l'azione e una per l'appuntamento, solo se ci sono. */
  const cosaFare = (azione || appuntamento) && (
    <div className="mt-2 divide-y divide-border/60 rounded-lg border px-2 text-xs max-md:bg-card">
      {azione && (
        <div className="flex items-center gap-2 py-1">
          <Bell className={cn("h-3.5 w-3.5 shrink-0", inRitardo ? "text-red-600" : "text-orange-600")} />
          <p className="min-w-0 flex-1">
            <span className={cn("font-medium", inRitardo && "text-red-700 dark:text-red-400")}>
              {azione.next_action}
              {azione.next_action_date && ` ${inRitardo ? tr("entro il {data}, in ritardo", { data: giorno(azione.next_action_date) }) : azione.next_action_date === oggi ? tr("oggi") : tr("entro il {data}", { data: giorno(azione.next_action_date) })}`}
            </span>
            {azione.name && <span className="text-muted-foreground"> · {azione.name}</span>}
          </p>
          <Button size="sm" variant="ghost" className="h-8 shrink-0 px-1.5 text-[11px] md:h-6" onClick={() => setRightTab("opportunities")}>{tr("Apri")}</Button>
        </div>
      )}
      {appuntamento && (
        <div className="flex items-center gap-2 py-1">
          <CalendarDays className="h-3.5 w-3.5 shrink-0 text-orange-600" />
          <p className="min-w-0 flex-1">
            <span className="font-medium">{tr("Appuntamento il {data}", { data: giorno(appuntamento.appointment_date) })}{appuntamento.appointment_time ? ` · ${appuntamento.appointment_time.slice(0, 5)}` : ""}</span>
            {appuntamento.title && <span className="text-muted-foreground"> · {appuntamento.title}</span>}
          </p>
          <Button size="sm" variant="ghost" className="h-8 shrink-0 px-1.5 text-[11px] md:h-6" onClick={() => setRightTab("appointments")}>{tr("Apri")}</Button>
        </div>
      )}
    </div>
  );

  return (
    // Altezza definita per il layout a colonne con scroll interno. In area admin
    // (contesto piattaforma) la top-bar + padding del <main> sono più alti, quindi
    // sottraiamo di più: senza, il composer in fondo veniva tagliato.
    // In azienda il layout blocca l'altezza su questa pagina (CompanyLayout):
    // h-full la riempie senza sforare, e cronologia e composer restano fermi.
    <div className={cn(
      "flex flex-col min-h-[calc(100dvh-8rem)] md:overflow-hidden md:max-lg:bg-background lg:gap-3",
      telefono && "eic-workspace",
      isPlatformContext ? "md:h-[calc(100dvh-8rem)]" : "md:h-full md:min-h-0",
      // Telefono: 188px = barra in alto (64) + margini di <main> (12 sopra, 112
      // sotto per la barra flottante). Tablet: 137px come le Opportunità
      // (barra 56, margini 2×24, riga «Powered by» 33).
      chatMobile && "h-[calc(100dvh-188px-env(safe-area-inset-top)-env(safe-area-inset-bottom))] min-h-0 md:h-[calc(100dvh-137px)]",
      // Dati e Collegati: la pagina finisce col contenuto (niente riquadro
      // bianco fino in fondo, e sul tablet niente altezza fissa che taglia).
      compatta && !chatMobile && "min-h-0 md:h-auto md:overflow-visible",
    )}>
      {/* empty:hidden → quando non ci sono problemi API il banner non rende nulla
          e il contenitore collassa, senza lasciare spazio bianco in cima. */}
      <div className="px-3 pt-2 empty:hidden">
        <ApiHealthBanner filter={["whatsapp", "email_marketing"]} />
      </div>

      {/* ══════════ HERO HEADER — full width ══════════
          Telefono e tablet: nome, azioni, la prossima cosa da fare, tre sezioni.
          Computer: una riga con chi è e come raggiungerlo, i numeri, la prossima cosa. */}
      <div className="shrink-0 border-b max-md:border-0 md:max-lg:bg-card lg:rounded-xl lg:border lg:bg-card lg:p-3">
        {/* ─── MOBILE — come la scheda di un'app contatti: nome, azioni, tre
            sezioni. Via la riga «indietro · 1/173 · ‹ ›» (la freccia c'è già
            nella barra in alto), i bottoni alti 48px e i quattro riquadri
            Score/Opp./Appunt./Attività: numeri che le sezioni ripetono. ─── */}
        <div className="lg:hidden space-y-2 px-3 pb-2 pt-1 max-md:space-y-3 max-md:px-0 max-md:pt-0">
          {telefono ? (
            <TestataScheda titolo={fullName || tr("Senza nome")} indietro={{ etichetta: tr("Torna ai contatti"), onClick: () => lasciaScheda(`${routePrefix}/contatti`) }}
              azioni={<><LogCallButton companyId={companyId} contactId={id} userId={user?.id} />{menuContatto}</>}
              nuovo={!isPlatformContext && <NewPreventivoMenu contactId={id ?? null} opportunityId={kpis?.opportunitaUnica} size="sm" label={tr("Nuovo preventivo")} />} />
          ) : (
          <div className="flex items-center gap-2.5">
            <Avatar className="h-10 w-10 shrink-0">
              <AvatarFallback className={cn("text-sm font-bold text-white", getAvatarColor(fullName))}>{initials || "?"}</AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-lg font-bold leading-tight">{fullName || tr("Senza nome")}</h1>
              <p className="truncate text-[11px] text-muted-foreground">
                {[contact.company_name !== fullName ? contact.company_name : null, contact.city, lastActivityLabel].filter(Boolean).join(" · ")}
              </p>
            </div>
            <LogCallButton companyId={companyId} contactId={id} userId={user?.id} className="tap-compact h-8 w-8 shrink-0 px-0 [&>span]:hidden [&>svg]:mr-0" />
            {menuContatto}
          </div>
          )}

          {telefono && <>
            <Tabs value={sezioneMobile} onValueChange={(v) => setSezioneMobile(v as typeof sezioneMobile)}>
              <WorkspaceTabs selected={sezioneMobile} label={tr("Sezioni della scheda")}
                items={[{ id: "attivita", label: tr("Attività") }, { id: "dati", label: tr("Dati") }, { id: "collegati", label: tr("Collegati") }]} />
            </Tabs>
            <p className="truncate text-xs text-muted-foreground">{[contact.company_name !== fullName ? contact.company_name : null, contact.city, lastActivityLabel].filter(Boolean).join(" · ")}</p>
          </>}

          {/* Azioni: solo i canali che il contatto ha, col loro nome. WhatsApp ed Email
              aprono lo scrittore qui sotto. */}
          {/* In «Attività» l'email si scrive già qui sotto: il posto serve alla cronologia. */}
          {telefono ? <AzioniPersonaTelefono inRiga telefono={contact.phone} email={sezioneMobile === "attivita" && contact.phone ? null : contact.email}
            naviga={linkNaviga({ via: contact.address, citta: contact.city, cap: contact.postal_code, provincia: contact.province })}
            onWhatsApp={() => { setSezioneMobile("attivita"); setMessageChannel(null); }}
            onEmail={() => { setSezioneMobile("attivita"); setMessageChannel("email"); }}
            onAppuntamento={!isPlatformContext && permissions.canViewMarketingAppointments && !permissions.solaLettura ? () => lasciaScheda(`${routePrefix}/calendario?fissa=${contact.id}`) : undefined} />
          : <div className="flex gap-1.5">
            {contact.phone && (
              <Button asChild variant="outline" className={AZIONE_TELEFONO}>
                <a href={`tel:${contact.phone}`}><Phone className="h-4 w-4" /> {tr("Chiama")}</a>
              </Button>
            )}
            {contact.phone && (
              <Button variant="outline" className={AZIONE_TELEFONO} onClick={() => { setSezioneMobile("attivita"); setMessageChannel(null); }}>
                <MessageSquare className="h-4 w-4" /> WhatsApp
              </Button>
            )}
            {contact.email && (
              <Button variant="outline" className={AZIONE_TELEFONO} onClick={() => { setSezioneMobile("attivita"); setMessageChannel("email"); }}>
                <Mail className="h-4 w-4" /> Email
              </Button>
            )}
            {!isPlatformContext && !telefono && (
              <div className="min-w-0 flex-1 [&>button]:w-full [&>a]:w-full">
                <NewPreventivoMenu contactId={id ?? null} opportunityId={kpis?.opportunitaUnica} size="sm" label={tr("Nuovo preventivo")} className="tap-compact h-9 px-3 text-[13px] shadow-none hover:translate-y-0" />
              </div>
            )}
          </div>}

          {kpis && kpis.openOppsCount > 0 && (
            <p className="text-[13px] leading-snug text-muted-foreground">
              <span className="font-semibold text-foreground tabular-nums">{kpis.openOppsCount}</span> {kpis.openOppsCount === 1 ? tr("opportunità aperta") : tr("opportunità aperte")}
              {" · "}<span className="font-semibold text-foreground tabular-nums">{euro(kpis.openValue)}</span>
            </p>
          )}
          {cosaFare}

          {!telefono && (
          <div className="grid grid-cols-3 gap-0.5 rounded-lg bg-muted p-0.5">
            {([
              ["attivita", "Attività"],
              ["dati", "Dati"],
              ["collegati", "Collegati"],
            ] as const).map(([chiave, etichetta]) => (
              <button
                key={chiave}
                type="button"
                aria-pressed={sezioneMobile === chiave}
                onClick={() => setSezioneMobile(chiave)}
                className={cn(
                  "tap-compact h-7 rounded-md text-xs font-medium transition-colors",
                  sezioneMobile === chiave ? "bg-background text-foreground shadow-sm" : "text-muted-foreground",
                )}
              >
                {etichetta}
              </button>
            ))}
          </div>
          )}
        </div>

        {/* ─── COMPUTER ─── */}
        {!compatta && <div>
          <TestataPersona
            onIndietro={() => lasciaScheda(`${routePrefix}/contatti`)}
            etichettaIndietro={tr("Torna ai contatti")}
            iniziali={initials || "?"}
            nome={fullName || tr("Senza nome")}
            tipo={
              <>
                {contact.contact_type && <Badge variant="outline" className="h-5 shrink-0 px-1.5 text-[10px] capitalize">{contact.contact_type}</Badge>}
                {aiScore != null && <Badge variant="outline" className="h-5 shrink-0 px-1.5 text-[10px]">AI {aiScore}/100{aiTier ? ` · ${aiTier}` : ""}</Badge>}
              </>
            }
            menu={menuContatto}
            contatti={
              <>
                {contact.company_name && contact.company_name !== fullName && <span>{contact.company_name}</span>}
                {contact.email && (
                  <a href={`mailto:${contact.email}`} className="inline-flex min-w-0 max-w-full items-center gap-1 transition-colors hover:text-primary">
                    <Mail className="h-3 w-3 shrink-0" /> <span className="truncate">{contact.email}</span>
                  </a>
                )}
                {contact.phone && (
                  <a href={`tel:${contact.phone}`} className="inline-flex items-center gap-1 transition-colors hover:text-primary">
                    <Phone className="h-3 w-3 shrink-0" /> {contact.phone}
                  </a>
                )}
                {contact.city && <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3 shrink-0" />{contact.city}</span>}
                {contact.customer_profile_id && (
                  <button type="button" className="inline-flex items-center gap-1 font-medium text-emerald-700 hover:underline dark:text-emerald-400" onClick={() => lasciaScheda(`/azienda/clienti/${contact.customer_profile_id}`)}>
                    <UserCheck className="h-3 w-3 shrink-0" />{tr("Già cliente: apri la scheda")}
                  </button>
                )}
              </>
            }
            azioni={
              <>
                {totalContacts > 1 && (
                  <div className="mr-1 flex items-center">
                    <Button variant="ghost" size="icon" className="h-9 w-7" disabled={!prevId} aria-label={tr("Contatto precedente")} onClick={() => prevId && lasciaScheda(`${routePrefix}/contatti/${prevId}`)}><ChevronLeft className="h-4 w-4" /></Button>
                    <span className="text-[11px] tabular-nums text-muted-foreground">{currentIdx >= 0 ? currentIdx + 1 : "?"}/{totalContacts}</span>
                    <Button variant="ghost" size="icon" className="h-9 w-7" disabled={!nextId} aria-label={tr("Contatto successivo")} onClick={() => nextId && lasciaScheda(`${routePrefix}/contatti/${nextId}`)}><ChevronRight className="h-4 w-4" /></Button>
                  </div>
                )}
                {contact.phone && (
                  <IconaScheda etichetta={tr("Chiama")}>
                    <Button asChild variant="outline" size="icon" className="h-9 w-9"><a href={`tel:${contact.phone}`} aria-label={tr("Chiama")}><Phone className="h-4 w-4" /></a></Button>
                  </IconaScheda>
                )}
                {contact.email && (
                  <IconaScheda etichetta="Email">
                    <Button variant="outline" size="icon" className="h-9 w-9" aria-label="Email" onClick={() => setMessageChannel("email")}><Mail className="h-4 w-4" /></Button>
                  </IconaScheda>
                )}
                {contact.phone && (
                  <IconaScheda etichetta={preferLocal ? "WhatsApp QR Code" : "WhatsApp"}>
                    <Button variant="outline" size="icon" className="h-9 w-9" aria-label={preferLocal ? "WhatsApp QR Code" : "WhatsApp"} onClick={() => setMessageChannel(null)}><MessageSquare className="h-4 w-4" /></Button>
                  </IconaScheda>
                )}
                <IconaScheda etichetta={tr("Appuntamento")}>
                  <Button variant="outline" size="icon" className="h-9 w-9" aria-label={tr("Appuntamento")} onClick={() => setRightTab("appointments")}><CalendarDays className="h-4 w-4" /></Button>
                </IconaScheda>
                <LogCallButton companyId={companyId} contactId={id} userId={user?.id} className="gap-1.5 h-9" />
              {/* Arricchimento scraper — SOLO piattaforma: sito+VIES+firmografici */}
              {isPlatformContext && (
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1.5 h-9"
                  disabled={enriching}
                  onClick={openEnrichSetup}
                  title={tr("Scraping sito + VIES (visura light) + firmografici e PEC. Prima verifichi il sito, poi il motore compila i campi vuoti del contatto.")}
                >
                  {enriching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Radar className="h-3.5 w-3.5" />} {tr("Arricchisci")}
                </Button>
              )}
              {isPlatformContext && !contact.email && (
                <Button variant="outline" size="sm" className="gap-1.5 h-9" disabled={findingEmail} onClick={runFindEmail} title={tr("Cerca l'email dal sito o la deduce dal dominio (verifica MX)")}>
                  {findingEmail ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <AtSign className="h-3.5 w-3.5" />} {tr("Trova email")}
                </Button>
              )}
              {isPlatformContext && contact.email && (
                <Button variant="outline" size="sm" className="gap-1.5 h-9" disabled={verifyingEmail} onClick={runVerifyEmail} title={tr("Verifica che l'email sia valida e consegnabile (sintassi + MX)")}>
                  {verifyingEmail ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <AtSign className="h-3.5 w-3.5" />} {tr("Verifica email")}
                  {emailStatus === "valid" && <span className="text-emerald-600">✓</span>}
                  {emailStatus === "mx_ok" && <span className="text-emerald-600">✓</span>}
                  {(emailStatus === "invalid" || emailStatus === "no_mx") && <span className="text-red-600">✗</span>}
                </Button>
              )}
                {/* Solo area azienda: nel CRM di piattaforma i preventivi non esistono. */}
                {!isPlatformContext && <NewPreventivoMenu contactId={id ?? null} opportunityId={kpis?.opportunitaUnica} size="sm" label={tr("Preventivo")} />}
              </>
            }
          />
          <RigaNumeri
            numeri={[
              { label: tr("Opportunità aperte"), value: kpis?.openOppsCount ?? "—", sub: !kpis ? undefined : kpis.totalOpps === 0 ? tr("Nessuna opportunità") : tr("su {n} in tutto", { n: kpis.totalOpps }), onClick: () => setRightTab("opportunities") },
              { label: tr("Valore aperto"), value: kpis ? euro(kpis.openValue) : "—", sub: kpis?.wonOppsCount ? tr("già vinti {importo}", { importo: euro(kpis.wonValue) }) : undefined, onClick: () => setRightTab("opportunities") },
              { label: tr("Appuntamenti"), value: kpis?.apptsCount ?? "—", sub: !kpis ? undefined : appuntamento ? tr("prossimo il {data}", { data: giorno(appuntamento.appointment_date) }) : tr("nessuno in programma"), onClick: () => setRightTab("appointments") },
              { label: "Lead score", value: `${leadScore}/100`, sub: tr("Fascia {fascia}", { fascia: icpTier }) },
              { label: tr("Ultima attività"), value: lastActivityLabel, sub: tr("{n} attività", { n: activities.length }), onClick: () => setRightTab("activities") },
            ]}
          />
          {cosaFare}
        </div>}
      </div>

      {/* Mobile, sezione «Collegati»: i pannelli (opportunità, preventivi,
          appuntamenti, note…) come righe che aprono il foglio dal basso. Prima
          si raggiungevano solo dal bottone «Appunt.» e da una fila di pillole. */}
      {compatta && sezioneMobile === "collegati" && (
        <div className="divide-y divide-border">
          {contact.customer_profile_id && (
            <RigaMobile
              sinistra={<UserCheck className="h-4 w-4 shrink-0 text-emerald-600" />}
              titolo={tr("Scheda cliente")}
              className="py-3.5"
              onClick={() => lasciaScheda(`/azienda/clienti/${contact.customer_profile_id}`)}
            />
          )}
          {([
            { key: "opportunities", n: kpis?.totalOpps },
            { key: "quotes" },
            { key: "appointments", n: kpis?.apptsCount },
            { key: "notes" },
            { key: "activities" },
            { key: "calls" },
            { key: "documents" },
            { key: "invoices" },
          ] as { key: RightTab; n?: number }[]).map(({ key, n }) => {
            const tab = RIGHT_TABS.find((t) => t.key === key);
            if (!tab) return null;
            const Icona = tab.icon;
            return (
              <RigaMobile
                key={key}
                sinistra={<Icona className="h-4 w-4 shrink-0 text-muted-foreground" />}
                titolo={key === "appointments" ? tr("Appuntamenti") : tab.label}
                valore={n ? n : undefined}
                className="py-3.5"
                onClick={() => setRightTab(key)}
              />
            );
          })}
        </div>
      )}

      {/* Mobile: flex-none, se no col-reverse spingeva la sezione in fondo allo
          schermo. Non si nasconde mai: dentro c'è anche il foglio dei pannelli. */}
      <div className={cn("flex flex-1 flex-col-reverse lg:min-h-0 lg:flex-row lg:gap-3", compatta && (chatMobile ? "min-h-0" : "flex-none"))}>
      {/* Telefono e tablet: la sezione «Dati». Da computer l'anagrafica ha la sua colonna a sinistra. */}
      {compatta && <div className={cn("flex flex-col", sezioneMobile !== "dati" && "hidden")}>
        <ScrollArea className="flex-1">{colonnaDati}</ScrollArea>
      </div>}

      {/* ══════════ CENTER COLUMN — Timeline (Hero gestisce header/banner)
          Mobile: altezza limitata 60vh per non spingere troppo in basso l'anagrafica.
          Desktop: prende tutto lo spazio rimanente. */}
      {/* Mobile: in chat riempie lo schermo; senza scrittore è alta quanto la
          cronologia (con un tetto), non 60vh fissi di bianco. */}
      {compatta && <div className={cn("flex h-[60vh] min-h-0 min-w-0 flex-1 flex-col", compatta && (chatMobile ? "h-auto" : "h-auto max-h-[62vh] flex-none"), compatta && sezioneMobile !== "attivita" && "hidden")}>
        {colonnaDiario}
      </div>}

      {/* ══════════ RIGHT SIDEBAR ══════════ */}
      {/* Telefono e tablet: foglio dal basso. Da computer è la colonna destra, qui sotto.
          Prima era hidden md:flex → su mobile la quick action "Appunt." non
          produceva nulla e i 10 pannelli (Documenti, Note, Opportunità…) erano
          irraggiungibili da telefono. */}
      {compatta && rightPanelOpen && (
        <>
          {/* Backdrop solo mobile: tap fuori = chiudi */}
          <div className="fixed inset-0 z-40 bg-black/40" onClick={() => setRightTab(null)} aria-hidden="true" />
          {/* Mobile: alto quanto il contenuto (fino all'85%) e scorre tutto il
              foglio; a 72dvh fissi «Nessun preventivo» stava su mezzo schermo bianco. */}
          <div className={cn("fixed inset-x-0 bottom-0 z-50 flex h-[72dvh] flex-col rounded-t-2xl border-t bg-background shadow-2xl", compatta && "h-auto max-h-[85dvh] overflow-y-auto pb-[env(safe-area-inset-bottom)]")}>
          {/* Panel header */}
          <div className={cn("h-11 border-b flex items-center justify-between px-3 shrink-0", compatta && "sticky top-0 z-10 bg-background")}>
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium">
                {/* Compatta: stesso nome della riga toccata in «Collegati». */}
                {compatta && rightTab === "appointments" ? tr("Appuntamenti") : RIGHT_TABS.find(t => t.key === rightTab)?.label}
              </span>
              {rightTab === "documents" && (
                <Button variant="ghost" size="sm" className="h-6 text-[10px] text-primary max-md:text-[11px]">
                  <Plus className="h-3 w-3 mr-0.5" /> {tr("Aggiungi")}
                </Button>
              )}
            </div>
            <Button aria-label={tr("Chiudi")} variant="ghost" size="icon" className="h-6 w-6" onClick={() => setRightTab(null)}>
              <X className="h-3.5 w-3.5" />
            </Button>
          </div>

          {/* Mobile no: la fila di pillole per passare da un pannello all'altro
              ripeteva le righe della sezione «Collegati». */}

          <ScrollArea className="flex-1">{contenutoPannello}</ScrollArea>
          </div>
        </>
      )}

      {!compatta && (
        <ColonneScheda
          className="min-h-0 flex-1"
          sezioni={SEZIONI.map((z) => ({ ...z, conteggio: z.key === "opportunities" ? kpis?.totalOpps : z.key === "appointments" ? kpis?.apptsCount : z.key === "notes" ? notes.length : undefined }))}
          attiva={rightTab ?? "opportunities"}
          onCambia={(k) => scegliRightTab(k as SezioneContatto)}
          aperto={destraAperta}
          onAperto={setDestraAperta}
          anagrafica={colonnaDati}
          diario={colonnaDiario}
        >
          {contenutoPannello}
        </ColonneScheda>
      )}

      {/* Merge dialog */}
      <ContactMergeDialog
        open={mergeOpen}
        onOpenChange={setMergeOpen}
        sourceContact={contact ? { id: contact.id, first_name: contact.first_name || "", last_name: contact.last_name || "", email: contact.email || undefined, phone: contact.phone || undefined } : null}
        companyId={companyId!}
        onMerged={(keepId) => {
          // Se il contatto corrente è stato fuso via, vai sul sopravvissuto.
          if (keepId !== contact?.id) navigate(`${routePrefix}/contatti/${keepId}`);
        }}
      />

      {/* Delete confirmation */}
      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Eliminare questo contatto?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {tr("Questa azione è irreversibile. Tutti i dati associati verranno eliminati.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => deleteContact.mutate()}
            >
              {tr("Elimina")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Pre-flight arricchimento: verifica/trova il sito PRIMA dello scraping */}
      <Dialog open={enrichSetupOpen} onOpenChange={setEnrichSetupOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Radar className="h-4 w-4 text-orange-600" /> {tr("Arricchisci contatto")}</DialogTitle>
            <DialogDescription className="text-xs">
              {tr("Controlla che il sito sia quello giusto (o cercalo dal nome): lo scraping legge email, telefoni e P.IVA da lì. VIES e registri usano la P.IVA. I campi vuoti del contatto verranno compilati.")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <Label className="text-[10px] uppercase tracking-wider text-muted-foreground max-md:text-[11px]">{tr("Ragione sociale")}</Label>
              <Input value={enrichName} onChange={(e) => setEnrichName(e.target.value)} placeholder={tr("Es. Rossi Costruzioni SRL")} className="h-8 text-xs" />
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] uppercase tracking-wider text-muted-foreground max-md:text-[11px]">{tr("Sito web")}</Label>
              <div className="flex gap-1.5">
                <Input value={enrichWebsite} onChange={(e) => setEnrichWebsite(e.target.value)} placeholder="https://…" className="h-8 text-xs flex-1" />
                {enrichWebsite.trim() && (
                  <Button asChild variant="outline" size="sm" className="h-8 px-2 text-xs shrink-0" title={tr("Apri il sito per controllarlo")}>
                    <a href={enrichWebsite.startsWith("http") ? enrichWebsite : `https://${enrichWebsite}`} target="_blank" rel="noreferrer"><Globe className="h-3.5 w-3.5" /></a>
                  </Button>
                )}
                <Button variant="outline" size="sm" className="h-8 text-xs shrink-0 gap-1" disabled={findingSite || !enrichName.trim()} onClick={findWebsite}>
                  {findingSite ? <Loader2 className="h-3 w-3 animate-spin" /> : <Search className="h-3 w-3" />} {tr("Cerca sito")}
                </Button>
              </div>
              {siteCandidates !== null && (
                siteCandidates.length > 0 ? (
                  <div className="rounded-md border divide-y mt-1">
                    {siteCandidates.map((c) => (
                      <button
                        key={c.domain}
                        type="button"
                        onClick={() => setEnrichWebsite(c.url)}
                        className={cn(
                          "w-full flex items-center gap-2 px-2 py-1.5 text-left text-xs hover:bg-muted/60 transition-colors",
                          enrichWebsite === c.url && "bg-orange-50",
                        )}
                      >
                        <Globe className="h-3 w-3 shrink-0 text-muted-foreground" />
                        <span className="font-medium shrink-0">{c.domain}</span>
                        <span className="text-muted-foreground truncate flex-1">{c.title}</span>
                        <a
                          href={c.url} target="_blank" rel="noreferrer"
                          className="text-[10px] text-primary underline shrink-0 max-md:text-[11px]"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {tr("apri")}
                        </a>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-[11px] text-muted-foreground mt-1">{tr("Nessun candidato trovato: inserisci il sito a mano o vai di P.IVA.")}</p>
                )
              )}
            </div>
            <div className="space-y-1">
              <Label className="text-[10px] uppercase tracking-wider text-muted-foreground max-md:text-[11px]">P.IVA</Label>
              <Input value={enrichPiva} onChange={(e) => setEnrichPiva(e.target.value)} placeholder={tr("11 cifre (per VIES e registro imprese)")} className="h-8 text-xs" />
            </div>
            <p className="text-[10px] text-muted-foreground pt-1 max-md:text-[11px]">{tr("Basta uno dei tre campi; più ne dai, meglio incrocia.")}</p>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
              <Button size="sm" className="flex-1 gap-1.5 bg-orange-600 hover:bg-orange-700" disabled={enriching || (!enrichWebsite.trim() && !enrichPiva.trim() && !enrichName.trim())} onClick={runEnrich}>
                {enriching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Radar className="h-3.5 w-3.5" />} {tr("Avvia arricchimento")}
              </Button>
              {/* Visura/bilancio openapi (a parte perché consuma crediti openapi
                  e richiede la P.IVA): anagrafica camerale completa + bilancio + soci */}
              <Button
                size="sm"
                variant="outline"
                className="flex-1 gap-1.5 border-slate-300"
                disabled={visuraLoading || (enrichPiva.replace(/\D/g, "").length !== 11 && ((contact as { vat_number?: string | null })?.vat_number?.replace(/\D/g, "").length !== 11))}
                onClick={runVisura}
                title={tr("Scarica la visura camerale da openapi.it (bilancio, soci, PEC, ATECO…). Richiede P.IVA e consuma crediti openapi.")}
              >
                {visuraLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Building2 className="h-3.5 w-3.5" />} {tr("Visura / bilancio")}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Risultati arricchimento scraper (solo piattaforma) */}
      <Dialog open={enrichOpen} onOpenChange={setEnrichOpen}>
        <DialogContent className="max-w-lg max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Radar className="h-4 w-4 text-orange-600" /> {tr("Dati trovati dallo scraper")}</DialogTitle>
            <DialogDescription className="text-xs">
              {tr("Sito, VIES e registri pubblici. I campi vuoti del contatto sono stati compilati automaticamente.")}
            </DialogDescription>
          </DialogHeader>
          {enrichResult && (() => {
            const r = enrichResult as {
              vies?: { valid?: boolean; name?: string; address?: string };
              firmografici?: Record<string, unknown>;
              visura?: Record<string, unknown>;
              openapi_error?: string;
              emails?: string[]; phones?: string[];
              phones_classified?: Array<{ e164: string; type: "mobile" | "landline"; whatsapp: boolean }>;
              facebook_url?: string; instagram_url?: string; linkedin_url?: string;
              partita_iva?: string | null;
              site_partita_iva?: string | null;
              contact_updated?: string[];
              intent_signals?: Record<string, boolean> | string[];
              intent_score?: number;
            };
            // Coerenza sito↔azienda: se sul sito c'è una P.IVA, confrontala con
            // quella nota → conferma (o smentisce) che il sito è quello giusto.
            const knownPiva = enrichPiva.replace(/\s/g, "") || null;
            const sitePivaMatch = r.site_partita_iva && knownPiva
              ? (r.site_partita_iva.replace(/^IT/i, "") === knownPiva.replace(/^IT/i, "") ? "match" : "mismatch")
              : null;
            const row = (label: React.ReactNode, value: React.ReactNode) => (
              <div className="flex items-start gap-2 text-xs py-1 border-b border-border/40 last:border-0">
                <span className="w-32 shrink-0 text-muted-foreground">{label}</span>
                <span className="font-medium break-all">{value}</span>
              </div>
            );
            const SIGNAL_LABELS: Record<string, string> = {
              outdated_copyright: "sito con anno vecchio", not_mobile: "sito non mobile",
              no_https: "sito senza HTTPS", has_form: "ha un form contatti", no_website: "nessun sito",
            };
            const activeSignals = r.intent_signals && !Array.isArray(r.intent_signals)
              ? Object.entries(r.intent_signals).filter(([, v]) => v).map(([k]) => SIGNAL_LABELS[k] || k)
              : Array.isArray(r.intent_signals) ? r.intent_signals : [];
            const score = typeof r.intent_score === "number" ? r.intent_score : null;
            const scoreColor = score == null ? "" : score >= 75 ? "bg-red-100 text-red-700" : score >= 60 ? "bg-amber-100 text-amber-700" : "bg-slate-100 text-slate-600";
            const scoreLabel = score == null ? "" : score >= 75 ? "Lead caldo" : score >= 60 ? "Lead tiepido" : "Lead freddo";
            return (
              <div className="space-y-3">
                {score != null && (
                  <div className="flex items-center gap-2 rounded-md border bg-card px-2.5 py-2">
                    <Radar className="h-4 w-4 text-orange-600 shrink-0" />
                    <div className="flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold">{tr("Segnale d'acquisto")}</span>
                        <Badge className={cn("h-4 px-1.5 text-[10px]", scoreColor)}>{scoreLabel} · {score}/100</Badge>
                      </div>
                      {activeSignals.length > 0 && <p className="text-[10px] text-muted-foreground mt-0.5 max-md:text-[11px]">{activeSignals.join(" · ")}</p>}
                    </div>
                  </div>
                )}
                {sitePivaMatch === "match" && (
                  <div className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] text-emerald-800">
                    ✓ <b>{tr("Sito confermato")}</b>{tr(": la P.IVA pubblicata sul sito coincide con quella dell'azienda.")}
                  </div>
                )}
                {sitePivaMatch === "mismatch" && (
                  <div className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800">
                    ⚠️ <b>{tr("Verifica il sito")}</b>{tr(": sul sito c'è la P.IVA")} {r.site_partita_iva}{tr(", diversa da quella indicata (")}{knownPiva}{tr("). Potrebbe non essere il sito di questa azienda — controlla prima di fidarti dei recapiti trovati.")}
                  </div>
                )}
                {r.site_partita_iva && !knownPiva && (
                  <div className="rounded-md border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-[11px] text-sky-800">
                    {tr("ℹ️ P.IVA")} <b>{r.site_partita_iva}</b> {tr("rilevata dal sito e usata per VIES/registri.")}
                  </div>
                )}
                {r.contact_updated && r.contact_updated.length > 0 && (
                  <div className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] text-emerald-800">
                    {tr("✓ Compilati sul contatto:")} <b>{r.contact_updated.join(", ")}</b>
                  </div>
                )}
                {(r.vies || r.partita_iva) && (
                  <div>
                    <p className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 flex items-center gap-1 max-md:text-[11px]"><Building2 className="h-3 w-3" /> {tr("Anagrafica ufficiale (VIES)")}</p>
                    {r.partita_iva && row("P.IVA", <>{r.partita_iva} {r.vies?.valid === true ? <Badge className="ml-1 h-4 px-1 text-[9px] bg-emerald-100 text-emerald-700 hover:bg-emerald-100">{tr("valida")}</Badge> : r.vies?.valid === false ? <Badge variant="destructive" className="ml-1 h-4 px-1 text-[9px]">{tr("non valida")}</Badge> : null}</>)}
                    {r.vies?.name && row("Ragione sociale", r.vies.name)}
                    {r.vies?.address && row("Sede legale", r.vies.address)}
                  </div>
                )}
                {(() => {
                  const vis = r.visura as Record<string, unknown> | undefined;
                  if (!vis) return null;
                  const LABELS: Record<string, string> = {
                    ragione_sociale: "Ragione sociale", forma_giuridica: "Forma giuridica",
                    stato_attivita: "Stato attività", data_costituzione: "Costituita il",
                    capitale_sociale: "Capitale sociale", rea: "REA", codice_fiscale: "Codice fiscale",
                    sdi: "Codice SDI", pec: "PEC", ateco: "ATECO", ateco_desc: "Attività (ATECO)",
                    indirizzo: "Indirizzo", comune: "Comune", provincia: "Provincia", cap: "CAP",
                    dipendenti: "Dipendenti", fatturato: "Fatturato", utile: "Utile", anno_bilancio: "Anno bilancio",
                  };
                  const fmtMoneyIt = (n: number) => new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n);
                  const rows = Object.entries(LABELS)
                    .filter(([k]) => vis[k] != null && String(vis[k]).trim() !== "")
                    .map(([k]) => {
                      let val: React.ReactNode = String(vis[k]);
                      if ((k === "capitale_sociale" || k === "fatturato" || k === "utile") && typeof vis[k] === "number") val = fmtMoneyIt(vis[k] as number);
                      if (k === "pec") val = <a href={`mailto:${vis[k]}`} className="text-primary underline">{String(vis[k])}</a>;
                      return <div key={k}>{row(LABELS[k], val)}</div>;
                    });
                  const soci = Array.isArray(vis.soci) ? vis.soci as Array<{ nome?: string; ruolo?: string }> : [];
                  const amm = Array.isArray(vis.amministratori) ? vis.amministratori as Array<{ nome?: string; ruolo?: string }> : [];
                  if (rows.length === 0 && soci.length === 0 && amm.length === 0) return null;
                  return (
                    <div>
                      <p className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 flex items-center gap-1 max-md:text-[11px]"><Building2 className="h-3 w-3" /> {tr("Visura camerale (registro imprese)")}</p>
                      {rows}
                      {amm.length > 0 && row("Amministratori", <span className="flex flex-col gap-0.5">{amm.map((p, i) => <span key={i}>{p.nome}{p.ruolo ? ` — ${p.ruolo}` : ""}</span>)}</span>)}
                      {soci.length > 0 && row("Soci", <span className="flex flex-col gap-0.5">{soci.map((p, i) => <span key={i}>{p.nome}{p.ruolo ? ` — ${p.ruolo}` : ""}</span>)}</span>)}
                    </div>
                  );
                })()}
                {r.openapi_error && (
                  <div className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800">
                    {tr("⚠️ Dati camerali non disponibili —")} {r.openapi_error}
                    {/Wrong Token|non configurato|401/i.test(r.openapi_error) && (
                      <> {tr("Il servizio che fornisce visura, PEC e dati dell'azienda non è attivo: avvisa l'assistenza.")}</>
                    )}
                  </div>
                )}
                {((r.emails?.length ?? 0) > 0 || (r.phones_classified?.length ?? r.phones?.length ?? 0) > 0) && (() => {
                  const classified = r.phones_classified ?? (r.phones ?? []).map((e164) => ({ e164, type: "landline" as const, whatsapp: false }));
                  const mobiles = classified.filter((p) => p.type === "mobile");
                  const landlines = classified.filter((p) => p.type === "landline");
                  return (
                    <div>
                      <p className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 flex items-center gap-1 max-md:text-[11px]"><AtSign className="h-3 w-3" /> {tr("Recapiti trovati sul sito")}</p>
                      <p className="text-[10px] text-muted-foreground mb-1.5 italic max-md:text-[11px]">{tr("Numeri normalizzati e filtrati (esclusi P.IVA e sequenze non valide). Verifica sempre prima di contattare.")}</p>
                      {r.emails?.map((e) => <div key={e}>{row("Email", <a href={`mailto:${e}`} className="text-primary underline">{e}</a>)}</div>)}
                      {mobiles.map((p) => (
                        <div key={p.e164}>{row(
                          <span className="inline-flex items-center gap-1"><Smartphone className="h-3 w-3" /> {tr("Cellulare")}</span>,
                          <span className="inline-flex items-center gap-1.5 flex-wrap">
                            {p.e164}
                            <Badge className="h-4 px-1 text-[9px] bg-emerald-100 text-emerald-700 hover:bg-emerald-100 gap-0.5"><MessageSquare className="h-2.5 w-2.5" /> {tr("WhatsApp possibile")}</Badge>
                          </span>,
                        )}</div>
                      ))}
                      {landlines.map((p) => (
                        <div key={p.e164}>{row(
                          <span className="inline-flex items-center gap-1"><Phone className="h-3 w-3" /> {tr("Fisso")}</span>,
                          p.e164,
                        )}</div>
                      ))}
                      {mobiles.length === 0 && (
                        <p className="text-[11px] text-amber-700 mt-1">{tr("Nessun cellulare trovato: sul sito solo numeri fissi. Il cellulare (per WhatsApp) va cercato altrove.")}</p>
                      )}
                    </div>
                  );
                })()}
                {(r.facebook_url || r.instagram_url || r.linkedin_url) && (
                  <div>
                    <p className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 flex items-center gap-1 max-md:text-[11px]"><Globe className="h-3 w-3" /> {tr("Social")}</p>
                    {r.linkedin_url && row("LinkedIn", <a href={r.linkedin_url} target="_blank" rel="noreferrer" className="text-primary underline">{r.linkedin_url}</a>)}
                    {r.facebook_url && row("Facebook", <a href={r.facebook_url} target="_blank" rel="noreferrer" className="text-primary underline">{r.facebook_url}</a>)}
                    {r.instagram_url && row("Instagram", <a href={r.instagram_url} target="_blank" rel="noreferrer" className="text-primary underline">{r.instagram_url}</a>)}
                  </div>
                )}
                {activeSignals.length > 0 && (
                  <div>
                    <p className="text-[10px] uppercase tracking-wider font-semibold text-muted-foreground mb-1 max-md:text-[11px]">{tr("Segnali dal sito")}</p>
                    <div className="flex flex-wrap gap-1">{activeSignals.map((s) => <Badge key={s} variant="secondary" className="text-[10px] max-md:text-[11px]">{s}</Badge>)}</div>
                  </div>
                )}
                {!r.vies && !r.firmografici && (r.emails?.length ?? 0) === 0 && (r.phones?.length ?? 0) === 0 && !r.facebook_url && !r.instagram_url && !r.linkedin_url && (
                  <p className="text-xs text-muted-foreground py-2">{tr("Nessun dato aggiuntivo trovato. Prova ad aggiungere sito web o P.IVA al contatto e rilancia.")}</p>
                )}
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* Visura camerale openapi (bilancio, soci, PEC, ATECO…) */}
      <Dialog open={visuraOpen} onOpenChange={setVisuraOpen}>
        <DialogContent className="max-w-lg max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Building2 className="h-4 w-4 text-slate-600" /> {tr("Visura camerale")}</DialogTitle>
            <DialogDescription className="text-xs">{tr("Dati ufficiali dal registro imprese (openapi.it). I campi vuoti del contatto sono stati compilati.")}</DialogDescription>
          </DialogHeader>
          {visuraResult && (visuraResult.ok && visuraResult.fields ? (() => {
            const f = visuraResult.fields as Record<string, unknown>;
            const LABELS: Record<string, string> = {
              ragione_sociale: "Ragione sociale", forma_giuridica: "Forma giuridica", stato_attivita: "Stato attività",
              data_costituzione: "Costituita il", capitale_sociale: "Capitale sociale", rea: "REA", codice_fiscale: "Codice fiscale",
              sdi: "Codice SDI", pec: "PEC", ateco: "ATECO", ateco_desc: "Attività (ATECO)", indirizzo: "Indirizzo",
              comune: "Comune", provincia: "Provincia", cap: "CAP", dipendenti: "Dipendenti", fatturato: "Fatturato",
              utile: "Utile", anno_bilancio: "Anno bilancio",
            };
            const money = (n: number) => new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(n);
            const rowV = (label: string, value: React.ReactNode) => (
              <div className="flex items-start gap-2 text-xs py-1 border-b border-border/40 last:border-0">
                <span className="w-32 shrink-0 text-muted-foreground">{label}</span>
                <span className="font-medium break-all">{value}</span>
              </div>
            );
            const rows = Object.entries(LABELS).filter(([k]) => f[k] != null && String(f[k]).trim() !== "").map(([k]) => {
              let val: React.ReactNode = String(f[k]);
              if ((k === "capitale_sociale" || k === "fatturato" || k === "utile") && typeof f[k] === "number") val = money(f[k] as number);
              if (k === "pec") val = <a href={`mailto:${f[k]}`} className="text-primary underline">{String(f[k])}</a>;
              return <div key={k}>{rowV(LABELS[k], val)}</div>;
            });
            const soci = Array.isArray(f.soci) ? f.soci as Array<{ nome?: string; ruolo?: string }> : [];
            const amm = Array.isArray(f.amministratori) ? f.amministratori as Array<{ nome?: string; ruolo?: string }> : [];
            return (
              <div className="space-y-1">
                {visuraResult.contact_updated && visuraResult.contact_updated.length > 0 && (
                  <div className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] text-emerald-800 mb-2">
                    {tr("✓ Compilati sul contatto:")} <b>{visuraResult.contact_updated.join(", ")}</b>
                  </div>
                )}
                {rows}
                {amm.length > 0 && rowV("Amministratori", <span className="flex flex-col gap-0.5">{amm.map((p, i) => <span key={i}>{p.nome}{p.ruolo ? ` — ${p.ruolo}` : ""}</span>)}</span>)}
                {soci.length > 0 && rowV("Soci", <span className="flex flex-col gap-0.5">{soci.map((p, i) => <span key={i}>{p.nome}{p.ruolo ? ` — ${p.ruolo}` : ""}</span>)}</span>)}
                {rows.length === 0 && amm.length === 0 && soci.length === 0 && (
                  <p className="text-xs text-muted-foreground py-2">{tr("Nessun campo restituito da openapi per questa P.IVA.")}</p>
                )}
              </div>
            );
          })() : (
            <div className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-2 text-xs text-amber-800">
              {tr("⚠️ Visura non disponibile —")} {visuraResult.error}
              {/Wrong Token|non configurato|401/i.test(visuraResult.error || "") && (
                <> {tr("Il servizio che fornisce visura, bilancio e PEC non è attivo: avvisa l'assistenza.")}</>
              )}
            </div>
          ))}
        </DialogContent>
      </Dialog>
      </div>
    </div>
  );
});
MarketingContactDetail.displayName = "MarketingContactDetail";
export default MarketingContactDetail;
