import type { QueryClient } from "@tanstack/react-query";

/**
 * Tutto ciò che si calcola da orario, contratto, assenze e richieste. Chi salva uno di questi dati chiama questa
 * funzione, così Presenze e Richieste non restano alla versione di prima (tenevano i dati fino a 5 minuti).
 */
const CHIAVI = ["hr-giornate", "hr-assenza-presenze", "hr-month-closure", "hr-labor-reconciliation"] as const;

export const aggiornaPresenze = (qc: QueryClient) =>
  Promise.all(CHIAVI.map((k) => qc.invalidateQueries({ queryKey: [k] })));
