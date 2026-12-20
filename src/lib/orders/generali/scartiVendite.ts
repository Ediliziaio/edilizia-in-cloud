import type { FigliaGenerale } from "../commesseGenerali";
import type { VocePiano } from "./pianoConti";

export function scartiVendite(figlie: Pick<FigliaGenerale,"id"|"nome"|"divisa"|"importo">[], voci: Pick<VocePiano,"tipo"|"categoria"|"importo"|"figliaId">[], riferimento: number | null) {
  const unita = figlie.filter(f => !f.divisa);
  const vendite = voci.filter(v => v.tipo === "ricavo" && v.categoria === "vendite");
  if (!unita.length || !vendite.length) return null;
  const cent = (x:number) => Math.round(x*100);
  const perId = new Map(unita.map(f => [f.id, 0]));
  const collegate = new Set<string>();
  let piano = 0, libere = 0;
  for (const v of vendite) {
    piano += cent(v.importo);
    if (!v.figliaId || !perId.has(v.figliaId)) { libere++; continue; }
    collegate.add(v.figliaId);
    perId.set(v.figliaId, perId.get(v.figliaId)! + cent(v.importo));
  }
  const totale = unita.every(f=> f.importo != null) ? unita.reduce((sum,f)=>sum+cent(f.importo!),0) : null;
  const righe = unita.flatMap(f => {
    const budget = collegate.has(f.id) ? perId.get(f.id)! : null;
    const prezzo = f.importo == null ? null : cent(f.importo);
    return budget != null && budget === prezzo ? [] : [{id:f.id,nome:f.nome,budget,prezzo}];
  });
  const base = riferimento == null ? null : cent(riferimento);
  if (!righe.length && !libere && (base == null || base === piano)) return null;
  return {piano,totale,base,righe,libere};
}
