import { supabase } from "@/integrations/supabase/client";

/** La verifica e la lettura delle vendite avvengono nella stessa interrogazione. */
export async function leggiDocumentiIva<T>(
  companyId: string, dal: string, al: string, signal?: AbortSignal, soloSenzaImporti = false,
): Promise<T[]> {
  const richiesta = supabase.rpc("fattura_iva_documenti_protetti" as never, {
    p_company: companyId,
    p_dal: dal,
    p_al: al,
    ...(soloSenzaImporti ? { p_solo_senza_importi: true } : {}),
  } as never);
  const { data, error } = await (signal ? richiesta.abortSignal(signal) : richiesta);
  if (error) throw error;
  if (!Array.isArray(data)) throw new Error("Documenti IVA non disponibili");
  return data as T[];
}
