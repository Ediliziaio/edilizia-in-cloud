import { BOTTONE_SECONDARIO, MenuAltre } from "@/components/orders/TestataScheda";
import { BarraElenco, RICERCA_ELENCO, VisteElenco } from "@/components/orders/BarraElenco";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import type { PropostaCommessaMappa } from "@/components/calendar/mappa/servizio";
import { useState, useMemo, useEffect, useRef, useCallback, lazy, Suspense, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { ErrorBoundary } from "@/components/error/ErrorBoundary";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useCalendarLeaves } from "@/hooks/useCalendarLeaves";
import { CalendarTeamWeekView } from "@/components/calendar/CalendarTeamWeekView";
import { CalendarConflictsPanel } from "@/components/calendar/CalendarConflictsPanel";
import { groupCalendarConflicts } from "@/lib/calendar/conflicts";
import { useWorkCalendarData } from "@/hooks/useWorkCalendarData";
import {
  calendarPeriod,
  orderInCalendarPeriod,
  filterPlanningAppointments,
} from "@/lib/calendar/planning";
import {
  endOfMonth,
  parseISO,
  subDays,
  endOfWeek,
  format,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { Input } from "@/components/ui/input";
import { useGoogleCalendarSync } from "@/hooks/useGoogleCalendarSync";
import { useAppleCalendarSync } from "@/hooks/useAppleCalendarSync";
import { useOutlookCalendarSync } from "@/hooks/useOutlookCalendarSync";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import {
  useCalendarWeather,
  type CalendarLocation,
  type WeatherDay,
} from "@/hooks/useWeatherForecast";
import { CalendarMonthView } from "@/components/calendar/CalendarMonthView";
import { LegendaCalendario, type VoceLegenda } from "@/components/calendar/LegendaCalendario";
import { CalendarWeekView } from "@/components/calendar/CalendarWeekView";
import { campoDayWindow } from "@/lib/campo/timeSummary";
import { CalendarDayView } from "@/components/calendar/CalendarDayView";
import { ProgrammazioneCalendarioContext, useRiepilogoProgrammazione } from "@/hooks/useProgrammazioneCalendario";
import { StatoProgrammazione, StrisciaProgrammazione } from "@/components/programmazione/ProgrammazioneNelCalendario";
import { CalendarGanttView } from "@/components/calendar/CalendarGanttView";

import { CalendarHeatmapView } from "@/components/calendar/CalendarHeatmapView";
import { useConflictDetection } from "@/hooks/useConflictDetection";
import { CalendarLayerPanel } from "@/components/calendar/CalendarLayerPanel";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  CalendarDays,
  Calendar as CalendarIcon,
  RotateCcw,
  AlertTriangle,
  RefreshCw,
  SlidersHorizontal,
  Eye,
  Download,
  X,
  CheckCircle2,
  Search,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { exportAppointmentsIcal } from "@/lib/icalExport";
import { createTimeoutSignal, withClientTimeout } from "@/lib/query-timeout";
import { cn } from "@/lib/utils";
import type {
  GanttZoom,
  CalendarOrder,
  CalendarViewType,
  OrderStatus,
  CustomerFilter,
  GoogleBusySlot,
  CalendarWarehouseInfo,
  CalendarIntervento,
  CalendarManutenzione,
  CalendarScope,
} from "@/types/calendar";
import {
  AppointmentDialog,
  type AppointmentData,
} from "@/components/appointments/AppointmentDialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import {
  CercaConFiltri,
  GruppoFiltri,
  KpiMobili,
  PannelloFiltri,
  SceltaFiltro,
} from "@/components/mobile/FiltriMobile";
import {
  DEFAULT_CALENDAR_EVENT_COLORS,
  mapAppointmentToEditData,
  normalizeCalendarEventColors,
  ORDER_COLOR_PALETTE,
  orderColor,
  type CalendarEventColorKey,
  type CalendarColorMode,
  type CalendarAvvisiPagamento,
} from "@/lib/calendarUtils";
import { messaggioRata } from "@/lib/orders/rateEventi";
import { CalendarPlanningResourcePanel } from "@/components/calendar/CalendarPlanningResourcePanel";
import { PeriodoCalendario, VistaCalendario, schedeCalendario, type SchedaCalendario } from "@/components/calendar/CalendarViewNavigation";
import {
  isCalendarPlanningView,
  normalizeCalendarView,
  vistaPredefinita,
} from "@/lib/calendar/viewModes";

import { cantieriMappa } from "@/components/calendar/mappa/dati";
import { righeMagazzino } from "@/lib/magazzino/righeMagazzino";
import { MERCE_PRONTA } from "@/types/warehouse";
import { useDataMappaCalendario, useMappaCalendario } from "@/components/calendar/mappa/useMappaCalendario";
import { preparaSfondoMappa } from "@/components/calendar/mappa/caricaSfondo";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
const MappaOperativa = lazy(() => import("@/components/calendar/mappa/MappaOperativa"));
const StoricoCantieriMappa = lazy(() => import("@/components/calendar/mappa/StoricoCantieriMappa"));

type CalendarEmployee = {
  id: string;
  first_name: string | null;
  last_name: string | null;
  user_id: string | null;
  role_type?: string | null;
  area?: string | null;
};

type CalendarWarehouseItem = {
  id: string;
  name: string;
  status: string | null;
  order_id: string | null;
};

const getPersonName = (
  firstName?: string | null,
  lastName?: string | null,
  fallback = "Senza nome",
) => {
  return [firstName, lastName].filter(Boolean).join(" ").trim() || fallback;
};

const isWorkCalendarEmployee = (employee: CalendarEmployee) => {
  const area = (employee.area || "").toLowerCase();
  const roleType = (employee.role_type || "").toLowerCase();
  if (area === "cantiere" || area === "tecnico") return true;
  if (area === "commerciale" || area === "amministrazione") return false;
  return roleType !== "staff_interno";
};

function CalendarInner({ sceltaCalendario }: { sceltaCalendario?: ReactNode }) {
  const tr = useT();
  const navigate = useNavigate();
  const { effectiveCompany, user } = useAuth();
  const permissions = usePermissions();
  const canViewTeam =
    !permissions.onlyAssignedWork &&
    (permissions.isAdmin || permissions.canViewAllTeamCalendar);
  const companyId = effectiveCompany?.id;
  const isMobile = useIsMobile();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const { isGoogleConnected, pullBusySlots } = useGoogleCalendarSync();
  const { isAppleConnected } = useAppleCalendarSync();
  const { isOutlookConnected } = useOutlookCalendarSync();
  const [view, setViewState] = useState<CalendarViewType>(() =>
    normalizeCalendarView(searchParams.get("view"), isMobile, canViewTeam),
  );
  const planningView = isCalendarPlanningView(view);
  const [refreshingCalendar, setRefreshingCalendar] = useState(false);
  const [currentDate, setCurrentDate] = useDataMappaCalendario(companyId, user?.id, "lavori");
  const vistaMappa = searchParams.get("mappa");
  const storicoMappa = vistaMappa === "storico" && permissions.canViewOrders;
  const mostraMappa = (vistaMappa === "giorno" || storicoMappa) && permissions.canViewOrders;
  const impostaVistaMappa = (valore: "giorno" | "storico" | null) => {
    const params = new URLSearchParams(searchParams);
    if (valore) {
      preparaSfondoMappa();
      params.set("mappa", valore);
    } else params.delete("mappa");
    setSearchParams(params, { replace: true });
  };
  const [ganttZoom, setGanttZoom] = useState<GanttZoom>("quarter");
  const [search, setSearch] = useState("");
  const prefKey = `work-calendar-v2:${effectiveCompany?.id}:${user?.id}`;
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [customerFilter, setCustomerFilter] = useState<string>("all");
  const [employeeFilter, setEmployeeFilter] = useState<string>("all");
  const [externalTeamFilter, setExternalTeamFilter] = useState<string>("all");
  const [assignedToFilter, setAssignedToFilter] = useState<string>("all");
  const [editingAppointment, setEditingAppointment] =
    useState<AppointmentData | null>(null);
  const [appointmentDialogOpen, setAppointmentDialogOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filtriMobileAperti, setFiltriMobileAperti] = useState(false);
  // Layer visibility state — initialize from localStorage (parse once)
  const savedPrefs = useMemo(() => {
    try {
      const value = JSON.parse(localStorage.getItem(prefKey) || "{}");
      return value && typeof value === "object" && !Array.isArray(value)
        ? value
        : {};
    } catch {
      return {};
    }
  }, [prefKey]);
  const [requestedScope, setRequestedScope] = useState<CalendarScope>(() =>
    canViewTeam && savedPrefs.calendarScope === "team" ? "team" : "personal",
  );
  const statoMappa = useMappaCalendario(companyId, user?.id, canViewTeam && requestedScope === "team" ? "lavori:team" : "lavori:personale");
  const [layerPanelOpen, setLayerPanelOpen] = useState(false);
  const [layerVisibility, setLayerVisibility] = useState({
    showPosa: savedPrefs.showPosa ?? true,
    showLavoro: savedPrefs.showLavoro ?? true,
    showAppuntamento: savedPrefs.showAppuntamento ?? true,
    // 2026-05-27: nuovo layer "Commerciale" = appuntamenti con
    // calendar_id (legati a marketing_calendars). Default ON così il
    // titolare singolo (che fa vendite + pose) vede tutto. Chi ha squadre
    // operative dedicate può spegnerlo per ridurre il rumore.
    showAppuntamentoCommerciale:
      savedPrefs.showAppuntamentoCommerciale ?? false,
    showMerce: savedPrefs.showMerce === true,
    showGoogleBusy: savedPrefs.showGoogleBusy === true,
    showLeaves: savedPrefs.showLeaves === true,
    showWeather: savedPrefs.showWeather === true,
    showInterventi: savedPrefs.showInterventi === true,
    showManutenzioni: savedPrefs.showManutenzioni === true,
  });
  const setLayer = useCallback(
    (layer: keyof typeof layerVisibility, v: boolean) => {
      setLayerVisibility((prev) => ({ ...prev, [layer]: v }));
    },
    [],
  );
  const [eventColors, setEventColors] = useState(() =>
    normalizeCalendarEventColors(savedPrefs.eventColors),
  );
  const setEventColor = useCallback(
    (key: CalendarEventColorKey, color: string) => {
      setEventColors((prev) => ({ ...prev, [key]: color }));
    },
    [],
  );
  // Colore delle barre lavoro: per COMMESSA (default: con 6 cantieri aperti
  // il verde unico non dice quale striscia è quale), per SQUADRA (chi ci
  // lavora), o per TIPO evento (il comportamento storico coi colori sotto).
  const [colorMode, setColorMode] = useState<CalendarColorMode>(() => {
    const m = savedPrefs.colorMode;
    if (m === "tipo" || m === "commessa" || m === "squadra") return m;
    return "commessa";
  });
  const orderColorFn = useMemo(() => {
    if (colorMode === "tipo") return undefined;
    if (colorMode === "commessa") return (o: CalendarOrder) => orderColor(o.id);
    return (o: CalendarOrder) => {
      const team = o.order_external_teams?.[0]?.external_team;
      // Senza squadra: grigio neutro — sul calendario si vede subito chi è scoperto.
      if (!team) return "#94A3B8";
      return team.color || orderColor(team.id);
    };
  }, [colorMode]);
  // Avvisi pagamento sulle barre: tutti, solo i rossi (acconto non incassato
  // — l'ambra dei saldi a lavori chiusi può affollare il mese), o spenti.
  const [avvisiPagamento, setAvvisiPagamento] =
    useState<CalendarAvvisiPagamento>(() => {
      const a = savedPrefs.avvisiPagamento;
      return a === "tutti" || a === "rossi" || a === "off" ? a : "off";
    });
  // Il colore squadra è dell'AZIENDA (tutti lo vedono uguale), quindi vive
  // su external_teams e non nelle preferenze locali del browser.
  const onTeamColorChange = useCallback(
    async (teamId: string, color: string) => {
      if (
        !companyId ||
        !permissions.canEditSettingsCustomization ||
        permissions.solaLettura
      ) {
        toast.error(tr("Non puoi modificare i colori delle squadre"));
        return;
      }
      const { error } = await supabase
        .from("external_teams")
        .update({ color } as never)
        .eq("id", teamId)
        .eq("company_id", companyId)
        .select("id")
        .single();
      if (error) {
        toast.error(tr("Colore squadra non salvato"));
        return;
      }
      queryClient.invalidateQueries({ queryKey: ["external-teams-filter"] });
      queryClient.invalidateQueries({
        queryKey: queryKeys.calendarOrders.list(companyId),
      });
    },
    [
      queryClient,
      companyId,
      permissions.canEditSettingsCustomization,
      permissions.solaLettura,
    ],
  );
  const {
    showPosa,
    showLavoro,
    showAppuntamento,
    showAppuntamentoCommerciale,
    showMerce,
    showGoogleBusy,
    showLeaves,
    showWeather,
    showInterventi,
    showManutenzioni,
  } = layerVisibility;
  // Robusto contro localStorage corrotto o di vecchie versioni: SOLO un array
  // diventa un Set; qualsiasi altro valore (stringa, numero, oggetto, ecc.)
  // viene trattato come null (= "mostra tutti"). Prima `new Set(valore)` su un
  // valore non iterabile lanciava "X is not iterable" durante l'init, mandando
  // l'intera pagina nell'ErrorBoundary ("il calendario non si apre").
  const [visibleEmployeeIds, setVisibleEmployeeIds] =
    useState<Set<string> | null>(() =>
      Array.isArray(savedPrefs.visibleEmployeeIds)
        ? new Set<string>(savedPrefs.visibleEmployeeIds.map(String))
        : null,
    );
  const [visibleTeamIds, setVisibleTeamIds] = useState<Set<string> | null>(
    () =>
      Array.isArray(savedPrefs.visibleTeamIds)
        ? new Set<string>(savedPrefs.visibleTeamIds.map(String))
        : null,
  );

  useEffect(() => {
    if (permissions.isLoading) return;
    const requestedView = searchParams.get("view");
    const nextView = normalizeCalendarView(
      requestedView,
      isMobile,
      canViewTeam,
    );
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled)
        setViewState((prev) => (prev === nextView ? prev : nextView));
    });
    if (requestedView && requestedView !== nextView) {
      const nextParams = new URLSearchParams(searchParams);
      if (nextView === vistaPredefinita(isMobile)) nextParams.delete("view");
      else nextParams.set("view", nextView);
      setSearchParams(nextParams, { replace: true });
    }
    return () => {
      cancelled = true;
    };
  }, [
    searchParams,
    isMobile,
    canViewTeam,
    setSearchParams,
    permissions.isLoading,
  ]);

  const setView = useCallback(
    (nextView: CalendarViewType) => {
      const safeView = normalizeCalendarView(nextView, isMobile, canViewTeam);
      setViewState(safeView);
      const nextParams = new URLSearchParams(searchParams);
      if (safeView === vistaPredefinita(isMobile)) nextParams.delete("view");
      else nextParams.set("view", safeView);
      setSearchParams(nextParams, { replace: true });
    },
    [isMobile, canViewTeam, searchParams, setSearchParams],
  );

  // Una scrittura sola dell'indirizzo: togliere la mappa e cambiare vista in due colpi farebbe perdere il primo.
  const ultimoPeriodo = useRef<CalendarViewType>(planningView ? vistaPredefinita(isMobile) : view);
  useEffect(() => { if (!planningView) ultimoPeriodo.current = view; }, [planningView, view]);
  const cambiaScheda = (scheda: SchedaCalendario) => {
    if (scheda === "mappa") return impostaVistaMappa("giorno");
    const vista = normalizeCalendarView(scheda === "calendario" ? ultimoPeriodo.current : scheda, isMobile, canViewTeam);
    setViewState(vista);
    const params = new URLSearchParams(searchParams);
    params.delete("mappa");
    if (vista === vistaPredefinita(isMobile)) params.delete("view");
    else params.set("view", vista);
    setSearchParams(params, { replace: true });
  };

  // Persist layer prefs to localStorage (debounced)
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      const prefs = {
        calendarScope: canViewTeam ? requestedScope : "personal",
        ...layerVisibility,
        visibleEmployeeIds: visibleEmployeeIds
          ? Array.from(visibleEmployeeIds)
          : null,
        visibleTeamIds: visibleTeamIds ? Array.from(visibleTeamIds) : null,
        eventColors,
        colorMode,
        avvisiPagamento,
      };
      try {
        localStorage.setItem(prefKey, JSON.stringify(prefs));
      } catch {
        /* Preferenza locale facoltativa. */
      }
    }, 500);
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [
    prefKey,
    canViewTeam,
    requestedScope,
    layerVisibility,
    visibleEmployeeIds,
    visibleTeamIds,
    eventColors,
    colorMode,
    avvisiPagamento,
  ]);

  const visiblePeriod = useMemo(
    () => calendarPeriod(currentDate, view, ganttZoom),
    [currentDate, view, ganttZoom],
  );
  const calendarRangeStart =
    view === "month"
      ? format(
          startOfWeek(startOfMonth(currentDate), { weekStartsOn: 1 }),
          "yyyy-MM-dd",
        )
      : visiblePeriod.from;
  const calendarRangeEnd =
    view === "month"
      ? format(
          endOfWeek(endOfMonth(currentDate), { weekStartsOn: 1 }),
          "yyyy-MM-dd",
        )
      : visiblePeriod.to;
  const calendarData = useWorkCalendarData(
    mostraMappa ? format(subDays(currentDate, 1), "yyyy-MM-dd") : calendarRangeStart,
    mostraMappa ? format(currentDate, "yyyy-MM-dd") : calendarRangeEnd,
    requestedScope,
    !storicoMappa,
  );
  const { data: ordersRaw = [], isLoading, isError } = calendarData.orders;
  // La Programmazione dei giorni in vista (26/11/2026): segno nel mese, dettaglio del giorno, riga in alto.
  const programmazione = useRiepilogoProgrammazione(companyId, calendarRangeStart, calendarRangeEnd, permissions.canViewOrders && !mostraMappa, calendarData.scope);
  const { data: appointments = [], isLoading: isAppointmentsLoading } =
    calendarData.appointments;
  const { data: unplannedData = [] } = calendarData.unplanned;

  // Rate cliente NON incassate delle commesse in vista: alimentano l'avviso
  // "stai iniziando un lavoro ma il cliente non ha pagato" (acconto scoperto)
  // e "lavori chiusi, saldo da incassare". Solo i tipi cliente-dovuti:
  // il financing lo paga la finanziaria dopo la fine, non è un ritardo.
  const orderIdsKey = useMemo(
    () =>
      ordersRaw
        .map((o) => o.id)
        .sort()
        .join(","),
    [ordersRaw],
  );
  // Forma dei pagamenti scoperti per commessa, con la quota in preavviso.
  type ScopertiCommessa = {
    acconto_eur: number;
    saldo_eur: number;
    preavviso_eur?: number;
    preavviso_giorni?: number;
    preavviso_messaggio?: string;
  };
  type RigaRataScoperta = {
    order_id: string;
    type: string;
    amount: number | null;
    label: string | null;
    trigger_evento: string | null;
    stato_incasso: string | null;
    giorni_all_evento: number | null;
  };

  const { data: scopertiMap } = useQuery({
    queryKey: [
      "calendar-installments-scoperti",
      effectiveCompany?.id,
      orderIdsKey,
    ],
    enabled:
      !!effectiveCompany?.id &&
      !permissions.isLoading &&
      permissions.canViewScadenzario &&
      avvisiPagamento !== "off" &&
      ordersRaw.length > 0,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const ids = ordersRaw.map((o) => o.id);
      const out = new Map<string, ScopertiCommessa>();
      // La vista sa quando la rata scade DAVVERO: se è agganciata a un evento
      // del cantiere (inizio lavori, arrivo merce…) la data la calcola lei e si
      // sposta insieme al cantiere.
      // Blocchi piccoli evitano URL troppo lunghi con molte commesse.
      for (let i = 0; i < ids.length; i += 400) {
        const { data, error } = await supabase
          .from("v_rate_commessa_stato")
          .select(
            "order_id, type, amount, label, trigger_evento, stato_incasso, giorni_all_evento",
          )
          .in("order_id", ids.slice(i, i + 400))
          .eq("is_paid", false)
          .in("type", ["deposit", "balance"]);
        if (error) throw error;
        for (const r of (data ?? []) as RigaRataScoperta[]) {
          const cur = out.get(r.order_id) ?? {
            acconto_eur: 0,
            saldo_eur: 0,
            preavviso_eur: 0,
          };
          const importo = Number(r.amount || 0);
          if (r.type === "deposit") cur.acconto_eur += importo;
          else cur.saldo_eur += importo;
          // Preavviso: evento vicino ma non ancora arrivato. Il messaggio lo
          // costruisce la rata più imminente, che è quella di cui parlare.
          if (r.stato_incasso === "preavviso") {
            cur.preavviso_eur = (cur.preavviso_eur ?? 0) + importo;
            const giorni = r.giorni_all_evento;
            if (
              cur.preavviso_giorni === undefined ||
              (giorni !== null && giorni < cur.preavviso_giorni)
            ) {
              cur.preavviso_giorni = giorni ?? undefined;
              cur.preavviso_messaggio =
                messaggioRata({
                  stato: "preavviso",
                  evento: r.trigger_evento,
                  giorni,
                  importoEur: importo,
                }) ?? undefined;
            }
          }
          out.set(r.order_id, cur);
        }
      }
      return out;
    },
  });

  const orders = useMemo(() => {
    // Il filtro avvisi si applica QUI, a monte: le viste ricevono solo i
    // pagamenti_scoperti da mostrare e non devono sapere del filtro.
    if (
      !permissions.canViewScadenzario ||
      avvisiPagamento === "off" ||
      !scopertiMap ||
      scopertiMap.size === 0
    )
      return ordersRaw;
    return ordersRaw.map((o) => {
      const raw = scopertiMap.get(o.id);
      if (!raw) return o;
      // "Solo rossi": l'ambra nasce dal saldo → azzerandolo resta solo
      // l'avviso acconto (rosso), senza toccare la logica nelle viste.
      const sc =
        avvisiPagamento === "rossi"
          ? {
              acconto_eur: raw.acconto_eur,
              saldo_eur: 0,
              preavviso_eur: raw.preavviso_eur,
              preavviso_messaggio: raw.preavviso_messaggio,
            }
          : raw;
      return sc.acconto_eur > 0 ||
        sc.saldo_eur > 0 ||
        (sc.preavviso_eur ?? 0) > 0
        ? { ...o, pagamenti_scoperti: sc }
        : o;
    });
  }, [ordersRaw, scopertiMap, avvisiPagamento, permissions.canViewScadenzario]);

  // Fetch all profiles for the company (small, cached)
  const { data: companyProfiles = [] } = useQuery({
    queryKey: ["company-profiles", effectiveCompany?.id],
    queryFn: async () => {
      if (!effectiveCompany?.id) return [];
      const { data, error } = await supabase
        .from("profiles")
        .select("id, first_name, last_name")
        .eq("company_id", effectiveCompany.id);
      if (error) throw error;
      return data;
    },
    enabled: !!effectiveCompany?.id,
    staleTime: 10 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
  });

  // ── Meteo multi-location: estrae coordinate dagli appuntamenti ──
  const appointmentLocations = useMemo<CalendarLocation[]>(() => {
    const locMap = new Map<string, CalendarLocation>();
    for (const apt of appointments) {
      if (!apt.order_id) continue;
      if (apt.lat && apt.lng) {
        const key = `${Math.round(apt.lat * 100)},${Math.round(apt.lng * 100)}`;
        const existing = locMap.get(key);
        // Costruisci nome cliente da ordine o contatto
        const custName = apt.order?.customer
          ? `${apt.order.customer.first_name} ${apt.order.customer.last_name}`.trim()
          : apt.contact
            ? `${apt.contact.first_name} ${apt.contact.last_name}`.trim()
            : undefined;

        if (existing) {
          if (!existing.dates.includes(apt.appointment_date)) {
            existing.dates.push(apt.appointment_date);
          }
          // Arricchisci con dati mancanti
          if (!existing.address && apt.formatted_address)
            existing.address = apt.formatted_address;
          if (!existing.orderRef && apt.order?.order_code)
            existing.orderRef = apt.order.order_code;
          if (!existing.orderDesc && apt.order?.description)
            existing.orderDesc = apt.order.description;
          if (!existing.customerName && custName)
            existing.customerName = custName;
          if (!existing.city && apt.address_city)
            existing.city = apt.address_city;
        } else {
          locMap.set(key, {
            lat: apt.lat,
            lng: apt.lng,
            city: apt.address_city ?? undefined,
            address: apt.formatted_address ?? undefined,
            orderRef: apt.order?.order_code ?? undefined,
            orderDesc: apt.order?.description ?? undefined,
            customerName: custName,
            dates: [apt.appointment_date],
          });
        }
      }
    }
    return Array.from(locMap.values());
  }, [appointments]);

  // Fetch meteo sede aziendale (fallback)
  const companyLocationQuery = useQuery({
    queryKey: ["company-location-calendar", effectiveCompany?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("companies")
        .select(
          "operational_lat, operational_lng, operational_city, legal_city",
        )
        .eq("id", effectiveCompany!.id)
        .maybeSingle();
      if (error) throw error;
      return {
        lat: data?.operational_lat ?? 45.4654,
        lng: data?.operational_lng ?? 9.1859,
        city: data?.operational_city || data?.legal_city || "Milano",
      };
    },
    enabled: !!effectiveCompany?.id,
    staleTime: 60 * 60 * 1000,
  });
  const companyLoc = companyLocationQuery.data;

  // Meteo multi-location a 14 giorni per ogni cantiere
  // Usa ?? per avere valori stabili fin dal primo render (evita cambio query key
  // quando companyLoc carica e causerebbe il "meteo sparisce" mentre refetcha)
  const { data: calendarWeatherMulti } = useCalendarWeather(
    appointmentLocations,
    companyLoc?.lat ?? 45.4654,
    companyLoc?.lng ?? 9.1859,
    companyLoc?.city ?? "Milano",
  );

  // Converti in formato compatibile (worst-case per giorno)
  const weatherForecast = useMemo(() => {
    if (!calendarWeatherMulti || calendarWeatherMulti.size === 0)
      return undefined;
    const map = new Map<
      string,
      import("@/hooks/useWeatherForecast").WeatherDay
    >();
    calendarWeatherMulti.forEach((entries, date) => {
      if (entries.length === 0) return;
      if (entries.length === 1) {
        map.set(date, entries[0]);
        return;
      }
      const worst = entries.reduce<WeatherDay>(
        (a, b) => ({
          maxTemp: Math.max(a.maxTemp, b.maxTemp),
          minTemp: Math.min(a.minTemp, b.minTemp),
          precip: Math.max(a.precip, b.precip),
          code: Math.max(a.code, b.code),
        }),
        entries[0],
      );
      map.set(date, worst);
    });
    return map;
  }, [calendarWeatherMulti]);

  // ── Mappa ordine → coordinate cantiere (dagli appuntamenti) ──
  const orderLocations = useMemo(() => {
    const map = new Map<
      string,
      { lat: number; lng: number; city?: string; address?: string }
    >();
    for (const apt of appointments) {
      if (apt.order_id && apt.lat && apt.lng && !map.has(apt.order_id)) {
        map.set(apt.order_id, {
          lat: apt.lat,
          lng: apt.lng,
          city: apt.address_city ?? undefined,
          address: apt.formatted_address ?? undefined,
        });
      }
    }
    return map;
  }, [appointments]);

  // I km salvati restano gli stessi della commessa. Il popup calcola su richiesta
  // il singolo indirizzo mancante, senza precaricare decine di percorsi.
  // ── Mappa finale ordine → meteo + distanza reale ──
  interface OrderWeatherInfo {
    weather?: import("@/hooks/useWeatherForecast").LocationWeatherDay;
    distanceKm?: number;
    durationMin?: number;
    durationLabel?: string;
    address?: string;
  }
  const orderWeatherMap = useMemo(() => {
    const map = new Map<string, OrderWeatherInfo>();
    if (!companyLoc) return map;

    const weatherDate = format(currentDate, "yyyy-MM-dd");
    orderLocations.forEach((loc, orderId) => {
      // Distanza reale da OSRM
      const savedOrder = orders.find((o) => o.id === orderId);

      // Meteo per questa location
      let weather:
        | import("@/hooks/useWeatherForecast").LocationWeatherDay
        | undefined;
      if (showWeather && calendarWeatherMulti) {
        const dayEntries = calendarWeatherMulti.get(weatherDate);
        if (dayEntries) {
          const locKey = `${Math.round(loc.lat * 100)},${Math.round(loc.lng * 100)}`;
          weather = dayEntries.find(
            (e) =>
              `${Math.round(e.lat * 100)},${Math.round(e.lng * 100)}` ===
              locKey,
          );
        }
      }

      map.set(orderId, {
        weather,
        distanceKm: savedOrder?.distanza_sede_km ?? undefined,
        durationMin: savedOrder?.distanza_sede_minuti ?? undefined,
        address: loc.address,
      });
    });

    orders.forEach((o) => {
      if (!map.has(o.id))
        map.set(o.id, {
          address: o.indirizzo_lavori || o.work_address || undefined,
          distanceKm: o.distanza_sede_km ?? undefined,
          durationMin: o.distanza_sede_minuti ?? undefined,
        });
    });
    return map;
  }, [
    orderLocations,
    companyLoc,
    calendarWeatherMulti,
    currentDate,
    showWeather,
    orders,
  ]);

  // Fetch Google Calendar busy slots
  // Squadre con un calendario Google collegato (Calendari lavori): i loro
  // impegni entrano nel layer «occupato» col colore della squadra, anche se
  // chi guarda non ha collegato il PROPRIO Google.
  const { data: squadreGoogle = [] } = useQuery({
    queryKey: ["calendari-lavori", "squadre-google", effectiveCompany?.id],
    enabled: !!effectiveCompany?.id,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("external_teams")
        .select("id, name, color, google_calendar_id")
        .eq("company_id", effectiveCompany!.id)
        .not("google_calendar_id", "is", null);
      if (error) throw error;
      return (data ?? []) as Array<{
        id: string;
        name: string;
        color: string | null;
        google_calendar_id: string | null;
      }>;
    },
  });
  const { data: googleBusySlots = [] } = useQuery({
    queryKey: [
      "gcal-busy-slots",
      effectiveCompany?.id,
      calendarData.teamAppointments,
      user?.id,
      squadreGoogle.length > 0,
    ],
    queryFn: async () => {
      if (!effectiveCompany?.id) return [];
      let q = supabase
        .from("google_calendar_busy_slots")
        .select(
          "id, start_at, end_at, summary, is_all_day, user_id, google_calendar_id",
        )
        .eq("company_id", effectiveCompany.id);
      // Ruolo ristretto (only_assigned): vede solo il proprio calendario Google.
      if (!calendarData.teamAppointments && user?.id)
        q = q.eq("user_id", user.id);
      const { data, error } = await q;
      if (error) throw error;
      return (data || []) as GoogleBusySlot[];
    },
    enabled:
      !!effectiveCompany?.id &&
      (isGoogleConnected || squadreGoogle.length > 0) &&
      showGoogleBusy,
    staleTime: 2 * 60 * 1000,
  });

  // Fetch Apple Calendar busy slots
  const { data: appleBusySlots = [] } = useQuery({
    queryKey: [
      "apple-busy-slots",
      effectiveCompany?.id,
      calendarData.teamAppointments,
      user?.id,
    ],
    queryFn: async () => {
      if (!effectiveCompany?.id) return [];
      let q = supabase
        .from("apple_calendar_busy_slots")
        .select(
          "id, start_at, end_at, summary, is_all_day, user_id, caldav_calendar_url",
        )
        .eq("company_id", effectiveCompany.id);
      if (!calendarData.teamAppointments && user?.id)
        q = q.eq("user_id", user.id);
      const { data, error } = await q;
      if (error) throw error;
      return (data || []).map(
        (s: {
          id: string;
          start_at: string;
          end_at: string;
          summary: string | null;
          is_all_day: boolean;
          user_id: string;
          caldav_calendar_url: string;
        }) => ({
          ...s,
          google_calendar_id: s.caldav_calendar_url,
          provider: "apple",
        }),
      ) as GoogleBusySlot[];
    },
    enabled: !!effectiveCompany?.id && isAppleConnected && showGoogleBusy,
    staleTime: 2 * 60 * 1000,
  });

  // Fetch Outlook Calendar busy slots (sola lettura: Microsoft → EiC)
  const { data: outlookBusySlots = [] } = useQuery({
    queryKey: [
      "outlook-busy-slots",
      effectiveCompany?.id,
      calendarData.teamAppointments,
      user?.id,
    ],
    queryFn: async () => {
      if (!effectiveCompany?.id) return [];
      let q = supabase
        .from("outlook_calendar_busy_slots")
        .select(
          "id, start_at, end_at, summary, is_all_day, user_id, outlook_event_id",
        )
        .eq("company_id", effectiveCompany.id);
      if (!calendarData.teamAppointments && user?.id)
        q = q.eq("user_id", user.id);
      const { data, error } = await q;
      if (error) throw error;
      return (data || []).map(
        (s: {
          id: string;
          start_at: string;
          end_at: string;
          summary: string | null;
          is_all_day: boolean;
          user_id: string;
          outlook_event_id: string | null;
        }) => ({
          ...s,
          google_calendar_id: s.outlook_event_id,
          provider: "outlook",
        }),
      ) as GoogleBusySlot[];
    },
    enabled: !!effectiveCompany?.id && isOutlookConnected && showGoogleBusy,
    staleTime: 2 * 60 * 1000,
  });

  // 2026-05-26 (audit fix P2): memoizzato per evitare re-render cascata su
  // CalendarDayView/WeekView/MonthView ad ogni cambio filtri/toggle. Senza
  // memo, l'array veniva ricreato ad ogni render → reference inequality →
  // sub-components ri-render anche se i dati non cambiavano.
  const busySlots = useMemo(() => {
    const perCalendario = new Map(
      squadreGoogle.map((t) => [t.google_calendar_id, t]),
    );
    return [
      ...googleBusySlots.map((s) => {
        const t = s.google_calendar_id
          ? perCalendario.get(s.google_calendar_id)
          : undefined;
        return t ? { ...s, team_name: t.name, team_color: t.color } : s;
      }),
      ...appleBusySlots,
      ...outlookBusySlots,
    ];
  }, [googleBusySlots, appleBusySlots, outlookBusySlots, squadreGoogle]);

  // Fetch synced appointment IDs for badge display
  const { data: syncedAppointmentIds } = useQuery({
    queryKey: ["gcal-synced-ids", effectiveCompany?.id],
    queryFn: async () => {
      if (!effectiveCompany?.id)
        return { synced: new Set<string>(), googleImported: new Set<string>() };
      const { data, error } = await supabase
        .from("google_calendar_event_map")
        .select("appointment_id, source")
        .eq("company_id", effectiveCompany.id);
      if (error) throw error;
      const synced = new Set(
        (data || []).map(
          (r: { appointment_id: string; source: string }) => r.appointment_id,
        ),
      );
      const googleImported = new Set(
        (data || [])
          .filter(
            (r: { appointment_id: string; source: string }) =>
              r.source === "google",
          )
          .map(
            (r: { appointment_id: string; source: string }) => r.appointment_id,
          ),
      );
      return { synced, googleImported };
    },
    enabled: !!effectiveCompany?.id && isGoogleConnected && showGoogleBusy,
    staleTime: 2 * 60 * 1000,
  });

  const { data: statuses = [] } = useQuery({
    queryKey: ["order-statuses", effectiveCompany?.id],
    queryFn: async () => {
      if (!effectiveCompany?.id) return [];

      const { data, error } = await supabase
        .from("order_statuses")
        .select("id, name, color")
        .eq("company_id", effectiveCompany.id)
        .order("position");

      if (error) throw error;
      return (data || []) as OrderStatus[];
    },
    enabled: !!effectiveCompany?.id,
  });

  const { data: companyEmployees = [] } = useQuery({
    queryKey: ["employees-filter", effectiveCompany?.id],
    queryFn: async () => {
      if (!effectiveCompany?.id) return [];
      const { data, error } = await supabase
        .from("employees")
        .select("id, first_name, last_name, user_id, area, role_type")
        .eq("company_id", effectiveCompany.id)
        .eq("is_active", true)
        .order("last_name");
      if (error) {
        // Fallback if area column doesn't exist yet
        const { data: fallback, error: fallbackError } = await supabase
          .from("employees")
          .select("id, first_name, last_name, user_id, role_type")
          .eq("company_id", effectiveCompany.id)
          .eq("is_active", true)
          .order("last_name");
        if (fallbackError) throw fallbackError;
        return ((fallback || []) as CalendarEmployee[]).map((e) => ({
          ...e,
          area:
            e.role_type === "staff_interno" ? "amministrazione" : "cantiere",
        }));
      }
      return ((data || []) as CalendarEmployee[]).map((e) => ({
        ...e,
        area:
          e.area ||
          (e.role_type === "staff_interno" ? "amministrazione" : "cantiere"),
      }));
    },
    enabled: !!effectiveCompany?.id,
  });

  // Filter employees by the user's visible_areas permission
  const filteredEmployees = useMemo(() => {
    const areas = permissions.visibleAreas;
    if (!areas || areas.length === 0) return companyEmployees; // Empty = all areas visible
    return companyEmployees.filter((e) => !!e.area && areas.includes(e.area));
  }, [companyEmployees, permissions.visibleAreas]);

  const workEmployees = useMemo(
    () => filteredEmployees.filter(isWorkCalendarEmployee),
    [filteredEmployees],
  );
  const workEmployeeIds = useMemo(
    () => new Set(workEmployees.map((employee) => employee.id)),
    [workEmployees],
  );
  const effectiveWorkVisibleEmployeeIds = useMemo(() => {
    if (!visibleEmployeeIds) return new Set(workEmployeeIds);
    const next = new Set(
      Array.from(visibleEmployeeIds).filter((id) => workEmployeeIds.has(id)),
    );
    if (
      next.size === 0 &&
      visibleEmployeeIds.size > 0 &&
      workEmployeeIds.size > 0
    ) {
      return new Set(workEmployeeIds);
    }
    return next;
  }, [visibleEmployeeIds, workEmployeeIds]);

  const { data: externalTeams = [] } = useQuery({
    queryKey: ["external-teams-filter", effectiveCompany?.id],
    queryFn: async () => {
      if (!effectiveCompany?.id) return [];
      const { data, error } = await supabase
        .from("external_teams")
        .select("id, name, color")
        .eq("company_id", effectiveCompany.id)
        .eq("is_active", true)
        .order("name");
      if (error) throw error;
      return data || [];
    },
    enabled: !!effectiveCompany?.id,
  });

  const { data: approvedLeaves = [] } = useCalendarLeaves({
    company: companyId,
    user: user?.id,
    from: calendarRangeStart,
    to: calendarRangeEnd,
    team: calendarData.scope === "team" && permissions.canViewPersone,
    enabled:
      !permissions.isLoading && permissions.canViewCalendar && showLeaves,
  });

  // Warehouse items for enriched "Arrivo Merce" events
  const { data: warehouseItems = [] } = useQuery({
    queryKey: [
      "calendar-warehouse-items",
      effectiveCompany?.id,
      calendarRangeStart,
      calendarRangeEnd,
    ],
    queryFn: async ({ signal }) => {
      if (!effectiveCompany?.id) return [];
      const timeout = createTimeoutSignal(10_000, signal);
      try {
        // Con lo stato che dicono ordini e bolle, e senza le lavorazioni: come nel Magazzino.
        const query = righeMagazzino(
          effectiveCompany.id,
          "id, name, status, order_id",
        )
          .gte("warehouse_arrival_date", calendarRangeStart)
          .lte("warehouse_arrival_date", calendarRangeEnd)
          .limit(2500)
          .abortSignal(timeout.signal);
        const { data, error } = await withClientTimeout(
          query,
          "Caricamento merce calendario",
          10_000,
        );
        if (error) throw error;
        return (data || []) as unknown as CalendarWarehouseItem[];
      } finally {
        timeout.dispose();
      }
    },
    enabled: !!effectiveCompany?.id && showMerce,
    staleTime: 5 * 60 * 1000,
  });

  // Fetch interventi (tickets tipo=intervento with data_intervento_prevista in range)
  const { data: calInterventi = [] } = useQuery({
    queryKey: [
      "cal-interventi",
      effectiveCompany?.id,
      user?.id,
      calendarData.scope,
      calendarRangeStart,
      calendarRangeEnd,
    ],
    queryFn: async ({ signal }) => {
      if (!effectiveCompany?.id) return [];
      const timeout = createTimeoutSignal(10_000, signal);
      try {
        let query = supabase
          .from("tickets")
          .select(
            "id,subject,tipo,data_intervento_prevista,status,assigned_to,order_id,indirizzo_intervento,lat_intervento,lng_intervento,durata_ore,note_tecnico",
          )
          .eq("company_id", effectiveCompany.id)
          .in("tipo", ["intervento", "emergenza"])
          .not("data_intervento_prevista", "is", null)
          .gte(
            "data_intervento_prevista",
            campoDayWindow(calendarRangeStart).start.toISOString(),
          )
          .lt(
            "data_intervento_prevista",
            campoDayWindow(calendarRangeEnd).end.toISOString(),
          )
          .order("data_intervento_prevista")
          .limit(1000)
          .abortSignal(timeout.signal);
        if (calendarData.scope === "personal")
          query = query.eq("assigned_to", user!.id);
        const { data, error } = await withClientTimeout(
          query,
          "Caricamento interventi calendario",
          10_000,
        );
        if (error) throw error;
        return (data ?? []) as CalendarIntervento[];
      } finally {
        timeout.dispose();
      }
    },
    enabled:
      !!effectiveCompany?.id &&
      !!user?.id &&
      permissions.canViewCalendar &&
      !permissions.isLoading &&
      showInterventi &&
      (permissions.canViewTickets || permissions.canViewInterventi),
    staleTime: 5 * 60 * 1000,
  });

  const namedInterventi = useMemo(
    () =>
      calInterventi.map((t) => ({
        ...t,
        assigned_profile:
          companyProfiles.find((p) => p.id === t.assigned_to) ?? null,
      })),
    [calInterventi, companyProfiles],
  );

  // Fetch piani manutenzione con prossima_scadenza in range
  const { data: calManutenzioni = [] } = useQuery({
    queryKey: [
      "cal-manutenzioni",
      effectiveCompany?.id,
      user?.id,
      calendarData.scope,
      calendarRangeStart,
      calendarRangeEnd,
    ],
    queryFn: async ({ signal }) => {
      if (!effectiveCompany?.id) return [];
      const timeout = createTimeoutSignal(10_000, signal);
      try {
        const query = supabase
          .from("piani_manutenzione")
          .select(
            "id,titolo,prossima_scadenza,attivo,frequenza_tipo,ultima_esecuzione,tecnico_preferito,impianto:impianti_cliente!piani_manutenzione_impianto_company_fkey(id,order_id,tipo_impianto,marca,modello,commessa:orders(indirizzo_lavori,work_address,work_lat,work_lng))",
          )
          .eq("company_id", effectiveCompany.id)
          .not("prossima_scadenza", "is", null)
          .gte("prossima_scadenza", calendarRangeStart)
          .lte("prossima_scadenza", calendarRangeEnd)
          .order("prossima_scadenza")
          .limit(1000)
          .abortSignal(timeout.signal);
        const { data, error } = await withClientTimeout(
          query,
          "Caricamento manutenzioni calendario",
          10_000,
        );
        if (error) throw error;
        return (data ?? []).map((piano) => ({
          id: piano.id,
          titolo: piano.titolo,
          prossima_scadenza: piano.prossima_scadenza,
          stato: piano.attivo === false ? "inattivo" : "attivo",
          impianto_id: piano.impianto?.id ?? null,
          order_id: piano.impianto?.order_id ?? null,
          impianto: [
            piano.impianto?.tipo_impianto,
            piano.impianto?.marca,
            piano.impianto?.modello,
          ]
            .filter(Boolean)
            .join(" · "),
          indirizzo:
            piano.impianto?.commessa?.indirizzo_lavori ||
            piano.impianto?.commessa?.work_address ||
            null,
          lat: piano.impianto?.commessa?.work_lat ?? null,
          lng: piano.impianto?.commessa?.work_lng ?? null,
          frequenza_tipo: piano.frequenza_tipo,
          ultima_esecuzione: piano.ultima_esecuzione,
          assigned_to: piano.tecnico_preferito,
        })) as CalendarManutenzione[];
      } finally {
        timeout.dispose();
      }
    },
    enabled:
      !!effectiveCompany?.id &&
      !!user?.id &&
      !permissions.isLoading &&
      permissions.canViewCalendar &&
      calendarData.scope === "team" &&
      showManutenzioni &&
      permissions.canViewManutenzione,
    staleTime: 5 * 60 * 1000,
  });

  const namedManutenzioni = useMemo(
    () =>
      calManutenzioni.map((m) => ({
        ...m,
        assigned_profile:
          companyProfiles.find((p) => p.id === m.assigned_to) ?? null,
      })),
    [calManutenzioni, companyProfiles],
  );

  const uniqueCustomers = useMemo(() => {
    const customersMap = new Map<string, CustomerFilter>();
    orders.forEach((order) => {
      if (!order.customer_id || !order.customer) return;
      if (!customersMap.has(order.customer_id)) {
        customersMap.set(order.customer_id, {
          id: order.customer_id,
          first_name: order.customer.first_name || "",
          last_name: order.customer.last_name || tr("Cliente senza nome"),
        });
      }
    });
    return Array.from(customersMap.values()).sort((a, b) =>
      `${a.last_name} ${a.first_name}`.localeCompare(
        `${b.last_name} ${b.first_name}`,
      ),
    );
  }, [orders, tr]);

  // Build warehouse info map: orderId → CalendarWarehouseInfo
  const warehouseInfoByOrderId = useMemo(() => {
    const map = new Map<string, CalendarWarehouseInfo>();
    for (const item of warehouseItems) {
      if (!item.order_id) continue;
      const order = orders.find((o) => o.id === item.order_id);
      if (!order) continue;
      const existing = map.get(item.order_id) ?? {
        orderId: item.order_id,
        orderCode: order.order_code,
        customerName: getPersonName(
          order.customer?.first_name,
          order.customer?.last_name,
          tr("Cliente non associato"),
        ),
        readyCount: 0,
        pendingCount: 0,
        items: [],
      };
      if (MERCE_PRONTA.includes(item.status ?? "")) existing.readyCount++;
      else existing.pendingCount++;
      if (existing.items.length < 10) {
        existing.items.push({
          id: item.id,
          name: item.name,
          status: item.status ?? "",
        });
      }
      map.set(item.order_id, existing);
    }
    return map;
  }, [warehouseItems, orders, tr]);

  const { data: assignableUsers = [] } = useCompanyStaffUsers(
    effectiveCompany?.id,
  );
  const assignableWorkUsers = useMemo(
    () =>
      assignableUsers.filter(
        (member) => calendarData.teamAppointments || member.id === user?.id,
      ),
    [assignableUsers, calendarData.teamAppointments, user?.id],
  );

  const resetFilters = () => {
    setSearch("");
    setStatusFilter("all");
    setCustomerFilter("all");
    setEmployeeFilter("all");
    setExternalTeamFilter("all");
    setAssignedToFilter("all");
  };

  const activeFilterCount = [
    statusFilter,
    customerFilter,
    employeeFilter,
    externalTeamFilter,
    assignedToFilter,
  ].filter((f) => f !== "all").length;
  const hasActiveFilters = activeFilterCount > 0;

  // Filter orders that have at least one date
  const { cantiere: filtroCantiereMappa, stato: filtroStatoMappa, risorsa: filtroRisorsaMappa } = statoMappa.state;
  const scheduledOrders = useMemo(() => {
    return orders
      .filter(
        (order) =>
          order.work_start_date ||
          order.expected_date ||
          order.warehouse_arrival_date ||
          order.work_phases?.some((p) => p.start_date),
      )
      .filter((order) => {
        if (!mostraMappa) {
          const cantiere = filtroCantiereMappa, stato = filtroStatoMappa, risorsa = filtroRisorsaMappa;
          if ((cantiere && order.id !== cantiere) || (stato && order.status?.name !== stato) ||
              (risorsa && !order.resource_bookings?.some(r => risorsa === `${r.resourceType === "team" ? "squadra" : "operaio"}:${r.resourceId}`))) return false;
        }
        if (
          statusFilter !== "all" &&
          order.current_status_id !== statusFilter
        ) {
          return false;
        }
        if (customerFilter !== "all" && order.customer_id !== customerFilter) {
          return false;
        }
        if (employeeFilter !== "all") {
          const hasEmployee = order.order_employees?.some(
            (ae) => ae.employee?.id === employeeFilter,
          );
          if (!hasEmployee) return false;
        }
        if (externalTeamFilter !== "all") {
          const hasTeam = order.order_external_teams?.some(
            (aet) => aet.external_team?.id === externalTeamFilter,
          );
          if (!hasTeam) return false;
        }
        if (
          search.trim() &&
          ![
            order.order_code,
            order.description,
            order.customer?.first_name,
            order.customer?.last_name,
          ]
            .filter(Boolean)
            .join(" ")
            .toLocaleLowerCase()
            .includes(search.trim().toLocaleLowerCase())
        )
          return false;
        // Resource layer filtering
        const effectiveEmployeeIds = effectiveWorkVisibleEmployeeIds;
        const effectiveTeamIds =
          visibleTeamIds ?? new Set(externalTeams.map((t) => t.id));
        const hasVisibleEmployee = order.order_employees?.some(
          (ae) => !!ae.employee?.id && effectiveEmployeeIds.has(ae.employee.id),
        );
        const hasVisibleTeam = order.order_external_teams?.some(
          (aet) =>
            !!aet.external_team?.id &&
            effectiveTeamIds.has(aet.external_team.id),
        );
        if (
          (visibleEmployeeIds !== null || visibleTeamIds !== null) &&
          (order.order_employees?.length ||
            order.order_external_teams?.length) &&
          !hasVisibleEmployee &&
          !hasVisibleTeam
        )
          return false;
        return true;
      })
      .map((order) => {
        const restricted =
          employeeFilter !== "all" ||
          externalTeamFilter !== "all" ||
          visibleEmployeeIds !== null ||
          visibleTeamIds !== null;
        if (!restricted) return order;
        return {
          ...order,
          planning_resource_filter: {
            employeeIds:
              employeeFilter !== "all"
                ? [employeeFilter]
                : externalTeamFilter !== "all"
                  ? []
                  : [...effectiveWorkVisibleEmployeeIds],
            teamIds:
              externalTeamFilter !== "all"
                ? [externalTeamFilter]
                : employeeFilter !== "all"
                  ? []
                  : [
                      ...(visibleTeamIds ??
                        new Set(externalTeams.map((t) => t.id))),
                    ],
          },
        };
      });
  }, [
    mostraMappa, filtroCantiereMappa, filtroStatoMappa, filtroRisorsaMappa,
    orders,
    search,
    statusFilter,
    customerFilter,
    employeeFilter,
    externalTeamFilter,
    effectiveWorkVisibleEmployeeIds,
    visibleEmployeeIds,
    visibleTeamIds,
    externalTeams,
  ]);

  // Enrich appointments with assigned profile names (using cached company profiles)
  const profilesById = useMemo(() => {
    return new Map(companyProfiles.map((p) => [p.id, p]));
  }, [companyProfiles]);

  const enrichedAppointments = useMemo(() => {
    return appointments.map((apt) => ({
      ...apt,
      assigned_profile: apt.assigned_to
        ? (profilesById.get(apt.assigned_to) ?? null)
        : null,
    }));
  }, [appointments, profilesById]);

  // 2026-05-27: l'array filteredAppointments alimenta tutte le view del
  // calendario operativo. Prima escludeva TUTTI gli appuntamenti senza
  // order_id → invisibili gli appuntamenti commerciali del calendario
  // marketing (lead, sopralluoghi pre-vendita). Per il caso "titolare
  // singolo che fa vendite + pose" servono visibili entrambi.
  //
  // Regola di inclusione:
  //   - Operativi: apt.order_id != null  → SEMPRE visibili (rispettando
  //     showAppuntamento layer).
  //   - Commerciali: apt.calendar_id != null && !order_id → visibili se
  //     showAppuntamentoCommerciale è on.
  // Il filtro assignedToFilter si applica a entrambi.
  const filteredAppointments = useMemo(
    () =>
      filterPlanningAppointments(
        enrichedAppointments,
        showAppuntamento,
        showAppuntamentoCommerciale,
        assignedToFilter,
        search,
      ),
    [
      enrichedAppointments,
      showAppuntamento,
      showAppuntamentoCommerciale,
      assignedToFilter,
      search,
    ],
  );

  // Compute hidden event types for views.
  // 2026-05-26 (audit fix P0): i toggle dei layer "Arrivo Merce", "Google Busy",
  // "Ferie/Assenze", "Interventi", "Manutenzioni" venivano SEMPRE aggiunti a
  // hidden, ignorando le flag show*. Le query si attivavano correttamente
  // (carregavano i dati dal DB) ma poi le view filtravano sempre via tutto →
  // l'utente vedeva loading→nulla. Solo posa/lavoro/appuntamento rispettavano
  // il toggle. Ora ogni layer ha il suo `if (!show...) hidden.add(...)`.
  const hiddenEventTypes = useMemo(() => {
    const hidden = new Set<string>();
    if (!showPosa) hidden.add("posa");
    if (!showLavoro) hidden.add("lavoro");
    if (!showAppuntamento && !showAppuntamentoCommerciale)
      hidden.add("appuntamento");
    if (!showMerce) hidden.add("merce");
    if (!showGoogleBusy) hidden.add("google_busy");
    if (!showLeaves) hidden.add("leaves");
    if (!showInterventi) hidden.add("intervento");
    if (!showManutenzioni || calendarData.scope !== "team")
      hidden.add("manutenzione");
    return hidden;
  }, [
    showPosa,
    showLavoro,
    showAppuntamento,
    showAppuntamentoCommerciale,
    showMerce,
    showGoogleBusy,
    showLeaves,
    showInterventi,
    showManutenzioni,
    calendarData.scope,
  ]);

  // Effective visible sets for layer panel
  const effectiveVisibleEmployees = effectiveWorkVisibleEmployeeIds;
  const effectiveVisibleTeams = useMemo(
    () => visibleTeamIds ?? new Set(externalTeams.map((t) => t.id)),
    [visibleTeamIds, externalTeams],
  );

  // M13 — ordini non pianificati con drawer
  const [unplannedOpen, setUnplannedOpen] = useState(false);
  const [conflictsOpen, setConflictsOpen] = useState(false);
  const [mobileLayerOpen, setMobileLayerOpen] = useState(false);
  const pendingPlanning = [
    ...new Map(
      [
        ...unplannedData,
        ...orders.filter((o) =>
          o.work_phases?.some(
            (p) => !p.start_date && p.status !== "completata",
          ),
        ),
      ].map((o) => [o.id, o]),
    ).values(),
  ];
  const unplannedOrders = pendingPlanning.filter(
    (order) =>
      (statusFilter === "all" || order.current_status_id === statusFilter) &&
      (customerFilter === "all" || order.customer_id === customerFilter),
  );
  const unplannedOrdersCount = unplannedOrders.length;

  // Build employee user_id → employee mapping for conflict detection bridge
  const employeeByUserId = useMemo(() => {
    const map = new Map<string, { id: string; name: string }>();
    for (const emp of workEmployees) {
      if (emp.user_id) {
        map.set(emp.user_id, {
          id: emp.id,
          name: getPersonName(
            emp.first_name,
            emp.last_name,
            tr("Operatore senza nome"),
          ),
        });
      }
    }
    return map;
  }, [workEmployees, tr]);

  // Conflict detection
  const { conflicts } = useConflictDetection(
    scheduledOrders,
    filteredAppointments,
    employeeByUserId,
    visiblePeriod,
  );
  const conflictGroups = useMemo(
    () => groupCalendarConflicts(conflicts),
    [conflicts],
  );

  const viewStats = useMemo(() => {
    const inPeriod = scheduledOrders.filter((order) =>
      orderInCalendarPeriod(order, visiblePeriod.from, visiblePeriod.to, {
        work: planningView || showLavoro,
        installation: planningView || showPosa,
        warehouse: !planningView && showMerce,
      }),
    );
    return {
      scheduled: inPeriod.length,
      appointments: filteredAppointments.filter(
        (a) =>
          a.appointment_date >= visiblePeriod.from &&
          a.appointment_date <= visiblePeriod.to,
      ).length,
      unplanned: unplannedOrdersCount,
      conflicts: conflictGroups.length,
      ordersWithoutTeam: inPeriod.filter(
        (order) =>
          !order.order_employees?.length && !order.order_external_teams?.length,
      ).length,
    };
  }, [
    conflictGroups.length,
    filteredAppointments,
    scheduledOrders,
    unplannedOrdersCount,
    visiblePeriod,
    showLavoro,
    showPosa,
    showMerce,
    planningView,
  ]);
  const sourceMode =
    showPosa && showLavoro && showAppuntamento && !showAppuntamentoCommerciale
      ? "work"
      : !showPosa &&
          !showLavoro &&
          showAppuntamento &&
          showAppuntamentoCommerciale
        ? "appointments"
        : showPosa &&
            showLavoro &&
            showAppuntamento &&
            showAppuntamentoCommerciale
          ? "all"
          : "custom";
  const selectSourceMode = (mode: "work" | "appointments" | "all") =>
    setLayerVisibility((prev) => ({
      ...prev,
      showPosa: mode !== "appointments",
      showLavoro: mode !== "appointments",
      showAppuntamento: true,
      showAppuntamentoCommerciale: mode !== "work",
    }));

  // Cosa vuol dire ogni colore, e cosa è spento. Gli appuntamenti commerciali hanno lo stesso colore degli altri.
  const vociLegenda: VoceLegenda[] = [
    { id: "appuntamenti", nome: tr("Appuntamenti"), colori: [eventColors.appuntamento], acceso: showAppuntamento || showAppuntamentoCommerciale,
      onCambia: (v) => setLayerVisibility((prev) => ({ ...prev, showAppuntamento: v, showAppuntamentoCommerciale: v })) },
    { id: "lavoro", nome: tr("Lavori"), acceso: showLavoro, onCambia: (v) => setLayer("showLavoro", v),
      colori: colorMode === "tipo" ? [eventColors.lavoro] : ORDER_COLOR_PALETTE.slice(0, 3),
      spiega: colorMode === "commessa" ? tr("Lavori: ogni commessa ha il suo colore. Si cambia in «Fonti».") : colorMode === "squadra" ? tr("Lavori: ogni squadra ha il suo colore. Si cambia in «Fonti».") : undefined },
    { id: "posa", nome: tr("Posa"), colori: [eventColors.posa], acceso: showPosa, onCambia: (v) => setLayer("showPosa", v) },
    { id: "merce", nome: tr("Arrivo merce"), colori: [eventColors.merce], acceso: showMerce, onCambia: (v) => setLayer("showMerce", v) },
    ...(permissions.canViewTickets || permissions.canViewInterventi
      ? [{ id: "interventi", nome: tr("Interventi"), colori: [eventColors.intervento], acceso: showInterventi, onCambia: (v: boolean) => setLayer("showInterventi", v) }] : []),
    ...(permissions.canViewManutenzione && calendarData.scope === "team"
      ? [{ id: "manutenzioni", nome: tr("Manutenzioni"), colori: [eventColors.manutenzione], acceso: showManutenzioni, onCambia: (v: boolean) => setLayer("showManutenzioni", v) }] : []),
    { id: "assenze", nome: tr("Assenze"), colori: [eventColors.leave], acceso: showLeaves, onCambia: (v) => setLayer("showLeaves", v) },
    { id: "esterni", nome: tr("Calendari esterni"), colori: [eventColors.google_busy], acceso: showGoogleBusy, onCambia: (v) => setLayer("showGoogleBusy", v) },
  ];
  // Quanti impegni del periodo spariscono per ricerca, filtri e risorse spente (i tipi spenti li dice la legenda).
  const nascosti = useMemo(() => {
    const nelPeriodo = (elenco: CalendarOrder[]) => elenco.filter((o) => orderInCalendarPeriod(o, visiblePeriod.from, visiblePeriod.to, { work: showLavoro, installation: showPosa, warehouse: showMerce })).length;
    const appuntamenti = filterPlanningAppointments(enrichedAppointments, showAppuntamento, showAppuntamentoCommerciale)
      .filter((a) => a.appointment_date >= visiblePeriod.from && a.appointment_date <= visiblePeriod.to).length;
    return Math.max(0, nelPeriodo(orders) - nelPeriodo(scheduledOrders)) + Math.max(0, appuntamenti - viewStats.appointments);
  }, [orders, scheduledOrders, enrichedAppointments, visiblePeriod, showLavoro, showPosa, showMerce, showAppuntamento, showAppuntamentoCommerciale, viewStats.appointments]);
  const mostraTutto = () => {
    resetFilters();
    setVisibleEmployeeIds(null);
    setVisibleTeamIds(null);
    statoMappa.onState({ cantiere: "", stato: "", risorsa: "" });
  };

  const isStatsLoading = isLoading || (!planningView && isAppointmentsLoading);

  const giornoMappa = format(currentDate, "yyyy-MM-dd");
  const personeMappa = calendarData.scope === "team" && permissions.canViewPersone;
  const cantieriDelGiorno = useMemo(() => mostraMappa && !storicoMappa
    ? cantieriMappa(scheduledOrders, giornoMappa, false, personeMappa) : [], [mostraMappa, storicoMappa, scheduledOrders, giornoMappa, personeMappa]);

  const aggiornaCalendario = async () => {
    if (!companyId || !user?.id) return;
    setRefreshingCalendar(true);
    try {
      await queryClient.invalidateQueries({
        predicate: ({ queryKey }) =>
          (queryKey[0] === "calendar-orders" &&
            queryKey[2] === companyId) ||
          (queryKey[0] === "appointments" &&
            queryKey[1] === "work-planning-v3" &&
            queryKey[2] === companyId &&
            queryKey[3] === user.id) ||
          ([
            "company-profiles",
            "order-statuses",
            "employees-filter",
            "external-teams-filter",
            "cal-interventi",
            "cal-manutenzioni",
          ].includes(String(queryKey[0])) &&
            queryKey[1] === companyId),
      });
    } finally {
      setRefreshingCalendar(false);
    }
  };

  const vuotoPersonale = !isStatsLoading && !isError && !calendarData.appointments.isError && calendarData.scope === "personal"
    && !scheduledOrders.length && !filteredAppointments.length && !search && !hasActiveFilters;
  const collegati = [isGoogleConnected && "Google Sync", isAppleConnected && "Apple Sync", isOutlookConnected && "Outlook Sync"].filter((nome): nome is string => !!nome);
  const numeroCantieri = isError ? "—" : viewStats.scheduled;
  const numeroAppuntamenti = calendarData.appointments.isError ? "—" : viewStats.appointments;
  const spiegaVerifiche = tr("Persone o squadre su più lavori nello stesso giorno con orari che si accavallano (o senza orari), oppure assegnate fuori dalla squadra della commessa. Clicca per l'elenco.");
  const periodoMappa = (
    <VisteElenco label={tr("Periodo della mappa")} valore={storicoMappa ? "storico" : "giorno"} onCambia={impostaVistaMappa}
      viste={[{ id: "giorno", nome: tr("Mappa del giorno") }, { id: "storico", nome: tr("Cantieri conclusi") }]} />
  );

  return (
    <ProgrammazioneCalendarioContext.Provider value={programmazione.data ?? null}>
    <PaginaAzienda
      titolo={tr("Calendario lavori")}
      icona={CalendarDays}
      accanto={(sceltaCalendario || canViewTeam) && <div className="flex flex-wrap items-center gap-2">
        {sceltaCalendario}
        {canViewTeam && (
          <VisteElenco className="max-md:[&_button]:min-h-11"
            label={tr("Visibilità del calendario")}
            valore={calendarData.scope}
            onCambia={(value) => {
              resetFilters();
              setVisibleEmployeeIds(null);
              setVisibleTeamIds(null);
              setRequestedScope(value);
            }}
            viste={[
              { id: "personal", nome: isMobile ? tr("Il mio") : tr("Il mio calendario"), aria: tr("Il mio calendario") },
              { id: "team", nome: isMobile ? tr("Team") : tr("Pianificazione team"), aria: tr("Pianificazione team") },
            ]}
          />
        )}
      </div>}
      schede={{
        label: tr("Strumenti del calendario"),
        voci: schedeCalendario({ isMobile, canViewTeam, conMappa: permissions.canViewOrders }).map((voce) => ({ ...voce, label: tr(voce.label) })),
        scelta: mostraMappa ? "mappa" : planningView ? view : "calendario",
        onCambia: (id) => cambiaScheda(id as SchedaCalendario),
      }}
      azioni={<>
          {/* Da telefono niente export iCal né sync manuale: restano al computer. */}
          <MenuAltre etichetta={tr("Altre azioni del calendario")} voci={[
            { etichetta: tr("Aggiorna calendario"), icona: RefreshCw, onSelect: () => void aggiornaCalendario(), disabled: refreshingCalendar || permissions.isLoading },
            { etichetta: tr("La mia agenda"), icona: CalendarDays, href: "/azienda/attivita" },
            permissions.canViewEmployees && { etichetta: tr("Squadre e mezzi"), icona: Users, href: "/azienda/manodopera" },
            { etichetta: tr("Fonti e risorse"), icona: Eye, onSelect: () => setMobileLayerOpen(true), classe: "md:hidden" },
            isGoogleConnected && {
              etichetta: tr("Sync Google Calendar"), icona: RefreshCw, disabled: syncing || permissions.solaLettura, soloComputer: true,
              onSelect: async () => {
                setSyncing(true);
                try {
                  const result = await pullBusySlots();
                  queryClient.invalidateQueries({
                    queryKey: ["gcal-busy-slots"],
                  });
                  queryClient.invalidateQueries({
                    queryKey: ["gcal-synced-ids"],
                  });
                  queryClient.invalidateQueries({
                    queryKey: ["appointments"],
                  });
                  const pulled =
                    typeof result === "object" &&
                    result !== null &&
                    "pulled" in result
                      ? Number((result as { pulled?: unknown }).pulled ?? 0)
                      : 0;
                  toast.success(tr("Sincronizzazione completata"), {
                    description: tr("{n} eventi importati", { n: pulled }),
                  });
                } catch {
                  toast.error(tr("Errore sincronizzazione Google Calendar"));
                } finally {
                  setSyncing(false);
                }
              },
            },
            { etichetta: tr("Esporta iCal"), icona: Download, onSelect: () => exportAppointmentsIcal(filteredAppointments, scheduledOrders), soloComputer: true },
          ]}>
            {collegati.length > 0 && <DropdownMenuSeparator />}
            {collegati.map((nome) => (
              <DropdownMenuLabel key={nome} className="flex items-center gap-2 text-xs font-normal text-muted-foreground">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> {nome}
              </DropdownMenuLabel>
            ))}
          </MenuAltre>
      </>}
      // In sola lettura il calendario si consulta: la policy su appointments rifiuta le scritture.
      nuovo={{
        etichetta: tr("Nuovo appuntamento"),
        breve: tr("Nuovo"),
        disabled: permissions.solaLettura,
        title: permissions.solaLettura ? tr("Sei in sola lettura") : undefined,
        onClick: () => {
          setEditingAppointment(null);
          setAppointmentDialogOpen(true);
        },
      }}
    >
      <StatoProgrammazione stato={programmazione} />
      {mostraMappa ? <>
        <Suspense fallback={<p role="status" className="p-3 text-sm">{tr("Caricamento mappa…")}</p>}>
          {storicoMappa ? <StoricoCantieriMappa key={`${companyId}:${user?.id}:${calendarData.scope}`} company={companyId} utente={user?.id} scope={calendarData.scope} inBarra={periodoMappa} /> :
          <MappaOperativa key={`${companyId}:${user?.id}:${calendarData.scope}`} {...statoMappa} ambito="lavori" inBarra={periodoMappa}
            giorno={giornoMappa} onGiorno={d => setCurrentDate(parseISO(d))}
            voci={cantieriDelGiorno}
            personale={calendarData.scope !== "team"}
            loading={isLoading} erroreDati={isError}
            registroMezzi={permissions.canViewMezzi} onRiprova={() => void calendarData.orders.refetch()}
            modifica={permissions.canEditOrders && !permissions.solaLettura}
            vendite={permissions.canViewMarketingAppointments} lavori={canViewTeam && permissions.canViewPersone}
            puoProporre={(tipo, _id, voce) => !!voce?.link && !permissions.solaLettura &&
              (tipo === "operai" ? permissions.canEditOrders : tipo === "squadre" && (permissions.canEditOrders || permissions.canEditOperai))}
            onProposta={(proposta, { voce }) => {
              if (!voce?.link || !companyId) return;
              const propostaMappa: PropostaCommessaMappa = { ...proposta, orderId: voce.id, company: companyId };
              navigate(`${voce.link}?tab=cantiere&vista_cantiere=lavorazioni`, { state: { propostaMappa } });
            }}
            consumo={permissions.isAdmin} />}
        </Suspense>
      </> : <>
      <div className="max-sm:hidden">
        <OperationalSummary
          label={tr("Riepilogo del periodo")}
          title={tr("Riepilogo")}
          note={tr("Dal {inizio} al {fine}", { inizio: format(new Date(`${visiblePeriod.from}T12:00:00`), "d MMM yyyy", { locale: dateFnsCampo() }), fine: format(new Date(`${visiblePeriod.to}T12:00:00`), "d MMM yyyy", { locale: dateFnsCampo() }) })}
          icon={CalendarDays}
          // Calendario personale vuoto: dove andare a guardare, sulla riga dei numeri.
          destra={vuotoPersonale && (
            <Link to="/azienda/attivita" title={tr("Non hai commesse o appuntamenti assegnati in questo periodo.")} className="text-xs font-medium text-primary hover:underline">{tr("Apri le mie attività")}</Link>
          )}
        >
          <OperationalSummaryMetric label={tr("Cantieri")} value={numeroCantieri} hint={tr("nel periodo")} isLoading={isStatsLoading} />
          <OperationalSummaryMetric label={tr("Appuntamenti")} value={numeroAppuntamenti} hint={tr("nel periodo")} isLoading={isStatsLoading} />
          <OperationalSummaryMetric label={tr("Da pianificare")} value={viewStats.unplanned} tone="orange" onClick={viewStats.unplanned > 0 ? () => setUnplannedOpen(true) : undefined} />
          <OperationalSummaryMetric label={tr("Da verificare")} value={viewStats.conflicts} hint={spiegaVerifiche} tone="orange" onClick={viewStats.conflicts > 0 ? () => setConflictsOpen(true) : undefined} />
          <OperationalSummaryMetric label={tr("Senza squadra")} value={viewStats.ordersWithoutTeam} tone="orange" />
        </OperationalSummary>
      </div>
      {/* Telefono: solo ciò che è da fare, e se non c'è niente nessuna riga. */}
      {(viewStats.unplanned > 0 || viewStats.conflicts > 0) && (
        <KpiMobili className="sm:hidden" voci={[
          ...(viewStats.unplanned > 0 ? [{ label: tr("Da pianificare"), valore: String(viewStats.unplanned), tono: "text-orange-700 dark:text-orange-300", onClick: () => setUnplannedOpen(true) }] : []),
          ...(viewStats.conflicts > 0 ? [{ label: tr("Da verificare"), valore: String(viewStats.conflicts), tono: "text-orange-700 dark:text-orange-300", onClick: () => setConflictsOpen(true) }] : []),
        ]} />
      )}
      <BarraElenco
        label={tr("Comandi del calendario")}
        destra={!planningView && <VistaCalendario className="max-md:hidden" view={view} onViewChange={setView} isMobile={isMobile} />}
        sotto={<>
        <div className="mt-2 flex flex-wrap items-center gap-2">
        <CercaConFiltri
          className="w-full md:hidden"
          valore={search}
          onCambia={setSearch}
          segnaposto={tr("Cerca nel calendario")}
          filtriAttivi={activeFilterCount + Number(!planningView && sourceMode !== "work")}
          onApriFiltri={() => setFiltriMobileAperti(true)}
        />
        <div className={cn(RICERCA_ELENCO, "max-md:hidden")}>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="h-8 bg-background pl-8 pr-8 text-xs"
            aria-label={tr("Cerca nel calendario")}
            placeholder={planningView ? tr("Cerca cliente o commessa…") : tr("Cerca cliente, commessa o appuntamento…")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button
              type="button"
              aria-label={tr("Cancella ricerca")}
              onClick={() => setSearch("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
        {!planningView && (
          <VisteElenco
            className="max-md:hidden"
            label={tr("Contenuto del calendario")}
            valore={sourceMode}
            onCambia={(mode) => { if (mode !== "custom") selectSourceMode(mode); }}
            viste={[
              { id: "work", nome: tr("Cantieri") },
              { id: "appointments", nome: tr("Appuntamenti") },
              { id: "all", nome: tr("Tutto") },
            ]}
          />
        )}
        <Button
          variant="outline"
          size="sm"
          className={cn(BOTTONE_SECONDARIO, "max-md:hidden")}
          aria-label={planningView ? tr("Risorse e colori") : tr("Fonti e risorse")}
          onClick={() => isMobile ? setMobileLayerOpen(true) : setLayerPanelOpen(true)}
        >
          <Eye className="h-3.5 w-3.5" />
          {planningView ? tr("Risorse") : tr("Fonti")}
          {!planningView && sourceMode === "custom" && (
            <span className="h-1.5 w-1.5 rounded-full bg-primary" title={tr("Fonti personalizzate")} />
          )}
        </Button>
        <Button
          variant="outline"
          size="sm"
          aria-expanded={filtersOpen}
          className={cn(BOTTONE_SECONDARIO, "max-md:hidden")}
          onClick={() => setFiltersOpen(!filtersOpen)}
        >
          <SlidersHorizontal />
          {tr("Filtri")}
          {hasActiveFilters && <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">{activeFilterCount}</Badge>}
        </Button>
        </div>
      {/* Filtri attivi come chip (mobile: il numero è sul bottone dei filtri) */}
      {hasActiveFilters && !filtersOpen && (
        <div className="mt-2 flex flex-wrap gap-1.5 max-md:hidden">
          {statusFilter !== "all" && (
            <Badge variant="secondary" className="gap-1 pl-2 pr-1 py-1">
              {tr("Stato:")}{" "}
              {statuses.find((s) => s.id === statusFilter)?.name ??
                statusFilter}
              <button
                type="button"
                aria-label={tr("Togli il filtro")}
                title={tr("Togli il filtro")}
                onClick={() => setStatusFilter("all")}
                className="tap-compact ml-0.5 p-1 -m-1 hover:text-destructive"
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          )}
          {customerFilter !== "all" && (
            <Badge variant="secondary" className="gap-1 pl-2 pr-1 py-1">
              {tr("Cliente:")}{" "}
              {uniqueCustomers.find((c) => c.id === customerFilter)
                ?.last_name ?? customerFilter}
              <button
                type="button"
                aria-label={tr("Togli il filtro")}
                title={tr("Togli il filtro")}
                onClick={() => setCustomerFilter("all")}
                className="tap-compact ml-0.5 p-1 -m-1 hover:text-destructive"
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          )}
          {employeeFilter !== "all" && (
            <Badge variant="secondary" className="gap-1 pl-2 pr-1 py-1">
              {tr("Operaio:")}{" "}
              {workEmployees.find((e) => e.id === employeeFilter)?.last_name ??
                employeeFilter}
              <button
                type="button"
                aria-label={tr("Togli il filtro")}
                title={tr("Togli il filtro")}
                onClick={() => setEmployeeFilter("all")}
                className="tap-compact ml-0.5 p-1 -m-1 hover:text-destructive"
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          )}
          {externalTeamFilter !== "all" && (
            <Badge variant="secondary" className="gap-1 pl-2 pr-1 py-1">
              {tr("Squadra:")}{" "}
              {externalTeams.find((t) => t.id === externalTeamFilter)?.name ??
                externalTeamFilter}
              <button
                type="button"
                aria-label={tr("Togli il filtro")}
                title={tr("Togli il filtro")}
                onClick={() => setExternalTeamFilter("all")}
                className="tap-compact ml-0.5 p-1 -m-1 hover:text-destructive"
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          )}
          {assignedToFilter !== "all" && (
            <Badge variant="secondary" className="gap-1 pl-2 pr-1 py-1">
              {tr("Assegnato:")}{" "}
              {assignableWorkUsers.find((u) => u.id === assignedToFilter)
                ?.last_name ?? assignedToFilter}
              <button
                type="button"
                aria-label={tr("Togli il filtro")}
                title={tr("Togli il filtro")}
                onClick={() => setAssignedToFilter("all")}
                className="tap-compact ml-0.5 p-1 -m-1 hover:text-destructive"
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          )}
          <button
            onClick={resetFilters}
            className="text-xs text-muted-foreground hover:text-foreground underline"
          >
            {tr("Resetta tutti")}
          </button>
        </div>
      )}
          {/* I filtri aperti sono una riga dentro la barra, larghi quanto il testo. */}
          {filtersOpen && (
          <div className="mt-2 flex flex-wrap items-center gap-2 max-md:hidden">
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="h-8 w-auto gap-2 text-xs">
                  <SelectValue placeholder={tr("Tutti gli stati")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{tr("Tutti gli stati")}</SelectItem>
                  {statuses.map((status) => (
                    <SelectItem key={status.id} value={status.id}>
                      <div className="flex items-center gap-2">
                        <div
                          className="w-3 h-3 rounded"
                          style={{ backgroundColor: status.color }}
                        />
                        {status.name}
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={customerFilter} onValueChange={setCustomerFilter}>
                <SelectTrigger className="h-8 w-auto gap-2 text-xs">
                  <SelectValue placeholder={tr("Tutti i clienti")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{tr("Tutti i clienti")}</SelectItem>
                  {uniqueCustomers.map((customer) => (
                    <SelectItem key={customer.id} value={customer.id}>
                      {customer.last_name} {customer.first_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={employeeFilter} onValueChange={setEmployeeFilter}>
                <SelectTrigger className="h-8 w-auto gap-2 text-xs">
                  <SelectValue placeholder={tr("Tutti gli operai")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{tr("Tutti gli operai")}</SelectItem>
                  {workEmployees.map((emp) => (
                    <SelectItem key={emp.id} value={emp.id}>
                      {emp.last_name} {emp.first_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={externalTeamFilter}
                onValueChange={setExternalTeamFilter}
              >
                <SelectTrigger className="h-8 w-auto gap-2 text-xs">
                  <SelectValue placeholder={tr("Tutte le squadre")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{tr("Tutte le squadre")}</SelectItem>
                  {externalTeams.map((team) => (
                    <SelectItem key={team.id} value={team.id}>
                      {team.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={assignedToFilter}
                onValueChange={setAssignedToFilter}
              >
                <SelectTrigger className="h-8 w-auto gap-2 text-xs">
                  <SelectValue placeholder={tr("Responsabile appuntamenti")} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">
                    {tr("Appuntamenti: tutti gli utenti visibili")}
                  </SelectItem>
                  {assignableWorkUsers.map((user) => (
                    <SelectItem key={user.id} value={user.id}>
                      {user.last_name} {user.first_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {hasActiveFilters && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={resetFilters}
                  className="gap-1.5"
                >
                  <RotateCcw className="h-4 w-4" />
                  {tr("Resetta")}
                </Button>
              )}
          </div>
          )}
        </>}
      >
        {/* Sotto i 360 px le date non ci stavano accanto a «Mese» ed «Elenco»: le viste vanno a capo. */}
        <div className="contents max-[359px]:flex max-[359px]:w-full max-[359px]:flex-wrap max-[359px]:items-center max-[359px]:gap-2">
        <PeriodoCalendario view={view} giorno={currentDate} onGiorno={setCurrentDate} senzaPeriodo={planningView} breve={isMobile} />
        {isMobile && !planningView && <VistaCalendario className="md:hidden max-md:[&_button]:min-h-11 max-[359px]:w-full" view={view} onViewChange={setView} isMobile />}
        </div>
      </BarraElenco>
      {!planningView && <LegendaCalendario className="max-md:hidden" voci={vociLegenda} nascosti={nascosti} onMostraTutto={mostraTutto} />}
      {isError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-lg border border-destructive/30 p-3 text-sm"
        >
          <span>
            {tr("Commesse non disponibili. Gli appuntamenti restano consultabili.")}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => calendarData.orders.refetch()}
          >
            {tr("Riprova commesse")}
          </Button>
        </div>
      )}
      {calendarData.appointments.isError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-lg border border-destructive/30 p-3 text-sm"
        >
          <span>
            {tr("Appuntamenti non disponibili. Le commesse restano consultabili.")}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => calendarData.appointments.refetch()}
          >
            {tr("Riprova appuntamenti")}
          </Button>
        </div>
      )}
      {calendarData.unplanned.isError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-lg border border-destructive/30 p-3 text-sm"
        >
          <span>{tr("Non riesco a verificare le commesse da pianificare.")}</span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => calendarData.unplanned.refetch()}
          >
            {tr("Riprova pianificazione")}
          </Button>
        </div>
      )}
      {permissions.canViewOrders && (view === "day" || view === "week" || view === "teams") && (
        <StrisciaProgrammazione giorno={currentDate} />
      )}

      {/* Mobile Layer Sheet */}
      {isMobile && (
        <Sheet open={mobileLayerOpen} onOpenChange={setMobileLayerOpen}>
          <SheetContent side="bottom" className="h-[80dvh]">
            <SheetHeader>
              <SheetTitle>
                {planningView
                  ? tr("Risorse della pianificazione")
                  : tr("Fonti e risorse")}
              </SheetTitle>
            </SheetHeader>
            <div className="mt-4 overflow-y-auto">
              {planningView ? (
                <CalendarPlanningResourcePanel
                  employees={workEmployees}
                  teams={externalTeams}
                  visibleEmployees={effectiveVisibleEmployees}
                  visibleTeams={effectiveVisibleTeams}
                  onEmployee={(id) => {
                    const selected = new Set(effectiveVisibleEmployees);
                    if (selected.has(id)) selected.delete(id);
                    else selected.add(id);
                    setVisibleEmployeeIds(selected);
                  }}
                  onTeam={(id) => {
                    const selected = new Set(effectiveVisibleTeams);
                    if (selected.has(id)) selected.delete(id);
                    else selected.add(id);
                    setVisibleTeamIds(selected);
                  }}
                  onAllEmployees={(value) =>
                    setVisibleEmployeeIds(value ? null : new Set())
                  }
                  onAllTeams={(value) =>
                    setVisibleTeamIds(value ? null : new Set())
                  }
                  colorMode={colorMode}
                  onColorMode={setColorMode}
                  showColors={view === "gantt"}
                  canManageResources={permissions.canViewPersone}
                />
              ) : (
                <CalendarLayerPanel
                  allowInterventions={
                    permissions.canViewTickets || permissions.canViewInterventi
                  }
                  allowMaintenance={permissions.canViewManutenzione}
                  allowCompanySources={calendarData.scope === "team"}
                  employees={workEmployees}
                  externalTeams={externalTeams}
                  visibleEmployees={effectiveVisibleEmployees}
                  visibleTeams={effectiveVisibleTeams}
                  showPosa={showPosa}
                  showLavoro={showLavoro}
                  showAppuntamento={showAppuntamento}
                  showAppuntamentoCommerciale={showAppuntamentoCommerciale}
                  showMerce={showMerce}
                  showGoogleBusy={showGoogleBusy}
                  showLeaves={showLeaves}
                  showWeather={showWeather}
                  showInterventi={showInterventi}
                  showManutenzioni={
                    showManutenzioni &&
                    permissions.canViewManutenzione &&
                    calendarData.scope === "team"
                  }
                  onToggleEmployee={(id) => {
                    const next = new Set(effectiveVisibleEmployees);
                    if (next.has(id)) next.delete(id);
                    else next.add(id);
                    setVisibleEmployeeIds(next);
                  }}
                  onToggleTeam={(id) => {
                    const next = new Set(effectiveVisibleTeams);
                    if (next.has(id)) next.delete(id);
                    else next.add(id);
                    setVisibleTeamIds(next);
                  }}
                  onToggleAllEmployees={(v) => {
                    setVisibleEmployeeIds(v ? null : new Set());
                  }}
                  onToggleAllTeams={(v) => {
                    setVisibleTeamIds(v ? null : new Set());
                  }}
                  onTogglePosa={(v) => setLayer("showPosa", v)}
                  onToggleLavoro={(v) => setLayer("showLavoro", v)}
                  onToggleAppuntamento={(v) => setLayer("showAppuntamento", v)}
                  onToggleAppuntamentoCommerciale={(v) =>
                    setLayer("showAppuntamentoCommerciale", v)
                  }
                  onToggleMerce={(v) => setLayer("showMerce", v)}
                  onToggleGoogleBusy={(v) => setLayer("showGoogleBusy", v)}
                  onToggleLeaves={(v) => setLayer("showLeaves", v)}
                  onToggleWeather={(v) => setLayer("showWeather", v)}
                  onToggleInterventi={(v) => setLayer("showInterventi", v)}
                  onToggleManutenzioni={(v) => setLayer("showManutenzioni", v)}
                  eventColors={eventColors}
                  onEventColorChange={setEventColor}
                  onResetEventColors={() =>
                    setEventColors(DEFAULT_CALENDAR_EVENT_COLORS)
                  }
                  colorMode={colorMode}
                  onColorModeChange={setColorMode}
                  onTeamColorChange={
                    permissions.canEditSettingsCustomization &&
                    !permissions.solaLettura
                      ? onTeamColorChange
                      : undefined
                  }
                  avvisiPagamento={
                    permissions.canViewScadenzario ? avvisiPagamento : "off"
                  }
                  onAvvisiPagamentoChange={
                    permissions.canViewScadenzario
                      ? setAvvisiPagamento
                      : undefined
                  }
                />
              )}
            </div>
          </SheetContent>
        </Sheet>
      )}

      {/* Filtri su telefono: gli stessi del pannello desktop, in un foglio dal
          basso; da qui si aprono anche livelli e colori. */}
      <PannelloFiltri
        aperto={filtriMobileAperti}
        onAperto={setFiltriMobileAperti}
        attivi={activeFilterCount + Number(!planningView && sourceMode !== "work") + Number(Boolean(search))}
        onAzzera={() => {
          resetFilters();
          if (!planningView) selectSourceMode("work");
        }}
      >
        <GruppoFiltri>
          {!planningView && (
            <SceltaFiltro
              titolo={tr("Contenuti")}
              valore={sourceMode}
              scelte={[
                { value: "work", label: tr("Cantieri") },
                { value: "appointments", label: tr("Appuntamenti") },
                { value: "all", label: tr("Tutto") },
                ...(sourceMode === "custom" ? [{ value: "custom" as const, label: tr("Personalizzati") }] : []),
              ]}
              onScegli={(mode) => { if (mode !== "custom") selectSourceMode(mode); }}
            />
          )}
          <SceltaFiltro titolo={tr("Stato")} valore={statusFilter} onScegli={setStatusFilter} scelte={[
            { value: "all", label: tr("Tutti") },
            ...statuses.map(({ id, name }) => ({ value: id, label: name })),
          ]} />
          <SceltaFiltro titolo={tr("Cliente")} valore={customerFilter} onScegli={setCustomerFilter} scelte={[
            { value: "all", label: tr("Tutti") },
            ...uniqueCustomers.map(({ id, first_name, last_name }) => ({ value: id, label: [last_name, first_name].filter(Boolean).join(" ") || tr("Cliente") })),
          ]} />
          <SceltaFiltro titolo={tr("Operaio")} valore={employeeFilter} onScegli={setEmployeeFilter} scelte={[
            { value: "all", label: tr("Tutti") },
            ...workEmployees.map(({ id, first_name, last_name }) => ({ value: id, label: [last_name, first_name].filter(Boolean).join(" ") || tr("Operaio") })),
          ]} />
          <SceltaFiltro titolo={tr("Squadra")} valore={externalTeamFilter} onScegli={setExternalTeamFilter} scelte={[
            { value: "all", label: tr("Tutte") },
            ...externalTeams.map(({ id, name }) => ({ value: id, label: name })),
          ]} />
          <SceltaFiltro titolo={tr("Responsabile")} valore={assignedToFilter} onScegli={setAssignedToFilter} scelte={[
            { value: "all", label: tr("Tutti") },
            ...assignableWorkUsers.map(({ id, first_name, last_name }) => ({ value: id, label: [last_name, first_name].filter(Boolean).join(" ") || tr("Responsabile") })),
          ]} />
        </GruppoFiltri>
        <Button
          variant="outline"
          size="sm"
          className="min-h-11 w-full gap-1.5"
          onClick={() => {
            setFiltriMobileAperti(false);
            setMobileLayerOpen(true);
          }}
        >
          <Eye className="h-4 w-4" /> {tr("Livelli e colori")}
        </Button>
        <Button variant="ghost" className="min-h-11 w-full gap-1.5" onClick={aggiornaCalendario} disabled={refreshingCalendar || permissions.isLoading}>
          <RefreshCw className={cn("size-4", refreshingCalendar && "animate-spin")} /> {tr("Aggiorna calendario")}
        </Button>
      </PannelloFiltri>

      <div className="flex gap-4">
        <div className="flex-1 min-w-0">
          {isLoading && view !== "month" && view !== "agenda" ? (
            <div className="flex items-center justify-center h-96">
              <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
            </div>
          ) : view === "teams" && canViewTeam ? (
            <CalendarTeamWeekView
              key={`${effectiveCompany?.id}:${user?.id}:${calendarData.scope}`}
              orders={scheduledOrders}
              currentDate={currentDate}
              onDateChange={setCurrentDate}
              calendarScope={calendarData.scope}
              canViewPayments={permissions.canViewScadenzario}
              orderColorFn={orderColorFn}
              employees={workEmployees
                .filter(
                  (e) =>
                    effectiveWorkVisibleEmployeeIds.has(e.id) &&
                    (employeeFilter === "all" || employeeFilter === e.id),
                )
                .map((e) => ({
                  id: e.id,
                  name:
                    [e.first_name, e.last_name].filter(Boolean).join(" ") ||
                    tr("Persona"),
                }))}
              teams={externalTeams.filter(
                (t) =>
                  effectiveVisibleTeams.has(t.id) &&
                  (externalTeamFilter === "all" || externalTeamFilter === t.id),
              )}
            />
          ) : view === "month" || view === "agenda" ? (
            <CalendarMonthView
              isLoading={isLoading || isAppointmentsLoading}
              calendarScope={calendarData.scope}
              key={`${view}:${calendarData.scope}:${view === "agenda" ? visiblePeriod.from : "month"}`}
              presentation={view === "agenda" ? "agenda" : "month"}
              orders={scheduledOrders}
              appointments={filteredAppointments}
              busySlots={showGoogleBusy ? busySlots : []}
              currentDate={currentDate}
              onDateChange={setCurrentDate}
              syncedAppointmentIds={syncedAppointmentIds?.synced}
              hiddenEventTypes={hiddenEventTypes}
              approvedLeaves={showLeaves ? approvedLeaves : []}
              warehouseInfo={warehouseInfoByOrderId}
              weatherForecast={showWeather ? weatherForecast : undefined}
              calendarWeatherMulti={
                showWeather ? calendarWeatherMulti : undefined
              }
              orderWeatherMap={orderWeatherMap}
              interventi={
                showInterventi &&
                (permissions.canViewTickets || permissions.canViewInterventi)
                  ? namedInterventi
                  : []
              }
              manutenzioni={
                showManutenzioni &&
                permissions.canViewManutenzione &&
                calendarData.scope === "team"
                  ? namedManutenzioni
                  : []
              }
              eventColors={eventColors}
              orderColorFn={orderColorFn}
              onOpenDay={(date) => {
                setCurrentDate(date);
                setView("day");
              }}
            />
          ) : view === "week" ? (
            <CalendarWeekView
              calendarScope={calendarData.scope}
              onOpenDay={(date) => {
                setCurrentDate(date);
                setView("day");
              }}
              orders={scheduledOrders}
              appointments={filteredAppointments}
              busySlots={showGoogleBusy ? busySlots : []}
              currentDate={currentDate}
              syncedAppointmentIds={syncedAppointmentIds?.synced}
              hiddenEventTypes={hiddenEventTypes}
              approvedLeaves={showLeaves ? approvedLeaves : []}
              warehouseInfo={warehouseInfoByOrderId}
              weatherForecast={showWeather ? weatherForecast : undefined}
              calendarWeatherMulti={
                showWeather ? calendarWeatherMulti : undefined
              }
              orderWeatherMap={orderWeatherMap}
              interventi={
                showInterventi &&
                (permissions.canViewTickets || permissions.canViewInterventi)
                  ? namedInterventi
                  : []
              }
              manutenzioni={
                showManutenzioni &&
                permissions.canViewManutenzione &&
                calendarData.scope === "team"
                  ? namedManutenzioni
                  : []
              }
              eventColors={eventColors}
              orderColorFn={orderColorFn}
            />
          ) : view === "day" ? (
            <CalendarDayView
              calendarScope={calendarData.scope}
              orders={scheduledOrders}
              appointments={filteredAppointments}
              busySlots={showGoogleBusy ? busySlots : []}
              currentDate={currentDate}
              syncedAppointmentIds={syncedAppointmentIds?.synced}
              hiddenEventTypes={hiddenEventTypes}
              approvedLeaves={showLeaves ? approvedLeaves : []}
              warehouseInfo={warehouseInfoByOrderId}
              weatherForecast={showWeather ? weatherForecast : undefined}
              calendarWeatherMulti={
                showWeather ? calendarWeatherMulti : undefined
              }
              orderWeatherMap={orderWeatherMap}
              interventi={
                showInterventi &&
                (permissions.canViewTickets || permissions.canViewInterventi)
                  ? namedInterventi
                  : []
              }
              manutenzioni={
                showManutenzioni &&
                permissions.canViewManutenzione &&
                calendarData.scope === "team"
                  ? namedManutenzioni
                  : []
              }
              eventColors={eventColors}
              orderColorFn={orderColorFn}
            />
          ) : view === "heatmap" ? (
            <CalendarHeatmapView
              key={`${effectiveCompany?.id}:${user?.id}:${calendarData.scope}`}
              orders={scheduledOrders}
              currentDate={currentDate}
              onDateChange={setCurrentDate}
              orderColorFn={orderColorFn}
              employees={workEmployees.filter(
                (e) =>
                  effectiveWorkVisibleEmployeeIds.has(e.id) &&
                  (employeeFilter === "all" || employeeFilter === e.id),
              )}
              calendarScope={calendarData.scope}
              teams={externalTeams.filter(
                (t) =>
                  effectiveVisibleTeams.has(t.id) &&
                  (externalTeamFilter === "all" || externalTeamFilter === t.id),
              )}
            />
          ) : (
            <CalendarGanttView
              zoom={ganttZoom}
              onZoomChange={setGanttZoom}
              orders={scheduledOrders}
              currentDate={currentDate}
              onDateChange={setCurrentDate}
              orderColorFn={orderColorFn}
              calendarScope={calendarData.scope}
            />
          )}
          {isMobile && !planningView && <LegendaCalendario className="mt-3" voci={vociLegenda} nascosti={nascosti} onMostraTutto={mostraTutto} />}
        </div>

        {!isMobile && (
          <Sheet open={layerPanelOpen} onOpenChange={setLayerPanelOpen}>
            <SheetContent
              side="right"
              className="w-full sm:max-w-md overflow-y-auto"
            >
              <SheetHeader>
                <SheetTitle>
                  {planningView
                    ? tr("Risorse della pianificazione")
                    : tr("Fonti e risorse")}
                </SheetTitle>
                <SheetDescription>
                  {tr("Scegli cosa mostrare. I filtri rispettano sempre i tuoi permessi.")}
                </SheetDescription>
              </SheetHeader>
              <div className="mt-4">
                {planningView ? (
                  <CalendarPlanningResourcePanel
                    employees={workEmployees}
                    teams={externalTeams}
                    visibleEmployees={effectiveVisibleEmployees}
                    visibleTeams={effectiveVisibleTeams}
                    onEmployee={(id) => {
                      const selected = new Set(effectiveVisibleEmployees);
                      if (selected.has(id)) selected.delete(id);
                      else selected.add(id);
                      setVisibleEmployeeIds(selected);
                    }}
                    onTeam={(id) => {
                      const selected = new Set(effectiveVisibleTeams);
                      if (selected.has(id)) selected.delete(id);
                      else selected.add(id);
                      setVisibleTeamIds(selected);
                    }}
                    onAllEmployees={(value) =>
                      setVisibleEmployeeIds(value ? null : new Set())
                    }
                    onAllTeams={(value) =>
                      setVisibleTeamIds(value ? null : new Set())
                    }
                    colorMode={colorMode}
                    onColorMode={setColorMode}
                    showColors={view === "gantt"}
                    canManageResources={permissions.canViewPersone}
                  />
                ) : (
                  <CalendarLayerPanel
                    allowCompanySources={calendarData.scope === "team"}
                    employees={workEmployees}
                    externalTeams={externalTeams}
                    visibleEmployees={effectiveVisibleEmployees}
                    visibleTeams={effectiveVisibleTeams}
                    showPosa={showPosa}
                    showLavoro={showLavoro}
                    showAppuntamento={showAppuntamento}
                    showAppuntamentoCommerciale={showAppuntamentoCommerciale}
                    showMerce={showMerce}
                    showGoogleBusy={showGoogleBusy}
                    showLeaves={showLeaves}
                    showWeather={showWeather}
                    showInterventi={showInterventi}
                    showManutenzioni={
                      showManutenzioni &&
                      permissions.canViewManutenzione &&
                      calendarData.scope === "team"
                    }
                    onToggleEmployee={(id) => {
                      const next = new Set(effectiveVisibleEmployees);
                      if (next.has(id)) next.delete(id);
                      else next.add(id);
                      setVisibleEmployeeIds(next);
                    }}
                    onToggleTeam={(id) => {
                      const next = new Set(effectiveVisibleTeams);
                      if (next.has(id)) next.delete(id);
                      else next.add(id);
                      setVisibleTeamIds(next);
                    }}
                    onToggleAllEmployees={(v) => {
                      setVisibleEmployeeIds(v ? null : new Set());
                    }}
                    onToggleAllTeams={(v) => {
                      setVisibleTeamIds(v ? null : new Set());
                    }}
                    onTogglePosa={(v) => setLayer("showPosa", v)}
                    onToggleLavoro={(v) => setLayer("showLavoro", v)}
                    onToggleAppuntamento={(v) =>
                      setLayer("showAppuntamento", v)
                    }
                    onToggleAppuntamentoCommerciale={(v) =>
                      setLayer("showAppuntamentoCommerciale", v)
                    }
                    onToggleMerce={(v) => setLayer("showMerce", v)}
                    onToggleGoogleBusy={(v) => setLayer("showGoogleBusy", v)}
                    onToggleLeaves={(v) => setLayer("showLeaves", v)}
                    onToggleWeather={(v) => setLayer("showWeather", v)}
                    onToggleInterventi={(v) => setLayer("showInterventi", v)}
                    onToggleManutenzioni={(v) =>
                      setLayer("showManutenzioni", v)
                    }
                    eventColors={eventColors}
                    onEventColorChange={setEventColor}
                    onResetEventColors={() =>
                      setEventColors(DEFAULT_CALENDAR_EVENT_COLORS)
                    }
                    colorMode={colorMode}
                    onColorModeChange={setColorMode}
                    onTeamColorChange={
                      permissions.canEditSettingsCustomization &&
                      !permissions.solaLettura
                        ? onTeamColorChange
                        : undefined
                    }
                    avvisiPagamento={
                      permissions.canViewScadenzario ? avvisiPagamento : "off"
                    }
                    onAvvisiPagamentoChange={
                      permissions.canViewScadenzario
                        ? setAvvisiPagamento
                        : undefined
                    }
                  />
                )}
              </div>
            </SheetContent>
          </Sheet>
        )}
      </div>

      </>}

      <AppointmentDialog
        open={appointmentDialogOpen}
        onOpenChange={(open) => {
          setAppointmentDialogOpen(open);
          if (!open) setEditingAppointment(null);
        }}
        appointment={editingAppointment}
        defaultDate={isMobile ? giornoMappa : undefined}
        // Da «Il mio calendario» l'appuntamento è mio: senza assegnatario, salvato spariva
        // dalla vista (che mostra solo i propri), come se non fosse stato creato.
        defaultAssignedTo={calendarData.scope === "personal" ? user?.id ?? null : null}
        hideMarketingFields
        onSaved={() => {
          queryClient.invalidateQueries({ queryKey: ["appointments"] });
        }}
        showOrderSelect={true}
      />

      {/* M13 — Drawer ordini non pianificati */}
      <Sheet open={unplannedOpen} onOpenChange={setUnplannedOpen}>
        <SheetContent side="right" className="w-full sm:max-w-md flex flex-col">
          <SheetHeader>
            <SheetTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-destructive" />
              {tr("Da pianificare ({n})", { n: unplannedOrders.length })}
            </SheetTitle>
            <SheetDescription>
              {tr("Commesse senza date operative o con lavorazioni ancora da pianificare.")}
            </SheetDescription>
          </SheetHeader>
          <div className="mt-4 space-y-2 overflow-y-auto flex-1">
            {unplannedOrders.map((order) => (
              <div
                key={order.id}
                className="border rounded-lg p-3 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="font-medium text-sm">
                    {order.order_code ? `${order.order_code} · ` : ""}
                    {getPersonName(
                      order.customer?.first_name,
                      order.customer?.last_name,
                      tr("Cliente non associato"),
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground truncate">
                    {order.description}
                  </p>
                  {order.work_phases?.some(
                    (p) => !p.start_date && p.status !== "completata",
                  ) && (
                    <p className="mt-1 text-[11px] text-orange-800">
                      {tr("{n} lavorazioni senza data", {
                        n: order.work_phases.filter(
                          (p) => !p.start_date && p.status !== "completata",
                        ).length,
                      })}
                    </p>
                  )}
                </div>
                <Link
                  to={`/azienda/ordini/${order.id}`}
                  onClick={() => setUnplannedOpen(false)}
                  className="shrink-0"
                >
                  <Button size="sm" variant="outline" className="gap-1.5">
                    <CalendarIcon className="h-3.5 w-3.5" />
                    {tr("Pianifica")}
                  </Button>
                </Link>
              </div>
            ))}
            {unplannedOrders.length === 0 && (
              <p className="text-center text-muted-foreground text-sm py-8">
                {tr("Tutti gli ordini hanno una data pianificata.")}
              </p>
            )}
          </div>
        </SheetContent>
      </Sheet>
      <CalendarConflictsPanel
        open={conflictsOpen}
        onOpenChange={setConflictsOpen}
        groups={conflictGroups}
        onAppointment={(id) => {
          const appointment = enrichedAppointments.find((a) => a.id === id);
          if (!appointment || appointment.riservato) return;
          setEditingAppointment(mapAppointmentToEditData(appointment));
          setAppointmentDialogOpen(true);
        }}
      />
    </PaginaAzienda>
    </ProgrammazioneCalendarioContext.Provider>
  );
}

export default function Calendar({ sceltaCalendario }: { /** Telefono: «Lavori | Commerciali», sotto il titolo. */ sceltaCalendario?: ReactNode } = {}) {
  const t = useT();
  const { user, effectiveCompany } = useAuth();
  const permissions = usePermissions();
  if (!user?.id || permissions.isLoading)
    return <Skeleton className="h-72 w-full" />;
  if (!effectiveCompany?.id)
    return (
      <p className="text-sm text-muted-foreground">
        {t("Seleziona un’azienda per aprire il calendario.")}
      </p>
    );
  if (!permissions.canViewCalendar)
    return (
      <p role="alert" className="text-sm text-muted-foreground">
        {t("Non hai accesso al calendario aziendale.")}
      </p>
    );
  return (
    <ErrorBoundary title={t("Errore nel calendario")}>
      <CalendarInner key={`${effectiveCompany.id}:${user.id}`} sceltaCalendario={sceltaCalendario} />
    </ErrorBoundary>
  );
}
