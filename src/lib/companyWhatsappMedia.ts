export const WHATSAPP_MEDIA_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"];
export function whatsappAttachmentError(file: File, voice=false): string | null {
  if (voice && file.type==="audio/wav" && file.size>44 && file.size<=3840044) return null;
  if (!WHATSAPP_MEDIA_TYPES.includes(file.type)) return "Formato non supportato: scegli una foto JPG, PNG, WebP o un PDF.";
  if (file.size > 8_000_000) return "Allegato troppo grande: massimo 8 MB.";
  if (!file.size) return "Il file è vuoto.";
  return null;
}

