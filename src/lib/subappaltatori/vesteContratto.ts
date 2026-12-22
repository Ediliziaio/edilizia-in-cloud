import { supabase } from "@/integrations/supabase/client";
import { leggiLogoPerPdf } from "@/lib/computo/modelloComputo";

/**
 * Il logo dell'impresa per il contratto di subappalto (31/10/2026), quello di Impostazioni → Profilo aziendale.
 * Arriva già letto (data URL PNG): se non si scarica, il contratto esce col nome invece di fallire, perché
 * l'invio in firma non deve fermarsi per un'immagine. Dal 10/11/2026 anche il colore principale dell'azienda: è
 * l'accento dello stile unico dei documenti (stileDocumenti.ts), se si legge su bianco. Dal 22/12/2026 anche il
 * secondario, per filetto e totali.
 */
export async function vesteContratto(companyId: string): Promise<{ logoUrl: string | null; companyId: string; colore: string | null; coloreSecondario: string | null }> {
  const { data } = await supabase.from("companies").select("logo_url, brand_primary_color, brand_secondary_color").eq("id", companyId).maybeSingle();
  const logo = await leggiLogoPerPdf(data?.logo_url?.trim() || null);
  return { logoUrl: logo?.dati ?? null, companyId, colore: data?.brand_primary_color ?? null, coloreSecondario: data?.brand_secondary_color ?? null };
}
