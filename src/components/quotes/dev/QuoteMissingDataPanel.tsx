import { useState } from 'react';
import type { ChatDocument } from '@/lib/preventivi/quoteChatDocument';
import { applyQuoteMissingAnswer, quoteMissingData, quoteMissingFieldLabel, type QuoteMissingDatum } from '@/lib/preventivi/quoteMissingData';
export function QuoteMissingDataPanel({ document, native = false, disabled, skipped, onSkip, onApply, onClose }: { document: ChatDocument; native?: boolean; disabled: boolean; skipped: string[]; onSkip: (target: QuoteMissingDatum) => void; onApply: (next: ChatDocument, notice: string) => void; onClose: () => void }) {
  const missing = quoteMissingData(document, native);
  const targets = missing.filter(item => !item.deferred && !skipped.includes(item.key));
  const [selected, setSelected] = useState<QuoteMissingDatum | null>(null);
  const target = selected && targets.find(item => item.key === selected.key) || targets[0];
  const [answer, setAnswer] = useState('');
  const [error, setError] = useState('');
  const stale = !!selected && selected.revision !== document.revision;
  return <section className="rounded-lg border bg-white p-3 text-sm" aria-label="Completa i dati mancanti">
    <div className="flex items-center justify-between gap-2"><strong>Da completare · {new Set(missing.map(item => item.lineId)).size} {new Set(missing.map(item => item.lineId)).size === 1 ? 'voce' : 'voci'} · {missing.length} {missing.length === 1 ? 'dato' : 'dati'}</strong><button type="button" onClick={onClose}>Chiudi</button></div>
    {!target ? <p className="mt-2 text-muted-foreground">{missing.length ? 'I dati rimanenti sono rinviati. Puoi completarli direttamente nelle voci quando li conosci.' : 'Quantità, unità, specifiche e prezzi disponibili sono completi.'}</p> : <form className="mt-2 space-y-2" onSubmit={event => { event.preventDefault(); try { if (stale) throw new Error('Il computo è cambiato. Riseleziona il dato da completare.'); const next = applyQuoteMissingAnswer(document, selected ?? target, answer, native); onApply(next, `Voce ${target.row}, ${target.title}: ${quoteMissingFieldLabel[target.field]}: ${answer.trim()}.`); setSelected(null); setAnswer(''); setError(''); } catch (e) { setError((e as Error).message); } }}>
      <label className="block" htmlFor="quote-missing-answer">{target.question}</label>
      <div className="flex flex-wrap gap-2"><input id="quote-missing-answer" className="min-w-0 flex-1 rounded border px-2 py-1" value={answer} disabled={disabled || stale} inputMode={target.field === 'quantity' || target.field === 'price' ? 'decimal' : 'text'} onFocus={() => setSelected(target)} onChange={event => { setSelected(target); setAnswer(event.target.value); }} /><button type="submit" disabled={disabled || stale || !answer.trim()}>Conferma dato</button><button type="button" disabled={disabled} onClick={() => { onSkip(target); setSelected(null); setAnswer(''); setError(''); }}>Non lo so ancora</button></div>
      {stale && <button type="button" onClick={() => { setSelected(null); setAnswer(''); setError(''); }}>Riparti dai dati attuali</button>}
      {error && <p role="alert">{error}</p>}
      <details><summary>Altri dati · {Math.max(0, targets.length - 1)}</summary>{targets.filter(item => item.key !== target.key).map(item => <button className="block text-left py-1" type="button" disabled={disabled} key={item.key} onClick={() => { setSelected(item); setAnswer(''); setError(''); }}>{item.question}</button>)}</details>
    </form>}
  </section>;
}
