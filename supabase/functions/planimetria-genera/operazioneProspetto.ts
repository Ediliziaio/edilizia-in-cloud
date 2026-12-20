import { aiRequestHash, runGuardedAiRequest, type GuardDb } from "../_shared/aiRequestGuard.ts";

// Prenota l'intera operazione, incluso il credito. Il registro conserva solo
// l'impronta dell'input e la risposta JSON, mai il file o gli header del client.
export async function operazioneProspetto(
  db: GuardDb, companyId: string, userId: string, id: string | undefined,
  fingerprint: unknown, esegui: () => Promise<Response>,
) {
  const chiave = id ?? await aiRequestHash(fingerprint);
  return runGuardedAiRequest({
    db, companyId, userId, taskKey: "planimetria_genera",
    idempotencyKey: "prospetto:" + chiave, fingerprint,
    providerKey: "planimetria-genera:prospetto",
    execute: async () => {
      const risposta = await esegui();
      return { status: risposta.status, corpo: await risposta.json() };
    },
    replay: risultato => risultato,
  });
}
