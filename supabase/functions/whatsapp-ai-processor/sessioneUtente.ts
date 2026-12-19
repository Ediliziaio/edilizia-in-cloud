/**
 * L'accesso della persona, per gli strumenti di Silvio che leggono «con i suoi occhi» (08/12/2026).
 *
 * Per l'ufficio (e ogni ruolo con permessi da staff) gli strumenti di Silvio leggono con la
 * sessione della persona, così valgono le stesse regole dell'app: commesse visibili, importi,
 * costi. Su WhatsApp quella sessione non c'era e ogni lettura finiva in «serve una sessione
 * personale verificata»: per Giulia dell'ufficio cantieri, incassi e approvazioni erano tutti
 * irraggiungibili. Qui la sessione si apre come fa l'accesso col link degli operai
 * (campo-link-entra): link monouso generato dal server, scambiato subito, mai spedito. La persona
 * è già riconosciuta dal suo numero. Il token resta in memoria e si chiude a fine messaggio.
 */
import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

export interface SessioneUtente {
  token: string;
  chiudi(): Promise<void>;
}

export async function apriSessioneUtente(admin: SupabaseClient, userId: string): Promise<SessioneUtente | null> {
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !anon) return null;
  try {
    const { data: utente, error: errUtente } = await admin.auth.admin.getUserById(userId);
    const email = utente?.user?.email;
    if (errUtente || !email) return null;
    const { data: link, error: errLink } = await admin.auth.admin.generateLink({ type: "magiclink", email });
    const hash = link?.properties?.hashed_token;
    if (errLink || !hash) return null;
    const pubblico = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: accesso, error: errAccesso } = await pubblico.auth.verifyOtp({ token_hash: hash, type: "magiclink" });
    const token = accesso?.session?.access_token;
    // Deve essere proprio la persona riconosciuta dal numero.
    if (errAccesso || !token || accesso?.user?.id !== userId) return null;
    return {
      token,
      chiudi: async () => {
        try { await admin.auth.admin.signOut(token, "local"); } catch { /* scade comunque entro un'ora */ }
      },
    };
  } catch {
    return null;
  }
}
