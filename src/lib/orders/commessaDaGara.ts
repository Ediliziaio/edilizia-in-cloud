import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

// Le colonne dell'esito nascono con la migrazione proposta `gare_consegna_esiti_commessa`: i tipi generati non le hanno ancora.
const db = supabase as unknown as SupabaseClient;

export interface GaraVinta { titolo: string; nota: string }

/** La gara vinta da cui nasce la commessa. Null se non è vinta, se ha già una commessa o se è di un'altra azienda. */
export async function leggiGaraVinta(companyId: string, partecipazioneId: string): Promise<GaraVinta | null> {
  const { data, error } = await db.from("gare_participations").select("esito_tipo, order_id, gare_tenders(title, authority, official_id)")
    .eq("company_id", companyId).eq("id", partecipazioneId).maybeSingle();
  if (error) throw error;
  if (!data || data.esito_tipo !== "vinta" || data.order_id) return null;
  const gara = data.gare_tenders as unknown as { title: string; authority: string | null; official_id: string | null } | null;
  if (!gara) return null;
  return { titolo: gara.title, nota: [gara.authority, gara.official_id].filter(Boolean).join(" · ") };
}

export async function collegaCommessaAllaGara(partecipazioneId: string, commessaId: string): Promise<void> {
  const { error } = await db.rpc("gare_collega_commessa", { pid: partecipazioneId, commessa: commessaId });
  if (error) throw error;
}
