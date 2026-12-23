import { saldoAssenza, type ContestoAssenza } from "./assenzePresenze";

export type TipoInsieme = "ferie" | "permesso" | "presente";
export interface EsitoControllo { /** Perché non si può, da tradurre. */ blocco: string | null; previste: number; saldo: ReturnType<typeof saldoAssenza> | null }

/** In gruppo passa solo il caso semplice: giornata libera, ore previste, saldo che basta. Il resto si fa uno per uno. */
export function controllaPersona(ctx: ContestoAssenza, tipo: TipoInsieme, giorno: string): EsitoControllo {
  const previste = Math.round(Number(ctx.orePreviste ?? 0) * 100) / 100;
  const saldo = tipo === "presente" || !(previste > 0) ? null : saldoAssenza(ctx, tipo, giorno, giorno, previste);
  const blocco = ctx.chiuso ? "Il mese è chiuso" : ctx.giornata ? "La giornata è già registrata" : ctx.richieste.length ? "Ha già una richiesta per oggi"
    : !(previste > 0) ? "Oggi non ha ore previste nella scheda" : saldo?.dopo != null && saldo.dopo < 0 ? "Il saldo non basta: registrala da sola" : null;
  return { blocco, previste, saldo };
}

/** Al massimo `n` letture insieme: scegliere quaranta persone non deve fare quaranta domande in un colpo. */
export function inFila(n: number) {
  let attive = 0;
  const attesa: (() => void)[] = [];
  return async <T,>(lavoro: () => Promise<T>): Promise<T> => {
    if (attive >= n) await new Promise<void>((ok) => attesa.push(ok)); else attive++;
    try { return await lavoro(); } finally { const prossima = attesa.shift(); if (prossima) prossima(); else attive--; }
  };
}
