/** Foto e documenti della chat: il riquadro ha misure fisse, così i messaggi non si spostano mentre la foto arriva. */
import { useState } from "react";
import { Download, FileArchive, FileSpreadsheet, FileText, ImageOff, Loader2 } from "lucide-react";
import { DocumentFileLink } from "@/components/shared/DocumentFileLink";
import { FotoZoom } from "@/components/ui/FotoZoom";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
import { eImmagine } from "./tipi";
import { useIndirizzoAllegato, type ConAllegato } from "./useIndirizzoAllegato";

const estensione = (nome: string) => (nome.includes(".") ? nome.split(".").pop()!.toUpperCase() : "");

export function FotoChat({ msg, className }: { msg: ConAllegato; className?: string }) {
  const t = useT();
  const { href, errore } = useIndirizzoAllegato(msg);
  const [rotta, setRotta] = useState(false);
  const [aperta, setAperta] = useState(false);
  const nome = msg.attachment_name || t("Foto");
  const manca = errore || rotta;
  return (
    <>
      <button type="button" disabled={!href || manca} onClick={() => setAperta(true)} aria-label={t("Apri allegato {nome}", { nome })}
        className={cn("flex items-center justify-center overflow-hidden rounded-lg bg-muted text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring", className)}>
        {manca ? <span className="flex flex-col items-center gap-1 p-2 text-center text-xs"><ImageOff className="h-5 w-5" />{t("Foto non disponibile")}</span>
          : href ? <img loading="lazy" src={href} alt={nome} onError={() => setRotta(true)} className="h-full w-full object-cover" />
          : <Loader2 className="h-5 w-5 animate-spin" />}
      </button>
      <Dialog open={aperta} onOpenChange={setAperta}>
        <DialogContent className="flex max-h-[92dvh] max-w-5xl flex-col gap-3 p-3 sm:p-4">
          <div className="flex min-w-0 items-center gap-3 pr-10">
            <DialogTitle className="min-w-0 flex-1 truncate text-sm font-medium">{nome}</DialogTitle>
            <DialogDescription className="sr-only">{t("Foto a grandezza intera")}</DialogDescription>
            {href && <DocumentFileLink href={href} download={nome} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-sm font-medium hover:bg-muted"><Download className="h-4 w-4" />{t("Scarica")}</DocumentFileLink>}
          </div>
          {href && <div className="h-[78dvh] min-h-0 overflow-hidden"><FotoZoom src={href} alt={nome} imgClassName="rounded-lg" /></div>}
        </DialogContent>
      </Dialog>
    </>
  );
}

export function DocumentoChat({ msg, sotto, className }: { msg: ConAllegato; /** Riga piccola sotto il nome. */ sotto?: string; className?: string }) {
  const t = useT();
  const { href, errore } = useIndirizzoAllegato(msg);
  const nome = msg.attachment_name || t("Allegato");
  const tipo = estensione(nome);
  const Segno = /^(XLSX?|CSV)$/.test(tipo) ? FileSpreadsheet : tipo === "ZIP" ? FileArchive : FileText;
  return (
    <DocumentFileLink href={href ?? undefined} target="_blank" rel="noopener noreferrer" aria-disabled={!href}
      aria-label={href ? t("Apri allegato {nome}", { nome }) : t("Allegato {nome} in preparazione", { nome })}
      className={cn("flex min-w-0 items-center gap-2.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring", !href && "pointer-events-none opacity-70", className)}>
      <span className={cn("flex h-10 w-9 shrink-0 items-center justify-center rounded-md", tipo === "PDF" ? "bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300" : Segno === FileSpreadsheet ? "bg-green-50 text-green-700 dark:bg-green-500/15 dark:text-green-300" : "bg-muted text-muted-foreground")}>
        {!href && !errore ? <Loader2 className="h-4 w-4 animate-spin" /> : <Segno className="h-5 w-5" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium">{nome}</span>
        <span className="block truncate text-xs text-muted-foreground">{errore ? t("File non disponibile") : sotto ?? tipo}</span>
      </span>
    </DocumentFileLink>
  );
}

export function AllegatoMessaggio({ msg }: { msg: ConAllegato }) {
  return eImmagine(msg.attachment_name)
    ? <FotoChat msg={msg} className="h-44 w-60 max-w-full" />
    : <DocumentoChat msg={msg} className="w-64 max-w-full py-1 hover:opacity-80" />;
}
