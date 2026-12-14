import { describe, expect, it } from 'vitest';
import { prezziPerImport, riepilogoPrezzi } from '@/lib/catalogo/prezziImport';
describe('Prezzi importati senza confondere acquisto e vendita', () => {
  const riga = { name:'Collante', cost:39.935, base_price:60, list_price:65, costo_orario:25, prezzo_orario:40, vat_rate:22 };
  it('mantiene i costi e omette ogni prezzo di vendita senza azzerarlo', () => {
    expect(prezziPerImport(riga,false)).toEqual({...riga,base_price:null,list_price:null,prezzo_orario:null});
    expect(riga.base_price).toBe(60);
  });
  it('importa la vendita solo con scelta esplicita, senza calcolarla dal costo', () => {
    expect(prezziPerImport(riga,true)).toEqual(riga);
    expect(prezziPerImport({cost:100},true)).not.toHaveProperty('list_price');
  });
  it('preserva un costo zero senza convertirlo in valore assente', () => {
    expect(prezziPerImport({cost:0},false).cost).toBe(0);
  });
});

describe('Riepilogo prima della conferma', () => {
  const r = (normalized: Record<string, unknown>) => ({ raw: {}, normalized, errors: [] as string[] });
  it('conta il listino di vendita copiato nel costo e i nomi ripetuti', () => {
    const esito = riepilogoPrezzi([
      r({ name: 'Terra di coltura', cost: 30, list_price: 30 }),
      r({ name: 'TERRA DI COLTURA', cost: 27, base_price: 27 }),
      r({ name: 'Sabbia', cost: 0, list_price: 0 }),
    ]);
    expect(esito).toMatchObject({ conCosto: 3, conVendita: 3, costoUgualeVendita: 2, nomiDoppi: ['terra di coltura'], ambigue: [] });
  });
});
