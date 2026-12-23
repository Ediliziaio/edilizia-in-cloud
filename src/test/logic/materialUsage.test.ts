import { describe, it, expect } from 'vitest';
import { materialUsage, type MaterialMovement } from '@/lib/orders/materialUsage';
const move = (id: string, quantity: number, movement_type = 'scarico', unit_cost: number | null = 10): MaterialMovement => ({ id, stock_item_id: 'cement', quantity, movement_type, unit_cost });
const report = (stato = 'approvato', extra = {}) => ({ id: 'report', stato, materiali_usati: [{ stock_item_id: 'cement', quantita: 7, unita: 'sacchi', ...extra }] });
const names = { cement: 'Cemento 25 kg' };
describe('physical material usage', () => {
  it('does not mistake a warehouse withdrawal for consumption', () => {
    expect(materialUsage([move('out', 10)], [], names).rows[0]).toMatchObject({ delivered: 10, used: 0, remaining: 10 });
  });
  it('balances delivered, approved usage and return without adding procurement costs', () => {
    expect(materialUsage([move('out', 10), move('return', 3, 'carico')], [report()], names).rows[0])
      .toMatchObject({ used: 7, returned: 3, remaining: 0, estimatedUsedValue: 70, review: false });
  });
  it('deduplicates rows and ignores unapproved reports', () => {
    const out = move('out', 10); const r = report();
    expect(materialUsage([out, out], [r, r, { ...report('inviato'), id: 'pending' }], names).rows[0].used).toBe(7);
  });
  it('flags over-consumption rather than hiding a negative balance', () => {
    expect(materialUsage([move('out', 5)], [report()], names).rows[0]).toMatchObject({ remaining: -2, review: true, estimatedUsedValue: null });
  });
  it('does not guess SKU identities by name', () => {
    const result = materialUsage([], [{ id: 'r', stato: 'approvato', materiali_usati: [{ nome: 'Cemento', quantita: 5 }] }], names);
    expect(result).toEqual({ rows: [], unlinked: 1 });
  });
  it('uses delivery cost snapshots, not current stock prices', () => {
    expect(materialUsage([move('a', 5, 'scarico', 8), move('b', 5, 'scarico', 12)], [report()], names).rows[0].estimatedUsedValue).toBe(70);
  });
  it('does not invent costs when a snapshot is missing', () => {
    expect(materialUsage([move('out', 10, 'scarico', null)], [report()], names).rows[0].estimatedUsedValue).toBeNull();
  });
  it('flags mixed units, invalid quantities and absent stock identities', () => {
    expect(materialUsage([move('out', 10), move('bad', -1)], [report(), { ...report('approvato', { unita: 'kg', quantita: 1 }), id: 'r2' }], names).rows[0].review).toBe(true);
    expect(materialUsage([move('out', 10)], [], {}).rows[0].review).toBe(true);
  });
  it('conta anche i rapportini scritti dall\'ufficio, che portano solo l\'articolo della commessa', () => {
    const r = { id: 'uff', stato: 'approvato', materiali_usati: [{ nome: 'Cemento', quantita: 4, order_item_id: 'riga' }] };
    expect(materialUsage([], [r], names).unlinked).toBe(1);
    const con = materialUsage([], [r], { ...names, s1: 'Cemento' }, { riga: 's1' });
    expect(con.unlinked).toBe(0);
    expect(con.rows[0]).toMatchObject({ id: 's1', used: 4 });
  });

  describe('merce arrivata dal fornitore in cantiere, senza passare dal magazzino', () => {
    const articoli = { gres: { name: 'Gres 60×60', unit: 'mq' } };
    const riga = { id: 'po', order_item_id: 'gres', stock_item_id: 'cement', quantity: 50, line_total: 1000 };
    const bolla = (id: string, quantita: number, extra = {}) =>
      ({ id, tipo: 'ingresso', quantita, unita_misura: 'mq', order_item_id: 'gres', purchase_order_item_id: 'po', ...extra });

    it('si somma ai prelievi della stessa merce: una voce sola, 40 dal fornitore e 10 dal magazzino', () => {
      const { rows } = materialUsage([move('out', 10, 'scarico', 20)], [], names, {}, { dirette: [bolla('b', 40)], righeOrdini: [riga], articoli, unita: { cement: 'mq' } });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ id: 'cement', unit: 'mq', delivered: 50, remaining: 50, review: false });
    });
    it('compare anche se quell\'articolo in magazzino non c\'è mai stato', () => {
      const r = { id: 'uff', stato: 'approvato', materiali_usati: [{ quantita: 15, order_item_id: 'gres', unita: 'mq' }] };
      const { rows, unlinked } = materialUsage([], [r], {}, {}, { dirette: [bolla('b', 40)], righeOrdini: [{ ...riga, stock_item_id: null }], articoli });
      expect(unlinked).toBe(0);
      expect(rows).toEqual([expect.objectContaining({ name: 'Gres 60×60', unit: 'mq', delivered: 40, used: 15, remaining: 25, estimatedUsedValue: 300, review: false })]);
    });
    it('quello reso al fornitore non è più in cantiere; una bolla senza articolo tiene il nome scritto sulla bolla', () => {
      const { rows } = materialUsage([], [], {}, {}, { articoli, dirette: [bolla('b', 40), bolla('r', 5, { tipo: 'reso' }),
        bolla('x', 3, { order_item_id: null, purchase_order_item_id: null, descrizione: 'Pedana', unita_misura: 'pz' })] });
      expect(rows.map(r => [r.name, r.delivered, r.unit])).toEqual([['Gres 60×60', 35, 'mq'], ['Pedana', 3, 'pz']]);
    });
    it('scatole e metri non si sommano in silenzio', () => {
      const { rows } = materialUsage([move('out', 10)], [], names, {}, { dirette: [bolla('b', 4, { unita_misura: 'scatole' })], righeOrdini: [riga], articoli, unita: { cement: 'mq' } });
      expect(rows[0]).toMatchObject({ review: true, estimatedUsedValue: null });
    });
  });
});
