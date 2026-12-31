/**
 * Quante richieste può fare lo stesso chiamante in una finestra di tempo.
 *
 * Usa `check_ai_router_rate_limit`, che conta e registra nella stessa transazione con un blocco
 * per chiamante: cinquanta richieste insieme non passano tutte, come succede con `checkRateLimit`
 * di rateLimit.ts (legge, poi scrive).
 *
 * Se il conteggio non risponde si lascia passare: il limite protegge da raffiche, non deve
 * diventare lui il motivo per cui un cliente non riesce a chiedere aiuto.
 */
export interface LimiteRichieste {
  /** Nome della finestra, per esempio «support-ai-chat:1m». */
  finestra: string;
  chi: string;
  massimo: number;
  secondi: number;
}

type DbConRpc = {
  // deno-lint-ignore no-explicit-any
  rpc(nome: string, argomenti: Record<string, unknown>): PromiseLike<any>;
};

/** Forma piatta: il controllo tipi del progetto non restringe le unioni su `consentita`. */
export type EsitoLimite = { consentita: boolean; attesaSecondi: number };

export async function controllaLimiti(db: DbConRpc, limiti: LimiteRichieste[]): Promise<EsitoLimite> {
  for (const l of limiti) {
    try {
      const { data, error } = await db.rpc("check_ai_router_rate_limit", {
        p_function_name: l.finestra,
        p_caller_id: l.chi,
        p_max_calls: l.massimo,
        p_window_seconds: l.secondi,
      });
      if (error) {
        console.warn(`[limite-richieste] ${l.finestra}: conteggio non disponibile, richiesta lasciata passare`);
        continue;
      }
      if (data?.allowed === false) {
        return { consentita: false, attesaSecondi: Math.max(1, Math.ceil(Number(data.retry_after_seconds) || l.secondi)) };
      }
    } catch {
      console.warn(`[limite-richieste] ${l.finestra}: conteggio non riuscito, richiesta lasciata passare`);
    }
  }
  return { consentita: true, attesaSecondi: 0 };
}

/** Impronta non reversibile: nel registro dei limiti non finiscono indirizzi IP né testi. */
export async function improntaRiservata(segreto: string, valore: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${segreto}\n${valore}`));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}
