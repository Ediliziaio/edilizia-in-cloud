import { useMemo, useState, useRef, useEffect } from "react";
import { format, isSameDay, parseISO, isToday } from "date-fns";
import { partiOraRoma, oraRomaHM } from "@/lib/oraLocaleCalendario";
import { DndContext, DragOverlay, MouseSensor, TouchSensor, useSensors, useSensor, type DragEndEvent, type DragStartEvent } from "@dnd-kit/core";
import { cn } from "@/lib/utils";
import { Car, AlertTriangle, MapPinOff, User, Calendar as CalendarIcon, Video } from "lucide-react";
import type { MarketingAppointment, TravelLeg } from "@/types/marketingCalendar";
import type { GoogleBusySlot } from "@/types/calendar";
import { buildTimeSlots, buildColorMap, timeToMin, computeOverlapLayout } from "@/lib/marketingCalendarConstants";
import DraggableAppointment from "./DraggableAppointment";
import DroppableSlot from "./DroppableSlot";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  date: Date;
  appointments: MarketingAppointment[];
  calendarIds: string[];
  onClickAppointment: (apt: MarketingAppointment) => void;
  onClickSlot: (date: Date, hour: number, minute?: number) => void;
  travelLegs?: TravelLeg[];
  onDropAppointment?: (id: string, newDate: string, newTime: string) => void;
  slotDurationMinutes?: number;
  onResizeAppointment?: (id: string, newEndTime: string) => void;
  busySlots?: GoogleBusySlot[];
  onClickBusySlot?: (slot: GoogleBusySlot) => void;
  /** Colori per calendario calcolati a monte (rispettano marketing_calendars.color) */
  colorMap?: Record<string, string>;
  /** Appuntamenti della stessa persona che si accavallano: segnati in arancio. */
  conflitti?: Set<string>;
}

const SLOT_HEIGHT: Record<number, { className: string; px: number }> = {
  60: { className: "h-16", px: 64 },
  30: { className: "h-8", px: 32 },
  15: { className: "h-6", px: 24 },
};

function getSlotHeight(minutes: number) {
  return SLOT_HEIGHT[minutes] || SLOT_HEIGHT[30];
}


export default function MarketingCalendarDayView({
  date,
  appointments,
  calendarIds,
  onClickAppointment,
  onClickSlot,
  travelLegs = [],
  onDropAppointment,
  slotDurationMinutes = 30,
  onResizeAppointment,
  busySlots = [],
  onClickBusySlot,
  colorMap: colorMapProp,
  conflitti,
}: Props) {
  const tr = useT();
  const internalColorMap = useMemo(() => buildColorMap(calendarIds), [calendarIds]);
  const colorMap = colorMapProp ?? internalColorMap;
  const justDragged = useRef(false);
  const [activeApt, setActiveApt] = useState<MarketingAppointment | null>(null);
  const slotInfo = getSlotHeight(slotDurationMinutes);
  const pxPerMinute = slotInfo.px / slotDurationMinutes;

  // Mouse 5px + Touch long-press 180ms (vedi MonthView): lo scroll col dito
  // sopra un appuntamento non deve riprogrammarlo.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 8 } })
  );

  const timeSlots = useMemo(() => buildTimeSlots(slotDurationMinutes), [slotDurationMinutes]);

  const dayAppointments = useMemo(
    () => appointments.filter((a) => isSameDay(parseISO(a.appointment_date), date)),
    [appointments, date]
  );

  // Layout sovrapposizioni stile Google Calendar: appuntamenti che condividono la
  // stessa fascia vengono affiancati (mezza/un terzo larghezza). Solo quelli con
  // un orario di inizio; gli altri (senza orario) restano a piena larghezza.
  const overlapLayout = useMemo(() => {
    const dayStr = format(date, "yyyy-MM-dd");
    // Appuntamenti + blocchi Google/Apple/Outlook nello STESSO calcolo colonne:
    // così un blocco (es. "Pausa pranzo") e un appuntamento alla stessa ora si
    // affiancano in due colonne, invece di sovrapporsi (blocco come sfondo).
    const timed = dayAppointments
      .filter((a) => a.appointment_time)
      .map((a) => {
        const start = timeToMin(a.appointment_time!);
        const end = a.appointment_end_time ? timeToMin(a.appointment_end_time) : start + slotDurationMinutes;
        return { id: a.id, start, end: Math.max(end, start + 1) };
      });
    const busyTimed = busySlots
      .filter((s) => !s.is_all_day)
      .map((s) => {
        const inizio = partiOraRoma(s.start_at);
        if (inizio.data !== dayStr) return null;
        const start = timeToMin(inizio.hm);
        const end = timeToMin(oraRomaHM(s.end_at));
        return { id: `busy-${s.id}`, start, end: Math.max(end, start + 1) };
      })
      .filter((x): x is { id: string; start: number; end: number } => x !== null);
    return computeOverlapLayout([...timed, ...busyTimed]);
  }, [dayAppointments, busySlots, slotDurationMinutes, date]);

  const travelLegMap = useMemo(() => {
    const map: Record<string, TravelLeg> = {};
    travelLegs.forEach((leg) => { map[leg.toId] = leg; });
    return map;
  }, [travelLegs]);

  const getBusySlotsForHour = (slotTime: string): GoogleBusySlot[] => {
    const slotStart = timeToMin(slotTime);
    const slotEnd = slotStart + slotDurationMinutes;
    const dayStr = format(date, "yyyy-MM-dd");
    return busySlots.filter((s) => {
      if (s.is_all_day) return false;
      const inizio = partiOraRoma(s.start_at);
      if (inizio.data !== dayStr) return false;
      const sMin = timeToMin(inizio.hm);
      const eMin = timeToMin(oraRomaHM(s.end_at));
      return sMin < slotEnd && eMin > slotStart;
    });
  };

  const getAppointmentsForSlot = (slotTime: string) => {
    const slotStart = timeToMin(slotTime);
    const slotEnd = slotStart + slotDurationMinutes;
    return dayAppointments.filter((a) => {
      if (!a.appointment_time) return slotTime === "09:00";
      const aptMin = timeToMin(a.appointment_time);
      return aptMin >= slotStart && aptMin < slotEnd;
    });
  };

  /** Get precise height in px based on actual duration */
  const getHeightPx = (apt: MarketingAppointment): number | undefined => {
    if (!apt.appointment_time) return undefined;
    const startMin = timeToMin(apt.appointment_time);
    if (apt.appointment_end_time) {
      const endMin = timeToMin(apt.appointment_end_time);
      if (endMin > startMin) {
    return (endMin - startMin) * pxPerMinute;
      }
    }
    return undefined;
  };

  /** Get top offset within the slot in px */
  const getTopOffsetPx = (apt: MarketingAppointment, slotTime: string): number => {
    if (!apt.appointment_time) return 0;
    const aptMin = timeToMin(apt.appointment_time);
    const slotMin = timeToMin(slotTime);
    const offset = aptMin - slotMin;
    if (offset <= 0) return 0;
    return offset * pxPerMinute;
  };

  const todayFlag = isToday(date);
  const dateStr = format(date, "yyyy-MM-dd");

  // Current time indicator (Google Calendar red line)
  const [nowTick, setNowTick] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNowTick(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  const nowMinutes = nowTick.getHours() * 60 + nowTick.getMinutes();
  const firstSlotMinutes = useMemo(() => {
    if (timeSlots.length === 0) return 0;
    const [h, m] = timeSlots[0].split(":").map(Number);
    return h * 60 + (m || 0);
  }, [timeSlots]);
  const totalSlotMinutes = timeSlots.length * slotDurationMinutes;
  const isNowInRange = todayFlag && nowMinutes >= firstSlotMinutes && nowMinutes <= firstSlotMinutes + totalSlotMinutes;
  const nowTopPx = isNowInRange ? (nowMinutes - firstSlotMinutes) * pxPerMinute : -1;

  // Si apre sull'ora di adesso; negli altri giorni sulle 7:30. Poi non si muove più da solo.
  const riquadro = useRef<HTMLDivElement>(null);
  const periodo = format(date, "yyyy-MM-dd");
  useEffect(() => {
    const da = todayFlag ? nowMinutes - 60 : 450;
    if (riquadro.current) riquadro.current.scrollTop = Math.max(0, (da - firstSlotMinutes) * pxPerMinute);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periodo, slotDurationMinutes]);

  const handleDragStart = (event: DragStartEvent) => {
    const apt = (event.active.data.current as any)?.appointment as MarketingAppointment;
    setActiveApt(apt || null);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveApt(null);
    const { active, over } = event;
    if (!over || !onDropAppointment) return;
    justDragged.current = true;
    setTimeout(() => { justDragged.current = false; }, 200);
    const aptId = (active.id as string).replace("apt-", "");
    const overId = over.id as string;
    if (!overId.startsWith("slot-")) return;
    const match = overId.match(/^slot-\d{4}-\d{2}-\d{2}-(\d{2}:\d{2})$/);
    if (!match) return;
    onDropAppointment(aptId, dateStr, match[1]);
  };

  return (
    <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
      <div ref={riquadro} className="relative isolate flex-1 overflow-auto rounded-lg border bg-background">
        {/* Header */}
        <div className="grid grid-cols-[60px_1fr] border-b sticky top-0 z-30 bg-background">
          <div className="sticky left-0 z-10 border-r bg-background" />
          <div className={cn("p-2 text-center", todayFlag && "bg-primary/5")}>
            <div className={cn(
              "text-[10px] uppercase tracking-wide font-medium",
              todayFlag ? "text-primary" : "text-muted-foreground"
            )}>
              {format(date, "EEEE", { locale: dateFnsCampo() })}
            </div>
            <div
              className={cn(
                "text-base font-semibold mt-0.5 w-9 h-9 flex items-center justify-center mx-auto rounded-full transition-colors",
                todayFlag
                  ? "bg-orange-600 text-white"
                  : "text-foreground"
              )}
            >
              {format(date, "d")}
            </div>
          </div>
        </div>

        {/* Grid */}
        <div className="grid grid-cols-[60px_1fr] relative">
          {/* Current time indicator (Google Calendar red line) */}
          {isNowInRange && (
            <>
              <div
                className="absolute pointer-events-none z-[15]"
                style={{
                  top: `${nowTopPx}px`,
                  left: "60px",
                  right: 0,
                  height: "2px",
                }}
              >
                <div className="relative h-full">
                  <span
                    aria-hidden
                    className="absolute -left-1 -top-1 h-2.5 w-2.5 rounded-full segno-marchio bg-orange-600"
                  />
                  <div className="h-full w-full segno-marchio bg-orange-600" />
                </div>
              </div>
              <div
                className="absolute pointer-events-none z-[25] rounded segno-marchio bg-orange-600 px-1 text-[10px] font-semibold tabular-nums text-white"
                style={{
                  top: `${nowTopPx - 7}px`,
                  left: "2px",
                }}
              >
                {format(nowTick, "HH:mm")}
              </div>
            </>
          )}
          {timeSlots.map((slotTime) => {
            const isHour = slotTime.endsWith(":00");
            const [h, m] = slotTime.split(":").map(Number);
            const slotApts = getAppointmentsForSlot(slotTime);
            const slotBusy = getBusySlotsForHour(slotTime);
            const showLabel = slotDurationMinutes >= 60 || isHour;
            return (
              <div key={slotTime} className="contents">
                <div className={cn(
                  "sticky left-0 z-20 flex items-start justify-end border-r bg-background p-1 pr-2 pt-0 text-right text-xs tabular-nums text-muted-foreground",
                  slotInfo.className,
                )}>
                  {showLabel && !(isNowInRange && Math.abs(timeToMin(slotTime) - nowMinutes) < 12) && <span className={cn(slotTime !== timeSlots[0] && "-mt-2")}>{slotTime}</span>}
                </div>
                <DroppableSlot
                  id={`slot-${dateStr}-${slotTime}`}
                  className={cn(
                    "p-0.5 cursor-pointer hover:bg-muted/30 transition-colors relative",
                    slotInfo.className,
                    isHour ? "border-b" : "border-b border-dashed border-border/40",
                    todayFlag && "bg-primary/[0.02]"
                  )}
                  onClick={() => { if (!justDragged.current) onClickSlot(date, h, m); }}
                >
                  {/* 2026-05-27: busy slots Google in blu (brand) + Apple in zinc.
                      2026-06-14: ora cliccabili e con etichetta visibile (icona +
                      fascia oraria + titolo) — prima erano solo una velatura senza
                      testo, illeggibili in vista giorno/settimana. Il click apre il
                      dettaglio dell'evento esterno. */}
                  {slotBusy.map((busy, bi) => {
                    const isApple = busy.provider === "apple";
                    const isOutlook = busy.provider === "outlook";
                    const startHM = oraRomaHM(busy.start_at);
                    const endHM = oraRomaHM(busy.end_at);
                    // L'etichetta va mostrata solo nella cella in cui l'evento INIZIA,
                    // così un evento multi-slot non ripete il titolo in ogni sotto-cella.
                    const sMin = timeToMin(startHM);
                    const cellMin = timeToMin(slotTime);
                    const isStartCell = sMin >= cellMin && sMin < cellMin + slotDurationMinutes;
                    const label = busy.summary || (isApple ? tr("Occupato (Apple)") : isOutlook ? tr("Occupato (Outlook)") : tr("Occupato"));
                    // Il blocco condivide le colonne con gli appuntamenti: se si
                    // sovrappone a un appuntamento, occupa la sua colonna (affiancato)
                    // invece di stendersi a tutta larghezza dietro.
                    const busyPlacement = overlapLayout.get(`busy-${busy.id}`);
                    const busyCols = busyPlacement?.columnsCount ?? 1;
                    const busyCol = busyPlacement?.column ?? 0;
                    const busyUseCols = busyCols > 1;
                    const busyStyle = busyUseCols
                      ? { left: `calc(${(busyCol * 100) / busyCols}% + 1px)`, width: `calc(${100 / busyCols}% - 2px)` }
                      : { left: 0, right: 0 };
                    return (
                      <button
                        type="button"
                        key={`busy-${busy.id}-${bi}`}
                        onClick={(e) => { e.stopPropagation(); onClickBusySlot?.(busy); }}
                        title={`${busy.summary || tr("Occupato")} · ${startHM}–${endHM} (${isApple ? "Apple" : isOutlook ? "Outlook" : "Google"} Calendar)`}
                        style={busyStyle}
                        className={cn(
                          "absolute top-0 bottom-0 z-0 flex flex-col items-start overflow-hidden border-l-2 px-1 py-0.5 text-left transition-colors",
                          isApple
                            ? "border-zinc-400/70 bg-zinc-100/70 hover:bg-zinc-200/80 dark:bg-zinc-800/30"
                            : isOutlook
                              ? "border-indigo-500/70 bg-indigo-100/70 hover:bg-indigo-200/80 dark:bg-indigo-900/30"
                              : "border-blue-500/70 bg-blue-100/70 hover:bg-blue-200/80 dark:bg-blue-900/30"
                        )}
                      >
                        {isStartCell && (
                          <span className={cn(
                            "flex max-w-full items-center gap-1 text-[10px] font-medium leading-tight",
                            isApple ? "text-zinc-700 dark:text-zinc-300" : isOutlook ? "text-indigo-800 dark:text-indigo-200" : "text-blue-800 dark:text-blue-200"
                          )}>
                            <CalendarIcon className="h-2.5 w-2.5 shrink-0" />
                            <span className="truncate">{startHM}–{endHM} · {label}</span>
                          </span>
                        )}
                      </button>
                    );
                  })}
                  {slotApts.map((apt) => {
                    const leg = travelLegMap[apt.id];
                    // Videochiamata: l'"indirizzo" è il link Meet, non un luogo fisico.
                    // meeting_provider vale "none" quando non è una call → va escluso.
                    const aptMeetingProvider = (apt as any).meeting_provider as string | null;
                    const isVideocall = !!(apt as any).meeting_url || (!!aptMeetingProvider && aptMeetingProvider !== "none");
                    const hasNoCoords = apt.lat == null || apt.lng == null;
                    const heightPx = getHeightPx(apt);
                    const topOffset = getTopOffsetPx(apt, slotTime);
                    const placement = overlapLayout.get(apt.id);

                    return (
                      <DraggableAppointment
                        key={apt.id}
                        appointment={apt}
                        onResize={onResizeAppointment}
                        onResizeEnd={() => { justDragged.current = true; setTimeout(() => { justDragged.current = false; }, 200); }}
                        slotDurationMinutes={slotDurationMinutes}
                        slotHeightPx={slotInfo.px}
                        startTime={apt.appointment_time?.slice(0, 5)}
                        spanHeight={heightPx}
                        topOffsetPx={topOffset}
                        column={placement?.column}
                        columnsCount={placement?.columnsCount}
                      >
                        <div className="h-full relative">
                          {leg && (
                            <div
                              className={cn(
                                "flex items-center gap-1 text-[10px] leading-tight px-1.5 py-0.5 rounded mb-0.5",
                                leg.isLate
                                  ? "bg-destructive/10 text-destructive border border-destructive/30"
                                  : "bg-muted/50 text-muted-foreground"
                              )}
                            >
                              <Car className="h-3 w-3 shrink-0" />
                              <span>{leg.duration_text} • {leg.distance_text}</span>
                              {leg.isLate && (
                                <span className="flex items-center gap-0.5 ml-auto font-medium">
                                  <AlertTriangle className="h-3 w-3" />
                                  +{leg.delayMinutes} {tr("min")}
                                </span>
                              )}
                            </div>
                          )}
                          <div
                            onClick={(e) => {
                              e.stopPropagation();
                              onClickAppointment(apt);
                            }}
                            className={cn(
                              "flex flex-col text-[11px] leading-tight px-2 py-1 rounded-md border-l-[3px] cursor-pointer hover:brightness-95 transition-all mb-0.5 shadow-sm",
                              heightPx ? "h-full overflow-hidden" : "",
                              apt.is_blocked_slot
                                ? "bg-muted/60 border-dashed border-muted-foreground/50 text-muted-foreground italic"
                                : apt.calendar_id && colorMap[apt.calendar_id]
                                  ? colorMap[apt.calendar_id]
                                  : "bg-blue-50 dark:bg-blue-950/40 border-blue-500 text-blue-900 dark:text-blue-100",
                              // Annullato: spento e barrato — vedi WeekView.
                              apt.status === "annullato" && "opacity-50 saturate-50 line-through",
                              conflitti?.has(apt.id) && "ring-1 ring-inset ring-orange-500"
                            )}
                            title={
                              isVideocall
                                ? tr("{titolo} · Videochiamata (Google Meet)", { titolo: apt.title })
                                : hasNoCoords && !apt.is_blocked_slot
                                  ? tr("{titolo} · Indirizzo mancante", { titolo: apt.title })
                                  : apt.title
                            }
                          >
                            <div className="flex items-center gap-1 min-w-0">
                              {isVideocall ? (
                                <Video className="h-3 w-3 shrink-0 text-blue-600 dark:text-blue-400" />
                              ) : hasNoCoords && !apt.is_blocked_slot ? (
                                <MapPinOff className="h-3 w-3 shrink-0 text-orange-600" />
                              ) : null}
                              <span className="truncate min-w-0 flex-1">
                                {apt.appointment_time && (
                                  <span className="font-semibold">{apt.appointment_time.slice(0, 5)} </span>
                                )}
                                <span className="font-medium">{apt.title}</span>
                                {apt.appointment_end_time && (
                                  <span className="text-[10px] opacity-70"> – {apt.appointment_end_time.slice(0, 5)}</span>
                                )}
                              </span>
                            </div>
                            {!apt.is_blocked_slot && (apt as any).contact_name && (heightPx == null || heightPx >= 40) && (
                              <div className="flex items-center gap-1 mt-0.5 opacity-80 truncate">
                                <User className="h-2.5 w-2.5 shrink-0" />
                                <span className="truncate text-[10px] font-medium">
                                  {(apt as any).contact_name}
                                </span>
                              </div>
                            )}
                            {!apt.is_blocked_slot && (apt as any).assigned_name && (heightPx == null || heightPx >= 55) && (
                              <div className="flex items-center gap-1 opacity-70 truncate">
                                <span className="inline-flex items-center justify-center h-3 w-3 rounded-full bg-current/15 text-[8px] font-bold shrink-0">
                                  {(apt as any).assigned_name.charAt(0).toUpperCase()}
                                </span>
                                <span className="truncate text-[10px]">
                                  {(apt as any).assigned_name}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>
                      </DraggableAppointment>
                    );
                  })}
                </DroppableSlot>
              </div>
            );
          })}
        </div>
      </div>

      <DragOverlay>
        {activeApt && (
          <div className="bg-primary/90 text-primary-foreground text-xs px-2 py-1 rounded shadow-lg max-w-[200px] truncate">
            {activeApt.appointment_time && (
              <span className="font-medium">{activeApt.appointment_time.slice(0, 5)} </span>
            )}
            {activeApt.title}
          </div>
        )}
      </DragOverlay>
    </DndContext>
  );
}
