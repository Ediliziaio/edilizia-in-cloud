import { elencoImpegni, impegniAccavallati } from "@/lib/appuntamenti/impegniPersona";
import { suggerimentiContatto } from "@/lib/marketing/agendaCommerciale";
import { bookingEditQueuesOutbox } from '@/lib/commercial/booking';
import { commercialRpc, enrichCommercialOpportunities } from "@/lib/commercial/api";
import type { PropostaAppuntamentoMappa } from "@/components/calendar/mappa/servizio";
import { useState, useMemo, useCallback, useRef, lazy, Suspense } from "react";
import { appointmentEditPatch } from "@/lib/marketing/appointmentEdit";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription as AlertDialogDesc, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle as AlertDialogTitleComp } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Calendar } from "@/components/ui/calendar";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { numeroWhatsApp } from "@/lib/subappaltatori/gruppi";
import { CalendarDays, Trash2, Plus, Clock, Ban, Car, Loader2, ChevronsUpDown, Check, AlertCircle, AlertTriangle, Sparkles, ListChecks, Video, ExternalLink, Copy } from "lucide-react";
import { addDays, format, parseISO } from "date-fns";
import { it } from "date-fns/locale";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "@/hooks/use-toast";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useMarketingRoutePrefix } from "@/hooks/useMarketingRoutePrefix";
import { linkContatto, linkOpportunita } from "@/lib/marketing/linkCrm";
import { filtriRicercaContatti } from "@/lib/ricerca/ricercaContatti";
import { useDebounce } from "@/hooks/useDebounce";
import AddressAutocomplete, { type AddressData, emptyAddress } from "@/components/shared/AddressAutocomplete";
import AddressMapPreview from "@/components/shared/AddressMapPreview";
import CalendarSuggestions, { type CalendarSuggestion } from "./CalendarSuggestions";
import { useGoogleCalendarSync } from "@/hooks/useGoogleCalendarSync";
import { usePermissions } from "@/hooks/usePermissions";
import { useAppleCalendarSync } from "@/hooks/useAppleCalendarSync";
import { queryKeys } from "@/lib/queryKeys";
import { testoNotaPerRegistro } from "@/lib/appuntamenti/notaInternaNelRegistro";
import { useIsMobile } from "@/hooks/use-mobile";
import { DettaglioAppuntamentoTelefono, FissaAppuntamentoTelefono } from "@/components/marketing/telefono/AppuntamentoTelefono";
import { linkNaviga } from "@/lib/crm/telefono";
import { oggiRoma } from "@/lib/opportunitaAgenda";
import {
  MARKETING_APPOINTMENT_STATUS_OPTIONS,
  getMarketingAppointmentStatusMeta,
  getMarketingFollowUpSuggestion,
} from "@/lib/marketingAppointmentStatus";

interface CalendarOption {
  id: string;
  name: string;
  owner_id?: string | null;
  calendar_type?: string | null;
  base_lat?: number | null;
  base_lng?: number | null;
  base_formatted_address?: string | null;
  duration_minutes?: number | null;
  default_meeting_provider?: "none" | "google_meet" | null;
  default_meeting_enabled?: boolean | null;
  /** Link fisso della videochiamata (Meet, Zoom…): chi fissa l'appuntamento lo ritrova già messo. */
  link_videochiamata?: string | null;
}

interface UserOption {
  id: string;
  first_name: string;
  last_name: string;
}

export interface MarketingAppointmentData {
  booking_pending_assignment?: boolean;
  id?: string;
  title: string;
  description: string | null;
  cancelled_reason?: string | null;
  appointment_date: string;
  appointment_time: string | null;
  appointment_end_time?: string | null;
  appointment_type: string;
  assigned_to: string | null;
  calendar_id: string | null;
  contact_id: string | null;
  opportunity_id?: string | null;
  status: string;
  is_completed: boolean;
  is_blocked_slot?: boolean;
  internal_notes?: string | null;
  // Address fields
  address_line?: string | null;
  address_city?: string | null;
  address_postal_code?: string | null;
  address_province?: string | null;
  address_country?: string | null;
  address_notes?: string | null;
  formatted_address?: string | null;
  lat?: number | null;
  lng?: number | null;
  place_id?: string | null;
  meeting_provider?: string | null;
  meeting_url?: string | null;
  meeting_status?: string | null;
  meeting_created_at?: string | null;
}

const ViciniAppuntamento = lazy(() => import("@/components/calendar/mappa/ViciniAppuntamento"));

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  appointment?: MarketingAppointmentData | null;
  onSaved: (saved?: { calendar_id: string | null; assigned_to: string | null; appointment_date: string }) => void;
  calendars: CalendarOption[];
  users: UserOption[];
  defaultDate?: string;
  defaultTime?: string;
  defaultContactId?: string;
  viciniDaCalendario?: boolean;
  propostaMappa?: PropostaAppuntamentoMappa;
  /**
   * Titolo precompilato per le nuove prenotazioni (ignorato in modifica).
   * Usato dal flusso Outreach "Prenota demo" per proporre es.
   * "Demo EdiliziaInCloud — {contatto}" senza duplicare la dialog.
   */
  defaultTitle?: string;
  /** La finestra è aperta dentro la scheda del contatto o dell'opportunità: niente pulsante per riaprire la stessa scheda. */
  contestoScheda?: "contatto" | "opportunita";
  /** Solo dalla pagina del calendario: dentro un'altra finestra le schermate a tutto telefono finirebbero sotto. */
  schermateTelefono?: boolean;
}

import { addMinutesToTimeStr as addMinutesToTime, timeToMin } from "@/lib/marketingCalendarConstants";
import { useT, intlCampo, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

const formatEuro = (value: number | null | undefined) =>
  new Intl.NumberFormat(intlCampo(), { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }).format(value || 0);

export default function MarketingAppointmentDialog(props: Props) {
  const { effectiveCompany, user } = useAuth();
  if (!props.open) return null;
  // Cambiare azienda, operatore o evento inizia una nuova bozza. Una rilettura
  // dello stesso record non deve cancellare quello che si sta scrivendo.
  return <SchedaAppuntamento key={JSON.stringify([effectiveCompany?.id,user?.id,props.appointment?.id])} {...props}/>;
}

function SchedaAppuntamento({
  open,
  onOpenChange: cambiaApertura,
  appointment: originale,
  onSaved,
  calendars,
  users,
  defaultDate,
  defaultTime,
  defaultContactId,
  viciniDaCalendario = false,
  propostaMappa,
  defaultTitle,
  contestoScheda,
  schermateTelefono = false,
}: Props) {
  const t = useT();
  const { effectiveCompany, user } = useAuth();
  const companyId = effectiveCompany?.id;
  const [appointment] = useState(originale);
  const isEditing = !!appointment?.id;
  const googleSync = useGoogleCalendarSync();
  const appleSync = useAppleCalendarSync();
  const routePrefix = useMarketingRoutePrefix();
  // In sola lettura niente prenotazioni né modifiche: la policy su appointments
  // le rifiuterebbe, meglio dirlo sul bottone.
  const { solaLettura, onlyAssigned, canViewMarketingContacts, canViewMarketingOpportunities,
    canViewMarketingAppointments, canViewOrders, canViewCalendar, canViewPersone, canViewAllTeamCalendar, onlyAssignedWork } = usePermissions();
  const [viciniAperti, setViciniAperti] = useState(false);
  // Sul telefono si parte da una schermata semplice; il modulo intero resta a un tocco.
  const telefono = useIsMobile();
  const [moduloIntero, setModuloIntero] = useState(false);
  const onOpenChange = (visibile: boolean) => {
    if (!visibile) setViciniAperti(false);
    cambiaApertura(visibile);
  };
  const bloccoTitle = solaLettura ? t("Sei in sola lettura") : undefined;
  const queryClient = useQueryClient();

  const calendarioProposto = propostaMappa && !solaLettura && propostaMappa.tipo === "vendite" &&
    users.some(u => u.id === propostaMappa.id) ? calendarioPersonalePerProposta(propostaMappa.id) : undefined;
  function calendarioPersonalePerProposta(id: string) {
    const personali = calendars.filter(c => c.owner_id === id && c.calendar_type === "personal");
    return personali.length === 1 ? personali[0].id : undefined;
  }

  const proposta = calendarioProposto && !appointment?.is_blocked_slot ? propostaMappa : undefined;
  const destinazione = !appointment ? propostaMappa?.destinazione : undefined;
  const iniziale = (proposta && calendarioProposto) || appointment?.calendar_id || (calendars.length === 1 ? calendars[0].id : "");
  const [activeTab, setActiveTab] = useState<"appointment" | "blocked">(appointment?.is_blocked_slot ? "blocked" : "appointment");
  const [title, setTitle] = useState(appointment?.title ?? defaultTitle ?? "");
  const [description, setDescription] = useState(appointment?.description || "");
  const [calendarioScelto, scegliCalendario] = useState(iniziale);
  const calendarId = calendarioScelto || (calendars.length === 1 ? calendars[0].id : "");
  const [assignedTo, setAssignedTo] = useState(proposta?.id || appointment?.assigned_to || "");
  const [contactId, setContactId] = useState(appointment ? appointment.contact_id || "" : defaultContactId || "");
  const [appointmentDate, setAppointmentDate] = useState<Date | undefined>(() => {
    if (proposta) return parseISO(proposta.giorno);
    if (appointment) return appointment.appointment_date ? parseISO(appointment.appointment_date) : undefined;
    // Senza un giorno scelto il campo resta vuoto: proponeva oggi, e chi cambiava solo l'ora salvava (e mandava al
    // cliente) la data di oggi.
    if (defaultDate) return new Date(defaultDate + "T12:00:00");
    // La schermata del telefono parte da oggi: lì il giorno è scritto in grande sopra le ore.
    return telefono && schermateTelefono ? new Date() : undefined;
  });
  const [startTime, setStartTime] = useState(proposta?.inizio || appointment?.appointment_time?.slice(0,5) || defaultTime || "09:00");
  const [endTime, setEndTime] = useState(() => proposta?.fine || appointment?.appointment_end_time?.slice(0,5) ||
    addMinutesToTime(startTime, appointment ? 30 : calendars.find(c=>c.id === iniziale)?.duration_minutes || 30));
  const [status, setStatus] = useState(appointment?.status || "confermato");
  const [internalNotes, setInternalNotes] = useState(appointment?.internal_notes || "");
  const [showInternalNotes, setShowInternalNotes] = useState(!!appointment?.internal_notes);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [contactPickerOpen, setContactPickerOpen] = useState(false);
  const [addressData, setAddressData] = useState<AddressData>(() => appointment ? {
        address_line: appointment.address_line || "",
        address_city: appointment.address_city || "",
        address_postal_code: appointment.address_postal_code || "",
        address_province: appointment.address_province || "",
        address_country: appointment.address_country || "IT",
        address_notes: appointment.address_notes || "",
        formatted_address: appointment.formatted_address || "",
        lat: appointment.lat ?? null,
        lng: appointment.lng ?? null,
        place_id: appointment.place_id || "",
  } : destinazione ? {
    ...emptyAddress, address_line: destinazione.indirizzo ?? "", formatted_address: destinazione.indirizzo ?? "",
    lat: destinazione.punto.lat, lng: destinazione.punto.lng,
  } : emptyAddress);
  const selectedCalendar = calendars.find(c=>c.id === calendarId);
  const linkIniziale = !appointment && !destinazione ? selectedCalendar?.link_videochiamata?.trim() : "";
  const providerIniziale = appointment
    ? appointment.meeting_provider === "manual" ? "manual"
      : appointment.meeting_provider === "google_meet" || appointment.appointment_type === "videocall" ? "google_meet" : "none"
    : linkIniziale ? "manual" : !destinazione && selectedCalendar?.default_meeting_provider === "google_meet" ? "google_meet" : "none";
  const [meetingProvider, setMeetingProvider] = useState<"none" | "google_meet" | "manual">(providerIniziale);
  const [meetingUrl, setMeetingUrl] = useState(appointment?.meeting_url || linkIniziale || "");
  const [meetingStatus, setMeetingStatus] = useState<"none" | "pending" | "ready" | "error">(
    (appointment?.meeting_status as "none" | "pending" | "ready" | "error") ||
    (meetingUrl ? "ready" : !appointment && meetingProvider === "google_meet" ? "pending" : "none"));
  const [createFollowUp, setCreateFollowUp] = useState(false);
  const [followUpTitle, setFollowUpTitle] = useState("");
  const [followUpDueDate, setFollowUpDueDate] = useState("");
  const [followUpPriority, setFollowUpPriority] = useState<"bassa" | "normale" | "alta">("normale");

  const fasciaProposta = useRef(!!proposta);
  const mantieniIndirizzoContatto = useRef(!!proposta || !!propostaMappa?.destinazione);
  const setCalendarId = useCallback((id:string) => {
    scegliCalendario(id);
    if (isEditing || calendarId === id) return;
    const cal = calendars.find(c=>c.id === id);
    if (!cal) return;
    if (startTime && cal.duration_minutes && !fasciaProposta.current) setEndTime(addMinutesToTime(startTime,cal.duration_minutes));
    if (activeTab === "blocked" || propostaMappa?.destinazione) return;
    const link = cal.link_videochiamata?.trim() || "";
    const meet = cal.default_meeting_provider === "google_meet";
    setMeetingProvider(link ? "manual" : meet ? "google_meet" : "none");
    setMeetingUrl(link);
    setMeetingStatus(link ? "ready" : meet ? "pending" : "none");
  }, [activeTab, calendarId, calendars, isEditing, propostaMappa?.destinazione, startTime]);

  // Il calendario personale e il responsabile seguono lo stesso trasferimento.
  const changeCalendar = (nextId: string) => {
    setCalendarId(nextId);
    const owner = calendars.find(calendar => calendar.id === nextId)?.owner_id;
    if (owner && !onlyAssigned) setAssignedTo(owner);
  };
  const changeAssignee = (nextId: string) => {
    setAssignedTo(nextId);
    const destinations = calendars.filter(calendar => calendar.owner_id === nextId);
    if (destinations.length === 1) setCalendarId(destinations[0].id);
  };


  const applicaProposta = (proposta: PropostaAppuntamentoMappa) => {
    const calendario = calendarioPersonalePerProposta(proposta.id);
    if (solaLettura || proposta.tipo !== "vendite" || !users.some(u => u.id === proposta.id) || !calendario) return;
    mantieniIndirizzoContatto.current = true;
    fasciaProposta.current = true;
    setAssignedTo(proposta.id);
    setCalendarId(calendario);
    setAppointmentDate(parseISO(proposta.giorno));
    setStartTime(proposta.inizio);
    setEndTime(proposta.fine);
    setViciniAperti(false);
  };

  // Con chi si accavalla: lo si dice mentre si sceglie l'ora, non dopo aver salvato.
  const giornoScelto = appointmentDate ? format(appointmentDate, "yyyy-MM-dd") : "";
  const { data: impegni = [] } = useQuery({
    queryKey: ["appointments_for_slot", "accavallati", companyId, assignedTo, giornoScelto, startTime, endTime, appointment?.id],
    enabled: open && !!companyId && !!giornoScelto && !!startTime && !!assignedTo && assignedTo !== "none",
    queryFn: () => impegniAccavallati({ companyId: companyId!, persona: assignedTo, giorno: giornoScelto, inizio: startTime, fine: endTime, escludi: appointment?.id }),
  });
  const occupato = users.find((u) => u.id === assignedTo);
  const avvisoOccupato = impegni.length > 0 && (
    <p role="status" className="flex items-start gap-1.5 rounded-md bg-allerta-50 px-2.5 py-1.5 text-xs text-allerta-900">
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{t("{persona} ha già: {elenco}.", { persona: [occupato?.first_name, occupato?.last_name].filter(Boolean).join(" ") || t("La persona"), elenco: elencoImpegni(impegni) })}</span>
    </p>
  );

  const timeError = useMemo(() => {
    if (!startTime || !endTime) return t("Inserisci ora di inizio e ora di fine.");
    if (timeToMin(endTime) <= timeToMin(startTime)) return t("L'ora di fine deve essere successiva all'ora di inizio.");
    return "";
  }, [endTime, startTime, t]);

  // Il contatto scelto si legge per id. Prima si caricava «tutto l'elenco», ma il
  // database ne restituisce al massimo mille: oltre il millesimo cognome il
  // contatto di un appuntamento non si trovava (Ener, 24/09).
  const { data: selectedContact = null } = useQuery({
    queryKey: ["mkt-apt-contact", companyId, contactId],
    queryFn: async () => {
      const { data } = await supabase
        .from("marketing_contacts")
        .select("id, first_name, last_name, email, phone, source, attr_source, attr_medium, attr_campaign, ai_score, ai_score_tier, ai_predicted_value_eur, ai_next_action, lead_score, score, preferred_channel, stato, tags")
        .eq("company_id", companyId!)
        .eq("id", contactId)
        .maybeSingle();
      return data;
    },
    enabled: open && !!companyId && !!contactId && contactId !== "none",
  });

  const semplice = telefono && schermateTelefono && !moduloIntero && activeTab === "appointment" && !appointment?.booking_pending_assignment && !propostaMappa
    && (isEditing || (!solaLettura && calendars.length > 0));
  const nuovoDaTelefono = semplice && !isEditing;
  const [nomeScelto, setNomeScelto] = useState("");
  const [titoloScritto, setTitoloScritto] = useState(false);
  const [dalCliente, setDalCliente] = useState<boolean | null>(null);
  const { data: viaContatto = null } = useQuery({
    queryKey: ["mkt-apt-contact-via", companyId, contactId],
    queryFn: async () => {
      const { data, error } = await supabase.from("marketing_contacts").select("address, city, postal_code, province")
        .eq("company_id", companyId!).eq("id", contactId).maybeSingle();
      if (error) throw error;
      return data;
    },
    enabled: semplice && !!companyId && !!contactId,
  });

  // Il selettore cerca nel database mentre si scrive; senza testo propone gli ultimi toccati.
  const [cercaContatto, setCercaContatto] = useState("");
  const indizi = open && canViewMarketingContacts && !contactId && !solaLettura
    ? suggerimentiContatto(title+" "+description) : [];
  const cercaContattoRitardata = useDebounce(cercaContatto, 300);
  const { data: contattiTrovati = [], isFetching: cercandoContatti, isError: contattiNonLetti, refetch: rileggiContatti } = useQuery({
    queryKey: ["mkt-apt-contacts-search", companyId, user?.id, onlyAssigned, cercaContattoRitardata],
    queryFn: async () => {
      let query = supabase
        .from("marketing_contacts")
        .select("id, first_name, last_name, email, phone, city")
        .eq("company_id", companyId!)
        .is("deleted_at", null);
      for (const filtro of filtriRicercaContatti(cercaContattoRitardata)) query = query.or(filtro);
      const { data, error } = await query.order("updated_at", { ascending: false }).limit(30);
      if (error) throw error;
      return data || [];
    },
    enabled: open && (contactPickerOpen || (nuovoDaTelefono && !contactId)) && !!companyId,
    staleTime: 30 * 1000,
  });

  const { data: contactOpportunities = [] } = useQuery({
    queryKey: ["mkt-apt-contact-opportunities", companyId, contactId],
    queryFn: async () => {
      if (!companyId || !contactId || contactId === "none") return [];
      const { data, error } = await supabase
        .from("marketing_opportunities")
        .select("id, pipeline_id, name, status, value, probability, next_action, next_action_date, expected_close_date, source, updated_at")
        .eq("company_id", companyId)
        .eq("contact_id", contactId)
        .is("deleted_at", null)
        .order("updated_at", { ascending: false })
        .limit(3);
      if (error) throw error;
      return enrichCommercialOpportunities(data??[],companyId);
    },
    enabled: open && !!companyId && !!contactId && contactId !== "none",
    staleTime: 60 * 1000,
  });

  const opportunitaAppuntamentoId = appointment?.opportunity_id ?? null;
  const { data: opportunitaAppuntamento = null } = useQuery({
    queryKey: ["mkt-apt-opportunity", companyId, opportunitaAppuntamentoId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("marketing_opportunities")
        .select("id, contact_id, pipeline_id, name, status, value, probability, next_action, next_action_date, expected_close_date, source, updated_at")
        .eq("company_id", companyId!)
        .eq("id", opportunitaAppuntamentoId!)
        .is("deleted_at", null)
        .maybeSingle();
      if (error) throw error;
      return data?(await enrichCommercialOpportunities([data],companyId!))[0]??null:null;
    },
    enabled: open && !!companyId && !!opportunitaAppuntamentoId,
    staleTime: 60 * 1000,
  });

  // Quella collegata all'appuntamento, finché il contatto è il suo; altrimenti l'ultima del contatto.
  const selectedOpportunity = useMemo(
    () => (opportunitaAppuntamento && opportunitaAppuntamento.contact_id === contactId ? opportunitaAppuntamento : contactOpportunities[0] || null),
    [opportunitaAppuntamento, contactId, contactOpportunities],
  );
  const selectedStatusMeta = useMemo(() => getMarketingAppointmentStatusMeta(status), [status]);
  // Il link fisso da proporre: quello del calendario scelto, oppure quello già
  // sull'appuntamento se il calendario nel frattempo l'ha cambiato o tolto.
  const linkDelCalendario = selectedCalendar?.link_videochiamata?.trim()
    || (appointment?.meeting_provider === "manual" ? appointment.meeting_url?.trim() || "" : "");

  const meetingStatusLabel = useMemo(() => {
    if (meetingProvider === "manual") return meetingUrl ? t("Link della videochiamata del calendario") : t("Nessun link");
    if (meetingProvider !== "google_meet") return t("Nessuna videocall");
    if (meetingUrl) return t("Link Meet pronto");
    if (meetingStatus === "error") return t("Meet da rigenerare");
    return t("Meet in attesa di sync");
  }, [meetingProvider, meetingStatus, meetingUrl, t]);

  const copyMeetingUrl = useCallback(async () => {
    if (!meetingUrl) return;
    try {
      await navigator.clipboard.writeText(meetingUrl);
      toast({ title: t("Link copiato") });
    } catch {
      toast({ title: t("Copia non riuscita"), description: t("Apri il link e copialo manualmente."), variant: "destructive" });
    }
  }, [meetingUrl, t]);

  // Distance from calendar base
  const { data: baseDistance } = useQuery({
    queryKey: ["mkt-apt-base-distance", calendarId, addressData.lat, addressData.lng],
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
        if (error || !data?.legs?.[0]) return null;
        return { duration_text: data.legs[0].duration_text, distance_text: data.legs[0].distance_text };
      } catch {
        return null;
      }
    },
    enabled: open && !!selectedCalendar?.base_lat && !!addressData.lat,
    staleTime: 5 * 60 * 1000,
  });

  // Same-day appointments
  const dateStr = appointmentDate ? format(appointmentDate, "yyyy-MM-dd") : null;
  const { data: sameDayAppointments = [] } = useQuery({
    queryKey: ["mkt-apt-same-day", companyId, calendarId, dateStr],
    queryFn: async () => {
      if (!companyId || !calendarId || !dateStr) return [];
      const { data, error } = await supabase
        .from("appointments")
        .select("id, title, appointment_time, appointment_end_time, formatted_address, lat, lng")
        .eq("company_id", companyId)
        .eq("calendar_id", calendarId)
        .eq("appointment_date", dateStr)
        .neq("status", "annullato");
      if (error) return [];
      return (data || []).filter((a) => a.id !== appointment?.id);
    },
    enabled: open && !!companyId && !!calendarId && !!dateStr,
    staleTime: 5 * 60 * 1000,
  });

  // Inter-appointment distances (current → each same-day appointment)
  const geocodedSameDay = useMemo(
    () => sameDayAppointments.filter((a) => a.lat != null && a.lng != null),
    [sameDayAppointments]
  );

  // QueryKey stabile: `geocodedSameDay.map(...).join` inline ricreava la
  // stringa a ogni render. Anche se useMemo monta geocodedSameDay solo
  // quando cambia sameDayAppointments, l'expression nel queryKey va
  // ESPLICITAMENTE memoizzata oppure inline si ricrea sempre.
  const geocodedSameDayIdsKey = useMemo(
    () => geocodedSameDay.map((a) => a.id).sort().join(","),
    [geocodedSameDay],
  );

  const { data: interDistances = {}, isFetching: isInterDistLoading } = useQuery<Record<string, { duration_text: string; distance_text: string }>>({
    queryKey: ["mkt-apt-inter-dist", addressData.lat, addressData.lng, geocodedSameDayIdsKey],
    queryFn: async () => {
      if (!addressData.lat || !addressData.lng || geocodedSameDay.length === 0) return {};
      const results: Record<string, { duration_text: string; distance_text: string }> = {};
      await Promise.all(
        geocodedSameDay.map(async (a) => {
          try {
            const { data, error } = await supabase.functions.invoke("maps-proxy", {
              body: {
                action: "directions",
                waypoints: [
                  { lat: addressData.lat, lng: addressData.lng },
                  { lat: a.lat, lng: a.lng },
                ],
              },
            });
            if (!error && data?.legs?.[0]) {
              results[a.id] = { duration_text: data.legs[0].duration_text, distance_text: data.legs[0].distance_text };
            }
          } catch { /* ignore */ }
        })
      );
      return results;
    },
    enabled: open && !!addressData.lat && geocodedSameDay.length > 0,
    staleTime: 5 * 60 * 1000,
  });

  // Calendar suggestions
  const { data: calendarSuggestions = [], isFetching: isSuggestionsLoading } = useQuery<CalendarSuggestion[]>({
    queryKey: ["mkt-apt-suggestions", companyId, addressData.lat, addressData.lng, dateStr],
    queryFn: async () => {
      if (!companyId || !addressData.lat || !addressData.lng || !dateStr) return [];
      try {
        const { data, error } = await supabase.functions.invoke("suggest-calendars", {
          body: {
            company_id: companyId,
            client_lat: addressData.lat,
            client_lng: addressData.lng,
            date: dateStr,
            client_address: addressData.formatted_address || "",
          },
        });
        if (error || !data?.suggestions) return [];
        return data.suggestions as CalendarSuggestion[];
      } catch {
        return [];
      }
    },
    enabled: open && !!companyId && !!addressData.lat && !!addressData.lng && !!dateStr,
    staleTime: 2 * 60 * 1000,
  });

  const handleSuggestionSelect = useCallback((sugCalendarId: string, suggestedTime?: string) => {
    setCalendarId(sugCalendarId);
    if (suggestedTime) {
      setStartTime(suggestedTime);
      // Find calendar duration to set end time
      const cal = calendars.find((c) => c.id === sugCalendarId);
      const duration = cal?.duration_minutes || 60;
      setEndTime(addMinutesToTime(suggestedTime, duration));
    }
  }, [calendars, setCalendarId]);

  const handleStatusSelect = useCallback((nextStatus: string) => {
    setStatus(nextStatus);
    const suggestion = getMarketingFollowUpSuggestion(nextStatus);
    if (!suggestion) return;

    const subject = title.trim() ? `: ${title.trim()}` : "";
    setCreateFollowUp(true);
    setFollowUpTitle(`${suggestion.title}${subject}`);
    setFollowUpDueDate(format(addDays(new Date(), suggestion.dueInDays), "yyyy-MM-dd"));
    setFollowUpPriority(suggestion.priority);
  }, [title]);

  const createFollowUpTask = useCallback(async (appointmentId: string) => {
    if (!companyId || !user || !appointmentDate || activeTab === "blocked") return;

    const contactName = selectedContact
      ? `${selectedContact.first_name} ${selectedContact.last_name || ""}`.trim()
      : "";
    const appointmentDay = format(appointmentDate, "dd/MM/yyyy", { locale: it });
    const statusMeta = getMarketingAppointmentStatusMeta(status);
    const notes = [
      "Task generata dal calendario marketing.",
      `Appuntamento: ${title.trim()}`,
      `Data: ${appointmentDay} ${startTime}-${endTime}`,
      `Esito: ${statusMeta.label}`,
      contactName ? `Contatto: ${contactName}` : null,
      selectedOpportunity ? `Opportunita: ${selectedOpportunity.name}` : null,
      `ID appuntamento: ${appointmentId}`,
    ].filter(Boolean).join("\n");

    const followUp = {
      company_id: companyId,
      title: followUpTitle.trim() || `Follow-up: ${title.trim()}`,
      notes,
      status: "da_fare",
      priority: followUpPriority,
      due_date: followUpDueDate || null,
      assigned_to: assignedTo && assignedTo !== "none" ? assignedTo : user.id,
      contact_id: contactId && contactId !== "none" ? contactId : null,
      opportunity_id: selectedOpportunity?.id || null,
      created_by: user.id,
      category: "commerciale",
    };
    const linked = { ...followUp, linked_documents: [{kind:"appointments",id:appointmentId}] };
    const { error } = await supabase.from("tasks").insert(linked);
    // Versione precedente del database o appuntamento non accessibile dopo la riassegnazione.
    if (error && ["PGRST204","42703","42501"].includes(error.code)) {
      const fallback = await supabase.from("tasks").insert(followUp);
      if (fallback.error) throw fallback.error;
    } else if (error) throw error;

    await Promise.allSettled([
      queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all }),
      queryClient.invalidateQueries({ queryKey: queryKeys.tasks.list(companyId) }),
      queryClient.invalidateQueries({ queryKey: queryKeys.tasks.marketing(companyId) }),
    ]);
  }, [
    activeTab,
    appointmentDate,
    assignedTo,
    companyId,
    contactId,
    endTime,
    followUpDueDate,
    followUpPriority,
    followUpTitle,
    queryClient,
    selectedContact,
    selectedOpportunity,
    startTime,
    status,
    title,
    user,
  ]);

  const syncSavedAppointment = useCallback(async (appointmentId: string, mode: "create" | "update") => {
    const tasks: Promise<unknown>[] = [];

    // Chi clicca puo' non avere Google: basta che ce l'abbia il responsabile
    // del calendario o l'account agganciato — lo risolve la edge.
    if (googleSync.hasGoogleConnection || googleSync.hasAnyCompanyGoogleConnection) {
      tasks.push((async () => {
        // La mappa del collega può essere invisibile sotto RLS: la decisione
        // update/creazione spetta al server, che verifica anche i permessi.
        if (mode === "update") return googleSync.updateEvent(appointmentId);
        if (googleSync.isGoogleConnected || googleSync.hasAnyCompanyGoogleConnection) return googleSync.pushEvent(appointmentId);
        return undefined;
      })());
    }

    if (appleSync.hasAppleConnection) {
      tasks.push((async () => {
        if (mode === "update") return appleSync.updateEvent(appointmentId);
        if (appleSync.isAppleConnected) return appleSync.pushEvent(appointmentId);
        return undefined;
      })());
    }

    if (tasks.length > 0) {
      await Promise.allSettled(tasks);
    }
  }, [appleSync, googleSync]);

  const syncDeletedAppointment = useCallback(async (appointmentId: string) => {
    const tasks: Promise<unknown>[] = [];
    if (googleSync.hasGoogleConnection || googleSync.hasAnyCompanyGoogleConnection) tasks.push(googleSync.deleteEvent(appointmentId));
    if (appleSync.hasAppleConnection) tasks.push(appleSync.deleteEvent(appointmentId));
    if (tasks.length > 0) {
      await Promise.allSettled(tasks);
    }
  }, [appleSync, googleSync]);

  // Dal telefono il titolo proposto e la via del cliente arrivano qui: lo stato del modulo non li ha ancora.
  const handleSave = async (daTelefono?: { titolo: string; via: AddressData }) => {
    const titolo = daTelefono?.titolo ?? title, via = daTelefono?.via ?? addressData;
    if (savingRef.current || solaLettura) return;
    const isBlocked = activeTab === "blocked";

    if (!calendarId || calendarId === "none") {
      toast({ title: t("Seleziona un calendario"), variant: "destructive" });
      return;
    }
    if (!titolo.trim()) {
      toast({ title: t("Inserisci un titolo"), variant: "destructive" });
      return;
    }
    if (!appointmentDate) {
      toast({ title: t("Seleziona una data"), variant: "destructive" });
      return;
    }
    if (!startTime || !endTime) {
      toast({ title: t("Inserisci orario inizio e fine"), variant: "destructive" });
      return;
    }
    if (timeToMin(endTime) <= timeToMin(startTime)) {
      toast({ title: t("L'ora di fine deve essere successiva all'ora di inizio"), variant: "destructive" });
      return;
    }
    if (!isBlocked && (!contactId || contactId === "none")) {
      toast({ title: t("Seleziona un contatto"), variant: "destructive" });
      return;
    }
    if (!companyId || !user) return;

    savingRef.current = true;
    setSaving(true);
    try {
      if(appointment?.id&&appointment.booking_pending_assignment){
        if(!assignedTo||assignedTo==="none")throw new Error(t("Scegli un commerciale per confermare la richiesta"));
        await commercialRpc("commercial_assign_booking",{p_appointment:appointment.id,p_user:assignedTo});
        void queryClient.invalidateQueries({queryKey:["marketing-appointments"]});void queryClient.invalidateQueries({queryKey:["appointments"]});onSaved();onOpenChange(false);return;
      }
      let savedAppointmentId: string | null = appointment?.id || null;
      let followUpCreated = false;
      let followUpWarning: string | null = null;
      const successTitle = isEditing
        ? isBlocked ? t("Tempo bloccato aggiornato") : t("Appuntamento aggiornato")
        : isBlocked ? t("Tempo bloccato creato") : t("Appuntamento prenotato");
      // Il link fisso senza link non è una videochiamata: resta «in presenza / telefono».
      const effectiveMeetingProvider = isBlocked ? "none"
        : meetingProvider === "manual" ? (meetingUrl.trim() ? "manual" : "none")
          : meetingProvider;
      const effectiveMeetingUrl = effectiveMeetingProvider !== "none" ? meetingUrl.trim() || null : null;

      const payload: import("@/integrations/supabase/types").Database["public"]["Tables"]["appointments"]["Update"] = {
        company_id: companyId,
        title: titolo.trim(),
        description: description.trim() || null,
        appointment_date: format(appointmentDate, "yyyy-MM-dd"),
        appointment_time: startTime + ":00",
        appointment_end_time: endTime + ":00",
        appointment_type: isBlocked ? "blocked" : effectiveMeetingProvider !== "none" ? "videocall" : "generico",
        // Con «Solo i propri» l'appuntamento resta a chi lo fissa: senza
        // assegnatario il database non glielo farebbe più nemmeno rileggere.
        assigned_to: assignedTo && assignedTo !== "none" ? assignedTo : (onlyAssigned ? user.id : null),
        calendar_id: calendarId,
        contact_id: !isBlocked && contactId && contactId !== "none" ? contactId : null,
        status: isBlocked ? (appointment?.status || "confermato") : status,
        is_blocked_slot: isBlocked,
        internal_notes: internalNotes.trim() || null,
        // Address fields
        address_line: via.address_line || null,
        address_city: via.address_city || null,
        address_postal_code: via.address_postal_code || null,
        address_province: via.address_province || null,
        address_country: via.address_country || "IT",
        address_notes: via.address_notes || null,
        formatted_address: via.formatted_address || null,
        lat: via.lat ?? null,
        lng: via.lng ?? null,
        place_id: via.place_id || null,
        meeting_provider: effectiveMeetingProvider,
        meeting_url: effectiveMeetingUrl,
        meeting_status: effectiveMeetingProvider === "google_meet" ? (effectiveMeetingUrl ? "ready" : "pending")
          : effectiveMeetingProvider === "manual" ? "ready" : "none",
        meeting_created_at: effectiveMeetingUrl && !appointment?.meeting_created_at ? new Date().toISOString() : appointment?.meeting_created_at || null,
      };

      if (isEditing && appointment?.id) {
        const patch = appointmentEditPatch(appointment, payload);
        let outboxManaged=false;
        if (Object.keys(patch).length) {
          const { data: updated, error } = await supabase.from("appointments").update(patch).eq("id", appointment.id).eq("company_id", companyId!)
            .select("id,booking_outbox_managed").single();
          if (error) throw error;
          const saved=updated as unknown as {id?:string;booking_outbox_managed?:boolean}|null;
          outboxManaged=saved?.booking_outbox_managed===true&&bookingEditQueuesOutbox(appointment as unknown as Record<string,unknown>,patch as Record<string,unknown>);
          if (!saved?.id) throw new Error(t("Appuntamento non aggiornato: verifica i permessi e riprova. Le modifiche restano aperte."));
        }
        savedAppointmentId = appointment.id;
        if (!outboxManaged && Object.keys(patch).length && !isBlocked && status === "annullato") {
          void syncDeletedAppointment(appointment.id);
        } else if(!outboxManaged && Object.keys(patch).length) {
          void syncSavedAppointment(appointment.id, "update");
        }
      } else {
        payload.created_by = user.id;
        const { data: created, error } = await supabase
          .from("appointments")
          .insert(payload as any)
          .select("id")
          .single();
        if (error) throw error;
        savedAppointmentId = created?.id || null;
        if (created?.id && (isBlocked || status !== "annullato")) {
          void syncSavedAppointment(created.id, "create");
        }
      }

      if (!isBlocked && createFollowUp && savedAppointmentId) {
        try {
          await createFollowUpTask(savedAppointmentId);
          followUpCreated = true;
        } catch (error) {
          followUpWarning = error instanceof Error ? error.message : t("Task follow-up non creata.");
        }
      }

      // Sync address to contact
      const effectiveContactId = !isBlocked && contactId && contactId !== "none" ? contactId : null;

      // La nota interna sta sull'appuntamento, ma chi apre la scheda del cliente
      // cerca negli «Appunti»: la nota nuova o cambiata va riportata anche lì.
      const testoNota = effectiveContactId
        ? testoNotaPerRegistro({
            titolo,
            data: format(appointmentDate, "yyyy-MM-dd"),
            ora: startTime,
            nota: internalNotes,
            notaPrecedente: appointment?.internal_notes,
          })
        : null;
      if (effectiveContactId && testoNota) {
        const { error: notaError } = await supabase.from("marketing_contact_notes").insert({
          contact_id: effectiveContactId,
          opportunity_id: appointment?.opportunity_id ?? selectedOpportunity?.id ?? null,
          company_id: companyId!,
          content: testoNota,
          created_by: user.id,
        });
        if (notaError) console.warn("[appuntamento] nota non riportata negli appunti", notaError.message);
        else {
          void queryClient.invalidateQueries({ queryKey: queryKeys.marketingContacts.all });
          void queryClient.invalidateQueries({ queryKey: queryKeys.opportunities.all });
        }
      }
      if (effectiveContactId && via.address_line && !mantieniIndirizzoContatto.current) {
        await supabase
          .from("marketing_contacts")
          .update({
            address: via.address_line,
            city: via.address_city || null,
            postal_code: via.address_postal_code || null,
            province: via.address_province || null,
            country: via.address_country || "Italia",
          })
          .eq("id", effectiveContactId)
          .eq("company_id", companyId);
      }

      toast({
        title: successTitle,
        description: followUpWarning
          ? t("Salvato, ma il follow-up non e stato creato: {followUpWarning}", { followUpWarning: String(followUpWarning ?? "") })
          : followUpCreated
            ? t("Task follow-up creata e collegata al contatto.")
            : undefined,
        variant: followUpWarning ? "destructive" : undefined,
      });
      onSaved({ calendar_id: calendarId, assigned_to: payload.assigned_to ?? null, appointment_date: payload.appointment_date! });
      onOpenChange(false);
    } catch (e: any) {
      toast({ title: t("Errore"), description: e.message, variant: "destructive" });
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  // Annulla, non elimina: resta nello storico come «annullato» (si ritrova nel
  // filtro «Annullati» della lista) e viene tolto dai calendari esterni.
  const handleDelete = async () => {
    if (savingRef.current || solaLettura || !appointment?.id || !companyId) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const cancelled=await commercialRpc<{id:string;outbox_managed:boolean}>('commercial_cancel_booking',{p_appointment:appointment.id,p_company_id:companyId});
      if (!cancelled?.id) throw new Error(t("Appuntamento non annullato: riprova. Il calendario esterno resta invariato."));
      if(!cancelled.outbox_managed)await syncDeletedAppointment(appointment.id);
      toast({ title: t("Appuntamento annullato"), description: t("Resta nello storico, segnato come annullato.") });
      onSaved();
      onOpenChange(false);
    } catch (e: unknown) {
      toast({ title: t("Errore nell'eliminazione"), description: e instanceof Error ? e.message : t("Problema temporaneo. Riprova."), variant: "destructive" });
    } finally {
      savingRef.current = false;
      setSaving(false);
      setDeleteConfirmOpen(false);
    }
  };

  const isBlocked = activeTab === "blocked";

  // ── Telefono ── stessi dati e stessi salvataggi del modulo, una cosa per schermata.
  const nomeContatto = selectedContact ? `${selectedContact.first_name} ${selectedContact.last_name || ""}`.trim() : nomeScelto;
  const viaIntera = viaContatto?.address?.trim() ? [viaContatto.address, [viaContatto.postal_code, viaContatto.city].filter(Boolean).join(" "), viaContatto.province].map((x) => x?.trim()).filter(Boolean).join(", ") : "";
  const doveAppuntamento = addressData.formatted_address || [addressData.address_line, addressData.address_city].filter(Boolean).join(", ");
  // Senza un posto scritto si va dal cliente; non per una videochiamata.
  const viaDiRipiego = !doveAppuntamento && meetingProvider === "none" ? viaIntera : "";
  const vaDalCliente = !!viaIntera && (dalCliente ?? meetingProvider === "none");
  const quandoTelefono = {
    giorno: giornoScelto || oggiRoma(), oggi: oggiRoma(), inizio: startTime, fine: endTime,
    durata: startTime && endTime ? timeToMin(endTime) - timeToMin(startTime) : 0,
    impegni: sameDayAppointments.map((a) => ({ inizio: a.appointment_time?.slice(0, 5) ?? null, fine: a.appointment_end_time?.slice(0, 5) ?? null })),
    onGiorno: (g: string) => setAppointmentDate(parseISO(g)),
    onInizio: (o: string) => { const d = timeToMin(endTime) - timeToMin(startTime); setStartTime(o); setEndTime(addMinutesToTime(o, d > 0 ? d : selectedCalendar?.duration_minutes || 60)); },
    onDurata: (m: number) => setEndTime(addMinutesToTime(startTime, m)),
  };
  // Chi fissa dal telefono di solito fissa per sé: il suo calendario e il suo nome, se non ha scelto altro.
  const scegliPersonaTelefono = (id: string, nome: string) => {
    setContactId(id); setNomeScelto(nome); setCercaContatto(""); setDalCliente(null);
    if (!calendarId) { const miei = calendars.filter((c) => c.owner_id === user?.id); if (miei.length === 1) changeCalendar(miei[0].id); }
    if (!assignedTo && !onlyAssigned && users.some((u) => u.id === user?.id)) setAssignedTo(user!.id);
  };
  const titoloTelefono = titoloScritto || title ? title : (nomeContatto ? t("Appuntamento con {nome}", { nome: nomeContatto }) : "");
  const viaTelefono: AddressData = vaDalCliente ? { ...emptyAddress, address_line: viaContatto?.address ?? "", address_city: viaContatto?.city ?? "", address_postal_code: viaContatto?.postal_code ?? "",
    address_province: viaContatto?.province ?? "", formatted_address: viaIntera } : addressData;
  const apriModuloIntero = () => {
    if (nuovoDaTelefono) { setTitle(titoloTelefono); setAddressData(viaTelefono); mantieniIndirizzoContatto.current = vaDalCliente; }
    setModuloIntero(true);
  };
  const schermataTelefono = !semplice ? null : isEditing ? (
    <DettaglioAppuntamentoTelefono
      titolo={appointment?.title ?? ""} chi={nomeContatto} telefono={selectedContact?.phone ?? null}
      dove={doveAppuntamento || viaDiRipiego}
      naviga={linkNaviga(viaDiRipiego ? { intero: viaDiRipiego } : { intero: addressData.formatted_address, via: addressData.address_line, citta: addressData.address_city, cap: addressData.address_postal_code, provincia: addressData.address_province, lat: addressData.lat, lng: addressData.lng })}
      stato={t(selectedStatusMeta.label)} annullato={status === "annullato"} venditore={[occupato?.first_name, occupato?.last_name].filter(Boolean).join(" ")}
      nota={[appointment?.description, appointment?.internal_notes].filter(Boolean).join("\n\n")}
      quando={quandoTelefono} giornoSalvato={appointment?.appointment_date ?? ""} inizioSalvato={appointment?.appointment_time?.slice(0, 5) ?? ""} fineSalvata={appointment?.appointment_end_time?.slice(0, 5) ?? ""}
      avviso={avvisoOccupato} errore={timeError} modificabile={!solaLettura} inCorso={saving}
      schedaContatto={selectedContact && canViewMarketingContacts ? linkContatto(routePrefix, selectedContact.id) : null}
      // Si cambia solo l'ora: l'indirizzo dell'appuntamento non deve finire nella scheda del cliente.
      onSposta={() => { mantieniIndirizzoContatto.current = true; void handleSave(); }}
      onAnnullaSpostamento={() => { setAppointmentDate(appointment?.appointment_date ? parseISO(appointment.appointment_date) : undefined); setStartTime(appointment?.appointment_time?.slice(0, 5) || "09:00"); setEndTime(appointment?.appointment_end_time?.slice(0, 5) || addMinutesToTime(appointment?.appointment_time?.slice(0, 5) || "09:00", 30)); }}
      onAnnulla={() => setDeleteConfirmOpen(true)} onModifica={apriModuloIntero} onChiudi={() => { if (!savingRef.current) onOpenChange(false); }}
    />
  ) : (
    <FissaAppuntamentoTelefono
      persona={nomeContatto} contattoScelto={!!contactId} cerca={cercaContatto} onCerca={setCercaContatto}
      trovati={cercaContatto === cercaContattoRitardata ? contattiTrovati.map((c) => ({ id: c.id, nome: `${c.first_name} ${c.last_name || ""}`.trim(), nota: [c.phone, c.city].filter(Boolean).join(" · ") })) : []}
      cercando={cercandoContatti || cercaContatto !== cercaContattoRitardata} erroreRicerca={contattiNonLetti} onRiprova={() => void rileggiContatti()}
      onScegli={scegliPersonaTelefono} onCambiaPersona={() => { setContactId(""); setNomeScelto(""); }}
      quando={quandoTelefono} titolo={titoloTelefono} onTitolo={(s) => { setTitoloScritto(true); setTitle(s); }}
      calendari={calendars} calendario={calendarId} onCalendario={changeCalendar}
      via={viaIntera} conVia={vaDalCliente} onConVia={setDalCliente}
      avviso={avvisoOccupato} errore={timeError} inCorso={saving}
      onSalva={() => { if (vaDalCliente) mantieniIndirizzoContatto.current = true; void handleSave({ titolo: titoloTelefono, via: viaTelefono }); }}
      onTutto={apriModuloIntero} onTempoBloccato={() => setActiveTab("blocked")} onChiudi={() => { if (!savingRef.current) onOpenChange(false); }}
    />
  );

  return (
    <>
    {schermataTelefono ?? <Dialog open={open} onOpenChange={(next) => { if (!savingRef.current) onOpenChange(next); }}>
      <DialogContent className="sm:max-w-4xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {isEditing
              ? isBlocked ? t("Modifica tempo bloccato") : t("Modifica appuntamento")
              : isBlocked ? t("Aggiungi tempo bloccato") : t("Prenota appuntamento")}
          </DialogTitle>
          <DialogDescription className="max-sm:sr-only">
            {isBlocked
              ? t("Blocca un periodo sul calendario per impedire prenotazioni")
              : t("Compila i dettagli per prenotare un appuntamento")}
          </DialogDescription>
        </DialogHeader>

        <fieldset disabled={saving} aria-busy={saving} className="contents">
        {/* Telefono, appuntamento già fissato (collaudo 23/11/2026): in cima chi, quando e i
            tasti per contattarlo. Prima stavano in fondo a un modulo di 1.600px; l'esito
            si registra dallo «Stato» nella barra in basso. */}
        {isEditing && selectedContact && (
          <div className="rounded-lg border bg-muted/30 p-3 sm:hidden">
            <p className="text-sm font-semibold">{`${selectedContact.first_name} ${selectedContact.last_name || ""}`.trim()}</p>
            {appointmentDate && <p className="text-xs text-muted-foreground">{format(appointmentDate, "EEEE d MMMM", { locale: dateFnsCampo() })} · {startTime}{endTime ? `–${endTime}` : ""}</p>}
            {(selectedContact.phone || selectedContact.email) && (
              <div className="mt-2 flex gap-2 [&>a]:flex [&>a]:h-10 [&>a]:flex-1 [&>a]:items-center [&>a]:justify-center [&>a]:rounded-md [&>a]:border [&>a]:bg-background [&>a]:text-sm [&>a]:font-medium">
                {selectedContact.phone && <a href={`tel:${selectedContact.phone.replace(/[^\d+]/g, "")}`}>{t("Chiama")}</a>}
                {numeroWhatsApp(selectedContact.phone) && <a className="text-emerald-700" target="_blank" rel="noopener noreferrer" href={`https://wa.me/${numeroWhatsApp(selectedContact.phone)}`}>WhatsApp</a>}
                {!selectedContact.phone && selectedContact.email && <a href={`mailto:${selectedContact.email}`}>Email</a>}
              </div>
            )}
          </div>
        )}
        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as "appointment" | "blocked")}>
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="appointment" className="gap-1.5">
              <Clock className="h-3.5 w-3.5" />
              {t("Appuntamento")}
            </TabsTrigger>
            <TabsTrigger value="blocked" className="gap-1.5">
              <Ban className="h-3.5 w-3.5" />
              {t("Tempo bloccato")}
            </TabsTrigger>
          </TabsList>

          {/* ── APPOINTMENT TAB ── */}
          <TabsContent value="appointment" className="mt-4">
            <div className="grid grid-cols-1 md:grid-cols-[1.5fr_1fr] gap-6">
              {/* Left column */}
              <div className="space-y-4">
                {calendars.length === 0 && (
                  <div className="flex items-start gap-2 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-sm text-orange-900 dark:border-orange-900/60 dark:bg-orange-950/30 dark:text-orange-100">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <p className="font-medium">{t("Nessun calendario CRM configurato")}</p>
                      <p className="text-xs opacity-80">{t("Configura un calendario prima di prenotare appuntamenti o bloccare fasce orarie.")}</p>
                    </div>
                  </div>
                )}

                <div className="space-y-2">
                  <Label>{t("Calendario *")}</Label>
                  <Select value={calendarId} onValueChange={changeCalendar} disabled={calendars.length === 0}>
                    <SelectTrigger aria-label={t("Calendario *")}><SelectValue placeholder={t("Seleziona calendario")} /></SelectTrigger>
                    <SelectContent>
                      {calendars.map((c) => (
                        <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="mkt-title">{t("Titolo dell'appuntamento *")}</Label>
                  <Input id="mkt-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("Es. Consulenza iniziale")} />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="mkt-desc">{t("Descrizione")}</Label>
                  <Textarea id="mkt-desc" value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t("Dettagli aggiuntivi...")} rows={3} className="max-sm:h-16 max-sm:min-h-0 max-sm:placeholder:text-[13px]" />
                </div>
                {appointment?.cancelled_reason && (
                  <div className="space-y-1 text-sm">
                    <p className="text-xs font-medium text-muted-foreground">{t("Motivo della disdetta")}</p>
                    <p className="whitespace-pre-wrap break-words">{appointment.cancelled_reason}</p>
                  </div>
                )}

                {/* Telefono: le modalità in tasselli piccoli, senza la riga di spiegazione. */}
                <div className="rounded-lg border bg-muted/30 p-4 space-y-3 max-sm:p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <Label className="text-sm font-semibold">{t("Modalità incontro")}</Label>
                      <p className="mt-0.5 text-xs text-muted-foreground max-sm:hidden">{meetingStatusLabel}</p>
                    </div>
                    {meetingProvider === "google_meet" && (
                      <Badge variant={meetingUrl ? "default" : "secondary"} className="gap-1">
                        <Video className="h-3.5 w-3.5" />
                        {t("Google Meet")}
                      </Badge>
                    )}
                  </div>

                  <div className={cn("grid gap-2", linkDelCalendario ? "sm:grid-cols-3 max-sm:grid-cols-3" : "sm:grid-cols-2 max-sm:grid-cols-2")}>
                    {linkDelCalendario && (
                      <button
                        type="button"
                        onClick={() => {
                          setMeetingProvider("manual");
                          setMeetingStatus("ready");
                          setMeetingUrl(linkDelCalendario);
                        }}
                        className={cn(
                          "rounded-lg border bg-background p-3 text-left text-sm transition hover:border-primary/60 hover:bg-primary/5 max-sm:px-2 max-sm:py-2 max-sm:text-[13px]",
                          meetingProvider === "manual" && "border-primary bg-primary/5 ring-1 ring-primary/20",
                        )}
                      >
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <Video className="h-4 w-4 text-primary" />
                          {t("Link del calendario")}
                        </span>
                        <span className="mt-1 block text-xs text-muted-foreground max-sm:hidden">{t("Sempre lo stesso: arriva al cliente nella conferma e nei promemoria.")}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setMeetingProvider("none");
                        setMeetingStatus("none");
                        setMeetingUrl("");
                      }}
                      className={cn(
                        "rounded-lg border bg-background p-3 text-left text-sm transition hover:border-primary/60 hover:bg-primary/5 max-sm:px-2 max-sm:py-2 max-sm:text-[13px]",
                        meetingProvider === "none" && "border-primary bg-primary/5 ring-1 ring-primary/20",
                      )}
                    >
                      <span className="font-medium">{t("In presenza / telefono")}</span>
                      <span className="mt-1 block text-xs text-muted-foreground max-sm:hidden">{t("Usa indirizzo, note o telefonata senza link video.")}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        // Dal link del calendario a Meet: il link fisso non è un Meet generato.
                        const url = meetingProvider === "manual" ? "" : meetingUrl;
                        setMeetingProvider("google_meet");
                        setMeetingUrl(url);
                        setMeetingStatus(url ? "ready" : "pending");
                      }}
                      className={cn(
                        "rounded-lg border bg-background p-3 text-left text-sm transition hover:border-primary/60 hover:bg-primary/5 max-sm:px-2 max-sm:py-2 max-sm:text-[13px]",
                        meetingProvider === "google_meet" && "border-primary bg-primary/5 ring-1 ring-primary/20",
                      )}
                    >
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <Video className="h-4 w-4 text-primary" />
                        {t("Google Meet")}
                      </span>
                      <span className="mt-1 block text-xs text-muted-foreground max-sm:hidden">{t("Generato dal sync Google Calendar del responsabile.")}</span>
                    </button>
                  </div>

                  {(meetingProvider === "google_meet" || (meetingProvider === "manual" && meetingUrl)) && (
                    <div className="rounded-md border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900">
                      {meetingUrl ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="min-w-0 flex-1 truncate">{meetingUrl}</span>
                          <Button type="button" variant="outline" size="sm" className="h-7 gap-1" onClick={copyMeetingUrl}>
                            <Copy className="h-3.5 w-3.5" />
                            {t("Copia")}
                          </Button>
                          <Button type="button" variant="outline" size="sm" className="h-7 gap-1" asChild>
                            <a href={meetingUrl} target="_blank" rel="noopener noreferrer">
                              <ExternalLink className="h-3.5 w-3.5" />
                              {t("Apri")}
                            </a>
                          </Button>
                        </div>
                      ) : (
                        t("Il link Meet verrà creato appena l'appuntamento viene sincronizzato con Google Calendar.")
                      )}
                    </div>
                  )}
                </div>

                {/* Location section */}
                <div className="rounded-lg border bg-muted/30 p-4 space-y-3">
                  <AddressAutocomplete value={addressData} onChange={setAddressData} />
                  {viciniDaCalendario && canViewMarketingAppointments && companyId && meetingProvider === "none" && (
                    viciniAperti ? <Suspense fallback={<p role="status" className="text-xs">{t("Caricamento disponibilità…")}</p>}>
                      <ViciniAppuntamento key={`${appointmentDate?.toDateString()}:${startTime}:${endTime}:${addressData.formatted_address}:${addressData.address_line}`}
                        company={companyId} giorno={format(appointmentDate ?? new Date(), "yyyy-MM-dd")} inizio={startTime} fine={endTime}
                        indirizzo={addressData.formatted_address || [addressData.address_line, addressData.address_postal_code, addressData.address_city, addressData.address_province].filter(Boolean).join(", ")}
                        punto={!addressData.place_id && addressData.lat != null && addressData.lng != null ? { lat: addressData.lat, lng: addressData.lng } : null}
                        escludi={appointment?.id} lavori={canViewOrders && canViewCalendar && canViewPersone && canViewAllTeamCalendar && !onlyAssignedWork}
                        puoProporre={(tipo, id) => tipo === "vendite" && !solaLettura && users.some(u => u.id === id) && !!calendarioPersonalePerProposta(id)}
                        onProposta={applicaProposta} onChiudi={() => setViciniAperti(false)} />
                    </Suspense> : <Button type="button" variant="outline" size="sm" onClick={() => setViciniAperti(true)}>{t("Chi è più vicino?")}</Button>
                  )}
                  {addressData.lat != null && addressData.lng != null && (
                    <>
                      <AddressMapPreview
                        lat={addressData.lat}
                        lng={addressData.lng}
                        formattedAddress={addressData.formatted_address}
                      />
                      {baseDistance && (
                        <div className="flex items-center gap-2 text-sm bg-background rounded-md border px-3 py-1.5">
                          <Car className="h-3.5 w-3.5 text-primary" />
                          <span className="font-medium">{baseDistance.duration_text}</span>
                          <span className="text-muted-foreground">- {baseDistance.distance_text}</span>
                          <span className="text-xs text-muted-foreground ml-auto">{t("dalla base calendario")}</span>
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* Calendar Suggestions */}
                {addressData.lat != null && addressData.lng != null && appointmentDate && (
                  <CalendarSuggestions
                    suggestions={calendarSuggestions}
                    isLoading={isSuggestionsLoading}
                    onSelect={handleSuggestionSelect}
                    selectedCalendarId={calendarId}
                  />
                )}

                {/* Same-day appointments */}
                {sameDayAppointments.length > 0 && (
                  <div className="rounded-lg border bg-muted/30 p-3 space-y-1.5">
                    <p className="text-xs font-semibold text-foreground">{t("Altri appuntamenti del giorno")}</p>
                    {sameDayAppointments.map((a) => {
                      const dist = interDistances[a.id];
                      const hasCoords = a.lat != null && a.lng != null;
                      return (
                        <div key={a.id} className="flex items-center gap-2 text-xs text-muted-foreground">
                          <Clock className="h-3 w-3 shrink-0" />
                          <span>{a.appointment_time?.substring(0, 5) || "—"}</span>
                          <span className="truncate">{a.title || a.formatted_address || t("Appuntamento")}</span>
                          {dist ? (
                            <span className="ml-auto shrink-0 inline-flex items-center gap-1 rounded-full bg-primary/10 text-primary px-2 py-0.5 text-[11px] font-medium">
                              <Car className="h-3 w-3" />
                              {dist.duration_text} - {dist.distance_text}
                            </span>
                          ) : hasCoords && addressData.lat && isInterDistLoading ? (
                            <Loader2 className="ml-auto h-3 w-3 animate-spin text-muted-foreground" />
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="space-y-2">
                  <Label className="flex items-center gap-1.5">
                    <span className="inline-flex items-center justify-center h-4 w-4 rounded-full bg-primary/15 text-primary">
                      <svg className="h-2.5 w-2.5" fill="currentColor" viewBox="0 0 20 20"><path d="M10 9a3 3 0 100-6 3 3 0 000 6zM6 8a4 4 0 118 0 4 4 0 01-8 0zM10 11a5 5 0 00-5 5 1 1 0 001 1h8a1 1 0 001-1 5 5 0 00-5-5z" /></svg>
                    </span>
                    {t("Venditore assegnato")}
                    <span className="text-[10px] text-muted-foreground font-normal max-sm:hidden max-md:text-[11px]">{t("(staff interno)")}</span>
                  </Label>
                  <Select value={assignedTo} onValueChange={changeAssignee}>
                    <SelectTrigger aria-label={t("Venditore assegnato")}><SelectValue placeholder={t("Non assegnato")} /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">{t("Non assegnato")}</SelectItem>
                      {users.map((u) => (
                        <SelectItem key={u.id} value={u.id}>{u.first_name} {u.last_name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <p className="text-[10px] text-muted-foreground max-sm:hidden max-md:text-[11px]">
                    {t("Scegli il commerciale interno che gestirà l'appuntamento.")}
                  </p>
                </div>

                {/* Date & Time card */}
                <div className="rounded-lg border bg-muted/30 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <Label className="text-sm font-semibold">{t("Data e ora")}</Label>
                    <span className="text-xs text-muted-foreground max-sm:hidden">{t("Fuso orario: Europe/Rome")}</span>
                  </div>

                  <div className="space-y-2">
                    <Label>{t("Data *")}</Label>
                    <Popover open={datePickerOpen} onOpenChange={setDatePickerOpen}>
                      <PopoverTrigger asChild>
                        <Button variant="outline" className={cn("w-full justify-start text-left font-normal", !appointmentDate && "text-muted-foreground")}>
                          <CalendarDays className="mr-2 h-4 w-4" />
                          {appointmentDate ? format(appointmentDate, "EEEE d MMMM yyyy", { locale: dateFnsCampo() }) : t("Seleziona data")}
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-auto p-0" align="start">
                        <Calendar
                          mode="single"
                          selected={appointmentDate}
                          onSelect={(d) => { setAppointmentDate(d); setDatePickerOpen(false); }}
                          locale={it}
                          className="p-3 pointer-events-auto"
                        />
                      </PopoverContent>
                    </Popover>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <Label htmlFor="start-time" className="text-xs">{t("Ora inizio *")}</Label>
                      <Input id="start-time" type="time" step={900} value={startTime} onChange={(e) => {
                        setStartTime(e.target.value);
                        if (e.target.value) {
                          const dur = selectedCalendar?.duration_minutes || 60;
                          setEndTime(addMinutesToTime(e.target.value, dur));
                        }
                      }} />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="end-time" className="text-xs">{t("Ora fine *")}</Label>
                      <Input id="end-time" type="time" step={900} value={endTime} onChange={(e) => setEndTime(e.target.value)} />
                    </div>
                  </div>
                  {timeError && (
                    <p className="text-xs font-medium text-destructive">{timeError}</p>
                  )}
                  {avvisoOccupato}
                </div>
              </div>

              {/* Right column */}
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label className="flex items-center gap-1.5">
                    <span className="inline-flex items-center justify-center h-4 w-4 rounded-full bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300">
                      <svg className="h-2.5 w-2.5" fill="currentColor" viewBox="0 0 20 20"><path d="M10 9a3 3 0 100-6 3 3 0 000 6zM6 8a4 4 0 118 0 4 4 0 01-8 0zM10 11a5 5 0 00-5 5 1 1 0 001 1h8a1 1 0 001-1 5 5 0 00-5-5z" /></svg>
                    </span>
                    {t("Cliente *")}
                    <span className="text-[10px] text-muted-foreground font-normal max-sm:hidden max-md:text-[11px]">{t("(contatto CRM)")}</span>
                  </Label>
                  <div>
                    {indizi.length > 0 && <div className="mb-1 flex flex-wrap items-center gap-1 text-xs">
                      {t("Cerca nel CRM con")}
                      {indizi.map(valore => <button key={valore} type="button" className="max-w-full truncate rounded border px-2 py-1 text-primary"
                        onClick={() => {setCercaContatto(valore);setContactPickerOpen(true);}}>{valore}</button>)}
                    </div>}
                    <Popover
                      open={contactPickerOpen}
                      onOpenChange={(aperto) => {
                        setContactPickerOpen(aperto);
                        if (!aperto) setCercaContatto("");
                      }}
                    >
                      <PopoverTrigger asChild>
                        <Button
                          type="button"
                          variant="outline"
                          role="combobox"
                          aria-label={t("Cliente (contatto CRM) *")}
                          aria-expanded={contactPickerOpen}
                          className={cn("w-full justify-between", !selectedContact && "text-muted-foreground")}
                        >
                          <span className="truncate">
                            {selectedContact
                              ? `${selectedContact.first_name} ${selectedContact.last_name || ""}${selectedContact.email ? ` (${selectedContact.email})` : ""}`
                              : t("Cerca e seleziona contatto...")}
                          </span>
                          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-[min(420px,calc(100vw-2rem))] p-0" align="start">
                        <Command shouldFilter={false}>
                          <CommandInput
                            value={cercaContatto}
                            onValueChange={setCercaContatto}
                            placeholder={t("Cerca per nome, telefono, email, città...")}
                          />
                          <CommandList>
                            <CommandEmpty>{cercandoContatti ? t("Cerco...") : t("Nessun contatto trovato.")}</CommandEmpty>
                            <CommandGroup>
                              {cercaContatto === cercaContattoRitardata && contattiTrovati.map((c) => (
                                <CommandItem
                                  key={c.id}
                                  value={c.id}
                                  onSelect={() => {
                                    setContactId(c.id);
                                    setContactPickerOpen(false);
                                    setCercaContatto("");
                                  }}
                                >
                                  <Check className={cn("mr-2 h-4 w-4", contactId === c.id ? "opacity-100" : "opacity-0")} />
                                  <span className="min-w-0 flex-1 truncate">
                                    {c.first_name} {c.last_name || ""}
                                    {(c.phone || c.email || c.city) && (
                                      <span className="ml-1 text-muted-foreground">({[c.phone, c.email, c.city].filter(Boolean).join(" · ")})</span>
                                    )}
                                  </span>
                                </CommandItem>
                              ))}
                            </CommandGroup>
                          </CommandList>
                        </Command>
                      </PopoverContent>
                    </Popover>
                  </div>
                  <p className="text-[10px] text-muted-foreground max-sm:hidden max-md:text-[11px]">
                    {t("Persona esterna per cui è l'appuntamento (prospect o cliente).")}
                  </p>
                </div>

                {selectedContact && (
                  <div className="rounded-lg border bg-muted/30 p-3 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="inline-flex items-center gap-1.5 text-sm font-semibold">
                          <Sparkles className="h-3.5 w-3.5 text-primary" />
                          {t("Contesto CRM")}
                        </p>
                        {/* Recapiti toccabili: dal campo si chiama o si scrive da qui (collaudo
                            23/11/2026: il numero era solo testo). */}
                        {selectedContact.phone || selectedContact.email ? (
                          <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                            {selectedContact.phone && <a className="font-medium text-primary underline-offset-2 hover:underline" href={`tel:${selectedContact.phone.replace(/[^\d+]/g, "")}`}>{t("Chiama {telefono}", { telefono: selectedContact.phone })}</a>}
                            {numeroWhatsApp(selectedContact.phone) && <a className="font-medium text-emerald-700 underline-offset-2 hover:underline" target="_blank" rel="noopener noreferrer" href={`https://wa.me/${numeroWhatsApp(selectedContact.phone)}`}>WhatsApp</a>}
                            {selectedContact.email && <a className="font-medium text-primary underline-offset-2 hover:underline" href={`mailto:${selectedContact.email}`}>Email</a>}
                          </p>
                        ) : <p className="text-xs text-muted-foreground">{t("Nessun recapito salvato")}</p>}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {(selectedContact.ai_score ?? selectedContact.lead_score ?? selectedContact.score) != null && (
                          <Badge variant="secondary" className="shrink-0">
                            {t("Score")} {selectedContact.ai_score ?? selectedContact.lead_score ?? selectedContact.score}
                          </Badge>
                        )}
                        {canViewMarketingContacts && contestoScheda !== "contatto" && (
                          <Button type="button" variant="outline" size="sm" className="h-7 gap-1" asChild>
                            <Link to={linkContatto(routePrefix, selectedContact.id)} onClick={() => onOpenChange(false)}>
                              <ExternalLink className="h-3.5 w-3.5" />
                              {t("Apri contatto")}
                            </Link>
                          </Button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs">
                      <div className="rounded-md bg-background px-2 py-1.5">
                        <span className="block text-muted-foreground">{t("Origine")}</span>
                        <span className="font-medium">{selectedContact.attr_source || selectedContact.source || t("Non indicata")}</span>
                      </div>
                      <div className="rounded-md bg-background px-2 py-1.5">
                        <span className="block text-muted-foreground">{t("Canale")}</span>
                        <span className="font-medium">{selectedContact.preferred_channel || selectedContact.attr_medium || t("Non indicato")}</span>
                      </div>
                    </div>

                    {selectedContact.attr_campaign && (
                      <p className="text-xs text-muted-foreground">
                        {t("Campagna:")} <span className="font-medium text-foreground">{selectedContact.attr_campaign}</span>
                      </p>
                    )}

                    {selectedContact.ai_predicted_value_eur != null && (
                      <p className="text-xs text-muted-foreground">
                        {t("Valore previsto:")} <span className="font-medium text-foreground">{formatEuro(selectedContact.ai_predicted_value_eur)}</span>
                      </p>
                    )}

                    {selectedContact.ai_next_action && (
                      <div className="rounded-md border border-primary/20 bg-primary/5 px-2 py-1.5 text-xs">
                        <span className="font-medium text-primary">{t("Prossima azione AI:")} </span>
                        {selectedContact.ai_next_action}
                      </div>
                    )}

                    {selectedOpportunity && (
                      <div className="rounded-md border bg-background px-2 py-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium truncate">{selectedOpportunity.name}</span>
                          <Badge variant="outline" className="shrink-0">{selectedOpportunity.status}</Badge>
                        </div>
                        <p className="mt-1 text-muted-foreground">
                          {selectedOpportunity.value_visible===false?t("Valore riservato"):formatEuro(selectedOpportunity.value)}
                          {selectedOpportunity.probability != null ? ` - ${selectedOpportunity.probability}% probabilita` : ""}
                        </p>
                        {selectedOpportunity.next_action && (
                          <p className="mt-1 text-muted-foreground">{t("Next: {next_action}", { next_action: String(selectedOpportunity.next_action ?? "") })}</p>
                        )}
                        {canViewMarketingOpportunities && contestoScheda !== "opportunita" && (
                          <Button type="button" variant="outline" size="sm" className="mt-2 h-7 gap-1" asChild>
                            <Link to={linkOpportunita(routePrefix, selectedOpportunity.id)} onClick={() => onOpenChange(false)}>
                              <ExternalLink className="h-3.5 w-3.5" />
                              {t("Apri opportunità")}
                            </Link>
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="rounded-lg border bg-muted/30 p-3 space-y-3">
                  <div className="flex items-start gap-2">
                    <Checkbox
                      id="mkt-create-follow-up"
                      checked={createFollowUp}
                      onCheckedChange={(checked) => setCreateFollowUp(Boolean(checked))}
                      className="mt-0.5"
                    />
                    <div className="min-w-0 flex-1">
                      <Label htmlFor="mkt-create-follow-up" className="flex items-center gap-1.5 text-sm font-semibold">
                        <ListChecks className="h-3.5 w-3.5 text-primary" />
                        {t("Crea task follow-up")}
                      </Label>
                      <p className="mt-0.5 text-xs text-muted-foreground max-sm:hidden">{t("Stato: {stato}. {descrizione}", { stato: t(selectedStatusMeta.label), descrizione: t(selectedStatusMeta.description) })}</p>
                    </div>
                  </div>

                  {createFollowUp && (
                    <div className="space-y-2">
                      <Input
                        value={followUpTitle}
                        onChange={(event) => setFollowUpTitle(event.target.value)}
                        placeholder={t("Titolo task follow-up")}
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <Input
                          type="date"
                          value={followUpDueDate}
                          onChange={(event) => setFollowUpDueDate(event.target.value)}
                        />
                        <Select value={followUpPriority} onValueChange={(value) => setFollowUpPriority(value as "bassa" | "normale" | "alta")}>
                          <SelectTrigger>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="bassa">{t("Bassa")}</SelectItem>
                            <SelectItem value="normale">{t("Normale")}</SelectItem>
                            <SelectItem value="alta">{t("Alta")}</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      {selectedOpportunity && (
                        <p className="text-[10px] text-muted-foreground max-md:text-[11px]">{t("La task sara collegata anche all'opportunita \"{name}\".", { name: String(selectedOpportunity.name ?? "") })}</p>
                      )}
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  {!showInternalNotes ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-xs gap-1 text-muted-foreground hover:text-foreground"
                      onClick={() => setShowInternalNotes(true)}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      {t("Aggiungi nota interna")}
                    </Button>
                  ) : (
                    <>
                      <Label htmlFor="mkt-internal-notes">{t("Note interne")}</Label>
                      <Textarea
                        id="mkt-internal-notes"
                        value={internalNotes}
                        onChange={(e) => setInternalNotes(e.target.value)}
                        placeholder={t("Visibile solo al team...")}
                        rows={4}
                      />
                    </>
                  )}
                </div>
              </div>
            </div>
          </TabsContent>

          {/* ── BLOCKED SLOT TAB ── */}
          <TabsContent value="blocked" className="mt-4">
            <p className="text-sm text-muted-foreground mb-4">
              {t("Vai in vacanza? Devi bloccare del tempo? Aggiungi qui un periodo di blocco per impedire la prenotazione di appuntamenti.")}
            </p>

            <div className="space-y-4 max-w-md">
              <div className="space-y-2">
                <Label>{t("Calendario *")}</Label>
                <Select value={calendarId} onValueChange={changeCalendar}>
                  <SelectTrigger aria-label={t("Calendario *")}><SelectValue placeholder={t("Seleziona calendario")} /></SelectTrigger>
                  <SelectContent>
                    {calendars.map((c) => (
                      <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-2">
                <Label htmlFor="blocked-title">{t("Titolo *")}</Label>
                <Input id="blocked-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("Es. Ferie, Pausa pranzo...")} />
              </div>

              <div className="rounded-lg border bg-muted/30 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <Label className="text-sm font-semibold">{t("Data e ora")}</Label>
                  <span className="text-xs text-muted-foreground max-sm:hidden">{t("Fuso orario: Europe/Rome")}</span>
                </div>

                <div className="space-y-2">
                  <Label>{t("Data *")}</Label>
                  <Popover open={datePickerOpen} onOpenChange={setDatePickerOpen}>
                    <PopoverTrigger asChild>
                      <Button variant="outline" className={cn("w-full justify-start text-left font-normal", !appointmentDate && "text-muted-foreground")}>
                        <CalendarDays className="mr-2 h-4 w-4" />
                        {appointmentDate ? format(appointmentDate, "EEEE d MMMM yyyy", { locale: dateFnsCampo() }) : t("Seleziona data")}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        selected={appointmentDate}
                        onSelect={(d) => { setAppointmentDate(d); setDatePickerOpen(false); }}
                        locale={it}
                        className="p-3 pointer-events-auto"
                      />
                    </PopoverContent>
                  </Popover>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="blocked-start" className="text-xs">{t("Ora inizio *")}</Label>
                    <Input id="blocked-start" type="time" step={900} value={startTime} onChange={(e) => {
                      setStartTime(e.target.value);
                      if (e.target.value) setEndTime(addMinutesToTime(e.target.value, 30));
                    }} />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="blocked-end" className="text-xs">{t("Ora fine *")}</Label>
                    <Input id="blocked-end" type="time" step={900} value={endTime} onChange={(e) => setEndTime(e.target.value)} />
                  </div>
                </div>
                {timeError && (
                  <p className="text-xs font-medium text-destructive">{timeError}</p>
                )}
                {avvisoOccupato}
              </div>
            </div>
          </TabsContent>
        </Tabs>
        </fieldset>

        <DialogFooter className="flex-col gap-3 sm:flex-row sm:items-center sm:gap-2 mt-4">
          <div className="flex flex-wrap items-center gap-2 sm:mr-auto">
            {isEditing && (
              <Button variant="destructive" onClick={() => setDeleteConfirmOpen(true)} disabled={saving || solaLettura} title={bloccoTitle} size="sm">
                <Trash2 className="h-4 w-4 mr-1" aria-hidden="true" />
                {/* «Disdici», non «Annulla»: accanto c'è già «Annulla» che chiude la finestra. */}
                {t("Disdici")}
              </Button>
            )}

            {!isBlocked && (
              <>
                <Label className="text-xs text-muted-foreground whitespace-nowrap">{t("Stato:")}</Label>
                <Select value={status} onValueChange={handleStatusSelect}>
                  <SelectTrigger aria-label={t("Stato appuntamento")} className="h-8 w-[170px] text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MARKETING_APPOINTMENT_STATUS_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        <Badge variant={option.variant} className="text-[10px] max-md:text-[11px]">
                          {t(option.label)}
                        </Badge>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </>
            )}
          </div>

          <div className="flex gap-2 max-sm:w-full">
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
              {t("Annulla")}
            </Button>
            <Button onClick={() => void handleSave()} disabled={saving || solaLettura || calendars.length === 0 || !!timeError} title={bloccoTitle} className="gap-2 max-sm:flex-1">
              {saving && <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />}
              {saving
                ? t("Salvataggio...")
                : appointment?.booking_pending_assignment
                  ? t("Conferma")
                : isEditing
                  ? t("Salva modifiche")
                  : isBlocked
                    ? t("Blocca tempo")
                    : t("Prenota appuntamento")}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>}

    {/* Delete confirmation dialog */}
    <AlertDialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitleComp>{t("Annulla appuntamento")}</AlertDialogTitleComp>
          <AlertDialogDesc>
            {t("L'appuntamento resta nello storico segnato come «annullato» e viene tolto dai calendari collegati (Google, Apple). Lo ritrovi nel filtro «Annullati».")}
          </AlertDialogDesc>
        </AlertDialogHeader>
        <AlertDialogFooter className="max-md:flex-col-reverse max-md:gap-2">
          <AlertDialogCancel disabled={saving} className="max-md:min-h-12 max-md:flex-none">{t("Torna indietro")}</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90 max-md:min-h-12 max-md:flex-none"
            onClick={handleDelete}
            disabled={saving}
          >
            {saving ? t("Annullamento...") : t("Annulla l'appuntamento")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </>
  );
}
