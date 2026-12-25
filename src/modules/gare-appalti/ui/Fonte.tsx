import { FileText } from 'lucide-react';
import { Status } from '../components';
import type { Citation } from '../types';

/** Dove sta scritto: il passo citato si legge subito e si dice se è stato ritrovato nel documento.
 *  «Trovato» vuol dire solo questo: che la frase c'è, non che la risposta sia giusta. */
export function CitationRow({ citation: c, onOpen }: { citation: Citation; onOpen: (c: Citation) => void }) {
  const place = c.page ? `pagina ${c.page}` : c.section;
  return <figure data-fonte={c.grounded ? 'trovata' : 'da-controllare'} className="ga-fonte">
    {c.quote && <blockquote>«{c.quote}»</blockquote>}
    <figcaption>
      <button type="button" onClick={() => onOpen(c)}><FileText aria-hidden className="h-3.5 w-3.5 shrink-0"/><span>{c.document_name}{place && ` · ${place}`}{c.version > 1 && ` · versione ${c.version}`}</span></button>
      <Status tone={c.grounded ? 'success' : 'warning'}>{c.grounded ? 'Scritto nel documento' : 'Non ritrovato: controlla'}</Status>
    </figcaption>
  </figure>;
}

/** La risposta dell'assistente con sotto le sue fonti. Senza fonti lo dice chiaramente. */
export function CitationList({ citations, onOpen }: { citations: Citation[]; onOpen: (c: Citation) => void }) {
  if (!citations.length) return <p role="note" className="rounded-md border border-orange-200 bg-orange-50 px-3 py-2 text-sm text-orange-900 dark:border-orange-900 dark:bg-orange-950 dark:text-orange-200">Nessuna fonte indicata: non usare questa risposta senza averla cercata nei documenti.</p>;
  const missing = citations.filter(c => !c.grounded).length;
  return <section aria-label="Fonti della risposta" className="space-y-2">
    <h4 className="text-sm font-semibold">Dove sta scritto{missing > 0 && <span className="font-normal text-muted-foreground"> · {missing === 1 ? '1 passo non ritrovato' : `${missing} passi non ritrovati`} nel documento</span>}</h4>
    {citations.map((c, i) => <CitationRow key={i} citation={c} onOpen={onOpen}/>)}
  </section>;
}
