import type { RigaF24 } from "./riepilogoF24";

export type Paga = {
  id: string;
  lordo: number | null;
  netto: number | null;
  contributi_dipendente: number | null;
  contributi_datore: number | null;
  ritenute_irpef: number | null;
};
export type DocumentoPaga = { cedolino_id: string | null; cassa: number | string | null; irpef: number | string | null };

function cent(n: unknown) {
  if (n == null || String(n).trim() === "" || !Number.isFinite(Number(n))) return NaN;
  return Math.round(Number(n) * 100);
}

/** Analisi dei documenti visibili, senza generare scritture o assegnare il residuo a una voce presunta. */
export function controlloPaghe(paghe: Paga[], documenti: DocumentoPaga[], righe: RigaF24[]) {
  const cassa = new Map<string, number>();
  let esterni = 0, ritenuteEsterne = 0;
  for (const d of documenti) {
    if (!d.cedolino_id) {
      esterni++;
      ritenuteEsterne += cent(d.irpef);
    } else {
      cassa.set(d.cedolino_id, cassa.has(d.cedolino_id) ? NaN : cent(d.cassa));
    }
  }
  let previdenza = 0, edile = 0, residuo = 0, irpef = 0, righeResidue = 0;
  for (const p of paghe) {
    const diff = residuoPaga(p);
    if (Number.isFinite(diff) && diff !== 0) righeResidue++;
    residuo += diff;
    irpef += cent(p.ritenute_irpef);
    previdenza += cent(p.contributi_dipendente) + cent(p.contributi_datore);
    edile += cassa.get(p.id) ?? NaN;
  }
  const inps = (causale: string) => {
    const voci = righe.filter(r => r.sezione === "inps" && r.causale === causale);
    return voci.length ? voci.reduce((s,r) => s + cent(r.debito) - cent(r.credito), 0) : NaN;
  };
  const dm10 = inps("DM10");
  return { esterni, ritenuteEsterne, righeResidue, residuo, irpef, edile, dm10, cxx: inps("CXX"),
    quotaInps: previdenza - edile, differenza: previdenza - edile - dm10 };
}

export function residuoPaga(p: Paga) {
  return cent(p.lordo) - cent(p.netto) - cent(p.ritenute_irpef) - cent(p.contributi_dipendente);
}
