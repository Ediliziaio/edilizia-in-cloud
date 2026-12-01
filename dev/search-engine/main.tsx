import React, { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import { InvoiceSearchDialog, InvoiceSearchField, InvoiceSearchInline } from '@/components/fatturazione/InvoiceSearchDialog';
import { CampoRicercaRicevute } from '@/components/fatturazione/CampoRicercaRicevute';
import { Button } from '@/components/ui/button';
import '@/index.css';

const queryClient = new QueryClient();
export function Lab() {
  const [direction, setDirection] = useState<'ricevute' | 'emesse'>('ricevute');
  const [open, setOpen] = useState(false);
  const [barQuery, setBarQuery] = useState('');
  const [barYear, setBarYear] = useState('2026');
  const [barSimple, setBarSimple] = useState(false);
  const [selected, setSelected] = useState('');
  const [record, setRecord] = useState<{ source: string; document: Record<string, unknown>; lines: Record<string, unknown>[]; extractedText?: string | null } | null>(null);
  const [openingError, setOpeningError] = useState('');
  const [opening, setOpening] = useState(false);
  const reading = useRef<AbortController | null>(null);
  const openLocalDocument = async (source: string, id: string, label: string) => {
    reading.current?.abort();
    const controller = new AbortController(); reading.current = controller;
    setOpen(false); setRecord(null); setOpeningError(''); setSelected(label); setOpening(true);
    try {
      const response = await fetch('/__search-engine/rpc', { method: 'POST', signal: controller.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
        name: 'local_search_document', args: { p_company_id: 'd2000000-0000-4000-a000-000000000002', p_source: source, p_id: id },
      }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? 'Documento locale non disponibile.');
      if (!controller.signal.aborted) setRecord(data);
    } catch (error) { if (!controller.signal.aborted) setOpeningError(error instanceof Error ? error.message : 'Errore nella lettura locale.'); }
    finally { if (reading.current === controller) setOpening(false); }
  };
  return <main className="mx-auto max-w-4xl space-y-6 p-5 sm:p-10">
    <p className="text-sm font-medium text-orange-700">Edilizia in Cloud · laboratorio locale</p>
    <h1 className="text-3xl font-semibold tracking-tight">Trova ciò che ricordi della fattura</h1>
    <p className="text-muted-foreground">Prova del motore PostgreSQL su una copia locale di un campione di Demo Azienda 2. Nessuna modifica al gestionale online.</p>
    <section aria-label="Barra di ricerca delle fatture ricevute" className="space-y-4 rounded-lg border p-4">
      <h2 className="font-medium">Barra dell’elenco fatture ricevute</h2>
      <p className="text-sm text-muted-foreground">Lo stesso campo usato nella pagina delle fatture: digita qui per cercare direttamente nei contenuti, senza aprire una finestra.</p>
      <div className="flex flex-wrap items-center gap-2">
        <InvoiceSearchField className="w-80 max-lg:w-64 max-sm:w-full" initialQuery={barQuery} direction="ricevute" onSimpleSearchQuery={value => { setBarSimple(true); setBarQuery(value); }} onOpenDocument={result => { void openLocalDocument(result.source, result.id, result.numero ?? result.id); }}>
          <CampoRicercaRicevute valore={barQuery} onCambia={setBarQuery} />
        </InvoiceSearchField>
        <label className="text-sm">Anno <select aria-label="Anno dell’elenco" value={barYear} onChange={event => setBarYear(event.target.value)} className="rounded border p-2"><option value="2026">2026</option><option value="2025">2025</option><option value="all">Tutti gli anni</option></select></label>
      </div>
      {barSimple ? <p role="status">Ricerca semplice dell’elenco selezionata. <button onClick={() => setBarSimple(false)}>Riprova ricerca completa</button></p> : barQuery.trim() ? <InvoiceSearchInline query={barQuery} onQueryChange={setBarQuery} direction="ricevute" contextQuery={barYear === 'all' ? '' : `anno:${barYear}`} scopeDescription={`Ricerca nei contenuti: ${barYear === 'all' ? 'tutti gli anni' : barYear}. Gli altri filtri dell’elenco non vengono applicati.`}
        onOpenDocument={result => { void openLocalDocument(result.source, result.id, result.numero ?? result.id); }} onOpenOrigin={origin => { void openLocalDocument(origin.kind === 'ddt' && origin.url?.startsWith('/azienda/documenti/') ? 'native' : origin.kind, origin.id, origin.label); }} onUnavailable={() => setBarSimple(true)} /> : <p className="text-sm text-muted-foreground">Scrivi nella barra per avviare la ricerca completa.</p>}
    </section>
    <div className="flex flex-wrap gap-3">
      <Button onClick={() => { setDirection('ricevute'); setOpen(true); }}>Cerca nelle ricevute</Button>
      <Button variant="outline" onClick={() => { setDirection('emesse'); setOpen(true); }}>Cerca nelle emesse</Button>
    </div>
    <p className="text-sm text-muted-foreground">Lo snapshot comprende 30 ricevute, 20 documenti nativi, 11 fatture importate attive e i relativi allegati e collegamenti disponibili. Gli esiti non rappresentano l'intero archivio dell'azienda.</p>
    <p className="rounded border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">Le prove positive OCR e dei collegamenti includono record aggiuntivi marcati «COLLAUDO LOCALE — DATI SINTETICI». Lo snapshot reale non contiene testo OCR già estratto per gli allegati disponibili.</p>
    <p className="text-sm">Esempi: <code>fattura:001/2026</code>, <code>anno:2026</code>, <code>tubo 20x20</code>. I documenti sintetici del collaudo SQL sono separati dal campione aziendale.</p>
    {selected && <section aria-label="Documento locale aperto" className="space-y-3 rounded-lg border p-4">
      <h2 className="font-semibold">Documento selezionato nel campione locale: {selected}</h2>
      <p className="text-xs text-muted-foreground">Copia locale in sola lettura. Non viene aperto o modificato il gestionale online.</p>
      {opening && <p role="status">Apertura del documento…</p>}
      {openingError && <p role="alert" className="text-destructive">{openingError}</p>}
      {record && <>
        <p className="text-sm" data-testid="original-record-id">ID originale: {String(record.document.id)}</p>
        <ul className="space-y-2 text-sm" aria-label="Righe originali del documento">
          {(record.lines.length ? record.lines : Array.isArray(record.document.righe) ? record.document.righe as Record<string, unknown>[] : []).map((row, i) => <li key={String(row.id ?? i)} className="rounded border p-2">
            <p>{String(row.descrizione ?? row.description ?? 'Riga descrittiva')}</p>
            <p className="mt-1 text-xs text-muted-foreground">{row.quantita != null || row.quantity != null ? `Quantità: ${String(row.quantita ?? row.quantity)} ${String(row.unita_misura ?? row.unit_of_measure ?? row.unit ?? '')}` : ''}</p>
          </li>)}
        </ul>
        {record.extractedText && <div><h3 className="text-sm font-medium">Testo già estratto dalla fonte locale</h3><pre data-testid="original-extracted-text" className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded bg-muted p-3 text-xs">{record.extractedText}</pre></div>}
        <details><summary className="cursor-pointer text-sm">Dati originali dello snapshot</summary><pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-3 text-xs">{JSON.stringify(record.document, null, 2)}</pre></details>
      </>}
    </section>}
    <InvoiceSearchDialog open={open} onOpenChange={setOpen} direction={direction}
      onOpenDocument={result => { void openLocalDocument(result.source, result.id, result.numero ?? result.id); }}
      onOpenOrigin={origin => { void openLocalDocument(origin.kind === 'ddt' && origin.url?.startsWith('/azienda/documenti/') ? 'native' : origin.kind, origin.id, origin.label); }} />
  </main>;
}
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={queryClient}><BrowserRouter><Lab /></BrowserRouter></QueryClientProvider>);
