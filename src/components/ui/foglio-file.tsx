import { fileKind } from "@/components/orders/filePreviewUtils";
import { cn } from "@/lib/utils";
import "./foglio-file.css";

const GENERICI = { pdf: "PDF", image: "FOTO", sheet: "XLS", doc: "DOC", other: "FILE" } as const;

/** Il file senza miniatura: un foglio con la linguetta del tipo. Il tipo è disegnato, non è testo: lo dice già la riga. */
export function FoglioFile({ nome, mime, grande, className }: { nome: string; mime?: string | null; grande?: boolean; className?: string }) {
  const tipo = fileKind({ file_name: nome, file_type: mime });
  const estensione = /\.([a-z0-9]{2,4})$/i.exec(nome.trim())?.[1];
  return <span aria-hidden="true" className={cn("foglio-file", className)} data-tipo={tipo} data-grande={grande || undefined}
    data-est={(estensione ?? GENERICI[tipo]).toUpperCase()} />;
}
