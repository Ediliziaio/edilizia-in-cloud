/**
 * Worker davanti al motore planimetrie (Cloudflare Containers), 23/11/2026.
 *
 * Il container (Blender + LibreDWG) si accende alla prima richiesta e si spegne
 * dopo qualche minuto senza lavoro: da fermo non costa niente. Ogni istanza fa
 * un lavoro alla volta; se è occupata risponde 429 e l'app riprova, quindi qui
 * si sceglie un'istanza a caso fra quelle del gruppo.
 *
 * Il Worker non guarda i biglietti: li verifica il container, che ha il segreto.
 */
import { Container, getRandom } from "@cloudflare/containers";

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

  override async fetch(request: Request): Promise<Response> {
    if (!this.configurato) return nonConfigurato();
    return super.fetch(request);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    // Non allocare un'istanza che terminerebbe subito, né emettere biglietti qui.
    if (!variabiliContainer(env)) return nonConfigurato();
    const istanze = Math.min(10, Math.max(1, Math.floor(Number(env.ISTANZE ?? "3")) || 3));
    const motore = await getRandom(env.MOTORE, istanze);
    return motore.fetch(request);
  },
};
