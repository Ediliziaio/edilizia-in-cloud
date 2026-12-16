import { UniformSelect } from "@/components/ui/uniform-select";
import {useServiceStatus} from './useServiceStatus';
import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { EditorDialog } from '../components';
import { useWorkspace } from '../WorkspaceContext';
import { gareRoot } from '../navigation';
import { activeTenderDocuments } from '../tender-ux';

export function AssistantMenu() {
  const { data, canEdit } = useWorkspace();
  const status=useServiceStatus();
  const online=status.isSuccess&&status.data?.available===true;
  const { pathname } = useLocation();
  const [chosen, setChosen] = useState('');
  const current = data.participations.find(
    (p) =>
      pathname.startsWith(gareRoot + '/partecipazioni/' + p.id + '/') ||
      pathname === gareRoot + '/partecipazioni/' + p.id ||
      pathname === gareRoot + '/procedure/' + p.tender_id,
  );
  const [open, setOpen] = useState(false);
  const tenders = new Map(data.tenders.map((t) => [t.id, t]));
  const cases = data.participations.filter((p) => tenders.has(p.tender_id));
  const selected = cases.find((p) => p.id === chosen);
  const sources = selected
    ? activeTenderDocuments(
        data.documents.filter((d) => d.tender_id === selected.tender_id && d.category === 'fonte'),
      )
    : [];
  const destination = selected ? gareRoot + '/partecipazioni/' + selected.id : '';
  return (
    <>
      <Button
        size="sm"
        type="button"
        variant="outline"
        onClick={() => {
          setChosen(current?.id || (cases.length === 1 ? cases[0].id : ''));
          setOpen(true);
        }}
      >
        Assistente AI
      </Button>
      {open && (
        <EditorDialog
          title="Assistente gare"
          description="Scegli una gara e l’operazione da preparare. L’apertura non avvia elaborazioni a consumo."
          onClose={() => setOpen(false)}
        >
          <div className="space-y-4 text-sm">
            {!online&&<p role="status">Analisi integrale non disponibile. Puoi consultare i documenti, controllare i requisiti e simulare il ribasso.</p>}
            {cases.length ? (
              <label className="block">
                Partecipazione
                <UniformSelect
                  className="mt-1 block w-full min-w-0 rounded-md border bg-background p-2"
                  value={chosen}
                  onChange={(e) => setChosen(e.target.value)}
                >
                  <option value="">Scegli una gara</option>
                  {cases.map((p) => {
                    const t = tenders.get(p.tender_id)!;
                    return (
                      <option value={p.id} key={p.id}>
                        {t.title} · {t.official_id || t.authority}
                      </option>
                    );
                  })}
                </UniformSelect>
              </label>
            ) : (
              <p>Avvia la valutazione di una gara per analizzarne i documenti.</p>
            )}
            {selected && (
              <>
                <p>
                  {sources.length
                    ? `${sources.length} originali attivi. Controlla versione, pagina e citazioni prima di usare una risposta.`
                    : 'Aggiungi gli originali della gara prima di chiedere un’analisi.'}
                </p>
                <div className="grid gap-2">
                  {(online&&sources.length
                    ? [
                        ['ai&mode=rispondi', 'Chiedi alle fonti'],
                        ...(canEdit
                          ? [
                              ['ai&mode=analizza', 'Analizza documenti'],
                              ['ai&mode=bozza', 'Prepara una bozza'],
                            ]
                          : []),
                      ]
                    : [...(sources.length ? [['ai', 'Cerca nei testi già estratti']] : []), ['documenti', 'Apri documenti']]
                  )
                    .concat([
                      ['panoramica', 'Verifica requisiti e rischi'],
                      ['offerta&busta=economica', 'Simula il ribasso'],
                    ])
                    .map(([tab, label]) => (
                      <Link
                        key={tab}
                        onClick={() => setOpen(false)}
                        className="rounded-md border p-3 font-medium hover:bg-muted"
                        to={destination + '?tab=' + tab}
                      >
                        {label}
                      </Link>
                    ))}
                </div>
              </>
            )}
            <Link className="block underline" to={gareRoot + '/cerca'} onClick={() => setOpen(false)}>
              Cerca gare e imposta i filtri
            </Link>
          </div>
        </EditorDialog>
      )}
    </>
  );
}
