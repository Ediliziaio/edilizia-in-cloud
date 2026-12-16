export function trackedMargin(
  rows: { cost_tracked: boolean; cost: number | null; revenue: number }[],
  margin: number,
) {
  const base = rows.reduce(
    (sum, row) =>
      row.cost_tracked && row.cost != null ? sum + row.revenue : sum,
    0,
  );
  return { base, percent: base > 0 ? (margin / base) * 100 : null };
}

export function successfulCalls(rows: { chiamate: number | string }[]) {
  return rows.reduce((sum, row) => sum + Number(row.chiamate), 0);
}
