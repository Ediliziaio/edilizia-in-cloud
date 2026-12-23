import { supabase } from "@/integrations/supabase/client";

/** Il provider come lo vuole `email-oauth-start`; null per le caselle con password (IMAP). */
export function providerOAuthCasella(provider: string): "gmail" | "outlook" | null {
  const v = (provider || "").toLowerCase();
  if (v.includes("gmail") || v.includes("google")) return "gmail";
  if (v.includes("outlook") || v.includes("microsoft") || v.includes("office")) return "outlook";
  return null;
}

/**
 * Porta alla pagina di accesso di Google o Microsoft per collegare (o ricollegare) la propria casella.
 * `ritorno` è l'indirizzo a cui si torna dopo il consenso; senza, la pagina di adesso.
 */
export async function avviaOAuthCasella({ provider, companyId, ritorno, indirizzo }: {
  provider: "gmail" | "outlook";
  companyId: string | undefined;
  ritorno?: string;
  /** La casella da ricollegare: viene proposta nella pagina di accesso e confrontata al ritorno. */
  indirizzo?: string;
}): Promise<void> {
  if (!companyId) throw new Error("Azienda attiva non disponibile");
  const area = window.location.pathname.startsWith("/admin/") ? "admin" : "azienda";
  const { data, error } = await supabase.functions.invoke<{ auth_url: string; state: string; error?: string }>(
    "email-oauth-start",
    { body: { provider, redirect_uri: `${window.location.origin}/${area}/impostazioni/integrazioni/email-callback`, company_id: companyId, ...(indirizzo ? { login_hint: indirizzo } : {}) } },
  );
  if (error || !data?.auth_url) {
    console.error("[email-oauth-start]", data?.error ?? error?.message);
    throw new Error("Non siamo riusciti ad aprire la pagina di accesso. Riprova tra qualche minuto; se succede ancora, scrivici.");
  }
  // Stato per il controllo nella pagina di ritorno + dove tornare.
  sessionStorage.setItem("oauth_state", data.state);
  sessionStorage.setItem("oauth_provider", provider);
  if (indirizzo) sessionStorage.setItem("email_oauth_attesa", indirizzo);
  else sessionStorage.removeItem("email_oauth_attesa");
  sessionStorage.setItem("email_oauth_return_to", ritorno ?? `${window.location.pathname}${window.location.search}`);
  window.location.href = data.auth_url;
}
