import { supabase } from "@/integrations/supabase/client";
import { eDominioProprio } from "@/lib/marchio/indirizzi";

/**
 * L'email «reimposta la password» dalle porte che usano quella di Supabase.
 * Sul dominio proprio di un'azienda Supabase non può riportare indietro (non è fra
 * i suoi indirizzi ammessi): lì il link lo prepara la nostra funzione.
 */
export async function inviaRecuperoPassword(email: string): Promise<{ error: Error | null }> {
  const origine = window.location.origin;
  if (eDominioProprio(window.location.hostname)) {
    const { error } = await supabase.functions.invoke("reset-password-branded", {
      body: { email, redirect_to: origine },
    });
    return { error };
  }
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${origine}/reset-password` });
  return { error };
}
