import { automatica } from "../scanner/scansione";
import { copiaLeggibileDocumento } from "@/lib/files/qualitaDocumento";
import { ESTENSIONI_DOCUMENTO_OCR, MAX_DOCUMENTO_OCR_BYTE, mimeDocumentoOcr } from "../../../shared/documenti/formati";

/** Un solo contratto per fotografie e PDF. L'originale non viene modificato. */
export const ACCEPT_DOCUMENTI_DDT = ESTENSIONI_DOCUMENTO_OCR.map(e => "." + e).join(",");
export const MAX_PAGINE_DDT = 12;
export const MAX_DOCUMENTO_BYTE = MAX_DOCUMENTO_OCR_BYTE;
const MIME: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
  bmp: "image/bmp",
};
export function mimeDocumento(file: Pick<File, "name" | "type">): string {
  return mimeDocumentoOcr(file);
}
export function erroreDocumento(
  file: Pick<File, "name" | "type" | "size">,
): string | null {
  if (!Object.values(MIME).includes(mimeDocumento(file)))
    return "Formato non supportato: scegli PDF, JPG, PNG, WebP, HEIC, HEIF o BMP.";
  if (!file.size) return "Il documento è vuoto.";
  if (file.size > MAX_DOCUMENTO_BYTE)
    return "Il singolo documento supera 18 MB: dividi prima il PDF o scegli una foto più piccola.";
  return null;
}
export async function preparaDocumento(
  file: File,
  scanner?: { signal?: AbortSignal },
): Promise<{ originale: File; lettura: File }> {
  const errore = erroreDocumento(file);
  if (errore) throw new Error(errore);
  const mime = mimeDocumento(file);
  const copia = await copiaLeggibileDocumento(file);
  const lettura = copia !== file || file.type === mime ? copia : new File([file], file.name, { type: mime, lastModified: file.lastModified });
  if (lettura.size > MAX_DOCUMENTO_BYTE)
    throw new Error(
      "La conversione supera 18 MB: scegli una foto più piccola.",
    );
  if (scanner && import.meta.env.VITE_SCANNER_DDT_AUTO !== "false" && mime.startsWith("image/") && typeof createImageBitmap === "function") {
    return { originale: file, lettura: await automatica(lettura, scanner.signal) };
  }
  return { originale: file, lettura };
}
export async function improntaDocumenti(files: Blob[]): Promise<string> {
  const hashes: string[] = [];
  for (const f of files) {
    const digest = await crypto.subtle.digest("SHA-256", await f.arrayBuffer());
    hashes.push(
      Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join(""),
    );
  }
  const insieme = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(hashes.join(":")),
  );
  return Array.from(new Uint8Array(insieme))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}
