import type { QuadroPagamenti } from "./quadroPagamenti";

const cent = (x: number) => Math.round(x * 100);
const valido = (x: number) => Number.isSafeInteger(cent(x)) && x >= 0;

export interface DatiProiezione {
  ricavo: number;
  registrati: number;
  ordini: number;
  libero?: number;
  subappalti: number | null;
  progresso: number | null;
  budget: number | null;
  struttura: number | null;
  // Differenza fra materiali consumati e registrati. Null se non riconciliabili.
  rettifica: number | null;
}

export function proietta(d: DatiProiezione) {
  const { progresso, subappalti, struttura, rettifica, budget } = d;
  const libero = d.libero ?? 0;
  if (!valido(libero) || progresso == null || !Number.isFinite(progresso) || progresso <= 0 || progresso > 100 ||
      subappalti == null || ![d.ricavo,d.registrati,d.ordini,subappalti].every(valido) ||
      d.ricavo <= 0 || (budget != null && !valido(budget)) ||
      (struttura != null && !valido(struttura))) return null;
  const ricavo = cent(d.ricavo);
  const maturato = cent(d.registrati) + cent(rettifica ?? 0);
  if (!Number.isSafeInteger(maturato) || maturato <= 0) return null;
  // Il materiale anticipato resta un costo finale. Un consumo provvisorio può
  // essere già compreso nell'ordine aperto, quindi non va aggiunto una seconda volta.
  const coperto = cent(d.registrati) + cent(d.ordini) + cent(subappalti);
  const certi = Math.max(coperto, maturato + cent(subappalti)) + cent(libero);
  const lavoro = Math.round(ricavo * progresso / 100);
  const margine = lavoro - maturato;
  // Proiezione lineare del costo osservato, con un limite minimo pari agli impegni.
  // Al 100% non si trascina un budget inutilizzato e si torna ai costi ufficiali.
  const costo = progresso === 100 ? coperto + cent(libero)
    : Math.max(certi, Math.round(maturato * 100 / progresso), cent(budget ?? 0));
  if (!Number.isSafeInteger(costo)) return null;
  const diretto = ricavo - costo;
  const dopo = struttura == null ? null : diretto - cent(struttura);
  return {
    margineConsumo: rettifica == null || progresso === 100 ? null : margine / 100,
    comprimibile: Math.max(0,costo - certi) / 100, costo: costo / 100, diretto: diretto / 100, dopo: dopo == null ? null : dopo / 100,
    perdita: (dopo ?? diretto) < 0,
    sforamento: budget != null && costo > cent(budget),
    parziale: rettifica == null || budget == null || struttura == null,
  };
}

export function simulaMargine(base: number, extra: number, costi: number, riduzione: number) {
  if (!Number.isSafeInteger(cent(base)) || ![extra,costi,riduzione].every(valido)) return null;
  const finale = cent(base) + cent(extra) - cent(costi) + cent(riduzione);
  return Number.isSafeInteger(finale) ? finale / 100 : null;
}

function giorno(data: string | null) {
  if (!data || !/^\d{4}-\d{2}-\d{2}$/.test(data)) return null;
  const ms = Date.parse(data);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0,10) === data ? ms / 86400000 : null;
}

// Scadenze lorde. Crediti scaduti e importi senza data restano distinti.
export function flussiCommessa(q: QuadroPagamenti, saldo: number, ritardo = 0) {
  const oggi = giorno(q.oggi);
  if (oggi == null || q.crediti_misura || q.incassi_unita || !Number.isSafeInteger(cent(saldo)) ||
      !Number.isInteger(ritardo) || ritardo < 0) return null;
  const flussi = new Map<number, number>();
  let incerti = 0, daDatare = 0;
  const aggiungi = (gg: number, v: number) => flussi.set(gg, (flussi.get(gg) ?? 0) + v);
  for (const r of q.rate) {
    if (r.incassato != null && r.residuo == null) return null;
    const valore = r.residuo ?? (r.is_paid ? 0 : r.amount);
    if (!valido(valore)) return null;
    const data = giorno(r.expected_date);
    if (data == null || data < oggi || r.scaduta) incerti += cent(valore);
    else aggiungi(data - oggi + ritardo, cent(valore));
  }
  for (const u of q.uscite) {
    if (u.stato === "fattura_da_arrivare") continue;
    if (!valido(u.residuo)) return null;
    const data = giorno(u.scadenza);
    if (data == null) daDatare += cent(u.residuo);
    else aggiungi(Math.max(0, data - oggi), -cent(u.residuo));
  }
  let corrente = cent(saldo), minimo = corrente;
  const saldi: number[] = [];
  for (let gg = 0; gg <= 90; gg++) {
    corrente += flussi.get(gg) ?? 0;
    minimo = Math.min(minimo, corrente);
    if (gg > 0 && gg % 30 === 0) saldi.push(corrente / 100);
  }
  return { saldi, fabbisogno: Math.max(0,-minimo) / 100, incerti: incerti / 100, daDatare: daDatare / 100 };
}
