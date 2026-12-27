import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/**
 * La conferma prima di convertire una proforma o un preventivo. Il documento di partenza viene annullato,
 * quindi si chiede da ogni punto da cui si converte: dal menu dell'elenco partiva al primo clic.
 */
export function ConvertiInFatturaDialog({ documento, onChiudi, onConverti }: {
  documento: { tipo?: string; numero?: string | null } | null;
  onChiudi: () => void;
  onConverti: () => void;
}) {
  const t = useT();
  return (
    <AlertDialog open={!!documento} onOpenChange={(aperto) => { if (!aperto) onChiudi(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("Convertire in fattura?")}</AlertDialogTitle>
          <AlertDialogDescription>
            {t("Verrà creata una nuova fattura con gli stessi dati di {valore} N° {numero}. Il documento originale verrà segnato come annullato.", {
              valore: documento?.tipo === "preventivo" ? t("Preventivo") : t("Proforma"),
              numero: String(documento?.numero ?? ""),
            })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
          <AlertDialogAction onClick={onConverti} className="bg-emerald-600 hover:bg-emerald-700">
            {t("Converti in Fattura")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
