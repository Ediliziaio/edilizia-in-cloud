import type { ContatoriRichiesta, SupplierRfq } from "@/hooks/useSupplierRfqs";
import { formatCurrency } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/**
 * L'importo di una richiesta d'offerta negli elenchi. «Migliore» esiste solo tra offerte confrontabili: quando le
 * offerte ci sono ma manca qualcosa per confrontarle lo si dice, col motivo, invece di un trattino che sembra «nessuna
 * offerta». Di una richiesta aggiudicata si mostra l'offerta scelta.
 */
export function MiglioreOfferta({ richiesta, contatori }: {
  richiesta: Pick<SupplierRfq, "status" | "supplier_id_aggiudicato">;
  contatori?: ContatoriRichiesta;
}) {
  const t = useT();
  if (contatori?.migliore != null)
    return <span className="font-medium" title={t("Migliore offerta")}>{formatCurrency(contatori.migliore)}</span>;
  const scelta = richiesta.status === "aggiudicata" ? contatori?.totali?.[richiesta.supplier_id_aggiudicato ?? ""] : null;
  if (scelta != null)
    return <span className="font-medium" title={t("Aggiudicata")}>{formatCurrency(scelta)}</span>;
  if (contatori?.daCompletare)
    return <span className="text-xs text-muted-foreground" title={t(contatori.daCompletare)}>{t("Da verificare")}</span>;
  return <>—</>;
}
