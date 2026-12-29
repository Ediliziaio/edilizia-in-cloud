import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { SegnaPagataDialog } from "@/components/fatturazione/SegnaPagataDialog";
import { useDocumentoFiscale } from "@/hooks/useDocumentiFiscali";
import { residuoDaIncassare } from "@/lib/fatturazione/incassi";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/**
 * «Incassa» su una scadenza di una fattura emessa dal programma (29/12/2026). L'incasso si registra
 * sulla fattura, come da «Segna pagata»: movimento, prima nota e scadenza una volta sola. Prima si
 * apriva il modulo delle scadenze, che il database rifiuta per queste righe.
 */
export function IncassaFatturaScadenza({ documentoId, importo, onClose, onApriDocumento }: {
  documentoId: string;
  /** Il residuo della scadenza: con più rate si propone la rata, non tutta la fattura. */
  importo: number;
  onClose: () => void;
  /** La fattura non ha più niente da incassare: si apre, così si vede perché. */
  onApriDocumento: (id: string) => void;
}) {
  const t = useT();
  const { data: fattura, isError } = useDocumentoFiscale(documentoId);
  const daIncassare = !!fattura && residuoDaIncassare(fattura) > 0;
  const gestito = useRef(false);
  useEffect(() => {
    if (gestito.current || (!isError && (!fattura || daIncassare))) return;
    gestito.current = true;
    if (isError) toast.error(t("Impossibile aprire il documento. Riprova."));
    else onApriDocumento(documentoId);
    onClose();
  }, [isError, fattura, daIncassare, documentoId, onApriDocumento, onClose, t]);
  if (!fattura || !daIncassare) return null;
  return <SegnaPagataDialog open onOpenChange={(aperto) => { if (!aperto) onClose(); }} fatture={[fattura]} importoProposto={importo} />;
}
