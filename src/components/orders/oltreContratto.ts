import { formatCurrency } from "@/lib/formatters";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import type { quantitaOltreContratto } from "@/lib/orders/salSottofasi";

type Oltre = NonNullable<ReturnType<typeof quantitaOltreContratto>>;

/** Il lavoro fatto oltre la quantità del contratto, detto allo stesso modo nel modulo, sulla scheda e nelle voci. */
export function useFraseOltreContratto() {
  const t = useT();
  return (o: Oltre) => {
    const quantita = `${o.quantita.toLocaleString(intlCampo(), { maximumFractionDigits: 3 })}${o.unita ? ` ${o.unita}` : ""}`;
    return o.importo != null
      ? t("{quantita} oltre il contratto ({importo}): non entra nel SAL, serve un lavoro extra.", { quantita, importo: formatCurrency(o.importo) })
      : t("{quantita} oltre il contratto: non entra nel SAL, serve un lavoro extra.", { quantita });
  };
}
