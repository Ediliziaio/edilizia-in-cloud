import { supabase } from "@/integrations/supabase/client";
import type { RigaVendite } from "./registroVendite";
import { normalizzaRegistroVendite, type RigaProtetta } from "./normalizzaRegistroVendite";

export async function caricaRegistroVendite(companyId: string): Promise<RigaVendite[]> {
  if (!companyId) throw new Error("Seleziona un'azienda per consultare il registro.");
  // Tutte le righe e le guardie condividono uno snapshot: pagine lette in
  // richieste diverse potrebbero saltare o duplicare fatture durante un import.
  const db = supabase as unknown as { rpc: (nome: string, argomenti: Record<string, unknown>) => PromiseLike<{ data: RigaProtetta[] | null; error: unknown }> };
  const { data: righe, error } = await db.rpc("fattura_registro_vendite_snapshot", { p_company: companyId });
  if (error) throw error;
  return normalizzaRegistroVendite(righe);
}
