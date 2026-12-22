/** Quale mensilità paga la busta: a dicembre la tredicesima e lo stipendio sono due buste distinte. */
export type MensilitaBusta = "ordinaria" | "tredicesima" | "quattordicesima" | "aggiuntiva";
export const MENSILITA: Record<MensilitaBusta, string> = {
  ordinaria: "Mensilità ordinaria",
  tredicesima: "Tredicesima",
  quattordicesima: "Quattordicesima",
  aggiuntiva: "Mensilità aggiuntiva",
};

/** Solo quando non è l'ordinaria: lo stipendio del mese non ha bisogno di dirlo. */
export const etichettaMensilita = (m?: string | null) =>
  m && m !== "ordinaria" ? MENSILITA[m as MensilitaBusta] ?? null : null;
