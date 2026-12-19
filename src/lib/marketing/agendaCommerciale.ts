import type { MarketingAppointment } from "@/types/marketingCalendar";
import { MARKETING_APPOINTMENT_FOLLOW_UP_STATUSES } from "@/lib/marketingAppointmentStatus";

const daSeguire = new Set<string>(MARKETING_APPOINTMENT_FOLLOW_UP_STATUSES);

export function riepilogoVendite(rows: MarketingAppointment[]) {
  const count = (status: string) => rows.filter(a => a.status === status).length;
  const venduti = count("venduto");
  const chiusi = venduti + count("perso");
  return {
    totale: rows.length, annullati: count("annullato"), assenti: count("no_show"),
    senzaCliente: rows.filter(a => !a.contact_id && a.status !== "annullato").length,
    followUp: rows.filter(a => daSeguire.has(a.status)).length,
    offerte: count("preventivo_inviato"), venduti,
    conversione: chiusi ? Math.round(1000 * venduti / chiusi) / 10 : null,
  };
}

export function suggerimentiContatto(testo: string) {
  const mail = testo.match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi) ?? [];
  const numeri = testo.match(/(?<![\d/])(?:\+39[ .-]?)?(?:3\d{2}|0\d{1,3})(?:[ .-]?\d){6,8}(?![\d/])/g) ?? [];
  return Array.from(new Set([...mail.map(m => m.toLowerCase()), ...numeri.map(n => n.replace(/[ .-]/g, ""))])).slice(0,4);
}

export function stimaTrasferta(metri: number, tariffa: string) {
  if (!/^\d{1,4}([.,]\d{1,4})?$/.test(tariffa.trim()) || !Number.isFinite(metri) || metri < 0) return null;
  const prezzo = Number(tariffa.replace(",", "."));
  return Math.round(metri * prezzo / 10) / 100;
}

// Indizio visivo soltanto. Non unire eventi in base a titolo e orario.
export function possibiliRiunioniComuni(rows: MarketingAppointment[]) {
  const match = new Map<string, MarketingAppointment>();
  const ids = new Set<string>();
  for (const a of rows) {
    if (!a.assigned_to || !a.appointment_time || !a.appointment_end_time ||
        a.status === "annullato" || a.is_blocked_slot || !a.meeting_url) continue;
    const key = JSON.stringify([a.appointment_date, a.appointment_time, a.appointment_end_time, a.meeting_url.trim()]);
    const prev = match.get(key);
    if (!prev) match.set(key, a);
    else if (prev.assigned_to !== a.assigned_to || ids.has(prev.id)) {
      ids.add(a.id);
      ids.add(prev.id);
    }
  }
  return ids;
}
