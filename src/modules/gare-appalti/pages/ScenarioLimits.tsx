import { useMemo, useState } from 'react';
import { calculateEconomics, cents, sustainableDiscount, type EconomicInput } from '../economics';
import { money } from '../domain';

export function ScenarioLimits({ input }: { input: EconomicInput }) {
  const [target, setTarget] = useState('15');
  const result = useMemo(() => calculateEconomics(input), [input]);
  const zero = useMemo(() => sustainableDiscount(input, '0'), [input]);
  const limit = useMemo(() => {
    try {
      return sustainableDiscount(input, target);
    } catch {
      return undefined;
    }
  }, [input, target]);
  if (!result.cost_coverage_complete)
    return (
      <p className="my-2 text-sm">
        Completa i costi per stimare il pareggio. Indica zero solo per spese escluse.
      </p>
    );
  if (!cents(result.eligible))
    return <p className="my-2 text-sm">Nessuna voce ribassabile. Non si applica un ribasso.</p>;
  const percent = (s: string) => s.replace('.', ',') + '%';
  return (
    <section
      aria-label="Sostenibilità del ribasso"
      className="my-3 space-y-2 border-t pt-3 text-sm"
    >
      <div className="flex flex-wrap gap-x-6 gap-y-1">
        <span>
          Parte che si può ribassare <strong>{money(result.eligible)}</strong>
        </span>
        <span>
          Parte fissa <strong>{money(result.fixed)}</strong>
        </span>
        <span>
          Costi <strong>{money(result.industrial_cost)}</strong>
        </span>
      </div>
      <p>
        Oltre questo ribasso lavori in perdita:{' '}
        <strong>{zero ? percent(zero.discount) : 'Nessun ribasso sostenibile'}</strong>
      </p>
      <label className="flex flex-wrap items-center gap-2">
        Quanto vuoi guadagnare (% sull’incasso)
        <input
          type="text"
          inputMode="decimal"
          value={target}
          maxLength={5}
          onChange={(e) => setTarget(e.target.value)}
          className="w-24 rounded border bg-background p-2"
        />
      </label>
      <div aria-live="polite">
        {limit === undefined ? (
          'Indica un margine tra 0 e 99,99%.'
        ) : !limit ? (
          'Obiettivo irraggiungibile anche senza ribasso.'
        ) : (
          <>
            <strong>Allora ribassa al massimo {percent(limit.discount)}</strong> · incassi {money(limit.price)} ·
            ti restano {money(limit.margin!)}
            <p className={Number(input.discount.replace(',', '.')) > Number(limit.discount) ? 'font-semibold text-orange-700 dark:text-orange-300' : 'text-muted-foreground'}>
              {Number(input.discount.replace(',', '.')) > Number(limit.discount)
                ? 'Il ribasso scelto supera il limite.'
                : 'Il ribasso rientra nel limite economico.'}
            </p>
          </>
        )}
      </div>
      <details>
        <summary className="cursor-pointer">Confronta cinque ipotesi e verifica il calcolo</summary>
        <p className="my-2">
          Ricavo = quota fissa + quota ribassabile dopo lo sconto. Margine = ricavo meno costi.
          Percentuale sul ricavo. Arrotondamento {input.round_per_line ? 'per voce' : 'sul totale'} come
          da scenario. Fonte indicata · {input.rule_source}
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs tabular-nums">
            <thead>
              <tr>
                {['Ribasso', 'Ricavo', 'Margine', 'Margine %'].map((h) => (
                  <th className="p-2" key={h}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {['0', '5', '10', '15', '20'].map((discount) => {
                const row = calculateEconomics({ ...input, discount });
                return (
                  <tr className="border-t" key={discount}>
                    <td className="p-2">{discount}%</td>
                    <td>{money(row.offered)}</td>
                    <td>{money(row.margin!)}</td>
                    <td>{row.margin_percent === null ? '—' : percent(row.margin_percent.toFixed(2))}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
