/** Come si chiamano i tipi di ricordo per chi legge: un solo elenco per memoria, conversazioni e cronologia. */
export const TIPI_RICORDO = {
  fact: "Fatto",
  preference: "Preferenza",
  decision: "Decisione",
  pattern: "Abitudine",
  avoid: "Da evitare",
} as const;

export type TipoRicordo = keyof typeof TIPI_RICORDO;

export function nomeTipoRicordo(tipo: string): string {
  return Object.hasOwn(TIPI_RICORDO, tipo) ? TIPI_RICORDO[tipo as TipoRicordo] : "Ricordo";
}

/** Sotto questa sicurezza il ricordo non viene caricato nelle chat (lo decide `silvio_recall_persona_memory`). */
export const SICUREZZA_MINIMA = 0.5;
