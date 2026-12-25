/** Quali file si possono allegare in chat: le stesse regole dell'archivio. */
const TIPI = new Set([
  "image/jpeg", "image/png", "image/gif", "image/webp", "application/pdf",
  "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/plain", "application/zip",
]);
const ESTENSIONI = new Set(["jpg", "jpeg", "png", "gif", "webp", "pdf", "doc", "docx", "xls", "xlsx", "txt", "zip"]);
export const PESO_MASSIMO_ALLEGATO = 10 * 1024 * 1024;

const estensione = (nome: string) => nome.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") ?? "";
export const allegatoAmmesso = (file: Pick<File, "name" | "type">) => TIPI.has(file.type) || ESTENSIONI.has(estensione(file.name));
export function estensioneSicura(nome: string): string {
  const e = estensione(nome);
  return ESTENSIONI.has(e) ? e : "bin";
}
