/** L'errore del database quando il venduto delle fasi supera contratto e varianti (20291230090200). */
export interface LimiteVenduto { venduto: number; limite: number; eccedenza: number }

export const oltreContratto = (e: unknown): boolean => (e as { code?: unknown } | null)?.code === "EC001";

/** Gli importi, se il database li ha mandati: chi non li vede riceve solo il messaggio. */
export function limiteDaErrore(e: unknown): LimiteVenduto | null {
  const testo = (e as { details?: unknown } | null)?.details;
  if (!oltreContratto(e) || typeof testo !== "string") return null;
  try {
    const d = JSON.parse(testo) as Record<string, unknown>;
    const r = { venduto: Number(d.venduto), limite: Number(d.limite), eccedenza: Number(d.eccedenza) };
    return Object.values(r).every(Number.isFinite) ? r : null;
  } catch {
    return null;
  }
}

/** La conferma oltre contratto non è arrivata: non si è scritto niente, e non è un guasto da riprovare. */
export class VendutoNonConfermato extends Error {}

export interface CambioVenduto { prima: number | null; dopo: number | null }

/** Il venduto della fase quando cambia l'importo di una sua voce. Un importo di fase scritto a mano, diverso dalla somma delle voci, non la segue: `null`. */
export function vendutoFaseConVoce(
  scritto: number | string | null | undefined, importi: ReadonlyArray<number | string | null | undefined>,
  vecchio: number | null | undefined, nuovo: number | null | undefined,
): CambioVenduto | null {
  const somma = importi.reduce<number>((t, v) => t + (Number(v) || 0), 0);
  const prima = scritto == null ? null : Number(scritto);
  if (prima !== null && Math.abs(prima - somma) >= 0.01) return null;
  const totale = Math.round((somma - (Number(vecchio) || 0) + (Number(nuovo) || 0)) * 100) / 100;
  return { prima, dopo: totale > 0 ? totale : null };
}

/**
 * Prima il venduto della fase, con l'eventuale conferma oltre contratto, poi la voce.
 * Se la conferma è annullata la voce non si scrive; se la voce non si salva la fase torna com'era.
 */
export async function salvaVoceConVenduto({ cambio, rifiuto, salvaFase, ripristinaFase, salvaVoce }: {
  cambio: CambioVenduto;
  rifiuto: unknown;
  salvaFase: (importo: number | null) => Promise<boolean>;
  ripristinaFase: (importo: number | null) => Promise<unknown>;
  salvaVoce: () => Promise<unknown>;
}): Promise<void> {
  const cambia = cambio.dopo !== cambio.prima;
  if (cambia && !(await salvaFase(cambio.dopo))) throw rifiuto;
  try {
    await salvaVoce();
  } catch (e) {
    if (cambia) await ripristinaFase(cambio.prima);
    throw e;
  }
}
