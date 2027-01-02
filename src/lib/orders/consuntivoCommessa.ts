import type { SalCliente } from "./quadroPagamenti";

const cents = (n: number) => Math.round(n * 100);

// Il totale SAL è cumulativo. Due documenti con lo stesso progressivo
// o una sequenza senza numeri richiedono verifica.
export function ultimoSalConfermato(sal: SalCliente[]) {
  const validi = sal.filter(s => s.stato === "approvato" || s.stato === "firmato");
  if (!validi.length || validi.some(s => s.numero_sal == null || !Number.isInteger(s.numero_sal))) return null;
  if (new Set(validi.map(s => s.numero_sal)).size !== validi.length) return null;
  const max = Math.max(...validi.map(s => s.numero_sal!));
  const ultimi = validi.filter(s => s.numero_sal === max);
  const totale = ultimi[0]?.importo_totale;
  return ultimi.length === 1 && totale != null && Number.isFinite(totale) && totale >= 0 ? cents(totale) / 100 : null;
}

export function confrontoSal(sal: number | null, costi: number, impegni: number | null) {
  if (sal == null || sal <= 0 || impegni == null || impegni < 0 ||
      ![sal, costi, impegni].every(Number.isFinite)) return null;
  const registrati = cents(costi) - cents(impegni);
  if (registrati <= 0 || cents(sal) === 0) return null;
  const delta = cents(sal) - registrati;
  return { margine: delta / 100, pct: delta * 100 / cents(sal) };
}

export function saldoCassa(incassato: number, pagato: number) {
  return (cents(incassato) - cents(pagato)) / 100;
}

// Gli importi delle rate sono lordi. Mai dedurre un credito dal SAL netto.
export function rateSal(
  sal: Pick<SalCliente, "stato" | "id">[],
  legami: { id: string; installment_id: string | null }[],
  rate: import("./quadroPagamenti").RataCliente[],
) {
  const validi = sal.filter(s => ["emesso","approvato","firmato"].includes(s.stato ?? ""));
  if (!validi.length) return null;
  const ids = new Map(legami.map(s => [s.id, s.installment_id]));
  const ratePerId = new Map(rate.map(r => [r.id, r]));
  // Una Map da sola sceglierebbe in silenzio l’ultima riga duplicata.
  if (ids.size !== legami.length || ratePerId.size !== rate.length) return null;
  const usate = new Set<string>();
  let incassato = 0, residuo = 0;
  for (const s of validi) {
    const id = ids.get(s.id);
    if (!id || usate.has(id)) return null;
    const r = ratePerId.get(id);
    if (!r || (r.incassato == null) !== (r.residuo == null)) return null;
    usate.add(id);
    const versato = cents(Number(r.incassato ?? (r.is_paid ? r.amount : 0)));
    const restante = cents(Number(r.residuo ?? (r.is_paid ? 0 : r.amount)));
    if (![versato, restante, cents(r.amount)].every(Number.isSafeInteger) ||
        versato < 0 || restante < 0 || versato + restante !== cents(r.amount)) return null;
    incassato += versato;
    residuo += restante;
  }
  return Number.isSafeInteger(incassato + residuo) ? {incassato:incassato/100, residuo:residuo/100} : null;
}

// Differenza documentale, mai una rettifica automatica di cassa.
// Anche un rimborso ancora da eseguire può produrre una differenza legittima.
export function scartoDocumenti(d?: {fatturato:number|null; incassato:number|null; residuo:number|null}|null) {
  if (d?.fatturato == null || d.incassato == null || d.residuo == null) return null;
  const delta = cents(d.incassato) + cents(d.residuo) - cents(d.fatturato);
  return Number.isFinite(delta) ? Math.abs(delta) / 100 : null;
}

/** La commessa è stata fatturata per intero: importo pattuito e fatture coincidono, a meno di qualche centesimo di IVA. */
export function fatturataPerIntero(d: Parameters<typeof scartoDocumenti>[0], pattuitoLordo: number) {
  return d?.fatturato != null && pattuitoLordo > 0 && scartoDocumenti(d) === 0 &&
    Math.abs(cents(d.fatturato) - cents(pattuitoLordo)) <= 5;
}

// Mostra la base rate solo quando spiega esattamente il netto documentale.
// Non prova il pagamento né autorizza una compensazione.
export function pianoQuadrato(d: Parameters<typeof scartoDocumenti>[0], rate: number) {
  return !!scartoDocumenti(d) && d?.fatturato != null && d.residuo != null &&
    rate > 0 && cents(rate) + cents(d.residuo) === cents(d.fatturato);
}

/** Scenario locale. Il margine di partenza esclude già gli ordini non maturati. */
export function simulaStruttura(margine: number, mensile: number, mesi: number, extra: number) {
  if (![margine, mensile, mesi, extra].every(Number.isFinite) || mensile < 0 || mesi <= 0 || extra < 0) return null;
  const quota = cents(mensile * mesi);
  const residuo = cents(margine) - quota - cents(extra);
  return Number.isSafeInteger(residuo) ? { quota: quota / 100, residuo: residuo / 100 } : null;
}

/** Importo e pesi inseriti con al massimo due decimali. Arrotonda la quota del periodo una sola volta. */
export function quotaSimulata(importo: number, parte: number, totale: number): number {
  const valori = [importo, parte, totale].map(cents);
  if (!valori.every(Number.isSafeInteger) || importo < 0 || parte < 0 || parte > totale || valori[2] <= 0) return NaN;
  const [spesa, peso, base] = valori.map(BigInt);
  return Number((spesa * peso + base / 2n) / base) / 100;
}

/** Solo le quote sono additive. I totali dei SAL sono progressivi. */
export function lordoSalConfermato(sal: SalCliente[]) {
  const totale = ultimoSalConfermato(sal);
  if (totale == null || totale <= 0) return null;
  let netto = 0, lordo = 0;
  const validi = sal.filter(s => s.stato === "approvato" || s.stato === "firmato")
    .sort((a,b) => a.numero_sal! - b.numero_sal!);
  for (const s of validi) {
    if (s.importo_sal == null || s.importo_sal_ivato == null || s.importo_totale == null ||
      ![s.importo_sal, s.importo_sal_ivato, s.importo_totale].every(Number.isFinite) ||
      s.importo_sal < 0 || s.importo_sal_ivato < s.importo_sal) return null;
    netto += cents(s.importo_sal);
    lordo += cents(s.importo_sal_ivato);
    if (netto !== cents(s.importo_totale)) return null;
  }
  return netto === cents(totale) ? lordo / 100 : null;
}
