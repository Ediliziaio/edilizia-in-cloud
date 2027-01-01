import { appuntiConChiamate, type Telefonata } from "./appuntiChiamate";
import { firmaNota } from "@/lib/marketing/autoreNota";
import { queryKeys } from "@/lib/queryKeys";
import { eScaduto } from "@/lib/preventivi/statoUnificato";
import { gruppoPreventivo } from "@/lib/quotes/riepilogoPreventivi";
import { regioneDaProvincia } from "@/lib/geo/provinceRegioni";
import { commercialValueVisible } from '@/lib/commercial/access';
import { useState, useRef, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useDebounce } from "@/hooks/useDebounce";
import { filtriRicercaContatti } from "@/lib/ricerca/ricercaContatti";
import { useAuth } from "@/contexts/AuthContext";
import { useUpdateOpportunity, useDeleteOpportunity, useCompanyStaff, useCompanySalespeople, useCompanyCallCenterUsers, useOpportunityNotes, useAddOpportunityNote, usePipelines } from "@/hooks/useOpportunitiesData";
import {
  useOpportunityCustomFields, useContactCustomFields,
  useContactFieldValues, useOpportunityFieldValues,
  useUpdateContact, useUpsertOpportunityFieldValues,
} from "@/hooks/useOpportunityDetailData";
import { useIsPlatformCrm } from "@/hooks/useIsPlatformCrm";
import { ServizioAedixFields } from "./ServizioAedixFields";
import { ConvertiClienteServizioDialog } from "./ConvertiClienteServizioDialog";
import { Dialog, DialogContent, DialogTitle, DialogDescription, DialogHeader, DialogFooter } from "@/components/ui/dialog";
import { SintesiTrattativa, dividiFasi, type VoceSintesi } from "./SintesiTrattativa";
import { useIsMobile } from "@/hooks/use-mobile";
import { formatTreasuryCurrency } from "@/lib/treasury";
import { NewPreventivoMenu } from "@/components/marketing/preventivi/NewPreventivoMenu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CampoIndirizzo } from "@/components/shared/CampoIndirizzo";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { REGION_OPTIONS } from "@/lib/italianRegions";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Checkbox } from "@/components/ui/checkbox";
import { TagSelector } from "@/components/marketing/TagSelector";
import { MotivoPerditaSelect } from "./MotivoPerditaSelect";
import { Badge } from "@/components/ui/badge";
import {
  Loader2, Trash2, StickyNote, FileText, CalendarDays, Activity,
  Settings2, User, Mail, Phone, UserPlus, DatabaseZap, RefreshCw, Folder,
  Pencil, ChevronDown, Trophy, MessageCircle, ExternalLink, History, Printer,
  ClipboardCheck, Handshake, ListChecks, MapPin,
} from "lucide-react";
import { CustomFieldInput } from "@/components/shared/CustomFieldInput";
import { serializeFieldValue } from "@/lib/custom-fields/values";
import { verifica, vuoto, regole } from "@/lib/custom-fields/anagrafica";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";
import { useMarketingRoutePrefix } from "@/hooks/useMarketingRoutePrefix";
import { cn } from "@/lib/utils";
import { syncTagsToContact, removeTagFromContact } from "@/hooks/useTagSync";
import { LinkedTasks } from "@/components/tasks/LinkedTasks";
import { useLossReasons } from "@/hooks/useLossReasons";
import { testoMotivoPerdita } from "@/lib/opportunita/motiviPerdita";
import { LinkedRendersList } from "@/components/render/LinkedRendersList";
import { MarketingDocumentsPanel } from "@/components/marketing/MarketingDocumentsPanel";
import { OpportunityAppointmentTab } from "@/components/opportunities/OpportunityAppointmentTab";
import { OpportunityQuotesTab } from "@/components/opportunities/OpportunityQuotesTab";
import { STATUS_OPTIONS, inferOpportunityStatusFromStage } from "@/types/opportunities";
import { usePermissions } from "@/hooks/usePermissions";
import { useFeatureFlags } from "@/hooks/useFeatureFlags";
import { SopralluoghiVendita } from "@/components/sopralluoghi/SopralluoghiVendita";
import { cleanPhone } from "@/lib/contactUtils";
import { QuickContactSendDialog, type QuickSendChannel } from "@/components/contacts/QuickContactSendDialog";
import { ContactActivityRegister } from "@/components/contacts/ContactActivityRegister";
import { EsitoOpportunita, type ModalitaEsito } from "./EsitoOpportunita";
import { oraRoma, richiamo, regolaCampo, visibili } from "./regolePopup";
import { ModelloOpportunita } from "./ModelloOpportunita";
import { RIQUADRO, TITOLO_SEZIONE } from "./stileSezioni";
import { Clock3, Copy, MessageSquare, PhoneOutgoing } from "lucide-react";
import { getAddedTags, getRemovedTags, normalizeTagList } from "@/lib/marketingTags";
import { useSoftphoneOptional } from "@/components/telephony/SoftphoneProvider";
import { NotaModificabile } from "@/components/marketing/NotaModificabile";
import { puoModificareNota } from "@/lib/marketing/modificaNota";
import { idModuloDaFonte, origineOpportunita, type DatiOrigine } from "@/lib/origineOpportunita";
import { OpportunityPrintSheet } from "@/components/opportunities/OpportunityPrintSheet";
import { costruisciSchedaStampa } from "@/lib/opportunita/schedaStampa";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  opportunity: any;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  stages: { id: string; name: string; auto_status?: string | null }[];
  initialTab?: string;
  canEdit?: boolean;
}

type Tab = "details" | "notes" | "appointments" | "registro" | "activities" | "documents" | "quotes" | "sopralluoghi";

// Stile condiviso dei select del form: stesso look degli input (bordo visibile +
// sfondo bianco + hover), così il campo si legge chiaramente come selezionabile
// anche quando è vuoto (es. Venditore/Follower/Call Center non assegnati).
// I `!` forzano il bordo: un reset globale `button { border: 0 }` (non in layer)
// azzerava il bordo dei trigger Radix, che sono <button>, mentre gli <input>
// restavano bordati — da qui l'incoerenza visiva.
const COLORE_STATO: Record<string, string> = {
  open: "border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-200",
  won: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200",
  lost: "border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-200",
  abandoned: "bg-muted text-muted-foreground",
};

const SELECT_TRIGGER_CLS =
  "h-10 sm:h-9 text-left text-sm !border !border-solid !border-input bg-background hover:!border-primary/60 hover:bg-accent/40 transition-colors";

// Mobile: le schede che restano nella fila. Appuntamento si apre dall'icona in
// alto; attività, documenti e preventivi dal computer o dalla scheda contatto.
// Il commerciale fa il sopralluogo dal telefono: la scheda c'è anche lì.
const MOBILE_TABS = new Set<string>(["details", "registro", "notes", "sopralluoghi"]);

export function OpportunityDetailDialog(props: Props) {
  const { effectiveCompany, user, viewAsUserId } = useAuth();
  if (!props.open || !props.opportunity || props.opportunity.company_id !== effectiveCompany?.id) return null;
  return <SchedaOpportunita key={[effectiveCompany?.id, user?.id, viewAsUserId, props.opportunity.id].join(":")} {...props} />;
}

function SchedaOpportunita({ opportunity, open, onOpenChange, stages, initialTab, canEdit = true }: Props) {
  const tr = useT();
  const telefono = useIsMobile(640);
  const navigate = useNavigate();
  // Rotte relative al contesto: dall'hub admin si resta su /admin/marketing
  // (prima si finiva su /azienda/* perdendo il PlatformCompanyProvider).
  const routePrefix = useMarketingRoutePrefix();
  const { effectiveCompany, user, viewAsUserId } = useAuth();
  const companyId = effectiveCompany?.id;
  const isPlatformCrm = useIsPlatformCrm();
  const permissions = usePermissions();
  const { isFeatureEnabled } = useFeatureFlags();
  const baseEditOpportunity = canEdit && !permissions.isLoading && !permissions.loadError && !permissions.solaLettura && permissions.canEditMarketingOpportunities;
  const canEditOpportunity = baseEditOpportunity && opportunity?.commercial_access?.edit !== false;
  const canEditContact = canEditOpportunity && permissions.canEditMarketingContacts;
  const canAssignOpportunity = baseEditOpportunity && opportunity?.commercial_access?.assign !== false;
  const canMoveOpportunity = baseEditOpportunity && opportunity?.commercial_access?.move !== false;
  const canDeleteOpportunity = baseEditOpportunity && opportunity?.commercial_access?.delete !== false;
  const canSeeValue = opportunity ? commercialValueVisible(opportunity) : false;
  // Chi può correggere una nota: le proprie, o tutte se vede tutti i clienti.
  const chiModificaNote = {
    userId: user?.id,
    isAdmin: permissions.isAdmin,
    puoModificareContatti: permissions.canEditMarketingContacts,
    soloAssegnati: permissions.onlyAssigned,
  };
  const queryClient = useQueryClient();
  const softphone = useSoftphoneOptional();
  const [dialogo,setDialogo] = useState<{modo:ModalitaEsito;azione:string;data:string} | null>(null);
  const [modello,setModello] = useState(false);
  const [uscita,setUscita] = useState<null | string>(null);
  const [bozza,setBozza] = useState(false);
  const puoGestire = !viewAsUserId && canEditOpportunity && !!(permissions.isAdmin || permissions.canEditSettingsCustomization) && baseEditOpportunity;
  const vedeAgenda = !!(permissions.isAdmin || permissions.canViewMarketingAppointments);
  const vedePreventivi = !isPlatformCrm && (permissions.isAdmin || permissions.canViewPreventivi);
  const vedeAttivita = permissions.isAdmin || permissions.canViewMarketingActivities;
  const puoChiamare = !viewAsUserId && !!softphone && canEditOpportunity;
  const {data:centralino} = useQuery({
    queryKey:["opp-telefono",companyId,user?.id,viewAsUserId],
    enabled:!!companyId && puoChiamare && !!opportunity.marketing_contacts?.phone,
    staleTime:60000,retry:false,
    queryFn:async()=>{
      const {data,error}=await supabase.rpc("centralino_lines" as never,{p_company:companyId} as never);
      return !error && Array.isArray(data) && (data as {browser:boolean}[]).some(line=>line.browser===true);
    },
  });
  const {data:telefonate,isLoading:caricaChiamate,isError:erroreChiamate,refetch:rileggiChiamate}=useQuery({
    queryKey:["opp-telefonate",companyId,user?.id,viewAsUserId,opportunity.contact_id],
    enabled:!!companyId && !!opportunity.contact_id && !!(permissions.canViewMarketingContacts || permissions.isAdmin),
    queryFn:async()=>{
      const storico: Telefonata[] = [];
      const pagina = 500;
      for (;;) {
        const { data, error } = await supabase.from("call_logs")
          .select("id,started_at,outcome,user_id,notes,commercial_opportunity_id,profiles!call_logs_user_id_fkey(first_name,last_name)")
          .eq("company_id",companyId!).eq("contact_id",opportunity.contact_id)
          .order("started_at",{ascending:false}).order("id")
          .range(storico.length,storico.length + pagina - 1).overrideTypes<Telefonata[], {merge:false}>();
        if (error) throw error;
        storico.push(...data);
        if (data.length < pagina) break;
      }
      const risposte = storico.filter(c => c.outcome === "answered");
      return {
        storico, totale: storico.length, ultima: storico[0]?.started_at,
        risposte: risposte.length, risposta: risposte[0]?.started_at,
        senzaRisposta: storico.filter(c => c.outcome === "no_answer").length,
      };
    },
  });
  const updateOpp = useUpdateOpportunity();
  const deleteOpp = useDeleteOpportunity();
  // I nomi da assegnare sono quelli dell'azienda a cui appartiene l'opportunità.
  const { data: staff = [] } = useCompanyStaff(opportunity?.company_id);
  const { data: salespeople = [] } = useCompanySalespeople(opportunity?.company_id);
  const { data: callCenterUsers = [] } = useCompanyCallCenterUsers(opportunity?.company_id);
  const { data: appunti = [], isError: erroreNote, isLoading: caricaNote, refetch: rileggiNote } = useOpportunityNotes(opportunity?.id || null, opportunity?.contact_id || null, true);
  const addNote = useAddOpportunityNote();
  const { data: pipelines = [] } = usePipelines();

  const definizioni = useOpportunityCustomFields();
  const definizioniAzienda = definizioni.data ?? [];
  const { data: contactFieldValues = [], isError:erroreValoriContatto, isLoading:leggeValoriContatto } = useContactFieldValues(opportunity?.contact_id || null);
  const { data: contactCustomFieldDefs = [], isError:erroreDefContatto } = useContactCustomFields();
  // Gli appuntamenti dell'opportunità per la stampa A4.
  const { data: appuntamentiScheda = [] } = useQuery({
    queryKey: ["opportunita-appuntamenti-stampa", opportunity?.id, opportunity?.contact_id,companyId,user?.id,viewAsUserId],
    enabled: open && vedeAgenda && !!opportunity?.id && !!companyId,
    staleTime: 60_000,
    queryFn: async () => {
      const filtro = `opportunity_id.eq.${opportunity.id}`;
      const { data, error } = await supabase
        .from("appointments")
        .select("is_completed, appointment_date, appointment_time, appointment_end_time, title, appointment_type, status, formatted_address, meeting_url, assigned_to, description")
        .eq("company_id", companyId!)
        .or(filtro)
        .order("appointment_date", { ascending: true }).order("appointment_time",{ascending:true});
      if (error) return [];
      return data ?? [];
    },
  });
  const lettura = useOpportunityFieldValues(opportunity.id);
  const oppFieldValues = lettura.data ?? [];
  const updateContact = useUpdateContact();

  const upsertOppFields = useUpsertOpportunityFieldValues();

  // «Creato il … da …»: chi l'ha inserita e da quale fonte. Le liste (kanban,
  // pagine) non portano questi campi, quindi si leggono qui, a scheda aperta.
  const { data: creazione } = useQuery({
    queryKey: ["opportunita-creazione", opportunity?.id],
    enabled: open && !!opportunity?.id,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("marketing_opportunities")
        .select("created_at, created_by, source, tags, meta_lead_id")
        .eq("id", opportunity.id)
        .maybeSingle();
      if (error) throw error;
      const riga = data as unknown as (DatiOrigine & { created_at: string }) | null;
      // Moduli del sito più vecchi: la fonte è `form_<id>`, il nome sta nel modulo.
      const idModulo = idModuloDaFonte(riga?.source);
      let nomeModulo: string | null = null;
      if (idModulo) {
        const { data: modulo } = await supabase
          .from("lead_forms").select("name").eq("id", idModulo).maybeSingle();
        nomeModulo = (modulo as { name?: string | null } | null)?.name ?? null;
      }
      return { riga, nomeModulo };
    },
  });
  const nomiStaff = new Map<string, string>();
  for (const s of [...staff, ...salespeople, ...callCenterUsers] as unknown as Array<{ id: string; name: string }>) {
    if (s?.id && s.name) nomiStaff.set(s.id, s.name);
  }
  const origine = creazione?.riga
    ? origineOpportunita(creazione.riga, (id) => nomiStaff.get(id), () => creazione.nomeModulo)
    : null;
  const testoCreazione = opportunity?.created_at
    ? [
        `Creato il ${format(new Date(opportunity.created_at), "d MMM yyyy 'alle' HH:mm", { locale: it })}`,
        origine ? (origine.tipo === "utente" ? `da ${origine.testo}` : `· fonte: ${origine.testo}`) : null,
        origine?.importata ? "· importata" : null,
      ].filter(Boolean).join(" ")
    : "";

  const [tabScelta, cambiaTab] = useState<Tab>((initialTab as Tab) || "details");
  const tab = (tabScelta==="appointments" && !vedeAgenda) || (tabScelta==="activities" && !vedeAttivita) || (tabScelta==="quotes" && !vedePreventivi) ? "details" : tabScelta;
  const [agendaAperta,setAgendaAperta]=useState(initialTab==="appointments");
  const [bozzaAgenda,setBozzaAgenda]=useState(false);
  const [prenotando,setPrenotando]=useState(false);
  function setTab(key:Tab){
    if ((key==="appointments" && !vedeAgenda) || (key==="activities" && !vedeAttivita) || (key==="quotes" && !vedePreventivi)) return;
    if(key==="appointments")setAgendaAperta(true);
    cambiaTab(key);
  }
  const [hideEmpty, setHideEmpty] = useState(false);
  // «Prossima azione» occupava un blocco intero: ora è una riga, si apre solo se serve.
  const [prossimaAperta, setProssimaAperta] = useState(false);
  const [tuttoStorico,setTuttoStorico] = useState(false);
  const [ricercaNote, setRicercaNote] = useState("");
  const invioNota = useRef(false);
  const [newNote, setNewNote] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Contact fields
  const [contactFirstName, setContactFirstName] = useState<string>(opportunity.marketing_contacts?.first_name || "");
  const [contactLastName, setContactLastName] = useState<string>(opportunity.marketing_contacts?.last_name || "");
  const [contactEmail, setContactEmail] = useState<string>(opportunity.marketing_contacts?.email || "");
  const [contactPhone, setContactPhone] = useState<string>(opportunity.marketing_contacts?.phone || "");
  // Popup invio rapido SMS/WhatsApp/Email al contatto (senza navigare via).
  const [quickSend, setQuickSend] = useState<{ open: boolean; channel: QuickSendChannel }>({ open: false, channel: "whatsapp" });
  const geo=useQuery({
    queryKey:["opp-geo",companyId,user?.id,viewAsUserId,opportunity.contact_id],
    enabled:!!opportunity.contact_id && !!companyId && !!opportunity.marketing_contacts &&
      ["city","address","province","region"].some(key=>opportunity.marketing_contacts[key]===undefined),
    queryFn:async()=>{
      const {data,error}=await supabase.from("marketing_contacts").select("address,city,province,region")
        .eq("company_id",companyId!).eq("id",opportunity.contact_id).single();
      if(error)throw error;
      return data;
    },
  });
  const [baseContatto]=useState(opportunity.marketing_contacts);
  const baseGeo=geo.data ?? baseContatto;
  const [cityEdit,setContactCity]=useState<string>();
  const [addressEdit,setContactAddress]=useState<string>();
  const [provinceEdit,setContactProvince]=useState<string>();
  const [regionEdit,setContactRegion]=useState<string>();
  const contactCity=cityEdit ?? baseGeo?.city ?? "";
  const contactAddress=addressEdit ?? baseGeo?.address ?? "";
  const contactProvince=provinceEdit ?? baseGeo?.province ?? "";
  const contactRegion=regionEdit ?? (baseGeo?.region || regioneDaProvincia(contactProvince) || "");
  function cambiaProvincia(testo:string){
    const sigla=testo.toUpperCase();
    setContactProvince(sigla);
    setContactRegion(regioneDaProvincia(sigla) ?? "");
  }
  const [campiContattoEdit,setCampiContattoEdit]=useState<Record<string,string>>({});
  const contactCustomValues = {...Object.fromEntries(contactFieldValues.map(v => [v.field_id, v.value ?? ""])),...campiContattoEdit};
  const campiCondivisi = contactCustomFieldDefs.filter(c=>c.company_id===companyId && !c.deleted_at && c.object_type==="contact" && c.field_type!=="file" &&
    (permissions.canViewMarketingContacts || permissions.isAdmin) && !(regole(c).soloAdmin && !permissions.isAdmin) && regole(c).mostraCRM!==false);

  // Servizio AEDIX venduto (solo CRM di piattaforma) + conversione a cliente-servizio
  const [productLineId, setProductLineId] = useState<string | null>(opportunity.product_line_id || null);
  const [packageId, setPackageId] = useState<string | null>(opportunity.package_id || null);
  const [convertiOpen, setConvertiOpen] = useState(false);

  // Opportunity fields
  const [name, setName] = useState<string>(opportunity.name || "");
  const [stageId, setStageId] = useState<string>(opportunity.stage_id || "");
  // La pipeline si può cambiare dalla scheda: prima «Sequenza» era una casella
  // grigia e l'unico modo per passare da una pipeline all'altra non esisteva.
  const [pipelineId, setPipelineId] = useState<string>(opportunity.pipeline_id || "");
  const [status, setStatus] = useState<string>(opportunity.status || "open");
  const [value, setValue] = useState<string>(commercialValueVisible(opportunity) ? String(opportunity.value ?? 0) : "");
  const [source, setSource] = useState<string>(opportunity.source || "");
  const [assignedTo, setAssignedTo] = useState<string>(opportunity.assigned_to || "");
  const [followerId, setFollowerId] = useState<string>(opportunity.follower_id || "");
  const [callCenterId, setCallCenterId] = useState<string>(opportunity.call_center_id || "");
  const [companyName, setCompanyName] = useState<string>(opportunity.company_name || "");
  const [oppTags, setOppTags] = useState<string[]>(opportunity.tags || []);
  const [modifiche, setModifiche] = useState<Record<string, string>>({});
  const oppCustomValues = { ...Object.fromEntries(oppFieldValues.map(v => [v.field_id, v.value ?? ""])), ...modifiche };
  const [scadenza, setScadenza] = useState<string>(opportunity.expected_close_date ?? "");
  const [probabilita, setProbabilita] = useState<string>(String(opportunity.probability ?? ""));
  const promemoria=useQuery({
    queryKey:["opp-promemoria",companyId,user?.id,viewAsUserId,opportunity.id],
    enabled:!!companyId,
    queryFn:async()=>{
      const {data,error}=await supabase.from("marketing_opportunities").select("next_action,next_action_date")
        .eq("company_id",companyId!).eq("id",opportunity.id).single();
      if(error)throw error;
      return data;
    }
  });
  const [ultimaAzione,setUltimaAzione]=useState<{next_action:string;next_action_date:string; confermata:number} | null>(null);
  const corrente=ultimaAzione && !(promemoria.dataUpdatedAt > ultimaAzione.confermata)
    ? ultimaAzione : promemoria.data ?? opportunity;
  const [testoBozza,setAzione]=useState<string>();
  const [dataBozza,setDataAzione]=useState<string>();
  const azione:string=testoBozza ?? corrente.next_action ?? "";
  const dataAzione:string=dataBozza ?? corrente.next_action_date ?? "";
  const oppCustomFields=definizioniAzienda.filter(c=>!regolaCampo(c).pipeline || regolaCampo(c).pipeline===pipelineId);
  const campiVisibili=visibili(oppCustomFields,oppCustomValues,stageId);
  const preferenza=oppCustomValues[campiVisibili.find(c=>c.name.trim().toLowerCase()==="quando chiamare")?.id??""] || contactCustomValues[campiCondivisi.find(c=>c.name.trim().toLowerCase()==="quando chiamare")?.id??""] || "";
  const [salvataggio, setSalvataggio] = useState(false);
  const blocco = useRef(false);
  const [errore, setErrore] = useState("");
  const [iniziale] = useState(opportunity);
  const versione = useRef({ statoAtteso: iniziale.status, faseAttesa: iniziale.stage_id });
  const baseSalvataggio = useRef(iniziale);
  // Il valore com'è nel database: un preventivo salvato da qui lo cambia mentre la scheda è aperta.
  const valoreSalvato = useRef(Number(iniziale.value ?? 0));
  const valoreDalDatabase = (nuovo: number) => {
    if (nuovo === valoreSalvato.current) return;
    // Una cifra che si sta scrivendo non si tocca, e resta il confronto col valore da cui si era partiti.
    if (Number(value || 0) !== valoreSalvato.current) return;
    valoreSalvato.current = nuovo;
    baseSalvataggio.current = { ...baseSalvataggio.current, value: nuovo };
    setValue(String(nuovo));
  };
  const [faseInAttesa, setFaseInAttesa] = useState("");

  // Sales OS state
  const [showLostDialog, setShowLostDialog] = useState(false);
  // «Aggiorna» con lo stato Persa ma senza motivo apre la finestra del motivo:
  // confermata quella, il salvataggio riparte da solo.
  const riprendiSalvataggio = useRef(false);
  const [pendingLostStatus, setPendingLostStatus] = useState<string | null>(null);
  const [lostReason, setLostReason] = useState("");
  const [lostCategory, setLostCategory] = useState("");
  const [competitorWon, setCompetitorWon] = useState("");
  // La finestra del motivo ha una copia di lavoro. Finché non viene aperta
  // contano i valori salvati sull'opportunità; una volta aperta, quelli scritti
  // lì (anche vuoti: cancellare una nota deve restare cancellato).
  const [motivoToccato, setMotivoToccato] = useState(false);

  const { motivi: motiviPerdita } = useLossReasons();
  const motivoCategoriaAttuale = motivoToccato ? lostCategory : (opportunity?.lost_reason_category || "");
  const motivoDettaglioAttuale = motivoToccato ? lostReason : (opportunity?.lost_reason || opportunity?.loss_reason || "");
  const azzeraMotivoPerdita = () => {
    setFaseInAttesa("");
    setLostCategory("");
    setLostReason("");
    setCompetitorWon("");
    setPendingLostStatus(null);
    setMotivoToccato(false);
    riprendiSalvataggio.current = false;
  };
  // Il motivo che risulta scritto adesso: prima quello appena scelto, poi
  // quello salvato (lost_reason e la vecchia loss_reason delle importazioni).
  // La scheda si monta anche senza opportunità (nessuna card aperta): il
  // «return null» sta più sotto, quindi qui si legge col punto interrogativo.
  // Senza, la pagina Opportunità andava in errore appena aperta (23/09/2026).
  const motivoPerditaScritto = testoMotivoPerdita(
    { lost_reason_category: motivoCategoriaAttuale, lost_reason: motivoDettaglioAttuale },
    motiviPerdita,
  );

  // Change contact state
  const [changingContact, setChangingContact] = useState(false);
  const [contactSearch, setContactSearch] = useState("");
  const [showContactDropdown, setShowContactDropdown] = useState(false);
  const [showNewContactForm, setShowNewContactForm] = useState(false);
  const [newContactName, setNewContactName] = useState("");
  const [newContactEmail, setNewContactEmail] = useState("");
  const [newContactPhone, setNewContactPhone] = useState("");
  const [pendingContactId, setPendingContactId] = useState<string | null>(null);

  // Fetch contacts for change contact combobox
  // Catena commerciale: la commessa nata da questo deal (via preventivo
  // convertito) e l'eventuale preventivo accettato non ancora convertito.
  const { data: catena } = useQuery({
    queryKey: ["opportunita-catena", opportunity?.id],
    enabled: !!opportunity?.id && open && vedePreventivi,
    staleTime: 30_000,
    queryFn: async () => {
      const [commessaRes, accettatoRes] = await Promise.all([
        (supabase as any)
          .from("orders")
          .select("id, order_code")
          .eq("opportunity_id", opportunity.id)
          .limit(1)
          .maybeSingle(),
        supabase
          .from("quotes")
          .select("id, quote_number")
          .eq("opportunity_id", opportunity.id)
          .eq("status", "accettata")
          .limit(1)
          .maybeSingle(),
      ]);
      return {
        commessa: (commessaRes?.data ?? null) as { id: string; order_code: string | null } | null,
        preventivoAccettato: (accettatoRes?.data ?? null) as { id: string; quote_number: string | null } | null,
      };
    },
  });

  // CRM di piattaforma: questa trattativa e' gia' diventata un cliente-servizio?
  // Serve a non proporre due volte la stessa conversione.
  const { data: clienteServizio, refetch: refetchClienteServizio } = useQuery({
    queryKey: ["opportunita-cliente-servizio", opportunity?.id],
    enabled: !!opportunity?.id && open && isPlatformCrm,
    staleTime: 30_000,
    queryFn: async () => {
      const { data } = await (supabase as any)
        .from("aedix_service_clients")
        .select("id, cliente_nome, stato")
        .eq("opportunity_id", opportunity.id)
        .limit(1)
        .maybeSingle();
      return (data ?? null) as { id: string; cliente_nome: string; stato: string } | null;
    },
  });

  // La ricerca parte 300 ms dopo l'ultima lettera, non a ogni tasto: il 15/09/2026
  // con il database saturo ogni lettera diventava una query da 8 secondi.
  const ricercaContatti = useDebounce(contactSearch, 300);
  const { data: searchContacts = [] } = useQuery({
    queryKey: ["marketing_contacts_search_detail", companyId, ricercaContatti],
    queryFn: async () => {
      let query = supabase
        .from("marketing_contacts")
        .select("id, first_name, last_name, email, phone, city, address, province, region")
        .eq("company_id", companyId!)
        .is("deleted_at", null)
        .limit(20);
      for (const filtro of filtriRicercaContatti(ricercaContatti)) query = query.or(filtro);
      const { data, error } = await query.order("first_name");
      if (error) throw error;
      return data;
    },
    enabled: !!companyId && changingContact,
  });

  const recapitoMail = useDebounce((showNewContactForm ? newContactEmail : contactEmail).trim().toLowerCase(), 450);
  const recapitoTel = useDebounce((showNewContactForm ? newContactPhone : contactPhone).trim(), 450);
  const duplicati = useQuery({
    queryKey:["opp-duplicati",companyId,user?.id,viewAsUserId,recapitoMail,recapitoTel,opportunity.contact_id,showNewContactForm],
    enabled:!!companyId && canEditContact && !pendingContactId && (permissions.isAdmin || permissions.canViewMarketingContacts) &&
      (recapitoMail.includes("@") || recapitoTel.replace(/\D/g,"").length >= 7),
    queryFn:async()=>{
      const cerca = () => {
        const q = supabase.from("marketing_contacts").select("id").eq("company_id",companyId!).is("deleted_at",null).limit(2);
        return !showNewContactForm && opportunity.contact_id ? q.neq("id",opportunity.contact_id) : q;
      };
      const numeri = [...new Set([recapitoTel,recapitoTel.replace(/[ ()-]/g,"")])];
      const esiti = await Promise.all([
        recapitoMail.includes("@") ? supabase.rpc("contatti_con_email" as never,{
          p_company_id:companyId!,p_email:recapitoMail,p_escludi:!showNewContactForm && opportunity.contact_id ? opportunity.contact_id : null,
        } as never) as unknown as PromiseLike<{data:string[]|null;error:Error|null}> : null,
        recapitoTel.replace(/\D/g,"").length >= 7 ? cerca().in("phone",numeri) : null,
      ]);
      for (const r of esiti) if (r?.error) throw r.error;
      return esiti.some(r=>r?.data?.length);
    },
  });
  const {data:prossimoCompito,isError:erroreCompiti,isLoading:caricaCompiti}=useQuery({
    queryKey:[...queryKeys.tasks.all,"opp-scadenza",companyId,user?.id,viewAsUserId,opportunity.id,opportunity.contact_id],
    enabled:!!companyId && vedeAttivita,
    queryFn:async()=>{
      const compiti=supabase.from("tasks").select("title,due_date")
        .eq("company_id",companyId!).neq("status","completata");
      // Stesso perimetro di LinkedTasks, senza le attività di altre trattative.
      const filtro=opportunity.contact_id
        ? compiti.or(`opportunity_id.eq.${opportunity.id},and(contact_id.eq.${opportunity.contact_id},opportunity_id.is.null)`)
        : compiti.eq("opportunity_id",opportunity.id);
      const {data,error}=await filtro
        .order("due_date",{ascending:true,nullsFirst:false}).limit(1).maybeSingle();
      if(error)throw error;
      return data;
    }
  });
  const {data:propostaAperta}=useQuery({
    queryKey:["quotes_by_contact",opportunity.contact_id,companyId,"opp-scadenza",user?.id,viewAsUserId,opportunity.id],
    enabled:!!companyId && vedePreventivi && !!opportunity.contact_id,
    queryFn:async()=>{
      const {data,error}=await supabase.from("quotes").select("quote_number,status,expires_at,sent_at,viewed_at")
        .eq("company_id",companyId!).eq("opportunity_id",opportunity.id).eq("contact_id",opportunity.contact_id)
        .is("deleted_at",null).order("expires_at",{ascending:true,nullsFirst:false}).order("created_at",{ascending:false});
      if(error)throw error;
      // Prima un'offerta ancora valida: una scaduta è aperta, ma viene dopo.
      const aperte=data?.filter(q=>gruppoPreventivo(q.status)==="aperti") ?? [];
      return aperte.find(q=>!eScaduto(q.status)) ?? aperte[0] ?? null;
    }
  });
  const [avvisoChiusura, setAvvisoChiusura] = useState("");
  const chiaveBozza = ["eic","bozza",companyId,user?.id,viewAsUserId,opportunity.id,opportunity.contact_id].join(":");
  const contenutoBozza = {name,newNote,modifiche,testoBozza,dataBozza,versione:iniziale.updated_at};
  const [recuperabile,setRecuperabile] = useState<typeof contenutoBozza|null>(() => {
    if (!user?.id || !canEditOpportunity || viewAsUserId) return null;
    try {
      const d = JSON.parse(sessionStorage.getItem(chiaveBozza) || "null");
      return d && d.versione === iniziale.updated_at && typeof d.name === "string" && typeof d.newNote === "string" &&
        d.modifiche && Object.values(d.modifiche).every(v=>typeof v==="string") ? d : null;
    } catch { return null; }
  });
  function eliminaBozza(){
    try { sessionStorage.removeItem(chiaveBozza); } catch { /* archivio non disponibile */ }
    setRecuperabile(null);
  }
  function recuperaBozza(){
    if(!recuperabile || !canEditOpportunity)return;
    setName(recuperabile.name); setNewNote(recuperabile.newNote);
    setModifiche(recuperabile.modifiche); setAzione(recuperabile.testoBozza); setDataAzione(recuperabile.dataBozza);
    setBozza(true); setRecuperabile(null);
    if(recuperabile.newNote)setTab("notes");
  }
  // "now" catturato una volta al mount (lazy init) → niente Date.now() impuro in
  // render per il badge "ferma da Xgg". Va prima dell'early return (regole Hook).
  const [nowMs] = useState(() => Date.now());

  const [origineNota, filtraOrigine]=useState("");
  const pinKey=["appunti-preferiti",companyId,user?.id,viewAsUserId,opportunity?.id].join(":");
  const [pins,setPins]=useState<Record<string,string[]>>({});
  const preferiti=useMemo<string[]>(()=>{
    if(pins[pinKey])return pins[pinKey];
    try{const parsed=JSON.parse(localStorage.getItem(pinKey)||"[]");return Array.isArray(parsed)?parsed:[];}catch{return [];}
  },[pinKey,pins]);
  if (!opportunity) return null;

  const contact = iniziale.marketing_contacts;
  const fullName = contact ? `${contact.first_name || ""} ${contact.last_name || ""}`.trim() : opportunity.name;
  const cityPart = contact?.city ? ` - ${contact.city}` : "";
  const pipelineName = pipelines.find((p: any) => p.id === opportunity.pipeline_id)?.name || "";
  // Le fasi da mostrare sono quelle della pipeline scelta nella scheda, non
  // per forza quelle della vista da cui si è aperta l'opportunità.
  const fasiDellaPipelineScelta = (pipelines.find((p: any) => p.id === pipelineId)?.marketing_pipeline_stages ?? []) as Array<{ id: string; name: string; auto_status?: string | null }>;
  const fasiDisponibili = fasiDellaPipelineScelta.length > 0 ? fasiDellaPipelineScelta : stages;

  const isSaving = prenotando || salvataggio || updateOpp.isPending || updateContact.isPending || upsertOppFields.isPending;
  const modificata = bozzaAgenda || bozza || testoBozza!==undefined || dataBozza!==undefined || !!newNote.trim() || !!pendingContactId || showNewContactForm || motivoToccato ||
    !!Object.keys(campiContattoEdit).length || !!Object.keys(modifiche).length || [stageId,pipelineId,status,assignedTo,callCenterId,followerId,source,productLineId,packageId]
    .some((v,i)=>(v||"")!==([iniziale.stage_id,iniziale.pipeline_id,iniziale.status,iniziale.assigned_to,iniziale.call_center_id,iniziale.follower_id,iniziale.source,iniziale.product_line_id,iniziale.package_id][i]||"")) ||
    JSON.stringify(oppTags)!==JSON.stringify(iniziale.tags||[]);
  const lascia=(url="")=>{
    if(blocco.current || prenotando || invioNota.current)return;
    if(modificata){setUscita(url);return}
    onOpenChange(false);
    if(url)navigate(url);
  };
  const chiudi=()=>lascia();
  const contattoStabile=!!opportunity.contact_id && !pendingContactId && !showNewContactForm && opportunity.contact_id===iniziale.contact_id;
  const registra=canEditOpportunity && !!user?.id && !viewAsUserId && contattoStabile && !isSaving && !promemoria.isError && !promemoria.isLoading;
  const apriEsito=(modo:ModalitaEsito)=>{
    if(testoBozza!==undefined || dataBozza!==undefined){toast.info(tr("Salva prima la modifica alla prossima azione."));return}
    setDialogo({modo,azione,data:dataAzione});
  };
  const handleSave = async (confermata = false) => {
    if(bozzaAgenda){
      setTab("appointments");
      toast.info(tr("Prenota o scarta la bozza dell’appuntamento prima di aggiornare."));
      return;
    }
    if(newNote.trim()){
      setTab("notes");
      toast.info(tr("Salva o cancella l’appunto in corso prima di aggiornare."));
      return;
    }
    if (blocco.current) return;
    blocco.current = true;
    setSalvataggio(true);
    setErrore("");
    try {
      if (confermata !== true && iniziale.status === "open" && ["won","lost","abandoned"].includes(status)) {
        const attive = vedeAttivita ? await supabase.from("tasks").select("id",{count:"exact",head:true})
          .eq("company_id",companyId!).eq("opportunity_id",opportunity.id).neq("status","completata") : null;
        const avvisi = [
          attive?.error ? tr("Attività non verificabili") : attive?.count ? tr("Attività aperte")+" · "+attive.count : "",
          prossimo ? tr("Appuntamento in programma") : "",
          richiamo(azione) ? tr("Richiamo ancora aperto") : "",
        ].filter(Boolean);
        if(avvisi.length){ setAvvisoChiusura(avvisi.join(" · ")); return; }
      }
      await salva();
    } catch (e) {
      setErrore(tr("Salvataggio incompleto. Alcune modifiche potrebbero essere già salvate. Controlla e riprova.") + (e instanceof Error ? " " + e.message : ""));
    } finally {
      blocco.current = false;
      setSalvataggio(false);
    }
  };
  const salva = async () => {
    if (!canEditOpportunity && (canAssignOpportunity || canMoveOpportunity)) {
      const changes = {
        ...(canAssignOpportunity ? {assigned_to: assignedTo || null, follower_id: followerId || null, call_center_id: callCenterId || null} : {}),
        ...(canMoveOpportunity ? {stage_id:stageId, pipeline_id:pipelineId || opportunity.pipeline_id} : {}),
      };
      const delta = Object.fromEntries(Object.entries(changes).filter(([k, v]) => v !== (iniziale[k] ?? null)));
      if (Object.keys(delta).length) await updateOpp.mutateAsync({
        id: opportunity.id, ...delta, baseAttesa: baseSalvataggio.current, aggiornamentoAtteso: baseSalvataggio.current.updated_at, statoAtteso: iniziale.status, faseAttesa: iniziale.stage_id,
      });
      onOpenChange(false);
      return;
    }
    if (!canEditOpportunity) {
      toast.error(tr("Non hai i permessi per modificare opportunità"));
      return;
    }
    if (!name.trim()) {
      toast.error(tr("Inserisci il nome dell'opportunità"));
      return;
    }
    if (canEditContact && contact && !pendingContactId && !showNewContactForm && !contactFirstName.trim()) {
      toast.error(tr("Il nome del contatto non può restare vuoto"));
      return;
    }
    if (!stageId) {
      toast.error(tr("Seleziona una fase"));
      return;
    }
    // Persa: il motivo è obbligatorio. Prima «Aggiorna» diceva solo «Indica il
    // motivo» senza dire dove: anche dopo aver già confermato la perdita (il
    // motivo non viaggiava nel salvataggio) o dopo aver scelto una fase persa
    // (la finestra del motivo non si apriva). Ora si usa quello già scritto,
    // e se non c'è si apre la finestra (BeMade/Suntech, Sonia, 16/09).
    const motivoCategoria = motivoCategoriaAttuale || null;
    const motivoDettaglio = motivoDettaglioAttuale || null;
    if ((status === "lost" || status === "abandoned") && !motivoCategoria && !motivoDettaglio) {
      setMotivoToccato(true);
      setPendingLostStatus(status);
      riprendiSalvataggio.current = true;
      setShowLostDialog(true);
      return;
    }
    const numericValue = value.trim() ? Number(value) : 0;
    if (!Number.isFinite(numericValue) || numericValue < 0) {
      toast.error(tr("Il valore economico deve essere un numero positivo"));
      return;
    }
    if (definizioni.isError || lettura.isError || definizioni.isLoading || lettura.isLoading) return;
    const problema = verifica(campiVisibili.filter(c => c.field_type !== "file"), oppCustomValues);
    if (problema) { setHideEmpty(false); setTab("details"); setErrore(problema); return; }
    const daScrivere=campiCondivisi.filter(c=>c.id in campiContattoEdit);
    if(daScrivere.length){
      const erroreCampo=verifica(daScrivere,campiContattoEdit);
      if(erroreCampo){setErrore(erroreCampo);return;}
      if(!canEditContact || !contattoStabile || erroreValoriContatto || erroreDefContatto || leggeValoriContatto){
        setErrore(tr("Controlla il contatto prima di salvare i campi condivisi."));return;
      }
    }
    const percentuale = probabilita === "" ? null : Number(probabilita);
    if (percentuale !== null && (!Number.isInteger(percentuale) || percentuale < 0 || percentuale > 100)) {
      setErrore(tr("Inserisci una probabilità intera tra 0 e 100.")); return;
    }
    if (showNewContactForm && (!canEditContact || !newContactName.trim() || !(newContactEmail.trim() || newContactPhone.trim()))) {
      setErrore(tr("Per creare il contatto indica il nome e almeno un recapito.")); return;
    }
    // Handle new contact creation if pending
    let finalContactId = pendingContactId || iniziale.contact_id;

    if (showNewContactForm && newContactName.trim()) {
      const nameParts = newContactName.trim().split(" ");
      const firstName = nameParts[0];
      const lastName = nameParts.slice(1).join(" ") || null;

      const { data: newContact, error } = await supabase
        .from("marketing_contacts")
        .insert({
          company_id: companyId!,
          first_name: firstName,
          last_name: lastName,
          email: newContactEmail.trim().toLowerCase() || null,
          phone: newContactPhone.trim() ? cleanPhone(newContactPhone) : null,
        })
        .select("id")
        .single();

      if (error) { toast.error(error.message); return; }
      finalContactId = newContact.id;
      handleSelectExistingContact({...newContact, first_name:firstName, last_name:lastName, email:newContactEmail, phone:newContactPhone});
    }

    if (canEditContact && !pendingContactId && !showNewContactForm && contact) {
      const cambiamenti: Record<string, string | null> = {};
      const campo = (chiave: string, testo: string, normalizzato = testo.trim()) => {
        if (testo !== (contact[chiave] ?? "")) cambiamenti[chiave] = normalizzato || null;
      };
      campo("first_name", contactFirstName);
      campo("last_name", contactLastName);
      campo("email", contactEmail, contactEmail.trim().toLowerCase());
      campo("phone", contactPhone, contactPhone.trim() ? cleanPhone(contactPhone) : "");
      for(const [key,val] of Object.entries({city:cityEdit,address:addressEdit,province:provinceEdit,region:regionEdit})){
        if(val!==undefined && val.trim()!==(baseGeo?.[key]??"")) cambiamenti[key]=val.trim()||null;
      }
      if (Object.keys(cambiamenti).length) {
        await updateContact.mutateAsync({ id: contact.id, ...cambiamenti });
      }
    }

    if(daScrivere.length){
      const {data,error}=await supabase.from("marketing_contact_field_values").upsert(
        daScrivere.map(c=>({contact_id:iniziale.contact_id,field_id:c.id,value:campiContattoEdit[c.id] || null})),
        {onConflict:"contact_id,field_id"}).select("field_id");
      if(error || data?.length!==daScrivere.length)throw new Error(tr("Campi del contatto non confermati"));
      void queryClient.invalidateQueries({queryKey:queryKeys.customFields.all});
    }
    const righe = campiVisibili.filter(c => c.field_type !== "file" && c.id in modifiche)
      .map(c => ({ opportunity_id: opportunity.id, field_id:c.id, value:modifiche[c.id] || null }));
    if (righe.length) await upsertOppFields.mutateAsync(righe);

    const proposta: Record<string, unknown> = {
      id: opportunity.id,
      name: name.trim(), ...(canMoveOpportunity?{stage_id:stageId}:{}), status,
      // Spostamento in un'altra pipeline: senza questo la fase cambierebbe ma
      // l'opportunità resterebbe agganciata alla pipeline vecchia.
      ...(canMoveOpportunity && pipelineId && pipelineId !== opportunity.pipeline_id ? { pipeline_id: pipelineId } : {}),
      ...(canSeeValue && numericValue !== valoreSalvato.current ? { value: numericValue } : {}),
      source: source || null,
      ...(canAssignOpportunity ? { assigned_to: assignedTo || null, follower_id: followerId || null, call_center_id: callCenterId || null } : {}),
      company_name: companyName || null,
      ...((status === "lost" || status === "abandoned") && motivoToccato ? {
        lost_reason_category: motivoCategoria, lost_reason: motivoDettaglio, loss_reason: motivoDettaglio, competitor_won:competitorWon || null
      } : {}),
      expected_close_date: scadenza || null, probability: percentuale, ...(testoBozza!==undefined || dataBozza!==undefined ? {next_action: azione || null, next_action_date: dataAzione || null} : {}),
      tags: normalizeTagList(oppTags),
      contact_id: finalContactId,
      // Solo il CRM di piattaforma ha queste colonne valorizzate; per le aziende
      // clienti restano quelle che erano (null).
      ...(isPlatformCrm ? { product_line_id: productLineId, package_id: packageId } : {}),
    };
    // Non riscrivere valori rimasti invariati dopo un aggiornamento di un collega.
    const delta = Object.fromEntries(Object.entries(proposta).filter(([k,v]) =>
      k !== "id" && (k === "value" || JSON.stringify(v) !== JSON.stringify(iniziale[k] ?? (k === "tags" ? [] : null)))));
    if (testoBozza!==undefined || dataBozza!==undefined) {
      delta.next_action=azione || null;
      delta.next_action_date=dataAzione || null;
    }
    if (delta.status === "lost") {
      delta.lost_reason_category = motivoCategoria;
      delta.lost_reason = motivoDettaglio;
    }
    if (Object.keys(delta).length) {
      const esito = await updateOpp.mutateAsync({ id: opportunity.id, ...delta, baseAttesa: baseSalvataggio.current, aggiornamentoAtteso: baseSalvataggio.current.updated_at, ...versione.current });
      // Se la sincronizzazione dei tag fallisce, un secondo tentativo parte dallo stato confermato.
      baseSalvataggio.current = { ...baseSalvataggio.current, ...delta, updated_at: esito?.updated_at };
      if (typeof delta.value === "number") valoreSalvato.current = delta.value;
      versione.current = { statoAtteso: status, faseAttesa: stageId };
      void queryClient.invalidateQueries({queryKey:["sales-os"]});
    }
    if (canEditContact && finalContactId && delta.tags) {
      const prima = normalizeTagList(iniziale.tags || []);
      const dopo = normalizeTagList(oppTags);
      const aggiunti = getAddedTags(dopo, prima);
      if (aggiunti.length) await syncTagsToContact(finalContactId, aggiunti, companyId);
      for (const tag of getRemovedTags(prima, dopo)) await removeTagFromContact(finalContactId, tag, companyId);
    }
    eliminaBozza();
    toast.success(tr("Opportunità aggiornata con successo"));
    onOpenChange(false);
  };

  // Sales OS: intercetta status → lost/abandoned per mostrare dialog motivo
  /**
   * Finestra del motivo, già compilata con quello che c'è: prima si apriva
   * vuota e, se l'opportunità aveva un motivo vecchio (importato o scritto in
   * un'altra scheda), «Aggiorna» lo riscriveva tale e quale. Elena (Ener
   * Italia) se lo ritrovava sempre uguale senza poterlo cambiare.
   */
  const apriMotivoPerdita = (statoPerdita: string) => {
    setPendingLostStatus(statoPerdita);
    // Si parte SEMPRE da quello salvato su QUESTA opportunità, mai da quello
    // rimasto in memoria da un'altra o da una apertura precedente.
    setLostCategory(opportunity.lost_reason_category || "");
    setLostReason(opportunity.lost_reason || opportunity.loss_reason || "");
    setCompetitorWon(opportunity.competitor_won || "");
    setMotivoToccato(true);
    setShowLostDialog(true);
  };

  const handleStatusChange = (newStatus: string) => {
    if (newStatus === "lost" || newStatus === "abandoned") {
      apriMotivoPerdita(newStatus);
    } else {
      setStatus(newStatus);
    }
  };

  const handleDelete = () => {
    if (!canDeleteOpportunity) {
      toast.error(tr("Non hai i permessi per eliminare opportunità"));
      return;
    }
    setConfirmDelete(true);
  };

  const confirmDeleteAction = () => {
    deleteOpp.mutate(opportunity.id, { onSuccess: () => { setConfirmDelete(false); onOpenChange(false); } });
  };

  const puoAnnotare = canEditContact && contattoStabile && !!user?.id && !viewAsUserId;
  const puoPianificare = registra && testoBozza === undefined && dataBozza === undefined;
  const handleAddNote = async (pianifica = false) => {
    const content = newNote.trim();
    if (!content || !puoAnnotare || invioNota.current || isSaving || (pianifica && !puoPianificare)) return;
    invioNota.current = true;
    try {
      await addNote.mutateAsync({ opportunityId: opportunity.id, contactId: opportunity.contact_id, content });
      setNewNote("");
      setRicercaNote("");
      eliminaBozza();
      if (pianifica) apriEsito("schedule");
    } catch {
      // La mutation segnala l'errore. Lascia il testo disponibile per riprovare.
    } finally {
      invioNota.current = false;
    }
  };

  const editorNota = (compatto: boolean) => {
    if (!puoAnnotare) return compatto ? null : <p className="text-sm text-muted-foreground">
      {canEditContact && !contattoStabile ? tr("Conferma il contatto prima di aggiungere appunti.") : tr("Appunti in sola lettura")}
    </p>;
    const disabilitato = addNote.isPending || isSaving;
    return <div className={cn("space-y-2", compatto ? "border-t pt-3" : "rounded-xl border bg-background p-3 focus-within:border-primary/50")}>
      <Textarea
        aria-label={tr("Nuovo appunto")} placeholder={tr("Scrivi un appunto...")}
        disabled={disabilitato} value={newNote} rows={compatto ? 2 : 3}
        className={cn("resize-y text-sm", compatto ? "min-h-16" : "min-h-20 border-0 shadow-none px-1 focus-visible:ring-0")}
        onChange={e=>setNewNote(e.target.value)}
        onKeyDown={e=>{
          if (e.key==="Enter" && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (!e.repeat) void handleAddNote();
          }
        }}
      />
      <div className="flex items-center flex-wrap gap-2">
        {!compatto && <span className="hidden sm:inline text-xs text-muted-foreground mr-auto">{tr("Ctrl o ⌘ + Invio per salvare")}</span>}
        <Button type="button" size="sm" variant={newNote.trim() ? "default" : "outline"} className={compatto ? "w-full" : ""} disabled={disabilitato || !newNote.trim()} onClick={()=>void handleAddNote()}>
          {addNote.isPending && <Loader2 className="h-4 w-4 animate-spin"/>}{tr("Salva appunto")}
        </Button>
        {puoPianificare && newNote.trim() && <Button type="button" size="sm" variant="outline" className={compatto ? "w-full" : ""}
          disabled={disabilitato} onClick={()=>void handleAddNote(true)}>
          {richiamo(azione) ? tr("Salva e sposta richiamo") : tr("Salva e pianifica richiamo")}
        </Button>}
      </div>
      {addNote.isError && <p role="alert" className="text-xs text-destructive">{tr("Salvataggio non confermato. Controlla gli appunti prima di riprovare.")}</p>}
    </div>;
  };

  const handleSelectExistingContact = (c: any) => {
    setPendingContactId(c.id);
    setContactFirstName(c.first_name || "");
    setContactLastName(c.last_name || "");
    setContactEmail(c.email || "");
    setContactPhone(c.phone || "");
    setContactCity(c.city || "");
    setContactAddress(c.address || "");
    setContactProvince(c.province || "");
    setContactRegion(c.region || "");
    setContactSearch(`${c.first_name} ${c.last_name || ""}`.trim());
    setShowContactDropdown(false);
    setShowNewContactForm(false);
  };

  // Una nota sola: il registro (marketing_contact_notes), con data e autore.
  // Gli archivi erano due — c'era anche il campo della scheda
  // (marketing_opportunities.notes), che riempiono i flussi automatici: moduli,
  // lead Meta, import, risposte del freddo. Dal 23/09/2026 quel testo diventa
  // una nota del registro (trigger nota_scheda_nel_registro) e il campo resta
  // vuoto, così qui si conta e si legge un posto solo — comprese le 11.330
  // opportunità importate da GHL, che sembravano senza note.
  const ESITI_CHIAMATA: Record<string, string> = { answered: tr("Risposto"), busy: tr("Occupato"), no_answer: tr("Non ha risposto"), wrong_number: tr("Numero errato"), callback: tr("Da richiamare") };
  const notes = appuntiConChiamate(appunti, telefonate?.storico ?? [], ESITI_CHIAMATA, nomiStaff);
  const totaleNote = notes.length;
  const pertinenti=notes.filter(n=>!n.opportunity_id || n.opportunity_id===opportunity.id);
  const storico = tuttoStorico ? notes : pertinenti;
  const filtroNote = ricercaNote.trim().toLocaleLowerCase("it");
  const evidenzia=(id:string)=>{
    const next=preferiti.includes(id)?preferiti.filter(x=>x!==id):[...preferiti,id];
    setPins({...pins,[pinKey]:next});
    try{localStorage.setItem(pinKey,JSON.stringify(next));}catch{/* In memoria se lo spazio locale è disabilitato. */}
  };
  const fonteNota=(n:unknown)=> (n as {callback_source?:string}).callback_source;
  const cercate = filtroNote ? storico.filter(n =>
    [n.content, firmaNota(n.created_at, n.profiles)].join(" ").toLocaleLowerCase("it").includes(filtroNote)
  ) : storico;
  const elencate=cercate.filter(n=>!origineNota || (origineNota==="preferiti"?preferiti.includes(n.id):fonteNota(n)===origineNota))
    .sort((a,b)=>Number(preferiti.includes(b.id))-Number(preferiti.includes(a.id)));
  const ultimaNotaRegistro=pertinenti[0] ?? null;

  // La scheda in formato A4 (si stampa con il bottone «Stampa» o con Ctrl/Cmd+P).
  const schedaStampa = costruisciSchedaStampa({
    nomeOpportunita: name,
    creazione: testoCreazione,
    contatto: {
      nome: contactFirstName, cognome: contactLastName, email: contactEmail, telefono: contactPhone,
      indirizzo: contactAddress, citta: contactCity, provincia: contactProvince, regione: contactRegion,
    },
    campiContatto: campiCondivisi as Array<{ id: string; name: string; field_type?: string | null }>,
    valoriContatto: contactCustomValues,
    pipeline: (pipelines as Array<{ id: string; name: string }>).find((p) => p.id === pipelineId)?.name ?? "",
    fase: stages.find((st) => st.id === stageId)?.name ?? "",
    stato: STATUS_OPTIONS.find((o) => o.value === status)?.label ?? status,
    valore: canSeeValue ? value : null,
    venditore: nomiStaff.get(assignedTo) ?? "",
    follower: nomiStaff.get(followerId) ?? "",
    callCenter: nomiStaff.get(callCenterId) ?? "",
    azienda: companyName,
    fonte: source,
    etichette: oppTags,
    campiOpportunita: campiVisibili as Array<{ id: string; name: string; field_type?: string | null }>,
    valoriOpportunita: oppCustomValues,
    probabilita: probabilita === "" ? null : Number(probabilita),
    chiusuraPrevista: scadenza ?? null,
    prossimaAzione: azione ?? null,
    dataProssimaAzione: dataAzione ?? null,
    motivoPerdita: motivoPerditaScritto,
    note: (notes as any[]).map((n) => ({
      created_at: n.created_at,
      content: n.content,
      autore: [n.profiles?.first_name, n.profiles?.last_name].filter(Boolean).join(" "),
    })),
    appuntamenti: (appuntamentiScheda as any[]).map((a) => ({ ...a, assegnato: nomiStaff.get(a.assigned_to) ?? null })),
  });

  const sidebarTabs: { key: Tab; label: string; mobileLabel?: string; icon: React.ReactNode; enabled: boolean }[] = [
    { key: "details", label: tr("Dettagli dell'opportunità"), mobileLabel: tr("Riepilogo"), icon: <FileText className="h-4 w-4" />, enabled: true },
    { key: "notes", label: totaleNote ? tr("Appunti ({n})", { n: totaleNote }) : tr("Appunti"), mobileLabel: totaleNote ? tr("Appunti {n}", { n: totaleNote }) : tr("Appunti"), icon: <StickyNote className="h-4 w-4" />, enabled: true },
    { key: "appointments", label: tr("Prenota/aggiorna appuntamento"), mobileLabel: tr("Appuntamento"), icon: <CalendarDays className="h-4 w-4" />, enabled: vedeAgenda },
    { key: "registro", label: tr("Registro attività"), mobileLabel: tr("Cronologia"), icon: <History className="h-4 w-4" />, enabled: true },
    { key: "activities", label: tr("Attività"), icon: <Activity className="h-4 w-4" />, enabled: vedeAttivita },
    { key: "documents", label: tr("Documenti"), icon: <Folder className="h-4 w-4" />, enabled: true },
    // Nel CRM di piattaforma non si fanno preventivi con i preventivatori: niente scheda.
    ...(!vedePreventivi ? [] : [{ key: "quotes" as Tab, label: tr("Preventivi"), icon: <FileText className="h-4 w-4" />, enabled: true }]),
    // Sopralluoghi nelle Vendite (piano sopralluoghi, lotto 3): commerciale e tecnico della trattativa.
    ...(isPlatformCrm || !isFeatureEnabled("surveys_module") || !permissions.canViewSopralluoghi ? [] : [{ key: "sopralluoghi" as Tab, label: tr("Sopralluoghi"), icon: <ClipboardCheck className="h-4 w-4" />, enabled: true }]),
  ];

  const searchTrimmed = contactSearch.trim();
  const [oggi,ora] = oraRoma(nowMs);
  const prossimo = vedeAgenda && contattoStabile && appuntamentiScheda.find(a=>!a.is_completed &&
    !["annullato","completato","cancelled","canceled"].includes(a.status || "") &&
    (a.appointment_date>oggi || (a.appointment_date===oggi && (a.appointment_end_time || a.appointment_time || "23:59").slice(0,5)>=ora)));
  const recapito = [contactAddress,contactCity,contactProvince].filter(Boolean).join(", ");
  const prossimaVisita = prossimo && <button type="button" className="w-full text-left rounded-xl border border-blue-200 bg-blue-50 text-blue-900 p-3 text-sm dark:bg-blue-950 dark:text-blue-100" onClick={()=>setTab("appointments")}>
    <span className="flex items-center gap-2 text-xs font-semibold"><CalendarDays className="h-4 w-4"/>{tr("Prossimo appuntamento")}</span>
    <strong className="block my-1 break-words">{prossimo.title || tr("Appuntamento")}</strong>
    {prossimo.appointment_date.split("-").reverse().join("/")} · {prossimo.appointment_time?.slice(0,5) || tr("Ora da definire")}
    <span className="block text-xs mt-1">{nomiStaff.get(prossimo.assigned_to || "")}</span>
  </button>;
  const orario=richiamo(azione) ? azione.split(" · ")[1] : "";
  const scaduta=!!dataAzione && (dataAzione<oggi || (dataAzione===oggi && !!orario && orario<ora));
  const impegni = [
    ...(prossimo && !azione ? [{tab:"appointments" as const, data:prossimo.appointment_date, titolo:prossimo.title || tr("Appuntamento")}] : []),
    ...(vedeAttivita && prossimoCompito ? [{tab:"activities" as const, data:prossimoCompito.due_date?.slice(0,10), titolo:prossimoCompito.title}] : []),
    ...(vedePreventivi && propostaAperta && contattoStabile ? [{tab:"quotes" as const, data:propostaAperta.expires_at?.slice(0,10),
      titolo:[tr(propostaAperta.viewed_at?"Ricontatta il cliente sul preventivo":propostaAperta.sent_at?"Verifica preventivo":"Prepara preventivo"),propostaAperta.quote_number].filter(Boolean).join(" ")}] : []),
  ].sort((a,b)=>(a.data || "9999").localeCompare(b.data || "9999"));
  // Una riga sola (23/12/2026): neutra se non c'è niente, azzurra se pianificata, rossa se in ritardo.
  const altriImpegni = impegni.slice(azione ? 0 : 1);
  const inRitardo = scaduta || (!azione && !!impegni[0]?.data && impegni[0].data < oggi);
  const pianificata = !!azione || impegni.length > 0;
  const bottoneFascia = "h-9 sm:h-7 px-2.5 text-xs tap-compact";
  const banner = <div className={cn("flex items-center flex-wrap gap-x-2 gap-y-1.5 rounded-lg border px-3 py-1.5",
    inRitardo ? "border-destructive/30 bg-destructive/5" : pianificata ? "border-primary/20 bg-primary/5" : "bg-muted/40")}>
    <Clock3 className={cn("h-4 w-4 shrink-0", inRitardo ? "text-destructive dark:text-red-400" : pianificata ? "text-primary" : "text-muted-foreground")}/>
    <p className="min-w-0 flex-1 basis-[180px] max-sm:basis-[80%] break-words text-[13px] leading-snug">
      <span className={cn("mr-1.5 text-xs font-medium", inRitardo ? "text-destructive dark:text-red-400" : pianificata ? "text-primary" : "text-muted-foreground")}>
        {inRitardo ? tr("In ritardo") : richiamo(azione) ? tr("Da richiamare") : tr("Prossima azione")}
        {dataAzione && " · "+(dataAzione===oggi?tr("Oggi"):dataAzione.split("-").reverse().join("/"))}
        {orario && " "+tr("alle")+" "+orario}
      </span>
      <span className={pianificata ? "font-semibold" : "text-muted-foreground"}>{richiamo(azione)?[fullName,azione.split(" · ")[2] && tr("Chi richiama")+" · "+azione.split(" · ")[2]].filter(Boolean).join("  /  "):azione || impegni[0]?.titolo || (vedeAttivita && erroreCompiti ? tr("Attività non disponibili") : vedeAttivita && caricaCompiti ? tr("Caricamento attività…") : tr("Nessuna attività pianificata"))}</span>
    </p>
    {!azione && impegni[0] && <Button variant="outline" size="sm" className={cn(bottoneFascia, inRitardo ? "text-destructive dark:text-red-400" : "text-primary")} onClick={()=>setTab(impegni[0].tab)}>
      {tr("Apri")}{impegni[0].data && " · "+impegni[0].data.split("-").reverse().join("/")}
    </Button>}
    {tab==="details" && canEditOpportunity && !richiamo(corrente.next_action || "") && <Button size="sm" variant="ghost" className={cn(bottoneFascia,"text-muted-foreground max-sm:px-2")} aria-label={tr("Modifica")} aria-expanded={prossimaAperta} disabled={isSaving} onClick={()=>setProssimaAperta(v=>!v)}><Pencil className="!h-3.5 !w-3.5"/><span className="max-sm:hidden">{tr("Modifica")}</span></Button>}
    {/* Mentre legge il richiamo i pulsanti ci sono già, spenti: comparendo dopo spostavano la scheda. */}
    {canEditOpportunity && !!user?.id && !viewAsUserId && contattoStabile && !promemoria.isError && <>
      {richiamo(azione)&&<Button size="sm" variant="ghost" disabled={!registra} className={cn(bottoneFascia,"text-emerald-700 dark:text-emerald-300")} onClick={()=>apriEsito("complete")}>{tr("Fatto")}</Button>}
      <Button size="sm" variant="outline" disabled={!registra} className={bottoneFascia} onClick={()=>apriEsito("schedule")}>{tr(richiamo(azione)?"Sposta":"Pianifica richiamo")}</Button>
      <Button size="sm" variant="outline" disabled={!registra} className={cn(bottoneFascia,"text-primary")} onClick={()=>apriEsito("log")}>{tr("Registra esito")}</Button>
    </>}
    {altriImpegni.length>0 && <div className="flex flex-wrap gap-x-4 gap-y-1 w-full pl-6">
      {altriImpegni.map(i=><button type="button" key={i.tab} className={cn("tap-compact text-xs text-left break-words hover:underline",
        i.data && i.data<oggi ? "text-destructive dark:text-red-400":"text-primary")} onClick={()=>setTab(i.tab)}>
        {i.data && i.data<oggi && tr("In ritardo")+" · "}{i.titolo}{i.data && " · "+i.data.split("-").reverse().join("/")} ↗
      </button>)}
    </div>}
    {promemoria.isError && <Button variant="outline" size="sm" className={bottoneFascia} onClick={()=>void promemoria.refetch()}>{tr("Richiamo non verificato · Riprova")}</Button>}
    {tab==="details" && prossimaAperta && <div className="grid w-full gap-2 pb-1 sm:grid-cols-[1fr_170px]">
      <Textarea aria-label={tr("Prossima azione")} placeholder={tr("Es: Inviare preventivo, Chiamare per follow-up...")}
        disabled={!canEditOpportunity || isSaving} value={azione} onChange={e => setAzione(e.target.value)} className="min-h-9 h-16 resize-none bg-background text-sm sm:h-9" />
      <Input type="date" aria-label={tr("Data")} disabled={!canEditOpportunity || isSaving} value={dataAzione}
        onChange={e => setDataAzione(e.target.value)} className="h-10 bg-background text-sm sm:h-9" />
    </div>}
  </div>;
  // Fase e stato si cambiano dalla sintesi in alto e restano una modifica da salvare con «Aggiorna».
  const cambiaFase = (newStageId: string) => {
    // Auto-update status based on stage's auto_status
    const targetStage = fasiDisponibili.find((s) => s.id === newStageId);
    const statoDellaFase = inferOpportunityStatusFromStage(targetStage, "open");
    // Una fase persa/abbandonata chiede subito il motivo, come il menu Stato.
    if (statoDellaFase === "lost" || statoDellaFase === "abandoned") {
      if (!canEditOpportunity) return toast.error(tr("Serve il permesso di modifica per indicare il motivo della perdita."));
      setFaseInAttesa(newStageId);
      apriMotivoPerdita(statoDellaFase);
    } else {
      setStageId(newStageId);
      setStatus(statoDellaFase);
    }
  };
  const { percorso, vinte, perse } = dividiFasi(fasiDisponibili);
  const segnaVinta = () => {
    setStatus("won");
    if (vinte[0] && canMoveOpportunity) setStageId(vinte[0].id);
    toast.info(tr("Premi Aggiorna per confermare la vittoria."));
  };
  const segnaPersa = () => {
    if (perse[0] && canMoveOpportunity) cambiaFase(perse[0].id);
    else apriMotivoPerdita("lost");
  };
  // Riaprendo si torna a una fase del percorso: quella attuale, o quella con cui la scheda è stata aperta.
  const faseRiapertura = [stageId, iniziale.stage_id].find((id) => percorso.some((f) => f.id === id));
  const riapri = () => {
    if (!faseRiapertura) return;
    if (canMoveOpportunity) setStageId(faseRiapertura);
    setStatus("open");
  };

  const quando = (data: string) => {
    const giorno = oraRoma(new Date(data).getTime())[0];
    const giorni = Math.round((Date.parse(oggi) - Date.parse(giorno)) / 86400000);
    return giorni === 0 ? tr("oggi") : giorni === 1 ? tr("ieri") : giorni > 1 && giorni < 15 ? tr("{n} giorni fa", { n: giorni }) : giorno.split("-").reverse().join("/");
  };
  // Una chiamata è un contatto vero; il resto (messaggi, moduli, passaggi) si chiama «attività».
  const ultimaChiamata = telefonate?.ultima;
  const ultimaAttivita: string | null = opportunity.last_activity_at ?? null;
  const contaLaChiamata = !!ultimaChiamata && (!ultimaAttivita || Date.parse(ultimaChiamata) >= Date.parse(ultimaAttivita) - 60000);
  const propostaScaduta = !!propostaAperta?.expires_at && propostaAperta.expires_at.slice(0, 10) < oggi;
  const vociSintesi: VoceSintesi[] = [
    contaLaChiamata
      ? { chiave: "contatto", icona: <Phone />, etichetta: tr("Ultimo contatto"), testo: [quando(ultimaChiamata!), ESITI_CHIAMATA[telefonate?.storico?.[0]?.outcome || ""] || tr("Chiamata")].join(" · "), apri: () => setTab("registro") }
      : { chiave: "contatto", icona: <History />, etichetta: ultimaAttivita ? tr("Ultima attività") : tr("Ultimo contatto"), testo: ultimaAttivita ? quando(ultimaAttivita) : tr("Nessun contatto registrato"), spenta: !ultimaAttivita, apri: () => setTab("registro") },
    ...(vedePreventivi && contattoStabile ? [catena?.preventivoAccettato
      ? { chiave: "preventivo", icona: <FileText />, etichetta: tr("Preventivo"), testo: [catena.preventivoAccettato.quote_number, tr("Accettato")].filter(Boolean).join(" · "), apri: () => setTab("quotes") }
      : propostaAperta
        ? { chiave: "preventivo", icona: <FileText />, etichetta: tr("Preventivo"), attenzione: propostaScaduta,
            testo: [propostaAperta.quote_number, propostaAperta.viewed_at ? tr("Visto") : propostaAperta.sent_at ? tr("Inviato") : tr("Bozza"),
              propostaAperta.expires_at && tr("Scade {data}", { data: propostaAperta.expires_at.slice(0, 10).split("-").reverse().join("/") })].filter(Boolean).join(" · "), apri: () => setTab("quotes") }
        : { chiave: "preventivo", icona: <FileText />, etichetta: tr("Preventivo"), testo: tr("Nessun preventivo"), spenta: true, apri: () => setTab("quotes") }] : []),
    ...(prossimo ? [{ chiave: "appuntamento", icona: <CalendarDays />, etichetta: tr("Appuntamento"),
      testo: [prossimo.appointment_date.split("-").reverse().join("/"), prossimo.appointment_time?.slice(0, 5)].filter(Boolean).join(" · "), apri: () => setTab("appointments") }] : []),
  ];
  const importo = Number(value);
  // Senza importo la cifra in alto diventa un invito che porta dritto al campo.
  const scriviImporto = () => {
    setTab("details");
    setTimeout(() => { const campo = document.getElementById("valore-opportunita"); campo?.scrollIntoView({ block: "center" }); campo?.focus({ preventScroll: true }); }, 80);
  };
  const sintesi = <SintesiTrattativa telefono={telefono} valore={!canSeeValue ? null : importo > 0 ? formatTreasuryCurrency(importo, "—").replace(/,00(?=\D*$)/, "") : ""}
    onImporto={canEditOpportunity && !isSaving ? scriviImporto : undefined}
    fasi={fasiDisponibili.map((f) => ({ id: f.id, name: f.name, auto_status: f.auto_status }))} faseId={stageId} stato={status}
    puoSpostare={canMoveOpportunity && !isSaving} puoChiudere={canEditOpportunity && !isSaving} puoRiaprire={canEditOpportunity && !isSaving && !!faseRiapertura}
    onFase={cambiaFase} onVinta={segnaVinta} onPersa={segnaPersa} onRiapri={riapri} voci={vociSintesi} />;
  const copiaNumero = <button className="ml-auto shrink-0 whitespace-nowrap text-primary flex items-center gap-1 text-xs" onClick={async()=>{
    try{await navigator.clipboard.writeText(contactPhone);toast.success(tr("Numero copiato"))}
    catch{toast.error(tr("Seleziona il numero e copialo manualmente."))}
  }}><Copy className="w-3 h-3"/>{tr("Copia")}</button>;
  const daCentralino = !!contactPhone && puoChiamare && !!centralino;
  // Dal telefono si chiama con il telefono. Da computer resta solo il centralino: un «tel:» lì non chiama nessuno.
  const daTelefono = telefono && !!contactPhone && !viewAsUserId && !daCentralino;
  const puoScrivere = canEditOpportunity && !viewAsUserId;
  const puoPreventivare = vedePreventivi && (permissions.isAdmin || permissions.canEditPreventivi) && contattoStabile && canEditOpportunity;
  const nuovoPreventivo = (classe: string) => puoPreventivare && <NewPreventivoMenu secondario
    opportunityId={opportunity.id}
    contactId={opportunity.contact_id ?? null}
    size="sm"
    label={tr("Preventivo")}
    className={classe}
  />;
  const tasto = telefono ? "h-14 min-w-0 flex-auto flex-col gap-1 px-1 text-[11px] font-medium [&_svg]:!mr-0 [&_svg]:!size-[18px] [&_svg]:text-primary" : "flex-auto px-2 text-xs";
  const azioni = <div className={cn("flex", telefono ? "gap-1" : "flex-wrap gap-1.5")}>
    {contattoStabile && <>
      {daCentralino && <Button size="sm" variant="outline" className={tasto} disabled={softphone?.status!=="idle"} onClick={()=>softphone?.startCall(contactPhone,{name:fullName,contactId:opportunity.contact_id})}><Phone className="h-4 w-4"/>{tr("Chiama")}</Button>}
      {daTelefono && <Button size="sm" variant="outline" className={tasto} asChild><a href={`tel:${contactPhone.replace(/[^+\d]/g,"")}`}><Phone className="h-4 w-4"/>{tr("Chiama")}</a></Button>}
      {puoScrivere && contactPhone && <Button size="sm" variant="outline" className={tasto} onClick={()=>setQuickSend({open:true,channel:"whatsapp"})}><MessageCircle className="h-4 w-4"/>WhatsApp</Button>}
      {puoScrivere && contactEmail && <Button size="sm" variant="outline" className={tasto} onClick={()=>setQuickSend({open:true,channel:"email"})}><Mail className="h-4 w-4"/>{tr("Email")}</Button>}
      {puoScrivere && contactPhone && <Button size="sm" variant="outline" className={tasto} onClick={()=>setQuickSend({open:true,channel:"sms"})}>{telefono && <MessageSquare className="h-4 w-4"/>}SMS</Button>}
    </>}
    {telefono && vedeAgenda && <Button size="sm" variant="outline" className={tasto} aria-label={tr("Appuntamento")} onClick={()=>setTab("appointments")}><CalendarDays className="h-4 w-4"/>{tr("Agenda")}</Button>}
    {telefono && nuovoPreventivo(tasto)}
    {!telefono && registra && <Button size="sm" variant="outline" className={cn("w-full text-primary",(tab==="details"||tab==="activities"||tab==="notes")&&"max-lg:hidden")} onClick={()=>apriEsito("log")}><PhoneOutgoing className="h-4 w-4"/>{tr("Registra chiamata")}</Button>}
  </div>;

  return (
    <>
    {open && <OpportunityPrintSheet scheda={schedaStampa} />}
    <Dialog open={open} onOpenChange={o => { if (!o) chiudi(); }}>
      {/* Altezza FISSA su desktop (21/09/2026): con sm:h-auto il pop-up si
          stringeva e si allungava a ogni sezione — Note e Attività corte,
          Dettagli lunga — e la barra laterale saltava. Ora ogni sezione scorre
          dentro lo stesso riquadro. Su telefono resta a tutto schermo. */}
      <DialogContent className="w-screen h-[100dvh] outline-none [overflow-wrap:anywhere] max-w-none max-h-[100dvh] rounded-none sm:w-[96vw] sm:max-w-[1190px] overflow-hidden sm:h-[min(88vh,880px)] sm:max-h-[92vh] sm:rounded-lg flex flex-col p-0 gap-0 [&>button]:hidden"
        // All'apertura nessun pulsante evidenziato: il primo sarebbe «Appuntamento», che non c'entra.
        onOpenAutoFocus={(e) => { e.preventDefault(); (e.target as HTMLElement).focus({ preventScroll: true }); }}>
        {/* Header */}
        <div className="sticky top-0 z-10 bg-background px-3 sm:px-5 pt-2 sm:pt-3 pb-1.5 sm:pb-3">
          <div className="flex items-start gap-2 max-sm:items-center">
            <button
              type="button"
              onClick={chiudi}
              className="sm:hidden shrink-0 -ml-1 mt-0.5 h-9 w-9 inline-flex items-center justify-center rounded-full hover:bg-muted active:bg-muted/70 transition-colors"
              aria-label={tr("Chiudi")}
            >
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5"/><path d="m12 19-7-7 7-7"/></svg>
            </button>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <DialogTitle className="min-w-0 text-[15px] sm:text-lg font-semibold leading-tight truncate">
                  {name || fullName}
                </DialogTitle>
                <Badge variant="outline" className={cn("shrink-0", COLORE_STATO[status])}>{tr(STATUS_OPTIONS.find(s=>s.value===status)?.label ?? status)}</Badge>
                {/* SALES OS: opportunità ferma, detto a parole */}
                {(() => {
                  const stageTouchedAt = opportunity.stage_changed_at || opportunity.updated_at;
                  const daysSince = stageTouchedAt
                    ? Math.floor((nowMs - new Date(stageTouchedAt).getTime()) / 86400000)
                    : 0;
                  return daysSince >= 14 && opportunity.status === "open" ? (
                    <span className="shrink-0 text-xs font-semibold text-orange-700 dark:text-orange-300">
                      <span className="max-sm:hidden">{tr("Ferma da {n} giorni", { n: daysSince })}</span>
                      <span className="sm:hidden" title={tr("Ferma da {n} giorni", { n: daysSince })}>{tr("{n} gg", { n: daysSince })}</span>
                    </span>
                  ) : null;
                })()}
              </div>
              <DialogDescription className="truncate text-xs text-muted-foreground mt-0.5">
                {[fullName===name.trim()?"":fullName,contactCity,nomiStaff.get(assignedTo),pipelineName,source].filter(Boolean).join(" · ")}
              </DialogDescription>
            </div>
            {/* Da telefono queste due stanno nella riga di icone, con Chiama e WhatsApp. */}
            <div className="flex gap-2 items-center max-sm:hidden">
              {vedeAgenda && <Button size="sm" variant="outline" onClick={()=>setTab("appointments")}><CalendarDays className="w-4 h-4"/>{tr("Appuntamento")}</Button>}
              {/* Crea preventivo direttamente dal deal — link contatto/opportunità preservato.
                  Non nel CRM di piattaforma: lì si vendono servizi, non preventivi di cantiere. */}
              {nuovoPreventivo("")}
            </div>
            {/* Solo da computer: sul telefono non serve e ruba spazio. Solo l'icona, il nome sta nel suggerimento. */}
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="hidden lg:inline-flex shrink-0 h-9 w-9"
              onClick={() => window.print()}
              title={tr("Stampa tutta la scheda in formato A4")}
              aria-label={tr("Stampa la scheda")}
            >
              <Printer className="h-4 w-4" />
            </Button>
            <button
              type="button"
              onClick={chiudi}
              className="hidden sm:inline-flex shrink-0 h-9 w-9 items-center justify-center rounded-md hover:bg-muted transition-colors"
              aria-label={tr("Chiudi")}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
            </button>
          </div>
          {!telefono && <div className="mt-2.5">{sintesi}</div>}
        </div>

        <Separator />

        <div className="flex flex-col flex-1 min-h-0">
          <div className="border-b shrink-0 overflow-x-auto">
            <div className="flex px-3 sm:justify-between min-w-max">
              {sidebarTabs.filter(t=>t.enabled).map((t) => (
                <button
                  key={t.key}
                  onClick={() => {
                    if (!t.enabled) { toast.info(tr("{label}: in arrivo", { label: String(t.label ?? "") })); return; }
                    setTab(t.key);
                  }}
                  // Mobile: tre schede a tutta larghezza (Dettagli, Registro,
                  // Appunti); le altre sette scorrevano di lato fuori schermo.
                  className={`shrink-0 flex items-center gap-1.5 sm:gap-2 px-3 sm:px-2 lg:px-4 py-2.5 text-xs whitespace-nowrap transition-colors text-left rounded-lg sm:rounded-none tap-compact max-sm:flex-1 max-sm:justify-center max-sm:py-2 ${
                    MOBILE_TABS.has(t.key) || tab === t.key ? "" : "max-sm:hidden"
                  } ${
                    tab === t.key
                      ? "text-primary font-medium border-b-2 border-primary max-sm:bg-primary/10"
                      : "text-muted-foreground border-b-2 border-transparent hover:text-foreground hover:bg-muted/50"
                  } ${!t.enabled ? "opacity-50" : ""}`}
                  aria-label={t.label}
                  aria-current={tab === t.key ? "page" : undefined}
                >
                  <span className="max-lg:hidden">{t.icon}</span>
                  <span className="leading-tight sm:hidden">{t.mobileLabel || t.label}</span>
                  <span className="leading-tight hidden sm:inline">{t.key==="details"?tr("Riepilogo"):t.key==="appointments"?tr("Appuntamenti"):t.key==="registro"?tr("Cronologia"):t.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Content */}
          <div className="flex flex-1 min-h-0">
          <ScrollArea key={tab} className={cn("flex-1 min-w-0",tab==="details" && "sm:bg-muted/30",tab==="appointments" && contattoStabile && !!companyId && "hidden")}>
            <div className="space-y-2.5 px-4 pt-3 sm:px-5 lg:hidden">
              {telefono && tab==="details" && sintesi}
              {telefono ? azioni : <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                {contactPhone && <div className="flex items-center gap-2 text-sm"><Phone className="h-4 w-4 shrink-0"/><span className="min-w-0">{contactPhone}</span>{copiaNumero}</div>}
                <div className="min-w-0 flex-1">{azioni}</div>
              </div>}
            </div>
            {recuperabile && !modificata && <div className="mx-4 mt-3 rounded-lg border p-3 flex flex-wrap items-center gap-2 text-sm">{tr("Bozza disponibile in questa scheda del browser")}
              <Button size="sm" onClick={recuperaBozza}>{tr("Ripristina")}</Button>
              <Button size="sm" variant="outline" onClick={eliminaBozza}>{tr("Elimina bozza")}</Button>
            </div>}
            {duplicati.data && tab==="details" && <p role="status" className="mx-4 mt-3 p-2 text-sm rounded-lg border border-orange-200 bg-orange-50 text-orange-800 dark:border-orange-900 dark:bg-orange-950/50 dark:text-orange-200">{tr("Possibile duplicato. Un altro contatto usa questo telefono o questa email. Controlla prima di salvare.")}</p>}
            {(tab==="details"||tab==="activities"||tab==="notes")&&<div className="px-4 sm:px-5 pt-3 sm:pt-4 -mb-1 sm:-mb-2">{banner}</div>}
            <div className="p-4 sm:p-5" ref={element => { if (element) element.inert = isSaving; }}>
              {tab === "details" && (
                <div onChangeCapture={()=>setBozza(true)} className="flex flex-col gap-3">
                  {/* Contatto Dettagli — telefono e tablet: in fondo (prima vengono
                      fase, valore e prossima azione); sul telefono solo nome, email e
                      telefono, l'anagrafica completa è nella scheda contatto. */}
                  <details className={cn("order-6 group/dati", RIQUADRO)}><summary className={cn("cursor-pointer list-none [&::-webkit-details-marker]:hidden", TITOLO_SEZIONE)}><User className="h-4 w-4 shrink-0 text-primary"/><span className="min-w-0 flex-1">{tr("Dati del contatto")} · {fullName}</span><ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open/dati:rotate-180"/></summary>
                    <div className="flex items-center justify-between mt-3 mb-2.5 sm:mb-3 gap-2">
                      <h3 className="text-sm font-semibold">{tr("Contatto")}</h3>
                      <label className="flex items-center gap-1.5 text-[11px] sm:text-xs text-muted-foreground cursor-pointer shrink-0 max-sm:hidden">
                        <Checkbox checked={hideEmpty} onCheckedChange={(c) => setHideEmpty(!!c)} className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                        <span className="hidden sm:inline">{tr("Nascondi campi vuoti")}</span>
                        <span className="sm:hidden">{tr("Nascondi vuoti")}</span>
                      </label>
                    </div>

                    <div className="space-y-2.5 sm:space-y-3">
                      {/* Contact name - with change button */}
                      {!changingContact ? (
                        <div className="space-y-1">
                          <Label className="text-[11px] sm:text-xs text-muted-foreground">{tr("Nome contatto")}</Label>
                          <div className="flex items-center gap-2">
                            <div className="flex items-center gap-2 h-10 sm:h-9 px-3 border rounded-md bg-muted/30 text-sm flex-1 min-w-0">
                              <User className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                              {!pendingContactId && opportunity.contact_id ? (
                                <button
                                  type="button"
                                  onClick={() => { lascia(`${routePrefix}/contatti/${opportunity.contact_id}`); }}
                                  className="group/clink inline-flex items-center gap-1 min-w-0 text-left hover:text-primary transition-colors"
                                  title={tr("Apri scheda contatto")}
                                >
                                  <span className="truncate group-hover/clink:underline">{fullName || "—"}</span>
                                  <ExternalLink className="h-3 w-3 shrink-0 opacity-50 group-hover/clink:opacity-100" />
                                </button>
                              ) : (
                                <span className="truncate">{pendingContactId ? contactSearch : (fullName || "—")}</span>
                              )}
                            </div>
                            <Button
                              variant="outline"
                              size="icon"
                              className="h-10 w-10 sm:h-9 sm:w-auto sm:px-3 sm:gap-1 shrink-0"
                              onClick={() => {
                                setChangingContact(true);
                                setContactSearch("");
                                setShowNewContactForm(false);
                                setPendingContactId(null);
                              }}
                              disabled={!canEditContact || bozzaAgenda || prenotando || !!Object.keys(campiContattoEdit).length} title={bozzaAgenda ? tr("Completa o scarta la bozza di appuntamento prima di cambiare contatto") : undefined} aria-label={tr("Cambia contatto")}
                            >
                              <RefreshCw className="h-3.5 w-3.5 sm:h-3 sm:w-3" />
                              <span className="hidden sm:inline text-xs">{tr("Cambia")}</span>
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <Label className="text-xs text-muted-foreground">{tr("Cerca o crea contatto")}</Label>
                          <div className="relative">
                            <Input
                              placeholder={tr("Cerca contatto...")}
                              value={contactSearch}
                              onChange={(e) => {
                                setContactSearch(e.target.value);
                                setShowContactDropdown(true);
                                setShowNewContactForm(false);
                              }}
                              onFocus={() => setShowContactDropdown(true)}
                              onBlur={() => setTimeout(() => setShowContactDropdown(false), 200)}
                              className="h-10 sm:h-9 text-sm"
                            />
                            {showContactDropdown && (
                              <div className="absolute z-50 w-full mt-1 bg-background border rounded-md shadow-lg max-h-48 overflow-y-auto">
                                {searchContacts.length > 0 ? (
                                  searchContacts.map((c: any) => (
                                    <button
                                      key={c.id}
                                      className="w-full text-left px-3 py-2 text-sm hover:bg-accent transition-colors border-b last:border-b-0 flex items-center gap-2"
                                      onMouseDown={(e) => e.preventDefault()}
                                      onClick={() => {
                                        handleSelectExistingContact(c);
                                        setChangingContact(false);
                                      }}
                                    >
                                      <User className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                                      <div className="min-w-0">
                                        <p className="font-medium text-xs truncate">{c.first_name} {c.last_name || ""}</p>
                                        {c.email && <p className="text-[11px] text-muted-foreground truncate">{c.email}</p>}
                                      </div>
                                    </button>
                                  ))
                                ) : (
                                  <div className="flex flex-col items-center py-4 text-muted-foreground">
                                    <DatabaseZap className="h-6 w-6 mb-1 opacity-40" />
                                    <p className="text-xs">{tr("Nessun risultato")}</p>
                                  </div>
                                )}
                                <button
                                  className="w-full text-left px-3 py-2.5 text-sm hover:bg-accent transition-colors flex items-center gap-2 text-primary font-medium border-t"
                                  onMouseDown={(e) => e.preventDefault()}
                                  onClick={() => {
                                    setShowNewContactForm(true);
                                    setShowContactDropdown(false);
                                    setChangingContact(false);
                                    setPendingContactId(null);
                                    if (searchTrimmed) setNewContactName(searchTrimmed);
                                  }}
                                >
                                  <UserPlus className="h-3.5 w-3.5" />
                                  + {searchTrimmed || ""} {tr("(Crea nuovo contatto)")}
                                </button>
                              </div>
                            )}
                          </div>
                          <button
                            className="text-xs text-muted-foreground hover:text-foreground"
                            onClick={() => {
                              setChangingContact(false);
                              setPendingContactId(null);
                            }}
                          >
                            {tr("Annulla")}
                          </button>
                        </div>
                      )}

                      {/* New contact inline form */}
                      {showNewContactForm && (
                        <div className="space-y-2 p-3 rounded-lg border border-dashed bg-muted/30">
                          <div className="flex items-center justify-between">
                            <Label className="text-xs font-semibold flex items-center gap-1.5"><UserPlus className="h-3.5 w-3.5" /> {tr("Nuovo contatto")}</Label>
                            <button className="text-xs text-muted-foreground hover:text-foreground" onClick={() => setShowNewContactForm(false)}>{tr("Annulla")}</button>
                          </div>
                          <Input placeholder={tr("Nome e cognome *")} value={newContactName} onChange={(e) => setNewContactName(e.target.value)} className="h-10 sm:h-9 text-sm" />
                          <div className="grid grid-cols-2 gap-2">
                            <Input placeholder="Email" value={newContactEmail} onChange={(e) => setNewContactEmail(e.target.value)} className="h-10 sm:h-9 text-sm" type="email" />
                            <Input placeholder={tr("Telefono")} value={newContactPhone} onChange={(e) => setNewContactPhone(e.target.value)} className="h-10 sm:h-9 text-sm" type="tel" />
                          </div>
                        </div>
                      )}

                      <fieldset disabled={!canEditContact || !!pendingContactId} className="space-y-2 min-w-0">
                      {contact && !pendingContactId && !showNewContactForm && (
                        <div className="grid grid-cols-2 gap-2 max-sm:hidden">
                          <div className="space-y-1">
                            <Label className="text-xs text-muted-foreground">{tr("Nome")}</Label>
                            <Input value={contactFirstName} onChange={(e) => setContactFirstName(e.target.value)} disabled={!canEditContact} className="h-10 sm:h-9 text-sm" />
                          </div>
                          <div className="space-y-1">
                            <Label className="text-xs text-muted-foreground">{tr("Cognome")}</Label>
                            <Input value={contactLastName} onChange={(e) => setContactLastName(e.target.value)} disabled={!canEditContact} className="h-10 sm:h-9 text-sm" />
                          </div>
                        </div>
                      )}

                      {(!hideEmpty || contactEmail) && !showNewContactForm && (
                        <div className="space-y-1">
                          <Label className="text-xs text-muted-foreground">{tr("Email primaria")}</Label>
                          <div className="relative">
                            <Mail className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                            <Input value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} type="email" inputMode="email" className="h-10 sm:h-9 text-sm pl-8" />
                          </div>
                        </div>
                      )}

                      {(!hideEmpty || contactPhone) && !showNewContactForm && (
                        <div className="space-y-1">
                          <Label className="text-xs text-muted-foreground">{tr("Telefono primario")}</Label>
                          <div className="relative">
                            <Phone className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                            <Input value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} type="tel" inputMode="tel" className="h-10 sm:h-9 text-sm pl-8" />
                          </div>
                        </div>
                      )}

                      </fieldset>
                    </div>
                  </details>

                  {/* Opportunità Dettagli */}
                  <div className="contents">
                    <div className="contents">
                      {/* Catena commerciale: commessa nata dal deal, o vittoria da confermare */}
                      {catena?.commessa && (
                        <button
                          type="button"
                          onClick={() => navigate(`/azienda/ordini/${catena.commessa!.id}`)}
                          className="w-full flex items-center justify-between gap-2 rounded-md border border-green-200 bg-green-50 dark:border-green-900 dark:bg-green-950/40 px-2.5 py-2 text-xs text-green-800 dark:text-green-300 hover:bg-green-100 dark:hover:bg-green-950/70 transition-colors"
                        >
                          <span>
                            {tr("Da questo deal è nata la commessa")}{" "}
                            <span className="font-semibold">{catena.commessa.order_code ?? "—"}</span>
                          </span>
                          <span className="underline shrink-0">{tr("Apri")}</span>
                        </button>
                      )}
                      {vedePreventivi && !catena?.commessa && catena?.preventivoAccettato && status === "open" && (
                        <div className="flex items-center justify-between gap-2 rounded-md border border-orange-200 bg-orange-50 dark:border-orange-900 dark:bg-orange-950/40 px-2.5 py-2 text-xs text-orange-800 dark:text-orange-300">
                          <span>
                            {tr("Il preventivo {numero} è stato accettato: questo deal è ancora aperto.", { numero: catena.preventivoAccettato.quote_number ?? "" })}
                          </span>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-6 text-xs shrink-0"
                            disabled={isSaving || !canEditOpportunity}
                            onClick={segnaVinta}
                          >
                            {tr("Segna come vinta")}
                          </Button>
                        </div>
                      )}

                      <section className={cn("order-1 space-y-2.5 sm:space-y-3", RIQUADRO)}>
                      <div className="flex min-h-7 items-center justify-between gap-2">
                        <h3 className={TITOLO_SEZIONE}><Handshake className="h-4 w-4 shrink-0 text-primary"/>{tr("Trattativa")}</h3>
                        {puoGestire && <Button size="sm" variant="ghost" className="h-7 px-2 text-xs text-muted-foreground tap-compact" disabled={definizioni.isLoading||definizioni.isError} onClick={()=>setModello(true)}><Settings2 className="h-3.5 w-3.5"/>{tr("Modelli e campi")}</Button>}
                      </div>
                      {/* Fase: si cambia dalla sintesi in alto. Qui i dati che si correggono, quattro per riga. */}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-2.5">
                      <div className="space-y-1 col-span-2">
                        <Label className="text-xs text-muted-foreground">{tr("Nome opportunità")}</Label>
                        <Input disabled={!canEditOpportunity} value={name} onChange={(e) => setName(e.target.value)} className="h-10 sm:h-9 text-sm" />
                      </div>
                        {/* Mobile no: la sequenza (pipeline) si cambia dal computer. */}
                        <div className="space-y-1 max-sm:hidden">
                          <Label className="text-xs text-muted-foreground">{tr("Sequenza")}</Label>
                          {canMoveOpportunity && pipelines.length > 1 ? (
                            <Select
                              value={pipelineId}
                              onValueChange={(nuovaPipeline) => {

                                // Cambiando pipeline la fase vecchia non esiste più:
                                // si parte dalla prima della nuova.
                                const fasi = (pipelines.find((p: any) => p.id === nuovaPipeline)?.marketing_pipeline_stages ?? []) as Array<{ id: string; name: string; auto_status?: string | null }>;
                                const prima = fasi[0];
                                if (!prima) return toast.error(tr("Questa sequenza non ha fasi."));
                                if (!canEditOpportunity && ["lost", "abandoned"].includes(inferOpportunityStatusFromStage(prima, "open"))) return toast.error(tr("Serve il permesso di modifica per indicare il motivo della perdita."));
                                setPipelineId(nuovaPipeline);
                                if (prima) {
                                  setStageId(prima.id);
                                  setStatus(inferOpportunityStatusFromStage(prima, "open"));
                                }
                              }}
                            >
                              <SelectTrigger className={SELECT_TRIGGER_CLS}><SelectValue placeholder={tr("Sequenza")} /></SelectTrigger>
                              <SelectContent>
                                {pipelines.map((p: any) => (
                                  <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          ) : (
                            <div className="h-10 sm:h-9 px-3 border rounded-md bg-muted/30 text-sm flex items-center truncate">
                              {pipelineName || "—"}
                            </div>
                          )}
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs text-muted-foreground">{tr("Stato")}</Label>
                          <Select disabled={!canEditOpportunity} value={status} onValueChange={handleStatusChange}>
                            <SelectTrigger className={SELECT_TRIGGER_CLS}><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {STATUS_OPTIONS.map((s) => (
                                <SelectItem key={s.value} value={s.value}>{tr(s.label)}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs text-muted-foreground">{tr("Valore €")}</Label>
                          {canSeeValue ? <Input id="valore-opportunita" value={value} disabled={!canEditOpportunity} onChange={(e) => setValue(e.target.value)} type="number" inputMode="decimal" className="h-10 sm:h-9 text-sm" /> : <p className="text-sm">{tr("Valore riservato")}</p>}
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs text-muted-foreground">
                            {tr("Chiusura prevista")}
                          </Label>
                          <Input type="date" disabled={!canEditOpportunity} value={scadenza} onChange={e => setScadenza(e.target.value)} className="h-10 sm:h-9 text-sm" />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs text-muted-foreground">
                            {tr("Probabilità %")}
                          </Label>
                          <Input type="number" min="0" max="100" placeholder={tr("Auto da stage")} disabled={!canEditOpportunity}
                            value={probabilita} onChange={e => setProbabilita(e.target.value)} className="h-10 sm:h-9 text-sm" />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs text-muted-foreground">{tr("Venditore")}</Label>
                          <Select disabled={!canAssignOpportunity} value={salespeople.some((s: any) => s.id === assignedTo) ? assignedTo : "none"} onValueChange={(v) => setAssignedTo(v === "none" ? "" : v)}>
                            <SelectTrigger className={SELECT_TRIGGER_CLS}><SelectValue placeholder={tr("Non assegnato")} /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="none">{tr("Non assegnato")}</SelectItem>
                              {salespeople.map((s: any) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs text-muted-foreground">{tr("Call Center")}</Label>
                          <Select disabled={!canAssignOpportunity} value={callCenterUsers.some((s: any) => s.id === callCenterId) ? callCenterId : "none"} onValueChange={(v) => setCallCenterId(v === "none" ? "" : v)}>
                            <SelectTrigger className={SELECT_TRIGGER_CLS}><SelectValue placeholder={tr("Nessuno")} /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="none">{tr("Nessuno")}</SelectItem>
                              {callCenterUsers.map((s: any) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs text-muted-foreground">{tr("Follower")}</Label>
                          <Select disabled={!canAssignOpportunity} value={staff.some((s: any) => s.id === followerId) ? followerId : "none"} onValueChange={(v) => setFollowerId(v === "none" ? "" : v)}>
                            <SelectTrigger className={SELECT_TRIGGER_CLS}><SelectValue placeholder={tr("Nessuno")} /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="none">{tr("Nessuno")}</SelectItem>
                              {staff.map((s: any) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs text-muted-foreground">{tr("Nome dell'azienda")}</Label>
                          <Input disabled={!canEditOpportunity} value={companyName} onChange={(e) => setCompanyName(e.target.value)} className="h-10 sm:h-9 text-sm" />
                        </div>
                        <div className="space-y-1">
                          <Label className="text-xs text-muted-foreground">{tr("Fonte dell'opportunità")}</Label>
                          <Input disabled={!canEditOpportunity} value={source} onChange={(e) => setSource(e.target.value)} className="h-10 sm:h-9 text-sm" />
                        </div>
                      </div>

                      {/* Persa: il motivo si legge e si cambia da qui. Prima esisteva
                          solo dentro la finestra che si apriva cambiando lo stato: con
                          l'opportunità già persa non si riapriva più. */}
                      {(status === "lost" || status === "abandoned") && (
                        <div className="flex items-center justify-between gap-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2">
                          <div className="min-w-0">
                            <p className="text-xs text-muted-foreground">{tr("Motivo della perdita")}</p>
                            <p className="truncate text-sm font-medium">
                              {motivoPerditaScritto || tr("Non indicato")}
                            </p>
                          </div>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="shrink-0"
                            disabled={!canEditOpportunity}
                            onClick={() => apriMotivoPerdita(status === "abandoned" ? "abandoned" : "lost")}
                          >
                            {motivoPerditaScritto ? tr("Cambia") : tr("Indica il motivo")}
                          </Button>
                        </div>
                      )}

                      <div className="space-y-1">
                        <Label className="text-xs text-muted-foreground">{tr("Etichette")}</Label>
                        <fieldset disabled={!canEditOpportunity}><TagSelector selectedTags={oppTags} onTagsChange={v => { if (canEditOpportunity) setOppTags(v); }} /></fieldset>
                      </div>

                      <div className="space-y-1 lg:hidden">
                        <Label className="text-xs text-muted-foreground">{tr("Appunti")}</Label>
                        {/* Un posto solo (23/09/2026): gli appunti della sezione
                            «Appunti». Qui se ne vede l'ultimo e un clic porta a
                            tutti. Anche quello che scrivono i flussi automatici
                            nel campo della scheda finisce lì, spostato dal
                            trigger nota_scheda_nel_registro. «Registro» resta
                            al registro attività, che è un'altra cosa. */}
                        {ultimaNotaRegistro ? (
                          <button
                            type="button"
                            onClick={() => setTab("notes")}
                            className="block w-full text-left text-[11px] text-muted-foreground hover:text-primary transition-colors"
                          >
                            <span className="font-medium">{tr("Appunti: {n}", { n: notes.length })}</span>
                            {` ${tr("· l'ultimo del")} `}
                            {format(new Date(ultimaNotaRegistro.created_at), "d MMM yyyy", { locale: dateFnsCampo() })}
                            {": "}
                            <span className="italic">
                              «{String(ultimaNotaRegistro.content ?? "").slice(0, 90)}{String(ultimaNotaRegistro.content ?? "").length > 90 ? "…" : ""}»
                            </span>
                            <span className="text-primary"> {tr("· vedi tutti")}</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setTab("notes")}
                            className="block w-full text-left text-[11px] text-muted-foreground hover:text-primary transition-colors"
                          >
                            {tr("Nessun appunto ·")} <span className="text-primary">{tr("scrivine uno")}</span>
                          </button>
                        )}
                      </div>

                      {/* CRM di piattaforma: il servizio venduto e il passaggio da
                          trattativa vinta a relazione ricorrente. */}
                      {isPlatformCrm && (
                        <>
                          <ServizioAedixFields
                            productLineId={productLineId}
                            packageId={packageId}
                            disabled={!canEditOpportunity}
                            onChange={({ productLineId: pl, packageId: pk }) => { setProductLineId(pl); setPackageId(pk); }}
                          />

                          {clienteServizio ? (
                            <div className="flex items-center justify-between gap-2 rounded-md border border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/40 px-2.5 py-2 text-xs text-emerald-800 dark:text-emerald-300">
                              <span>
                                {tr("Da questo deal è nato il cliente-servizio")}{" "}
                                <span className="font-semibold">{clienteServizio.cliente_nome}</span>
                                {clienteServizio.stato !== "attivo" && ` (${clienteServizio.stato})`}
                              </span>
                              <a href="/admin/marketing/clienti-servizio" className="underline shrink-0">{tr("Apri")}</a>
                            </div>
                          ) : opportunity.status === "won" ? (
                            <div className="flex items-center justify-between gap-2 rounded-md border border-sky-200 bg-sky-50 dark:border-sky-900 dark:bg-sky-950/40 px-2.5 py-2 text-xs text-sky-800 dark:text-sky-300">
                              <span>{tr("Trattativa vinta: manca la relazione ricorrente con i suoi incassi.")}</span>
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-6 text-xs shrink-0"
                                disabled={!canEditOpportunity}
                                onClick={() => setConvertiOpen(true)}
                              >
                                {tr("Crea cliente-servizio")}
                              </Button>
                            </div>
                          ) : null}
                        </>
                      )}

                      </section>

                      {contact && !showNewContactForm && (
                        <fieldset disabled={!canEditContact || !!pendingContactId || geo.isLoading || geo.isError} className={cn("order-3 min-w-0 space-y-2.5", RIQUADRO)}>
                          <div className="flex items-center justify-between gap-2">
                            <h3 className={TITOLO_SEZIONE}><MapPin className="h-4 w-4 shrink-0 text-primary"/>{tr("Indirizzo del contatto")}</h3>
                            <span className="text-xs text-muted-foreground">{tr("Anagrafica condivisa")}</span>
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-[1.7fr_1.2fr_0.8fr_1.2fr] gap-3">
                            <div className="space-y-1 col-span-2 sm:col-span-1 min-w-0">
                              <Label htmlFor="opp-contatto-indirizzo" className="text-xs text-muted-foreground">{tr("Indirizzo")}</Label>
                              <CampoIndirizzo id="opp-contatto-indirizzo" value={contactAddress} onChange={setContactAddress}
                                onScegli={(a)=>{
                                  setContactAddress(a.via);
                                  if(a.citta)setContactCity(a.citta);
                                  if(a.provincia)cambiaProvincia(a.provincia);
                                }}
                                placeholder={tr("Via e numero civico")} className="h-10 sm:h-9 text-sm"/>
                            </div>
                            <div className="space-y-1">
                              <Label htmlFor="opp-city" className="text-xs text-muted-foreground">{tr("Città")}</Label>
                              <Input id="opp-city" value={contactCity} onChange={e=>setContactCity(e.target.value)} className="h-10 sm:h-9 text-sm"/>
                            </div>
                            <div className="space-y-1">
                              <Label htmlFor="opp-province" className="text-xs text-muted-foreground">{tr("Provincia")}</Label>
                              <Input id="opp-province" value={contactProvince} onChange={e=>cambiaProvincia(e.target.value)} placeholder={tr("Es: RM")} className="h-10 sm:h-9 text-sm"/>
                            </div>
                            <div className="space-y-1 col-span-2 sm:col-span-1 min-w-0">
                              <Label htmlFor="opp-region" className="text-xs text-muted-foreground">{tr("Regione")}</Label>
                              <Select disabled={!canEditContact || !!pendingContactId || geo.isLoading || geo.isError} value={contactRegion || "__none__"} onValueChange={v=>setContactRegion(v==="__none__"?"":v)}>
                                <SelectTrigger id="opp-region" className="h-10 sm:h-9 text-sm"><SelectValue placeholder="—"/></SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="__none__">—</SelectItem>
                                  {REGION_OPTIONS.map(r=><SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}
                                </SelectContent>
                              </Select>
                            </div>
                          </div>
                        </fieldset>
                      )}
                      {geo.isError && <p role="alert" className="order-3 text-sm">{tr("Indirizzo non disponibile")} <Button variant="outline" size="sm" onClick={()=>void geo.refetch()}>{tr("Riprova")}</Button></p>}

                      {contattoStabile && (erroreDefContatto || erroreValoriContatto) && <p role="alert" className="order-4">{tr("Campi del contatto non disponibili")}</p>}
                      {contattoStabile && campiCondivisi.length>0 && <details className={cn("order-4", RIQUADRO)} open={campiCondivisi.length<=4 || undefined}>
                        <summary className="cursor-pointer text-sm font-semibold">{tr("Campi del contatto")} · {campiCondivisi.length}</summary>
                        <p className="text-xs text-muted-foreground mt-1">{tr("Le modifiche valgono per tutte le opportunità di questo contatto.")}</p>
                        <div className="grid gap-3 sm:grid-cols-2 mt-3">{campiCondivisi.map(c=>
                          <CustomFieldInput key={c.id} fieldId={c.id} label={c.name} type={c.field_type}
                            options={c.options} helpText={c.help_text} required={!!c.is_required}
                            disabled={!canEditContact || isSaving || leggeValoriContatto || erroreDefContatto || erroreValoriContatto}
                            value={contactCustomValues[c.id] ?? ""}
                            onChange={v=>setCampiContattoEdit(prev=>({...prev,[c.id]:serializeFieldValue(v)}))}/>)}</div>
                      </details>}
                      {[...new Set(campiVisibili.map(c=>regolaCampo(c).modello||""))].map(gruppo=><div key={gruppo} className={cn("order-4 space-y-3", RIQUADRO)}>
                        <h3 className={TITOLO_SEZIONE}><ListChecks className="h-4 w-4 shrink-0 text-primary"/>{gruppo || tr("Campi dell’azienda")}</h3>
                      <div className="grid sm:grid-cols-2 gap-3">
                        {campiVisibili.filter(c=>(regolaCampo(c).modello||"")===gruppo).map(c => hideEmpty && !c.is_required && vuoto(oppCustomValues[c.id]) ? null :
                          <CustomFieldInput key={c.id} fieldId={c.id} label={/^indirizzo (del )?cantiere$/i.test(c.name)?tr("Indirizzo"):c.name} type={c.field_type}
                            options={c.options} helpText={c.help_text} required={c.is_required}
                            disabled={!canEditOpportunity || isSaving || lettura.isLoading || lettura.isError}
                            value={oppCustomValues[c.id] ?? ""}
                            onChange={v => setModifiche(prev => ({...prev, [c.id]:serializeFieldValue(v)}))} />)}
                      </div>
                      </div>)}
                    </div>
                  </div>
                </div>
              )}

              {tab === "notes" && (
                <div className="space-y-4">
                  {/* Un posto solo (23/09/2026, il titolare: «avere due note
                      non va bene per niente»). C'era anche il campo «Note»
                      della scheda, riempito dai flussi automatici: adesso quel
                      testo diventa un appunto (trigger
                      nota_scheda_nel_registro), quindi qui c'è tutto. Si
                      chiamano «Appunti» perché accanto c'è già il registro
                      delle attività: due registri nella stessa scheda
                      confondevano. */}
                  {/* Mobile no: il titolo è la scheda stessa. */}
                  <div className="flex items-center gap-2 pt-1 max-sm:hidden">
                    <span className="text-xs font-medium">{tr("Appunti")}</span>
                    <span className="text-[11px] text-muted-foreground">{tr("ognuno con data e autore")}</span>
                  </div>
                  {editorNota(false)}
                  <div className="flex flex-wrap gap-2 items-center">
                    <select className="rounded-md border bg-background h-9 px-2 text-sm" aria-label="Filtra appunti" value={origineNota} onChange={e=>filtraOrigine(e.target.value)}>
                      <option value="">Tutti gli appunti</option><option value="preferiti">In evidenza</option>
                      <option value="chiamata">Chiamate</option><option value="richiamo">Richiami</option>
                    </select>
                    {(storico.length > 1 || ricercaNote) && <Input type="search" className="flex-1 min-w-40 h-9"
                      aria-label={tr("Cerca negli appunti")} placeholder={tr("Cerca testo, autore o data")}
                      value={ricercaNote} onChange={e=>setRicercaNote(e.target.value)} />}
                    {pertinenti.length < totaleNote && <Button variant="outline" size="sm" aria-pressed={tuttoStorico} onClick={()=>setTuttoStorico(v=>!v)}>
                      {tuttoStorico ? tr("Nascondi le altre opportunità") : tr("Mostra anche gli appunti delle altre opportunità")}
                    </Button>}
                    {storico.length > 0 && <span role="status" className="text-xs text-muted-foreground">{elencate.length} / {totaleNote}</span>}
                  </div>
                  {erroreChiamate && <div role="alert">{tr("Storico chiamate non disponibile")} <Button variant="outline" size="sm" onClick={()=>void rileggiChiamate()}>{tr("Riprova")}</Button></div>}
                  {erroreNote && <div role="alert">{tr("Appunti non disponibili")} <Button variant="outline" size="sm" onClick={()=>void rileggiNote()}>{tr("Riprova")}</Button></div>}
                  {caricaNote || caricaChiamate ? <p role="status">{tr("Caricamento appunti…")}</p> : erroreNote && !elencate.length ? null : elencate.length === 0 ? (
                    <p className="text-sm text-muted-foreground text-center py-6 max-sm:py-3 max-sm:text-[13px]">{filtroNote || origineNota ? tr("Nessun appunto trovato") : tr("Nessun appunto")}</p>
                  ) : (
                    <div className="space-y-3">
                      {elencate.map((note: any) => (
                        <NotaModificabile
                          key={note.id}
                          nota={note}
                          className="p-3 rounded-lg border bg-muted/20"
                          puoModificare={!note.automatica && canEditContact && puoModificareNota(note, chiModificaNote)}
                          intestazione={
                            <div className="flex items-center gap-2 mb-1">
                            <button type="button" className="text-sm text-primary" title="Evidenza personale su questo dispositivo" aria-pressed={preferiti.includes(note.id)} aria-label="Appunto in evidenza" onClick={()=>evidenzia(note.id)}>{preferiti.includes(note.id)?"★":"☆"}</button>
                            {fonteNota(note) && <Badge variant="outline">{fonteNota(note)==="chiamata"?"Chiamata":"Richiamo"}</Badge>}
                            {note.opportunity_id === opportunity.id ? (
                              <Badge variant="secondary" className="text-[9px] h-4 px-1.5">{tr("Opportunità")}</Badge>
                            ) : note.opportunity_id ? (
                              <Badge variant="outline" className="text-[9px] h-4 px-1.5">{tr("Altra opp.")}</Badge>
                            ) : (
                              <Badge variant="outline" className="text-[9px] h-4 px-1.5">{tr("Contatto")}</Badge>
                            )}
                          </div>
                          }
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}

              {tab === "appointments" && (!contattoStabile || !companyId) && <p>{tr("Salva il contatto prima di prenotare.")}</p>}

              {tab === "activities" && vedeAttivita && (
                <LinkedTasks
                  editable={canEditOpportunity}
                  opportunityId={opportunity.id}
                  category="opportunita"
                  companyId={companyId}
                />
              )}

              {tab === "documents" && (
                <MarketingDocumentsPanel
                  contactId={opportunity.contact_id}
                  opportunityId={opportunity.id}
                  companyId={companyId!}
                  linkToOpportunity
                />
              )}

              {tab === "activities" && vedeAttivita && (
                <LinkedRendersList contactId={opportunity.contact_id} opportunityId={opportunity.id} />
              )}

              {tab === "registro" && (
                <ContactActivityRegister
                  popupOpportunita={opportunity.id} includiPreventivi={vedePreventivi}
                  companyId={companyId}
                  contactId={opportunity.contact_id}
                  phone={contactPhone}
                  email={contactEmail}
                  contactCreatedAt={contact?.created_at ?? opportunity.created_at}
                  contactSource={contact?.source ?? opportunity.source}
                  members={[...salespeople, ...staff, ...callCenterUsers].reduce((acc: { id: string; name: string }[], m: any) => {
                    if (m?.id && !acc.some((x) => x.id === m.id)) acc.push({ id: m.id, name: m.name });
                    return acc;
                  }, [])}
                />
              )}

              {tab === "sopralluoghi" && companyId && (
                <SopralluoghiVendita companyId={companyId} contactId={opportunity.contact_id} opportunityId={opportunity.id} />
              )}

              {tab === "quotes" && vedePreventivi && opportunity.contact_id && companyId && (
                <OpportunityQuotesTab
                  contactId={opportunity.contact_id}
                  companyId={companyId}
                  opportunityId={opportunity.id}
                  onValore={canSeeValue ? valoreDalDatabase : undefined}
                />
              )}
            </div>
          </ScrollArea>
          {agendaAperta && companyId && contattoStabile && vedeAgenda && <div hidden={tab!=="appointments"} className="flex-1 min-w-0 overflow-y-auto p-4 sm:p-5 sm:bg-muted/30">
            <OpportunityAppointmentTab contactId={opportunity.contact_id} companyId={companyId} opportunityId={opportunity.id}
              contactName={fullName} gestisciModelli={puoGestire} canEdit={canEditOpportunity && !viewAsUserId} onDirty={setBozzaAgenda} onBooking={setPrenotando}
              indirizzoOpportunita={oppFieldValues.find(v=>v.field_id===campiVisibili.find(c=>/^indirizzo( (del )?cantiere)?$/i.test(c.name))?.id)?.value || ""}
              settore={campiVisibili.map(c=>regolaCampo(c).modello).find(Boolean)}/>
          </div>}
          <aside className="hidden lg:block w-[326px] border-l bg-muted/30 p-4 space-y-3 overflow-y-auto">
            <div className="rounded-xl border border-orange-200 dark:border-orange-900 bg-background p-4 space-y-3 text-sm">
              <div className="-mx-4 -mt-4 flex items-center gap-3 rounded-t-xl border-b border-orange-200 bg-orange-50 px-4 py-2.5 dark:border-orange-900 dark:bg-orange-950/50">
                <span aria-hidden="true" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-orange-600 text-xs font-bold text-white">
                  {fullName.split(/\s+/).slice(0, 2).map((parte: string) => parte[0]).join("").toUpperCase()}
                </span>
                <h3 className="min-w-0 break-words text-sm font-semibold text-orange-900 dark:text-orange-100">{fullName}</h3>
              </div>
              {contactPhone && <div className="flex gap-2 items-center"><Phone className="w-4 h-4 shrink-0"/><span className="min-w-0">{contactPhone}</span>{copiaNumero}</div>}
              {contactEmail && <div className="flex gap-2 items-center text-xs break-all"><Mail className="w-4 h-4 shrink-0"/><span className="min-w-0">{contactEmail}</span></div>}
              {contattoStabile && recapito && <a className="block text-xs text-primary hover:underline break-words" target="_blank" rel="noopener noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(recapito)}`}>{recapito} ↗</a>}
              <dl className="text-xs space-y-1.5">
                {[[tr("Quando chiamare"),preferenza],[tr("Venditore"),nomiStaff.get(assignedTo)],[tr("Call center"),nomiStaff.get(callCenterId)],[tr("Follower"),nomiStaff.get(followerId)]].map(([label,v])=>v && <div key={label} className="flex justify-between gap-2"><dt className="shrink-0 text-muted-foreground">{label}</dt><dd className="min-w-0 font-medium text-right">{v}</dd></div>)}
              </dl>
              {azioni}
              {contattoStabile && <button className="text-xs font-semibold text-primary" onClick={()=>lascia(`${routePrefix}/contatti/${opportunity.contact_id}`)}>{tr("Apri scheda contatto")} ↗</button>}
            </div>
            {tab !== "notes" && <section className="rounded-xl border bg-background p-3 space-y-3">
              <button type="button" className="block w-full text-left space-y-1.5" onClick={()=>{setRicercaNote("");filtraOrigine("");setTab("notes")}}>
                <span className="flex items-center justify-between gap-2">
                  <strong className="shrink-0 text-sm">{tr("Ultimo appunto")}</strong>
                  <span className="shrink-0 text-xs text-primary">{tr("Vedi tutti")} →</span>
                </span>
                {ultimaNotaRegistro && <span className="block text-xs text-muted-foreground break-words">
                  {ultimaNotaRegistro.opportunity_id ? tr("Opportunità") : tr("Contatto")} · {firmaNota(ultimaNotaRegistro.created_at, ultimaNotaRegistro.profiles)}
                </span>}
                <span className="text-sm line-clamp-3 break-words whitespace-pre-wrap">{erroreNote ? tr("Appunti non disponibili") : caricaNote ? tr("Caricamento appunti…") : ultimaNotaRegistro?.content || tr("Nessun appunto")}</span>
              </button>
              {editorNota(true)}
            </section>}
            {prossimaVisita}
            {!!telefonate?.totale && <div className="rounded-xl border bg-background p-4 text-xs space-y-2">
              <h3 className="font-semibold text-sm">{tr("Chiamate del contatto")}</h3>
              <p>{telefonate.totale} {tr("tentativi")} · {telefonate.risposte} {tr("risposte")}</p>
              {!!telefonate.senzaRisposta && <p>{tr("Non risponde")} · {telefonate.senzaRisposta}</p>}
              {!!telefonate.storico?.length && <details>
                <summary className="cursor-pointer font-medium">Ultime chiamate del contatto</summary>
                {telefonate.storico.slice(0,10).map(c=>{
                  const nota=pertinenti.find(n=>n.id===c.id);
                  return <div key={c.id} className="mt-2 border-t pt-2">
                    <strong>{ESITI_CHIAMATA[c.outcome||""]||tr("Chiamata")}</strong>
                    <p>{c.started_at && format(new Date(c.started_at),"dd/MM HH:mm")} · {nomiStaff.get(c.user_id||"")||"Operatore non disponibile"}</p>
                    {nota && <p className="whitespace-pre-wrap break-words">{nota.content}</p>}
                  </div>
                })}
              </details>}
              {telefonate.ultima && <p>{tr("Ultima chiamata")} · {format(new Date(telefonate.ultima),"dd/MM HH:mm")}</p>}
              {telefonate.risposta && <p>{tr("Ultima risposta")} · {format(new Date(telefonate.risposta),"dd/MM HH:mm")}</p>}
            </div>}
          </aside>
          </div>
        </div>

        <Separator className={cn(tab !== "details" && "max-sm:hidden", tab === "appointments" && "hidden")} />

        {/* Footer — mobile: solo sui Dettagli; su Registro e Appunti «Aggiorna»
            sembrava salvare l'appunto. */}
        <div className={cn("flex items-center justify-between gap-2 px-3 sm:px-5 py-2.5 bg-background pb-safe sm:pb-2.5", tab !== "details" && "max-sm:hidden", tab === "appointments" && "hidden")}>
          <div className="hidden sm:flex items-center gap-3 min-w-0">
            <button
              hidden={!puoGestire} onClick={() => lascia(isPlatformCrm ? "/admin/impostazioni/campi-personalizzati" : "/azienda/impostazioni/campi-personalizzati")}
              className="text-xs text-primary hover:underline flex items-center gap-1 shrink-0"
            >
              <Settings2 className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{tr("Aggiungi/gestisci campi")}</span>
              <span className="sm:hidden">{tr("Gestisci campi")}</span>
            </button>
            {/* Va a capo invece di troncare: la fonte è in fondo alla riga ed è la parte che serve. */}
            <span className="min-w-0 text-[11px] leading-tight text-muted-foreground" title={testoCreazione}>
              {testoCreazione}
            </span>
          </div>
          {(definizioni.isError || lettura.isError) && <div role="alert" className="text-xs">Campi non disponibili <Button size="sm" onClick={() => {void definizioni.refetch();void lettura.refetch();}}>Riprova</Button></div>}
          {errore && <p role="alert" className="text-xs text-destructive">{errore}</p>}
          <div className="flex items-center gap-1.5 sm:gap-2 ml-auto max-sm:ml-0 max-sm:flex-1">
            {modificata && !errore && <span role="status" className="text-xs font-semibold text-orange-700 dark:text-orange-300 max-sm:hidden">{tr("Modifiche da salvare")}</span>}
            <Button variant="ghost" size="icon" onClick={handleDelete} disabled={isSaving || deleteOpp.isPending || !canDeleteOpportunity} className="h-10 w-10 sm:h-9 sm:w-9 text-destructive hover:text-destructive shrink-0" aria-label={tr("Elimina opportunità")}>
              <Trash2 className="h-4 w-4" />
            </Button>
            {/* Mobile no: c'è la freccia in alto. */}
            <Button variant="outline" size="sm" onClick={chiudi} className="h-10 sm:h-9 px-3 sm:px-4 max-sm:hidden">{tr("Annulla")}</Button>
            <Button size="sm" onClick={()=>void handleSave()} disabled={prenotando || isSaving || addNote.isPending || definizioni.isError || lettura.isError || definizioni.isLoading || lettura.isLoading || !(canEditOpportunity||canAssignOpportunity||canMoveOpportunity)} className="h-10 sm:h-9 px-4 max-sm:flex-1">
              {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {tr("Aggiorna")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>

    {avvisoChiusura && <AlertDialog open onOpenChange={v=>{if(!v)setAvvisoChiusura("")}}>
      <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{tr("Ci sono impegni da controllare")}</AlertDialogTitle>
      <AlertDialogDescription>{avvisoChiusura}. {tr("Chiudere la trattativa lascia invariati questi impegni.")}</AlertDialogDescription></AlertDialogHeader>
      <AlertDialogFooter><AlertDialogCancel>{tr("Torna alla scheda")}</AlertDialogCancel><AlertDialogAction onClick={()=>{setAvvisoChiusura("");void handleSave(true)}}>{tr("Chiudi comunque")}</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
    </AlertDialog>}
    {uscita!==null && <AlertDialog open onOpenChange={v=>{if(!v)setUscita(null)}}>
      <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{tr("Modifiche non salvate")}</AlertDialogTitle>
      <AlertDialogDescription>{tr("Uscendo perderai le modifiche alla scheda e gli appunti non salvati.")}</AlertDialogDescription></AlertDialogHeader>
      {canEditOpportunity && user?.id && !viewAsUserId && !bozzaAgenda && !Object.keys(campiContattoEdit).length && (newNote.trim() || name!==iniziale.name || Object.keys(modifiche).length>0 || testoBozza!==undefined || dataBozza!==undefined) &&
        <div className="text-sm space-y-2"><p>{tr("Puoi conservare solo nome opportunità, campi personalizzati, appunto e prossima azione in questa scheda del browser.")}</p>
          <Button variant="outline" onClick={()=>{
            try { sessionStorage.setItem(chiaveBozza,JSON.stringify(contenutoBozza)); }
            catch {toast.error(tr("Impossibile conservare la bozza."));return;}
            onOpenChange(false); if(uscita)navigate(uscita);
          }}>{tr("Conserva bozza ed esci")}</Button></div>}
      <AlertDialogFooter><AlertDialogCancel>{tr("Continua a modificare")}</AlertDialogCancel><AlertDialogAction onClick={()=>{eliminaBozza();onOpenChange(false);if(uscita)navigate(uscita)}}>{tr("Esci senza salvare")}</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
    </AlertDialog>}
    {modello && puoGestire && companyId && <ModelloOpportunita azienda={companyId} campi={definizioniAzienda} pipeline={pipelineId} fasi={fasiDisponibili} chiudi={()=>setModello(false)}/>}
    {dialogo && canEditOpportunity && contattoStabile && companyId && <EsitoOpportunita operatore={user?.id} vedeAgenda={vedeAgenda} modo={dialogo.modo} azienda={companyId} opportunita={opportunity.id} contatto={opportunity.contact_id}
      nome={fullName} telefono={contactPhone} azione={dialogo.azione} data={dialogo.data} preferenza={preferenza} incaricati={nomiStaff}
      proposto={callCenterId || assignedTo || user?.id || ""} chiudi={()=>setDialogo(null)}
      conferma={(next_action,next_action_date)=>{baseSalvataggio.current={...baseSalvataggio.current,next_action,next_action_date};setUltimaAzione({next_action,next_action_date,confermata:Date.now()});setDialogo(null)}}/>}
    {isPlatformCrm && (
      <ConvertiClienteServizioDialog
        opportunity={{ ...opportunity, product_line_id: productLineId, package_id: packageId }}
        open={convertiOpen}
        onOpenChange={setConvertiOpen}
        clienteNome={companyName || [contact?.first_name, contact?.last_name].filter(Boolean).join(" ") || contact?.company_name || opportunity?.name || ""}
        onConverted={() => { void refetchClienteServizio(); }}
      />
    )}

    <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{tr("Eliminare questa opportunità?")}</AlertDialogTitle>
          <AlertDialogDescription>{tr("Finisce nel cestino: la puoi ripristinare da Opportunità → Altre azioni → Cestino.")}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
          <AlertDialogAction onClick={confirmDeleteAction} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
            {tr("Elimina")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>

    {/* SALES OS: Dialog motivo perdita */}
    <Dialog open={showLostDialog} onOpenChange={(o) => { setShowLostDialog(o); if (!o) azzeraMotivoPerdita(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Trophy className="h-5 w-5 text-destructive" />
            {tr("Perché hai perso questa opportunità?")}
          </DialogTitle>
          <DialogDescription>
            {tr("Queste informazioni migliorano le previsioni e aiutano il team.")}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <MotivoPerditaSelect value={lostCategory} onChange={setLostCategory} />
          <div className="space-y-1">
            <Label className="text-sm font-medium">{tr("Dettaglio (opzionale)")}</Label>
            <Textarea
              placeholder={tr("Descrivi cosa è successo...")}
              value={lostReason}
              onChange={(e) => setLostReason(e.target.value)}
              className="mt-1 text-sm min-h-[80px] resize-none"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-sm font-medium">{tr("Concorrente che ha vinto (opzionale)")}</Label>
            <Input
              placeholder={tr("Es: Competitor SpA, nessuno, cliente interno...")}
              value={competitorWon}
              onChange={(e) => setCompetitorWon(e.target.value)}
              className="mt-1"
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => { setShowLostDialog(false); azzeraMotivoPerdita(); }}>
            {tr("Annulla")}
          </Button>
          <Button
            variant="destructive"
            disabled={!lostCategory || isSaving || !canEditOpportunity}
            onClick={() => {
              if (!lostCategory || !canEditOpportunity) return;
              setStatus(pendingLostStatus || "lost");
              if (faseInAttesa) setStageId(faseInAttesa);
              setFaseInAttesa("");
              setShowLostDialog(false);
              if (riprendiSalvataggio.current) {
                riprendiSalvataggio.current = false;
                void handleSave();
              } else toast.info(tr("Premi Aggiorna per salvare il motivo."));
            }}
          >
            {tr("Conferma perdita")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    {opportunity.contact_id && (
      <QuickContactSendDialog
        key={opportunity.id}
        open={quickSend.open}
        onOpenChange={(v) => setQuickSend((s) => ({ ...s, open: v }))}
        contactId={opportunity.contact_id}
        commercialOpportunityId={opportunity.id}
        companyWhatsappContext={{type: "opportunity", id: opportunity.id}}
        name={fullName}
        phone={contactPhone}
        email={contactEmail}
        context={opportunity.name}
        defaultChannel={quickSend.channel}
        onSent={() => {
          // Aggiorna il Registro attività (timeline) dopo l'invio dal popup.
          queryClient.invalidateQueries({ queryKey: ["reg-sms"] });
          queryClient.invalidateQueries({ queryKey: ["reg-wa"] });
          queryClient.invalidateQueries({ queryKey: ["reg-email-out"] });
        }}
      />
    )}
    </>
  );
}
