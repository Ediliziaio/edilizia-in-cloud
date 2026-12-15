export interface RigaPeriodo {
  id: string;
  stato: string;
  sal_id: string | null;
  importo: number;
  categoria: string | null;
}

export function anteprimaPeriodo(righe: readonly RigaPeriodo[]) {
  const viste = new Set<string>();
  const categorie = new Map<string, number>();
  let centesimi = 0, bozze = 0, confermate = 0;
  for (const r of righe) {
    if (r.sal_id || viste.has(r.id)) continue;
    viste.add(r.id);
    if (r.stato === "bozza") { bozze++; continue; }
    if (r.stato !== "confermata") continue;
    const valore = Math.round(Number(r.importo) * 100);
    if (r.importo == null || !Number.isSafeInteger(valore)) throw new Error("Importo non valido");
    confermate++;
    centesimi += valore;
    const categoria = r.categoria || "voce";
    categorie.set(categoria, (categorie.get(categoria) ?? 0) + valore);
  }
  return {bozze, confermate, importo: centesimi/100, categorie: Array.from(categorie, ([categoria, n]) => ({categoria, importo:n/100}))};
}
