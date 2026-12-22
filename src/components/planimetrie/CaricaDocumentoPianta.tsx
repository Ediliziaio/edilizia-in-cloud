import { useRef, useState } from "react";
import { Camera, FileUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Il file della pianta: si trascina, si sceglie o si fotografa. Con un file già scelto resta solo la riga per cambiarlo. */
export function CaricaDocumentoPianta({ etichetta, formati, accetta, compatta, occupato, onFile }: {
  etichetta: string; formati: string; accetta: string; compatta: boolean; occupato: boolean; onFile: (file: File) => void;
}) {
  const t = useT();
  const scelta = useRef<HTMLInputElement>(null);
  const scatto = useRef<HTMLInputElement>(null);
  const [sopra, setSopra] = useState(false);
  const prendi = (files: FileList | null) => { const file = files?.[0]; if (file) onFile(file); };
  return <div
    onDragOver={(e) => { e.preventDefault(); if (!occupato) setSopra(true); }}
    onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setSopra(false); }}
    onDrop={(e) => { e.preventDefault(); setSopra(false); if (!occupato) prendi(e.dataTransfer.files); }}
    className={cn("rounded-xl border border-dashed border-primary/30 bg-primary/[0.035] transition-colors", sopra && "border-primary bg-primary/10",
      compatta ? "flex flex-wrap items-center gap-2 p-2.5" : "flex flex-col items-center gap-4 px-4 py-8 text-center sm:py-12")}>
    {!compatta && <span className="grid h-12 w-12 place-items-center rounded-full bg-primary/10 text-primary"><FileUp className="h-6 w-6" aria-hidden="true" /></span>}
    <div className={compatta ? "min-w-0 flex-1 basis-40" : undefined}>
      <p className={compatta ? "sr-only" : "text-base font-semibold"}>{etichetta}</p>
      {compatta ? <p className="text-xs text-muted-foreground max-md:hidden">{t("Per cambiare file, trascinalo qui.")}</p>
        : <>
          <p className="mt-1 text-sm text-muted-foreground max-md:hidden">{t("Trascina qui il file oppure sceglilo dal computer.")}</p>
          <p className="mt-1 text-xs text-muted-foreground">{formati}</p>
        </>}
    </div>
    <div className={cn("flex flex-wrap gap-2", !compatta && "justify-center max-md:w-full max-md:flex-col")}>
      <Button type="button" size={compatta ? "sm" : "default"} variant="outline" className="gap-2 md:hidden" onClick={() => scatto.current?.click()}>
        <Camera className="h-4 w-4" aria-hidden="true" />{t("Scatta una foto")}
      </Button>
      <Button type="button" size={compatta ? "sm" : "default"} variant={compatta ? "outline" : "default"} className="gap-2" onClick={() => scelta.current?.click()}>
        <FileUp className="h-4 w-4" aria-hidden="true" />{compatta ? t("Cambia file") : t("Scegli il file")}
      </Button>
    </div>
    <input ref={scelta} type="file" aria-label={etichetta} tabIndex={-1} className="sr-only" accept={accetta}
      onClick={(e) => { e.currentTarget.value = ""; }} onChange={(e) => prendi(e.target.files)} />
    <input ref={scatto} type="file" aria-label={t("Fotografa la pianta")} tabIndex={-1} className="sr-only" accept="image/*" capture="environment"
      onClick={(e) => { e.currentTarget.value = ""; }} onChange={(e) => prendi(e.target.files)} />
    {!compatta && <ul className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
      <li>{t("Foglio intero")}</li><li>{t("Ripreso dall’alto")}</li><li>{t("Quote leggibili")}</li>
    </ul>}
  </div>;
}
