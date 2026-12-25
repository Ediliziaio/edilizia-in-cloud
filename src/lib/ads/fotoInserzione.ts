/** Mette una foto nella libreria delle inserzioni (bucket pubblico `ad-media`): da lì Facebook la può leggere. */
import { supabase } from "@/integrations/supabase/client";

const BUCKET = "ad-media";
export const FOTO_AMMESSE = ["image/png", "image/jpeg", "image/webp"];
export const FOTO_MASSIMO_BYTE = 10 * 1024 * 1024;

export async function salvaFotoInserzione(companyId: string, file: File): Promise<{ id: string; url: string }> {
  if (!FOTO_AMMESSE.includes(file.type)) throw new Error("Usa una foto JPG, PNG o WebP.");
  if (file.size > FOTO_MASSIMO_BYTE) throw new Error("La foto pesa troppo: al massimo 10 MB.");
  const percorso = `${companyId}/${Date.now()}-${crypto.randomUUID()}.${file.type.split("/")[1].replace("jpeg", "jpg")}`;
  const { error } = await supabase.storage.from(BUCKET).upload(percorso, file, { contentType: file.type, upsert: false });
  if (error) throw new Error(error.message);
  const url = supabase.storage.from(BUCKET).getPublicUrl(percorso).data.publicUrl;
  const { data, error: errore } = await supabase.from("ad_media").insert({
    company_id: companyId, name: file.name, kind: "image", source: "upload", storage_bucket: BUCKET, storage_path: percorso,
    public_url: url, file_size_bytes: file.size, mime_type: file.type, tags: ["upload"],
  }).select("id").single();
  if (errore) {
    // Senza la riga il file resterebbe pubblico e dimenticato.
    await supabase.storage.from(BUCKET).remove([percorso]);
    throw new Error(errore.message);
  }
  return { id: data.id, url };
}
