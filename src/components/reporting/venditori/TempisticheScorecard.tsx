import { Timer } from "lucide-react";
import { Attesa, BarreConfronto, Pannello, Vuoto } from "@/components/dashboard/PezziCruscotti";
import { numeroReport } from "@/components/reporting/PezziReport";
import type { VendorKPI } from "@/hooks/useVendorReport";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Quanti giorni passano da quando nasce la trattativa a quando si chiude. */
export function TempisticheScorecard({ kpi, isLoading }: { kpi: VendorKPI | null; isLoading: boolean }) {
  const t = useT();
  const vinte = kpi?.opp_vinte ?? 0, perse = kpi?.opp_perse ?? 0;
  const riga = (id: string, nome: string, giorni: number | undefined, colore?: string) => ({ id, nome, valore: giorni ?? 0, testo: t("{n} giorni", { n: numeroReport(giorni) }), colore });
  return (
    <Pannello icona={Timer} titolo={t("Quanto ci vuole a chiudere")} tinta="arancio">
      {isLoading ? <Attesa righe={4} /> : !vinte && !perse ? <Vuoto>{t("Nessuna trattativa chiusa nel periodo.")}</Vuoto> : (
        <BarreConfronto righe={[
          ...(vinte ? [riga("media", t("Media delle vinte"), kpi?.avg_giorni_chiusura), riga("min", t("La più veloce"), kpi?.min_giorni_chiusura), riga("max", t("La più lenta"), kpi?.max_giorni_chiusura)] : []),
          ...(perse ? [riga("perse", t("Media delle perse"), kpi?.avg_giorni_chiusura_perse, "hsl(var(--muted-foreground) / 0.5)")] : []),
        ]} />
      )}
    </Pannello>
  );
}
