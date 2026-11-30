import { useCallback } from "react";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { controllaFotoPrimaInvio } from "@/lib/files/qualitaDocumento";

/** L'originale resta intatto: chi invia può tornare alle foto oppure proseguire consapevolmente. */
export function useConfermaQualitaFoto() {
  const confirm = useConfirm(), t = useT();
  return useCallback(async (files: ReadonlyArray<File>, attuale: () => boolean = () => true): Promise<boolean> => {
    const avvisi = await controllaFotoPrimaInvio(files);
    if (!attuale()) return false;
    if (!avvisi.length) return true;
    const confermato = await confirm({
      title: t("Controlla le foto prima di inviarle"),
      description: avvisi.slice(0, 5).map(a => `${a.file.name}: ${t(a.messaggio)}`).join("\n")
        + (avvisi.length > 5 ? "\n" + t("Altri avvisi nelle foto: {n}.", { n: avvisi.length - 5 }) : "")
        + "\n\n" + t("Puoi sostituire la foto o inviarla comunque. L'originale non viene modificato."),
      confirmLabel: t("Invia comunque"), cancelLabel: t("Torna alle foto"), variant: "default",
    });
    return confermato && attuale();
  }, [confirm, t]);
}
