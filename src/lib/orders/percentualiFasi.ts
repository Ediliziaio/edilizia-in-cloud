/** Le fasi di un rapportino con una percentuale dichiarata, col nome (dentro la voce, o dalle fasi della commessa). */
export function percentualiFasi(fasi: unknown, nomi: ReadonlyMap<string, string> | undefined, senzaNome: string): { nome: string; percentuale: number }[] {
  if (!Array.isArray(fasi)) return [];
  return fasi.flatMap((f: { phase_id?: string; nome?: string | null; percentuale?: number | string | null } | null) => {
    const n = Number(f?.percentuale);
    if (!f || !(n > 0)) return [];
    return [{ nome: f.nome || nomi?.get(f.phase_id ?? "") || senzaNome, percentuale: Math.min(100, Math.round(n)) }];
  });
}
