import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { format, isSameDay, parseISO } from "date-fns";
import { useQueryClient } from "@tanstack/react-query";
import {
  DndContext, MouseSensor, TouchSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors,
  type CollisionDetection, type DragEndEvent, type DragMoveEvent,
} from "@dnd-kit/core";
import {
  AlertTriangle, CalendarClock, Car, Check, ChevronDown, ChevronUp, Hammer, Loader2, Package, Palmtree,
  Settings, Wrench, type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { AppointmentDialog, type AppointmentData } from "@/components/appointments/AppointmentDialog";
import { useAuth } from "@/contexts/AuthContext";
import { useIsMobile } from "@/hooks/use-mobile";
import { useOperativeTravelLegs } from "@/hooks/useOperativeTravelLegs";
import { usePermissions } from "@/hooks/usePermissions";
import type { LocationWeatherDay, MultiLocationWeather, WeatherDay } from "@/hooks/useWeatherForecast";
import { supabase } from "@/integrations/supabase/client";
import { calendarEventKey, calendarEventKind, calendarEventPeople, calendarEventPlace, calendarEventTitle } from "@/lib/calendar/eventDetails";
import { buildCalendarEvents, type CalendarEvent } from "@/lib/calendar/events";
import {
  accavallatiPersona, dividiGiorno, minutiOra, oraMinuti, orarioSpostato, oreGriglia, type Blocco,
} from "@/lib/calendar/griglia";
import {
  APPOINTMENT_ICONS, DEFAULT_CALENDAR_EVENT_COLORS, appuntamentoAnnullato, etichettaCommessa,
  mapAppointmentToEditData, type CalendarEventColors,
} from "@/lib/calendarUtils";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { computeOverlapLayout } from "@/lib/marketingCalendarConstants";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { commessaModificata } from "@/lib/programmazione/aggiornaCalendario";
import { queryKeys } from "@/lib/queryKeys";
import { cn } from "@/lib/utils";
import type {
  ApprovedLeave, CalendarAppointment, CalendarIntervento, CalendarManutenzione, CalendarOrder, CalendarScope,
  CalendarWarehouseInfo, GoogleBusySlot,
} from "@/types/calendar";
import { useAvvisoImpegnato } from "./AvvisoImpegnato";
import { CalendarDayDetailsDialog } from "./CalendarDayDetailsDialog";
import { EditOrderDatesDialog } from "./EditOrderDatesDialog";
import { WeatherBadge, WeatherBadgeMulti } from "./WeatherBadge";

const ORA_PX = 56;
const PX_MINUTO = ORA_PX / 60;
/** Gli impegni di tutto il giorno in vista prima di «+N altri»: gli orari non devono finire fuori schermo. */
const RIGHE_SETTIMANA = 4;
const RIGHE_GIORNO = 9;

export interface GrigliaOrariaProps {
  calendarScope?: CalendarScope;
  orders: CalendarOrder[];
  appointments?: CalendarAppointment[];
  busySlots?: GoogleBusySlot[];
  approvedLeaves?: ApprovedLeave[];
  interventi?: CalendarIntervento[];
  manutenzioni?: CalendarManutenzione[];
  syncedAppointmentIds?: Set<string>;
  hiddenEventTypes?: Set<string>;
  warehouseInfo?: Map<string, CalendarWarehouseInfo>;
  weatherForecast?: Map<string, WeatherDay>;
  calendarWeatherMulti?: MultiLocationWeather;
  orderWeatherMap?: Map<string, {
    weather?: LocationWeatherDay; distanceKm?: number; durationMin?: number; durationLabel?: string; address?: string;
  }>;
  eventColors?: CalendarEventColors;
  orderColorFn?: (order: CalendarOrder) => string;
  onOpenDay?: (giorno: Date) => void;
}

interface DatiTrascinati {
  eventType: "order" | "appointment";
  id: string;
  label: string;
  date: string;
  /** Con un orario il trascinamento cambia anche l'ora. */
  ora?: string | null;
}

const ICONE: Partial<Record<CalendarEvent["type"], LucideIcon>> = {
  posa: Hammer, lavoro: Wrench, merce: Package, intervento: Wrench, manutenzione: Settings, leave: Palmtree,
};
const icona = (e: CalendarEvent) =>
  (e.appointment ? APPOINTMENT_ICONS[e.appointment.appointment_type] : ICONE[e.type]) ?? CalendarClock;

/** Fondo pieno più tinta: due blocchi vicini non si leggono uno attraverso l'altro, nemmeno col tema scuro. */
const tinta = (colore: string): CSSProperties => ({
  backgroundImage: `linear-gradient(${colore}26, ${colore}26)`, borderLeftColor: colore,
});
const nomeDi = (p?: { first_name: string; last_name: string } | null) =>
  p ? [p.first_name, p.last_name].filter(Boolean).join(" ") : "";

/** Sopra la griglia oraria conta la colonna del giorno; la riga «Tutto il giorno» accetta solo ciò che non ha un orario. */
const collisione: CollisionDetection = (args) => {
  const conOra = !!(args.active.data.current as DatiTrascinati | undefined)?.ora;
  return pointerWithin({
    ...args,
    droppableContainers: args.droppableContainers.filter((c) => !conOra || !String(c.id).endsWith("-tutto")),
  });
};

function Trascinabile({ id, dati, disabled, className, style, children }: {
  id: string; dati: DatiTrascinati; disabled: boolean; className?: string; style?: CSSProperties; children: ReactNode;
}) {
  const { attributes, listeners, setNodeRef, isDragging, transform } = useDraggable({ id, data: dati, disabled });
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      tabIndex={-1}
      role={undefined}
      className={cn(className, !disabled && "cursor-grab", isDragging && "z-40 cursor-grabbing opacity-90 shadow-lg")}
      style={{ ...style, ...(transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : {}) }}
    >
      {children}
    </div>
  );
}

function ColonnaGiorno({ id, className, style, children }: { id: string; className?: string; style?: CSSProperties; children: ReactNode }) {
  const { isOver, setNodeRef } = useDroppable({ id });
  return <div ref={setNodeRef} className={cn(className, isOver && "bg-primary/5")} style={style}>{children}</div>;
}

/** L'ora corrente, aggiornata ogni minuto. */
function useAdesso() {
  const [adesso, setAdesso] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setAdesso(new Date()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return adesso;
}

/**
 * La griglia oraria del calendario lavori, la stessa per la settimana (sette colonne) e per il giorno (una).
 * Testata dei giorni, riga «Tutto il giorno» e colonna delle ore restano ferme; ogni impegno è alto quanto dura;
 * quelli insieme stanno affiancati e, se la persona è la stessa, sono segnati in arancio.
 */
export function GrigliaOraria({
  giorni, calendarScope = "personal", orders, appointments = [], busySlots = [], approvedLeaves = [], interventi = [],
  manutenzioni = [], syncedAppointmentIds, hiddenEventTypes, warehouseInfo, weatherForecast, calendarWeatherMulti,
  orderWeatherMap, eventColors = DEFAULT_CALENDAR_EVENT_COLORS, orderColorFn, onOpenDay,
}: GrigliaOrariaProps & { giorni: Date[] }) {
  const t = useT();
  const queryClient = useQueryClient();
  const isMobile = useIsMobile();
  const { user, effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const permissions = usePermissions();
  const canWrite = !!user?.id && !!companyId && !permissions.isLoading && !permissions.solaLettura;
  const adesso = useAdesso();
  const unGiorno = giorni.length === 1;

  const [dettagli, setDettagli] = useState<{ giorno: Date; chiave?: string } | null>(null);
  const [editingOrder, setEditingOrder] = useState<CalendarOrder | null>(null);
  const [modulo, setModulo] = useState<{ appuntamento: AppointmentData | null; data?: string; ora?: string } | null>(null);
  const [posaDaSpostare, setPosaDaSpostare] = useState<{ id: string; label: string; da: string; a: string } | null>(null);
  const [manuale, setManuale] = useState<{ chiave: string; data: string; ora: string } | null>(null);
  const [confermando, setConfermando] = useState(false);
  const [aperta, setAperta] = useState(false);
  const [destinazione, setDestinazione] = useState<string | null>(null);
  // Dove sta l'appuntamento appena trascinato, finché non arriva la riga salvata: senza, tornerebbe indietro per un attimo.
  const [provvisori, setProvvisori] = useState<Record<string, Partial<CalendarAppointment>>>({});
  const { via, avviso } = useAvvisoImpegnato();
  const sensori = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );

  const primo = format(giorni[0], "yyyy-MM-dd");
  const perGiorno = useMemo(() => {
    const mappa = buildCalendarEvents(giorni, {
      orders, appointments: appointments.map((a) => (provvisori[a.id] ? { ...a, ...provvisori[a.id] } : a)), busySlots, approvedLeaves,
      interventi, manutenzioni, hiddenEventTypes, eventColors, orderColorFn,
    });
    return giorni.map((giorno) => {
      const data = format(giorno, "yyyy-MM-dd");
      const eventi = mappa.get(data) ?? [];
      const { conOra, tuttoIlGiorno } = dividiGiorno(eventi, data);
      return {
        giorno, data, eventi, conOra, tuttoIlGiorno,
        posti: computeOverlapLayout(conOra.map((b) => ({ id: b.chiave, start: b.da, end: b.a }))),
        insieme: accavallatiPersona(conOra),
      };
    });
    // I giorni sono ricreati a ogni disegno: contano il primo e quanti sono.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [primo, giorni.length, orders, appointments, provvisori, busySlots, approvedLeaves, interventi, manutenzioni, hiddenEventTypes, eventColors, orderColorFn]);

  const ore = oreGriglia(perGiorno.flatMap((g) => g.conOra));
  const righe = Array.from({ length: ore.fine - ore.inizio }, (_, i) => ore.inizio + i);
  const altezza = righe.length * ORA_PX;
  const y = (minuti: number) => (minuti - ore.inizio * 60) * PX_MINUTO;
  const minutiAdesso = adesso.getHours() * 60 + adesso.getMinutes();
  const oggiInVista = giorni.some((g) => isSameDay(g, adesso));
  const adessoInGriglia = oggiInVista && minutiAdesso >= ore.inizio * 60 && minutiAdesso <= ore.fine * 60;

  // Si apre sull'ora di adesso; negli altri giorni sulle 7:30, o prima se c'è qualcosa prima.
  const riquadro = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!riquadro.current) return;
    const primoImpegno = Math.min(24 * 60, ...perGiorno.flatMap((g) => g.conOra.map((b) => b.da)));
    const da = oggiInVista ? minutiAdesso - 60 : Math.min(450, primoImpegno - 15);
    riquadro.current.scrollTop = Math.max(0, y(da));
    // Solo quando cambia il periodo: mentre si lavora la griglia non si sposta da sola.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [primo, giorni.length]);

  const conLuogo = useMemo(
    () => (unGiorno ? perGiorno[0].conOra.flatMap((b) => (b.evento.appointment?.lat != null && b.evento.appointment.lng != null ? [b.evento.appointment] : [])) : []),
    [unGiorno, perGiorno],
  );
  const { travelLegs, totalKm, totalMinutes } = useOperativeTravelLegs(conLuogo, undefined, undefined, 60, true);
  const tragitti = new Map(travelLegs.map((l) => [l.toId, l]));

  const nuovo = (data: string, ora: string) => { if (canWrite) setModulo({ appuntamento: null, data, ora }); };
  const apri = (evento: CalendarEvent, giorno: Date) => {
    // L'appuntamento commerciale di un collega si vede ma non si apre in modifica.
    if (evento.appointment && canWrite && !evento.appointment.riservato)
      setModulo({ appuntamento: mapAppointmentToEditData(evento.appointment) });
    else setDettagli({ giorno, chiave: calendarEventKey(evento) });
  };

  const titolo = (e: CalendarEvent) => {
    if (e.leave) return [nomeDi(e.leave.employee), t(calendarEventTitle(e))].filter(Boolean).join(" · ");
    if (e.order) return [e.work?.phase_id ? e.work.name : null, etichettaCommessa(e.order) || e.order.order_code].filter(Boolean).join(" · ") || t("Ordine");
    if (e.busySlot) return [e.busySlot.team_name, e.busySlot.summary || t("Occupato")].filter(Boolean).join(" · ");
    return calendarEventTitle(e);
  };

  // ── Spostamento ──
  const datiDi = (event: DragEndEvent | DragMoveEvent) => {
    const dati = event.active.data.current as DatiTrascinati | undefined;
    if (!dati || !event.over || (dati.eventType !== "order" && dati.eventType !== "appointment")) return null;
    return { dati, data: String(event.over.id).replace("day-", "").slice(0, 10), minuti: (event.delta?.y ?? 0) / PX_MINUTO };
  };
  const handleDragMove = (event: DragMoveEvent) => {
    const m = datiDi(event);
    setDestinazione(m
      ? [format(parseISO(m.data), "EEE d", { locale: dateFnsCampo() }), m.dati.ora && orarioSpostato(m.dati.ora, appointments.find(a => a.id === m.dati.id)?.appointment_end_time, m.minuti).inizio].filter(Boolean).join(" · ")
      : null);
  };
  const handleDragEnd = (event: DragEndEvent) => {
    setDestinazione(null);
    const m = datiDi(event);
    if (!m || !canWrite) return;
    if (m.dati.eventType === "order") {
      if (m.data === m.dati.date || !permissions.canEditOrders) return;
      setPosaDaSpostare({ id: m.dati.id, label: m.dati.label, da: m.dati.date, a: m.data });
    } else void spostaAppuntamento(m.dati.id, m.data, m.minuti);
  };

  const scriviAppuntamento = async (id: string, campi: { appointment_date: string; appointment_time?: string; appointment_end_time?: string }, versione: string) => {
    const { data, error } = await supabase.from("appointments").update(campi)
      .eq("id", id).eq("company_id", companyId!).eq("updated_at", versione)
      .select("updated_at").maybeSingle();
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.appointments.all }),
      queryClient.invalidateQueries({ queryKey: ["marketing-appointments", companyId] }),
    ]);
    if (error) throw error;
    if (!data) throw new Error(t("Appuntamento non modificabile. Ricarica e riprova."));
    return data.updated_at;
  };

  const spostaAppuntamento = async (id: string, data: string, minuti: number, preciso = false) => {
    const a = appointments.find((x) => x.id === id);
    if (!a || !companyId || a.riservato) return;
    if (!a.updated_at) {
      toast.error(t("Appuntamento non modificabile. Ricarica e riprova."));
      void queryClient.invalidateQueries({ queryKey: queryKeys.appointments.all });
      return;
    }
    const orario = a.appointment_time ? orarioSpostato(a.appointment_time, a.appointment_end_time, minuti, preciso) : null;
    if (data === a.appointment_date && (!orario || orario.inizio === a.appointment_time!.slice(0, 5))) return;
    const campi = {
      appointment_date: data,
      ...(orario && orario.inizio !== a.appointment_time!.slice(0, 5)
        ? { appointment_time: orario.inizio, ...(a.appointment_end_time && orario.fine ? { appointment_end_time: orario.fine } : {}) }
        : {}),
    };
    const togliProvvisorio = () => setProvvisori(({ [id]: _tolto, ...altri }) => altri);
    setProvvisori((p) => ({ ...p, [id]: campi }));
    try {
      if (!(await via({
        companyId, persona: a.assigned_to, nome: nomeDi(a.assigned_profile ?? a.assigned), giorno: data,
        inizio: orario?.inizio, fine: orario?.fine, escludi: id,
      }))) return;
      const versione = await scriviAppuntamento(id, campi, a.updated_at);
      toast.success(
        t("Spostato a {quando}", { quando: [format(parseISO(data), "EEEE d MMMM", { locale: dateFnsCampo() }), orario?.inizio].filter(Boolean).join(" · ") }),
        {
          action: {
            label: t("Annulla"),
            onClick: () => void scriviAppuntamento(id, {
              appointment_date: a.appointment_date,
              ...(campi.appointment_time ? { appointment_time: a.appointment_time! } : {}),
              ...(campi.appointment_end_time ? { appointment_end_time: a.appointment_end_time! } : {}),
            }, versione)
              .then(() => toast(t("Spostamento annullato")))
              .catch(() => toast.error(t("Errore nell'annullamento"))),
          },
        },
      );
    } catch (e: unknown) {
      toast.error(t("Errore: {messaggio}", { messaggio: messaggioErrore(e) }));
    } finally {
      togliProvvisorio();
    }
  };

  const confermaPosa = async () => {
    if (!posaDaSpostare || !canWrite || !permissions.canEditOrders) return;
    setConfermando(true);
    try {
      const { error } = await supabase
        .from("orders")
        .update({ expected_date: posaDaSpostare.a })
        .eq("id", posaDaSpostare.id)
        .eq("expected_date", posaDaSpostare.da)
        .eq("company_id", companyId!)
        .select("id")
        .single();
      if (error) throw error;
      commessaModificata(queryClient, companyId);
      queryClient.invalidateQueries({ queryKey: queryKeys.calendarOrders.all });
      toast(t("Evento spostato"));
    } catch (e: unknown) {
      toast.error(t("Errore: {messaggio}", { messaggio: messaggioErrore(e) }));
    } finally {
      setPosaDaSpostare(null);
      setConfermando(false);
    }
  };

  // ── Impegni di tutto il giorno ──
  const rigaTuttoIlGiorno = (evento: CalendarEvent, giorno: Date, data: string) => {
    const Icona = icona(evento), nome = titolo(evento), chiave = calendarEventKey(evento);
    const senzaSquadra = (evento.type === "posa" || evento.type === "lavoro") && !calendarEventPeople(evento, data)
      && !evento.order?.order_employees?.length && !evento.order?.order_external_teams?.length;
    const a = evento.appointment;
    const contenuto = (
      <button
        type="button"
        onClick={() => apri(evento, giorno)}
        title={[t(calendarEventKind(evento)), nome, evento.order?.order_code, calendarEventPeople(evento, data), senzaSquadra && t("Senza squadra")].filter(Boolean).join(" · ")}
        className="flex h-5 w-full min-w-0 items-center gap-1 rounded border-l-[3px] bg-card px-1.5 text-left text-[11px] text-foreground hover:brightness-95 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-orange-500 dark:hover:brightness-125"
        style={tinta(evento.color)}
      >
        <Icona className="h-3 w-3 shrink-0 opacity-70 max-xl:hidden" aria-hidden="true" />
        <span className={cn("truncate", a && (a.is_completed || appuntamentoAnnullato(a.status)) && "line-through opacity-70")}>{nome}</span>
        {senzaSquadra && <AlertTriangle className="ml-auto h-3 w-3 shrink-0 text-orange-600" aria-label={t("Senza squadra")} />}
      </button>
    );
    if (evento.type === "posa" && evento.order)
      return (
        <Trascinabile key={chiave} id={`order-${evento.order.id}-posa-${data}`} disabled={!canWrite || !permissions.canEditOrders} className="relative"
          dati={{ eventType: "order", id: evento.order.id, label: nome, date: data }}>{contenuto}</Trascinabile>
      );
    if (a)
      return (
        <Trascinabile key={chiave} id={`apt-${a.id}`} disabled={!canWrite || !!a.riservato} className="relative"
          dati={{ eventType: "appointment", id: a.id, label: nome, date: data }}>{contenuto}</Trascinabile>
      );
    return <div key={chiave}>{contenuto}</div>;
  };

  // ── Impegni con orario ──
  const blocco = (b: Blocco, g: (typeof perGiorno)[number]) => {
    const { evento } = b, Icona = icona(evento), nome = titolo(evento), a = evento.appointment;
    const posto = g.posti.get(b.chiave) ?? { column: 0, columnsCount: 1 };
    const alto = Math.max(20, (b.a - b.da) * PX_MINUTO - 2);
    const orario = `${oraMinuti(b.da)}–${b.a >= 24 * 60 ? "24:00" : oraMinuti(b.a)}`;
    const chi = calendarEventPeople(evento, g.data), dove = calendarEventPlace(evento);
    const insieme = g.insieme.get(b.chiave);
    const perche = insieme && t("{persona} ha anche: {elenco}", {
      persona: chi || t("La persona"), elenco: insieme.map((x) => `${titolo(x.evento)} (${oraMinuti(x.da)}–${oraMinuti(x.a)})`).join(", "),
    });
    const tragitto = a && tragitti.get(a.id);
    const spento = !!a && (a.is_completed || appuntamentoAnnullato(a.status));
    const stile: CSSProperties = {
      top: y(b.da) + 1, height: alto,
      left: `calc(${(posto.column / posto.columnsCount) * 100}% + 2px)`, width: `calc(${100 / posto.columnsCount}% - 4px)`,
    };
    const contenuto = (
      <button
        type="button"
        onClick={() => apri(evento, g.giorno)}
        aria-label={[orario, nome, chi, dove, perche].filter(Boolean).join(", ")}
        title={[`${orario} · ${nome}`, chi, dove, tragitto && t("{km} dal posto prima · {tempo}", { km: tragitto.distance_text, tempo: tragitto.duration_text }), perche].filter(Boolean).join("\n")}
        className={cn(
          "flex h-full w-full flex-col items-stretch justify-start overflow-hidden rounded border-l-[3px] bg-card px-1.5 text-left text-[11px] leading-[14px] text-foreground ring-1 ring-card hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 dark:hover:brightness-125",
          alto >= 34 ? "py-1" : "justify-center",
          evento.busySlot && "border-dashed",
          insieme && "ring-orange-500",
        )}
        style={tinta(evento.color)}
      >
        <span className="flex min-w-0 items-center gap-1">
          {insieme ? <AlertTriangle className="h-3 w-3 shrink-0 text-orange-600" aria-hidden="true" /> : <Icona className="h-3 w-3 shrink-0 opacity-70" aria-hidden="true" />}
          {alto < 34 && <span className="shrink-0 font-semibold tabular-nums">{oraMinuti(b.da)}</span>}
          <span className={cn("truncate", alto >= 34 && "font-semibold", spento && "line-through opacity-70")}>{nome}</span>
          {a && (a.is_completed || syncedAppointmentIds?.has(a.id)) && (
            <Check className="ml-auto h-3 w-3 shrink-0 text-green-600" aria-label={a.is_completed ? t("Completato") : t("Sincronizzato")} />
          )}
        </span>
        {alto >= 34 && <span className="truncate tabular-nums text-muted-foreground">{orario}{alto < 48 && chi && ` · ${chi}`}</span>}
        {alto >= 48 && (chi || dove) && <span className="truncate text-muted-foreground">{[chi, dove].filter(Boolean).join(" · ")}</span>}
        {alto >= 64 && tragitto && (
          <span className="flex items-center gap-1 truncate text-muted-foreground"><Car className="h-3 w-3 shrink-0" aria-hidden="true" />{tragitto.distance_text} · {tragitto.duration_text}</span>
        )}
      </button>
    );
    return a ? (
      <Trascinabile key={b.chiave} id={`apt-${a.id}`} disabled={!canWrite || !!a.riservato} className="absolute z-10 hover:z-20" style={stile}
        dati={{ eventType: "appointment", id: a.id, label: nome, date: g.data, ora: a.appointment_time }}>{contenuto}</Trascinabile>
    ) : <div key={b.chiave} className="absolute z-10 hover:z-20" style={stile}>{contenuto}</div>;
  };

  const colonne: CSSProperties = { gridTemplateColumns: `3.25rem repeat(${giorni.length}, minmax(${unGiorno ? "0" : "6rem"}, 1fr))` };
  const massimo = unGiorno ? RIGHE_GIORNO : RIGHE_SETTIMANA;
  const ceNeSonoAltri = perGiorno.some((g) => g.tuttoIlGiorno.length > massimo);
  const eventiDettagli = dettagli ? (perGiorno.find((g) => isSameDay(g.giorno, dettagli.giorno))?.eventi ?? []) : [];

  const spostabili = canWrite ? perGiorno.flatMap(g => g.eventi.filter(e =>
    (e.type === "posa" && e.order && permissions.canEditOrders) ||
    (e.appointment && !e.appointment.riservato && !provvisori[e.appointment.id])
  ).map(e => ({ e, data: g.data, chiave: g.data + calendarEventKey(e) }))) : [];
  const scegliEvento = (chiave: string) => {
    const voce = spostabili.find(v => v.chiave === chiave);
    if (voce) setManuale({chiave, data: voce.data, ora: voce.e.appointment?.appointment_time?.slice(0,5) ?? ""});
  };
  const scelta = spostabili.find(v => v.chiave === manuale?.chiave);
  const appuntamento = scelta?.e.appointment;
  const delta = (minutiOra(manuale?.ora) ?? 0) - (minutiOra(appuntamento?.appointment_time) ?? 0);
  const oltre = appuntamento?.appointment_time && orarioSpostato(appuntamento.appointment_time, appuntamento.appointment_end_time, delta, true).inizio !== manuale?.ora;
  const invariato = scelta?.data === manuale?.data && !delta;
  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      {!!spostabili.length && <div className="flex justify-end border-b px-2 py-1">
        <Button type="button" className="min-h-10" variant="outline" onClick={() => scegliEvento(spostabili[0].chiave)}>{t("Sposta")}</Button>
      </div>}
      <Dialog open={!!manuale} onOpenChange={v => { if (!v) setManuale(null); }}>
        {manuale && <DialogContent className="max-w-[min(94vw,28rem)]">
          <DialogHeader><DialogTitle>{t("Sposta")}</DialogTitle>
            <DialogDescription>{t("Conferma spostamento")}</DialogDescription>
          </DialogHeader>
          <label className="grid min-w-0 gap-1">{t("Evento")}
            <select className="h-11 w-full min-w-0 rounded border bg-background" value={scelta?.chiave ?? ""} onChange={e => scegliEvento(e.target.value)}>
              {!scelta && <option value="" disabled>—</option>}
              {spostabili.map(v => <option key={v.chiave} value={v.chiave}>{[v.data,v.e.appointment?.appointment_time?.slice(0,5),titolo(v.e)].filter(Boolean).join(" · ")}</option>)}
            </select>
          </label>
          <label className="grid gap-1">{t("Data")}<input type="date" className="h-11 rounded border bg-background px-2" value={manuale.data}
            onChange={e => setManuale({...manuale,data:e.target.value})}/></label>
          {appuntamento?.appointment_time && <label className="grid gap-1">{t("Ora")}<input type="time" className="h-11 rounded border bg-background px-2"
            value={manuale.ora} onChange={e => setManuale({...manuale,ora:e.target.value})}/></label>}
          {oltre && <p role="alert">{t("La durata supera la giornata. Scegli un altro orario.")}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setManuale(null)}>{t("Annulla")}</Button>
            <Button type="button" disabled={!scelta || !manuale.data || !!oltre || invariato} onClick={() => {
              if (!scelta || !canWrite || oltre || invariato || !manuale.data) return;
              setManuale(null);
              if (appuntamento) void spostaAppuntamento(appuntamento.id, manuale.data, delta, true);
              else if (scelta.e.order && permissions.canEditOrders) setPosaDaSpostare({id:scelta.e.order.id,label:titolo(scelta.e),da:scelta.data,a:manuale.data});
            }}>{t("Sposta")}</Button>
          </DialogFooter>
        </DialogContent>}
      </Dialog>
      <DndContext sensors={sensori} collisionDetection={collisione} onDragMove={handleDragMove} onDragEnd={handleDragEnd} onDragCancel={() => setDestinazione(null)}>
        <div ref={riquadro} className="relative max-h-[max(34rem,calc(100dvh-27.5rem))] overflow-auto overscroll-contain" role="region" tabIndex={0}
          aria-label={unGiorno ? t("Orari del giorno") : t("Orari della settimana")}>
          <div className={cn("grid", !unGiorno && "min-w-[45rem]")} style={colonne}>
            {/* Testata ferma: giorni, meteo e impegni di tutto il giorno */}
            <div className="sticky left-0 top-0 z-30 col-span-full grid grid-cols-subgrid border-b bg-card shadow-[0_1px_0_0_hsl(var(--border))]">
              <div className="sticky left-0 z-10 border-r bg-card" />
              {perGiorno.map((g) => {
                const oggi = isSameDay(g.giorno, adesso);
                const luoghi = calendarWeatherMulti?.get(g.data), tempo = weatherForecast?.get(g.data);
                return (
                  <div key={g.data} className={cn("flex min-w-0 flex-wrap items-center gap-x-1.5 border-r px-1.5 py-1 last:border-r-0", unGiorno ? "justify-start" : "justify-center", g.giorno.getDay() % 6 === 0 && "bg-muted/30")}>
                    <button
                      type="button"
                      onClick={() => setDettagli({ giorno: g.giorno })}
                      aria-current={oggi ? "date" : undefined}
                      aria-label={t("Dettagli di {data}: {n} eventi", { data: format(g.giorno, "EEEE d MMMM", { locale: dateFnsCampo() }), n: g.eventi.length })}
                      title={t("Dettagli del giorno")}
                      className="flex items-center gap-1.5 rounded-md px-1.5 py-0.5 hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-orange-500"
                    >
                      <span className="text-xs font-medium capitalize text-muted-foreground">{format(g.giorno, unGiorno ? "EEEE" : "EEE", { locale: dateFnsCampo() })}</span>
                      <span className={cn("flex h-7 min-w-7 items-center justify-center rounded-full px-1 text-sm font-bold tabular-nums", oggi && "bg-orange-600 text-white")}>{format(g.giorno, "d")}</span>
                    </button>
                    {luoghi?.length ? <WeatherBadgeMulti locations={luoghi} size="sm" showTemp /> : tempo ? <WeatherBadge weather={tempo} size="sm" showTemp /> : null}
                    {unGiorno && (
                      <span className="ml-auto flex items-center gap-2 text-xs text-muted-foreground">
                        {travelLegs.length > 0 && <span className="flex items-center gap-1 tabular-nums"><Car className="h-3.5 w-3.5" aria-hidden="true" />{Math.round(totalKm)} km · {Math.round(totalMinutes)} min</span>}
                        <button type="button" className="font-medium text-primary hover:underline" onClick={() => setDettagli({ giorno: g.giorno })}>
                          {g.eventi.length === 1 ? t("1 evento") : t("{n} eventi", { n: g.eventi.length })}
                        </button>
                      </span>
                    )}
                  </div>
                );
              })}
              <div className="sticky left-0 z-10 border-r border-t bg-card">
                {ceNeSonoAltri ? (
                  <button type="button" onClick={() => setAperta((v) => !v)} aria-expanded={aperta}
                    title={aperta ? t("Mostra meno") : t("Mostra tutti gli impegni di tutto il giorno")}
                    className="flex w-full flex-col items-center gap-0.5 px-0.5 py-1 text-center text-[10px] leading-tight text-muted-foreground hover:text-foreground">
                    {t("Tutto il giorno")}{aperta ? <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" /> : <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />}
                  </button>
                ) : <span className="block px-0.5 py-1 text-center text-[10px] leading-tight text-muted-foreground">{t("Tutto il giorno")}</span>}
              </div>
              {perGiorno.map((g) => {
                const inVista = aperta ? g.tuttoIlGiorno : g.tuttoIlGiorno.slice(0, massimo - (g.tuttoIlGiorno.length > massimo && unGiorno ? 1 : 0));
                const altri = g.tuttoIlGiorno.length - inVista.length;
                return (
                  <ColonnaGiorno key={`tutto-${g.data}`} id={`day-${g.data}-tutto`}
                    className={cn("min-h-8 min-w-0 border-r border-t p-1 last:border-r-0", aperta && "max-h-[40dvh] overflow-y-auto", g.giorno.getDay() % 6 === 0 && "bg-muted/30",
                      unGiorno ? "grid grid-cols-3 content-start gap-1 max-lg:grid-cols-2" : "space-y-0.5")}>
                    {inVista.map((e) => rigaTuttoIlGiorno(e, g.giorno, g.data))}
                    {altri > 0 && (
                      <button type="button" onClick={() => setDettagli({ giorno: g.giorno })} className="block h-5 w-full truncate rounded px-1.5 text-left text-[11px] font-medium text-primary hover:bg-muted/60 hover:underline">
                        {altri === 1 ? t("+1 altro") : t("+{n} altri", { n: altri })}
                      </button>
                    )}
                  </ColonnaGiorno>
                );
              })}
            </div>

            {/* Le ore */}
            <div className="sticky left-0 z-20 border-r bg-card" style={{ height: altezza }}>
              {righe.filter((h) => !adessoInGriglia || Math.abs(h * 60 - minutiAdesso) > 14).map((h) => (
                <span key={h} className={cn("absolute right-1.5 text-[11px] tabular-nums text-muted-foreground", h > ore.inizio && "-translate-y-1/2")} style={{ top: y(h * 60) }}>{String(h).padStart(2, "0")}:00</span>
              ))}
              {adessoInGriglia && <span className="absolute right-0.5 z-10 -translate-y-1/2 rounded segno-marchio bg-orange-600 px-1 text-[10px] font-semibold tabular-nums text-white" style={{ top: y(minutiAdesso) }}>{format(adesso, "HH:mm")}</span>}
            </div>
            {perGiorno.map((g) => (
              <ColonnaGiorno key={g.data} id={`day-${g.data}`} className={cn("relative border-r last:border-r-0", g.giorno.getDay() % 6 === 0 && "bg-muted/30")} style={{ height: altezza }}>
                {righe.flatMap((h) => [0, 30].map((m) => {
                  const ora = oraMinuti(h * 60 + m);
                  // Fuori dal giro del tasto Tab: sono duecento, e da tastiera c'è «Nuovo appuntamento».
                  return (
                    <button key={ora} type="button" tabIndex={-1} disabled={!canWrite} onClick={() => nuovo(g.data, ora)}
                      aria-label={t("Crea appuntamento {data} alle {ora}", { data: format(g.giorno, "d MMMM", { locale: dateFnsCampo() }), ora })}
                      className={cn("group block w-full px-1.5 text-left text-[11px] font-medium text-primary enabled:hover:bg-primary/5", m === 0 ? "border-t border-border" : "border-t border-dashed border-border/50", h === ore.inizio && m === 0 && "border-t-transparent")}
                      style={{ height: ORA_PX / 2 }}>
                      <span className="opacity-0 group-enabled:group-hover:opacity-100">+ {ora}</span>
                    </button>
                  );
                }))}
                {g.conOra.map((b) => blocco(b, g))}
                {adessoInGriglia && isSameDay(g.giorno, adesso) && (
                  <div className="pointer-events-none absolute inset-x-0 z-[15] border-t-2 segno-marchio border-orange-600" style={{ top: y(minutiAdesso) - 1 }}>
                    <span className="absolute -left-1 -top-[5px] h-2 w-2 rounded-full segno-marchio bg-orange-600" />
                  </div>
                )}
              </ColonnaGiorno>
            ))}
          </div>
        </div>
        {destinazione && (
          <div role="status" className="pointer-events-none fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full bg-foreground px-4 py-2 text-sm font-semibold text-background shadow-lg">{destinazione}</div>
        )}
      </DndContext>

      {avviso}
      <Dialog open={!!posaDaSpostare} onOpenChange={(o) => { if (!o) setPosaDaSpostare(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("Conferma spostamento")}</DialogTitle>
            <DialogDescription>
              {t("Spostare \"{nome}\" dal {da} al {a}?", {
                nome: posaDaSpostare?.label ?? "",
                da: posaDaSpostare ? format(parseISO(posaDaSpostare.da), "dd/MM/yyyy") : "",
                a: posaDaSpostare ? format(parseISO(posaDaSpostare.a), "dd/MM/yyyy") : "",
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPosaDaSpostare(null)} disabled={confermando}>{t("Annulla")}</Button>
            <Button onClick={confermaPosa} disabled={confermando}>
              {confermando && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{t("Conferma")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {dettagli && (
        <CalendarDayDetailsDialog
          open
          onOpenChange={(o) => { if (!o) setDettagli(null); }}
          date={dettagli.giorno}
          events={eventiDettagli}
          initialEventKey={dettagli.chiave}
          calendarScope={calendarScope}
          isMobile={isMobile}
          readOnly={permissions.solaLettura}
          canEditOrders={permissions.canEditOrders}
          canViewPayments={permissions.canViewScadenzario}
          syncedAppointmentIds={syncedAppointmentIds}
          warehouseInfo={warehouseInfo}
          forecast={weatherForecast?.get(format(dettagli.giorno, "yyyy-MM-dd"))}
          orderWeatherMap={orderWeatherMap}
          onOpenDay={onOpenDay && !unGiorno ? () => onOpenDay(dettagli.giorno) : undefined}
          onCreateAppointment={() => { setDettagli(null); nuovo(format(dettagli.giorno, "yyyy-MM-dd"), "09:00"); }}
          onEditEvent={(evento) => {
            if (evento.appointment) {
              if (evento.appointment.riservato) return;
              setDettagli(null);
              setModulo({ appuntamento: mapAppointmentToEditData(evento.appointment) });
            } else if (evento.order && !evento.work?.phase_id && !permissions.solaLettura && permissions.canEditOrders) {
              setDettagli(null);
              setEditingOrder(evento.order);
            }
          }}
        />
      )}
      {editingOrder && (
        <EditOrderDatesDialog
          order={editingOrder}
          open
          onOpenChange={(o) => { if (!o) setEditingOrder(null); }}
          onSave={() => {
            queryClient.invalidateQueries({ queryKey: queryKeys.calendarOrders.all });
            setEditingOrder(null);
          }}
          orderWeatherInfo={orderWeatherMap?.get(editingOrder.id)}
        />
      )}
      <AppointmentDialog
        open={!!modulo}
        onOpenChange={(o) => { if (!o) setModulo(null); }}
        appointment={modulo?.appuntamento ?? null}
        defaultDate={modulo?.data}
        defaultTime={modulo?.ora}
        hideMarketingFields
        showOrderSelect
        requireTime
        onSaved={() => {
          queryClient.invalidateQueries({ queryKey: queryKeys.appointments.all });
          setModulo(null);
        }}
        onDeleted={() => {
          queryClient.invalidateQueries({ queryKey: queryKeys.appointments.all });
          setModulo(null);
        }}
      />
    </div>
  );
}
