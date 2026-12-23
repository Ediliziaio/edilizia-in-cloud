/** Rapportini che non possono ancora dare presenze, divisi per quello che manca, dal più vecchio. */
export interface RapportinoFermo {
  id: string; data_lavoro: string; stato: string | null; role_type: string | null; presenze: unknown;
  ore_lavorate: number | null; ore_straordinario: number | null;
}

const oreDi = (v: unknown) => Number(String(v ?? "").replace(",", ".")) || 0;

export function rapportiniSenzaPresenza(righe: readonly RapportinoFermo[]) {
  const daApprovare: RapportinoFermo[] = [], senzaOre: RapportinoFermo[] = [], nomi = new Set<string>();
  for (const r of [...righe].sort((a, b) => a.data_lavoro.localeCompare(b.data_lavoro))) {
    // Le ditte esterne non hanno presenze in azienda.
    if (r.role_type === "subcontractor") continue;
    const voci = (Array.isArray(r.presenze) ? r.presenze : []) as { nome?: string; ore?: unknown; subappaltatore_id?: string | null }[];
    const ore = voci.length ? voci.reduce((s, v) => s + oreDi(v.ore), 0) : oreDi(r.ore_lavorate) + oreDi(r.ore_straordinario);
    if (ore <= 0) senzaOre.push(r);
    else if (r.stato === "inviato") {
      daApprovare.push(r);
      for (const v of voci) if (v.nome && !v.subappaltatore_id && oreDi(v.ore) > 0) nomi.add(v.nome);
    }
  }
  return { daApprovare, senzaOre, nomi: [...nomi] };
}
