import { fmtBytes } from "@/components/orders/filePreviewUtils";

/** Il tipo di file come lo riconosce chi carica: una sigla breve e un colore pieno. */
export interface TipoFile { sigla: string; colore: string }

const GRUPPI: [RegExp, string][] = [
  [/^pdf$/, "bg-red-600"],
  [/^(xlsx?|xlsm|csv|tsv|ods)$/, "bg-emerald-600"],
  [/^(docx?|odt|rtf|txt|md)$/, "bg-blue-600"],
  [/^(jpe?g|png|webp|heic|heif|gif|svg|bmp|tiff?)$/, "bg-sky-600"],
  [/^(mp4|mov|webm|avi|mp3|wav|m4a|ogg)$/, "bg-orange-600"],
  [/^(zip|rar|7z)$/, "bg-amber-600"],
  [/^(xml|p7m|xpwe|pwe|dcf)$/, "bg-teal-600"],
  [/^(dwg|dxf|ifc|skp)$/, "bg-cyan-700"],
];

export function tipoFile(nome: string): TipoFile {
  const estensione = /\.([a-z0-9]{1,5})$/i.exec(nome.trim())?.[1].toLowerCase() ?? "";
  const sigla = estensione === "jpeg" ? "JPG" : estensione.slice(0, 4).toUpperCase() || "FILE";
  return { sigla, colore: GRUPPI.find(([regola]) => regola.test(estensione))?.[1] ?? "bg-slate-600" };
}

/** Le foto che ogni browser sa mostrare; le altre (HEIC, TIFF) restano con la sigla. */
export const haMiniatura = (file: File) => /^image\/(jpeg|png|webp|gif)$/.test(file.type) && file.size > 0 && file.size <= 20 * 1024 * 1024;

/** «64% · 1,3 MB / 2,1 MB»: quanto è partito e quanto manca. */
export const avanzamentoFile = (percentuale: number, byte: number) =>
  `${percentuale}% · ${percentuale > 0 ? `${fmtBytes(byte * percentuale / 100)} / ` : ""}${fmtBytes(byte)}`;
