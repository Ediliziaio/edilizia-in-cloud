import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { etichettaContoDocumento, type ContoDocumento } from "@/hooks/useContiDocumenti";
export function ContoDocumentoCella({ documenti, loading, error, retry }: { documenti: ContoDocumento[]; loading: boolean; error: boolean; retry: () => void }) {
  const t = useT();
  if (error) return <button type="button" className="text-xs underline text-destructive" onClick={e => { e.stopPropagation(); retry(); }}>{t("Conti non caricati: riprova")}</button>;
  if (loading) return <span className="text-xs text-muted-foreground">{t("Caricamento…")}</span>;
  const testo = [...new Set(documenti.map(d => etichettaContoDocumento(d, t)))].join("; ");
  return <span className="block max-w-[240px] truncate text-xs" title={testo || t("Conto non disponibile o documento da classificare")}>{testo || "—"}</span>;
}
