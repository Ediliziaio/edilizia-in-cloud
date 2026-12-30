import { supabase } from "@/integrations/supabase/client";
import { leggiPagine } from "@/lib/campo/pagineGiornale";
import { conImpieghi, colonneImpieghi, type Impiego } from "../../../supabase/functions/_shared/mezziGiornale";

/** Limita sia la lunghezza dell'URL che il numero di rilevazioni per richiesta. */
export async function leggiFontiRendiconto(azienda: string, ordine: string, fonti: string[], signal: AbortSignal) {
  const rapporti = [];
  const usi: Impiego[] = [];
  for (let i = 0; i < fonti.length; i += 100) {
    const ids = fonti.slice(i, i + 100);
    const { data, error } = await supabase.from("campo_rapportini")
      .select("id,data_lavoro,stato,presenze,mezzi_usati,ore_lavorate,ore_straordinario,materiali_usati")
      .eq("company_id", azienda).eq("order_id", ordine).in("id", ids).abortSignal(signal);
    if (error) throw error;
    rapporti.push(...(data ?? []));
    const pagina = await leggiPagine((da, a) => supabase.from("mezzi_giornate").select(colonneImpieghi)
      .eq("company_id", azienda).eq("order_id", ordine).eq("usato", true).in("rapportino_id", ids)
      .order("id").range(da, a).abortSignal(signal));
    usi.push(...(pagina as unknown as Impiego[]));
  }
  return new Map(conImpieghi(rapporti, usi).map(r => [r.id, r]));
}
