import { supabase } from "@/integrations/supabase/client";

/** Il file della bolla nel suo contenitore: `{azienda}/{bolla}/{uuid}-{nome}`, con un indirizzo valido un anno. */
export async function caricaFileInBolla(companyId: string, ddtId: string, file: File) {
  const nome = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
  const path = `${companyId}/${ddtId}/${crypto.randomUUID()}-${nome}`;
  const { error } = await supabase.storage
    .from("ddt_attachments")
    .upload(path, file, { contentType: file.type, cacheControl: "3600", upsert: false });
  if (error) throw error;
  const { data, error: erroreFirma } = await supabase.storage
    .from("ddt_attachments")
    .createSignedUrl(path, 60 * 60 * 24 * 365);
  if (erroreFirma) throw erroreFirma;
  return { url: data.signedUrl, path, name: file.name, mime: file.type, size: file.size };
}

/** Il file come documento principale della bolla. */
export async function salvaFileBolla(companyId: string, ddtId: string, file: File) {
  const caricato = await caricaFileInBolla(companyId, ddtId, file);
  const { error } = await supabase
    .from("ddt_ricezione")
    .update({ ddt_file_url: caricato.url, ddt_file_name: caricato.name, ddt_file_mime: caricato.mime, ddt_file_bucket: null } as never)
    .eq("id", ddtId);
  if (error) throw error;
  return caricato;
}
