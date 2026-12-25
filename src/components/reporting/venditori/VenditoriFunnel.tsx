/**
 * Dove sono oggi le trattative create nel periodo, fase per fase, nell'ordine della pipeline (`get_vendor_funnel_stages`).
 * Niente «conversione» fra una fase e l'altra: su una fotografia di dove stanno oggi non lo è (usciva anche 133%).
 */
import { Filter } from "lucide-react";
import { BarreConfronto, Pannello } from "@/components/dashboard/PezziCruscotti";
import { importoReport, numeroReport } from "@/components/reporting/PezziReport";
import type { FunnelStage } from "@/hooks/useVendorReport";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function VenditoriFunnel({ stages }: { stages: FunnelStage[] }) {
  const t = useT();
  if (!stages.length) return null;
  const totale = stages.reduce((a, s) => a + s.count_opp, 0);
  return (
    <Pannello icona={Filter} titolo={t("Trattative per fase")} nota={t("dove sono oggi le {n} nate nel periodo", { n: numeroReport(totale) })}>
      <BarreConfronto righe={stages.map((s, i) => ({ id: `${s.stage}-${i}`, nome: s.stage, valore: s.count_opp, testo: numeroReport(s.count_opp), nota: importoReport(s.valore_totale == null ? null : Math.round(s.valore_totale) * 100) }))} />
    </Pannello>
  );
}
