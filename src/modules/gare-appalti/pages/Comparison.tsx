import { Link } from 'react-router-dom';
import { relevance } from '../assessment';
import { deadlineLabel, money } from '../domain';
import { useWorkspace } from '../WorkspaceContext';
import type { Tender } from '../types';

export function Comparison({ rows, reset }: { rows: Tender[]; reset: () => void }) {
  const { member, data } = useWorkspace();
  if (!rows.length) return null;
  return (
    <section className="my-3 rounded-md border bg-background p-3" aria-label="Confronto bandi">
      <header className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Confronto · {rows.length} di 3</h3>
        <button className="text-xs underline" onClick={reset}>
          Svuota confronto
        </button>
      </header>
      <div className="grid gap-3 md:grid-cols-3">
        {rows.map((t) => {
          const fit = relevance(t, member.company.profile);
          const p = data.participations.find((p) => p.tender_id === t.id);
          return (
            <article
              className="min-w-0 break-words border-l-2 border-primary/40 pl-3 text-xs leading-5"
              key={t.id}
            >
              <Link
                className="font-semibold underline"
                to={
                  p
                    ? '/azienda/gare/partecipazioni/' + p.id + '?tab=panoramica'
                    : '/azienda/gare/procedure/' + t.id
                }
              >
                {t.title}
              </Link>
              <p>
                {t.authority} · {t.territory}
              </p>
              <p>
                {t.base_amount > 0 ? money(t.base_amount) : 'Importo da verificare'} · {deadlineLabel(t)}
              </p>
              <p>
                {fit.score === null
                  ? 'Configura le preferenze per confrontare la pertinenza'
                  : `Pertinenza ${fit.score}/100 su ${fit.count} criteri`}
              </p>
              {fit.reasons.map((r) => (
                <p key={r}>{r}</p>
              ))}
              {fit.gaps.map((r) => (
                <p key={r} className="text-orange-800">
                  {r}
                </p>
              ))}
              <p>
                {t.source || 'Fonte da verificare'} ·{' '}
                {data.lots.filter((l) => l.tender_id === t.id).length} lotti censiti
              </p>
            </article>
          );
        })}
      </div>
      <p className="mt-2 text-xs text-muted-foreground">
        Ogni preferenza configurata ha lo stesso peso. Verifica requisiti, lotti e rettifiche negli atti
        prima di decidere.
      </p>
    </section>
  );
}
