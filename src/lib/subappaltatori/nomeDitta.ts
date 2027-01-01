/**
 * Una ditta ha due nomi nel database: quello della sua squadra (`external_teams.name`) e la ragione sociale
 * dell'anagrafica. Nella commessa si mostra sempre la ragione sociale, la stessa di offerte, contratti e SAL (01/01/2027).
 * Chi non può leggere l'anagrafica, e le squadre che non ne hanno una, tengono il nome della squadra.
 */
export const COLONNA_SCHEDA_DITTA = "scheda:subappaltatori(ragione_sociale)";

export function nomeDittaSquadra(squadra: unknown): string | null {
  if (!squadra || typeof squadra !== "object") return null;
  const { name, kind, scheda } = squadra as { name?: unknown; kind?: unknown; scheda?: { ragione_sociale?: unknown } | null };
  const ragione = kind !== "interna" && typeof scheda?.ragione_sociale === "string" ? scheda.ragione_sociale.trim() : "";
  return ragione || (typeof name === "string" ? name : null);
}
