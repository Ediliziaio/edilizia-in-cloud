import { format, parseISO } from "date-fns";
import { dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";
import { taskToday } from "./workspace";

/** «4 dic»: l'anno si scrive solo quando non è quello in corso. */
export const dataBreve = (giorno: string, oggi = taskToday()) =>
  format(parseISO(giorno.slice(0, 10)), giorno.slice(0, 4) === oggi.slice(0, 4) ? "d MMM" : "d MMM yyyy", { locale: dateFnsCampo() });
