import type { FaseLavorataRapportino } from "./rapportinoFasi";
import { isPlainRecord } from "../../../shared/authorization/snapshot";

export const REPORT_PROGRESS_DENIED =
  "La bozza contiene un avanzamento non autorizzato. Puoi conservarla o rimuovere soltanto l’avanzamento e inviare le ore.";

// Match JSONB equality for a saved payload: object key order is irrelevant,
// while array order and values stay significant. Never rewrite the payload.
function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b))
    return (
      a.length === b.length &&
      a.every((value, index) => sameJson(value, b[index]))
    );
  if (isPlainRecord(a) && isPlainRecord(b)) {
    const keys = Object.keys(a).filter((key) => a[key] !== undefined),
      other = Object.keys(b).filter((key) => b[key] !== undefined);
    return (
      keys.length === other.length &&
      keys.every((key) => Object.hasOwn(b, key) && sameJson(a[key], b[key]))
    );
  }
  return false;
}

/** Check declarations without changing them. State-tick aggregates for phases
 * with children are a different operation, just as in native report approval. */
export function assertReportProgressPermissions(input: {
  phases: readonly Pick<
    FaseLavorataRapportino,
    "phase_id" | "percentuale" | "sottofasi_avanzate"
  >[];
  orderPercentage: number;
  phasesWithChildren: ReadonlySet<string>;
  phaseAllowed: (id: string) => boolean;
  orderAllowed: boolean;
  previous?: { phases: unknown; orderPercentage: number };
}): void {
  if (
    input.previous &&
    input.previous.orderPercentage === input.orderPercentage &&
    sameJson(input.previous.phases, input.phases)
  )
    return;
  if (
    input.phases.length === 0 &&
    input.orderPercentage !== 0 &&
    !input.orderAllowed
  )
    throw new Error(REPORT_PROGRESS_DENIED);
  for (const phase of input.phases) {
    const measured =
      (!input.phasesWithChildren.has(phase.phase_id) &&
        phase.percentuale !== 0) ||
      phase.sottofasi_avanzate?.some(
        (child) =>
          (child.quantita ?? 0) !== 0 || (child.percentuale ?? 0) !== 0,
      );
    if (measured && !input.phaseAllowed(phase.phase_id))
      throw new Error(REPORT_PROGRESS_DENIED);
  }
}
