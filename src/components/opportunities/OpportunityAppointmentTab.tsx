import { RIQUADRO, TITOLO_SEZIONE } from "./stileSezioni";
import { AvvisoOrariCalendario } from "./AvvisoOrariCalendario";
import { PrimeDisponibilita } from "./PrimeDisponibilita";
import { commercialRpc } from "@/lib/commercial/api";
import { controllaOrario, perSettore, showroomDisponibili } from "@/lib/opportunita/modelliAppuntamento";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { useState, useMemo, useCallback, useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Badge } from "@/components/ui/badge";
import { CalendarIcon, CalendarPlus, ChevronDown, MapPin, SlidersHorizontal, Loader2, Trash2, Clock, Car, Pencil, AlertTriangle, CheckCircle2, Copy, MessageCircle, Video } from "lucide-react";
import { format, getDay, addMinutes, parse } from "date-fns";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import AddressAutocomplete, { type AddressData, emptyAddress } from "@/components/shared/AddressAutocomplete";
import AddressMapPreview from "@/components/shared/AddressMapPreview";
import MarketingAppointmentDialog, { type MarketingAppointmentData } from "@/components/marketing/MarketingAppointmentDialog";
import CalendarSuggestions, { type CalendarSuggestion } from "@/components/marketing/CalendarSuggestions";
import { useGoogleCalendarSync } from "@/hooks/useGoogleCalendarSync";
import { useAppleCalendarSync } from "@/hooks/useAppleCalendarSync";
import { usePermissions } from "@/hooks/usePermissions";
import { useIsPlatformCrm } from "@/hooks/useIsPlatformCrm";
import { aggiornaAgendaSchede } from "@/lib/opportunitaAgenda";
import { forwardGeocode } from "@/lib/geocoding";
import { RilievoAppuntamentoCampo } from "@/components/sopralluoghi/RilievoAppuntamento";
import { useRilievoAppuntamento } from "@/hooks/useRilievoAppuntamento";
import {
  distanzaLineaAria, linkWhatsApp, scorciatoieData, testoKm, sovrapposizioni, testoConferma, titoloSuggerito,
} from "@/lib/opportunita/appuntamentoPrecompilato";
import { calcolaSlotLiberi, type Occupato } from "@/lib/opportunita/slotCalendario";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";

interface Props {
  contactId: string;
  companyId: string;
  opportunityId: string;
  contactName: string;
  canEdit?: boolean;
  gestisciModelli?: boolean;
  onDirty?: (v:boolean)=>void;
  onBooking?: (v:boolean)=>void;
  settore?:string;
  indirizzoOpportunita?: string;
}

// 2026-05-27: Tipi appuntamento coerenti con AppointmentDialog operativo.
// Sottoinsieme rilevante per il flow Opportunità → booking commerciale.
const OPP_APPOINTMENT_TYPES = [
  { value: "sopralluogo_preventivo", label: "Sopralluogo Preventivo" },
  { value: "rilievo_tecnico",        label: "Rilievo Tecnico" },
  { value: "misurazione",            label: "Misurazione" },
  { value: "conferma_ordine",        label: "Conferma Ordine" },
  { value: "riunione",               label: "Riunione" },
  { value: "cliente",                label: "Appuntamento Cliente" },
  { value: "generico",               label: "Generico" },
];

// CRM di piattaforma: si vende in videochiamata, niente cantiere né sopralluoghi.
// Tutti e quattro si salvano come «videocall» (tipo che il calendario e la sincronizzazione già
// conoscono): la differenza sta nel titolo («Demo · Nome»).
const PLATFORM_APPOINTMENT_TYPES = [
  { value: "demo",      label: "Demo" },
  { value: "discovery", label: "Discovery" },
  { value: "follow_up", label: "Follow-up" },
  { value: "chiusura",  label: "Chiusura" },
];

const STATUS_OPTIONS = [
  { value: "confermato",  label: "Confermato" },
  { value: "in_attesa",   label: "In attesa" },
  { value: "completato",  label: "Completato" },
  { value: "annullato",   label: "Annullato" },
];

const REMINDER_OPTIONS = [
  { value: "none", label: "Nessuno" },
  { value: "10",   label: "10 minuti prima" },
  { value: "30",   label: "30 minuti prima" },
  { value: "60",   label: "1 ora prima" },
  { value: "120",  label: "2 ore prima" },
  { value: "1440", label: "1 giorno prima" },
];

const DURATION_OPTIONS = [
  { value: "15",  label: "15 minuti" },
  { value: "30",  label: "30 minuti" },
  { value: "45",  label: "45 minuti" },
  { value: "60",  label: "1 ora" },
  { value: "90",  label: "1 ora e 30" },
  { value: "120", label: "2 ore" },
  { value: "180", label: "3 ore" },
  { value: "240", label: "4 ore" },
];

function linkVideoValido(testo:string){
  try {
    const url=new URL(testo);
    return url.protocol==="https:" && !url.username && !url.password && !/\s/.test(testo);
  } catch {return false;}
}

function addMinutesToTimeStr(hhmm: string, minutes: number): string {
  if (!hhmm) return "";
  const [h, m] = hhmm.split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return "";
  const total = h * 60 + m + minutes;
  const newH = Math.floor((total % (24 * 60)) / 60);
  const newM = total % 60;
  return `${String(newH).padStart(2, "0")}:${String(newM).padStart(2, "0")}`;
}

function diffMinutesTimeStr(start: string, end: string): number | null {
  if (!start || !end) return null;
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  if ([sh, sm, eh, em].some((n) => !Number.isFinite(n))) return null;
  const diff = (eh * 60 + em) - (sh * 60 + sm);
  return diff > 0 ? diff : null;
}

export function OpportunityAppointmentTab({ contactId, companyId, opportunityId, contactName, gestisciModelli=false, canEdit=true, onDirty, onBooking, settore, indirizzoOpportunita }: Props) {
  const tr = useT();
  // In sola lettura niente prenotazioni (policy RESTRICTIVE su appointments).
  const permessi=usePermissions();
  const { onlyAssigned }=permessi;
  const solaLettura=!canEdit || permessi.solaLettura || permessi.isLoading || !!permessi.loadError;
  const [annulla,setAnnulla]=useState<{id:string;title:string}|null>(null);
  const [modello,setModello]=useState("");
  const [fuoriOrario,setFuoriOrario]=useState("");
  const prenotazione=useRef(false);
  const [modificato,setModificato]=useState(false);
  function modifica(v=true){setModificato(v);onDirty?.(v)}
  function resetOre(){
    setSelectedSlot("");setManualStartTime("");setManualEndTime("");setFuoriOrario("");
  }
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const googleSync = useGoogleCalendarSync();
  const appleSync = useAppleCalendarSync();
  const isPlatformCrm = useIsPlatformCrm();
  const appointmentTypes = isPlatformCrm ? PLATFORM_APPOINTMENT_TYPES : OPP_APPOINTMENT_TYPES;
  const tipoPredefinito = isPlatformCrm ? "demo" : "sopralluogo_preventivo";
  // Promemoria 30 minuti prima di serie per le demo: chi prenota sceglie solo giorno e ora.
  const promemoriaPredefinito = isPlatformCrm ? "30" : "none";

  const [calendarioScelto, setCalendarId] = useState("");
  const chiaveCalendario = `eic.appt.calendario.${companyId}`;
  const [salvato] = useState(() => {
    try { return window.localStorage.getItem(chiaveCalendario); } catch { return null; }
  });
  const [date, setDate] = useState<Date | undefined>();
  const [selectedSlot, setSelectedSlot] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const indirizzoPrecompilato = useRef(false);
  const [addressData, setAddressData] = useState<AddressData>(emptyAddress);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingAppointment, setEditingAppointment] = useState<MarketingAppointmentData | null>(null);

  // 2026-05-27 (user request): allineato con AppointmentDialog operativo —
  // aggiunti orario manuale (override slot-picker), tipo, assegnatario,
  // stato, promemoria. Prima il tab opportunità accettava solo "appuntamento"
  // generico con slot fisso del calendario; ora ha lo stesso set di campi
  // della dialog commessa così è coerente.
  const [manualStartTime, setManualStartTime] = useState("");
  const [manualEndTime, setManualEndTime] = useState("");
  const [durataScelta, setManualDuration] = useState<string>("");
  const [appointmentType, setAppointmentType] = useState<string>(tipoPredefinito);
  // Il rilievo che nasce con l'appuntamento di sopralluogo, come nel dialogo del calendario
  // (piano sopralluoghi, lotti 1 e 3). Qui di partenza è commerciale.
  const [video,setVideo]=useState(false);
  const rilievo = useRilievoAppuntamento({ companyId, appointmentId: null, appointmentType, spento: isPlatformCrm || video });
  const [assegnazione,setAssignedTo]=useState("");
  const [status, setStatus] = useState<string>("confermato");
  const [reminderMinutes, setReminderMinutes] = useState<string>(promemoriaPredefinito);
  // Precompilazione: quello che l'utente non ha ancora toccato si riempie da solo.
  const [titoloToccato, setTitoloToccato] = useState(false);
  const [assegnatarioToccato, setAssegnatarioToccato] = useState(false);
  const [mostraStorico, setMostraStorico] = useState(false);
  const inizioAgenda = useRef<HTMLDivElement>(null);
  const [conferma, setConferma] = useState<{ testo: string; link: string | null } | null>(null);

  // Fetch calendars with base address
  const { data: calendars = [], ...statoCalendari } = useQuery({
    queryKey: ["marketing_calendars_active", companyId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("marketing_calendars")
        .select("id, name, duration_minutes, calendar_type, base_lat, base_lng, base_formatted_address, default_meeting_provider, default_meeting_enabled, link_videochiamata, owner_id, buffer_before_min, buffer_after_min, min_notice_minutes, max_per_day, slot_interval_min")
        .eq("company_id", companyId)
        .eq("is_active", true)
        .order("name");
      if (error) throw error;
      return data;
    },
    enabled: !!companyId,
  });

  const calendarId = calendarioScelto || (salvato && calendars.some(c => c.id === salvato)
    ? salvato : calendars.length === 1 ? calendars[0].id : "");
  const selectedCalendar = calendars.find((c) => c.id === calendarId);
  // L’indirizzo base serve anche per gli spostamenti. Non identifica un punto vendita.
  const sediAgenda = useQuery({
    queryKey: ["opp-sedi-agenda", companyId, user?.id],
    enabled: !!companyId && !isPlatformCrm && !solaLettura,
    queryFn: async () => {
      const [sedi, collegamenti] = await Promise.all([
        supabase.from("sedi").select("id,nome,tipo,attiva,indirizzo,citta,cap,provincia,lat,lng")
          .eq("company_id", companyId).eq("attiva", true).order("nome"),
        supabase.from("marketing_calendars").select("id,booking_sede_id")
          .eq("company_id", companyId).eq("is_active", true),
      ]);
      if (sedi.error || collegamenti.error) throw sedi.error || collegamenti.error;
      return {
        sedi: sedi.data ?? [],
        collegamenti: (collegamenti.data ?? []) as unknown as {id:string; booking_sede_id:string|null}[],
      };
    },
  });
  const collegamento = sediAgenda.data?.collegamenti.find(c => c.id === calendarId);
  const showroom = collegamento && !sediAgenda.isError
    ? showroomDisponibili(sediAgenda.data?.sedi ?? [], collegamento.booking_sede_id) : [];
  type Preferenza = { name:string; duration_minutes:number; reminder_minutes:number|null };
  const preferenze = useQuery({
    queryKey:["opp-modelli-agenda",companyId,user?.id],
    enabled:!isPlatformCrm && !solaLettura, retry:false,
    queryFn:async()=>{
      const {data,error}=await supabase.from("opportunity_appointment_templates" as never)
        .select("name,duration_minutes,reminder_minutes").eq("company_id" as never,companyId as never);
      if(error)throw error;
      return (data ?? []) as unknown as Preferenza[];
    }
  });
  const salvaPreferenza = useMutation({
    mutationFn:async()=>{
      if(!gestisciModelli || solaLettura || !modello)throw Error();
      const riga = {company_id:companyId,name:modello,duration_minutes:Number(manualDuration),
        reminder_minutes:reminderMinutes==="none"?null:Number(reminderMinutes)};
      const {error}=await supabase.from("opportunity_appointment_templates" as never)
        .upsert(riga as never,{onConflict:"company_id,name"}).select("name").single();
      if(error)throw error;
    },
    onSuccess:()=>{void preferenze.refetch();toast.success(tr("Durata e promemoria salvati per l’azienda"))},
    onError:()=>toast.error(tr("Modello non aggiornato. Verifica le autorizzazioni.")),
  });
  const modelli = perSettore(settore, showroom.length > 0).map(m=>{
    const p=preferenze.data?.find(v=>v.name===m.nome);
    return p ? {...m,durata:p.duration_minutes,promemoria:p.reminder_minutes ?? "none"} : m;
  });
  const [idShowroom, setIdShowroom] = useState("");
  function scegliSede(id: string) {
    const sede = showroom.find(s => s.id === id);
    setIdShowroom(id);
    indirizzoPrecompilato.current = true;
    const localita = [sede?.cap, sede?.citta, sede?.provincia].filter(Boolean).join(" ");
    setAddressData({
      ...emptyAddress, address_line:sede?.indirizzo ?? "", address_city:sede?.citta ?? "",
      address_postal_code:sede?.cap ?? "", address_province:sede?.provincia ?? "",
      formatted_address:sede?.indirizzo ? [sede.indirizzo, localita].filter(Boolean).join(", ") : "",
      lat:sede?.lat ?? null, lng:sede?.lng ?? null,
    });
  }
  const durationMinutes = Number(durataScelta) || selectedCalendar?.duration_minutes || 30;
  const manualDuration=String(durationMinutes);
  const [urlVideo,setUrlVideo]=useState<string>();
  const remoto = isPlatformCrm || video;
  const linkVideochiamata = remoto ? (urlVideo ?? selectedCalendar?.link_videochiamata ?? "").trim() : "";
  const linkErrato = video && !linkVideoValido(linkVideochiamata);

  // Availability
  const dayOfWeek = date ? getDay(date) : null;
  const dateStr = date ? format(date, "yyyy-MM-dd") : null;

  // Tutte le regole del calendario per quel giorno, anche quelle spente: una giornata speciale
  // spenta (ferie, chiusura) deve chiudere il giorno, non ricadere sulla regola settimanale.
  const { data: availability = [], ...stato_availability } = useQuery({
    queryKey: ["calendar_availability", calendarId, dayOfWeek, dateStr, companyId],
    refetchOnWindowFocus: "always",
    queryFn: async () => {
      const { data, error } = await supabase
        .from("marketing_calendar_availability")
        .select("*")
        .eq("calendar_id", calendarId)
        .eq("company_id", companyId)
        .or(`specific_date.eq.${dateStr},and(specific_date.is.null,day_of_week.eq.${dayOfWeek})`);
      if (error) throw error;
      return data || [];
    },
    enabled: !!calendarId && date !== undefined && dayOfWeek !== null,
  });

  // Gli appuntamenti del giorno di TUTTI i calendari dello stesso titolare: con più calendari
  // (Demo, Consulenza…) intestati alla stessa persona, prenotarne uno deve bloccare gli altri.
  const ownerCalendario = selectedCalendar?.owner_id ?? null;
  const idsDelTitolare = ownerCalendario ? calendars.filter((c) => c.owner_id === ownerCalendario).map((c) => c.id) : [];
  const calendariDelTitolare = idsDelTitolare.length > 0 ? idsDelTitolare : calendarId ? [calendarId] : [];

  const { data: existingAppointments = [], ...stato_existingAppointments } = useQuery({
    queryKey: ["appointments_for_slot", calendarId, dateStr, companyId, calendariDelTitolare],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("appointments")
        .select("id, appointment_time, appointment_end_time, lat, lng, formatted_address, title")
        .eq("company_id",companyId)
        .in("calendar_id", calendariDelTitolare)
        .eq("appointment_date", dateStr!)
        .neq("status", "annullato");
      if (error) throw error;
      return data || [];
    },
    enabled: calendariDelTitolare.length > 0 && !!dateStr,
  });

  // Gli impegni del titolare su Google, Outlook e Apple Calendar: solo inizio e fine.
  const { data: occupatiEsterni = [], ...stato_occupatiEsterni } = useQuery({
    queryKey: ["calendar_busy_owner", ownerCalendario, dateStr, companyId],
    enabled: !!ownerCalendario && !!dateStr && !!date,
    staleTime: 60_000,
    queryFn: async (): Promise<Occupato[]> => {
      const inizioGiorno = new Date(date!.getFullYear(), date!.getMonth(), date!.getDate()).toISOString();
      const fineGiorno = new Date(date!.getFullYear(), date!.getMonth(), date!.getDate(), 23, 59, 59, 999).toISOString();
      // Le tre tabelle hanno le stesse colonne; le viste non sono nei tipi generati (as never, come nel resto del repo).
      const leggi = async (tabella: string): Promise<Occupato[]> => {
        const { data, error } = await supabase
          .from(tabella as never)
          .select("start_at, end_at")
          .eq("user_id" as never, ownerCalendario as never)
          .lt("start_at" as never, fineGiorno as never)
          .gt("end_at" as never, inizioGiorno as never);
        if (error) throw error;
        return (data ?? []) as unknown as Occupato[];
      };
      const [g, o, a] = await Promise.all([leggi("google_calendar_busy_slots"), leggi("outlook_calendar_busy_slots"), leggi("apple_calendar_busy_slots")]);
      return [...g, ...o, ...a];
    },
  });

  // Solo gli appuntamenti della trattativa aperta.
  const { data: contactAppointments = [], ...statoStorico } = useQuery({
    queryKey: ["contact_future_appointment", contactId, companyId,opportunityId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("appointments")
        .select("*, marketing_calendars!appointments_calendar_id_fkey(name)")
        .eq("contact_id", contactId)
        .eq("opportunity_id",opportunityId)
        .eq("company_id", companyId)
        .order("appointment_date", { ascending: false })
        .limit(20);
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!contactId && !!companyId,
  });
  const oggiStr = format(new Date(), "yyyy-MM-dd");
  const appuntamentiInProgramma = useMemo(
    () => contactAppointments.filter((a) => a.status !== "annullato" && a.status !== "completato" && !a.is_completed && a.appointment_date >= oggiStr)
      .sort((x, y) => `${x.appointment_date}${x.appointment_time ?? ""}`.localeCompare(`${y.appointment_date}${y.appointment_time ?? ""}`)),
    [contactAppointments, oggiStr],
  );
  const appuntamentiPassati = useMemo(
    () => contactAppointments.filter((a) => a.status === "annullato" || a.status==="completato" || a.is_completed || a.appointment_date < oggiStr),
    [contactAppointments, oggiStr],
  );
  const existingContactAppointment = appuntamentiInProgramma[0] ?? null;

  // Opportunità e contatto: da qui si precompila assegnatario, luogo e telefono.
  const { data: oppInfo } = useQuery({
    queryKey: ["appt_opp_info", companyId, opportunityId],
    enabled: !!companyId && !!opportunityId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data } = await supabase.from("marketing_opportunities")
        .select("assigned_to").eq("company_id", companyId).eq("id", opportunityId).maybeSingle();
      return data;
    },
  });
  const { data: contactInfo } = useQuery({
    queryKey: ["appt_contact_info", companyId, contactId],
    enabled: !!companyId && !!contactId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data } = await supabase.from("marketing_contacts")
        .select("first_name, last_name, phone, address, city, postal_code, province, country")
        .eq("company_id", companyId).eq("id", contactId).maybeSingle();
      return data;
    },
  });

  // Impegni dello stesso giorno dell'assegnatario o dello stesso cliente: per avvisare dei conflitti.
  const {data:teamUsers=[],isError:erroreTeam}=useCompanyStaffUsers(companyId,"all");
  const assignedTo = onlyAssigned ? user?.id ?? "" : assegnazione || (
    !assegnatarioToccato && oppInfo?.assigned_to && teamUsers.some(u => u.id === oppInfo.assigned_to)
      ? oppInfo.assigned_to : "");
  const { data: impegniDelGiorno = [], ...stato_impegniDelGiorno } = useQuery({
    queryKey: ["appt_conflitti", companyId, dateStr, assignedTo, contactId],
    enabled: !!companyId && !!dateStr,
    staleTime: 30_000,
    queryFn: async () => {
      let q = supabase.from("appointments")
        .select("id, title, appointment_time, appointment_end_time, assigned_to, contact_id")
        .eq("company_id", companyId).eq("appointment_date", dateStr!).neq("status", "annullato");
      q = assignedTo ? q.or(`assigned_to.eq.${assignedTo},contact_id.eq.${contactId}`) : q.eq("contact_id", contactId);
      const { data, error } = await q;
      if (error) throw error;
      return data ?? [];
    },
  });



  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const handleOpenAppointmentDialog = (appt: any | null = existingContactAppointment) => {
    if (!appt || solaLettura || prenotazione.current) return;
    setEditingAppointment({
      id: appt.id,
      title: appt.title,
      description: appt.description || null,
      appointment_date: appt.appointment_date,
      appointment_time: appt.appointment_time || null,
      appointment_end_time: appt.appointment_end_time || null,
      appointment_type: appt.appointment_type || "appuntamento",
      assigned_to: appt.assigned_to || null,
      calendar_id: appt.calendar_id || null,
      contact_id: appt.contact_id || null,
      opportunity_id: appt.opportunity_id || null,
      status: appt.status,
      is_completed: appt.is_completed || false,
      is_blocked_slot: appt.is_blocked_slot || false,
      internal_notes: appt.internal_notes || null,
      address_line: appt.address_line || null,
      address_city: appt.address_city || null,
      address_postal_code: appt.address_postal_code || null,
      address_province: appt.address_province || null,
      address_country: appt.address_country || null,
      address_notes: appt.address_notes || null,
      formatted_address: appt.formatted_address || null,
      lat: appt.lat ?? null,
      lng: appt.lng ?? null,
      place_id: appt.place_id || null,
      meeting_provider: appt.meeting_provider || null,
      meeting_url: appt.meeting_url || null,
      meeting_status: appt.meeting_status || null,
      meeting_created_at: appt.meeting_created_at || null,
    });
    setDialogOpen(true);
  };
  // L'indirizzo del contatto si propone una volta sola (chi lo toglie con la X non lo
  // vede riapparire) e si geocodifica: senza coordinate non ci sono mappa, km né
  // suggerimenti di calendario.
  const indirizzoCliente = useCallback((): AddressData => {
    const citta=[contactInfo?.postal_code,contactInfo?.city,contactInfo?.province ? `(${contactInfo.province})` : ""].filter(Boolean).join(" ");
    return {...emptyAddress,address_line:contactInfo?.address??"",address_city:contactInfo?.city??"",
      address_postal_code:contactInfo?.postal_code??"",address_province:contactInfo?.province??"",
      address_country:contactInfo?.country?.length===2?contactInfo.country:"IT",
      formatted_address:[contactInfo?.address,citta].filter(Boolean).join(", ")};
  }, [contactInfo]);
  useEffect(() => {
    if (isPlatformCrm || indirizzoPrecompilato.current || !contactInfo?.address) return;
    indirizzoPrecompilato.current = true;
    const indirizzo = indirizzoCliente();
    const formatted = indirizzo.formatted_address;
    setAddressData(prev => prev.address_line || prev.formatted_address ? prev : indirizzo);
    void forwardGeocode(formatted).then((c) => {
      if (!c) return;
      // Solo se nel frattempo l'utente non ha cambiato indirizzo.
      setAddressData((prev) => (prev.formatted_address === formatted && prev.lat == null ? { ...prev, lat: c.lat, lng: c.lng } : prev));
    });
  }, [contactInfo,isPlatformCrm,indirizzoCliente]);

  const tipoEtichetta = appointmentTypes.find((t) => t.value === appointmentType)?.label ?? "";
  const nomePerTitolo = contactName || [contactInfo?.first_name, contactInfo?.last_name].filter(Boolean).join(" ");
  const titoloProposto = titoloSuggerito(video ? tr("Videochiamata") : modello || tipoEtichetta, nomePerTitolo);
  const titoloEffettivo = titoloToccato ? title : titoloProposto;

  // Conflitti: altri impegni nella stessa fascia (stesso assegnatario o stesso cliente).
  const orarioInizio = manualStartTime || selectedSlot;
  const orarioFine = manualEndTime || (orarioInizio ? addMinutesToTimeStr(orarioInizio, Number(manualDuration) || 60) : "");
  const conflitti = useMemo(
    () => (orarioInizio && orarioFine
      ? sovrapposizioni(orarioInizio, orarioFine, impegniDelGiorno.map((a) => ({ id: a.id, inizio: a.appointment_time, fine: a.appointment_end_time, titolo: a.title })))
      : []),
    [orarioInizio, orarioFine, impegniDelGiorno],
  );

  const { data: baseDistance } = useQuery({
    queryKey: ["base-distance", calendarId, addressData.lat, addressData.lng],
    queryFn: async () => {
      if (!selectedCalendar?.base_lat || !selectedCalendar?.base_lng || !addressData.lat || !addressData.lng) return null;
      try {
        const { data, error } = await supabase.functions.invoke("maps-proxy", {
          body: {
            action: "directions",
            waypoints: [
              { lat: selectedCalendar.base_lat, lng: selectedCalendar.base_lng },
              { lat: addressData.lat, lng: addressData.lng },
            ],
          },
        });
        if (!error && data?.legs?.[0]) {
          return { duration_text: data.legs[0].duration_text as string, distance_text: data.legs[0].distance_text as string, stima: false };
        }
      } catch {
        // si ripiega sulla stima
      }
      // Strada non calcolabile: almeno i km in linea d'aria, detti come tali.
      const km = distanzaLineaAria(selectedCalendar.base_lat, selectedCalendar.base_lng, addressData.lat, addressData.lng);
      return { duration_text: "", distance_text: testoKm(km * 1000), stima: true };
    },
    enabled: !!selectedCalendar?.base_lat && !!addressData.lat,
    staleTime: 5 * 60 * 1000,
  });

  // Calendar suggestions
  const { data: calendarSuggestions = [], isLoading: suggestionsLoading } = useQuery({
    queryKey: ["suggest-calendars", companyId, addressData.lat, addressData.lng, dateStr],
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke("suggest-calendars", {
        body: {
          company_id: companyId,
          client_lat: addressData.lat,
          client_lng: addressData.lng,
          date: dateStr,
          client_address: addressData.formatted_address || "",
        },
      });
      if (error) throw error;
      return (data?.suggestions || []) as CalendarSuggestion[];
    },
    enabled: !!companyId && addressData.lat != null && addressData.lng != null && !!dateStr,
    staleTime: 2 * 60 * 1000,
  });

  function cambiaCalendario(v: string) {
    modifica();
    setCalendarId(v);
    setUrlVideo(undefined);
    resetOre();
    if (inSede && v !== calendarId) {
      setModello("");
      setIdShowroom("");
      setAppointmentType(tipoPredefinito);
      setManualDuration("");
      setReminderMinutes(promemoriaPredefinito);
      setAddressData(indirizzoCliente());
    }
  }

  const handleSuggestionSelect = (suggCalendarId: string, suggestedTime?: string) => {
    cambiaCalendario(suggCalendarId);
    if (suggestedTime) {
      setSelectedSlot(suggestedTime);
      setManualStartTime(suggestedTime);
    } else {
      setSelectedSlot("");
    }
  };

  // Same-day appointments distances
  const sameDayWithCoords = useMemo(() => {
    if (!date) return [];
    return existingAppointments
      .filter((a) => a.lat != null && a.lng != null)
      .sort((a, b) => (a.appointment_time || "").localeCompare(b.appointment_time || ""));
  }, [existingAppointments, date]);

  // Orari liberi: stesse regole della pagina pubblica di prenotazione (disponibilità, margini,
  // preavviso, tetto giornaliero e impegni del titolare su Google/Outlook/Apple).
  const haCalendario = !!selectedCalendar;
  const bufferPrimaCal = selectedCalendar?.buffer_before_min ?? 0;
  const bufferDopoCal = selectedCalendar?.buffer_after_min ?? 0;
  const preavvisoCal = selectedCalendar?.min_notice_minutes ?? 0;
  const maxAlGiornoCal = selectedCalendar?.max_per_day ?? null;
  const parametri = {
          giorno: date ?? new Date(),
          regole: availability,
          appuntamenti: existingAppointments.map((a) => ({ inizio: a.appointment_time, fine: a.appointment_end_time })),
          occupatiEsterni,
          durataMin: durationMinutes,
          passoMin: selectedCalendar?.slot_interval_min || selectedCalendar?.duration_minutes || null,
          bufferPrimaMin: bufferPrimaCal,
          bufferDopoMin: bufferDopoCal,
          preavvisoMin: preavvisoCal,
          maxAlGiorno: maxAlGiornoCal,
        };
  const esitoSlot = date && haCalendario ? calcolaSlotLiberi(parametri)
      : { slot: [], fasce: [], motivoVuoto: null as null };
  const controlli = [stato_availability, stato_existingAppointments, stato_impegniDelGiorno,
    ...(ownerCalendario ? [stato_occupatiEsterni] : [])];
  const erroreAgenda = controlli.some(q => q.isError);
  const inVerifica = controlli.some(q => q.isFetching || q.isPending);
  const impegni=impegniDelGiorno.map(a=>({inizio:a.appointment_time,fine:a.appointment_end_time}));
  const freeSlots=esitoSlot.slot.filter(slot=>!sovrapposizioni(slot,addMinutesToTimeStr(slot,durationMinutes),impegni).length);
  const problema=date && orarioInizio && !inVerifica && !erroreAgenda ? controllaOrario(parametri,impegni,orarioInizio,orarioFine):null;
  const fuoriFascia=!!date && !!orarioInizio && !problema && !esitoSlot.fasce.some(f=>f.da<=orarioInizio && f.a>=orarioFine);
  const firma=[calendarId,dateStr,orarioInizio,orarioFine].join("|");
  const inSede = modello === "Showroom";
  const luogoObbligatorio=inSede && (!showroom.some(s => s.id === idShowroom) || !(addressData.formatted_address || addressData.address_line).trim());
  function impostaModello(m:typeof modelli[number]){
    setVideo(false);setUrlVideo(undefined);
    modifica();setModello(m.nome);setAppointmentType(m.tipo);
    setReminderMinutes(String(m.promemoria));setManualDuration(String(m.durata));resetOre();
    if(m.sede){
      scegliSede(showroom.length === 1 ? showroom[0].id : "");
    }else if(inSede){
      setAddressData(indirizzoCliente());
    }
  }

  const syncCreatedAppointment = useCallback(async (appointmentId: string) => {
    const tasks: Promise<unknown>[] = [];
    if (googleSync.isGoogleConnected) tasks.push(googleSync.pushEvent(appointmentId));
    if (appleSync.isAppleConnected) tasks.push(appleSync.pushEvent(appointmentId));
    if (tasks.length > 0) await Promise.allSettled(tasks);
  }, [appleSync, googleSync]);

  const syncCancelledAppointment = useCallback(async (appointmentId: string) => {
    const tasks: Promise<unknown>[] = [];
    if (googleSync.hasGoogleConnection) tasks.push(googleSync.deleteEvent(appointmentId));
    if (appleSync.hasAppleConnection) tasks.push(appleSync.deleteEvent(appointmentId));
    if (tasks.length > 0) await Promise.allSettled(tasks);
  }, [appleSync, googleSync]);

  // L’indirizzo della visita appartiene al singolo appuntamento.
  // 2026-05-27 (user request): preferisce manualStartTime/manualEndTime se
  // popolato (anche da clic su slot); usa tipo/stato/promemoria/assegnatario
  // dai campi estesi così l'appuntamento creato da Opportunità è equivalente
  // a uno creato dalla dialog operativa.
  const bookMutation = useMutation({
    mutationFn: async () => {
      if (linkErrato || erroreAgenda || inVerifica || solaLettura) throw new Error("Disponibilità da verificare");
      if (!selectedCalendar || !date || !user?.id || !contactId || !opportunityId || luogoObbligatorio) throw new Error("Dati incompleti");
      const startTime = manualStartTime || selectedSlot;
      if (!startTime) throw new Error("Orario non impostato");
      const dur = Number(manualDuration) || durationMinutes;
      const endTime = manualEndTime
        || format(addMinutes(parse(startTime, "HH:mm", date), dur), "HH:mm");

      const [regole,occupati,interni,esterni]=await Promise.all([
        stato_availability.refetch({throwOnError:true}),stato_existingAppointments.refetch({throwOnError:true}),
        stato_impegniDelGiorno.refetch({throwOnError:true}),ownerCalendario?stato_occupatiEsterni.refetch({throwOnError:true}):null,
      ]);
      if(!regole.data || !occupati.data || !interni.data || (esterni && !esterni.data))throw new Error("Disponibilità da verificare");
      const aggiornati={...parametri,regole:regole.data,occupatiEsterni:esterni?.data??[],
        appuntamenti:occupati.data.map(a=>({inizio:a.appointment_time,fine:a.appointment_end_time}))};
      const blocco=controllaOrario(aggiornati,interni.data.map(a=>({inizio:a.appointment_time,fine:a.appointment_end_time})),startTime,endTime);
      if(blocco)throw new Error(blocco);
      if(!calcolaSlotLiberi(aggiornati).fasce.some(f=>f.da<=startTime && f.a>=endTime) && fuoriOrario!==firma)
        throw new Error("Disponibilità cambiata. Verifica gli orari del calendario.");

      const { data: created, error } = await supabase.from("appointments").insert({
        company_id: companyId,
        calendar_id: calendarId,
        contact_id: contactId,
        // Con più opportunità sullo stesso contatto l'attribuzione si perdeva:
        // l'appuntamento creato DA QUI deve restare legato all'opportunità.
        opportunity_id: opportunityId || null,
        appointment_date: format(date, "yyyy-MM-dd"),
        appointment_time: `${startTime}:00`,
        appointment_end_time: `${endTime}:00`,
        title: titoloEffettivo || `Appuntamento con ${contactName}`,
        description: description || null,
        appointment_type: remoto ? "videocall" : (appointmentType || "sopralluogo_preventivo"),
        ...(remoto
          ? {
              meeting_provider: linkVideochiamata ? "manual" : "none",
              meeting_url: linkVideochiamata || null,
              meeting_status: linkVideochiamata ? "ready" : "none",
            }
          : {}),
        status: status || "confermato",
        // Con «Solo i propri» l'appuntamento resta a chi lo fissa.
        assigned_to: assignedTo || (onlyAssigned ? (user?.id ?? null) : null),
        reminder_minutes: reminderMinutes !== "none" ? parseInt(reminderMinutes, 10) : null,
        created_by: user!.id,
        address_line: remoto ? null : addressData.address_line || null,
        address_city: remoto ? null : addressData.address_city || null,
        address_postal_code: remoto ? null : addressData.address_postal_code || null,
        address_province: remoto ? null : addressData.address_province || null,
        address_country: remoto ? null : addressData.address_country || "IT",
        address_notes: remoto ? null : addressData.address_notes || null,
        formatted_address: remoto ? null : addressData.formatted_address || null,
        lat: remoto ? null : addressData.lat ?? null,
        lng: remoto ? null : addressData.lng ?? null,
        place_id: remoto ? null : addressData.place_id || null,
      }).select("id").single();
      if (error) throw error;
      if (!created?.id) throw new Error("Prenotazione non confermata");
      void syncCreatedAppointment(created.id);
      // L'appuntamento è salvato comunque: se il rilievo non si prepara, lo si dice e basta.
      if (created?.id && !remoto) {
        try {
          const rilievoId = await rilievo.prepara(created.id);
          if (rilievoId) {
            toast.success(rilievo.tipo === "commerciale" ? "Rilievo commerciale pronto" : "Rilievo pronto per il tecnico");
            void queryClient.invalidateQueries({ queryKey: ["sopralluoghi-vendita"] });
          }
        } catch (e) {
          toast.warning("Appuntamento prenotato, rilievo non preparato", { description: messaggioErrore(e) });
        }
      }

      return { giorno: date, ora: startTime, luogo: remoto ? "" : addressData.formatted_address || addressData.address_line || "", tipo: video ? tr("Videochiamata") : modello || tipoEtichetta, videochiamata: linkVideochiamata };
    },
    onSuccess: (esito) => {
      toast.success(tr("Appuntamento prenotato"));
      try { window.localStorage.setItem(chiaveCalendario, calendarId); } catch { /* memoria locale non disponibile */ }
      if (esito) {
        const testo = testoConferma({ nome: contactInfo?.first_name || contactName, data: esito.giorno, ora: esito.ora, luogo: esito.luogo, tipo: esito.tipo, videochiamata: esito.videochiamata });
        inizioAgenda.current?.parentElement?.scrollTo?.({top:0});
        setConferma({ testo, link: linkWhatsApp(contactInfo?.phone, testo) });
      }
      queryClient.invalidateQueries({ queryKey: ["contact_future_appointment"] });
      queryClient.invalidateQueries({ queryKey: ["appointments_for_slot"] });
      void queryClient.invalidateQueries({queryKey:["appt_conflitti",companyId]});
      void queryClient.invalidateQueries({queryKey:["opportunita-appuntamenti-stampa",opportunityId]});
      aggiornaAgendaSchede(queryClient);
      setSelectedSlot("");
      setTitle("");
      setTitoloToccato(false);
      setDescription("");
      setDate(undefined);
      setAddressData(indirizzoCliente());
      setManualStartTime("");
      setManualEndTime("");
      setManualDuration("");setModello("");setVideo(false);setUrlVideo(undefined);setFuoriOrario("");modifica(false);
      setAppointmentType(tipoPredefinito);
      setAssegnatarioToccato(false);
      setAssignedTo("");
      setStatus("confermato");
      setReminderMinutes(promemoriaPredefinito);
    },
    onError: (e: Error) => toast.error(e.message || tr("Errore nella prenotazione")),
    onSettled:()=>{prenotazione.current=false;onBooking?.(false)},
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      if(solaLettura)throw new Error("Modifica non consentita");
      if (!contactAppointments.some(a => a.id === id && a.status !== "annullato")) {
        throw new Error("Appuntamento non disponibile");
      }
      const cancelled = await commercialRpc<{id:string;outbox_managed:boolean}>("commercial_cancel_booking", {
        p_appointment: id, p_company_id: companyId,
      });
      if (cancelled?.id !== id) throw new Error("Annullamento non confermato");
      if (!cancelled.outbox_managed) await syncCancelledAppointment(id);
    },
    onError:()=>toast.error(tr("Annullamento non confermato. Aggiorna gli appuntamenti e riprova.")),
    onSuccess: () => {
      setConferma(null);
      toast.success(tr("Appuntamento annullato"));
      queryClient.invalidateQueries({ queryKey: ["contact_future_appointment"] });
      queryClient.invalidateQueries({ queryKey: ["appointments_for_slot"] });
      void queryClient.invalidateQueries({queryKey:["appt_conflitti",companyId]});
      void queryClient.invalidateQueries({queryKey:["opportunita-appuntamenti-stampa",opportunityId]});
      aggiornaAgendaSchede(queryClient);
    },
  });

  const senzaCalendari = !statoCalendari.isError && !statoCalendari.isLoading && !calendars.length;
  const mancanti = [
    !selectedCalendar && tr("Calendario"), !date && tr("Data"), !orarioInizio && tr("Ora inizio"),
    luogoObbligatorio && tr("Sede"), linkErrato && tr("Link della videochiamata"),
  ].filter(Boolean) as string[];
  const campoTipo = (
          <div className="space-y-1 min-w-0">
            <Label className="text-xs text-muted-foreground">{tr("Tipo")}</Label>
            <Select value={appointmentType} onValueChange={v=>{modifica();setAppointmentType(v);setModello("")}}>
              <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                {appointmentTypes.map((o) => (
                  <SelectItem key={o.value} value={o.value}>{tr(o.label)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
  );

  return (
    <div ref={inizioAgenda} className="space-y-3">
      {/* Conferma al cliente, subito dopo la prenotazione */}
      {conferma && (
        <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 space-y-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-emerald-800">
            <CheckCircle2 className="h-4 w-4" /> {tr("Appuntamento prenotato — vuoi confermarlo al cliente?")}
          </div>
          <p className="whitespace-pre-wrap rounded-md bg-white/80 p-2 text-xs text-emerald-950 [overflow-wrap:anywhere]">{conferma.testo}</p>
          <div className="flex flex-wrap gap-2">
            {conferma.link && (
              <Button asChild size="sm" className="h-8 gap-1.5 bg-emerald-600 hover:bg-emerald-700">
                <a href={conferma.link} target="_blank" rel="noopener noreferrer"><MessageCircle className="h-3.5 w-3.5" /> {tr("Invia su WhatsApp")}</a>
              </Button>
            )}
            <Button
              size="sm" variant="outline" className="h-8 gap-1.5"
              onClick={() => { void navigator.clipboard?.writeText(conferma.testo).then(() => toast.success(tr("Testo copiato"))).catch(() => toast.error(tr("Copia non riuscita"))); }}
            >
              <Copy className="h-3.5 w-3.5" /> {tr("Copia testo")}
            </Button>
            <Button size="sm" variant="ghost" className="h-8" onClick={() => setConferma(null)}>{tr("Chiudi")}</Button>
          </div>
        </div>
      )}

      {/* Appuntamenti di questo cliente: in programma, poi lo storico */}
      {(appuntamentiInProgramma.length > 0 || appuntamentiPassati.length > 0) && (
        <div className="space-y-2">
          {appuntamentiInProgramma.length > 0 && (
            <h4 className="text-sm font-semibold flex items-center gap-2">
              <Clock className="h-4 w-4 text-primary" />
              {appuntamentiInProgramma.length === 1 ? tr("Appuntamento già fissato") : tr("Appuntamenti in programma ({n})", { n: appuntamentiInProgramma.length })}
            </h4>
          )}
          {appuntamentiInProgramma.map((appt) => (
            <div
              key={appt.id}
              className="rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 cursor-pointer hover:border-primary/40 transition-colors"
              onClick={() => {if(!solaLettura)handleOpenAppointmentDialog(appt)}}
            >
              <div className="flex items-start justify-between gap-2 max-sm:flex-col">
                <div className="text-sm space-y-0.5 min-w-0 [overflow-wrap:anywhere]">
                  <p className="font-semibold truncate">{appt.title}</p>
                  <p className="text-muted-foreground">
                    {format(new Date(`${appt.appointment_date}T00:00:00`), "EEEE d MMMM yyyy", { locale: dateFnsCampo() })}
                    {appt.appointment_time && ` ${tr("alle {ora}", { ora: appt.appointment_time.substring(0, 5) })}`}
                  </p>
                  <p className="text-xs text-muted-foreground">{tr("Calendario:")} {appt.marketing_calendars?.name || "—"}</p>
                  <Badge variant="outline" className="mt-1 bg-background">{tr(STATUS_OPTIONS.find(o=>o.value===appt.status)?.label ?? appt.status)}</Badge>
                </div>
                <div className={cn("flex items-center gap-1 shrink-0",solaLettura && "hidden")}>
                  <Button size="sm" variant="outline" disabled={solaLettura} onClick={e=>{e.stopPropagation();handleOpenAppointmentDialog(appt)}}>
                    <Pencil className="h-3.5 w-3.5"/>{tr("Sposta o modifica")}
                  </Button>
                  <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:text-destructive" onClick={(e) => { e.stopPropagation(); setAnnulla({id:appt.id,title:appt.title||contactName}); }} disabled={deleteMutation.isPending || solaLettura} title={solaLettura ? tr("Sei in sola lettura") : tr("Annulla appuntamento")}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            </div>
          ))}
          {appuntamentiPassati.length > 0 && (
            <div>
              <button type="button" className="text-xs font-medium text-primary hover:underline" onClick={() => setMostraStorico((v) => !v)}>
                {mostraStorico ? tr("Nascondi lo storico ({n})", { n: appuntamentiPassati.length }) : tr("Mostra lo storico ({n})", { n: appuntamentiPassati.length })}
              </button>
              {mostraStorico && (
                <ul className="mt-1.5 divide-y rounded-md border text-xs">
                  {appuntamentiPassati.map((appt) => (
                    <li key={appt.id} className="flex items-center gap-2 px-3 py-1.5 cursor-pointer hover:bg-muted/50" onClick={() => {if(!solaLettura)handleOpenAppointmentDialog(appt)}}>
                      <span className="tabular-nums text-muted-foreground">{format(new Date(`${appt.appointment_date}T00:00:00`), "dd/MM/yyyy")}{appt.appointment_time ? ` ${appt.appointment_time.substring(0, 5)}` : ""}</span>
                      <span className="truncate flex-1">{appt.title}</span>
                      <Badge variant="outline" className="text-[10px]">{tr(STATUS_OPTIONS.find(o=>o.value===appt.status)?.label ?? appt.status)}</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}

      {statoStorico.isError && <p role="alert">{tr("Storico non disponibile")} <Button variant="outline" size="sm" onClick={()=>void statoStorico.refetch()}>{tr("Riprova")}</Button></p>}
      {solaLettura && <p className="text-sm text-muted-foreground">{tr("Appuntamenti in sola lettura")}</p>}
      {!solaLettura && <fieldset className="space-y-3 min-w-0" disabled={bookMutation.isPending || deleteMutation.isPending} onChangeCapture={()=>modifica()}>
        {/* Quattro riquadri nell'ordine in cui si decide (23/12/2026): che incontro, quando, dove, altri dettagli.
            Il pulsante resta sempre visibile in fondo, con quello che manca. */}
        <section className={cn("space-y-3", RIQUADRO)}>
        <div className="flex min-h-7 items-center justify-between gap-2">
          <h3 className={TITOLO_SEZIONE}><CalendarPlus className="h-4 w-4 shrink-0 text-primary"/>{tr("Nuovo appuntamento")}</h3>
          {modificato && <Button variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground tap-compact" onClick={()=>{
            resetOre();setVideo(false);setUrlVideo(undefined);setModello("");setTitle("");setTitoloToccato(false);setDescription("");setDate(undefined);
            setManualDuration("");setAppointmentType(tipoPredefinito);setAssegnatarioToccato(false);setAssignedTo("");
            setStatus("confermato");setReminderMinutes(promemoriaPredefinito);setAddressData(indirizzoCliente());modifica(false);
          }}>{tr("Scarta bozza")}</Button>}
        </div>
        {!isPlatformCrm && <div className="flex flex-wrap gap-1.5">
          {modelli.map(m=><button type="button" key={m.nome} aria-pressed={modello===m.nome}
            title={tr(m.sede === null ? "Luogo a scelta" : m.sede ? "In sede" : "Dal cliente")}
            className={cn("inline-flex h-9 sm:h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] tap-compact transition-colors hover:border-primary focus-visible:ring-2",modello===m.nome?"border-primary bg-primary/10 font-semibold text-primary":"bg-background font-medium")}
            onClick={()=>impostaModello(m)}>
            {tr(m.nome)}<span className="text-xs font-normal text-muted-foreground max-sm:hidden">{m.durata} min</span>
          </button>)}
        </div>}
        {statoCalendari.isError && <p role="alert" className="text-sm">{tr("Calendari non disponibili")} <Button size="sm" variant="outline" onClick={()=>void statoCalendari.refetch()}>{tr("Riprova")}</Button></p>}
        {erroreTeam && <p role="alert" className="text-sm">{tr("Elenco degli incaricati non disponibile.")}</p>}
        <div className="grid sm:grid-cols-2 gap-3">
          {isPlatformCrm && campoTipo}
          <div className="space-y-1 min-w-0">
            <Label className="text-xs text-muted-foreground">{tr("Calendario")} <span className="text-destructive">*</span></Label>
            {senzaCalendari ? <p role="status" className="flex min-h-9 items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0"/>
              <span className="min-w-0 flex-1">{tr("Nessun calendario attivo per questa azienda.")}</span>
              {(permessi.isAdmin || permessi.canEditSettingsCustomization) && <a className="shrink-0 font-semibold underline underline-offset-2" target="_blank" rel="noopener noreferrer"
                href={`/${isPlatformCrm ? "admin" : "azienda"}/impostazioni/calendari`}>{tr("Nuovo calendario")}</a>}
            </p> :
        <Select value={calendarId} onValueChange={(v) => { cambiaCalendario(v); }}>
          <SelectTrigger className="h-9"><SelectValue placeholder={tr("Seleziona un calendario...")} /></SelectTrigger>
          <SelectContent>
            {calendars.map((c) => (
              <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>}
          </div>
          <div className="space-y-1 min-w-0">
            <Label className="text-xs text-muted-foreground">{tr("Assegna a")}</Label>
            <Select disabled={onlyAssigned} value={assignedTo || "none"} onValueChange={(v) => { modifica();setAssegnatarioToccato(true); setAssignedTo(v === "none" ? "" : v); }}>
              <SelectTrigger className="h-9"><SelectValue placeholder={tr("Nessun assegnatario")} /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">{tr("Nessun assegnatario")}</SelectItem>
                {teamUsers.map((u) => (
                  <SelectItem key={u.id} value={u.id}>
                    {[u.first_name, u.last_name].filter(Boolean).join(" ") || "—"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        {!remoto && <RilievoAppuntamentoCampo stato={rilievo} compatto />}
        </section>

        <section className={cn("space-y-3", RIQUADRO)}>
        <h3 className={TITOLO_SEZIONE}><Clock className="h-4 w-4 shrink-0 text-primary"/>{tr("Quando")}</h3>
        <div className="grid grid-cols-3 sm:grid-cols-[1.7fr_1fr_1fr_1fr] gap-2 sm:gap-3">
          <div className="space-y-1 max-sm:col-span-3 min-w-0">
            <Label className="text-xs text-muted-foreground">{tr("Data")} <span className="text-destructive">*</span></Label>
        <Popover open={datePickerOpen} onOpenChange={setDatePickerOpen}>
          <PopoverTrigger asChild>
            <Button variant="outline" className={cn("w-full justify-start text-left font-normal h-9", !date && "text-muted-foreground")}>
              <CalendarIcon className="mr-2 h-4 w-4" />
              {date ? format(date, "d MMMM yyyy", { locale: dateFnsCampo() }) : tr("Seleziona una data")}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-0" align="start">
            <Calendar mode="single" selected={date} onSelect={(d) => { modifica();setDate(d);resetOre(); setDatePickerOpen(false); }} disabled={(d) => d < new Date(new Date().setHours(0, 0, 0, 0))} autoFocus className="p-3 pointer-events-auto" />
          </PopoverContent>
        </Popover>
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">{tr("Ora inizio")}</Label>
            <Input
              type="time"
              step={900}
              value={manualStartTime}
              onChange={(e) => {
                const v = e.target.value;
                setManualStartTime(v);
                // Sync end-time = start + durata
                const dur = Number(manualDuration) || 60;
                setManualEndTime(v?addMinutesToTimeStr(v, dur):"");
                // Deselezione slot se l'orario è diverso
                if (v !== selectedSlot) setSelectedSlot("");
              }}
              className="h-9"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">{tr("Ora fine")}</Label>
            <Input
              type="time"
              step={900}
              value={manualEndTime}
              onChange={(e) => {
                const v = e.target.value;
                setManualEndTime(v);
                // Sync durata
                const newDur = diffMinutesTimeStr(manualStartTime, v);
                if (newDur != null) setManualDuration(String(newDur));
                setSelectedSlot("");
              }}
              className="h-9"
            />
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">{tr("Durata")}</Label>
            <Select
              value={manualDuration}
              onValueChange={(v) => {
                modifica();setSelectedSlot("");setManualDuration(v);
                if (manualStartTime) setManualEndTime(addMinutesToTimeStr(manualStartTime, Number(v) || 60));
              }}
            >
              <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                {!DURATION_OPTIONS.some(o=>o.value===manualDuration)&&<SelectItem value={manualDuration}>{manualDuration} min</SelectItem>}
                {DURATION_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>{tr(o.label)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      <div className="flex flex-wrap gap-1.5">
        {scorciatoieData().map((sc) => (
          <Button
            key={sc.chiave} type="button" size="sm"
            variant={date && format(date, "yyyy-MM-dd") === format(sc.data, "yyyy-MM-dd") ? "scelta" : "outline"}
            className="h-7 px-2.5 text-xs"
            onClick={() => { modifica();setDate(sc.data);resetOre(); }}
          >
            {tr(sc.etichetta)}
          </Button>
        ))}
      </div>
      {selectedCalendar && !date && <PrimeDisponibilita azienda={companyId} calendario={calendarId} calendari={calendariDelTitolare}
        titolare={ownerCalendario} cliente={contactId} incaricato={assignedTo} parametri={parametri}
        scegli={(giorno,ora)=>{
          modifica();setDate(giorno);setFuoriOrario("");setSelectedSlot(ora);
          setManualStartTime(ora);setManualEndTime(addMinutesToTimeStr(ora,durationMinutes));
        }}/>}
      {/* Available slots */}
      {calendarId && date && erroreAgenda && <div role="alert" className="rounded-lg border p-3 text-sm">
        {tr("Disponibilità da verificare. Non è stato possibile leggere tutti gli impegni.")}
        <Button type="button" size="sm" variant="outline" onClick={() => controlli.forEach(q => { if (q.isError) void q.refetch(); })}>{tr("Riprova")}</Button>
      </div>}
      {calendarId && date && !erroreAgenda && inVerifica && <p role="status">{tr("Verifica disponibilità…")}</p>}
      {calendarId && date && !erroreAgenda && !inVerifica && (
        <div className="space-y-2">
          <Label className="text-sm font-medium">{tr("Orari disponibili")}</Label>
          {esitoSlot.fasce.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {tr("Orari del calendario «{nome}»: {fasce}", { nome: selectedCalendar?.name ?? "", fasce: esitoSlot.fasce.map((f) => `${f.da}–${f.a}`).join(", ") })}
              {occupatiEsterni.length > 0 ? ` ${tr("· tolti {n} impegni del titolare sul suo calendario", { n: occupatiEsterni.length })}` : ""}
              {(selectedCalendar?.min_notice_minutes ?? 0) > 0 ? ` ${tr("· preavviso minimo {n} min", { n: selectedCalendar!.min_notice_minutes ?? 0 })}` : ""}
            </p>
          )}
          {esitoSlot.motivoVuoto === "chiuso" ? (
            <AvvisoOrariCalendario azienda={companyId} calendario={calendarId} messaggio={tr("Il calendario non lavora in questo giorno (nessuna disponibilità, o giornata chiusa).")} />
          ) : esitoSlot.motivoVuoto === "tetto" ? (
            <p className="text-sm text-muted-foreground py-2">{tr("Raggiunto il limite di {max_per_day} appuntamenti. Scegli un altro giorno.", { max_per_day: String(selectedCalendar?.max_per_day ?? "") })}</p>
          ) : !freeSlots.length ? (
            <p className="text-sm text-muted-foreground py-2">{tr("Nessun orario disponibile per questa durata. Prova un altro giorno.")}</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {freeSlots.map((slot) => (
                <Button
                  key={slot}
                  variant={selectedSlot === slot ? "scelta" : "outline"}
                  size="sm"
                  className="h-8 min-w-[64px]"
                  onClick={() => {
                    modifica();setFuoriOrario("");setSelectedSlot(slot);
                    // 2026-05-27: clic su slot popola anche i campi manuali
                    // (Ora inizio / Ora fine / Durata) per coerenza con
                    // l'editor avanzato sottostante.
                    setManualStartTime(slot);
                    setManualEndTime(addMinutesToTimeStr(slot, durationMinutes));
                    setManualDuration(String(durationMinutes));
                  }}
                >
                  {slot}
                </Button>
              ))}
            </div>
          )}
        </div>
      )}
      {problema && <div role="alert" className="text-sm border rounded-lg bg-amber-50 p-3 text-amber-900">
        {tr(problema)}
        {conflitti.map(c=><p key={c.id}>{c.inizio?.slice(0,5)} – {c.fine?.slice(0,5)} · {c.titolo}</p>)}
      </div>}
      {fuoriFascia && <label className="flex gap-2 items-center text-sm text-amber-800">
        <input type="checkbox" checked={fuoriOrario===firma} onChange={e=>setFuoriOrario(e.target.checked?firma:"")}/>
        {tr("Confermo di voler prenotare fuori dall’orario di apertura del calendario.")}
      </label>}
        </section>

        <section className={cn("space-y-3", RIQUADRO)}>
        <div className="flex min-h-8 flex-wrap items-center justify-between gap-2">
          <h3 className={TITOLO_SEZIONE}>{remoto ? <Video className="h-4 w-4 shrink-0 text-primary"/> : <MapPin className="h-4 w-4 shrink-0 text-primary"/>}{remoto ? tr("Videochiamata") : tr("Dove")}</h3>
          {!isPlatformCrm && !inSede && <div className="inline-flex rounded-lg border bg-muted/40 p-0.5">
            {[false,true].map(v=><button type="button" key={String(v)} aria-pressed={video===v}
              className={cn("inline-flex h-8 sm:h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium tap-compact transition-colors",video===v?"bg-background text-primary shadow-sm":"text-muted-foreground hover:text-foreground")}
              onClick={()=>{modifica();setVideo(v)}}>{v && <Video className="h-3.5 w-3.5"/>}{v ? tr("Videochiamata") : tr("Di persona")}</button>)}
          </div>}
        </div>
      {video ? <label className="block space-y-1 text-sm">{tr("Link della videochiamata")}
        <Input type="url" value={linkVideochiamata} onChange={e=>setUrlVideo(e.target.value)} placeholder="https://…" />
        {linkErrato && <span className="text-xs text-destructive">{tr("Inserisci un link HTTPS completo.")}</span>}
      </label> : isPlatformCrm ? (
        /* CRM di piattaforma: la demo è in videochiamata, niente indirizzo, mappa né chilometri. */
        <div className="space-y-2">
          {linkVideochiamata ? (
            <div className="flex items-center gap-2 rounded-md border bg-background px-3 py-1.5 text-sm">
              <a href={linkVideochiamata.startsWith("http") ? linkVideochiamata : `https://${linkVideochiamata}`} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate text-primary underline-offset-2 hover:underline">{linkVideochiamata}</a>
              <Button aria-label={tr("Copia")} type="button" variant="ghost" size="sm" className="h-7 shrink-0 px-2" onClick={() => { void navigator.clipboard?.writeText(linkVideochiamata); toast.success(tr("Link copiato")); }}>
                <Copy className="h-3.5 w-3.5" />
              </Button>
            </div>
          ) : (
            <p className="flex items-start gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
              <span>{selectedCalendar ? tr("Il calendario «{name}» non ha un link di videochiamata. Aggiungilo in Impostazioni → Appuntamenti e prenotazioni.", { name: String(selectedCalendar.name ?? "") }) : tr("Scegli un calendario: il link della videochiamata arriva da lì.")}</span>
            </p>
          )}
          <p className="text-xs text-muted-foreground">{tr("Il link viene salvato nell'appuntamento e scritto nel messaggio di conferma al cliente.")}</p>
        </div>
      ) : (
        <>
        <div className="flex flex-wrap gap-1.5 items-center text-xs">
          {inSede && showroom.length > 1 && <Select value={idShowroom} onValueChange={scegliSede}>
            <SelectTrigger aria-label={tr("Sede")} className="h-9"><SelectValue placeholder={tr("Scegli la sede")} /></SelectTrigger>
            <SelectContent>{showroom.map(s => <SelectItem key={s.id} value={s.id}>{s.nome}</SelectItem>)}</SelectContent>
          </Select>}
          {inSede && showroom.length === 1 && <span>{showroom[0].nome}</span>}
          {!inSede && indirizzoOpportunita && <Button size="sm" variant="outline" className="h-7 text-xs" onClick={()=>{
            modifica();indirizzoPrecompilato.current=true;
            setAddressData({...emptyAddress,address_line:indirizzoOpportunita,formatted_address:indirizzoOpportunita});
          }}>{tr("Dall’opportunità")}</Button>}
          {!inSede && contactInfo?.address && <Button size="sm" variant="outline" className="h-7 text-xs" onClick={()=>{modifica();setAddressData(indirizzoCliente())}}>{tr("Dal contatto")}</Button>}
          {!inSede && selectedCalendar?.base_formatted_address && <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={()=>{
            modifica();indirizzoPrecompilato.current=true;
            const base=selectedCalendar.base_formatted_address || "";
            setAddressData({...emptyAddress,address_line:base,formatted_address:base,lat:selectedCalendar.base_lat,lng:selectedCalendar.base_lng});
          }}>{tr("Sede del calendario")}</Button>}
          {!inSede && <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={()=>{
            modifica();indirizzoPrecompilato.current=true;setAddressData(emptyAddress);
          }}>{tr("Altro luogo")}</Button>}
          <span className="text-muted-foreground">{tr("Vale solo per questo appuntamento.")}</span>
        </div>
        <AddressAutocomplete label={tr("Indirizzo")} value={addressData} onChange={v=>{modifica();indirizzoPrecompilato.current=true;setAddressData(v)}}/>
        {luogoObbligatorio && <p className="text-xs text-amber-800">{!showroom.length ? tr("Sede non disponibile. Scegli un altro modello.") : tr("Indica la sede dell’incontro.")}</p>}
        {(addressData.formatted_address || addressData.address_line) && (addressData.lat == null || addressData.lng == null) && (
          <p className="text-xs text-muted-foreground">
            {tr("Per calcolare i km, rimuovi l’indirizzo e sceglilo dai suggerimenti.")}
          </p>
        )}
        {addressData.lat != null && addressData.lng != null && (
          <>
            <AddressMapPreview lat={addressData.lat} lng={addressData.lng} formattedAddress={addressData.formatted_address} />
            {baseDistance && (
              <div className="flex items-center gap-2 text-sm bg-background rounded-md border px-3 py-1.5">
                <Car className="h-3.5 w-3.5 text-primary" />
                {baseDistance.duration_text && <span className="font-medium">{baseDistance.duration_text}</span>}
                <span className={baseDistance.duration_text ? "text-muted-foreground" : "font-medium"}>
                  {baseDistance.duration_text ? "- " : "≈ "}{baseDistance.distance_text}
                </span>
                <span className="text-xs text-muted-foreground ml-auto">
                  {baseDistance.stima ? tr("in linea d'aria dalla base") : tr("dalla base calendario")}
                </span>
              </div>
            )}
            {selectedCalendar && !selectedCalendar.base_lat && (
              <p className="flex items-start gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs text-amber-900">
                <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                <span>{tr("Il calendario «{name}» non ha un indirizzo base, quindi non si possono calcolare i km. Impostalo in Impostazioni → Appuntamenti e prenotazioni.", { name: String(selectedCalendar.name ?? "") })}</span>
              </p>
            )}
          </>
        )}
      {/* Calendar Suggestions */}
      {addressData.lat != null && addressData.lng != null && date && (
        <CalendarSuggestions
          suggestions={calendarSuggestions}
          isLoading={suggestionsLoading}
          onSelect={handleSuggestionSelect}
          selectedCalendarId={calendarId}
        />
      )}

      {/* Same-day appointments with distances */}
      {sameDayWithCoords.length > 0 && addressData.lat != null && (
        <div className="text-xs text-muted-foreground space-y-1">
          <p className="font-medium text-foreground text-sm">{tr("Altri appuntamenti del giorno")}</p>
          {sameDayWithCoords.map((a) => (
            <div key={a.id} className="flex items-center gap-2">
              <Clock className="h-3 w-3" />
              <span>
                {a.appointment_time?.substring(0, 5)} — {a.title || a.formatted_address || tr("Appuntamento")}
                {addressData.lat != null && addressData.lng != null && a.lat != null && a.lng != null && (
                  <span className="ml-1 text-muted-foreground">{tr("· ≈ {distanza} da qui", { distanza: testoKm(distanzaLineaAria(addressData.lat, addressData.lng, a.lat, a.lng) * 1000) })}</span>
                )}
              </span>
            </div>
          ))}
        </div>
      )}
        </>
      )}
        </section>

        <details className={cn("group/altri space-y-3", RIQUADRO)}>
          <summary className={cn("cursor-pointer list-none [&::-webkit-details-marker]:hidden", TITOLO_SEZIONE)}>
            <SlidersHorizontal className="h-4 w-4 shrink-0 text-primary"/><span className="shrink-0">{tr("Altri dettagli")}</span>
            <span className="min-w-0 flex-1 truncate text-xs font-normal text-muted-foreground group-open/altri:invisible">
              {[titoloEffettivo, tr(STATUS_OPTIONS.find(o=>o.value===status)?.label ?? status),
                reminderMinutes==="none" ? tr("Nessun promemoria") : tr("Promemoria")+": "+tr(REMINDER_OPTIONS.find(o=>o.value===reminderMinutes)?.label ?? `${reminderMinutes} min`)].filter(Boolean).join(" · ")}
            </span>
            <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open/altri:rotate-180"/>
          </summary>
          <div className="grid sm:grid-cols-2 gap-3">
            <div className={cn("space-y-1 min-w-0", isPlatformCrm && "sm:col-span-2")}>
              <Label className="text-xs text-muted-foreground">{tr("Titolo dell'appuntamento")}</Label>
        <Input value={titoloEffettivo} onChange={(e) => { setTitoloToccato(true); setTitle(e.target.value); }} placeholder={tr("Appuntamento con {contactName}", { contactName: String(contactName ?? "") })} className="h-9" />
            </div>
            {!isPlatformCrm && campoTipo}
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">{tr("Stato")}</Label>
            <Select value={status} onValueChange={v=>{modifica();setStatus(v)}}>
              <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                {STATUS_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>{tr(o.label)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">{tr("Promemoria")}</Label>
            <Select value={reminderMinutes} onValueChange={v=>{modifica();setReminderMinutes(v)}}>
              <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
              <SelectContent>
                {REMINDER_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>{tr(o.label)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">{tr("Descrizione")}</Label>
            <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder={tr("Note aggiuntive...")} rows={2} />
          </div>
      {gestisciModelli && modello && !isPlatformCrm && <div className="text-xs">
        {preferenze.isError ? <span>{tr("Impostazioni aziendali non disponibili. Sono attivi i valori standard.")}</span> :
          <Button type="button" size="sm" variant="outline" className="whitespace-normal h-auto text-left" disabled={salvaPreferenza.isPending || preferenze.isLoading || !DURATION_OPTIONS.some(o=>o.value===manualDuration)}
          onClick={()=>salvaPreferenza.mutate()}>{tr("Salva durata e promemoria per tutta l’azienda")} · {modello}</Button>}
      </div>}
        </details>

        {/* Sempre in vista: nel pop-up questa scheda non ha altri pulsanti in fondo. */}
        <div className="sticky -bottom-4 sm:-bottom-5 z-10 -mx-4 !-mb-4 flex items-center justify-between gap-x-3 gap-y-2 border-t bg-background px-4 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:-mx-5 sm:!-mb-5 sm:px-5 sm:pb-2.5 max-sm:flex-col max-sm:items-stretch">
          <p className="min-w-0 text-xs [overflow-wrap:anywhere]">
            {mancanti.length ? <span className="text-muted-foreground">{tr("Mancano:")} {mancanti.join(", ")}</span>
              : date && !problema && !erroreAgenda && !inVerifica ? <>
                <strong className="text-sm">{format(date,"EEE d MMM",{locale:dateFnsCampo()})} · {orarioInizio} – {orarioFine}</strong>
                <span className="block text-muted-foreground">{[selectedCalendar?.name, remoto ? linkVideochiamata : addressData.formatted_address || addressData.address_line].filter(Boolean).join(" · ")}</span>
              </> : null}
          </p>
      <Button
        className="shrink-0 max-sm:w-full"
        disabled={linkErrato || !!problema || (fuoriFascia && fuoriOrario!==firma) || luogoObbligatorio || erroreAgenda || inVerifica || solaLettura || !selectedCalendar || !date || (!selectedSlot && !manualStartTime) || bookMutation.isPending}
        title={solaLettura ? tr("Sei in sola lettura") : undefined}
        onClick={()=>{if(prenotazione.current)return;prenotazione.current=true;onBooking?.(true);bookMutation.mutate()}}
      >
        {bookMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        {tr("Prenota appuntamento")}
      </Button>
        </div>
      </fieldset>}
      <AlertDialog open={!!annulla} onOpenChange={v=>{if(!v)setAnnulla(null)}}>
        <AlertDialogContent><AlertDialogHeader>
          <AlertDialogTitle>{tr("Annullare l’appuntamento?")}</AlertDialogTitle>
          <AlertDialogDescription>{annulla?.title} · {tr("L’orario verrà liberato sul calendario.")}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel>{tr("Mantieni")}</AlertDialogCancel>
        <AlertDialogAction onClick={()=>{if(annulla)deleteMutation.mutate(annulla.id)}}>{tr("Conferma annullamento")}</AlertDialogAction>
        </AlertDialogFooter></AlertDialogContent>
      </AlertDialog>
      <MarketingAppointmentDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        appointment={editingAppointment}
        onSaved={() => {
          setConferma(null);
          queryClient.invalidateQueries({ queryKey: ["contact_future_appointment"] });
          queryClient.invalidateQueries({ queryKey: ["appointments_for_slot"] });
          void queryClient.invalidateQueries({queryKey:["appt_conflitti",companyId]});
      void queryClient.invalidateQueries({queryKey:["opportunita-appuntamenti-stampa",opportunityId]});
      aggiornaAgendaSchede(queryClient);
        }}
        calendars={calendars.map((c) => ({ ...c, default_meeting_provider: c.default_meeting_provider === "google_meet" ? ("google_meet" as const) : ("none" as const) }))}
        users={teamUsers}
        contestoScheda="opportunita"
      />
    </div>
  );
}
