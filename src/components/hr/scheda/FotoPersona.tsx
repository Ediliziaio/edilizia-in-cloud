/** La foto in testa alla scheda. Il file parte con «Salva» come il resto: chi esce senza salvare non lascia niente. */
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Camera } from "lucide-react";
import { toast } from "sonner";
import type { HrProfilo } from "@/types/hr";
import { getHrFileUrl, uploadHrFile } from "@/hooks/useHrDocumenti";
import { compressImage } from "@/lib/campo/compressImage";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Riduce e carica nell'archivio riservato del personale; restituisce il percorso da scrivere nella scheda. */
export async function caricaFotoPersona(profilo: Pick<HrProfilo, "id" | "company_id">, file: File): Promise<string> {
  const ridotta = await compressImage(file, 480, 0.85);
  const { path } = await uploadHrFile(profilo.company_id, profilo.id, new File([ridotta], "foto-profilo.jpg", { type: "image/jpeg" }));
  return path;
}

export function FotoPersona({ profilo, file, onFile }: { profilo: HrProfilo; file: File | null; onFile: (file: File) => void }) {
  const t = useT();
  const scelta = useRef<HTMLInputElement>(null);
  const [anteprima, setAnteprima] = useState<{ file: File; url: string } | null>(null);
  useEffect(() => {
    if (!file) return;
    const lettore = new FileReader();
    lettore.onload = () => setAnteprima({ file, url: String(lettore.result) });
    lettore.readAsDataURL(file);
    return () => lettore.abort();
  }, [file]);
  const { data: salvata } = useQuery({
    queryKey: ["hr-foto-persona", profilo.foto_url],
    enabled: !!profilo.foto_url,
    staleTime: 50 * 60 * 1000, // il collegamento firmato dura un'ora
    queryFn: () => getHrFileUrl(profilo.foto_url!),
  });
  const immagine = file && anteprima?.file === file ? anteprima.url : salvata;
  return (
    <>
      <button type="button" onClick={() => scelta.current?.click()} title={immagine ? t("Cambia foto") : t("Aggiungi foto")}
        aria-label={immagine ? t("Cambia foto") : t("Aggiungi foto")}
        className="group relative flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-base font-bold uppercase text-white shadow-sm ring-2 ring-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
        style={{ backgroundColor: profilo.colore_avatar || "#0EA5E9" }}>
        {immagine
          ? <img src={immagine} alt="" className="h-full w-full rounded-2xl object-cover" />
          : `${profilo.nome?.[0] ?? ""}${profilo.cognome?.[0] ?? ""}`}
        <span aria-hidden="true" className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full border bg-white text-slate-600">
          <Camera className="h-3 w-3" />
        </span>
      </button>
      <input ref={scelta} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" aria-hidden="true" tabIndex={-1} onChange={(e) => {
        const f = e.target.files?.[0];
        e.target.value = "";
        if (!f) return;
        if (!/^image\/(jpeg|png|webp)$/.test(f.type)) { toast.error(t("Scegli una foto JPG, PNG o WebP.")); return; }
        onFile(f);
      }} />
    </>
  );
}
