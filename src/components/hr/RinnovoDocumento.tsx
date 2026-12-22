import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatDateShort } from "@/lib/formatters";
import { categoriaLabel } from "@/types/hrDocumenti";

/** Sotto un documento vecchio: quale l'ha rinnovato. Se non è sicuro lo si dice, e decide l'ufficio archiviandolo. */
export function RinnovoDocumento({ rinnovo, certo }: { rinnovo: { titolo: string | null; categoria: string; data_scadenza: string | null }; certo: boolean }) {
  const t = useT();
  const dati = { titolo: rinnovo.titolo?.trim() || t(categoriaLabel(rinnovo.categoria)), data: formatDateShort(rinnovo.data_scadenza) };
  return <span className={`block text-xs ${certo ? "text-muted-foreground" : "text-amber-800"}`}>
    {certo ? t("Rinnovato con «{titolo}», scade il {data}", dati) : t("Forse già rinnovato con «{titolo}», scade il {data}. Se è così, archivialo.", dati)}
  </span>;
}
