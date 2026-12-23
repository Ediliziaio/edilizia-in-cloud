/**
 * I tre livelli di accesso che si danno a un commercialista, e cosa fa DAVVERO
 * ciascuno nel portale studio.
 *
 * Modulo puro: nessun React, nessun Supabase.
 */

export type AccessMode = "read_only" | "operational" | "approval_required";

// Cosa fa ogni livello DAVVERO, misurato sulle regole del database (20300115091000): «Operativo»
// scrive contabilità generale, IVA, F24, prima nota, scadenze, costi e ticket. Commesse, magazzino e
// clienti no: nessuna regola lo lascia scrivere lì, anche se qui era promesso.
export const ACCESS_MODE_OPTIONS: Array<{ value: AccessMode; label: string; description: string }> = [
  {
    value: "read_only",
    label: "Solo lettura",
    description: "Guarda i dati e non cambia niente.",
  },
  {
    value: "operational",
    label: "Operativo",
    description: "Può registrare in contabilità, IVA e F24, gestire prima nota, scadenze e costi, e modificare i ticket.",
  },
  {
    value: "approval_required",
    label: "Con approvazione",
    description: "Consulta i dati e invia proposte di modifica. L’azienda decide quali approvare.",
  },
];
