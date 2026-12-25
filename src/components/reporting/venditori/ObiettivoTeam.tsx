/** Il venduto del periodo contro gli obiettivi mensili (`sales_targets`): in tutto, poi per venditore dal più avanti. */
import { Target } from "lucide-react";
import { BarreConfronto, Pannello } from "@/components/dashboard/PezziCruscotti";
import { percentoReport } from "@/components/reporting/PezziReport";
import type { VendorKPI } from "@/hooks/useVendorReport";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrencyCompact } from "@/lib/formatters";

export function ObiettivoTeam({ kpiList, obiettivi, agentId }: {
  kpiList: VendorKPI[];
  obiettivi: Map<string, { fatturato: number; contratti: number }> | undefined;
  /** «tutti» o il venditore scelto nel filtro. */
  agentId: string;
}) {
  const t = useT();
  const righe = kpiList
    .filter((k) => agentId === "tutti" || k.agent_id === agentId)
    .map((k) => ({ id: k.agent_id, nome: k.nome_agente, fatto: Number(k.fatturato_generato) || 0, obiettivo: obiettivi?.get(k.agent_id)?.fatturato ?? 0 }))
    .filter((r) => r.obiettivo > 0)
    .sort((a, b) => b.fatto / b.obiettivo - a.fatto / a.obiettivo);
  if (!righe.length) return null;
  const fatto = righe.reduce((s, r) => s + r.fatto, 0), obiettivo = righe.reduce((s, r) => s + r.obiettivo, 0);
  const barra = (id: string, nome: string, x: number, y: number) => ({
    id, nome, valore: (x / y) * 100, testo: percentoReport((x / y) * 100, 0), nota: t("{accesi} su {totale}", { accesi: formatCurrencyCompact(x), totale: formatCurrencyCompact(y) }),
  });
  return (
    <Pannello icona={Target} titolo={t("Obiettivi")} nota={fatto >= obiettivo ? t("raggiunti") : t("mancano {importo}", { importo: formatCurrencyCompact(obiettivo - fatto) })}>
      <BarreConfronto massimo={100} righe={[
        ...(righe.length > 1 ? [barra("team", t("Tutto il team"), fatto, obiettivo)] : []),
        ...righe.map((r) => barra(r.id, r.nome, r.fatto, r.obiettivo)),
      ]} />
    </Pannello>
  );
}
