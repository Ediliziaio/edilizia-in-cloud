import { useConsumiOrdine } from "@/hooks/useConsumiOrdine";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import { riconcilia, type Ordine } from "@/lib/orders/consumoAcquisto";

export function ConsumiAcquisti({ orderId, ordini }: { orderId: string; ordini: Ordine[] }) {
  const t = useT();
  const { attivo, lettura } = useConsumiOrdine(orderId, true);
  if (!attivo) return null;
  if (lettura.isError) return <button type="button" className="min-h-10 underline" onClick={() => void lettura.refetch()}>{t("Materiali")} · {t("Riprova")}</button>;
  if (!lettura.data || lettura.isFetching || lettura.isPaused) return <p role="status">{t("Aggiornamento in corso…")}</p>;
  const dati = lettura.data;
  return <ul className="space-y-2 py-2">{ordini.map(o => {
    const d = riconcilia(o,dati);
    return <li key={o.id}><b>{o.oda_number ?? t("Ordine di acquisto")}</b> · {d ?
      <>{t("Consumo")} ≈ {formatCurrency(d.consumato)} · {t("Da fatturare")} ≈ {formatCurrency(d.provvisorio)} · {t("Residuo")} ≈ {formatCurrency(d.residuo)}</>
      : t("Importo da verificare")}</li>;
  })}</ul>;
}
