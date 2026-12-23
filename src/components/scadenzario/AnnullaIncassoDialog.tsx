import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { Scadenza } from "@/hooks/useScadenzario";
import { formatCurrency } from "@/lib/formatters";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  scadenza: Scadenza | null;
  onClose: () => void;
  onConfirm: (id: string) => void;
  isPending: boolean;
}

/** L'incasso di un cliente, o il pagamento di uno stipendio o di un F24, segnato per errore. */
export function AnnullaIncassoDialog({ scadenza, onClose, onConfirm, isPending }: Props) {
  const t = useT();
  const uscita = scadenza?.direction === "uscita";
  const importo = formatCurrency(scadenza?.paid_amount ?? 0);
  const descrizione = scadenza?.description ?? "";
  return (
    <AlertDialog open={!!scadenza} onOpenChange={(aperto) => { if (!aperto && !isPending) onClose(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{uscita ? t("Togliere il pagamento di {importo}?", { importo }) : t("Annullare l'incasso di {importo}?", { importo })}</AlertDialogTitle>
          <AlertDialogDescription>
            {uscita ? t("«{descrizione}» torna da pagare e il movimento sparisce dalla prima nota.", { descrizione })
              : t("«{descrizione}» torna da incassare e il movimento sparisce dalla prima nota.", { descrizione })}
            {scadenza?.auto_source === "stipendio_cedolino" ? ` ${t("Anche la busta paga torna da pagare.")}` : ""}
            {scadenza?.invoice_id ? ` ${t("Se la fattura è importata da XML, si riaprono anche lei e la rata della commessa.")}` : ""}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={isPending}>{t("Lascia così")}</AlertDialogCancel>
          <AlertDialogAction
            disabled={isPending}
            onClick={(e) => { e.preventDefault(); if (scadenza) onConfirm(scadenza.id); }}
          >
            {uscita ? t("Togli il pagamento") : t("Annulla incasso")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
