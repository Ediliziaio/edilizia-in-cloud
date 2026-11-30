import { firma, testoEsito } from "../../shared/planimetrie/bigliettoMotore.ts";

/** La conferma arriva dal registro crediti; un HTTP riuscito da solo non basta. */
export async function segnalaRenderFallito(opzioni: {
  segreto: string;
  url: string;
  biglietto: string;
  invia?: typeof fetch;
  pausa?: (ms: number) => Promise<void>;
}): Promise<boolean> {
  if (!opzioni.url || opzioni.segreto.length < 32) return false;
  const corpo = JSON.stringify({ azione: "esito", biglietto: opzioni.biglietto, esito: "fallito",
    firma: await firma(opzioni.segreto, testoEsito(opzioni.biglietto, "fallito")) });
  const invia = opzioni.invia ?? fetch;
  const pausa = opzioni.pausa ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)));
  for (let tentativo = 0; tentativo < 3; tentativo++) {
    try {
      const risposta = await invia(opzioni.url, { method: "POST", headers: { "Content-Type": "application/json" },
        body: corpo, signal: AbortSignal.timeout(5000), redirect: "error" });
      if (risposta.ok) {
        const dati = await risposta.json() as { rimborso?: unknown };
        if (["refunded", "already_refunded", "no_consume", "nessun_addebito"].includes(String(dati.rimborso))) return true;
      } else {
        await risposta.body?.cancel();
      }
    } catch { /* Si ritenta senza scrivere ticket, firma o corpo nei log. */ }
    if (tentativo < 2) await pausa(500 * (tentativo + 1));
  }
  return false;
}
