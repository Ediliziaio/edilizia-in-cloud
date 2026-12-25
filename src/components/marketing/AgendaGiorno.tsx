import { useMemo } from "react";
import { format } from "date-fns";
import { AlertTriangle, Calendar as CalendarIcon, MapPin, Plus } from "lucide-react";
import { oraRomaHM } from "@/lib/oraLocaleCalendario";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
import type { MarketingAppointment } from "@/types/marketingCalendar";

interface Occupato {
  id: string;
  start_at: string;
  end_at: string;
  summary: string | null;
  is_all_day: boolean;
  provider?: "google" | "apple" | "outlook";
}

/** La giornata in elenco, per il telefono: ora, cosa, con chi e dove. In arancio chi ha due impegni insieme. */
export function AgendaGiorno<S extends Occupato>({ giorno, appuntamenti, occupati, colorMap, conflitti, onApri, onNuovo, onApriOccupato, className }: {
  giorno: Date;
  appuntamenti: MarketingAppointment[];
  occupati: S[];
  colorMap: Record<string, string>;
  conflitti?: Set<string>;
  onApri: (apt: MarketingAppointment) => void;
  onNuovo?: () => void;
  onApriOccupato?: (slot: S) => void;
  className?: string;
}) {
  const t = useT();
  const agenda = useMemo(() => [
    ...appuntamenti.map((apt) => ({ kind: "apt" as const, sort: apt.appointment_time || "23:59", apt })),
    ...occupati.map((slot) => ({ kind: "busy" as const, sort: slot.is_all_day ? "00:00" : oraRomaHM(slot.start_at), slot })),
  ].sort((a, b) => a.sort.localeCompare(b.sort)), [appuntamenti, occupati]);

  return (
    <div className={cn("flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border bg-background", className)}>
      <div className="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2">
        <p className="truncate text-sm font-semibold first-letter:uppercase">
          {format(giorno, "EEEE d MMMM", { locale: dateFnsCampo() })}
          {agenda.length > 0 && <span className="ml-1.5 font-normal text-muted-foreground">{agenda.length === 1 ? t("1 impegno") : t("{n} impegni", { n: agenda.length })}</span>}
        </p>
        {onNuovo && (
          <button type="button" onClick={onNuovo} className="inline-flex h-11 max-md:h-11 shrink-0 items-center gap-1 rounded-md border px-3 text-sm font-medium text-muted-foreground hover:bg-muted">
            <Plus className="h-3.5 w-3.5" /> {t("Nuovo")}
          </button>
        )}
      </div>
      <div className="min-h-0 flex-1 divide-y overflow-y-auto">
        {agenda.length === 0 && <p className="px-3 py-6 text-center text-sm text-muted-foreground">{t("Nessun impegno")}</p>}
        {agenda.map((item) => {
          if (item.kind === "busy") {
            const { slot } = item;
            return (
              <button key={`busy-${slot.id}`} type="button" onClick={() => onApriOccupato?.(slot)} className="flex min-h-14 w-full items-center gap-2.5 px-3 py-2 text-left active:bg-muted">
                <span className="w-12 shrink-0 text-[13px] tabular-nums text-muted-foreground">
                  {slot.is_all_day ? t("Tutto il giorno") : <><b className="block text-foreground">{oraRomaHM(slot.start_at)}</b>{slot.end_at && oraRomaHM(slot.end_at)}</>}
                </span>
                <span className="flex min-w-0 flex-1 items-center gap-1.5 border-l-[3px] border-dashed border-muted-foreground/50 pl-2 text-[13px] text-muted-foreground">
                  <CalendarIcon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{slot.summary || t("Occupato")}</span>
                </span>
              </button>
            );
          }
          const { apt } = item;
          const insieme = conflitti?.has(apt.id);
          const chi = [apt.assigned_name, (apt as { contact_name?: string | null }).contact_name].filter(Boolean).join(" · ");
          return (
            <button key={`apt-${apt.id}`} type="button" onClick={() => onApri(apt)} className="flex min-h-14 w-full items-center gap-2.5 px-3 py-2 text-left active:bg-muted">
              <span className="w-12 shrink-0 text-[13px] tabular-nums text-muted-foreground">
                <b className="block text-foreground">{apt.appointment_time ? apt.appointment_time.slice(0, 5) : "—"}</b>
                {apt.appointment_end_time?.slice(0, 5)}
              </span>
              <span className={cn(
                "min-w-0 flex-1 rounded border-l-[3px] px-2 py-1 leading-tight",
                apt.calendar_id && colorMap[apt.calendar_id] ? colorMap[apt.calendar_id] : "border-muted-foreground/40 bg-muted text-foreground",
                apt.status === "annullato" && "line-through opacity-60 saturate-50",
              )}>
                <span className="line-clamp-2 text-[15px] font-semibold">{apt.title}</span>
                {chi && <span className="block truncate text-[13px] opacity-80">{chi}</span>}
                {apt.formatted_address && <span className="flex items-center gap-1 text-[13px] opacity-80"><MapPin className="h-3 w-3 shrink-0" /><span className="truncate">{apt.formatted_address}</span></span>}
              </span>
              {insieme && <AlertTriangle className="h-4 w-4 shrink-0 text-orange-600" aria-label={t("Si accavalla con un altro impegno della stessa persona")} />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
