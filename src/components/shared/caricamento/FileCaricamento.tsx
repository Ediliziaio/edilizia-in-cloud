import { useEffect, useRef, useState, type ReactNode } from "react";
import { AlertCircle, Check } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { anteprimaPdf, haAnteprimaPdf } from "./anteprimaPdf";
import { haMiniatura, tipoFile } from "./tipoFile";
import "./caricamento.css";

/** La tesserina del file: la foto in piccolo, oppure la sigla col colore del tipo. */
export function IconaFile({ nome, file, className }: { nome: string; file?: File; className?: string }) {
  const foto = useRef<HTMLImageElement>(null);
  const [illeggibile, setIlleggibile] = useState<File | null>(null);
  const [prima, setPrima] = useState<{ file: File; blob: Blob } | null>(null);
  useEffect(() => {
    if (!file || !haAnteprimaPdf(file)) return;
    let vivo = true;
    void anteprimaPdf(file, () => vivo).then((blob) => { if (vivo && blob) setPrima({ file, blob }); });
    return () => { vivo = false; };
  }, [file]);
  const pagina = file && prima?.file === file ? prima.blob : null;
  const conFoto = !!file && file !== illeggibile && (haMiniatura(file) || !!pagina) && typeof URL.createObjectURL === "function";
  useEffect(() => {
    if (!conFoto || !file || !foto.current) return;
    const url = URL.createObjectURL(pagina ?? file);
    foto.current.src = url;
    return () => URL.revokeObjectURL(url);
  }, [conFoto, file, pagina]);
  const { sigla, colore } = tipoFile(nome);
  return (
    <span className={cn("relative flex h-11 w-9 shrink-0 items-end justify-center overflow-hidden rounded-md border bg-background shadow-sm", className)} aria-hidden="true">
      {conFoto
        ? <img ref={foto} alt="" className={cn("absolute inset-0 h-full w-full object-cover", pagina && "object-top")} onError={() => setIlleggibile(file)} />
        : null}
      {(!conFoto || pagina) && <span className={cn("relative mb-1.5 w-full py-0.5 text-center text-[9px] font-bold leading-none tracking-wide text-white", colore)} data-sigla={sigla} />}
    </span>
  );
}

/** Il file già scelto, al posto dell'invito a trascinare. In `children` i comandi (togli, cambia). */
export function FileScelto({ nome, file, dettaglio, children, className }: { nome: string; file?: File; dettaglio?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <span className={cn("file-in-arrivo mx-auto flex w-full max-w-md items-center gap-3 rounded-xl border bg-background p-2.5 text-left shadow-sm", className)}>
      <IconaFile nome={nome} file={file} />
      <span className="min-w-0 flex-1">
        <span className="block break-words text-sm font-medium text-foreground [overflow-wrap:anywhere]">{nome}</span>
        {dettaglio != null && <span className="block text-xs text-muted-foreground">{dettaglio}</span>}
      </span>
      {children}
    </span>
  );
}

export type StatoFile = "attesa" | "caricamento" | "fatto" | "errore";

/**
 * Il contenuto di una riga dell'elenco: tesserina con l'esito, nome, dettaglio e avanzamento.
 * `percentuale` null = in lavorazione senza una misura (preparazione, salvataggio).
 */
export function RigaFile({ nome, file, stato, dettaglio, percentuale, etichettaBarra }: {
  nome: string; file?: File; stato: StatoFile; dettaglio?: ReactNode; percentuale?: number | null; etichettaBarra?: string;
}) {
  const riga = useRef<HTMLDivElement>(null);
  // Elenco lungo: porta in vista la riga che parte o che si ferma. Muove solo l'elenco, mai la pagina.
  useEffect(() => {
    if (stato !== "caricamento" && stato !== "errore") return;
    const elenco = riga.current?.closest(".overflow-y-auto");
    if (!elenco || !riga.current || elenco.scrollHeight <= elenco.clientHeight) return;
    const r = riga.current.getBoundingClientRect(), e = elenco.getBoundingClientRect(), margine = 12;
    if (r.bottom + margine > e.bottom) elenco.scrollTop += r.bottom + margine - e.bottom;
    else if (r.top - margine < e.top) elenco.scrollTop -= e.top - r.top + margine;
  }, [stato]);
  return (
    <div ref={riga} className={cn("flex min-w-0 flex-1 items-center gap-3", stato === "fatto" ? "file-riga-fatto" : stato === "errore" ? "file-riga-errore" : "file-in-arrivo")}>
      <span className="relative shrink-0">
        <IconaFile nome={nome} file={file} />
        {stato === "fatto" && <span className="file-esito absolute -bottom-1 -right-1.5 grid h-5 w-5 place-items-center rounded-full border-2 border-background bg-emerald-600 text-white"><Check className="h-3 w-3" strokeWidth={3} aria-hidden="true" /></span>}
        {stato === "errore" && <span className="file-esito absolute -bottom-1 -right-1.5 grid h-5 w-5 place-items-center rounded-full border-2 border-background bg-destructive text-destructive-foreground"><AlertCircle className="h-3.5 w-3.5" aria-hidden="true" /></span>}
      </span>
      <div className="min-w-0 flex-1">
        <p className="break-words text-sm font-medium leading-snug [overflow-wrap:anywhere]" title={nome}>{nome}</p>
        {dettaglio != null && <p className={cn("text-xs tabular-nums", stato === "errore" ? "text-destructive" : "text-muted-foreground")}>{dettaglio}</p>}
        {stato === "caricamento" && percentuale !== undefined && (
          <Progress className={cn("mt-1.5 h-1.5", percentuale === null && "file-barra-attesa")} value={percentuale} aria-label={etichettaBarra} />
        )}
      </div>
    </div>
  );
}
