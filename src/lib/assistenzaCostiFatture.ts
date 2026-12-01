/** Quote imponibili contabilizzate relative agli ordini dell'intervento. */
export type FatturaIntervento = { id: string; purchase_order_id: string | null; imponibile_totale: number | null; tipo_documento: string | null; stato: string; company_cost_id: string | null };
export type QuotaFatturaIntervento = { fattura_id: string; purchase_order_id: string; importo: number };
export type StornoFatturaIntervento = { id: string; nota_id: string; fattura_id: string; imponibile: number | null };

/** Storna soltanto importi sicuramente attribuibili: su fatture condivise
 * l'attribuzione della nota alle singole commesse richiede una ripartizione. */
export function riconciliaStorniIntervento(ordini: string[], fatture: FatturaIntervento[], quote: QuotaFatturaIntervento[], storni: StornoFatturaIntervento[], tuttiStorniNota: StornoFatturaIntervento[] = storni) {
  const documenti = new Map(fatture.map(f => [f.id, f]));
  const ordiniIntervento = new Set(ordini);
  const unici = [...new Map(storni.map(s => [s.id, s])).values()];
  const noteCollegate = new Set(unici.map(s => s.nota_id));
  const base = calcolaFattureIntervento(ordini, fatture.filter(f => !noteCollegate.has(f.id)), quote);
  let storniDaVerificare = 0;
  const perFattura = new Map<string, StornoFatturaIntervento[]>();
  const perNota = new Map<string, StornoFatturaIntervento[]>();
  for (const storno of unici) perFattura.set(storno.fattura_id, [...(perFattura.get(storno.fattura_id) ?? []), storno]);
  for (const storno of new Map(tuttiStorniNota.map(s => [s.id, s])).values()) perNota.set(storno.nota_id, [...(perNota.get(storno.nota_id) ?? []), storno]);
  for (const [id, righe] of perFattura) {
    const fattura = documenti.get(id);
    const parti = quote.filter(q => q.fattura_id === id);
    const totale = fattura?.imponibile_totale == null ? NaN : Math.abs(Number(fattura.imponibile_totale));
    const sommaQuote = parti.reduce((n, q) => n + Number(q.importo), 0);
    const interamenteQui = parti.length > 0
      ? parti.every(q => ordiniIntervento.has(q.purchase_order_id) && Number.isFinite(Number(q.importo)) && Number(q.importo) > 0) && new Set(parti.map(q => q.purchase_order_id)).size === parti.length && Math.abs(sommaQuote - totale) < 0.005
      : !!fattura?.purchase_order_id && ordiniIntervento.has(fattura.purchase_order_id);
    const importo = righe.reduce((n, s) => n + Number(s.imponibile), 0);
    const noteValide = righe.every(s => {
      const nota = documenti.get(s.nota_id);
      const totaleNota = nota?.imponibile_totale == null ? NaN : Math.abs(Number(nota.imponibile_totale));
      const righeNota = perNota.get(s.nota_id) ?? [];
      const sommaStorni = righeNota.reduce((n, r) => n + Number(r.imponibile), 0);
      return !!nota && nota.stato === 'contabilizzata' && ['TD04', 'TD08', 'passive_credit_note'].includes(nota.tipo_documento || '')
        && righeNota.some(r => r.id === s.id) && righeNota.every(r => r.imponibile != null && Number.isFinite(Number(r.imponibile)) && Number(r.imponibile) > 0)
        && Number.isFinite(totaleNota) && Number.isFinite(sommaStorni) && sommaStorni <= totaleNota + 0.005;
    });
    if (!fattura || fattura.stato !== 'contabilizzata' || !fattura.company_cost_id || !Number.isFinite(totale) || !interamenteQui || !noteValide || righe.some(s => s.imponibile == null || !Number.isFinite(Number(s.imponibile)) || Number(s.imponibile) <= 0) || importo > totale + 0.005) {
      storniDaVerificare += righe.length;
      continue;
    }
    base.totale -= importo;
    base.contabilizzate += righe.length;
  }
  return { ...base, storniDaVerificare };
}
export function calcolaFattureIntervento(ordini: string[], fatture: FatturaIntervento[], quote: QuotaFatturaIntervento[]) {
  const idsOrdini = new Set(ordini);
  const giaViste = new Set<string>();
  let totale = 0, contabilizzate = 0, daVerificare = 0;
  const isNota = (f: FatturaIntervento) => ['TD04', 'TD08', 'passive_credit_note'].includes(f.tipo_documento || '');
  const uniche = [...new Map(fatture.map(f => [f.id, f])).values()];
  for (const f of fatture) {
    if (giaViste.has(f.id)) continue;
    giaViste.add(f.id);
    const parti = quote.filter(q => q.fattura_id === f.id);
    const interessate = parti.filter(q => idsOrdini.has(q.purchase_order_id));
    let collegata = interessate.length > 0 || (!parti.length && !!f.purchase_order_id && idsOrdini.has(f.purchase_order_id));
    if (!collegata && isNota(f) && f.company_cost_id && !f.purchase_order_id && !parti.length) {
      const originali = uniche.filter(originale => originale.company_cost_id === f.company_cost_id && !isNota(originale));
      if (originali.length === 1) {
        const originale = originali[0];
        const quoteOriginale = quote.filter(q => q.fattura_id === originale.id);
        const note = uniche.filter(n => n.company_cost_id === f.company_cost_id && isNota(n) && n.stato === 'contabilizzata');
        const importoNote = note.reduce((somma, n) => somma + Math.abs(Number(n.imponibile_totale ?? 0)), 0);
        const importoOriginale = originale.imponibile_totale == null ? NaN : Math.abs(Number(originale.imponibile_totale));
        const interamenteQui = quoteOriginale.length ? quoteOriginale.every(q => idsOrdini.has(q.purchase_order_id) && Number.isFinite(Number(q.importo)) && Number(q.importo) > 0) && new Set(quoteOriginale.map(q => q.purchase_order_id)).size === quoteOriginale.length && Math.abs(quoteOriginale.reduce((s, q) => s + Number(q.importo), 0) - importoOriginale) < 0.005 : !!originale.purchase_order_id && idsOrdini.has(originale.purchase_order_id);
        collegata = originale.stato === 'contabilizzata' && Number.isFinite(importoOriginale) && note.every(n => n.imponibile_totale != null) && importoNote <= importoOriginale && interamenteQui;
      }
      if (!collegata) { daVerificare++; continue; }
    }
    if (!collegata) continue;
    if (f.stato !== 'contabilizzata' || !f.company_cost_id) { daVerificare++; continue; }
    // Non attribuire quote incoerenti: la ripartizione è sull'imponibile e
    // ogni ordine compare una sola volta. Dati precedenti o incompleti vanno
    // verificati, senza far crescere il costo della manutenzione due volte.
    if (parti.length) {
      const imponibile = f.imponibile_totale == null ? NaN : Math.abs(Number(f.imponibile_totale));
      const somma = parti.reduce((s, q) => s + Number(q.importo), 0);
      const ordiniUnici = new Set(parti.map(q => q.purchase_order_id));
      if (!Number.isFinite(imponibile) || parti.some(q => !Number.isFinite(Number(q.importo)) || Number(q.importo) <= 0) || ordiniUnici.size !== parti.length || somma > imponibile + 0.005) { daVerificare++; continue; }
    }
    const valore = parti.length ? interessate.reduce((s, q) => s + Number(q.importo), 0) : f.imponibile_totale;
    if (valore == null || !Number.isFinite(Number(valore))) { daVerificare++; continue; }
    const segno = isNota(f) ? -1 : 1;
    totale += segno * Math.abs(Number(valore));
    contabilizzate++;
  }
  return { totale, contabilizzate, daVerificare };
}
