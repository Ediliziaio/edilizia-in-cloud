import { formatCurrency } from '@/lib/formatters';
import { useT } from '@/lib/campo/lingua/LinguaCampo';

export function ExpensePaymentSummary({ totale, pagato, residuo }: { totale: number; pagato: number; residuo: number }) {
  const t = useT();
  // Barra pagato/dovuto (11/12/2026): solo presentazione, stessi tre numeri.
  const quota = totale > 0 ? Math.max(0, Math.min(100, (pagato / totale) * 100)) : 0;
  return <div className="space-y-2"><dl aria-label={t("Situazione dei pagamenti")} className="commessa-payment-summary grid grid-cols-3 gap-2">
    {([['Dovuto', totale], ['Pagato', pagato], ['Residuo', residuo]] as const).map(([label, value]) =>
      <div key={label} data-pagamento={label} className="min-w-0 rounded-lg border p-3">
        <dt className="text-xs text-muted-foreground">{t(label)}</dt>
        <dd className="mt-1 break-words font-semibold tabular-nums">{formatCurrency(value)}</dd>
      </div>)}
  </dl>
  {totale > 0 && <div role="progressbar" aria-label={t("Pagato")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(quota)}
    className="h-1.5 w-full overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-emerald-600 transition-[width]" style={{ width: `${quota}%` }} /></div>}
  </div>;
}
