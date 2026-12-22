/**
 * Cosa guardare prima di eliminare una pipeline o una sua fase.
 *
 * Nel database le opportunità si cancellano A CASCATA insieme alla pipeline e alla fase (`ON DELETE CASCADE`). La pagina
 * le conta prima, ma il conteggio passa dalle regole di chi guarda: chi vede solo le opportunità assegnate a sé, o
 * nessuna, conta zero e cancellerebbe quelle degli altri senza saperlo. Quindi elimina solo chi le vede tutte. Con gli
 * accessi commerciali avanzati una singola persona può essere esclusa da una pipeline: lì elimina solo l'amministratore.
 *
 * I calendari di prenotazione (`booking_pipeline_id`, `booking_stage_id`) invece fermano il database con un errore
 * tecnico: qui si dice quale calendario è.
 */
import { supabase } from "@/integrations/supabase/client";

type PermessiOpportunita = { isAdmin?: boolean; canViewMarketingOpportunities?: boolean; onlyAssigned?: boolean };

export function vedeTutteLeOpportunita(p: PermessiOpportunita, accessiAvanzati = false): boolean {
  return !!p.isAdmin || (!accessiAvanzati && !!p.canViewMarketingOpportunities && !p.onlyAssigned);
}

/** I nomi dei calendari che mettono le prenotazioni in questa pipeline (o in questa fase). */
export async function calendariCheUsano(companyId: string, colonna: "booking_pipeline_id" | "booking_stage_id", id: string): Promise<string[]> {
  const { data, error } = await supabase.from("marketing_calendars").select("name").eq("company_id", companyId)
    // Le colonne ci sono nel database ma non ancora nei tipi generati.
    .eq(colonna as "id", id);
  if (error) throw error;
  return (data ?? []).map((c) => c.name);
}

/** Il database ha rifiutato perché qualcosa punta ancora lì (chiave esterna). */
export const ancoraCollegata = (errore: unknown) => (errore as { code?: unknown } | null)?.code === "23503";
