// Silvio · assistente interno: .2 «Conversare», .3 «Richiedere azioni» (e .1
// «Aprire», che le ferma tutte). Il tetto restano i controlli già fatti dalla
// funzione (token, azienda, canale, persona); qui conta solo il «nega».
// Funzione assente (database non ancora aggiornato) → nessun «nega».
// Ogni altro errore → non consentito.
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

export async function silvioInternoConsentito(
  admin: SupabaseClient,
  userId: string | null | undefined,
  companyId: string | null | undefined,
  azione: 1 | 2 | 3,
): Promise<boolean> {
  if (!userId || !companyId) return true;
  const { data, error } = await admin.rpc("authorization_silvio_interno_negata", {
    _user: userId, _company: companyId, _action: azione,
  });
  if (error) {
    const codice = (error as { code?: string }).code;
    return codice === "PGRST202" || codice === "42883";
  }
  return data !== true;
}
