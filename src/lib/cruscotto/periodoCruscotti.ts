/**
 * Il periodo delle quattro dashboard (23/12/2026): uno solo, scelto una volta.
 *
 * Prima ognuna aveva il suo: il Cruscotto partiva dagli ultimi 30 giorni, Marketing da questo
 * mese, il Call center dal suo, e passando dall'una all'altra gli stessi incassi cambiavano
 * cifra. Vive nella sessione del browser: domani mattina si riparte dagli ultimi 30 giorni.
 */
import { useMemo } from "react";
import { differenceInCalendarDays, format, isSameDay, isSameMonth, isSameYear, isValid, parseISO, subDays } from "date-fns";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { getDateRange } from "@/lib/dateRangeUtils";
import { giornoLocale } from "@/lib/kpi/definizioniComuni";
import { dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

export type PresetPeriodo = "today" | "yesterday" | "last7" | "last30" | "month" | "quarter" | "year" | "custom";

/** Nell'ordine in cui si propongono. Il calendario («custom») sta accanto all'elenco. */
export const PERIODI: ReadonlyArray<{ id: Exclude<PresetPeriodo, "custom">; nome: string }> = [
  { id: "today", nome: "Oggi" },
  { id: "yesterday", nome: "Ieri" },
  { id: "last7", nome: "Ultimi 7 giorni" },
  { id: "last30", nome: "Ultimi 30 giorni" },
  { id: "month", nome: "Questo mese" },
  { id: "quarter", nome: "Ultimi 90 giorni" },
  { id: "year", nome: "Quest'anno" },
];

const PREDEFINITO: PresetPeriodo = "last30";

interface StatoPeriodo {
  preset: PresetPeriodo;
  /** «yyyy-MM-dd», solo con le date scelte dal calendario. */
  dal: string | null;
  al: string | null;
  scegli: (preset: Exclude<PresetPeriodo, "custom">) => void;
  scegliGiorni: (da: Date, a: Date) => void;
}

const giornoValido = (g: unknown): g is string => typeof g === "string" && /^\d{4}-\d{2}-\d{2}$/.test(g) && isValid(parseISO(g));

/** Solo ciò che si capisce: un valore di una versione vecchia, o rotto, torna ai 30 giorni. */
function salvatoValido(salvato: unknown): Pick<StatoPeriodo, "preset" | "dal" | "al"> | null {
  const s = salvato as Partial<StatoPeriodo> | null;
  if (!s || typeof s !== "object") return null;
  if (s.preset === "custom") return giornoValido(s.dal) && giornoValido(s.al) ? { preset: "custom", dal: s.dal, al: s.al } : null;
  return PERIODI.some((p) => p.id === s.preset) ? { preset: s.preset as PresetPeriodo, dal: null, al: null } : null;
}

const usePeriodoSalvato = create<StatoPeriodo>()(
  persist(
    (set) => ({
      preset: PREDEFINITO,
      dal: null as string | null,
      al: null as string | null,
      scegli: (preset) => set({ preset, dal: null, al: null }),
      scegliGiorni: (da, a) => set({ preset: "custom", dal: format(da, "yyyy-MM-dd"), al: format(a, "yyyy-MM-dd") }),
    }),
    {
      name: "cruscotti-periodo",
      storage: createJSONStorage(() => window.sessionStorage),
      partialize: ({ preset, dal, al }) => ({ preset, dal, al }),
      merge: (salvato, iniziale) => ({ ...iniziale, ...(salvatoValido(salvato) ?? {}) }),
    },
  ),
);

/** Gli stessi giorni, subito prima: serve a dire se un numero sale o scende. */
export function periodoPrima(da: Date, a: Date): { da: Date; a: Date } {
  return { da: subDays(da, differenceInCalendarDays(a, da) + 1), a: subDays(da, 1) };
}

/** «1–21 ott», «28 set – 4 ott», «21 ott»; l'anno solo a cavallo di due anni. */
export function intervalloInParole(da: Date, a: Date): string {
  const locale = dateFnsCampo();
  if (!isSameYear(da, a)) return `${format(da, "d MMM yyyy", { locale })} – ${format(a, "d MMM yyyy", { locale })}`;
  if (isSameDay(da, a)) return format(da, "d MMM", { locale });
  if (isSameMonth(da, a)) return `${format(da, "d", { locale })}–${format(a, "d MMM", { locale })}`;
  return `${format(da, "d MMM", { locale })} – ${format(a, "d MMM", { locale })}`;
}

export interface PeriodoCruscotti extends Pick<StatoPeriodo, "scegli" | "scegliGiorni"> {
  preset: PresetPeriodo;
  /** Primo istante del primo giorno e ultimo istante dell'ultimo, ora locale. */
  da: Date;
  a: Date;
  /** In italiano, da passare a `t()`: «Ultimi 30 giorni», «Personalizzato». */
  nome: string;
}

export function usePeriodoCruscotti(): PeriodoCruscotti {
  const { preset, dal, al, scegli, scegliGiorni } = usePeriodoSalvato();
  // Una pagina lasciata aperta di notte: al primo ridisegno dopo mezzanotte «oggi» è quello nuovo.
  const oggi = giornoLocale();
  return useMemo(() => {
    const { from, to } = getDateRange(preset, dal ? parseISO(dal) : undefined, al ? parseISO(al) : undefined);
    return { preset, da: from, a: to, nome: PERIODI.find((p) => p.id === preset)?.nome ?? "Personalizzato", scegli, scegliGiorni };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preset, dal, al, oggi, scegli, scegliGiorni]);
}

/** La Reportistica aperta sullo stesso periodo: tornando indietro il Cruscotto è ancora su quello. */
export const urlReportistica = (scheda: "crm-vendite" | "calls", { da, a }: { da: Date; a: Date }) =>
  `/azienda/marketing/reportistica?tab=${scheda}&intervallo=custom&da=${format(da, "yyyy-MM-dd")}&a=${format(a, "yyyy-MM-dd")}`;
