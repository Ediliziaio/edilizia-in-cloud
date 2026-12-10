/**
 * Worker davanti al motore planimetrie (Cloudflare Containers), 23/11/2026.
 *
 * Il container (Blender + LibreDWG) si accende alla prima richiesta e si spegne
 * dopo qualche minuto senza lavoro: da fermo non costa niente. Ogni istanza fa
 * un lavoro alla volta; se è occupata risponde 429 e serve un nuovo biglietto, quindi qui
 * si sceglie un'istanza a caso fra quelle del gruppo.
 *
 * Il Worker verifica il biglietto prima di allocare il container; un oggetto
 * Durable dedicato ne conserva il consumo anche fra istanze e riavvii.
 */
import { Container, getContainer, getRandom } from "@cloudflare/containers";
import { leggiBiglietto, type Biglietto, type OperazioneMotore } from "../../../shared/planimetrie/bigliettoMotore.ts";
import { segnalaRenderFallito } from "../rimborso.mts";

export type Env = {
  MOTORE: DurableObjectNamespace<MotorePlanimetrie>;
  ISTANZE?: string;
  PLANIMETRIE_MOTORE_SEGRETO?: string;
  PLANIMETRIE_MOTORE_ESITO_URL?: string;
  PLANIMETRIE_APP_ORIGINS?: string;
};

/** I binding del Worker non diventano automaticamente variabili del container. */
function variabiliContainer(env: Env): Record<string, string> | null {
  const segreto = env.PLANIMETRIE_MOTORE_SEGRETO ?? "";
  const esito = env.PLANIMETRIE_MOTORE_ESITO_URL ?? "";
  const origini = (env.PLANIMETRIE_APP_ORIGINS ?? "").split(",").map(s => s.trim()).filter(Boolean);
  if (segreto.length < 32 || !origini.length) return null;
  try {
    const callback = new URL(esito);
    if (callback.protocol !== "https:" || callback.username || callback.password || callback.search || callback.hash ||
        callback.pathname !== "/functions/v1/planimetria-motore") return null;
    for (const origine of origini) {
      const url = new URL(origine);
      if (url.protocol !== "https:" || url.origin !== origine) return null;
    }
  } catch { return null; }
  return {
    PLANIMETRIE_MOTORE_SEGRETO: segreto,
    PLANIMETRIE_MOTORE_ESITO_URL: esito,
    PLANIMETRIE_APP_ORIGINS: origini.join(","),
  };
}

function nonConfigurato(): Response {
  return Response.json({ error: "Il motore planimetrie non è ancora configurato." }, {
    status: 503, headers: { "Cache-Control": "no-store" },
  });
}

const OPERAZIONI: Record<string, OperazioneMotore> = { "/render": "render", "/dwg": "dwg", "/dwg/modello": "dwg-modello" };

function cors(request: Request, env: Env): Record<string, string> {
  const origine = request.headers.get("Origin") ?? "";
  const ammesse = (env.PLANIMETRIE_APP_ORIGINS ?? "").split(",").map(s => s.trim());
  return {
    ...(ammesse.includes(origine) && origine ? { "Access-Control-Allow-Origin": origine } : {}),
    Vary: "Origin", "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, content-type, x-planimetria-render, x-planimetria-cad",
    "Access-Control-Expose-Headers": "X-Planimetria-Dwg, X-Render-Immagine, X-Planimetria-Rimborso",
    "Access-Control-Max-Age": "600",
  };
}

function json(request: Request, env: Env, status: number, corpo: Record<string, unknown>): Response {
  return Response.json(corpo, { status, headers: { ...cors(request, env), "Cache-Control": "no-store" } });
}

async function verificaRichiesta(request: Request, env: Env): Promise<Response | { biglietto: Biglietto; token: string }> {
  const origine = request.headers.get("Origin");
  if (origine && !(env.PLANIMETRIE_APP_ORIGINS ?? "").split(",").map(s => s.trim()).includes(origine)) {
    return json(request, env, 403, { error: "Origine non autorizzata." });
  }
  const percorso = new URL(request.url).pathname;
  if (request.method === "GET" && percorso === "/health") {
    // Stato dell'ingresso, senza avviare Blender o allocare un container.
    return json(request, env, 200, { ok: true, configurato: true, componente: "ingresso" });
  }
  const operazione = OPERAZIONI[percorso];
  if (!operazione) return json(request, env, 404, { error: "Operazione non disponibile." });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(request, env) });
  if (request.method !== "POST") return json(request, env, 405, { error: "Usa POST." });
  const token = (request.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const letto = await leggiBiglietto(env.PLANIMETRIE_MOTORE_SEGRETO!, token, { adesso: Date.now(), operazione });
  if (!letto.ok) return json(request, env, 401, { error: letto.motivo === "scaduto" ? "Il biglietto è scaduto: riprova." : "Biglietto non valido." });
  return { biglietto: letto.biglietto, token };
}

async function fallimentoPiattaforma(request: Request, env: Env, token: string, addebitato: boolean, stato = 503) {
  const confermato = !addebitato || await segnalaRenderFallito({ segreto: env.PLANIMETRIE_MOTORE_SEGRETO!,
    url: env.PLANIMETRIE_MOTORE_ESITO_URL!, biglietto: token });
  return json(request, env, stato, { error: "Il motore non è riuscito a completare il lavoro. Riprova tra poco.",
    rimborso: !addebitato ? "nessun_addebito" : confermato ? "confermato" : "in_attesa" });
}

export class MotorePlanimetrie extends Container<Env> {
  defaultPort = 8080;
  sleepAfter = "4m";
  enableInternet = true; // serve solo per mandare l'esito «render fallito» a Supabase
  private readonly configurato: boolean;

  constructor(ctx: ConstructorParameters<typeof Container<Env>>[0], env: Env) {
    const variabili = variabiliContainer(env);
    super(ctx, env, { envVars: variabili ?? {} });
    this.configurato = variabili !== null;
  }

  /** RPC solo sull'oggetto «biglietti»: usa SQLite senza chiamare super.fetch. */
  async consumaBiglietto(token: string): Promise<boolean> {
    if (!this.configurato) return false;
    const adesso = Date.now();
    const letto = await leggiBiglietto(this.env.PLANIMETRIE_MOTORE_SEGRETO!, token, { adesso });
    if (!letto.ok) return false;
    const prefisso = "biglietto:";
    const fino = prefisso + String(adesso).padStart(16, "0") + ":";
    const scaduti = await this.ctx.storage.list({ prefix: prefisso, end: fino, limit: 128 });
    if (scaduti.size) await this.ctx.storage.delete([...scaduti.keys()]);
    const chiave = prefisso + String(letto.biglietto.scade).padStart(16, "0") + ":" + letto.biglietto.id;
    return this.ctx.storage.transaction(async tx => {
      if (await tx.get(chiave)) return false;
      await tx.put(chiave, true);
      return true;
    });
  }

  override async fetch(request: Request): Promise<Response> {
    if (!this.configurato) return nonConfigurato();
    const richiesta = await verificaRichiesta(request, this.env);
    if (richiesta instanceof Response) return richiesta;
    return super.fetch(request);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    // Non allocare un'istanza che terminerebbe subito, né emettere biglietti qui.
    if (!variabiliContainer(env)) return nonConfigurato();
    const richiesta = await verificaRichiesta(request, env);
    if (richiesta instanceof Response) return richiesta;
    let consumato = false;
    try {
      const registro = getContainer(env.MOTORE, "biglietti");
      if (!await registro.consumaBiglietto(richiesta.token)) return json(request, env, 409, { error: "Questo biglietto è già stato usato." });
      consumato = true;
      const istanze = Math.min(10, Math.max(1, Math.floor(Number(env.ISTANZE ?? "3")) || 3));
      const motore = await getRandom(env.MOTORE, istanze);
      const risposta = await motore.fetch(request);
      if (richiesta.biglietto.addebitato && risposta.status >= 400 && !risposta.headers.has("X-Planimetria-Rimborso")) {
        await risposta.body?.cancel();
        return fallimentoPiattaforma(request, env, richiesta.token, true, risposta.status);
      }
      const headers = new Headers(risposta.headers);
      for (const [nome, valore] of Object.entries(cors(request, env))) headers.set(nome, valore);
      return new Response(risposta.body, { status: risposta.status, statusText: risposta.statusText, headers });
    } catch {
      // Senza conferma del consumo non si può rimborsare e lasciare il ticket
      // riutilizzabile: non avviare il lavoro e segnalare lo stato non confermato.
      if (!consumato) return json(request, env, 503, { error: "Il motore non è raggiungibile. Riprova tra poco.",
        rimborso: richiesta.biglietto.addebitato ? "in_attesa" : "nessun_addebito" });
      return fallimentoPiattaforma(request, env, richiesta.token, richiesta.biglietto.addebitato);
    }
  },
};
