import { useViewPreference } from "@/hooks/useViewPreference";
import { useMarketingSelection } from "@/hooks/useMarketingSelection";
import { BordoFiltri } from "@/components/marketing/BordoFiltri";
import { FILTRI_PREDEFINITA, larghezzaFiltriValida } from "@/components/marketing/larghezzaFiltri";
import { AgendaRichiami } from "@/components/opportunities/AgendaRichiami";
import { calendarSummary } from "@/lib/marketing/calendarSummary";
import type { PropostaAppuntamentoMappa, TipoCandidato } from "@/components/calendar/mappa/servizio";
import type { TablesUpdate } from "@/integrations/supabase/types";
import { type CSSProperties, useState, useMemo, useCallback, useEffect, useRef, lazy, Suspense } from "react";
import { useGoogleCalendarSync } from "@/hooks/useGoogleCalendarSync";
import { useAppleCalendarSync } from "@/hooks/useAppleCalendarSync";
import { useOutlookCalendarSync } from "@/hooks/useOutlookCalendarSync";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import { ApiHealthBanner } from "@/components/marketing/ApiHealthBanner";
import { toast } from "sonner";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useIsAdminMarketing } from "@/hooks/useMarketingRoutePrefix";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  startOfWeek,
  addWeeks,
  subWeeks,
  addMonths,
  subMonths,
  addDays,
  startOfMonth,
  endOfMonth,
  endOfWeek,
  subDays,
  format,
  isSameDay,
  parseISO,
} from "date-fns";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Plus,
  ChevronLeft,
  ChevronRight,
  Settings,
  Calendar as CalendarIcon,
  CalendarPlus,
  List as ListIcon,
  Grid3x3,
  SlidersHorizontal,
  AlertCircle,
  Link2,
  Clock,
  Users,
  ChartColumn,
  RefreshCw,
  Loader2,
  Map as MapIcon,
  Maximize2, Minimize2, PanelRightOpen,
} from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { BOTTONE_NUOVO, BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { supabase } from "@/integrations/supabase/client";
import { commercialRpc } from "@/lib/commercial/api";
import { loadArchivedOrderIds, excludeArchivedOrders } from "@/lib/orders/archivedOrderScope";
import { useAuth } from "@/contexts/AuthContext";
import { queryKeys } from "@/lib/queryKeys";
import { usePermissions } from "@/hooks/usePermissions";
import { rollbackAppointmentTiming } from "@/lib/marketing/appointmentEdit";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import MarketingCalendarWeekView from "@/components/marketing/MarketingCalendarWeekView";
import MarketingCalendarDayView from "@/components/marketing/MarketingCalendarDayView";
import type { TravelLeg } from "@/types/marketingCalendar";
import { timeToMin, addMinutesToTimeStr, buildColorMapForCalendars } from "@/lib/marketingCalendarConstants";
import { getRoute, formatDurationText, formatDistanceText } from "@/lib/routing";
import { useCompanyBase } from "@/hooks/useCompanyBase";
import MarketingCalendarMonthView from "@/components/marketing/MarketingCalendarMonthView";
import BusySlotDetailsDialog, { type BusySlotDetail } from "@/components/marketing/BusySlotDetailsDialog";
import MarketingCalendarFilters from "@/components/marketing/MarketingCalendarFilters";
import MarketingAppointmentsList from "@/components/marketing/MarketingAppointmentsList";
import MarketingAppointmentDialog, { type MarketingAppointmentData } from "@/components/marketing/MarketingAppointmentDialog";

import { appuntamentiMappa } from "@/components/calendar/mappa/dati";
import { useDataMappaCalendario, useMappaCalendario } from "@/components/calendar/mappa/useMappaCalendario";

import { preparaSfondoMappa } from "@/components/calendar/mappa/caricaSfondo";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";
const MappaOperativa = lazy(() => import("@/components/calendar/mappa/MappaOperativa"));
const AgendaCommerciale = lazy(() => import("@/components/marketing/AgendaCommerciale"));
type TabKey = "calendar" | "list" | "map" | "team" | "stats";
type CalendarView = "day" | "week" | "month";
const CAMPI_MAPPA = "id,title,appointment_date,appointment_time,appointment_end_time,appointment_type,status,calendar_id,assigned_to,contact_id,is_blocked_slot,meeting_provider,meeting_url,cancelled_at,lat,lng,formatted_address,place_id,address_line,address_city,address_country,address_postal_code,address_province";

export default function MarketingCalendar() {
  const tr = useT();
  const navigate = useNavigate();
  const isAdminContext = useIsAdminMarketing();
  const { effectiveCompany, user, viewAsUserId } = useAuth();
  const companyId = effectiveCompany?.id;
  const queryClient = useQueryClient();
  const permissions = usePermissions();
  const googleSync = useGoogleCalendarSync();
  const appleSync = useAppleCalendarSync();
  const outlookSync = useOutlookCalendarSync();
  const { isAppleConnected } = appleSync;
  const { isOutlookConnected } = outlookSync;
  const canViewSettings = isAdminContext || permissions.isAdmin || permissions.canViewSettingsCustomization;
  const canManageSettings = canViewSettings && !permissions.solaLettura &&
    (isAdminContext || permissions.isAdmin || permissions.canEditSettingsCustomization);
  const calendarSettingsPath = isAdminContext
    ? "/admin/impostazioni/calendari"
    : "/azienda/impostazioni/calendari";

  // Fetch Google busy slots for marketing calendar overlay.
  // 2026-05-26: enabled allargato a `hasGoogleConnection` (era isGoogleConnected
  // che richiedeva anche primary_calendar_id != null). Adesso il sync function
  // setta automaticamente "primary" come default, ma se la query partiva prima
  // del sync iniziale, restava disabilitata fino a hard refresh.
  const { data: googleBusySlots = [], error: googleBusyError, refetch: refetchGoogleBusySlots } = useQuery({
    queryKey: ["gcal-busy-slots", companyId, permissions.onlyAssigned, user?.id],
    queryFn: async () => {
      if (!companyId) return [];
      let q = supabase
        .from("google_calendar_busy_slots")
        .select("id, start_at, end_at, summary, is_all_day, user_id, google_calendar_id, google_event_id")
        .eq("company_id", companyId);
      // Ruolo ristretto (es. commerciale, only_assigned): vede SOLO il proprio
      // calendario Google. I ruoli con accesso pieno (admin / call center) vedono tutto.
      if (permissions.onlyAssigned && user?.id) q = q.eq("user_id", user.id);
      const { data, error } = await q;
      if (error) throw error;
      return data || [];
    },
    enabled: !!companyId && (googleSync.hasGoogleConnection || googleSync.hasAnyCompanyGoogleConnection),
    staleTime: 2 * 60 * 1000,
  });

  // Gli appuntamenti CRM esportati su Google tornano indietro come "busy slot"
  // (webhook Google → google_calendar_busy_slots). Senza questo, ogni
  // appuntamento compariva DUE volte nel calendario: una come appuntamento e
  // una come impegno Google. Qui gli id degli eventi Google che sono un nostro
  // appuntamento, per non ridisegnarli come impegno esterno.
  const { data: crmGoogleEventIds = [] } = useQuery({
    queryKey: ["gcal-crm-event-ids", companyId, user?.id, permissions.onlyAssigned],
    queryFn: async () => {
      if (!companyId) return [];
      const { data, error } = await supabase
        .from("google_calendar_event_map")
        .select("google_event_id,appointment_id")
        .eq("company_id", companyId);
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!companyId && (googleSync.hasGoogleConnection || googleSync.hasAnyCompanyGoogleConnection),
    staleTime: 2 * 60 * 1000,
  });

  // Fetch Apple Calendar busy slots for marketing calendar overlay
  const { data: appleBusySlots = [], error: appleBusyError, refetch: refetchAppleBusySlots } = useQuery({
    queryKey: ["apple-busy-slots", companyId, permissions.onlyAssigned, user?.id],
    queryFn: async () => {
      if (!companyId) return [];
      let q = supabase
        .from("apple_calendar_busy_slots")
        .select("id, start_at, end_at, summary, is_all_day, user_id, caldav_calendar_url")
        .eq("company_id", companyId);
      // Ruolo ristretto: solo il proprio calendario Apple (vedi nota busy Google).
      if (permissions.onlyAssigned && user?.id) q = q.eq("user_id", user.id);
      const { data, error } = await q;
      if (error) throw error;
      return (data || []).map((s: any) => ({
        ...s,
        google_calendar_id: s.caldav_calendar_url,
        provider: "apple",
      }));
    },
    enabled: !!companyId && isAppleConnected,
    staleTime: 2 * 60 * 1000,
  });

  // Outlook (Microsoft 365): la sync scrive in outlook_calendar_busy_slots, ma
  // fino al 2026-09-08 li leggeva solo la prenotazione pubblica — nel
  // calendario interno gli impegni Outlook non comparivano.
  const { data: outlookBusySlots = [], error: outlookBusyError, refetch: refetchOutlookBusySlots } = useQuery({
    queryKey: ["outlook-busy-slots", companyId, permissions.onlyAssigned, user?.id],
    queryFn: async () => {
      if (!companyId) return [];
      let q = supabase
        .from("outlook_calendar_busy_slots")
        .select("id, start_at, end_at, summary, is_all_day, user_id, outlook_event_id")
        .eq("company_id", companyId);
      if (permissions.onlyAssigned && user?.id) q = q.eq("user_id", user.id);
      const { data, error } = await q;
      if (error) throw error;
      return (data || []).map((s: { id: string; start_at: string; end_at: string; summary: string | null; is_all_day: boolean; user_id: string; outlook_event_id: string | null }) => ({
        ...s,
        google_calendar_id: s.outlook_event_id,
        provider: "outlook" as const,
      }));
    },
    enabled: !!companyId && isOutlookConnected,
    staleTime: 2 * 60 * 1000,
  });

  const [searchParams] = useSearchParams();
  const [wide, setWide] = useState(false);
  const [hideFilters, setHideFilters] = useViewPreference<boolean>("calendar.hideFilters", false);
  const [larghezzaFiltri, setLarghezzaFiltri] = useViewPreference<number>("calendar.filtersWidth", FILTRI_PREDEFINITA, larghezzaFiltriValida);
  useEffect(() => {
    if (!wide) return;
    const escape = (e: KeyboardEvent) => { if (e.key === "Escape") setWide(false); };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [wide]);
  const [activeTab, setActiveTab] = useViewPreference<TabKey>("calendar.tab", "calendar", ["calendar","list","map","team","stats"], searchParams.get("mappa") === "giorno" ? "map" : undefined);
  // 2026-05-27: ripristinato lo switcher Day/Week/Month dopo bug in cui mancava
  // il setter — la vista era hardcoded "month" e i tasti non facevano nulla.
  // Da telefono si apre sul giorno: il commerciale cerca gli appuntamenti di oggi, che sotto
  // la griglia del mese finivano fuori schermo (collaudo 23/11/2026). Da computer il mese.
  const [calendarView, setCalendarView] = useViewPreference<CalendarView>("calendar.period",
    typeof window !== "undefined" && window.matchMedia?.("(max-width: 767px)").matches ? "day" : "month", ["day","week","month"]);
  const [currentDate, setCurrentDate] = useDataMappaCalendario(companyId, user?.id, "vendite");
  const statoMappa = useMappaCalendario(companyId, user?.id, permissions.onlyAssigned ? "vendite:personale" : "vendite:team");
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingAppointment, setEditingAppointment] = useState<MarketingAppointmentData | null>(null);
  const [propostaMappa, setPropostaMappa] = useState<PropostaAppuntamentoMappa>();
  const [defaultDate, setDefaultDate] = useState<string | undefined>();
  const [defaultTime, setDefaultTime] = useState<string | undefined>();
  const [syncingExternal, setSyncingExternal] = useState(false);
  // Dettaglio evento esterno (busy slot Google/Apple) aperto al click.
  const [busySlotDetail, setBusySlotDetail] = useState<BusySlotDetail | null>(null);

  // Filter state

  const weekStart = useMemo(
    () => startOfWeek(currentDate, { weekStartsOn: 1 }),
    [currentDate]
  );

  // Le condivisioni esplicite del calendario si aggiungono ai propri appuntamenti.
  // La RPC controlla sia il permesso sia il modulo dei calendari riservati.
  const { data: sharedCalendarIds = [] } = useQuery({
    queryKey: ["marketing-shared-calendar-ids", companyId, user?.id],
    queryFn: async () => {
      if (!companyId) return [] as string[];
      return await commercialRpc<string[]>("marketing_shared_calendar_ids", { p_company_id: companyId });
    },
    enabled: !!companyId && !!user?.id && permissions.onlyAssigned,
    staleTime: 60 * 1000,
  });

  // Fetch calendars
  const { data: calendars = [], isLoading: loadingCalendars, error: calendarsError, refetch: refetchCalendars } = useQuery({
    queryKey: ["marketing-calendars", companyId, permissions.onlyAssigned, user?.id, sharedCalendarIds],
    queryFn: async () => {
      if (!companyId) return [];
      let q = supabase
        .from("marketing_calendars")
        .select("id, name, owner_id, calendar_type, is_active, base_lat, base_lng, base_place_id, base_formatted_address, duration_minutes, default_meeting_provider, default_meeting_enabled, color, link_videochiamata")
        .eq("company_id", companyId)
        .eq("is_active", true);
      // Ruolo ristretto (only_assigned): nel filtro vede solo i calendari di cui
      // è owner. (I suoi appuntamenti restano comunque visibili: per i ristretti
      // il sotto-filtro calendario è bypassato — vedi filteredAppointments.)
      if (permissions.onlyAssigned && user?.id) {
        q = sharedCalendarIds.length
          ? q.or(`owner_id.eq.${user.id},id.in.(${sharedCalendarIds.join(",")})`)
          : q.eq("owner_id", user.id);
      }
      const { data, error } = await q.order("name");
      if (error) throw error;
      return data || [];
    },
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
  const hasCalendars = calendars.length > 0;

  // Fetch assignable users — FIX: scope "sales" per mostrare SOLO ruoli
  // commerciali nel calendario CRM (admin, salesperson, call_center).
  // Esclude operai/dipendenti generici e tutti gli esterni.
  const { data: rawStaffUsers = [] } = useCompanyStaffUsers(companyId, "sales");
  const users = useMemo(
    () =>
      // Ruolo ristretto (only_assigned): nel filtro vede SOLO sé stesso, coerente
      // col fatto che vede solo i propri appuntamenti e il proprio calendario.
      // I ruoli con accesso pieno (admin / call center) vedono tutti.
      rawStaffUsers
        .filter((u) => !permissions.onlyAssigned || u.id === user?.id)
        .map((u) => ({
          id: u.id,
          first_name: u.first_name ?? "",
          last_name: u.last_name ?? "",
        })),
    [rawStaffUsers, permissions.onlyAssigned, user?.id]
  );

  // Mappa colore per calendario: rispetta il colore scelto dall'utente
  // (marketing_calendars.color), con fallback automatico per indice.
  const calendarColorMap = useMemo(
    () => buildColorMapForCalendars(calendars.map((c) => ({ id: c.id, color: (c as { color?: string | null }).color }))),
    [calendars],
  );

  // Click su un evento esterno (busy slot Google/Apple): apre il dettaglio,
  // risolvendo il nome del proprietario del calendario per mostrarlo nella dialog.
  const handleClickBusySlot = useCallback(
    (slot: { id: string; start_at: string; end_at: string; summary: string | null; is_all_day: boolean; provider?: "google" | "apple" | "outlook"; user_id?: string }) => {
      const owner = rawStaffUsers.find((u) => u.id === slot.user_id);
      const ownerName = owner ? `${owner.first_name ?? ""} ${owner.last_name ?? ""}`.trim() : null;
      setBusySlotDetail({
        id: slot.id,
        start_at: slot.start_at,
        end_at: slot.end_at,
        summary: slot.summary,
        is_all_day: slot.is_all_day,
        provider: slot.provider,
        ownerName: ownerName || null,
      });
    },
    [rawStaffUsers]
  );

  const scope = companyId && user?.id
    ? JSON.stringify(["agenda-auto-v1", companyId, user.id, permissions.onlyAssigned, viewAsUserId])
    : null;
  const [selectedCalendarIds, setSelectedCalendarIds] = useMarketingSelection(scope && scope + ":calendars", calendars);
  const [selectedUserIds, setSelectedUserIds] = useMarketingSelection(scope && scope + ":users", users);

  // 2026-05-26: Realtime bidirezionale.
  //
  // Quando il webhook Google notifica un cambiamento (evento creato/modificato/
  // cancellato su Google Calendar), la edge function `google-calendar-webhook`
  // aggiorna la tabella `google_calendar_busy_slots`. Con questo listener
  // Supabase Realtime invalidiamo la cache UI in tempo reale → l'utente vede
  // gli eventi Google senza ricaricare la pagina.
  //
  // Stesso pattern per `appointments`: se un collega crea un appuntamento da
  // un altro device, lo vediamo apparire istantaneamente.
  useEffect(() => {
    if (!companyId) return;
    const channel = supabase
      .channel(`marketing-calendar-realtime-${companyId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "google_calendar_busy_slots",
          filter: `company_id=eq.${companyId}`,
        },
        () => {
          // Debounce naturale via React Query: invalidate accoda la refetch
          void queryClient.invalidateQueries({ queryKey: ["gcal-busy-slots", companyId] });
        },
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "apple_calendar_busy_slots",
          filter: `company_id=eq.${companyId}`,
        },
        () => {
          void queryClient.invalidateQueries({ queryKey: ["apple-busy-slots", companyId] });
        },
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          // outlook_calendar_busy_slots e' una VISTA su questa tabella: si
          // ascolta la tabella (migrazione 20280911110002) e si rilegge la vista.
          table: "outlook_calendar_events",
          filter: `company_id=eq.${companyId}`,
        },
        () => {
          void queryClient.invalidateQueries({ queryKey: ["outlook-busy-slots", companyId] });
        },
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "appointments",
          filter: `company_id=eq.${companyId}`,
        },
        () => {
          void queryClient.invalidateQueries({ queryKey: ["marketing-appointments", companyId] });
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [companyId, queryClient]);

  // Compute date range for query based on view
  const dateRange = useMemo(() => {
    if (activeTab === "stats") return {
      start: format(startOfMonth(currentDate), "yyyy-MM-dd"),
      end: format(endOfMonth(currentDate), "yyyy-MM-dd"),
    };
    if (activeTab === "list") {
      // For list view, fetch a wide range (1 year back + 1 year ahead)
      const start = format(subMonths(currentDate, 12), "yyyy-MM-dd");
      const end = format(addMonths(currentDate, 12), "yyyy-MM-dd");
      return { start, end };
    }
    if (activeTab === "map" || activeTab === "team" || calendarView === "day") {
      const start = format(weekStart, "yyyy-MM-dd");
      const end = format(addDays(weekStart, 6), "yyyy-MM-dd");
      return { start, end };
    }
    if (calendarView === "week") {
      const start = format(subWeeks(weekStart, 1), "yyyy-MM-dd");
      const end = format(addWeeks(weekStart, 2), "yyyy-MM-dd");
      return { start, end };
    }
    // month
    const monthStart = startOfMonth(currentDate);
    const monthEnd = endOfMonth(currentDate);
    const start = format(startOfWeek(monthStart, { weekStartsOn: 1 }), "yyyy-MM-dd");
    const end = format(endOfWeek(monthEnd, { weekStartsOn: 1 }), "yyyy-MM-dd");
    return { start, end };
  }, [activeTab, calendarView, currentDate, weekStart]);

  // 2026-05-27: toggle "Mostra anche lavori operativi" — per il caso
  // single-titolare che fa vendite + pose, vuole vedere tutto in un
  // unico calendario. Persistito in localStorage per coerenza UX.
  const [preferenzaOperativi, setShowOperativi] = useState<boolean>(() => {
    try { return localStorage.getItem("mkt-cal-show-operativi") === "1"; } catch { return false; }
  });
  useEffect(() => {
    try { localStorage.setItem("mkt-cal-show-operativi", preferenzaOperativi ? "1" : "0"); } catch {/* ignore */}
  }, [preferenzaOperativi]);
  // I lavori operativi (pose, cantieri) sono il Calendario Lavori: chi non ha
  // quel permesso non li vede nemmeno da qui (25/09/2026: il venditore, di
  // serie, vede solo marketing e vendite).
  const puoVedereOperativi = permissions.isAdmin || permissions.canViewCalendar;
  const showOperativi = preferenzaOperativi && puoVedereOperativi;

  // Fetch appointments with date range filter
  const { data: rawAppointments = [], isLoading: appuntamentiInCaricamento, error: appointmentsError, refetch: refetchAppointments } = useQuery({
    queryKey: ["marketing-appointments", companyId, dateRange.start, dateRange.end, permissions.onlyAssigned, user?.id, showOperativi, activeTab === "map", sharedCalendarIds],
    queryFn: async () => {
      if (!companyId) return [];
      const archivedIds = await loadArchivedOrderIds(companyId);
      const source = supabase.from("appointments");
      let query = (activeTab === "map" ? source.select(CAMPI_MAPPA) : source.select("*"))
        .eq("company_id", companyId)
        .gte("appointment_date", dateRange.start)
        .lte("appointment_date", dateRange.end)
        .order("appointment_date", { ascending: true }).order("appointment_time").order("id");
      // Quando "showOperativi" è OFF, restringi ai soli appointment
      // legati a un calendario marketing (calendar_id NOT NULL).
      // Quando è ON, mostra TUTTO: marketing + operativi (legati a un
      // ordine o stand-alone).
      if (!showOperativi) {
        query = query.not("calendar_id", "is", null);
      }
      // Permission enforcement: restrict to assigned appointments only
      if (permissions.onlyAssigned && user?.id) {
        query = sharedCalendarIds.length
          ? query.or(`assigned_to.eq.${user.id},calendar_id.in.(${sharedCalendarIds.join(",")})`)
          : query.eq("assigned_to", user.id);
      }
      query = excludeArchivedOrders(query, archivedIds, "order_id");
      // PostgREST limita le righe per richiesta. Un elenco di due anni può
      // altrimenti terminare prima di arrivare alla data odierna.
      const rows: Array<{id:string;appointment_date: string; contact_id: string | null}> = [];
      for (let offset = 0; ; offset += 500) {
        const { data, error } = await query.range(offset, offset + 499);
        if (error) throw error;
        rows.push(...(data ?? []));
        if (!data || data.length < 500) break;
      }
      return rows;
    },
    // Quando si passa alla mappa, riusa subito l’agenda già letta con lo stesso perimetro.
    // La query leggera del giorno si aggiorna in parallelo.
    placeholderData: (precedenti, queryPrecedente) => {
      if (activeTab !== "map" || !precedenti || !queryPrecedente) return undefined;
      const [, azienda, da, a, assegnati, utente, operativi, , precedentiCondivisi] = queryPrecedente.queryKey;
      if (azienda !== companyId || utente !== user?.id || assegnati !== permissions.onlyAssigned || operativi !== showOperativi ||
          JSON.stringify(precedentiCondivisi) !== JSON.stringify(sharedCalendarIds) ||
          typeof da !== "string" || typeof a !== "string" || da > dateRange.start || a < dateRange.end) return undefined;
      return precedenti.filter(r => r.appointment_date >= dateRange.start && r.appointment_date <= dateRange.end);
    },
    enabled: !!companyId,
    staleTime: 2 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
  });

  const busySlots = useMemo(
    () => {
      const visible = new Set(rawAppointments.map((a) => a.id));
      const idsCrm = new Set(crmGoogleEventIds.filter(m=>m.appointment_id && visible.has(m.appointment_id)).map(m=>m.google_event_id));
      // Un impegno Google che è già un nostro appuntamento non va ridisegnato
      // come "occupato" (sarebbe un doppione all'ora sbagliata).
      const googleFiltrati = googleBusySlots.filter(
        (s: any) => !s.google_event_id || !idsCrm.has(s.google_event_id),
      );
      return [...googleFiltrati, ...appleBusySlots, ...outlookBusySlots];
    },
    [googleBusySlots, appleBusySlots, outlookBusySlots, crmGoogleEventIds, rawAppointments],
  );

  // Extract unique contact IDs from loaded appointments
  const contactIds = useMemo(() => {
    const ids = rawAppointments
      .map(a => a.contact_id)
      .filter((id: string | null): id is string => !!id);
    return [...new Set(ids)];
  }, [rawAppointments]);

  // Fetch only referenced contacts for enrichment
  const { data: contacts = [], error: contactsError } = useQuery({
    queryKey: ["marketing-contacts-lookup", companyId, contactIds],
    queryFn: async () => {
      if (!companyId || contactIds.length === 0) return [];
      const contacts = [];
      for (let i = 0; i < contactIds.length; i += 100) {
        const { data, error } = await supabase.from("marketing_contacts")
          .select("id, first_name, last_name").eq("company_id", companyId)
          .in("id", contactIds.slice(i, i + 100));
        if (error) throw error;
        contacts.push(...(data ?? []));
      }
      return contacts;
    },
    enabled: !!companyId && contactIds.length > 0,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });

  // Pre-build lookup maps — performance O(n) invece di O(n*m)
  const userMap = useMemo(
    () => new Map(users.map((u) => [u.id, u])),
    [users]
  );
  const contactMap = useMemo(
    () => new Map(contacts.map((c) => [c.id, c])),
    [contacts]
  );
  const calendarMap = useMemo(
    () => new Map(calendars.map((c) => [c.id, c])),
    [calendars]
  );

  // L’origine viene dalla prima importazione, anche se il venditore non è il titolare Google.
  const { data: importedIds, isError: originError } = useQuery({
    queryKey: ["calendar-origins",companyId,user?.id,rawAppointments.map(a=>a.id)],
    enabled: activeTab==="list" && !!companyId && rawAppointments.length>0,
    queryFn: async () => {
      const ids:string[]=[];
      for(let offset=0;offset<rawAppointments.length;offset+=150){
        const {data,error}=await supabase.from("calendar_google_origins").select("appointment_id")
          .eq("company_id",companyId!).in("appointment_id",rawAppointments.slice(offset,offset+150).map(a=>a.id));
        if(error) throw error;
        ids.push(...data.map(row=>row.appointment_id));
      }
      return ids;
    },
    retry:1,
  });

  // Enrich with names
  const appointments = useMemo(() => {
    const google = importedIds && !originError ? new Set(importedIds) : null;
    return rawAppointments.map((a: any) => {
      const u = a.assigned_to ? userMap.get(a.assigned_to) : null;
      const contact = a.contact_id ? contactMap.get(a.contact_id) : null;
      return {
        ...a,
        calendarOrigin: google ? (google.has(a.id) ? "google" : "crm") : undefined,
        calendar_name: calendarMap.get(a.calendar_id)?.name || null,
        assigned_name: u ? `${u.first_name ?? ""} ${u.last_name ?? ""}`.trim() : null,
        contact_name: contact
          ? `${contact.first_name ?? ""} ${contact.last_name ?? ""}`.trim()
          : null,
      };
    });
  }, [rawAppointments, calendarMap, userMap, contactMap, importedIds, originError]);

  // Filtered
  // 2026-05-27: quando showOperativi è ON, lasciamo passare anche gli
  // appointment senza calendar_id (operativi legati a ordini). Il filtro
  // calendari resta attivo per quelli con calendar_id (commerciali).
  const filteredAppointments = useMemo(() => {
    const allUsersSelected = users.length === 0 || selectedUserIds.length >= users.length;
    return appointments.filter((a: any) => {
      if (!a.calendar_id) {
        // Senza calendar_id = operativo. Mostralo solo se toggle ON.
        if (!showOperativi) return false;
      } else if (!permissions.onlyAssigned) {
        // Il sotto-filtro per calendario si applica solo ai ruoli pieni. Un ruolo
        // ristretto vede comunque tutti i SUOI appuntamenti (già filtrati a
        // assigned_to=self), anche se sono in un calendario condiviso non suo.
        if (calendars.length > 0 && selectedCalendarIds.length === 0) return false;
        if (selectedCalendarIds.length > 0 && !selectedCalendarIds.includes(a.calendar_id))
          return false;
      }
      if (users.length > 0 && selectedUserIds.length === 0) return false;
      if (!allUsersSelected && selectedUserIds.length > 0) {
        if (!a.assigned_to) return false;
        if (!selectedUserIds.includes(a.assigned_to)) return false;
      }
      return true;
    });
  }, [appointments, calendars.length, selectedCalendarIds, selectedUserIds, users.length, showOperativi, permissions.onlyAssigned]);

  // Gli slot Google/Apple (overlay calendario) devono rispettare il filtro
  // UTENTI come gli appuntamenti: ogni slot ha un user_id (il proprietario del
  // calendario Google). Prima venivano passati grezzi → deselezionando un utente
  // i suoi appuntamenti Google restavano visibili. (Il filtro "Calendari" è per i
  // calendari marketing interni, non per quelli Google, quindi non si applica qui.)
  const filteredBusySlots = useMemo(() => {
    const allUsersSelected = users.length === 0 || selectedUserIds.length >= users.length;
    if (users.length > 0 && selectedUserIds.length === 0) return [];
    if (allUsersSelected) return busySlots;
    return busySlots.filter((s: any) => s.user_id && selectedUserIds.includes(s.user_id));
  }, [busySlots, selectedUserIds, users.length]);

  const calendarLoadError = calendarsError || appointmentsError || contactsError || googleBusyError || appleBusyError || outlookBusyError;
  const calendarLoadErrorMessage =
    calendarLoadError instanceof Error
      ? calendarLoadError.message
      : calendarLoadError
        ? "Errore nel caricamento dei dati calendario"
        : null;

  // Compute slot duration from selected calendars.
  // 2026-05-27 (UX request): se nessuna durata è definita dai calendari attivi
  // il fallback è ora 15 min (prima 30) — uniforma con la WeekView operativa
  // e permette di fissare appuntamenti precisi (es. 14:15, 14:45).
  const slotDurationMinutes = useMemo(() => {
    const selected = calendars.filter((c) => selectedCalendarIds.includes(c.id));
    const durations = selected
      .map((c) => (c as any).duration_minutes as number | null)
      .filter((d): d is number => d != null && d > 0);
    if (durations.length === 0) return 15;
    return Math.min(...durations);
  }, [calendars, selectedCalendarIds]);

  // Get base waypoint from selected calendar; fallback: sede operativa azienda
  const companyBase = useCompanyBase();
  const baseCalendarWaypoint = useMemo(() => {
    if (selectedCalendarIds.length === 1) {
      const cal = calendars.find((c: any) => c.id === selectedCalendarIds[0]);
      if (cal && (cal as any).base_lat && (cal as any).base_lng) {
        return { lat: (cal as any).base_lat, lng: (cal as any).base_lng };
      }
    }
    return companyBase;
  }, [selectedCalendarIds, calendars, companyBase]);

  // ── Helper: get appointments with coords for a specific date ──
  const getApptsWithCoordsForDate = useCallback((targetDate: Date) => {
    return filteredAppointments
      .filter(
        (a: any) =>
          isSameDay(parseISO(a.appointment_date), targetDate) &&
          a.lat != null &&
          a.lng != null &&
          !a.is_blocked_slot && a.status !== "annullato" && !a.meeting_url
      )
      .sort((a: any, b: any) => (a.appointment_time || "09:00").localeCompare(b.appointment_time || "09:00"));
  }, [filteredAppointments]);

  // ── Compute travel legs for a given date ──
  // 2026-06-11: passato da maps-proxy (Google Directions — chiave mai
  // configurata, tornava sempre []) a getRoute() → HERE con traffico reale
  // e fallback OSRM. I legs HERE sono per-tratta nello stesso ordine.
  const computeTravelLegsForDate = useCallback(async (aptsWithCoords: any[]): Promise<TravelLeg[]> => {
    const waypoints: { lat: number; lng: number }[] = [];
    if (baseCalendarWaypoint) waypoints.push(baseCalendarWaypoint);
    waypoints.push(...aptsWithCoords.map((a: any) => ({ lat: a.lat, lng: a.lng })));
    if (waypoints.length < 2) return [];
    try {
      const route = await getRoute(waypoints);
      if (!route?.legs?.length) return [];
      const offset = baseCalendarWaypoint ? 1 : 0;
      return route.legs.map((leg, i: number) => {
        const fromIdx = i - offset;
        const toIdx = i - offset + 1;
        if (fromIdx < -1 || toIdx >= aptsWithCoords.length) return null;
        const fromApt = fromIdx >= 0 ? aptsWithCoords[fromIdx] as any : null;
        const toApt = aptsWithCoords[toIdx] as any;
        if (!toApt) return null;
        const fromEnd = fromApt ? (fromApt.appointment_end_time?.slice(0, 5) || addMinutesToTimeStr(fromApt.appointment_time?.slice(0, 5) || "09:00", 60)) : "08:00";
        const travelMin = Math.ceil(leg.durationSec / 60);
        const arrivalMin = timeToMin(fromEnd) + travelMin;
        const toStart = timeToMin(toApt.appointment_time?.slice(0, 5) || "09:00");
        const isLate = arrivalMin > toStart;
        const delayMinutes = isLate ? arrivalMin - toStart : 0;
        return {
          duration_s: Math.round(leg.durationSec),
          distance_m: Math.round(leg.distanceMeters),
          duration_text: formatDurationText(leg.durationSec),
          distance_text: formatDistanceText(leg.distanceMeters),
          fromId: fromApt?.id || "base",
          toId: toApt.id,
          isLate,
          delayMinutes,
        } as TravelLeg;
      }).filter(Boolean) as TravelLeg[];
    } catch {
      return [];
    }
  }, [baseCalendarWaypoint]);

  // ── Day view travel legs ──
  const dayAppointmentsWithCoords = useMemo(() => {
    if (calendarView !== "day") return [];
    return getApptsWithCoordsForDate(currentDate);
  }, [calendarView, currentDate, getApptsWithCoordsForDate]);

  // 2026-05-27 (perf fix 3): queryKey stabilizzata.
  // Prima `dayAppointmentsWithCoords.map(a => a.id).join(",")` veniva ricalcolata
  // ad ogni render con potenziale ordine diverso → cache miss continui → raffica
  // di chiamate al geocoding/directions API esterno. Ora memoizziamo l'id-string
  // ordinata in `useMemo` così la query key è veramente stabile tra render.
  const dayTravelKey = useMemo(
    () => dayAppointmentsWithCoords.map((a: any) => a.id).sort().join(","),
    [dayAppointmentsWithCoords]
  );

  const { data: travelLegs = [] } = useQuery({
    queryKey: ["travel-legs-day", baseCalendarWaypoint?.lat, dayTravelKey],
    queryFn: () => computeTravelLegsForDate(dayAppointmentsWithCoords),
    enabled: activeTab === "calendar" && calendarView === "day" && (dayAppointmentsWithCoords.length >= 2 || (dayAppointmentsWithCoords.length >= 1 && !!baseCalendarWaypoint)),
    staleTime: 5 * 60 * 1000,
  });

  // ── Week view travel legs ──
  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)),
    [weekStart]
  );

  const weekDaysWithAppts = useMemo(() => {
    if (calendarView !== "week") return [];
    return weekDays
      .map((day) => ({
        dateKey: format(day, "yyyy-MM-dd"),
        aptsWithCoords: getApptsWithCoordsForDate(day),
      }))
      .filter((d) => d.aptsWithCoords.length >= 2 || (d.aptsWithCoords.length >= 1 && !!baseCalendarWaypoint));
  }, [calendarView, weekDays, getApptsWithCoordsForDate, baseCalendarWaypoint]);

  // 2026-05-27 (perf): stesso pattern del dayTravelKey — ordina gli id per
  // garantire stabilità della string anche se l'ordine degli appuntamenti
  // dentro `aptsWithCoords` oscilla tra render (refetch / re-enrichment).
  const weekTravelQueryKey = useMemo(() => {
    return weekDaysWithAppts
      .map((d) => `${d.dateKey}:${d.aptsWithCoords.map((a: any) => a.id).sort().join(",")}`)
      .join("|");
  }, [weekDaysWithAppts]);

  const { data: weekTravelLegs = {} } = useQuery({
    queryKey: ["travel-legs-week", baseCalendarWaypoint?.lat, weekTravelQueryKey],
    queryFn: async (): Promise<Record<string, TravelLeg[]>> => {
      const result: Record<string, TravelLeg[]> = {};
      const entries = await Promise.all(
        weekDaysWithAppts.map(async ({ dateKey, aptsWithCoords }) => ({
          dateKey,
          legs: await computeTravelLegsForDate(aptsWithCoords),
        }))
      );
      entries.forEach(({ dateKey, legs }) => { result[dateKey] = legs; });
      return result;
    },
    enabled: activeTab === "calendar" && calendarView === "week" && weekDaysWithAppts.length > 0,
    staleTime: 5 * 60 * 1000,
  });

  const handleToggleCalendar = useCallback((id: string) => {
    setSelectedCalendarIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }, [setSelectedCalendarIds]);

  const handleToggleUser = useCallback((id: string) => {
    setSelectedUserIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }, [setSelectedUserIds]);

  const goToday = () => setCurrentDate(new Date());
  const goPrev = () => {
    if (calendarView === "day") setCurrentDate((d) => subDays(d, 1));
    else if (calendarView === "week") setCurrentDate((d) => subWeeks(d, 1));
    else setCurrentDate((d) => subMonths(d, 1));
  };
  const goNext = () => {
    if (calendarView === "day") setCurrentDate((d) => addDays(d, 1));
    else if (calendarView === "week") setCurrentDate((d) => addWeeks(d, 1));
    else setCurrentDate((d) => addMonths(d, 1));
  };

  const handleDateSelect = (date: Date | undefined) => {
    if (date) {
      setCurrentDate(date);
      setDatePickerOpen(false);
    }
  };

  const dateLabel = useMemo(() => {
    if (calendarView === "day") return format(currentDate, "d MMMM yyyy", { locale: dateFnsCampo() });
    if (calendarView === "week") {
      const end = addDays(weekStart, 6);
      return `${format(weekStart, "d MMM", { locale: dateFnsCampo() })} – ${format(end, "d MMM yyyy", { locale: dateFnsCampo() })}`;
    }
    return format(currentDate, "MMMM yyyy", { locale: dateFnsCampo() });
  }, [calendarView, currentDate, weekStart]);

  // True solo se currentDate è oggi (feedback visivo bottone "Oggi")
  const isCurrentDateToday = useMemo(() => isSameDay(currentDate, new Date()), [currentDate]);

  // KPI header: appuntamenti visibili / oggi / settimana / da assegnare /
  // conflitti. 2026-05-27 (UX request): allineato al pattern del Calendario
  // Lavori operativo per consistenza visiva tra le due viste calendario.
  const sharedAppointments = useMemo(() => filteredAppointments.filter(a =>
    (!statoMappa.state.risorsa || statoMappa.state.risorsa === `commerciale:${a.assigned_to}`) &&
    (!statoMappa.state.stato || statoMappa.state.stato === a.status?.toLowerCase()) &&
    (activeTab !== "map" || !!a.calendar_id)
  ), [filteredAppointments, statoMappa.state.risorsa, statoMappa.state.stato, activeTab]);
  const [summaryTime, setSummaryTime] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setSummaryTime(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  const headerStats = useMemo(() => {
    const day = format(currentDate, "yyyy-MM-dd");
    const visible = activeTab === "map" || activeTab === "team" || (activeTab === "calendar" && calendarView === "day")
      ? {start: day, end: day}
      : activeTab === "calendar" && calendarView === "week"
        ? {start: format(weekStart, "yyyy-MM-dd"), end: format(addDays(weekStart, 6), "yyyy-MM-dd")}
        : dateRange;
    return calendarSummary(sharedAppointments, visible, dateRange, slotDurationMinutes, summaryTime);
  }, [activeTab, calendarView, currentDate, dateRange, sharedAppointments, slotDurationMinutes, weekStart, summaryTime]);

  // Filtri attivi (per badge pulsante filtri)
  const activeFilterCount = useMemo(() => {
    let count = 0;
    if (calendars.length > 0 && selectedCalendarIds.length < calendars.length) count++;
    if (users.length > 0 && selectedUserIds.length < users.length) count++;
    return count;
  }, [calendars.length, selectedCalendarIds.length, users.length, selectedUserIds.length]);

  const preferenceKey = JSON.stringify(["agenda-filtri-v1", companyId, user?.id, permissions.onlyAssigned]);
  const salvaFiltri = () => {
    try {
      localStorage.setItem(preferenceKey, JSON.stringify({
        staff: selectedUserIds.length === users.length ? null : selectedUserIds,
        calendars: selectedCalendarIds.length === calendars.length ? null : selectedCalendarIds,
      }));
      toast.success(tr("Selezione salvata su questo dispositivo"));
    } catch { toast.error(tr("Salvataggio non disponibile")); }
  };
  const ripristinaFiltri = () => {
    try {
      const salvati = JSON.parse(localStorage.getItem(preferenceKey) || "null");
      if (!salvati) return toast.info(tr("Salva prima una selezione"));
      const limita = (elenco: {id:string}[], scelta: unknown) =>
        elenco.map(item=>item.id).filter(id=>scelta === null || (Array.isArray(scelta) && scelta.includes(id)));
      setSelectedUserIds(limita(users,salvati.staff));
      setSelectedCalendarIds(limita(calendars,salvati.calendars));
      setKpiFilter("all");
      statoMappa.onState({risorsa:"", stato:"", id:null});
    } catch { toast.error(tr("Selezione non disponibile")); }
  };
  // Mobile filters drawer
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const monthly = activeTab === "calendar" && calendarView === "month";
  const monthKey = format(currentDate, "yyyy-MM");
  const inMonthCount = monthly ? sharedAppointments.filter(a =>
    a.appointment_date.startsWith(monthKey) && !a.is_blocked_slot && a.status !== "annullato"
  ).length : 0;
  const onlyPastConflicts = headerStats.conflicts > 0 && headerStats.pastConflicts === headerStats.conflicts;
  // KPI cliccabili: "Da assegnare" e "Conflitti" filtrano la griglia sul
  // sottoinsieme corrispondente (toggle). I numeri delle card restano calcolati
  // su filteredAppointments (pre-filtro KPI) così non cambiano cliccandole.
  const [kpiFilter, setKpiFilter] = useState<"all" | "unassigned" | "conflicts">("all");
  const displayAppointments = useMemo(() => {
    const condivisi = sharedAppointments;
    if (kpiFilter === "unassigned") {
      return condivisi.filter((a: any) => !a.assigned_to && !a.is_blocked_slot && a.status !== "annullato");
    }
    if (kpiFilter === "conflicts") {
      return condivisi.filter((a: any) => headerStats.conflictIds.has(a.id));
    }
    return condivisi;
  }, [sharedAppointments, kpiFilter, headerStats.conflictIds]);

  const openNewDialog = (date?: Date, hour?: number, minute?: number, proposta?: PropostaAppuntamentoMappa) => {
    // In sola lettura clic su slot e giorni non aprono un modulo che non salverebbe.
    if (permissions.solaLettura) return;
    if (!hasCalendars) {
      toast.error(tr("Prima configura almeno un calendario CRM"));
      return;
    }
    setEditingAppointment(null);
    setPropostaMappa(proposta);
    setDefaultDate(date ? format(date, "yyyy-MM-dd") : undefined);
    setDefaultTime(hour !== undefined ? `${String(hour).padStart(2, "0")}:${String(minute ?? 0).padStart(2, "0")}` : undefined);
    setDialogOpen(true);
  };

  const openEditDialog = (apt: any, proposta?: PropostaAppuntamentoMappa) => {
    setPropostaMappa(proposta);
    statoMappa.onState({ id: apt.id });
    setEditingAppointment({
      id: apt.id,
      title: apt.title,
      description: apt.description,
      appointment_date: apt.appointment_date,
      appointment_time: apt.appointment_time,
      appointment_end_time: apt.appointment_end_time,
      appointment_type: apt.appointment_type,
      assigned_to: apt.assigned_to,
      calendar_id: apt.calendar_id,
      contact_id: apt.contact_id,
      opportunity_id: apt.opportunity_id,
      status: apt.status,
      is_completed: apt.is_completed,
      is_blocked_slot: apt.is_blocked_slot,
      internal_notes: apt.internal_notes,
      address_line: apt.address_line,
      address_city: apt.address_city,
      address_postal_code: apt.address_postal_code,
      address_province: apt.address_province,
      address_country: apt.address_country,
      address_notes: apt.address_notes,
      formatted_address: apt.formatted_address,
      lat: apt.lat,
      lng: apt.lng,
      place_id: apt.place_id,
      meeting_provider: apt.meeting_provider,
      meeting_url: apt.meeting_url,
      meeting_status: apt.meeting_status,
      meeting_created_at: apt.meeting_created_at,
    });
    setDialogOpen(true);
  };

  // Rispetta gli stessi filtri e permessi della griglia. Un aggiornamento non riapre il dialogo.
  const linkedId = searchParams.get("appuntamento");
  const linkedDay = searchParams.get("giorno");
  const openedLink = useRef("");
  const positionedLink = useRef("");
  useEffect(() => {
    if (!linkedId || !linkedDay || !/^\d{4}-\d{2}-\d{2}$/.test(linkedDay)) return;
    const day = parseISO(linkedDay);
    if (positionedLink.current === linkedId + linkedDay || Number.isNaN(day.getTime())) return;
    positionedLink.current = linkedId + linkedDay;
    setCurrentDate(day);
  }, [linkedDay, linkedId, setCurrentDate]);
  useEffect(() => {
    if (!linkedId) { openedLink.current = ""; return; }
    if (!companyId || dialogOpen || appuntamentiInCaricamento || appointmentsError) return;
    const key = companyId + ":" + linkedId;
    if (openedLink.current === key) return;
    const item = filteredAppointments.find(a => a.id === linkedId);
    if (!item) return;
    // Aspetta il montaggio della griglia per restituire il focus alla chiusura.
    const frame = window.requestAnimationFrame(() => {
      openedLink.current = key;
      openEditDialog(item);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [companyId, linkedId, dialogOpen, appuntamentiInCaricamento, appointmentsError, filteredAppointments, openEditDialog]);

  const apriSchedaMappa = async (id: string, proposta?: PropostaAppuntamentoMappa) => {
    const { data, error } = await supabase.from("appointments").select("*")
      .eq("company_id", companyId!).eq("id", id).maybeSingle();
    if (error || !data) { toast.error(tr("Impossibile aprire la scheda dell’appuntamento")); return; }
    openEditDialog(data, proposta);
  };
  const puoProporre = (tipo: TipoCandidato, id: string) =>
    tipo === "vendite" && !permissions.solaLettura && users.some(u => u.id === id) &&
    calendars.filter(c => c.owner_id === id && c.calendar_type === "personal").length === 1;

  const syncExternalCalendarsForAppointment = useCallback(async (appointmentId: string) => {
    const tasks: Promise<unknown>[] = [];

    // Chi clicca puo' non avere Google: basta che ce l'abbia il responsabile
    // del calendario o l'account agganciato — lo risolve la edge.
    if (googleSync.hasGoogleConnection || googleSync.hasAnyCompanyGoogleConnection) {
      tasks.push((async () => {
        return googleSync.updateEvent(appointmentId);
      })());
    }

    if (appleSync.hasAppleConnection) {
      tasks.push((async () => {
        return appleSync.updateEvent(appointmentId);
      })());
    }

    if (tasks.length > 0) {
      await Promise.allSettled(tasks);
    }
  }, [appleSync, googleSync]);

  // ── Drag & Drop handler ──
  //
  // 2026-05-27 (bug "sposto ma non viene aggiornato"): l'UPDATE su Postgres
  // funzionava (verificato in DB), ma l'UI sembrava tornare indietro perché
  // dnd-kit elimina l'overlay drag al drop → l'item ridisegna alla vecchia
  // posizione finché il refetch React Query (200-500ms) non finisce.
  //
  // Fix: optimistic update sulla cache PRIMA di aspettare la response.
  // L'item si sposta immediatamente nel nuovo slot, e se il backend errore
  // facciamo rollback puntuale.
  const handleDropAppointment = useCallback(async (appointmentId: string, newDate: string, newTime?: string) => {
    if (permissions.solaLettura) return;
    const current = appointments.find((a: any) => a.id === appointmentId);
    if (current) {
      const sameDate = current.appointment_date === newDate;
      const sameTime = !newTime || (current.appointment_time?.slice(0, 5) === newTime.slice(0, 5));
      if (sameDate && sameTime) return;
    }

    const oldDate = current?.appointment_date;
    const oldTime = current?.appointment_time;
    const oldEndTime = current?.appointment_end_time;

    const updateData: TablesUpdate<"appointments"> = { appointment_date: newDate };
    if (newTime) {
      updateData.appointment_time = newTime;
      if (current?.appointment_time && current?.appointment_end_time) {
        const durationMin = timeToMin(current.appointment_end_time) - timeToMin(current.appointment_time);
        if (durationMin > 0) {
          updateData.appointment_end_time = addMinutesToTimeStr(newTime, durationMin);
        }
      }
    }

    if (!companyId) return;

    // OPTIMISTIC UPDATE — aggiorniamo la cache locale subito così l'item
    // si sposta visivamente nello stesso frame del drop. Snapshot dello
    // stato precedente per rollback su errore.
    // 2026-05-27 (audit fix): queryKey deve includere showOperativi, altrimenti
    // l'optimistic update scrive su una key che nessuna view sta osservando
    // → l'item rimbalza alla vecchia posizione fino al refetch.
    const queryKey = ["marketing-appointments", companyId, dateRange.start, dateRange.end, permissions.onlyAssigned, user?.id, showOperativi, false, sharedCalendarIds];
    const previousData = queryClient.getQueryData<any[]>(queryKey);
    queryClient.setQueryData<any[]>(queryKey, (old) => {
      if (!old) return old;
      return old.map((a) =>
        a.id === appointmentId
          ? {
              ...a,
              ...updateData,
              // normalizza il time a "HH:MM:SS" per coerenza con il DB
              ...(updateData.appointment_time
                ? { appointment_time: `${updateData.appointment_time}:00`.slice(0, 8) }
                : {}),
              ...(updateData.appointment_end_time
                ? { appointment_end_time: `${updateData.appointment_end_time}:00`.slice(0, 8) }
                : {}),
            }
          : a
      );
    });

    const { data: moved, error } = await supabase
      .from("appointments")
      .update(updateData)
      .eq("id", appointmentId)
      .eq("company_id", companyId).select("id,booking_outbox_managed").single();

    if (error || !moved?.id) {
      // Rollback optimistic update.
      queryClient.setQueryData(queryKey, (rows: typeof previousData) => rollbackAppointmentTiming(rows, previousData, appointmentId, updateData));
      void refetchAppointments();
      toast.error(tr("Errore nello spostamento"), { description: error?.message || tr("Appuntamento non modificabile. Ricarica e riprova.") });
      return;
    }

    const label = newTime ? `${newDate} alle ${newTime}` : newDate;
    toast.success(tr("Appuntamento spostato al {label}", { label: String(label ?? "") }), {
      action: {
        label: tr("Annulla"),
        onClick: async () => {
          const rollback: TablesUpdate<"appointments"> = {};
          if (oldDate) rollback.appointment_date = oldDate;
          if (updateData.appointment_time && oldTime) rollback.appointment_time = oldTime;
          if (updateData.appointment_end_time && oldEndTime !== undefined) rollback.appointment_end_time = oldEndTime;
          let undoQuery = supabase
            .from("appointments")
            .update(rollback)
            .eq("id", appointmentId)
            .eq("company_id", companyId!).eq("appointment_date", newDate);
          if (updateData.appointment_time) undoQuery = undoQuery.eq("appointment_time", updateData.appointment_time);
          if (updateData.appointment_end_time) undoQuery = undoQuery.eq("appointment_end_time", updateData.appointment_end_time);
          const { data: undone, error: undoError } = await undoQuery.select("id,booking_outbox_managed").single();
          if (undoError || !undone?.id) {
            toast.error(tr("Errore nell'annullamento"));
          } else {
            toast.info(tr("Spostamento annullato"));
            // Ri-sincronizza anche i calendari esterni: il drop aveva già
            // spinto il NUOVO orario su Google/Apple — senza questo, l'evento
            // esterno restava spostato mentre il DB era tornato indietro.
            if (!undone.booking_outbox_managed) void syncExternalCalendarsForAppointment(appointmentId);
            refetchAppointments();
            queryClient.invalidateQueries({ queryKey: ["marketing_opportunities"] });
            queryClient.invalidateQueries({ queryKey: ["contact_future_appointment"] });
            queryClient.invalidateQueries({ queryKey: ["appointments_for_slot"] });
          }
        },
      },
    });
    if (!moved.booking_outbox_managed) void syncExternalCalendarsForAppointment(appointmentId);
    // refetch in background per allineare con eventuali side-effect dei trigger
    refetchAppointments();
    queryClient.invalidateQueries({ queryKey: ["marketing_opportunities"] });
    queryClient.invalidateQueries({ queryKey: ["contact_future_appointment"] });
    queryClient.invalidateQueries({ queryKey: ["appointments_for_slot"] });
    // showOperativi nei deps: la queryKey dell'optimistic update lo contiene —
    // senza, dopo un toggle il drop scriveva sulla cache key VECCHIA e l'item
    // "rimbalzava" alla posizione precedente fino al refetch.
  }, [appointments, refetchAppointments, queryClient, companyId, dateRange.start, dateRange.end, permissions.solaLettura, permissions.onlyAssigned, user?.id, showOperativi, sharedCalendarIds, syncExternalCalendarsForAppointment, tr]);

  // ── Resize handler ── (stesso pattern optimistic update)
  const handleResizeAppointment = useCallback(async (appointmentId: string, newEndTime: string) => {
    if (!companyId || permissions.solaLettura) return;

    // Optimistic
    // 2026-05-27 (audit fix): queryKey deve includere showOperativi, altrimenti
    // l'optimistic update scrive su una key che nessuna view sta osservando
    // → l'item rimbalza alla vecchia posizione fino al refetch.
    const queryKey = ["marketing-appointments", companyId, dateRange.start, dateRange.end, permissions.onlyAssigned, user?.id, showOperativi, false, sharedCalendarIds];
    const previousData = queryClient.getQueryData<any[]>(queryKey);
    // Guard: il drag-resize bypassa la validazione del dialog → evita di salvare
    // un orario di fine ≤ inizio (range non valido).
    const currentAppt = previousData?.find((a) => a.id === appointmentId);
    const startHHMM = currentAppt?.appointment_time?.slice(0, 5);
    if (startHHMM && newEndTime <= startHHMM) {
      toast.error(tr("L'orario di fine deve essere successivo all'inizio"));
      return;
    }
    queryClient.setQueryData<any[]>(queryKey, (old) => {
      if (!old) return old;
      return old.map((a) =>
        a.id === appointmentId
          ? { ...a, appointment_end_time: `${newEndTime}:00`.slice(0, 8) }
          : a
      );
    });

    const { data: resized, error } = await supabase
      .from("appointments")
      .update({ appointment_end_time: newEndTime })
      .eq("id", appointmentId)
      .eq("company_id", companyId).select("id,booking_outbox_managed").single();

    if (error || !resized?.id) {
      queryClient.setQueryData(queryKey, (rows: typeof previousData) => rollbackAppointmentTiming(rows, previousData, appointmentId, { appointment_end_time: newEndTime }));
      void refetchAppointments();
      toast.error(tr("Errore nel ridimensionamento"), { description: error?.message || tr("Appuntamento non modificabile. Ricarica e riprova.") });
      return;
    }
    toast.success(tr("Durata aggiornata fino alle {newEndTime}", { newEndTime: String(newEndTime ?? "") }));
    if (!resized.booking_outbox_managed) void syncExternalCalendarsForAppointment(appointmentId);
    refetchAppointments();
    queryClient.invalidateQueries({ queryKey: ["marketing_opportunities"] });
    queryClient.invalidateQueries({ queryKey: ["contact_future_appointment"] });
    queryClient.invalidateQueries({ queryKey: ["appointments_for_slot"] });
    // showOperativi nei deps per lo stesso motivo del drop (queryKey optimistic).
  }, [refetchAppointments, queryClient, companyId, dateRange.start, dateRange.end, permissions.solaLettura, permissions.onlyAssigned, user?.id, showOperativi, sharedCalendarIds, syncExternalCalendarsForAppointment, tr]);

  // 2026-05-26: il sync resta INLINE — niente più navigate. Se non c'è
  // connessione mostriamo solo toast con CTA "Apri impostazioni" che apre
  // in nuova tab così l'utente non perde la posizione sul calendario.
  // Inoltre tentiamo comunque il sync anche quando isGoogleConnected
  // ritorna false ma hasGoogleConnection è true (caso primary_calendar_id
  // NULL → la sync function ora ha default 'primary' lato edge).
  const handleSyncExternalCalendars = useCallback(async () => {
    const hasAny = googleSync.hasGoogleConnection || appleSync.hasAppleConnection || outlookSync.hasOutlookConnection;
    if (!hasAny) {
      toast(tr("Nessun calendario esterno collegato"), {
        description: tr("Collega Google Calendar, Outlook o Apple Calendar dalle impostazioni del tuo profilo."),
        action: !canViewSettings ? undefined : {
          label: tr("Apri impostazioni"),
          onClick: () => {
            window.open(`${calendarSettingsPath}?tab=connections`, "_blank", "noopener");
          },
        },
      });
      return;
    }

    setSyncingExternal(true);
    try {
      const tasks: Promise<unknown>[] = [];
      if (googleSync.hasGoogleConnection) tasks.push(googleSync.pullBusySlots().then(result => {
        if (result == null || result.ok === false || result.error || result.skipped) throw new Error("Google Calendar");
        return queryClient.invalidateQueries({queryKey:queryKeys.googleCalendar.connection(companyId, user?.id)});
      }));
      if (appleSync.hasAppleConnection) tasks.push(appleSync.pullBusySlots());
      if (outlookSync.hasOutlookConnection) tasks.push(outlookSync.pullBusySlots());

      const results = await Promise.allSettled(tasks);
      const failed = results.filter((r) => r.status === "rejected").length;

      await Promise.allSettled([
        refetchGoogleBusySlots(),
        refetchAppleBusySlots(),
        refetchOutlookBusySlots(),
        refetchAppointments(),
      ]);

      if (failed === 0) {
        toast.success(tr("Sincronizzazione completata"), {
          description: tr("Calendari esterni aggiornati."),
        });
      } else if (failed < results.length) {
        toast.warning(tr("Sync parziale"), {
          description: tr("{failed} su {n} provider con errori. Verifica il collegamento.", { failed: String(failed ?? ""), n: results.length }),
        });
      } else {
        toast.error(tr("Sincronizzazione non riuscita"), {
          description: tr("Riprova tra poco o riconnetti il calendario dalle impostazioni."),
        });
      }
    } finally {
      setSyncingExternal(false);
    }
  }, [
    appleSync,
    companyId, queryClient, user?.id,
    calendarSettingsPath,
    canViewSettings,
    googleSync,
    outlookSync,
    refetchAppleBusySlots,
    refetchAppointments,
    refetchGoogleBusySlots,
    refetchOutlookBusySlots,
    tr,
  ]);

  const tabs = [
    { key: "calendar" as const, label: tr("Calendario"), icon: CalendarIcon },
    ...(!isAdminContext ? [{ key: "map" as const, label: tr("Mappa"), icon: MapIcon }] : []),
    { key: "list" as const, label: tr("Elenco"), icon: ListIcon },
    { key: "team" as const, label: tr("Per venditore"), icon: Users },
    { key: "stats" as const, label: tr("Statistiche"), icon: ChartColumn },
  ];

  // 2026-05-27: helper per stato sync. Se l'utente ha collegato Google
  // ma `last_sync_at` è null, mostriamo banner attivo "Sincronizza ora"
  // — è il caso del primo accesso post-OAuth (auto-sync fire-and-forget
  // potrebbe non essere finito, o l'auto-sync introdotto recentemente
  // non era attivo all'ora del collegamento).
  const googleConnectedNotSynced = Boolean(
    googleSync.hasGoogleConnection && !googleSync.connection?.last_sync_at,
  );

  const giornoMappa = format(currentDate, "yyyy-MM-dd");
  const appuntamentiDelGiorno = useMemo(() => activeTab === "map"
    ? appuntamentiMappa(kpiFilter === "all" ? filteredAppointments : displayAppointments, giornoMappa, calendars, user?.id) : [],
  [activeTab, kpiFilter, displayAppointments, filteredAppointments, giornoMappa, calendars, user?.id]);

  const azzeraFiltri = () => {
    setSelectedCalendarIds(calendars.map(c => c.id));
    setSelectedUserIds(users.map(u => u.id));
    statoMappa.onState({ risorsa: "", stato: "", id: null });
    setKpiFilter("all");
  };

  return (
    <div className="min-w-0 max-w-full space-y-4 overflow-x-hidden max-sm:space-y-3">
      <ApiHealthBanner filter={["googlemaps"]} />

      {googleConnectedNotSynced && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 flex items-center justify-between gap-3 text-sm">
          <div className="flex items-start gap-2 min-w-0">
            <RefreshCw className="h-4 w-4 mt-0.5 shrink-0 text-amber-600" />
            <p className="text-amber-900 leading-snug">
              <strong>{tr("Google Calendar collegato")}</strong> {tr("ma non ancora sincronizzato.")}
              {" "}{tr("Clicca")} <em>{tr("Sincronizza ora")}</em> {tr("per importare i tuoi appuntamenti delle prossime 4 settimane.")}
            </p>
          </div>
          <Button
            size="sm"
            onClick={handleSyncExternalCalendars}
            disabled={syncingExternal}
            className="shrink-0 bg-amber-600 hover:bg-amber-700 text-white gap-1.5"
          >
            {syncingExternal ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
            {tr("Sincronizza ora")}
          </Button>
        </div>
      )}

      {/* Header redesign — telefono: titolo e «Nuovo» su una riga; sync e
          impostazioni dei calendari restano a computer e tablet. */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 max-sm:flex-row max-sm:items-center max-sm:justify-between max-sm:gap-2">
        {/* Da 640 solo il titolo: via icona, riga «N visibili · N oggi» (sono i
            primi due riquadri qui sotto) e bollini «sync», e fino a 1280 il
            titolo è «Calendario» (a 1024 «Calendario appuntamenti» andava su
            due righe). Sul telefono la riga dei numeri resta. */}
        <div className="flex items-center gap-3 max-sm:min-w-0">
          <div className="max-sm:min-w-0">
            <h1 className="text-xl font-bold tracking-tight max-sm:truncate max-sm:text-lg">{tr("Calendario")}<span className="hidden xl:inline"> {tr("appuntamenti")}</span></h1>
            <p className="text-sm text-muted-foreground max-sm:text-xs sm:hidden">
              {/* Telefono (founder, 23/11/2026): niente riquadri, una riga sola — quanti oggi e,
                  se ce ne sono, quanti da assegnare (tocco = filtro). */}
              <span className="font-medium text-foreground">{headerStats.todayCount ?? "—"}</span> {headerStats.todayCount === 1 ? tr("appuntamento") : tr("appuntamenti")} {tr("oggi")}
              {headerStats.unassigned > 0 && (
                <>
                  {" "}·{" "}
                  <button type="button" aria-pressed={kpiFilter === "unassigned"}
                    onClick={() => setKpiFilter((f) => (f === "unassigned" ? "all" : "unassigned"))}
                    className={cn("font-medium text-amber-700 underline-offset-2 hover:underline", kpiFilter === "unassigned" && "underline")}>{tr("{unassigned} da assegnare", { unassigned: String(headerStats.unassigned ?? "") })}</button>
                </>
              )}
              {headerStats.conflicts > 0 && (
                <button type="button" aria-pressed={kpiFilter === "conflicts"}
                  onClick={() => setKpiFilter(f => f === "conflicts" ? "all" : "conflicts")}
                  className={cn("ml-1 font-medium underline", !onlyPastConflicts && "text-red-700 dark:text-red-400")}>
                  {onlyPastConflicts ? tr("Conflitti passati") : tr("Conflitti")} · {headerStats.conflicts}
                </button>
              )}
              {activeFilterCount > 0 && (
                <>
                  {" "}·{" "}
                  <button type="button" className="font-medium text-primary" aria-label={tr("Azzera filtri")} onClick={azzeraFiltri}>
                    {activeFilterCount} {tr("filtro")}{activeFilterCount > 1 ? "i" : ""} {tr("attiv")}{activeFilterCount > 1 ? "i" : "o"} ×
                  </button>
                </>
              )}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 max-sm:shrink-0">
          {!isAdminContext && <AgendaRichiami giorno={format(currentDate,"yyyy-MM-dd")} className={cn(BOTTONE_SECONDARIO, "max-sm:h-11")} classeTesto="max-sm:hidden" />}
          <Button
            size="sm"
            variant="outline"
            onClick={handleSyncExternalCalendars}
            disabled={syncingExternal}
            className={cn(BOTTONE_SECONDARIO, "max-sm:hidden")}
            title={tr("Sincronizza disponibilità e appuntamenti con i calendari esterni collegati")}
          >
            <RefreshCw className={cn(syncingExternal && "animate-spin")} />
            <span className="hidden sm:inline">{tr("Sync")}</span>
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => navigate(calendarSettingsPath)}
            disabled={!canViewSettings}
            className={cn(BOTTONE_SECONDARIO, "text-muted-foreground hover:text-foreground max-md:hidden")}
            title={tr("Impostazioni calendari")}
          >
            <Settings />
            <span className="hidden md:inline">{tr("Impostazioni")}</span>
          </Button>
          <Button
            size="sm"
            onClick={() => (hasCalendars ? openNewDialog() : navigate(calendarSettingsPath))}
            disabled={loadingCalendars || !!calendarsError || (hasCalendars ? permissions.solaLettura : !canManageSettings)}
            title={hasCalendars && permissions.solaLettura ? tr("Sei in sola lettura") : undefined}
            // Senza calendari il bottone porta alla configurazione, che dal telefono non si fa.
            aria-label={hasCalendars ? tr("Nuovo appuntamento") : tr("Configura calendario")}
            className={cn(BOTTONE_NUOVO, "max-sm:h-11", !hasCalendars && "max-md:hidden")}
          >
            {hasCalendars ? (
              <>
                <Plus />
                <span className="max-sm:hidden">{tr("Nuovo appuntamento")}</span>
                <span className="sm:hidden">{tr("Nuovo")}</span>
              </>
            ) : (
              <>
                <CalendarPlus />
                {tr("Configura calendario")}
              </>
            )}
          </Button>
        </div>
      </div>

      {/* KPI dashboard — 2026-05-27 (UX request): allineata al Calendario
          Lavori operativo per consistenza. Mostra metriche del periodo che
          l'utente sta filtrando, NON dell'intera azienda. */}
      {/* Telefono: oggi e settimana; «da assegnare» e «conflitti» solo quando ce ne sono.
          Nome a 11px e cifra a 16px, come gli altri riquadri numero del telefono. */}
      {/* Telefono: i riquadri non ci sono, i numeri stanno nella riga sotto il titolo. */}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-5 max-sm:hidden">
        <div className="flex items-center justify-between gap-2 rounded-lg border bg-card px-2.5 py-1.5"
          title={monthly ? tr("{n} nella griglia", { n: String(headerStats.visible) }) :
            activeTab === "list" ? [dateRange.start, dateRange.end].map(d => format(parseISO(d), "dd/MM/yy")).join(" – ") : undefined}>
          <p className="min-w-0 truncate text-[11px] font-medium text-muted-foreground">{monthly ? tr("Nel mese") : activeTab === "list" ? tr("Nel periodo") : tr("Visibili")}</p>
          <p className="shrink-0 text-sm font-bold tabular-nums">{monthly ? inMonthCount : headerStats.visible}</p>
        </div>
        <button
          type="button"
          onClick={goToday}
          className="flex items-center justify-between gap-2 rounded-lg border bg-card px-2.5 py-1.5 text-left transition-colors hover:bg-muted/50 max-sm:hidden"
          title={tr("Vai a oggi")}
        >
          <p className="min-w-0 truncate text-[11px] font-medium text-muted-foreground">{tr("Oggi")}</p>
          <p className="shrink-0 text-sm font-bold tabular-nums">{headerStats.todayCount ?? "—"}</p>
        </button>
        <div className="flex items-center justify-between gap-2 rounded-lg border bg-card px-2.5 py-1.5">
          <p className="min-w-0 truncate text-[11px] font-medium text-muted-foreground">{tr("Questa settimana")}</p>
          <p className="shrink-0 text-sm font-bold tabular-nums">{headerStats.weekCount ?? "—"}</p>
        </div>
        {/* KPI-filtro (toggle): mostra solo il sottoinsieme sulla griglia/elenco. */}
        <button
          type="button"
          onClick={() => setKpiFilter((f) => (f === "unassigned" ? "all" : "unassigned"))}
          aria-pressed={kpiFilter === "unassigned"}
          title={kpiFilter === "unassigned" ? tr("Mostra tutti gli appuntamenti") : tr("Mostra solo i non assegnati")}
          className={cn(
            "flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left transition-colors hover:bg-amber-50/70 dark:hover:bg-amber-950/40",
            headerStats.unassigned > 0 ? "border-amber-200 bg-amber-50 dark:bg-amber-950/30" : "bg-card max-sm:hidden",
            kpiFilter === "unassigned" && "ring-2 ring-amber-400 ring-offset-1",
          )}
        >
          <p className="min-w-0 truncate text-[11px] font-medium text-muted-foreground">
            {tr("Da assegnare")}<span className="max-sm:hidden">{kpiFilter === "unassigned" && ` ${tr("· filtro attivo")}`}</span>
          </p>
          <p className={cn(
            "shrink-0 text-sm font-bold tabular-nums",
            headerStats.unassigned > 0 && "text-amber-700 dark:text-amber-400"
          )}>{headerStats.unassigned}</p>
        </button>
        <button
          type="button"
          onClick={() => setKpiFilter((f) => (f === "conflicts" ? "all" : "conflicts"))}
          aria-pressed={kpiFilter === "conflicts"}
          title={kpiFilter === "conflicts"
            ? tr("Mostra tutti gli appuntamenti")
            : tr("Conflitti: appuntamenti della stessa persona che si accavallano negli orari, lo stesso giorno. Clicca per vedere solo quelli.")}
          className={cn(
            "col-span-2 flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left transition-colors hover:bg-red-50/70 dark:hover:bg-red-950/40 md:col-span-1",
            onlyPastConflicts ? "bg-muted/30" : headerStats.conflicts > 0 ? "border-red-200 bg-red-50 dark:bg-red-950/30" : "bg-card max-sm:hidden",
            kpiFilter === "conflicts" && "ring-2 ring-red-400 ring-offset-1",
          )}
        >
          <p className="min-w-0 truncate text-[11px] font-medium text-muted-foreground">
            {onlyPastConflicts ? tr("Conflitti passati") : tr("Conflitti")}{kpiFilter === "conflicts" && ` ${tr("· filtro attivo")}`}
          </p>
          <p className={cn(
            "shrink-0 text-sm font-bold tabular-nums",
            headerStats.conflicts > 0 && !onlyPastConflicts ? "text-red-700 dark:text-red-400" : "text-foreground"
          )}>{headerStats.conflicts}</p>
        </button>
      </div>

      {/* Striscia di stato del filtro KPI: rende evidente perché la griglia è
          "vuota" quando il filtro nasconde tutto, con uscita a un click. */}
      {kpiFilter !== "all" && (
        <div className="flex items-center justify-between gap-3 rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-sm">
          <span>
            {tr("Stai vedendo solo")}{" "}
            <strong>{kpiFilter === "unassigned" ? tr("gli appuntamenti da assegnare") : tr("gli appuntamenti in conflitto")}</strong>{" "}
            ({kpiFilter === "unassigned" ? headerStats.unassigned : headerStats.conflicts}).
            {kpiFilter === "conflicts" && (
              <span className="block text-xs text-muted-foreground">{tr("Un conflitto è una persona con due appuntamenti che si accavallano negli orari, lo stesso giorno. Senza ora di fine, l'appuntamento conta per {slotDurationMinutes} minuti.", { slotDurationMinutes: String(slotDurationMinutes ?? "") })}</span>
            )}
          </span>
          <Button variant="ghost" size="sm" className="h-7 shrink-0" onClick={() => setKpiFilter("all")}>
            {tr("Mostra tutti")}
          </Button>
        </div>
      )}

      {kpiFilter === "conflicts" && displayAppointments.length > 0 && (
        <div className="max-h-44 overflow-y-auto rounded-lg border divide-y">
          {displayAppointments.map(a => (
            <button type="button" key={a.id} onClick={() => activeTab === "map" ? void apriSchedaMappa(a.id) : openEditDialog(a)}
              className="flex w-full flex-wrap gap-x-3 px-3 py-2 text-left text-sm hover:bg-muted">
              <strong>{format(parseISO(a.appointment_date), "dd/MM/yyyy")} {a.appointment_time?.slice(0,5)}{a.appointment_end_time && "–" + a.appointment_end_time.slice(0,5)}</strong>
              <span>{a.assigned_name}</span><span className="truncate">{a.title}</span>
            </button>
          ))}
        </div>
      )}
      {/* Tab bar con icona */}
      <div className="flex items-center justify-between gap-3 border-b">
        <nav className="-mb-px flex min-h-0 min-w-0 items-center gap-1 overflow-x-auto" role="tablist" aria-label={tr("Viste appuntamenti")}>
          {tabs.map((t) => (
            <button
              key={t.key}
              role="tab"
              aria-selected={activeTab === t.key}
              onClick={() => {
                if (t.key === "map") preparaSfondoMappa();
                setKpiFilter("all");
                setActiveTab(t.key);
              }}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-[0.55rem] border px-3 text-xs font-semibold transition-colors whitespace-nowrap max-sm:min-h-9 max-sm:px-2",
                activeTab === t.key
                  ? "border-orange-100 bg-orange-50 font-bold text-[color:var(--blu)] dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-white"
                  : "border-transparent text-muted-foreground hover:bg-muted hover:text-foreground"
              )}
            >
              <t.icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          ))}
        </nav>
        {/* Prima era una riga intera sopra le schede. Con la colonna dei filtri aperta basta il «Reset» che c'è lì. */}
        {(activeFilterCount > 0 || statoMappa.state.risorsa || statoMappa.state.stato) && (
          <button type="button" className={cn("ml-auto shrink-0 text-xs text-muted-foreground hover:text-foreground hover:underline max-sm:hidden", activeTab === "calendar" && !hideFilters && "xl:hidden")}
            aria-label={tr("Azzera filtri")} onClick={azzeraFiltri}>{tr("Azzera filtri")}</button>
        )}
        {canViewSettings && <button type="button" className="shrink-0 text-xs text-primary hover:underline max-md:hidden"
          title={googleSync.connection?.last_sync_at ? `${tr("Il mio Google Calendar")} · ${tr("Ultimo aggiornamento")} ${format(parseISO(googleSync.connection.last_sync_at),"dd/MM/yyyy HH:mm")}` : undefined}
          onClick={() => navigate(calendarSettingsPath+"?tab=connections")}>{tr("Collegamenti e sincronizzazione")}</button>}
      </div>

      {calendarLoadErrorMessage && (
        <div className="flex flex-col gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-semibold">{tr("Alcuni dati del calendario non sono stati caricati.")}</p>
              <p className="mt-0.5 text-xs text-red-700">{calendarLoadErrorMessage}</p>
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="shrink-0 border-red-200 bg-white text-red-800 hover:bg-red-100"
            onClick={() => {
              void refetchCalendars();
              void refetchAppointments();
              void refetchGoogleBusySlots();
              void refetchAppleBusySlots();
              void refetchOutlookBusySlots();
            }}
          >
            {tr("Riprova")}
          </Button>
        </div>
      )}

      {(activeTab === "team" || activeTab === "stats") && !appointmentsError && (
        appuntamentiInCaricamento ? <p role="status">{tr("Caricamento…")}</p> :
        <Suspense fallback={<p role="status">{tr("Caricamento…")}</p>}>
          <AgendaCommerciale key={JSON.stringify([companyId,user?.id,activeTab])}
            report={!isAdminContext && permissions.canViewMarketingReports}
            statistiche={activeTab === "stats"} giorno={format(currentDate,"yyyy-MM-dd")}
            onGiorno={d => setCurrentDate(parseISO(d))}
            utenti={users.filter(u => selectedUserIds.includes(u.id) && (!statoMappa.state.risorsa || statoMappa.state.risorsa === "commerciale:"+u.id))}
            eventi={displayAppointments} apri={openEditDialog} conflitti={headerStats.conflictIds}/>
        </Suspense>
      )}
      {activeTab === "map" && (
        <Suspense fallback={<p role="status" className="p-3 text-sm">{tr("Caricamento mappa…")}</p>}>
          <MappaOperativa key={`${companyId}:${user?.id}:vendite`} {...statoMappa} ambito="vendite"
            giorno={giornoMappa} onGiorno={d => setCurrentDate(parseISO(d))}
            voci={appuntamentiDelGiorno}
            personale={permissions.onlyAssigned} loading={appuntamentiInCaricamento} erroreDati={!!appointmentsError}
            modifica={!permissions.solaLettura && (permissions.isAdmin || permissions.canEditMarketingOpportunities)}
            registroMezzi={permissions.canViewMezzi} onRiprova={() => void refetchAppointments()}
            vendite={permissions.canViewMarketingAppointments}
            lavori={permissions.canViewCalendar && permissions.canViewOrders && permissions.canViewAllTeamCalendar && permissions.canViewPersone && !permissions.onlyAssignedWork}
            consumo={permissions.isAdmin}
            nuovo={hasCalendars && !permissions.solaLettura ? () => openNewDialog(currentDate) : undefined}
            puoProporre={puoProporre}
            onProposta={(proposta, destinazione) => {
              if (!puoProporre(proposta.tipo, proposta.id)) return;
              if (destinazione.voce) void apriSchedaMappa(destinazione.voce.id, proposta);
              else openNewDialog(parseISO(proposta.giorno), undefined, undefined, {
                ...proposta, destinazione: { punto: destinazione.punto, indirizzo: destinazione.indirizzo },
              });
            }}
            onScheda={apriSchedaMappa} />
        </Suspense>
      )}

      {/* Content */}
      {activeTab === "calendar" && (
        // Colonna dei filtri a destra solo da 1280: tra 768 e 1280 lasciava al
        // calendario 436px e la barra di navigazione scorreva di lato. Lì i
        // filtri si aprono dal bottone «Filtri», come sul telefono.
        <div className={cn("grid grid-cols-1 gap-3 overflow-hidden",
          wide ? "fixed inset-0 z-40 bg-background p-3" : "h-[calc(100vh-240px)] min-h-[560px] md:h-[calc(100vh-220px)]",
          !hideFilters && "xl:grid-cols-[minmax(0,1fr)_var(--filtri)]")}
          style={{ "--filtri": `${larghezzaFiltri}px` } as CSSProperties}>
          <div className="flex min-w-0 flex-col gap-3 overflow-hidden">
            {/* Navigation bar — redesign responsive */}
            <div className="flex shrink-0 items-center gap-2 overflow-x-auto pb-0.5 max-sm:flex-wrap max-sm:overflow-visible">
              <Button
                variant={isCurrentDateToday ? "default" : "outline"}
                size="sm"
                className={cn(BOTTONE_SECONDARIO, "max-sm:h-11")}
                onClick={goToday}
                aria-label={tr("Vai a oggi")}
              >
                {tr("Oggi")}
              </Button>
              <div className="flex h-8 items-center rounded-md border max-sm:h-11">
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-full w-8 rounded-r-none max-sm:w-11"
                  onClick={goPrev}
                  aria-label={tr("Periodo precedente")}
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </Button>
                <div className="w-px h-5 bg-border" />
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-full w-8 rounded-l-none max-sm:w-11"
                  onClick={goNext}
                  aria-label={tr("Periodo successivo")}
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </div>

              <Popover open={datePickerOpen} onOpenChange={setDatePickerOpen}>
                <PopoverTrigger asChild>
                  <button
                    className="flex h-8 min-w-0 max-w-[160px] items-center gap-1.5 rounded-md px-2 text-xs font-medium transition-colors hover:bg-muted/50 hover:text-primary max-sm:order-first max-sm:h-11 max-sm:max-w-none max-sm:basis-full max-sm:border md:max-w-none"
                    aria-label={tr("Apri selezione data")}
                  >
                    <CalendarIcon className="h-3.5 w-3.5 opacity-60 shrink-0" />
                    <span className="truncate">{dateLabel}</span>
                  </button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar
                    mode="single"
                    selected={currentDate}
                    onSelect={handleDateSelect}
                    locale={dateFnsCampo()}
                    className="p-3 pointer-events-auto"
                  />
                </PopoverContent>
              </Popover>

              <div className="flex-1" />

              {/* Mobile: filtri drawer */}
              <Button size="sm" variant="outline" className={cn(BOTTONE_SECONDARIO, "hidden shrink-0 md:inline-flex")} aria-pressed={wide}
                onClick={() => setWide(v=>!v)}>{wide ? <Minimize2/> : <Maximize2/>}{wide ? tr("Riduci") : tr("Espandi")}</Button>
              <Sheet open={mobileFiltersOpen} onOpenChange={setMobileFiltersOpen}>
                <SheetTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    className={cn(BOTTONE_SECONDARIO, "max-sm:h-11 xl:hidden")}
                    aria-label={tr("Apri filtri")}
                  >
                    <SlidersHorizontal />
                    <span>{tr("Filtri")}</span>
                    {activeFilterCount > 0 && (
                      <Badge
                        variant="secondary"
                        className="h-5 min-w-5 px-1.5 text-[10px] bg-primary text-primary-foreground"
                      >
                        {activeFilterCount}
                      </Badge>
                    )}
                  </Button>
                </SheetTrigger>
                <SheetContent side="right" className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:w-[320px]">
                  <SheetHeader className="p-4 border-b">
                    <SheetTitle className="flex items-center gap-2 text-base">
                      <SlidersHorizontal className="h-4 w-4 text-primary" />
                      {tr("Filtri")}
                    </SheetTitle>
                  </SheetHeader>
                  <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                    <MarketingCalendarFilters
                      calendars={calendars.map(calendar => ({ ...calendar, default_meeting_provider: calendar.default_meeting_provider === "google_meet" ? "google_meet" as const : "none" as const }))}
                      users={users}
                      selectedCalendarIds={selectedCalendarIds}
                      selectedUserIds={selectedUserIds}
                      onToggleCalendar={handleToggleCalendar}
                      onToggleUser={handleToggleUser}
                      onConfigureCalendars={canManageSettings ? () => navigate(calendarSettingsPath) : undefined}
                      onSalvaSelezione={salvaFiltri}
                      onRichiamaSelezione={ripristinaFiltri}
                      inSheet
                    />
                  </div>
                </SheetContent>
              </Sheet>

              {/* 2026-05-27: switcher Day/Week/Month ripristinato.
                  Era stato sostituito da un badge statico "Vista mese" — UI
                  ingannevole perché il rendering condizionale a valle
                  supportava già tutte e 3 le viste. */}
              {/* Telefono: resta il mese con l'elenco del giorno sotto; giorno e settimana a colonne orarie al computer. */}
              <div className="inline-flex h-8 items-center rounded-md border bg-background p-0.5 text-xs font-medium max-sm:hidden">
                <button
                  type="button"
                  onClick={() => setCalendarView("day")}
                  className={cn(
                    "inline-flex h-[26px] items-center gap-1.5 rounded-sm px-2.5 transition-colors",
                    calendarView === "day"
                      ? "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  )}
                  aria-pressed={calendarView === "day"}
                  title={tr("Vista giornaliera")}
                >
                  <CalendarIcon className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{tr("Giorno")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCalendarView("week")}
                  className={cn(
                    "inline-flex h-[26px] items-center gap-1.5 rounded-sm px-2.5 transition-colors",
                    calendarView === "week"
                      ? "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  )}
                  aria-pressed={calendarView === "week"}
                  title={tr("Vista settimanale")}
                >
                  <ListIcon className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{tr("Settimana")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCalendarView("month")}
                  className={cn(
                    "inline-flex h-[26px] items-center gap-1.5 rounded-sm px-2.5 transition-colors",
                    calendarView === "month"
                      ? "border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-500/40 dark:bg-orange-500/15 dark:text-orange-300"
                      : "text-muted-foreground hover:bg-muted hover:text-foreground"
                  )}
                  aria-pressed={calendarView === "month"}
                  title={tr("Vista mensile")}
                >
                  <Grid3x3 className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{tr("Mese")}</span>
                </button>
              </div>

              {/* 2026-05-27: toggle "Lavori operativi" — quando ON, mostra
                  anche gli appuntamenti operativi (legati a un ordine,
                  senza calendar_id marketing) nel calendario marketing.
                  Pensato per il caso single-titolare vendite+pose: 1 vista
                  per tutto. Persistito in localStorage. */}
              {puoVedereOperativi && (
                <button
                  type="button"
                  onClick={() => setShowOperativi((v) => !v)}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors max-sm:hidden",
                    showOperativi
                      ? "border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
                      : "bg-background text-muted-foreground hover:bg-muted hover:text-foreground"
                  )}
                  title={showOperativi
                    ? tr("Stai vedendo anche i lavori operativi. Clicca per nasconderli.")
                    : tr("Mostra anche i lavori operativi (cantieri, pose) di questo periodo")}
                >
                  <Clock className="h-3.5 w-3.5" />
                  <span className="hidden xl:inline">{showOperativi ? tr("Operativi visibili") : tr("Mostra operativi")}</span>
                </button>
              )}
              {/* Chiusi i filtri, il pulsante per riaprirli resta nello stesso angolo dove si chiudono. */}
              {hideFilters && <Button size="sm" variant="outline" className={cn(BOTTONE_SECONDARIO, "hidden shrink-0 xl:inline-flex")} aria-label={tr("Mostra filtri")} title={tr("Mostra filtri")}
                onClick={() => setHideFilters(false)}><SlidersHorizontal/>{tr("Filtri")}
                {activeFilterCount > 0 && <span className="rounded-full bg-primary px-1.5 text-[10px] font-semibold tabular-nums text-primary-foreground">{activeFilterCount}</span>}
                <PanelRightOpen/></Button>}
            </div>

            {loadingCalendars ? <p role="status">{tr("Caricamento…")}</p> :
              !hasCalendars && (calendarsError || !canManageSettings) ? <p role="status">{tr("Calendario non disponibile")}</p> :
              !hasCalendars ? (
              <>
              <p className="rounded-lg border bg-muted/30 px-3 py-2.5 text-[13px] text-muted-foreground md:hidden">
                {tr("Il calendario si imposta da computer o tablet.")}
              </p>
              <div className="flex min-h-0 flex-1 items-center justify-center rounded-lg border bg-background p-4 sm:p-6 max-md:hidden">
                <div className="mx-auto w-full max-w-3xl">
                  <div className="grid gap-5 lg:grid-cols-[1fr_300px]">
                    <div>
                      <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-primary/10">
                        <CalendarPlus className="h-6 w-6 text-primary" />
                      </div>
                      <h2 className="mt-4 text-xl font-semibold tracking-tight">{tr("Configura il calendario marketing")}</h2>
                      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                        {tr("Crea calendari per singolo commerciale, team o evento. Ogni calendario genera un link pubblico da inviare al cliente o embeddare nel sito.")}
                      </p>
                      <div className="mt-4 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-left text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{tr("Prima crea almeno un calendario attivo, poi imposta disponibilità e collegamenti Google/Apple.")}</span>
                      </div>
                      <div className="mt-5 flex flex-wrap gap-2">
                        <Button className="gap-1.5" onClick={() => navigate(calendarSettingsPath)}>
                          <CalendarPlus className="h-4 w-4" />
                          {tr("Crea calendario")}
                        </Button>
                        <Button variant="outline" className="gap-1.5" onClick={() => navigate(`${calendarSettingsPath}?tab=connections`)}>
                          <Settings className="h-4 w-4" />
                          {tr("Collegamenti")}
                        </Button>
                      </div>
                    </div>

                    <div className="grid gap-2 text-sm">
                      {[
                        { icon: Users, title: tr("Assegna al team"), text: tr("Ogni link puo' puntare a un commerciale o reparto.") },
                        { icon: Clock, title: tr("Definisci disponibilità"), text: tr("Imposta giorni e orari prima di pubblicare il link.") },
                        { icon: Link2, title: tr("Condividi o embedda"), text: tr("Usa link diretto, iframe o bottone sul sito.") },
                      ].map((item) => (
                        <div key={item.title} className="rounded-lg border bg-muted/20 p-3">
                          <div className="flex items-center gap-2 font-medium">
                            <item.icon className="h-4 w-4 text-primary" />
                            {item.title}
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{item.text}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
              </>
            ) : calendarView === "week" ? (
              <MarketingCalendarWeekView
                weekStart={weekStart}
                appointments={displayAppointments}
                calendarIds={calendars.map((c) => c.id)}
                onClickAppointment={openEditDialog}
                onClickSlot={(date, hour, minute) => openNewDialog(date, hour, minute)}
                travelLegs={weekTravelLegs}
                onDropAppointment={permissions.solaLettura ? undefined : (id, date, time) => handleDropAppointment(id, date, time)}
                slotDurationMinutes={slotDurationMinutes}
                onResizeAppointment={permissions.solaLettura ? undefined : handleResizeAppointment}
                busySlots={filteredBusySlots}
                onClickBusySlot={handleClickBusySlot}
                colorMap={calendarColorMap}
              />
            ) : calendarView === "day" ? (
              <MarketingCalendarDayView
                date={currentDate}
                appointments={displayAppointments}
                calendarIds={calendars.map((c) => c.id)}
                onClickAppointment={openEditDialog}
                onClickSlot={(date, hour, minute) => openNewDialog(date, hour, minute)}
                travelLegs={travelLegs}
                onDropAppointment={permissions.solaLettura ? undefined : (id, date, time) => handleDropAppointment(id, date, time)}
                slotDurationMinutes={slotDurationMinutes}
                onResizeAppointment={permissions.solaLettura ? undefined : handleResizeAppointment}
                busySlots={filteredBusySlots}
                onClickBusySlot={handleClickBusySlot}
                colorMap={calendarColorMap}
              />
            ) : (
              <MarketingCalendarMonthView
                currentDate={currentDate}
                appointments={displayAppointments}
                calendarIds={calendars.map((c) => c.id)}
                onClickAppointment={openEditDialog}
                onClickDay={(date) => openNewDialog(date)}
                onDropAppointment={permissions.solaLettura ? undefined : (id, date) => handleDropAppointment(id, date)}
                busySlots={filteredBusySlots}
                onClickBusySlot={handleClickBusySlot}
                colorMap={calendarColorMap}
              />
            )}
          </div>

          <div className={cn("relative hidden min-h-0 min-w-0", !hideFilters && "xl:block")}>
            <BordoFiltri larghezza={larghezzaFiltri} imposta={setLarghezzaFiltri} nascondi={() => setHideFilters(true)} />
            <div className="h-full overflow-hidden rounded-lg border bg-background">
            <MarketingCalendarFilters
              calendars={calendars.map(calendar => ({ ...calendar, default_meeting_provider: calendar.default_meeting_provider === "google_meet" ? "google_meet" as const : "none" as const }))}
              users={users}
              selectedCalendarIds={selectedCalendarIds}
              selectedUserIds={selectedUserIds}
              onToggleCalendar={handleToggleCalendar}
              onToggleUser={handleToggleUser}
              onConfigureCalendars={canManageSettings ? () => navigate(calendarSettingsPath) : undefined}
              onSalvaSelezione={salvaFiltri}
              onRichiamaSelezione={ripristinaFiltri}
              onNascondi={() => setHideFilters(true)}
            />
            </div>
          </div>
        </div>
      )}

      {activeTab === "list" && (
        <MarketingAppointmentsList
          key={kpiFilter}
          showAllInitially={kpiFilter !== "all"}
          appointments={displayAppointments}
          readOnly={permissions.solaLettura}
          onRefresh={() => {
            for (const key of ["marketing-appointments", "appointments_for_slot", "contact_future_appointment", "contact_appointments", "marketing_opportunities"])
              void queryClient.invalidateQueries({queryKey: [key]});
          }}
          onClickAppointment={openEditDialog}
        />
      )}

      <MarketingAppointmentDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        appointment={editingAppointment}
        onSaved={(saved) => {
          // Dopo un trasferimento rendi visibile la destinazione: i filtri
          // precedenti non devono far sembrare cancellato l'appuntamento.
          if (saved && !permissions.onlyAssigned) {
            if (saved.calendar_id) setSelectedCalendarIds(ids => ids.includes(saved.calendar_id!) ? ids : [...ids, saved.calendar_id!]);
            if (saved.assigned_to) setSelectedUserIds(ids => ids.includes(saved.assigned_to!) ? ids : [...ids, saved.assigned_to!]);
          }
          refetchAppointments();
          queryClient.invalidateQueries({ queryKey: ["marketing_opportunities"] });
          queryClient.invalidateQueries({ queryKey: ["contact_future_appointment"] });
          queryClient.invalidateQueries({ queryKey: ["appointments_for_slot"] });
          queryClient.invalidateQueries({ queryKey: ["contact_appointments"] });
          queryClient.invalidateQueries({ queryKey: queryKeys.marketing.all });
        }}
        calendars={calendars.map(calendar => ({ ...calendar, default_meeting_provider: calendar.default_meeting_provider === "google_meet" ? "google_meet" as const : "none" as const }))}
        users={users}
        viciniDaCalendario={!isAdminContext}
        propostaMappa={propostaMappa}
        defaultDate={defaultDate}
        defaultTime={defaultTime}
      />

      <BusySlotDetailsDialog
        slot={busySlotDetail}
        open={!!busySlotDetail}
        onOpenChange={(o) => { if (!o) setBusySlotDetail(null); }}
      />
    </div>
  );
}
