import type { SupabaseClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { areaIniziale } from "@/lib/auth/aree";
import type { AppRole } from "@/types/auth";
import { CHIAVE_PASSAGGIO, CHIAVE_PULIZIA, type Visita } from "./visita";

// Le funzioni arrivano con la migrazione proposta: finché non è applicata non sono nei tipi generati.
const db = supabase as unknown as SupabaseClient;

interface Ingresso { id: string; segreto: string; scade_il: string; nome: string; utente: { id: string }; ruoli: AppRole[] }

/** Vuoto = si può. Altrimenti il motivo, già in parole semplici. */
export async function motivoRifiuto(companyId: string, personaId: string): Promise<string | null> {
  const { data, error } = await db.rpc("visita_possibile", { p_company: companyId, p_persona: personaId });
  if (error) throw error;
  return (data as string | null) || null;
}

function campo(token: string, nome: string): number {
  try { return Number(JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")))[nome]) || 0; } catch { return 0; }
}

/** Apre la visita e ricarica la pagina: da lì in poi risponde la persona (index.html, «visita-isola»). */
export async function entraCome(
  { companyId, personaId, testi, vai = (u: string) => window.location.assign(u) }:
  { companyId: string; personaId: string; testi: (nome: string, scade: Date) => Visita["testi"]; vai?: (url: string) => void },
): Promise<void> {
  // Un token appena rinnovato dura più della visita: da dentro non si potrà rinnovare.
  const rinnovo = await supabase.auth.refreshSession();
  if (rinnovo.error || !rinnovo.data.session) throw rinnovo.error ?? new Error("Sessione non rinnovata");
  const token = rinnovo.data.session.access_token;
  const { data, error } = await db.rpc("visita_inizia", { p_company: companyId, p_persona: personaId });
  if (error) throw error;
  const v = data as Ingresso;

  const scadenzaToken = campo(token, "exp");
  const fine = Math.min(new Date(v.scade_il).getTime(), scadenzaToken * 1000 - 60_000);
  const riferimento = new URL(import.meta.env.VITE_SUPABASE_URL).hostname.split(".")[0];
  const consenso = localStorage.getItem("eic_consenso_cookie");
  const passaggio: Visita & { locale: Record<string, string> } = {
    id: v.id, segreto: v.segreto, token, personaId, nome: v.nome, utente: v.utente, creato: Date.now(), fine,
    avvio: areaIniziale(v.ruoli) === "campo" ? "/campo" : "/azienda/attivita",
    ritorno: window.location.pathname + window.location.search,
    testi: testi(v.nome, new Date(fine)),
    locale: {
      // Il token resta dell'amministratore; per l'app l'utente è la persona, come dirà il database.
      [`sb-${riferimento}-auth-token`]: JSON.stringify({
        access_token: token, token_type: "bearer", refresh_token: "visita", user: v.utente,
        expires_at: scadenzaToken, expires_in: scadenzaToken - Math.floor(Date.now() / 1000),
      }),
      ...(consenso ? { eic_consenso_cookie: consenso } : {}),
    },
  };
  sessionStorage.setItem(CHIAVE_PASSAGGIO, JSON.stringify(passaggio));
  try { localStorage.setItem(CHIAVE_PULIZIA, "1"); } catch { /* la pulizia si salta, i dati restano sotto un nome a parte */ }
  vai(passaggio.avvio);
}
