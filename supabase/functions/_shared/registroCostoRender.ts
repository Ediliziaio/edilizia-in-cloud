/**
 * registroCostoRender — una riga per ogni immagine di render pagata.
 *
 * Prima ogni render salvava un prezzo fisso (0,039 €) nella sua sessione: la
 * qualità alta ne costa 0,15, le immagini scartate dal controllo non
 * comparivano, e una correzione sulla stessa sessione cancellava il costo
 * precedente. Qui si scrive nel momento in cui il fornitore consegna
 * l'immagine (editImage), quindi il costo resta anche se poi il render viene
 * scartato, rifatto o fallisce.
 *
 * Non lancia MAI e non fa aspettare il render (come allarmeAI.ts).
 * Il prezzo al cliente non passa di qui, e il costo vero sta SOLO qui: le
 * sessioni dei render (cost_real) le legge anche il cliente.
 */

/**
 * Listino ufficiale OpenAI in $ per milione di token
 * (https://developers.openai.com/api/docs/pricing, letto il 22/12/2026).
 * Un modello che non è qui resta una stima: meglio che un «costo vero» fatto
 * con i prezzi di un altro modello.
 */
const PREZZI_OPENAI: Record<string, { testo: number; immagini: number; uscita: number }> = {
  "gpt-image-2": { testo: 5, immagini: 8, uscita: 30 },
};

/** Costo in $ dai consumi della risposta OpenAI, o undefined se non bastano a calcolarlo. */
export function costoOpenAIDaConsumi(model: string, consumi: unknown): number | undefined {
  // «gpt-image-2-2026-04-21» è lo stesso modello con la data della versione.
  const prezzi = PREZZI_OPENAI[model.replace(/-\d{4}-\d{2}-\d{2}$/, "")];
  if (!prezzi || !consumi || typeof consumi !== "object") return undefined;
  const usage = consumi as Record<string, unknown>;
  const dettagli = (usage.input_tokens_details ?? {}) as Record<string, unknown>;
  const numeri = [dettagli.text_tokens, dettagli.image_tokens, usage.output_tokens];
  if (!numeri.every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0)) return undefined;
  const [testo, immagini, uscita] = numeri as number[];
  if (uscita === 0) return undefined; // un'immagine consegnata ha sempre token in uscita
  return (testo * prezzi.testo + immagini * prezzi.immagini + uscita * prezzi.uscita) / 1e6;
}

/** Prezzo medio in $ quando la risposta non dice quanto è costata. */
function stimaUsd(fornitore: string, qualita: string): number {
  if (fornitore === "openrouter") return 0.42; // GPT-5 Image, dalla fattura (vedi costoVeroAI.test.ts)
  return qualita === "high" ? 0.165 : 0.041;
}

export interface ImmaginePagata {
  task_kind: string;
  company_id?: string | null;
  session_id?: string | null;
  fornitore: string;
  modello: string;
  qualita: string;
  /** Costo dichiarato dal fornitore (OpenRouter). */
  costoUsd?: number;
  /** `usage` della risposta: per OpenAI il costo si calcola da qui. */
  consumi?: unknown;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function registraCostoRender(i: ImmaginePagata): void {
  try {
    // Solo i render veri: le prove del pannello e le creatività hanno altri registri.
    if (i.task_kind !== "render_image_edit" || !UUID.test(i.company_id ?? "") || !UUID.test(i.session_id ?? "")) return;
    const g = globalThis as {
      Deno?: { env: { get(k: string): string | undefined } };
      EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void };
    };
    const url = g.Deno?.env.get("SUPABASE_URL");
    const chiave = g.Deno?.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !chiave) return;
    const costo = i.costoUsd ?? (i.fornitore === "openai_direct" ? costoOpenAIDaConsumi(i.modello, i.consumi) : undefined);
    const vero = typeof costo === "number" && Number.isFinite(costo) && costo >= 0;
    const id = crypto.randomUUID(); // lo stesso nei due tentativi: mai due righe per un'immagine
    const scrivi = () => fetch(`${url}/rest/v1/render_costi`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: chiave, Authorization: `Bearer ${chiave}`, Prefer: "return=minimal" },
      body: JSON.stringify({
        id,
        company_id: i.company_id,
        session_id: i.session_id,
        fornitore: i.fornitore,
        modello: i.modello,
        qualita: i.qualita,
        costo_usd: vero ? costo : stimaUsd(i.fornitore, i.qualita),
        stimato: !vero,
      }),
      signal: AbortSignal.timeout(5_000),
    }).then((r) => {
      if (!r.ok && r.status !== 409) throw new Error(String(r.status)); // 409: il primo tentativo era arrivato
    });
    const scrittura = scrivi().catch(scrivi).catch((e) =>
      console.warn("[registroCostoRender] costo non registrato:", e instanceof Error ? e.message : e)
    );
    g.EdgeRuntime?.waitUntil?.(scrittura);
  } catch (e) {
    console.warn("[registroCostoRender]", e instanceof Error ? e.message : e);
  }
}
