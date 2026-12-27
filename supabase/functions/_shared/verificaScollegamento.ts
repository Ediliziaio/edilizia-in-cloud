import { getCorsHeaders } from "./headers.ts";

type Scrittura = readonly [
  messaggio: string,
  esegui: () => PromiseLike<{ error: unknown }>,
];

// Le scritture non sono atomiche. Avvia ogni richiesta solo dopo la conferma
// della precedente e restituisci soltanto messaggi statici, anche per eccezioni.
export async function verificaScollegamento(
  req: Request,
  passaggi: readonly Scrittura[],
): Promise<Response | null> {
  for (const [indice, [messaggio, esegui]] of passaggi.entries()) {
    try {
      const { error } = await esegui();
      if (error === null) continue;
    } catch {
      // Un errore di trasporto non garantisce che la scrittura sia stata annullata.
    }
    return new Response(JSON.stringify({ error: messaggio, partial: indice > 0 }), {
      status: 500,
      headers: { ...getCorsHeaders(req), "Content-Type": "application/json" },
    });
  }
  return null;
}
