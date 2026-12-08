// Render AI, azione .2 «Generare render» (e .1 «Consultare», che la ferma):
// la chiedono le edge function dei render e delle planimetrie, che lavorano col
// service role. Il tetto resta il permesso nativo; qui conta solo il «nega».
// Funzione assente (database non ancora aggiornato) → nessun «nega».
// Ogni altro errore → non consentito: meglio un render in meno che uno vietato.
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

export async function renderAIConsentito(
  admin: SupabaseClient,
  userId: string | null | undefined,
  companyId: string | null | undefined,
  azione: 1 | 2 | 3 = 2,
): Promise<boolean> {
  if (!userId || !companyId) return true;
  const { data, error } = await admin.rpc("authorization_render_ai_negata", {
    _user: userId, _company: companyId, _action: azione,
  });
  if (error) {
    const codice = (error as { code?: string }).code;
    return codice === "PGRST202" || codice === "42883";
  }
  return data !== true;
}
