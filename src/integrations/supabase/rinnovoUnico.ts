import type { Session } from "@supabase/supabase-js";
import { idAccessoDalToken } from "@/lib/auth/accessoRevocato";

/**
 * Un rinnovo vecchio non riporta indietro la sessione (30/12/2026).
 *
 * Una scheda rimasta ferma a metà rinnovo riparte con il codice di rinnovo di allora, mentre le altre sono già andate
 * avanti. Il server lo prenderebbe per un codice rubato e chiuderebbe l'accesso dappertutto. Quindi, prima di spedire e
 * dopo la risposta, si guarda la sessione salvata:
 *  - stesso accesso, già rinnovato da un'altra scheda: si usa quello;
 *  - nel frattempo si è usciti: resta uscito;
 *  - nel frattempo è entrato qualcun altro: la sua sessione non si tocca.
 * Non crea né allunga accessi: riusa solo quello salvato, e solo se è lo stesso.
 */
interface Deposito { getItem(chiave: string): string | null }

const MARGINE_S = 90;

function risposta(stato: number, corpo: unknown): Response {
  return new Response(JSON.stringify(corpo), { status: stato, headers: { "content-type": "application/json" } });
}

function chiaveDaUrl(url: URL): string {
  // La stessa di supabase-js: `sb-<progetto>-auth-token`.
  return `sb-${url.hostname.split(".")[0]}-auth-token`;
}

function codiceSpedito(input: RequestInfo | URL, init?: RequestInit): { url: URL; codice: string } | null {
  if (init?.method?.toUpperCase() !== "POST" || typeof init.body !== "string") return null;
  try {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (!url.pathname.endsWith("/auth/v1/token") || url.searchParams.get("grant_type") !== "refresh_token") return null;
    const codice = JSON.parse(init.body)?.refresh_token;
    return typeof codice === "string" ? { url, codice } : null;
  } catch {
    return null;
  }
}

export function creaFetchRinnovoUnico(esegui: typeof fetch, deposito: Deposito): typeof fetch {
  return async (input, init) => {
    const rinnovo = codiceSpedito(input, init);
    if (!rinnovo) return esegui(input, init);
    const chiave = chiaveDaUrl(rinnovo.url);
    const salvata = (): Partial<Session> | null => {
      try { return JSON.parse(deposito.getItem(chiave) ?? "null"); } catch { return null; }
    };
    // Di che accesso è questo codice lo si sa solo finché è quello salvato.
    const prima = salvata();
    if (prima?.refresh_token !== rinnovo.codice) {
      const nota = accessi.get(rinnovo.codice);
      // Codice mai visto nel deposito: arriva da fuori (passaggio da un sottodominio, link), si spedisce com'è.
      if (!nota) return esegui(input, init);
      const pronta = sostituta(prima, nota);
      if (pronta) return pronta;
      // Stesso accesso ma anche quella salvata è scaduta: si rinnova dall'ultimo codice buono.
      return esegui(input, { ...init, body: JSON.stringify({ refresh_token: prima?.refresh_token }) });
    }
    const accesso = idAccessoDalToken(prima.access_token);
    if (!accesso) return esegui(input, init);
    ricorda(rinnovo.codice, accesso);

    const esito = await esegui(input, init);
    const dopo = salvata();
    if (dopo?.refresh_token === rinnovo.codice) return esito;
    // Se anche quella nuova è scaduta, supabase-js riprova e si riparte dall'ultimo codice buono.
    return sostituta(dopo, accesso) ?? risposta(503, { msg: "Sessione rinnovata in un'altra scheda" });
  };
}

const accessi = new Map<string, string>();
function ricorda(codice: string, accesso: string): void {
  accessi.set(codice, accesso);
  if (accessi.size > 20) accessi.delete(accessi.keys().next().value as string);
}

/** Cosa ricevere al posto di un rinnovo superato; null se la sessione salvata è dello stesso accesso ma scaduta. */
function sostituta(salvata: Partial<Session> | null, accesso: string): Response | null {
  if (!salvata?.refresh_token) {
    return risposta(400, { code: 400, error_code: "refresh_token_not_found", msg: "Invalid Refresh Token: Refresh Token Not Found" });
  }
  // Errore di rete per supabase-js: riprova leggendo di nuovo, e non cancella la sessione di chi è entrato.
  if (idAccessoDalToken(salvata.access_token) !== accesso) return risposta(503, { msg: "Sessione cambiata in un'altra scheda" });
  const restano = (salvata.expires_at ?? 0) - Math.floor(Date.now() / 1000);
  return restano > MARGINE_S ? risposta(200, { ...salvata, expires_in: restano }) : null;
}
