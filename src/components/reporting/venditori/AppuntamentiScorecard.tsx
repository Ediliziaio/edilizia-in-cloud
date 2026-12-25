import { CalendarCheck } from "lucide-react";
import { Attesa, BarreConfronto, Pannello, Vuoto } from "@/components/dashboard/PezziCruscotti";
import { numeroReport, percentoReport } from "@/components/reporting/PezziReport";
import type { VendorKPI } from "@/hooks/useVendorReport";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Che fine fanno gli appuntamenti fissati, e quanti diventano una trattativa o una vendita. */
export function AppuntamentiScorecard({ kpi, isLoading }: { kpi: VendorKPI | null; isLoading: boolean }) {
  const t = useT();
  const fissati = kpi?.appuntamenti_fissati ?? 0, fatti = kpi?.appuntamenti_effettuati ?? 0, mancati = kpi?.appuntamenti_no_show ?? 0;
  const riga = (id: string, nome: string, n: number, nota?: string) => ({ id, nome, valore: n, testo: numeroReport(n), nota });
  return (
    <Pannello icona={CalendarCheck} titolo={t("Appuntamenti")} tinta="acqua">
      {isLoading ? <Attesa righe={4} /> : !fissati ? <Vuoto>{t("Nessun appuntamento nel periodo.")}</Vuoto> : (
        <>
          <BarreConfronto righe={[
            riga("fissati", t("Fissati"), fissati),
            riga("fatti", t("Fatti"), fatti),
            riga("mancati", t("Il cliente non si è presentato"), mancati),
            riga("aperti", t("Futuri o senza esito"), Math.max(0, fissati - fatti - mancati)),
          ]} />
          {fatti > 0 && <p className="mt-3 text-xs text-muted-foreground">{t("Di quelli fatti, il {a} ha una trattativa e il {b} una vendita.", { a: percentoReport(kpi?.tasso_app_to_opp), b: percentoReport(kpi?.tasso_app_to_close) })}</p>}
        </>
      )}
    </Pannello>
  );
}
