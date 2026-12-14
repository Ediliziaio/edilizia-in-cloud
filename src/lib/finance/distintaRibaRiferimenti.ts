import type { RigaConfronto } from "./distintaRibaConfronto";

const riferimento = (value?: string | null) =>
  (value ?? "").trim().toUpperCase().replace(/[\s./_-]+/g, "/");
const nome = (value?: string | null) => riferimento(value).replaceAll("/", "").replace(/(SRL|SPA|SNC|SAS)$/, "");

export function verificaAbbinamento(r: RigaConfronto) {
  const a = riferimento(r.nostro?.numero_fattura);
  const b = riferimento(r.loro?.numero);
  const x = nome(r.nostro?.fornitore);
  const y = nome(r.loro?.fornitore);
  return r.stato === "abbinata" && (!a || !b || a !== b || !x || !y || x !== y);
}

// Evidenza solo informativa. Non spacchettare un effetto in nuovi documenti
// e non assegnare alle fatture mancanti numeri omessi dalla banca.
export function riferimentiMultipli(righe: RigaConfronto[]) {
  const nostre = righe.filter(r => r.stato === "da_decidere" && r.famiglia === "nostra_rata_in_piu" && r.nostro?.rata_id && !r.loro?.effetto_id);
  return righe.flatMap(r => {
    const effetto = r.loro;
    if (r.stato !== "da_decidere" || r.famiglia !== "fattura_mancante" || !effetto?.numero || !nome(effetto.fornitore)) return [];
    const troncato = /(?:…|\.{3})\s*$/.test(effetto.numero);
    const numeri = effetto.numero.replace(/(?:…|\.{3})\s*$/, "").split(/[,;+]+|\s+(?:e|ed)\s+/i).map(riferimento);
    if (numeri.length < 2 || numeri.some(n => !n) || new Set(numeri).size !== numeri.length) return [];
    const candidate = numeri.map(n => nostre.filter(x => nome(x.nostro?.fornitore) === nome(effetto.fornitore)
      && riferimento(x.nostro?.numero_fattura) === n));
    const uniche = candidate.every(a => a.length === 1)
      && new Set(candidate.map(a => a[0]?.nostro?.rata_id)).size === numeri.length;
    const totale = candidate.reduce((s, a) => s + Math.round(Number(a[0]?.nostro?.importo ?? NaN) * 100), 0);
    const quote = candidate.flatMap(a => a.length===1 && a[0].nostro ? [a[0].nostro] : []);
    const coincide = !troncato && uniche && quote.every(q => !q.fuori_distinta && Number(q.importo)>0) && totale > 0 && totale === Math.round(Number(effetto.importo) * 100);
    return [{ chiave: r.chiave, effetto, coincide, troncato, quote }];
  });
}
