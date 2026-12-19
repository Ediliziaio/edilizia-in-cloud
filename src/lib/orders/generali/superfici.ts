export const aree = ["interni", "netti", "terrazzo", "giardino", "balcone", "cantina", "garage"] as const;
export type Superfici = Partial<Record<typeof aree[number], { mq: number; peso: number }>>;

// I netti descrivono gli stessi locali e non si sommano ai lordi.
export function commerciale(s: Superfici): number | null {
  let somma = 0;
  if ((s.netti?.mq ?? 0) > (s.interni?.mq ?? 0)) return null;
  for (const k of aree) {
    const r = s[k];
    if (!r) continue;
    if (![r.mq, r.peso].every(Number.isFinite) || r.mq < 0 || r.mq > 999999 || r.peso < 0 || r.peso > 100) return null;
    const mq = Math.round(r.mq * 100);
    const peso = Math.round(r.peso * 100);
    if (Math.abs(mq / 100 - r.mq) > 1e-8 || Math.abs(peso / 100 - r.peso) > 1e-8) return null;
    if (k === "netti" && peso !== 0 || k === "interni" && peso !== 10000) return null;
    somma += mq * peso;
  }
  return Math.round(somma / 10000) / 100 || null;
}
