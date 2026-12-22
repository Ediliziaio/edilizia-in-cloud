import { PORTAL_ALLOWED_MATERIAL_MIME_TYPES, PORTAL_MAX_MATERIAL_SIZE_BYTES, createPortalMaterialSignedUrl, type PortalAssetType } from "@/lib/portalLearningApi";
import { haFile, type Contenuto } from "@/lib/formazione/corsi";

export function pesoFile(byte?: number): string {
  if (!byte || byte <= 0) return "";
  if (byte < 1024 * 1024) return `${Math.ceil(byte / 1024)} KB`;
  return `${Math.round(byte / 1024 / 1024)} MB`;
}

export function tipoDaFile(mime: string): PortalAssetType {
  if (mime.startsWith("video/")) return "video";
  if (mime.startsWith("image/")) return "immagine";
  return mime === "application/pdf" ? "pdf" : "documento";
}

/** Perché un file non si può caricare, o `null` se va bene. Le stesse regole dell'archivio: 100 MB e formati ammessi. */
export function fileRifiutato(file: Pick<File, "size" | "type">): "troppo_grande" | "formato" | null {
  if (file.size > PORTAL_MAX_MATERIAL_SIZE_BYTES) return "troppo_grande";
  return PORTAL_ALLOWED_MATERIAL_MIME_TYPES.includes(file.type) ? null : "formato";
}

/** Un indirizzo scritto senza «https://» va bene lo stesso; quello che non è un indirizzo diventa `null`. */
export function indirizzo(valore: string): string | null {
  const testo = valore.trim();
  if (!testo || /\s/.test(testo)) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(testo) ? testo : `https://${testo}`);
    return /^https?:$/.test(url.protocol) && url.hostname.includes(".") ? url.href : null;
  } catch {
    return null;
  }
}

/** YouTube, Vimeo e i filmati si guardano dentro il corso; tutto il resto si apre in un'altra scheda. */
export function tipoDaLink(url: string): PortalAssetType {
  return /(?:youtube\.com\/(?:watch\?|embed\/)|youtu\.be\/|vimeo\.com\/(?:video\/)?\d)|\.(?:mp4|mov|webm)(?:\?|$)/i.test(url) ? "video" : "link";
}

/** L'indirizzo da cui aprirlo: per un file caricato dura dieci minuti. `null` = si legge il testo. */
export async function urlContenuto(contenuto: Contenuto): Promise<string | null> {
  if (!haFile(contenuto)) return null;
  const dove = contenuto.downloadUrl || contenuto.source || "";
  return dove.startsWith("http") ? dove : createPortalMaterialSignedUrl(dove);
}
