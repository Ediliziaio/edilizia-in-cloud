/** Stessa gerarchia e stesse soglie responsive in panoramica e contratti. */
export function IndicatoriDitta({ dati }: {
  dati: ReadonlyArray<readonly [string, string | number]>;
}) {
  return (
    <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {dati.map(([label, value]) => (
        <div
          key={label}
          className="min-w-0 rounded-xl border bg-card px-3 py-2.5"
        >
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd className="mt-1 break-words text-base font-semibold tabular-nums sm:text-lg">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
