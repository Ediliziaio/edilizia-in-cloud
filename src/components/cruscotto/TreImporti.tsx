/**
 * Imponibile, IVA e totale, sempre in quest'ordine: acquisito (che in cima è IVA inclusa) e
 * fatturato (che in cima è IVA esclusa) si confrontano sulla stessa base (30/12/2026).
 * Quello che non si conosce è «—», mai zero.
 */
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatEuroRiquadro } from "@/lib/controlloGestione/formatCG";

export function TreImporti({ imponibile, iva, totale }: { imponibile: number | null; iva: number | null; totale: number | null }) {
  const t = useT();
  return (
    <span className="dato-scomposto block tabular-nums">
      {t("Imponibile {a} · IVA {b} · Totale {c}", { a: formatEuroRiquadro(imponibile), b: formatEuroRiquadro(iva), c: formatEuroRiquadro(totale) })}
    </span>
  );
}
