import { Link } from 'react-router-dom';
import { ArrowRight, Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { correctionUrl } from '../review/review-navigation';
import { reviewTitle } from '../review/review-list';
import type { GareDocument } from '../types';

export function SavedFormDrafts({ results, onReview }: {
  results: { document: GareDocument; reviewable?: boolean; open: number }[];
  onReview: (document: GareDocument) => void;
}) {
  if (!results.length) return null;
  return <section className="ga-saved-forms" aria-label="Bozze dei moduli salvate">
    <header><h4>Bozze già salvate · {results.length}</h4><p>Apri la revisione oppure riprendi i dati della singola bozza.</p></header>
    <ul>{results.map(({ document, reviewable, open }) => {
      const url = correctionUrl(document);
      return <li key={document.id}>
        <div><strong>{reviewTitle(document)}</strong><p>{document.version ? `v${document.version} · ` : ''}{reviewable === undefined ? document.status === 'in_verifica' ? 'In verifica' : document.status === 'approvato' ? 'Approvato' : 'Bozza salvata' : reviewable ? 'Controlli eseguiti · revisione da confermare' : `${open} punti da completare`}</p><details className="ga-saved-form-file"><summary>Nome del file</summary><p>{document.name}</p></details></div>
        <div><Button size="sm" variant="outline" onClick={() => onReview(document)}>Apri bozza e revisione<ArrowRight size={14}/></Button>
          {url && <Button size="sm" variant="ghost" asChild><Link to={url} aria-label={`Riprendi dati di ${reviewTitle(document)}`}><Pencil size={13}/>Riprendi dati</Link></Button>}
        </div>
      </li>;
    })}</ul>
  </section>;
}
