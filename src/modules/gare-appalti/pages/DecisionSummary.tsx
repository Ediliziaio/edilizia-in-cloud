import { UniformSelect } from "@/components/ui/uniform-select";
import { useState } from 'react';
import { preparation, relevance } from '../assessment';
import { calculateEconomics, cents } from '../economics';
import { useWorkspace } from '../WorkspaceContext';
import type { Tender, Participation } from '../types';
import { money } from '../domain';

export function DecisionSummary({
  tender,
  participation,
  onTab,
  blockers,
}: {
  tender: Tender;
  participation: Participation;
  onTab: (s: string) => void;
  blockers?: string[];
}) {
  const { data, member } = useWorkspace();
  const [chosen, setChosen] = useState('');
  const assessment = preparation(data, tender, participation, new Date());
  const fit = relevance(tender, member.company.profile);
  const scenarios = data.economicScenarios.filter((s) => s.participation_id === participation.id);
  const selected = scenarios.find((s) => s.id === chosen);
  let result;
  try {
    if (selected) result = calculateEconomics(selected.input);
  } catch {
    result = undefined;
  }
  const loss = result?.margin && result.margin.startsWith('-');
  const reasons = [
    assessment.due.expired ? 'Termine trascorso' : assessment.due.unknown ? 'Termine da verificare' : '',
    assessment.incompatible ? 'Requisito obbligatorio incompatibile' : '',
    loss ? 'Scenario in perdita' : '',
  ].filter(Boolean);
  const checks = [
    participation.decision !== 'partecipa' ? 'Decisione aziendale da confermare' : '',
    assessment.incomplete ? 'Verifica copertura di requisiti, documenti e attività' : '',
    !blockers
      ? 'Controlli del server non disponibili'
      : blockers.length
        ? blockers.length + ' blocchi segnalati dal server'
        : '',
    !result?.cost_coverage_complete
      ? 'Seleziona uno scenario con tutti i costi'
      : result.base !== Number(tender.base_amount).toFixed(2)
        ? 'Riconcilia lo scenario con la base di gara'
        : cents(result.offered) === 0n || result.margin === '0.00'
          ? 'Verifica il margine nullo'
          : '',
    ...fit.gaps,
    !fit.configured ? 'Completa le preferenze aziendali' : '',
  ].filter(Boolean);
  const rows = [
    { name: 'requisiti', labels: assessment.open.map((r) => r.description) },
    { name: 'documenti', labels: assessment.missing.map((r) => r.title) },
    { name: 'attivita', labels: assessment.pending.map((r) => r.title) },
  ];
  return (
    <details className="my-3 rounded-md border bg-background p-3 text-sm">
      <summary className="cursor-pointer font-medium">
        Valutazione interna ·{' '}
        {assessment.progress === null
          ? 'checklist da definire'
          : assessment.progress + '% degli obblighi censiti completati'}{' '}
        · {assessment.remaining} aperti
      </summary>
      <div className="mt-3 space-y-3">
        <p>
          {fit.score === null
            ? 'Preferenze non configurate'
            : `Pertinenza commerciale ${fit.score}/100 · ${fit.reasons.length} su ${fit.count} preferenze rispettate`}
          . Non determina l’ammissione.
        </p>
        {fit.reasons.map((reason) => (
          <div key={reason}>{reason}</div>
        ))}
        {rows.map(
          (row) =>
            row.labels.length > 0 && (
              <div key={row.name}>
                <button className="font-medium underline" onClick={() => onTab(row.name)}>
                  {row.name === 'attivita'
                    ? 'Attività'
                    : row.name === 'documenti'
                      ? 'Documenti'
                      : 'Requisiti'}{' '}
                  da verificare ({row.labels.length})
                </button>
                <ul className="ml-4 list-disc">
                  {row.labels.slice(0, 3).map((text, i) => (
                    <li key={i}>{text}</li>
                  ))}
                </ul>
              </div>
            ),
        )}
        <label className="block">
          Scenario da valutare
          <UniformSelect
            value={chosen}
            className="ml-2 max-w-full rounded border bg-background p-2"
            onChange={(e) => setChosen(e.target.value)}
          >
            <option value="">Nessuno</option>
            {scenarios.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </UniformSelect>
        </label>
        {result?.margin && <p>Margine stimato · {money(result.margin)}</p>}
        <strong>
          {reasons.length
            ? 'NO GO · criticità da risolvere'
            : checks.length
              ? 'GO condizionato · dati da verificare'
              : 'GO · approfondisci con il responsabile'}
        </strong>
        <ul className="ml-4 list-disc">
          {[...reasons, ...checks].map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
        <p className="text-xs">
          Controlla sempre gli originali, le rettifiche, la disponibilità delle squadre e la liquidità.
          La decisione resta all’impresa.
        </p>
        <div className="flex flex-wrap gap-4">
          <button className="underline" onClick={() => onTab('offerta:economica')}>
            Apri simulazioni
          </button>
          <button className="underline" onClick={() => onTab('ai')}>
            Verifica con l’assistente AI
          </button>
        </div>
      </div>
    </details>
  );
}
