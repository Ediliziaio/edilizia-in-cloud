import { format, parseISO } from "date-fns";
import { dateFnsCampo, type useT } from "@/lib/campo/lingua/LinguaCampo";
import { planningDay } from "@/lib/orders/planning";
import type { FaseCrono } from "@/lib/orders/cronoprogramma";

type Traduttore = ReturnType<typeof useT>;
/** Date brevi e lunghe e «N giorni» nella lingua di chi guarda. */
export const formatiCrono = (tr: Traduttore) => ({
  breve: (d: string) => planningDay(d) ? format(parseISO(d), "dd/MM", { locale: dateFnsCampo() }) : tr("Da verificare"),
  lunga: (d: string) => planningDay(d) ? format(parseISO(d), "dd/MM/yyyy", { locale: dateFnsCampo() }) : tr("Da verificare"),
  giorni: (n: number) => tr(n === 1 ? "{n} giorno" : "{n} giorni", { n }),
});

export const ETICHETTA_STATO: Record<FaseCrono["stato"], string> = {
  da_iniziare: "Da iniziare",
  in_corso: "In corso",
  completata: "Completata",
};
