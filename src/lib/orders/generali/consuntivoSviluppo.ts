import type { RigaReale } from "./pianoConti";
import type { Movimento } from "./investitoriConti";
import { movimentoPrevisto } from "./movimentiFonti";

const cent = (x: number) => Math.round(x * 100);

export function consuntivoSviluppo(righe: RigaReale[], movimenti: Movimento[], oggi: string) {
  const mesi = new Map<string, number>();
  let margine = 0, oneri = 0, senzaData = 0, versato = 0, rimborsato = 0, interessi = 0;
  for (const r of righe) {
    const valore = cent(r.importo) * (r.tipo === "costo" ? -1 : 1);
    margine += valore;
    if (r.fonte === "debito") oneri += cent(r.importo);
    if (!r.data) { senzaData += valore; continue; }
    const mese = r.data.substring(0,7);
    mesi.set(mese, (mesi.get(mese) ?? 0) + valore);
  }
  for (const m of movimenti) {
    if (movimentoPrevisto(m, oggi)) continue;
    if (m.tipo === "versamento") versato += cent(m.importo);
    if (m.tipo === "rimborso" || m.tipo === "accollo") rimborsato += cent(m.importo);
    if (m.tipo === "interessi" || m.tipo === "spese") interessi += cent(m.importo);
  }
  let progressivo = 0;
  const serie = [...mesi.keys()].sort().map(mese => {
    progressivo += mesi.get(mese)!;
    return { mese, valore: progressivo / 100 };
  });
  return { serie, margine: margine / 100, senzaData: senzaData / 100, oneri: oneri / 100,
    differenza: (interessi - oneri) / 100, capitale: (versato - rimborsato) / 100 };
}
