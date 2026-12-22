import { differenceInCalendarDays, format, parseISO } from "date-fns";
import { dateFnsCampo, intlCampo, type useT } from "@/lib/campo/lingua/LinguaCampo";
import type { RichiestaStato } from "@/types/hr";

export const STATO_RICHIESTA: Record<RichiestaStato, { label: string; className: string }> = {
  in_attesa: { label: "In attesa", className: "bg-amber-100 text-amber-800" },
  approvata: { label: "Approvata", className: "bg-emerald-100 text-emerald-800" },
  rifiutata: { label: "Rifiutata", className: "bg-red-100 text-red-700" },
  annullata: { label: "Annullata", className: "bg-muted text-muted-foreground" },
  revocata: { label: "Revocata", className: "bg-muted text-muted-foreground" },
};

type Periodo = { data_inizio: string; data_fine: string; ore_richieste?: number | null };

/** «lun 7 dic» oppure «lun 7 → ven 11 dic»; l'anno solo quando non è quello corrente. */
export function periodoRichiesta(r: Periodo): string {
  const locale = dateFnsCampo();
  const dal = parseISO(r.data_inizio), al = parseISO(r.data_fine);
  const anno = al.getFullYear() === new Date().getFullYear() && dal.getFullYear() === al.getFullYear() ? "" : " yyyy";
  if (r.data_inizio === r.data_fine) return format(dal, `EEE d MMM${anno}`, { locale });
  const stessoMese = r.data_inizio.slice(0, 7) === r.data_fine.slice(0, 7);
  return `${format(dal, stessoMese ? "EEE d" : `EEE d MMM${anno}`, { locale })} → ${format(al, `EEE d MMM${anno}`, { locale })}`;
}

export function durataRichiesta(r: Periodo, t: ReturnType<typeof useT>): string {
  if (r.ore_richieste) return `${Number(r.ore_richieste).toLocaleString(intlCampo(), { maximumFractionDigits: 2 })} h`;
  const giorni = differenceInCalendarDays(parseISO(r.data_fine), parseISO(r.data_inizio)) + 1;
  return giorni === 1 ? t("1 giorno") : t("{n} giorni", { n: giorni });
}

/** «Entrata 08:00 · Uscita 17:30»: gli orari giusti scritti da chi chiede la correzione. */
export function orariRettifica(r: { rettifica_entrata?: string | null; rettifica_uscita?: string | null }, t: ReturnType<typeof useT>): string {
  return [r.rettifica_entrata && `${t("Entrata")} ${r.rettifica_entrata.slice(0, 5)}`, r.rettifica_uscita && `${t("Uscita")} ${r.rettifica_uscita.slice(0, 5)}`].filter(Boolean).join(" · ");
}
