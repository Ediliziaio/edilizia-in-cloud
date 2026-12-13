import { describe, expect, it, vi } from 'vitest';
import { creaGeneratoreComposizioneCosti, leggiComposizioneCosti } from '@/lib/preventivi/composizioneCostiSilvio';
import type { QuoteChatRequest, QuoteChatResult } from '../../../supabase/functions/_shared/quoteConversation';
import type { VoceAnalisi } from '@/lib/preventivi/analisiCosti';
const risultato = (): QuoteChatResult => ({ version: 1, turnId: 'turn', revision: 3, model: 'reale', simulated: false, references: [], turn: {
  version: 1, message: 'Composizione', title: '', questions: [], warnings: [], searches: [], proposals: [{ id: 'm', title: 'materiale: Collante', description: 'fonte inventata', unit: 'kg', quantity: 100, quantityBasis: 'inventata', referenceId: null, marketPrice: { low: 10, high: 20, basis: 'non verificata' } }],
} });
const voce = { id: 'voce1', descrizione: 'Posa pavimenti', prezzo: 500, costoUnitario: 100, quantita: 10, unita: 'mq' } as VoceAnalisi;
describe('composizione interna Silvio', () => {
  it('conserva solo nomi e categorie: nessun valore o fonte del modello diventa un costo', () => {
    const [r] = leggiComposizioneCosti(risultato());
    expect(r).toMatchObject({ nome: 'Collante', tipo: 'materiale', quantita: '', prezzo: '', unita: '', fattore: '1', base: 'totale', fonte: 'Proposta Silvio · da verificare' });
    expect(r.stima).toBeUndefined();
  });
  it.each(['voce vendita', 'materiale: <script>', 'materiale: '])('rifiuta titoli non riconoscibili %s', title => {
    const r = risultato(); r.turn.proposals[0].title = title;
    expect(() => leggiComposizioneCosti(r)).toThrow();
  });
  it('rifiuta duplicati, risposta vuota, troppi elementi e risposta simulata', () => {
    const r = risultato(); r.turn.proposals.push({ ...r.turn.proposals[0], id: 'dup' });
    expect(() => leggiComposizioneCosti(r)).toThrow();
    r.turn.proposals = []; expect(() => leggiComposizioneCosti(r)).toThrow();
    r.turn.proposals = Array.from({ length: 13 }, (_, i) => ({ ...risultato().turn.proposals[0], title: `materiale: ${i}` }));
    expect(() => leggiComposizioneCosti(r)).toThrow();
    r.simulated = true; expect(() => leggiComposizioneCosti(r)).toThrow();
  });
  it('usa il trasporto reale corrente senza esporre prezzi, quantità o costi della voce', async () => {
    const transport = vi.fn(async (request: QuoteChatRequest) => ({ ...risultato(), turnId: request.turnId, revision: request.revision }));
    const genera = creaGeneratoreComposizioneCosti({ transport, companyId: 'azienda', sessionId: 'sessione', revision: 4 });
    expect(await genera(voce, new AbortController().signal)).toHaveLength(1);
    const request = transport.mock.calls[0][0];
    expect(request).toMatchObject({ companyId: 'azienda', sessionId: 'sessione', revision: 4, lines: [], sourceId: null });
    expect(JSON.stringify(request.messages)).not.toContain('500');
    expect(JSON.stringify(request)).not.toContain('costoUnitario');
    expect(request.messages[0].text).toContain('2-6 risorse pertinenti');
    expect(request.messages[0].text).toContain('Distingui la sola posa dalla fornitura e posa');
    expect(request.messages[0].text).toContain('non aggiungere demolizioni');
  });
  it('rifiuta risposte di altro turno e operazioni annullate senza retry', async () => {
    const transport = vi.fn(async () => risultato());
    const genera = creaGeneratoreComposizioneCosti({ transport, companyId: 'azienda', sessionId: 'sessione', revision: 4 });
    await expect(genera(voce, new AbortController().signal)).rejects.toThrow('corrente');
    const ctrl = new AbortController(); ctrl.abort();
    await expect(genera(voce, ctrl.signal)).rejects.toThrow();
    expect(transport).toHaveBeenCalledTimes(1);
  });
});
