import { describe, expect, it } from 'vitest';
import { calcolaFattureIntervento, riconciliaStorniIntervento, type FatturaIntervento } from '@/lib/assistenzaCostiFatture';
const f = (patch: Partial<FatturaIntervento> = {}): FatturaIntervento => ({ id: 'f1', purchase_order_id: 'oda1', imponibile_totale: 100, tipo_documento: 'TD01', stato: 'contabilizzata', company_cost_id: 'c1', ...patch });
describe('Fatture degli interventi', () => {
  it('conta una fattura intera una sola volta e lascia fuori quelle non contabilizzate', () => {
    expect(calcolaFattureIntervento(['oda1'], [f(), f(), f({ id: 'f2', stato: 'non_letta' })], [])).toEqual({ totale: 100, contabilizzate: 1, daVerificare: 1 });
  });
  it('usa solo le quote sugli ordini dell’intervento e sottrae le note di credito', () => {
    expect(calcolaFattureIntervento(['oda1'], [f(), f({ id: 'nc', tipo_documento: 'TD04', imponibile_totale: 10 })], [
      { fattura_id: 'f1', purchase_order_id: 'oda1', importo: 40 }, { fattura_id: 'f1', purchase_order_id: 'altro', importo: 60 },
    ])).toEqual({ totale: 30, contabilizzate: 2, daVerificare: 0 });
  });
  it('non attribuisce la fattura al solo ordine principale se ripartita altrove', () => {
    expect(calcolaFattureIntervento(['oda1'], [f()], [{ fattura_id: 'f1', purchase_order_id: 'altro', importo: 100 }])).toEqual({ totale: 0, contabilizzate: 0, daVerificare: 0 });
  });
  it('sottrae la nota collegata solo al costo quando la fattura originale è interamente dell’intervento', () => {
    const nota = f({ id: 'nc', purchase_order_id: null, tipo_documento: 'TD04', imponibile_totale: 15 });
    expect(calcolaFattureIntervento(['oda1'], [f(), nota, nota], [])).toEqual({ totale: 85, contabilizzate: 2, daVerificare: 0 });
  });
  it('non inventa la quota della nota se il costo riguarda più ordini', () => {
    const nota = f({ id: 'nc', purchase_order_id: null, tipo_documento: 'TD04', imponibile_totale: 15 });
    expect(calcolaFattureIntervento(['oda1'], [f(), nota], [{ fattura_id: 'f1', purchase_order_id: 'oda1', importo: 40 }, { fattura_id: 'f1', purchase_order_id: 'altro', importo: 60 }])).toEqual({ totale: 40, contabilizzate: 1, daVerificare: 1 });
  });
  it('lascia da verificare note senza imponibile o eccedenti la fattura', () => {
    const nota = f({ id: 'nc', purchase_order_id: null, tipo_documento: 'TD04', imponibile_totale: 101 });
    expect(calcolaFattureIntervento(['oda1'], [f(), nota], [])).toEqual({ totale: 100, contabilizzate: 1, daVerificare: 1 });
  });
  it('non somma quote duplicate o superiori all’imponibile', () => {
    const duplicate = [{ fattura_id: 'f1', purchase_order_id: 'oda1', importo: 50 }, { fattura_id: 'f1', purchase_order_id: 'oda1', importo: 50 }];
    expect(calcolaFattureIntervento(['oda1'], [f()], duplicate)).toEqual({ totale: 0, contabilizzate: 0, daVerificare: 1 });
    expect(calcolaFattureIntervento(['oda1'], [f()], [{ fattura_id: 'f1', purchase_order_id: 'oda1', importo: 101 }])).toEqual({ totale: 0, contabilizzate: 0, daVerificare: 1 });
  });
  it('non imputa una nota di credito quando le quote della fattura originale sono duplicate', () => {
    const nota = f({ id: 'nc', purchase_order_id: null, tipo_documento: 'TD04', imponibile_totale: 15 });
    const quote = [{ fattura_id: 'f1', purchase_order_id: 'oda1', importo: 50 }, { fattura_id: 'f1', purchase_order_id: 'oda1', importo: 50 }];
    expect(calcolaFattureIntervento(['oda1'], [f(), nota], quote)).toEqual({ totale: 0, contabilizzate: 0, daVerificare: 2 });
  });
});
it('attribuisce una nota parziale una sola volta quando la fattura appartiene interamente all’intervento', () => {
 const nota = f({ id: 'nc', purchase_order_id: null, tipo_documento: 'TD04', imponibile_totale: 15 });
 const storno = { id: 's1', nota_id: 'nc', fattura_id: 'f1', imponibile: 15 };
 expect(riconciliaStorniIntervento(['oda1'], [f(), nota], [], [storno, storno])).toEqual({ totale: 85, contabilizzate: 2, daVerificare: 0, storniDaVerificare: 0 });
});
it('non riduce il costo per una nota mancante, non contabilizzata o con storni superiori al suo imponibile', () => {
 const storno = { id: 's1', nota_id: 'nc', fattura_id: 'f1', imponibile: 15 };
 const nota = f({ id: 'nc', purchase_order_id: null, tipo_documento: 'TD04', imponibile_totale: 15 });
 for (const fatture of [[f()], [f(), { ...nota, stato: 'non_letta' }], [f(), { ...nota, imponibile_totale: 10 }], [f(), { ...nota, tipo_documento: 'TD01' }]]) {
  expect(riconciliaStorniIntervento(['oda1'], fatture, [], [storno])).toEqual({ totale: 100, contabilizzate: 1, daVerificare: 0, storniDaVerificare: 1 });
 }
});
it('verifica anche gli storni della stessa nota su altre fatture', () => {
 const nota = f({ id: 'nc', purchase_order_id: null, tipo_documento: 'TD04', imponibile_totale: 20 });
 const storno = { id: 's1', nota_id: 'nc', fattura_id: 'f1', imponibile: 15 };
 const altro = { id: 's2', nota_id: 'nc', fattura_id: 'altra', imponibile: 10 };
 expect(riconciliaStorniIntervento(['oda1'], [f(), nota], [], [storno], [storno, altro]).storniDaVerificare).toBe(1);
 expect(riconciliaStorniIntervento(['oda1'], [f(), nota], [], [storno], []).storniDaVerificare).toBe(1);
});
it('non inventa la ripartizione dello storno di una fattura condivisa', () => {
 const quote = [{ fattura_id: 'f1', purchase_order_id: 'oda1', importo: 40 }, { fattura_id: 'f1', purchase_order_id: 'altra', importo: 60 }];
 expect(riconciliaStorniIntervento(['oda1'], [f()], quote, [{ id: 's', nota_id: 'nc', fattura_id: 'f1', imponibile: 15 }])).toEqual({ totale: 40, contabilizzate: 1, daVerificare: 0, storniDaVerificare: 1 });
});
it('non attribuisce storni senza imponibile o oltre la fattura', () => {
 const storni = [{ id: 's1', nota_id: 'nc', fattura_id: 'f1', imponibile: 90 }, { id: 's2', nota_id: 'nc2', fattura_id: 'f1', imponibile: 20 }];
 expect(riconciliaStorniIntervento(['oda1'], [f()], [], storni)).toEqual({ totale: 100, contabilizzate: 1, daVerificare: 0, storniDaVerificare: 2 });
 expect(riconciliaStorniIntervento(['oda1'], [f()], [], [{ ...storni[0], imponibile: null }]).storniDaVerificare).toBe(1);
});
