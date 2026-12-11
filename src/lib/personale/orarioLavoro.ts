export interface OrarioLavoro {
  orario_inizio?: string | null;
  orario_fine?: string | null;
  pausa_pranzo_inizio?: string | null;
  pausa_pranzo_fine?: string | null;
  pausa_pranzo_minuti?: number | null;
}
const minuti = (ora: string) => {
  if (!/^([01]\d|2[0-3]):[0-5]\d(:00)?$/.test(ora)) throw new Error("Orario non valido");
  return Number(ora.slice(0, 2)) * 60 + Number(ora.slice(3, 5));
};
export function normalizzaOrario(o: OrarioLavoro) {
  const da = o.orario_inizio ? minuti(o.orario_inizio) : null;
  const a = o.orario_fine ? minuti(o.orario_fine) : null;
  const pausaDa = o.pausa_pranzo_inizio ? minuti(o.pausa_pranzo_inizio) : null;
  const pausaA = o.pausa_pranzo_fine ? minuti(o.pausa_pranzo_fine) : null;
  if ((pausaDa === null) !== (pausaA === null)) throw new Error("Indica sia l’inizio sia la fine della pausa pranzo");
  if (pausaDa !== null && pausaA !== null) {
    if (da === null || a === null) throw new Error("Indica inizio e fine lavoro prima della pausa");
    if (a <= da || pausaDa < da || pausaA > a || pausaA <= pausaDa) throw new Error("La pausa deve essere compresa nell’orario di lavoro e terminare dopo il suo inizio");
    return { pausa_pranzo_minuti: pausaA - pausaDa, ore_giornaliere: (a - da - (pausaA - pausaDa)) / 60 };
  }
  // Keep old duration-only schedules compatible, without guessing where the break falls.
  if (da !== null && a !== null && a > da && o.pausa_pranzo_minuti != null && Number.isFinite(o.pausa_pranzo_minuti)) {
    if (o.pausa_pranzo_minuti < 0 || o.pausa_pranzo_minuti > a - da) throw new Error("La pausa supera l’orario di lavoro");
    return { ore_giornaliere: (a - da - o.pausa_pranzo_minuti) / 60 };
  }
  return {};
}
