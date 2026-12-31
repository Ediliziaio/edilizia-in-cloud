import { BookOpen, Building2, CalendarClock, FileText, HardHat, Receipt, Settings, Truck, Users, Wallet, type LucideIcon } from "lucide-react";

export interface Copertina { tinta: string; icona: LucideIcon }

/** Tinte piene, senza sfumature e senza viola. */
const PER_CORSO: Record<string, Copertina> = {
  inizio: { tinta: "bg-orange-100 text-orange-950 dark:bg-stone-800 dark:text-orange-200", icona: BookOpen },
  clienti: { tinta: "bg-teal-100 text-teal-950 dark:bg-stone-800 dark:text-teal-200", icona: Users },
  cantieri: { tinta: "bg-amber-100 text-amber-950 dark:bg-stone-800 dark:text-amber-200", icona: HardHat },
  fatture: { tinta: "bg-emerald-100 text-emerald-950 dark:bg-stone-800 dark:text-emerald-200", icona: Receipt },
  merce: { tinta: "bg-teal-100 text-teal-950 dark:bg-stone-800 dark:text-teal-200", icona: Truck },
  persone: { tinta: "bg-stone-100 text-stone-950 dark:bg-stone-800 dark:text-stone-200", icona: CalendarClock },
};
const ALTRE: Copertina[] = [
  { tinta: "bg-orange-100 text-orange-950 dark:bg-stone-800 dark:text-orange-200", icona: Building2 }, { tinta: "bg-teal-100 text-teal-950 dark:bg-stone-800 dark:text-teal-200", icona: Wallet }, { tinta: "bg-emerald-100 text-emerald-950 dark:bg-stone-800 dark:text-emerald-200", icona: FileText },
  { tinta: "bg-amber-100 text-amber-950 dark:bg-stone-800 dark:text-amber-200", icona: HardHat }, { tinta: "bg-stone-100 text-stone-950 dark:bg-stone-800 dark:text-stone-200", icona: Settings },
];

export const copertina = (id: string, posto = 0) => PER_CORSO[id] ?? ALTRE[posto % ALTRE.length];
