import { useCallback, useState } from "react";
import { registraMemoria } from "@/lib/memorieDaSvuotare";

/**
 * Il messaggio lasciato a metà, uno per conversazione. Cambiare conversazione o ricaricare la pagina non lo perde.
 * I file scelti restano solo in memoria: il browser non li conserva.
 */
export interface BozzaChat { testo: string; rispostaA: string | null; file: File[] }

const VUOTA: BozzaChat = { testo: "", rispostaA: null, file: [] };
const inMemoria = new Map<string, BozzaChat>();
registraMemoria(() => inMemoria.clear());

/** La chiave porta persona e azienda: su un computer condiviso ognuno trova solo le sue. */
export const chiaveBozza = (companyId: string | null | undefined, userId: string | null | undefined, canale: string) =>
  `chat-bozza:${companyId ?? ""}:${userId ?? ""}:${canale}`;

export function leggiBozza(chiave: string): BozzaChat {
  const gia = inMemoria.get(chiave);
  if (gia) return gia;
  try {
    const salvata = JSON.parse(sessionStorage.getItem(chiave) ?? "null") as Partial<BozzaChat> | null;
    if (salvata) return { testo: String(salvata.testo ?? ""), rispostaA: salvata.rispostaA ?? null, file: [] };
  } catch { /* senza memoria del browser resta quella della pagina */ }
  return VUOTA;
}

export function scriviBozza(chiave: string, bozza: BozzaChat): void {
  const vuota = !bozza.testo && !bozza.rispostaA && bozza.file.length === 0;
  if (vuota) inMemoria.delete(chiave); else inMemoria.set(chiave, bozza);
  try {
    if (!bozza.testo && !bozza.rispostaA) sessionStorage.removeItem(chiave);
    else sessionStorage.setItem(chiave, JSON.stringify({ testo: bozza.testo, rispostaA: bozza.rispostaA }));
  } catch { /* idem */ }
}

/** La bozza di una conversazione, sempre salvata mentre si scrive. */
export function useBozza(chiave: string) {
  const [bozza, setBozza] = useState<BozzaChat>(() => leggiBozza(chiave));
  const cambia = useCallback((modifica: Partial<BozzaChat> | ((b: BozzaChat) => Partial<BozzaChat>)) => {
    setBozza((prima) => {
      const dopo = { ...prima, ...(typeof modifica === "function" ? modifica(prima) : modifica) };
      scriviBozza(chiave, dopo);
      return dopo;
    });
  }, [chiave]);
  return [bozza, cambia] as const;
}
