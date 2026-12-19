import { toast } from "sonner";
export const bucket = "platform-support-files";
export const formats = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
  "audio/webm",
  "audio/mp4",
  "audio/ogg",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
];
export function acceptFile(file: File) {
  if (!formats.includes(file.type.split(";")[0]) || !file.size || file.size > 10485760) {
    toast.error("Usa un’immagine, un PDF, un file XLSX o un audio fino a 10 MB.");
    return false;
  }
  return true;
}
