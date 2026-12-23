import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { applyQuoteMissingAnswer, deferQuoteMissingDatum, quoteMissingData, quoteMissingEvidence } from '@/lib/preventivi/quoteMissingData';
import { QuoteMissingDataPanel } from '@/components/quotes/dev/QuoteMissingDataPanel';
import { localSnapshot } from './localPlanFixtures';
afterEach(cleanup);
function document() { const doc = structuredClone(localSnapshot().document); doc.lines = [{ ...doc.lines[0], unit: 'mq', quantity: null, price: null, description: 'Demolizione pavimento', estimate: undefined, pricing: undefined }]; return doc; }
it('conta dati ignoti senza chiedere specifiche per una demolizione o quantità zero', () => {
 const doc = document(); expect(quoteMissingData(doc).map(item => item.field)).toEqual(['quantity', 'price']);
 doc.lines[0].quantity = 0; doc.lines[0].price = 0; expect(quoteMissingData(doc)).toEqual([]);
});
it('applica quantità dichiarata senza inventare prezzo e rifiuta una revisione tardiva', () => {
 const doc = document(), target = quoteMissingData(doc)[0]; const next = applyQuoteMissingAnswer(doc, target, '6,25');
 expect(next.lines[0].quantity).toBe(6.25); expect(next.lines[0].price).toBeNull(); expect(doc.lines[0].quantity).toBeNull();
 expect(() => applyQuoteMissingAnswer(next, target, '9')).toThrow('cambiato');
});
it('una stima resta da confermare e i dati rinviati entrano nelle evidenze', () => {
 const doc = document(); doc.lines[0].quantity = 6; doc.lines[0].price = 20; doc.lines[0].pricing = { origin: 'ai-estimate', basis: 'Ipotesi' };
 expect(quoteMissingData(doc).map(item => item.field)).toEqual(['price']);
 const evidence = quoteMissingEvidence(doc, [quoteMissingData(doc)[0].key]); expect(evidence).toContain('"quantity":6'); expect(evidence).toContain('nessuna domanda obbligatoria');
});
it('non accetta input ambiguo o zero come prezzo normale', () => {
 const doc = document(), targets = quoteMissingData(doc); expect(() => applyQuoteMissingAnswer(doc, targets[0], 'circa 6')).toThrow(); expect(() => applyQuoteMissingAnswer(doc, targets[1], '0')).toThrow('omaggio');
});
it('salta senza cambiare il documento e mostra una sola domanda', () => {
 const doc = document(), onApply = vi.fn(), onSkip = vi.fn(); render(<QuoteMissingDataPanel document={doc} disabled={false} skipped={[]} onApply={onApply} onSkip={onSkip} onClose={vi.fn()} />);
 expect(screen.getByLabelText(/Quanti m²\?/)).toBeTruthy(); fireEvent.click(screen.getByRole('button', { name: 'Salta' })); expect(onSkip).toHaveBeenCalledOnce(); expect(onApply).not.toHaveBeenCalled(); expect(doc.lines[0].quantity).toBeNull();
});
it('un modulo aperto rifiuta una modifica dopo il cambio del computo', () => {
 const doc = document(), onApply = vi.fn(); const props = { disabled: false, skipped: [] as string[], onApply, onSkip: vi.fn(), onClose: vi.fn() }; const { rerender } = render(<QuoteMissingDataPanel {...props} document={doc} />);
 fireEvent.change(screen.getByLabelText(/Quanti m²\?/), { target: { value: '6' } }); rerender(<QuoteMissingDataPanel {...props} document={{ ...doc, revision: doc.revision + 1 }} />); expect(screen.getByRole('button', { name: 'Conferma' }).hasAttribute('disabled')).toBe(true); expect(onApply).not.toHaveBeenCalled();
});

it('unità non supportata richiede verifica e un motivo tecnico non rinvia una domanda', () => {
 const doc = document(); doc.lines[0].unit = '%';
 expect(quoteMissingData(doc, true)[0].field).toBe('unit');
 expect(quoteMissingData(doc, true)[1].question).not.toContain('in %');
 doc.lines[0].progressione_dati = { version: 1, quantita: { stato: 'da_definire', motivo: 'Unità modificata: quantità da verificare.' }, materiale: { stato: 'da_definire' }, vendita: { stato: 'da_definire' }, trattamento: 'normale', partecipazione: 'inclusa', alternativaSelezionata: false, basePrezzo: 'misura' };
 expect(quoteMissingData(doc, true)[1].deferred).toBe(false);
});

it('il rinvio sopravvive al roundtrip e non cambia i valori', () => {
 const doc = document(), target = quoteMissingData(doc)[0]; const next = JSON.parse(JSON.stringify(deferQuoteMissingDatum(doc, target)));
 expect(next.lines[0].quantity).toBeNull(); expect(next.lines[0].price).toBeNull(); expect(quoteMissingData(next)[0].deferred).toBe(true);
 expect(quoteMissingEvidence(next)).not.toContain('Qual è la quantità');
});

it('mantiene distinti i rinvii di unità e specifica anche dopo aver completato l’unità', () => {
 const doc = document(); doc.lines[0].unit = ''; doc.lines[0].description = 'Materiale da definire';
 const unit = quoteMissingData(doc, true).find(item => item.field === 'unit')!;
 const first = deferQuoteMissingDatum(doc, unit);
 const specification = quoteMissingData(first, true).find(item => item.field === 'specification')!;
 expect(specification.deferred).toBe(false);
 const saved = JSON.parse(JSON.stringify(deferQuoteMissingDatum(first, specification))) as typeof doc;
 expect(quoteMissingData(saved, true).filter(item => item.field === 'unit' || item.field === 'specification').every(item => item.deferred)).toBe(true);
 const next = applyQuoteMissingAnswer(saved, quoteMissingData(saved, true).find(item => item.field === 'unit')!, 'mq', true);
 expect(quoteMissingData(next, true).find(item => item.field === 'specification')?.deferred).toBe(true);
 expect(quoteMissingData(next, true).some(item => item.field === 'unit')).toBe(false);
});

it('scrive la conferma in italiano senza nomi interni dei campi', () => {
 const doc = document(), apply = vi.fn(); render(<QuoteMissingDataPanel document={doc} disabled={false} skipped={[]} onApply={apply} onSkip={vi.fn()} onClose={vi.fn()} />);
 fireEvent.change(screen.getByLabelText(/Quanti m²\?/),{target:{value:'8'}}); fireEvent.click(screen.getByRole('button',{name:'Conferma'}));
 expect(apply.mock.calls[0][1]).toContain('quantità: 8'); expect(apply.mock.calls[0][1]).not.toContain('quantity');
});
it('fa domande corte: prima i dati che mancano, poi i prezzi da confermare, col punto a cui sei', () => {
 const doc = document(), base = doc.lines[0], stima = { origin: 'ai-estimate' as const, basis: 'dal prezzario' };
 doc.lines = [{ ...base, id: 'a', title: 'PAR 01 · parete', quantity: 5, price: 52, pricing: stima }, { ...base, id: 'b', title: 'PAR 20 · controparete anti-rx con piombo', price: 60, pricing: stima }, { ...base, id: 'c', title: 'PAR 24 · parete vetrata', quantity: 2 }];
 const props = { disabled: false, skipped: [] as string[], onApply: vi.fn(), onSkip: vi.fn(), onClose: vi.fn() };
 const { rerender } = render(<QuoteMissingDataPanel {...props} document={doc} />);
 expect(screen.getByText('PAR 20 · Quanti m²?')).toBeTruthy(); expect(screen.getByText('1 di 2')).toBeTruthy(); expect(screen.queryByText(/Qual è la quantità/)).toBeNull();
 fireEvent.change(screen.getByLabelText(/PAR 20/), { target: { value: '12,5' } }); fireEvent.click(screen.getByRole('button', { name: 'Conferma' }));
 expect(props.onApply.mock.calls[0][1]).toBe('Voce 2, PAR 20: quantità: 12,5.');
 rerender(<QuoteMissingDataPanel {...props} document={props.onApply.mock.calls[0][0]} />);
 expect(screen.getByText('PAR 24 · Che prezzo?')).toBeTruthy(); expect(screen.getByText('2 di 2')).toBeTruthy();
});
