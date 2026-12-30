export interface Impiego {
  rapportino_id: string | null;
  mezzo_id: string;
  ore_lavorate: number | null;
  mezzi: { nome: string } | null;
}
export const colonneImpieghi = "rapportino_id,mezzo_id,ore_lavorate,mezzi!mezzi_giornate_mezzo_id_fkey(nome)";

/** Una rilevazione del registro completa la voce già presente senza contare due volte le ore. */
export function conImpieghi<T extends { id: string; mezzi_usati?: unknown }>(
  rapporti: T[],
  impieghi: Impiego[],
): T[] {
  const indice = new Map<string, Impiego[]>();
  for (const m of impieghi) {
    if (!m.rapportino_id || !m.mezzi?.nome) continue;
    const gruppo = indice.get(m.rapportino_id) ?? [];
    gruppo.push(m);
    indice.set(m.rapportino_id, gruppo);
  }
  return rapporti.map((r) => {
    const elenco = indice.get(r.id);
    if (!elenco) return r;
    const mezzi: Record<string, unknown>[] = Array.isArray(r.mezzi_usati)
      ? r.mezzi_usati.filter((m) => m && typeof m === "object").map((m) => ({ ...m }))
      : [];
    for (const m of elenco) {
      const precedente = mezzi.find((v) => v.mezzo_id === m.mezzo_id || v.id === m.mezzo_id);
      if (precedente) {
        if (m.ore_lavorate != null) precedente.ore = m.ore_lavorate;
        precedente.nome ||= m.mezzi?.nome;
      } else mezzi.push({ mezzo_id: m.mezzo_id, nome: m.mezzi?.nome, ore: m.ore_lavorate });
    }
    return { ...r, mezzi_usati: mezzi };
  });
}
