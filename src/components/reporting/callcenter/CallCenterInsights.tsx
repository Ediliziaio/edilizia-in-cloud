/**
 * Come si lavora: il ritmo delle chiamate, senza giudizi (25/12/2026). Prima qui c'erano «Insights automatici» con emoji
 * che ripetevano la diagnosi e facevano i complimenti per il 100% su un caso solo.
 */
import { Hash, Repeat, Timer } from "lucide-react";
import { useDurata, numeroReport } from "@/components/reporting/PezziReport";
import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import type { CallCenterKPI } from "@/hooks/useCallCenterReport";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function CallCenterInsights({ kpi }: { kpi: CallCenterKPI | null }) {
  const t = useT();
  const durata = useDurata();
  if (!kpi?.tentativi_totali) return null;
  return (
    <FasciaNumeri label={t("Ritmo delle chiamate")}>
      <Dato icona={Hash} nome={t("Chiamate al giorno")} valore={numeroReport(kpi.chiamate_per_giorno)} nota={t("{n} in tutto", { n: numeroReport(kpi.tentativi_totali) })} />
      <Dato icona={Repeat} nome={t("Chiamate per avere una risposta")} valore={numeroReport(kpi.tentativi_per_contatto)} />
      <Dato icona={Timer} nome={t("Durata media")} valore={durata(kpi.durata_media_min)} nota={t("solo chiamate con risposta")} />
    </FasciaNumeri>
  );
}
