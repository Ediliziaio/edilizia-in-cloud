import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { usePermissions } from '@/hooks/usePermissions';
import type { ChatDocument } from '@/lib/preventivi/quoteChatDocument';
import { listQuoteHistory, readQuoteHistoryDocument, reuseQuoteHistoryLines, type HistoryQuote, type HistoryDocument } from '@/lib/preventivi/quoteHistoryReuse';

export function QuoteHistoryReuse({ companyId, excludeDraftId, document, disabled, onApply, onClose }: {
  companyId: string; excludeDraftId?: string; document: ChatDocument; disabled?: boolean;
  onApply: (next: ChatDocument, notice: string) => void; onClose: () => void;
}) {
  const { effectiveCompany, user } = useAuth(); const permissions = usePermissions();
  const allowed = !!user?.id && effectiveCompany?.id === companyId && !permissions.isLoading && permissions.canViewPreventivi && permissions.canEditPreventivi && !permissions.solaLettura;
  const [documents, setDocuments] = useState<HistoryQuote[]>([]); const [source, setSource] = useState<HistoryDocument | null>(null);
  const [selected, setSelected] = useState<string[]>([]); const [query, setQuery] = useState(''); const [reusePrices, setReusePrices] = useState(false);
  const [loading, setLoading] = useState(false); const [error, setError] = useState(''); const [warnings, setWarnings] = useState<string[]>([]); const [retry, setRetry] = useState(0);
  const [loadedSnapshot, setLoadedSnapshot] = useState('');
  const request = useRef<AbortController | null>(null); const generation = useRef(0);
  const snapshot = `${companyId}:${user?.id}:${document.revision}:${document.lines.map(l => l.id).join(',')}`;
  useEffect(() => {
    const controller = new AbortController(); request.current?.abort(); generation.current++;
    void Promise.resolve().then(async () => {
      if (controller.signal.aborted) return;
      setLoadedSnapshot(snapshot); setSource(null); setSelected([]); setReusePrices(false); setDocuments([]); setError(''); setWarnings([]);
      if (!allowed) { setLoading(false); return; }
      setLoading(true);
      try { const result = await listQuoteHistory(supabase, companyId, excludeDraftId, controller.signal); if (!controller.signal.aborted) { setDocuments(result.documents); setWarnings(result.warnings); } }
      catch { if (!controller.signal.aborted) setError('Storico non disponibile. Riprova.'); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    });
    return () => { controller.abort(); request.current?.abort(); };
  }, [companyId, excludeDraftId, allowed, user?.id, snapshot, retry]);
  const choose = async (quote: HistoryQuote) => {
    request.current?.abort(); const controller = new AbortController(); request.current = controller; const turn = ++generation.current;
    setSource(null); setSelected([]); setReusePrices(false); setError(''); setLoading(true);
    try { const result = await readQuoteHistoryDocument(supabase, companyId, quote, controller.signal); if (!controller.signal.aborted && turn === generation.current) setSource(result); }
    catch { if (!controller.signal.aborted) setError('Non riesco a leggere questo preventivo. Riprova o scegli un altro documento.'); }
    finally { if (!controller.signal.aborted && turn === generation.current) setLoading(false); }
  };
  const ready = loadedSnapshot === snapshot;
  const locked = !allowed || !ready || disabled || loading;
  const visible = documents.filter(d => `${d.title} ${d.status}`.toLocaleLowerCase('it').includes(query.toLocaleLowerCase('it')));
  return <section className="rounded-lg border p-3 space-y-2" aria-label="Riutilizza vecchi preventivi">
    <div className="flex items-center justify-between gap-2"><strong>Riparti da un preventivo</strong><button type="button" onClick={onClose}>Chiudi</button></div>
    <p className="text-xs text-muted-foreground">Riprendi le lavorazioni e definisci le nuove quantità. Il preventivo originale resta invariato.</p>
    {!allowed && <p role="status">Storico disponibile con i permessi di lettura e modifica dei preventivi dell’azienda corrente.</p>}
    {allowed && <>
      <input className="w-full rounded border px-2 py-1" aria-label="Cerca nei vecchi preventivi" placeholder="Cerca un preventivo…" value={query} disabled={loading} onChange={e => setQuery(e.target.value)} />
      {warnings.map(w => <p key={w} className="text-xs" role="status">{w}</p>)}
      {error && <p role="alert">{error} <button type="button" onClick={() => setRetry(n => n + 1)}>Riprova</button></p>}
      {loading && <p role="status">Carico lo storico…</p>}
      <div className="max-h-36 overflow-auto space-y-1">{visible.map(q => <button className="block w-full text-left rounded border px-2 py-1" key={q.key} disabled={locked} aria-pressed={source?.key === q.key} onClick={() => void choose(q)}><strong>{q.title}</strong><small className="block">{q.status} · {q.date ? new Date(q.date).toLocaleDateString('it-IT') : 'Data prezzo non disponibile'}</small></button>)}</div>
      {!documents.length && !loading && !error && <p role="status">Nessun preventivo precedente disponibile.</p>}
      {source && ready && <>
        <strong>{source.title}</strong>
        {source.warnings.map(w => <p className="text-xs" key={w}>{w}</p>)}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={reusePrices} disabled={locked} onChange={e => setReusePrices(e.target.checked)} />Riusa prezzi come riferimento</label>
        <p className="text-xs text-muted-foreground">Prezzi storici da verificare, al netto degli eventuali sconti di riga originari. Nessuna quantità o costo viene copiato.</p>
        <div className="max-h-48 overflow-auto divide-y">{source.rows.map(row => <label key={row.id} className="flex gap-2 py-2 text-sm"><input type="checkbox" disabled={locked} checked={selected.includes(row.id)} onChange={e => setSelected(old => e.target.checked ? [...old, row.id] : old.filter(id => id !== row.id))} /><span>{row.title}<small className="block text-muted-foreground">{row.unit} · quantità da definire · {reusePrices && row.price != null ? `${row.price.toLocaleString('it-IT', { style: 'currency', currency: 'EUR' })} / ${row.unit} da verificare` : 'prezzo da definire'}</small></span></label>)}</div>
        {!source.rows.length && <p>Nessuna lavorazione riutilizzabile in questo documento.</p>}
        <button type="button" className="rounded bg-primary text-primary-foreground px-3 py-2" disabled={locked || !selected.length} onClick={() => { if (locked) return; const result = reuseQuoteHistoryLines(document, source, selected, reusePrices); onApply(result.document, result.notice); }}>Usa lavorazioni ({selected.length})</button>
      </>}
    </>}
  </section>;
}
