/**
 * Dentro Cantiere → Rapportini (27/11/2026): due voci, il diario interno e i rendiconti al committente.
 * Non è una scheda in più: stessa pagina, un selettore accanto ai numeri del riquadro. Il numero dei rendiconti lo legge
 * chi ha il permesso sugli importi (la stessa richiesta dell'elenco, che quindi non si rifà).
 */
import { useQuery } from "@tanstack/react-query";
import { usePermissions } from "@/hooks/usePermissions";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { elencoRendiconti } from "@/lib/rendiconti/rendicontiGiornalieri";
import { FiltriSezione } from "@/components/orders/SezioneCommessa";
import type { SezioneDiario } from "@/lib/orders/detailNavigation";

export function SezioniDiario({ orderId, value, onChange, nRapportini }: {
  orderId: string;
  value: SezioneDiario;
  onChange: (v: SezioneDiario) => void;
  nRapportini?: number | null;
}) {
  const t = useT();
  const { canViewOrderAmounts } = usePermissions();
  const elenco = useQuery({
    queryKey: ["rendiconti-giornalieri", orderId],
    enabled: canViewOrderAmounts,
    queryFn: () => elencoRendiconti(orderId),
  });
  const voci: Array<{ valore: SezioneDiario; etichetta: string; n?: number | null }> = [
    { valore: "rapportini", etichetta: t("Rapportini"), n: nRapportini },
    { valore: "rendiconti", etichetta: t("Rendiconti al committente"), n: canViewOrderAmounts ? elenco.data?.length : null },
  ];
  return (
    <FiltriSezione modi etichetta={t("Rapportini e rendiconti")} scelto={value} onScegli={onChange}
      voci={voci.map((v) => ({ valore: v.valore, nome: v.etichetta, n: v.n, voce: typeof v.n === "number" ? `${v.etichetta} (${v.n})` : undefined }))} />
  );
}
