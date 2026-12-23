/**
 * Lettura completa delle tabelle dei servizi: il server risponde al massimo
 * mille righe alla volta e non lo dice, e gli incassi crescono ogni mese.
 */
import { supabase } from "@/integrations/supabase/client";
import { tutteLePagine } from "@/lib/fatturazione/registroVendite";

export function leggiTutto<T>(tabella: "aedix_service_billings" | "aedix_service_clients" | "aedix_service_payments" | "aedix_service_followups", colonne: string): Promise<T[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return tutteLePagine<T>((da, a) => (supabase as any).from(tabella).select(colonne).order("id").range(da, a));
}
