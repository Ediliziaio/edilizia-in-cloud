import { BookOpen, Building2, CalendarClock, FileText, HardHat, Receipt, Settings, Truck, Users, Wallet, type LucideIcon } from "lucide-react";

export interface Copertina { tinta: string; icona: LucideIcon }

/** Tinte piene, senza sfumature e senza viola. */
const PER_CORSO: Record<string, Copertina> = {
  inizio: { tinta: "bg-blue-900", icona: BookOpen },
  clienti: { tinta: "bg-sky-700", icona: Users },
  cantieri: { tinta: "bg-orange-600", icona: HardHat },
  fatture: { tinta: "bg-emerald-700", icona: Receipt },
  merce: { tinta: "bg-cyan-800", icona: Truck },
  persone: { tinta: "bg-slate-700", icona: CalendarClock },
};
const ALTRE: Copertina[] = [
  { tinta: "bg-blue-800", icona: Building2 }, { tinta: "bg-sky-800", icona: Wallet }, { tinta: "bg-emerald-800", icona: FileText },
  { tinta: "bg-orange-700", icona: HardHat }, { tinta: "bg-slate-600", icona: Settings },
];

export const copertina = (id: string, posto = 0) => PER_CORSO[id] ?? ALTRE[posto % ALTRE.length];
