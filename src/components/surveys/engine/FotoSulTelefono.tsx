/** Una foto già al sicuro sul telefono e non ancora nel gestionale: si vede subito, con scritto a che punto è. */
import { useEffect, useRef } from "react";
import { CloudUpload, Loader2, Trash2 } from "lucide-react";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { togliFoto, type FotoInAttesa } from "@/lib/surveys/fotoInAttesa";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function FotoSulTelefono({ foto, inInvio }: { foto: FotoInAttesa; inInvio: boolean }) {
  const t = useT();
  const confirm = useConfirm();
  const img = useRef<HTMLImageElement>(null);
  useEffect(() => {
    if (!URL.createObjectURL) return;
    const url = URL.createObjectURL(new Blob([foto.dati], { type: foto.tipo }));
    if (img.current) img.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [foto.dati, foto.tipo]);
  const togli = async () => {
    if (await confirm({ title: t("Togliere la foto?"), description: t("Non è ancora stata inviata: si perde."), confirmLabel: t("Togli"), variant: "destructive" })) await togliFoto(foto.id);
  };
  return (
    <div className="relative aspect-square overflow-hidden rounded-lg border">
      <img ref={img} alt={foto.nome} className="h-full w-full object-cover" />
      <span className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-1 bg-black/65 px-1 py-1 text-[11px] font-medium leading-tight text-white">
        {inInvio ? <Loader2 className="h-3 w-3 shrink-0 animate-spin" /> : <CloudUpload className="h-3 w-3 shrink-0" />}
        {inInvio ? t("Invio…") : t("Da inviare")}
      </span>
      {!inInvio && (
        <button type="button" onClick={() => void togli()} aria-label={t("Togli la foto")} className="absolute right-0 top-0 flex h-11 w-11 items-start justify-end p-1">
          <span className="rounded-full bg-black/60 p-1.5 text-white"><Trash2 className="h-3.5 w-3.5" /></span>
        </button>
      )}
    </div>
  );
}
