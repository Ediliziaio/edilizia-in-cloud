import { describe, expect, it } from 'vitest';
import { incassiConFatture } from '@/lib/orders/incassiConFatture';
import { vociIncassi } from '@/lib/orders/elencoIncassi';
import type { Installment } from '@/lib/orderUtils';
import type { FatturaCommessa } from '@/lib/orders/fattureCommessa';

const rata = (overrides: Partial<Installment> = {}): Installment => ({
  id: 'r1', position: 0, label: 'Certificato', type: 'deposit', amount: 1000,
  is_paid: true, invoice_id: 'f1', ...overrides,
});
const fattura = (overrides: Partial<FatturaCommessa> = {}): FatturaCommessa => ({
  id: 'f1', origine: 'importata', numero: '1', data_emissione: '2026-01-01',
  tipo: 'fattura', stato: 'pagata', totale_documento: 1000, totale_da_pagare: 1000,
  importo_pagato: 1000, importo_associato: null, ...overrides,
});
const calcola = (installments: Installment[], documents: FatturaCommessa[], totalAmount = 1000) =>
  incassiConFatture({ installments, totalAmount, vatRate: 0, paymentType: 'standard', financingCost: 0 }, documents);

describe('incassi dei certificati e fatture importate: una sola fonte', () => {
  it('non somma la rata pagata alla sua fattura importata', () => {
    expect(calcola([rata()], [fattura()])).toMatchObject({ incassatoLordo: 1000, daIncassareLordo: 0 });
    const righe = vociIncassi([rata()], [fattura()]);
    expect(righe).toHaveLength(1);
    expect(righe[0].documento?.origine).toBe('importata');
  });

  it.each([0, 250, 1000])('usa il pagamento effettivo %s anche se la rata è segnata pagata', pagato => {
    const doc = fattura({ importo_pagato: pagato });
    expect(calcola([rata()], [doc])).toMatchObject({ incassatoLordo: pagato, daIncassareLordo: 1000 - pagato });
    expect(vociIncassi([rata()], [doc])[0].rata?.is_paid).toBe(pagato === 1000);
  });

  it('conta una sola fattura anche se più certificati la richiamano', () => {
    const rate = [rata({ amount: 400 }), rata({ id: 'r2', position: 1, amount: 600 })];
    expect(calcola(rate, [fattura({ importo_pagato: 700 })])).toMatchObject({ incassatoLordo: 700, daIncassareLordo: 300 });
    expect(vociIncassi(rate, [fattura()]).filter(r => r.documento)).toHaveLength(1);
  });

  it('distingue native e importate con lo stesso UUID', () => {
    const nativa = fattura({ origine: 'nativa', importo_pagato: 300 });
    const importata = fattura({ importo_pagato: 200 });
    const rate = [rata(), rata({ id: 'r2', position: 1, invoice_id: null, documento_fiscale_id: 'f1', fattura: { id: 'f1', numero: '1', stato: 'pagata', importo_pagato: 300 } })];
    expect(calcola(rate, [nativa, importata], 2000)).toMatchObject({ incassatoLordo: 500, daIncassareLordo: 1500 });
    expect(vociIncassi(rate, [nativa, importata]).map(v => v.documento?.origine)).toEqual(['importata', 'nativa']);
  });

  it('conserva gli incassi storici senza collegamento e le fatture extra', () => {
    const rate = [rata({ amount: 100, invoice_id: null }), rata({ id: 'r2', position: 1 })];
    const docs = [fattura(), fattura({ id: 'extra', importo_pagato: 50 })];
    expect(calcola(rate, docs, 2000)).toMatchObject({ incassatoLordo: 1150, daIncassareLordo: 950 });
  });

  it('non considera incassata una fattura interamente stornata', () => {
    expect(calcola([rata()], [fattura({ stornato: 1000 })])).toMatchObject({ incassatoLordo: 0, daIncassareLordo: 1000 });
  });

  it('sottrae il saldo storico con lo stesso totale pattuito a IVA mista', () => {
    expect(incassiConFatture({ installments: [rata({ type: 'balance', amount: 1160 })],
      totalAmount: 1000, vatRate: 22, totalePattuitoLordo: 1160,
      paymentType: 'standard', financingCost: 0 },
    [fattura({ totale_documento: 1160, totale_da_pagare: 1160, importo_pagato: 500 })]))
      .toMatchObject({ incassatoLordo: 500, daIncassareLordo: 660 });
  });

  it('riconosce una fattura importata consolidata nella sua copia nativa', () => {
    const doc = fattura({ id: 'nativa', origine: 'nativa', copie_importate: [fattura()], importo_pagato: 400 });
    expect(calcola([rata()], [doc])).toMatchObject({ incassatoLordo: 400, daIncassareLordo: 600 });
    expect(vociIncassi([rata()], [doc])).toHaveLength(1);
  });

  it('riproduce il piano con anticipazione, dodici certificati e residuo lavori', () => {
    const amounts = [420000, 85788.36, 142336.79, 90720.23, 160579.82, 160148.65, 265144.27, 237284.14, 200523.46, 175002.17, 140882.78, 60288.12, 120471.08];
    const rate = amounts.map((amount, i) => rata({ id: `r${i}`, position: i, amount, invoice_id: `f${i}`, is_paid: i < 12 }));
    rate.push(rata({ id: 'saldo', position: 13, type: 'balance', amount: 2089917.11, is_paid: false, invoice_id: null }));
    const docs = amounts.map((amount, i) => fattura({ id: `f${i}`, totale_documento: amount, totale_da_pagare: amount, importo_pagato: i < 12 ? amount : 0 }));
    expect(calcola(rate, docs, 4349086.98)).toMatchObject({ incassatoLordo: 2138698.79, daIncassareLordo: 2210388.19 });
    expect(vociIncassi(rate, docs)).toHaveLength(14);
  });
});
