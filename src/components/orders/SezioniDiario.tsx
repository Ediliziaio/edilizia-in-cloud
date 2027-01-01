/**
 * Dentro Cantiere → Rapportini, il giornale segue i permessi e il piano della commessa.
 * Non è una scheda in più: stessa pagina, un selettore accanto ai numeri del riquadro. Il numero dei rendiconti lo legge
 * chi ha il permesso sugli importi (la stessa richiesta dell'elenco, che quindi non si rifà).
 */
import { useQuery } from "@tanstack/react-query";
import { usePermissions } from "@/hooks/usePermissions";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { elencoRendiconti } from "@/lib/rendiconti/rendicontiGiornalieri";
import { FiltriSezione } from "@/components/orders/SezioneCommessa";
import type { SezioneDiario } from "@/lib/orders/detailNavigation";

export function SezioniDiario({ orderId, value, onChange, nRapportini, vedeGiornale, nGiornale }: {
  orderId: string;
  value: SezioneDiario;
  onChange: (v: SezioneDiario) => void;
  nRapportini?: number | null;
  vedeGiornale: boolean;
  nGiornale?: number | null;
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
  if (vedeGiornale) voci.push({ valore: "giornale", etichetta: t("Giornale lavori"), n: nGiornale });
  return (
    <FiltriSezione modi
      className={vedeGiornale ? "max-w-full max-sm:grid max-sm:grid-cols-3 max-sm:items-stretch max-sm:[&>button]:h-auto max-sm:[&>button]:flex-col max-sm:[&>button]:justify-between max-sm:[&>button]:gap-1 max-sm:[&>button]:whitespace-normal max-sm:[&>button]:p-1 max-sm:[&>button]:leading-tight max-sm:[&>button]:[overflow-wrap:anywhere]" : undefined}
      etichetta={t("Sezione")} scelto={value} onScegli={onChange}
      voci={voci.map((v) => ({ valore: v.valore, nome: v.etichetta, n: v.n, voce: typeof v.n === "number" ? `${v.etichetta} (${v.n})` : undefined }))} />
  );
}
