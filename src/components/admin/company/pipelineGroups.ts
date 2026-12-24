import { differenceInDays } from "date-fns";
import { getAdminRevenueState, type AdminRevenueCompanyLike } from "@/lib/adminRevenue";

export type DividiPer = "stato" | "salute" | "incasso" | "piano" | "accesso";
export const DIVIDI_PER: { id: DividiPer; label: string }[] = [
  { id: "stato", label: "Stato" }, { id: "salute", label: "Salute" }, { id: "incasso", label: "Incasso" },
  { id: "piano", label: "Piano" }, { id: "accesso", label: "Ultimo accesso" },
];
export const leggiDividiPer = (valore: string | null): DividiPer => DIVIDI_PER.find(d => d.id === valore)?.id ?? "stato";

const TINTE = {
  cielo: { testata: "border-t-sky-500 bg-sky-50 dark:bg-sky-950/40", numero: "bg-sky-200 text-sky-950" },
  blu: { testata: "border-t-blue-500 bg-blue-50 dark:bg-blue-950/40", numero: "bg-blue-200 text-blue-950" },
  verde: { testata: "border-t-emerald-500 bg-emerald-50 dark:bg-emerald-950/40", numero: "bg-emerald-200 text-emerald-950" },
  ambra: { testata: "border-t-orange-500 bg-orange-50 dark:bg-orange-950/40", numero: "bg-orange-200 text-orange-950" },
  rosso: { testata: "border-t-red-500 bg-red-50 dark:bg-red-950/40", numero: "bg-red-200 text-red-950" },
  viola: { testata: "border-t-violet-500 bg-violet-50 dark:bg-violet-950/40", numero: "bg-violet-200 text-violet-950" },
  grigio: { testata: "border-t-slate-400 bg-slate-50 dark:bg-slate-900", numero: "bg-slate-200 text-slate-900" },
};
type Tinta = keyof typeof TINTE;
const colonna = (key: string, label: string, tinta: Tinta) => ({ key, label, ...TINTE[tinta] });
export type Colonna = ReturnType<typeof colonna>;

const FISSE: Record<Exclude<DividiPer, "piano">, Colonna[]> = {
  stato: [colonna("free", "Scopri", "cielo"), colonna("trial", "In prova", "blu"), colonna("active", "Attivo", "verde"), colonna("suspended", "Sospeso", "ambra"), colonna("expired", "Scaduto", "rosso")],
  salute: [colonna("critical", "Critico", "rosso"), colonna("at_risk", "A rischio", "ambra"), colonna("healthy", "In salute", "verde")],
  incasso: [colonna("paying", "Paga", "verde"), colonna("complimentary", "Regalato", "viola"), colonna("free_plan", "Piano gratuito", "cielo"), colonna("trial", "In prova", "blu"), colonna("not_active", "Sospeso o scaduto", "rosso")],
  accesso: [colonna("oggi", "Oggi", "verde"), colonna("settimana", "Ultimi 7 giorni", "cielo"), colonna("mese", "8–30 giorni", "ambra"), colonna("oltre", "Oltre 30 giorni", "rosso"), colonna("mai", "Mai entrate", "viola")],
};
const RESTO: Record<DividiPer, string> = { stato: "Altro", salute: "Senza voto", incasso: "Altro", piano: "Senza piano", accesso: "Dato non disponibile" };
const TINTE_PIANO: Tinta[] = ["viola", "blu", "verde", "cielo", "ambra"];

interface Azienda extends AdminRevenueCompanyLike {
  id: string; status: string; subscription_plans: { name: string; price_monthly: number } | null;
}
export interface DatiGruppo {
  salute: Record<string, { health: string }>;
  /** null finché gli accessi non sono letti: non vuol dire «mai entrata». */
  accessi: Record<string, string | null | undefined> | null;
}

function chiave(per: DividiPer, c: Azienda, dati: DatiGruppo, oggi: Date): string {
  switch (per) {
    case "stato": return c.status || "trial";
    case "salute": return dati.salute[c.id]?.health ?? "";
    case "incasso": return c.status === "trial" ? "trial" : getAdminRevenueState(c);
    case "piano": return c.subscription_plans?.name ?? "";
    case "accesso": {
      if (!dati.accessi) return "";
      const quando = dati.accessi[c.id];
      if (!quando) return "mai";
      const giorni = differenceInDays(oggi, new Date(quando));
      return giorni < 1 ? "oggi" : giorni <= 7 ? "settimana" : giorni <= 30 ? "mese" : "oltre";
    }
  }
}

/** Colonne con almeno un'azienda: una vuota ruba spazio. Un valore sconosciuto finisce nell'ultima, mai in una sbagliata. */
export function dividiAziende<C extends Azienda>(aziende: C[], per: DividiPer, dati: DatiGruppo, oggi = new Date()) {
  const fisse = per !== "piano" ? FISSE[per] : [...new Map(aziende.flatMap(c => c.subscription_plans ? [[c.subscription_plans.name, c.subscription_plans.price_monthly] as const] : []))]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([nome], i) => colonna(nome, nome, TINTE_PIANO[i % TINTE_PIANO.length]));
  const gruppi = new Map<string, C[]>(fisse.map((c): [string, C[]] => [c.key, []]));
  const resto: C[] = [];
  for (const c of aziende) (gruppi.get(chiave(per, c, dati, oggi)) ?? resto).push(c);
  return [...fisse.map(c => ({ ...c, aziende: gruppi.get(c.key)! })), { ...colonna("__resto", RESTO[per], "grigio"), aziende: resto }]
    .filter(c => c.aziende.length > 0);
}
