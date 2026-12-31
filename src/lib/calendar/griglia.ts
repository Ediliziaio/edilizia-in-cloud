import { format, parseISO } from "date-fns";
import { calendarEventKey, calendarEventTime } from "./eventDetails";
import type { CalendarEvent } from "./events";

/** Conti della griglia oraria di giorno e settimana. Niente React qui. */

export const ORA_INIZIO = 6;
export const ORA_FINE = 21;
/** Passo del trascinamento e della creazione, in minuti. */
export const SCATTO = 15;
const FINE_GIORNO = 24 * 60;

export const minutiOra = (ora?: string | null): number | null => {
  const [h, m] = (ora ?? "").slice(0, 5).split(":").map(Number);
  return ora && Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
};
export const oraMinuti = (minuti: number) => {
  const m = Math.max(0, Math.min(FINE_GIORNO - 1, Math.round(minuti)));
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

export interface Blocco {
  chiave: string;
  evento: CalendarEvent;
  da: number;
  a: number;
  /** Chi è occupato: serve per dire quando la stessa persona ha due cose insieme. */
  persona: string | null;
}

/** Da che minuto a che minuto sta l'evento in quel giorno; null se vale tutto il giorno. Senza fine vale un'ora. */
export function orarioEvento(evento: CalendarEvent, giorno: string): { da: number; a: number } | null {
  if (evento.busySlot) {
    if (evento.busySlot.is_all_day) return null;
    const inizio = parseISO(evento.busySlot.start_at), fine = parseISO(evento.busySlot.end_at);
    const da = format(inizio, "yyyy-MM-dd") < giorno ? 0 : inizio.getHours() * 60 + inizio.getMinutes();
    const a = format(fine, "yyyy-MM-dd") > giorno ? FINE_GIORNO : fine.getHours() * 60 + fine.getMinutes();
    return da === 0 && a === FINE_GIORNO ? null : { da, a: Math.max(a, da + SCATTO) };
  }
  const da = minutiOra(calendarEventTime(evento));
  if (da == null) return null;
  if (evento.intervento) {
    // Una data senza ora arriva come mezzanotte: non è un intervento all'una di notte.
    const quando = evento.intervento.data_intervento_prevista ?? "";
    if (da === 0 || /T00:00(:00(\.0+)?)?(Z|\+00(:?00)?)?$/.test(quando)) return null;
    return { da, a: Math.min(FINE_GIORNO, da + Math.max(SCATTO, (evento.intervento.durata_ore || 1) * 60)) };
  }
  const fine = minutiOra(evento.appointment?.appointment_end_time ?? evento.work?.end_time);
  return { da, a: fine != null && fine > da ? fine : Math.min(FINE_GIORNO, da + 60) };
}

const ORDINE_TUTTO_IL_GIORNO: Record<CalendarEvent["type"], number> = {
  appointment: 0, posa: 1, merce: 2, leave: 3, intervento: 4, manutenzione: 5, google_busy: 6, lavoro: 7,
};

/** Divide gli eventi di un giorno fra griglia oraria e riga «Tutto il giorno». Nessun evento va perso. */
export function dividiGiorno(eventi: CalendarEvent[], giorno: string) {
  const conOra: Blocco[] = [], tuttoIlGiorno: CalendarEvent[] = [];
  for (const evento of eventi) {
    const orario = orarioEvento(evento, giorno);
    if (!orario) tuttoIlGiorno.push(evento);
    else conOra.push({
      chiave: calendarEventKey(evento), evento, ...orario,
      persona: evento.appointment?.assigned_to || evento.busySlot?.user_id || evento.intervento?.assigned_to || null,
    });
  }
  // Prima ciò che succede proprio quel giorno, per ultimi i lavori che durano settimane.
  tuttoIlGiorno.sort((x, y) => ORDINE_TUTTO_IL_GIORNO[x.type] - ORDINE_TUTTO_IL_GIORNO[y.type]);
  return { conOra, tuttoIlGiorno };
}

/** Per ogni blocco, gli altri della STESSA persona che gli si accavallano. */
export function accavallatiPersona(blocchi: Blocco[]) {
  const mappa = new Map<string, Blocco[]>();
  blocchi.forEach((x, i) => {
    if (!x.persona) return;
    for (const y of blocchi.slice(i + 1)) {
      if (y.persona !== x.persona || y.da >= x.a || y.a <= x.da) continue;
      // L'impegno del calendario esterno con gli stessi orari è la copia dello stesso appuntamento.
      if ((!!x.evento.busySlot !== !!y.evento.busySlot) && x.da === y.da && x.a === y.a) continue;
      mappa.set(x.chiave, [...(mappa.get(x.chiave) ?? []), y]);
      mappa.set(y.chiave, [...(mappa.get(y.chiave) ?? []), x]);
    }
  });
  return mappa;
}

/** Le ore da mostrare: 6-21, più larghe solo se qualcosa sta fuori. */
export function oreGriglia(blocchi: Pick<Blocco, "da" | "a">[]) {
  return {
    inizio: Math.min(ORA_INIZIO, ...blocchi.map((b) => Math.floor(b.da / 60))),
    fine: Math.max(ORA_FINE, ...blocchi.map((b) => Math.ceil(b.a / 60))),
  };
}

/** Il nuovo orario dopo un trascinamento, a scatti di 15 minuti e senza uscire dal giorno. La durata non cambia. */
export function orarioSpostato(inizio: string, fine: string | null | undefined, spostamento: number, preciso = false) {
  const da = minutiOra(inizio) ?? 0, a = minutiOra(fine);
  const durata = a != null && a > da ? a - da : null;
  const scatti = preciso ? spostamento : Math.round(spostamento / SCATTO) * SCATTO;
  const nuovo = Math.max(0, Math.min(FINE_GIORNO - (durata ?? SCATTO) - (durata ? 1 : 0), da + scatti));
  return { inizio: oraMinuti(nuovo), fine: durata ? oraMinuti(nuovo + durata) : (fine?.slice(0, 5) ?? null) };
}
