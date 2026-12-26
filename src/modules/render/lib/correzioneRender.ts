import type { WindowSceneAnalysis } from "@/modules/render/lib/types";
import type { WizardState } from "@/modules/render/lib/configMapper";

/** Oltre questo tempo il server ha già chiuso la funzione: il lavoro non finirà più. */
const LAVORO_MORTO_SEC = 170;

/** Le colonne di `render_sessions` che dicono a che punto è un render. */
export interface RigaSessioneRender {
  status?: string | null;
  result_urls?: string[] | null;
  error_message?: string | null;
  processing_started_at?: string | null;
  processing_completed_at?: string | null;
  meta?: unknown;
}

/** Com'era la sessione quando è partita la correzione: il render di prima resta nella riga mentre si lavora. */
export interface PrimaDellaCorrezione {
  processing_started_at: string | null;
  processing_completed_at: string | null;
}

export type EsitoSessioneRender =
  | { stato: "attesa" }
  | { stato: "pronto"; url: string }
  | { stato: "fallito"; errore: string | null }
  | { stato: "interrotto"; secondi: number };

/** true/false solo se la colonna è arrivata: il canale in diretta può mandare righe incomplete. */
function cambiato(ora: string | null | undefined, prima: string | null): boolean | null {
  if (ora === undefined) return null;
  if (!ora || !prima) return (ora || null) !== (prima || null);
  return new Date(ora).getTime() !== new Date(prima).getTime();
}

/**
 * Che cosa dice la riga a chi aspetta. In una correzione (`prima` presente) «completed» da solo non basta: il
 * render di prima è già lì. Quello nuovo c'è quando cambia `processing_completed_at`; se invece il lavoro è
 * partito (`processing_started_at` cambiato) e la fine è ancora quella di prima, la correzione non è riuscita e
 * il server ha rimesso il render precedente.
 */
export function esitoSessioneRender(
  riga: RigaSessioneRender | null | undefined,
  prima: PrimaDellaCorrezione | null,
  adesso: number,
): EsitoSessioneRender {
  const attesa: EsitoSessioneRender = { stato: "attesa" };
  if (!riga) return attesa;
  const partita = !prima || cambiato(riga.processing_started_at, prima.processing_started_at) === true;

  if (riga.status === "completed" && riga.result_urls?.length) {
    const nuovo = !prima || cambiato(riga.processing_completed_at, prima.processing_completed_at);
    if (nuovo) return { stato: "pronto", url: riga.result_urls[0] };
    return nuovo === false && partita ? { stato: "fallito", errore: riga.error_message || null } : attesa;
  }
  if (riga.status === "processing" && riga.processing_started_at) {
    const secondi = (adesso - new Date(riga.processing_started_at).getTime()) / 1000;
    if (secondi > LAVORO_MORTO_SEC) return { stato: "interrotto", secondi: Math.round(secondi) };
  }
  if (riga.status === "failed" && partita) return { stato: "fallito", errore: riga.error_message || null };
  return attesa;
}

/**
 * L'impronta delle scelte del wizard, note e qualità escluse. La correzione ritocca il render già fatto seguendo
 * solo la nota: se nel frattempo sono cambiate le scelte (un altro colore, un'altra apertura) serve un render nuovo.
 */
export function improntaScelte(
  scelte: WizardState,
  aperture: string[],
  analisi: WindowSceneAnalysis | null,
): string {
  const { qualita_render: _qualita, ...resto } = scelte;
  return JSON.stringify([
    Object.entries(resto).filter(([, v]) => v !== undefined).sort(([a], [b]) => a.localeCompare(b)),
    [...aperture].sort(),
    (analisi?.openings ?? []).map((o) => [o.id, o.cassonettoStyle ?? null]),
  ]);
}
