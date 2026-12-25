import { useState } from 'react';
import { afterDays } from '../portfolio';
import { calendarDate } from '../operations';
import { dateLabel } from '../domain';
import { Button } from '@/components/ui/button';
import type { GareTask } from '../types';

export type TaskProposal = Pick<GareTask, 'title' | 'due_date'>;
const milestones = [
  ['Verifica requisiti', 15],
  ['Raccolta documenti', 10],
  ['Analisi economica', 7],
  ['Preparazione offerta', 4],
  ['Verifica finale', 2],
  ['Approvazione interna', 1],
] as const;

export function Planning({
  deadline,
  tasks,
  onChoose,
}: {
  deadline: string;
  tasks: GareTask[];
  onChoose: (proposal: TaskProposal) => void;
}) {
  const [days, setDays] = useState(milestones.map(([, d]) => String(d)));
  const today = calendarDate(new Date());
  return (
    <details className="mb-4 rounded-md border p-3 text-sm">
      <summary className="cursor-pointer font-medium">
        Pianifica a ritroso dal {dateLabel(deadline)}
      </summary>
      <p className="my-2 text-xs">
        Giorni di calendario prima della presentazione. Controlla festività e orari. Le proposte seguono
        la data della gara. Le attività già salvate restano invariate.
      </p>
      {milestones.map(([title], i) => {
        const date =
          /^\d{1,3}$/.test(days[i]) && Number(days[i]) > 0
            ? afterDays(deadline, -Number(days[i]))
            : null;
        const previous = tasks.find((t) => t.title === title);
        return (
          <div key={title} className="flex flex-wrap items-center gap-3 border-t py-2">
            <strong className="min-w-36 flex-1 text-xs">{title}</strong>
            <input
              className="w-16 rounded border p-1"
              aria-label={'Giorni prima · ' + title}
              type="number"
              min="1"
              max="999"
              value={days[i]}
              onChange={(e) => setDays(days.map((d, k) => (k === i ? e.target.value : d)))}
            />
            <span className="text-xs">{date ? dateLabel(date) : 'Usa da 1 a 999 giorni'}</span>
            {previous ? (
              <span className="text-xs">
                {previous.completed
                  ? 'Completata'
                  : date === previous.due_date
                    ? 'Pianificata'
                    : 'Verifica la data salvata · ' + dateLabel(previous.due_date)}
              </span>
            ) : date && date >= today ? (
              <Button
                size="sm"
                variant="outline"
                aria-label={'Prepara attività · ' + title}
                onClick={() => onChoose({ title, due_date: date })}
              >
                Prepara
              </Button>
            ) : date ? (
              <span className="text-xs text-orange-800">Data trascorsa</span>
            ) : null}
          </div>
        );
      })}
    </details>
  );
}
