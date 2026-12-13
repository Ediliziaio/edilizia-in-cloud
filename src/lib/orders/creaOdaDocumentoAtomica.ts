import { supabase } from "@/integrations/supabase/client";
import { stageCommercialUpload } from "@/lib/commercial/storage";
import { withClientTimeout } from "@/lib/query-timeout";
export interface RichiestaOdaDocumento {
  p_company_id: string; p_order_id: string | null; p_supplier_id: string; p_request_id: string;
  p_testata: Record<string, unknown>; p_righe: Record<string, unknown>[]; p_source_sha256: string | null;
}
export function chiaveRichiestaOda(company: string, user: string, order: string | null) { return `oda-creazione-v1:${company}:${user}:${order ?? "generico"}`; }
export function leggiRichiestaOda(storage: Storage, key: string): RichiestaOdaDocumento | null {
  const value = storage.getItem(key); if (!value) return null;
  try {
    const request = JSON.parse(value) as RichiestaOdaDocumento;
    if (!request.p_request_id || !request.p_company_id || !(request.p_order_id === null || typeof request.p_order_id === "string") || !request.p_supplier_id || !Array.isArray(request.p_righe) || !request.p_testata) throw new Error();
    return request;
  } catch { throw new Error("Tentativo precedente non leggibile. Controlla gli ordini prima di riprovare."); }
}
export function conservaRichiestaOda(storage: Storage, key: string, request: RichiestaOdaDocumento) {
  const previous = leggiRichiestaOda(storage, key);
  if (previous && JSON.stringify(previous) !== JSON.stringify(request)) throw new Error("Recupera prima l'esito del tentativo precedente.");
  storage.setItem(key, JSON.stringify(request)); // Se non è persistibile, nessuna scrittura remota.
}
export function completaRichiestaOda(storage: Storage, key: string, id: string) {
  if (leggiRichiestaOda(storage, key)?.p_request_id === id) storage.removeItem(key);
}
export async function improntaFileOda(file: File): Promise<string> {
  const bytes = await file.arrayBuffer();
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(hash)].map(x => x.toString(16).padStart(2, "0")).join("");
}
export async function creaOdaDocumentoAtomica(request: RichiestaOdaDocumento) {
  const { data, error } = await withClientTimeout(supabase.rpc("crea_oda_documento_atomica" as never, request as never), "Creazione ordine: esito da verificare", 25_000);
  if (error) throw error;
  const result = data as unknown as { poId: string; oda_number: string; riutilizzata: boolean };
  if (!result?.poId) throw new Error("Esito ordine non verificabile: recupera lo stesso tentativo.");
  return result;
}

/** Ordini generici: staging personale già previsto dal motore documentale, poi
 * il trigger della testata finalizza l'allegato nel contesto dell'ordine. */
export async function caricaDocumentoOdaGenerico(companyId: string, requestId: string, file: File) {
  const name = file.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9.-]/g, "_");
  const path = `${companyId}/controlli-fornitore/oda-import-${requestId}/${name}`;
  await stageCommercialUpload({ companyId, bucket: "order-attachments", path, sourceType: "personal_upload" });
  const { error } = await supabase.storage.from("order-attachments").upload(path, file, { contentType: file.type || undefined, upsert: false });
  if (error) throw error;
  return path;
}
