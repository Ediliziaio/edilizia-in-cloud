/** Contratto comune degli ingressi OCR; i computi nativi seguono il loro importatore. */
export const MAX_DOCUMENTO_OCR_BYTE = 18 * 1024 * 1024;
export const MAX_COMPUTO_NATIVO_BYTE = 50 * 1024 * 1024;
export const ESTENSIONI_FOTO_DOCUMENTO = ["jpg", "jpeg", "png", "webp", "heic", "heif", "bmp"] as const;
export const ESTENSIONI_DOCUMENTO_OCR = ["pdf", ...ESTENSIONI_FOTO_DOCUMENTO] as const;
export const ESTENSIONI_COMPUTO_NATIVO = ["xlsx", "xls", "xpwe", "dcf"] as const;
const MIME: Record<string, string> = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", heic: "image/heic", heif: "image/heif", bmp: "image/bmp" };
export const estensioneDocumento = (nome: string) => nome.split(".").pop()?.toLowerCase() ?? "";
export function mimeDocumentoOcr(file: { name: string; type?: string }): string {
  return MIME[estensioneDocumento(file.name)] ?? (file.type ?? "").split(";")[0].trim().toLowerCase();
}
export function limiteImportazioneDocumento(nome: string): number {
  return (ESTENSIONI_COMPUTO_NATIVO as readonly string[]).includes(estensioneDocumento(nome)) ? MAX_COMPUTO_NATIVO_BYTE : MAX_DOCUMENTO_OCR_BYTE;
}
