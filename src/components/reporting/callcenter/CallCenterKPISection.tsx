import { CalendarCheck, Clock, PhoneCall, PhoneIncoming, Users } from "lucide-react";
import { NumeroChiave, type TonoCifra } from "@/components/dashboard/PezziCruscotti";
import { numeroReport, percentoReport, useDurata } from "@/components/reporting/PezziReport";
import { FasciaNumeri } from "@/components/shared/FasciaNumeri";
import type { CallCenterKPI } from "@/hooks/useCallCenterReport";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { variazionePercentuale } from "@/lib/kpi/definizioniComuni";
import { TINTA_DI } from "@/lib/cruscotto/tinte";
import { fasciaSoglie } from "@/lib/reporting/callCenterNumeri";

/** Sotto questo numero di casi un tasso si legge ma non si giudica: 1 su 1 non è «100%, ottimo». */
const CASI_MINIMI = 5;

/** Il tono di un numero: senza dato, o con pochi casi, è neutro. */
function tono(v: number | null | undefined, casi: number, soglie: readonly [number, number], meglioSeMinore = false): TonoCifra {
  const f = casi < CASI_MINIMI ? null : fasciaSoglie(v, soglie, meglioSeMinore);
  return f === "scarso" ? "male" : f === "medio" ? "attenzione" : "neutro";
}

interface Props {
  kpi: CallCenterKPI | null;
  /** Gli stessi numeri sul periodo prima (stessi giorni, tanti mesi prima). */
  prima?: CallCenterKPI | null;
  isLoading: boolean;
}

/** I cinque numeri del call center, nell'ordine in cui succedono le cose: si chiama, si risponde, si fissa, si presentano. */
export function CallCenterKPISection({ kpi, prima, isLoading }: Props) {
  const t = useT();
  const durata = useDurata();
  // Senza il periodo prima (o con zero contatti) niente confronto.
  const p = prima && (prima.lead_assegnati ?? 0) > 0 ? prima : null;
  // Fra due tassi la differenza percentuale confonde: si scrive com'era prima.
  const eraTasso = (v: number | null | undefined) => (p && v != null ? { pct: null as number | null, prima: percentoReport(v) } : undefined);
  const assegnati = kpi?.lead_assegnati ?? 0, chiamati = kpi?.lead_lavorati ?? 0, risposte = kpi?.lead_contattati ?? 0, fissati = kpi?.appuntamenti_fissati ?? 0;

  return (
    <FasciaNumeri label={t("Call center")}>
      <NumeroChiave icona={PhoneCall} tinta={TINTA_DI.chiamate} nome={t("Contatti chiamati")} valore={percentoReport(kpi?.pct_lead_lavorati)} attesa={isLoading}
        tono={tono(kpi?.pct_lead_lavorati, assegnati, [70, 90])} variazione={eraTasso(p?.pct_lead_lavorati)}
        nota={t("{n} su {totale} assegnati", { n: numeroReport(chiamati), totale: numeroReport(assegnati) })} />
      <NumeroChiave icona={Clock} tinta={TINTA_DI.daFare} nome={t("Tempo alla prima chiamata")} valore={durata(kpi?.avg_speed_to_lead_min)} attesa={isLoading}
        tono={tono(kpi?.avg_speed_to_lead_min, chiamati, [5, 60], true)}
        variazione={p && kpi?.avg_speed_to_lead_min != null && p.avg_speed_to_lead_min != null ? { pct: variazionePercentuale(kpi.avg_speed_to_lead_min, p.avg_speed_to_lead_min), piuEMeglio: false, prima: durata(p.avg_speed_to_lead_min) } : undefined}
        nota={kpi?.pct_entro_5min != null ? t("{percentuale} entro 5 minuti", { percentuale: percentoReport(kpi.pct_entro_5min) }) : undefined} />
      <NumeroChiave icona={PhoneIncoming} tinta={TINTA_DI.lead} nome={t("Hanno risposto")} valore={percentoReport(kpi?.tasso_contatto)} attesa={isLoading}
        tono={tono(kpi?.tasso_contatto, chiamati, [40, 60])} variazione={eraTasso(p?.tasso_contatto)}
        nota={t("{n} su {totale} chiamati", { n: numeroReport(risposte), totale: numeroReport(chiamati) })} />
      <NumeroChiave icona={CalendarCheck} tinta={TINTA_DI.appuntamenti} nome={t("Appuntamenti fissati")} valore={numeroReport(fissati)} attesa={isLoading}
        variazione={p ? { pct: variazionePercentuale(fissati, p.appuntamenti_fissati), prima: numeroReport(p.appuntamenti_fissati) } : undefined}
        nota={kpi?.tasso_app_su_contattati != null ? t("{percentuale} di chi ha risposto", { percentuale: percentoReport(kpi.tasso_app_su_contattati) }) : undefined} />
      <NumeroChiave icona={Users} tinta={TINTA_DI.contratti} nome={t("Si sono presentati")} valore={percentoReport(kpi?.tasso_show_up)} attesa={isLoading}
        tono={tono(kpi?.tasso_show_up, fissati, [50, 70])} variazione={eraTasso(p?.tasso_show_up)}
        nota={t("{n} su {totale} fissati", { n: numeroReport(kpi?.show_up_count ?? 0), totale: numeroReport(fissati) })} />
    </FasciaNumeri>
  );
}
