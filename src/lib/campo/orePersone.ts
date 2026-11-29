/** Le ore di un rapportino, condivise fra la scheda della commessa e la pagina Rapportini. */
type RigaOre = { presenze?: unknown; ore_lavorate?: unknown; ore_straordinario?: unknown };
type Presenza = { ore?: unknown; employee_id?: unknown; subappaltatore_id?: unknown };

const presenzeDi = (r: RigaOre) => (Array.isArray(r.presenze) ? (r.presenze as Presenza[]) : []);

/** Una ditta è un'impresa che manda i suoi: le sue ore non sono ore della nostra squadra. */
const eDitta = (p: Presenza) => !p.employee_id && !!p.subappaltatore_id;

/**
 * Ore delle persone: le presenze di chi ha lavorato — i dipendenti e, dal 29/11/2026, chi è stato
 * scritto a mano (interinali, chi passa per un giorno) — altrimenti quelle dell'autore, straordinario
 * compreso. Le ditte restano fuori: quelle si contano a parte, con `oreDitteRapportino`.
 */
export function orePersoneRapportino(r: RigaOre): number {
  const presenze = presenzeDi(r);
  if (presenze.length > 0) return presenze.reduce((somma, p) => somma + (eDitta(p) ? 0 : Number(p.ore) || 0), 0);
  return (Number(r.ore_lavorate) || 0) + (Number(r.ore_straordinario) || 0);
}

/** Le ore delle ditte presenti sul rapportino: si mostrano accanto alle nostre, mai dentro. */
export function oreDitteRapportino(r: RigaOre): number {
  return presenzeDi(r).reduce((somma, p) => somma + (eDitta(p) ? Number(p.ore) || 0 : 0), 0);
}
