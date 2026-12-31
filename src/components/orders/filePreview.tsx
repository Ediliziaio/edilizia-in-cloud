/**
 * Miniature dei file di commessa e cliente.
 * Le funzioni e i tipi stanno in filePreviewUtils.ts (fast-refresh).
 *
 * La miniatura è quella creata al caricamento e salvata accanto al file
 * (thumb_path); senza, un foglio con la linguetta del tipo. Cliccando, il file si scarica.
 */
import { useState } from "react";
import { FileText, ImageIcon, FileSpreadsheet, File as FileIcon } from "lucide-react";
import { FoglioFile } from "@/components/ui/foglio-file";
import { fileKind, type FileKind, type PreviewableFile } from "./filePreviewUtils";

export function KindIcon({ kind, className }: { kind: FileKind; className?: string }) {
  if (kind === "image") return <ImageIcon className={className} />;
  if (kind === "pdf") return <FileText className={className} />;
  if (kind === "sheet") return <FileSpreadsheet className={className} />;
  if (kind === "doc") return <FileText className={className} />;
  return <FileIcon className={className} />;
}

/** `size="tile"` riempie il riquadro della griglia. */
export function FileThumb({
  file, thumbUrl, size = "md",
}: {
  file: PreviewableFile;
  /** URL firmato della miniatura salvata accanto al file. */
  thumbUrl?: string;
  size?: "sm" | "md" | "tile";
}) {
  const [rotta, setRotta] = useState(false);
  const foto = !!thumbUrl && !rotta;
  const box = size === "tile" ? "h-full w-full" : `${size === "sm" ? "h-9 w-9" : "h-12 w-12"} rounded-md`;

  return (
    <div className={`${box} flex shrink-0 items-center justify-center overflow-hidden ${foto ? `bg-muted/40 ${size === "tile" ? "" : "border"}` : size === "tile" ? "sfondo-foglio" : ""}`}>
      {foto ? (
        <img
          src={thumbUrl}
          alt={file.file_name}
          loading="lazy"
          className={`h-full w-full object-cover ${fileKind(file) === "pdf" ? "object-top" : ""}`}
          onError={() => setRotta(true)}
        />
      ) : (
        <FoglioFile nome={file.file_name} mime={file.file_type} grande={size === "tile"} />
      )}
    </div>
  );
}
