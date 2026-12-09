const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' ? value as Record<string, unknown> : {};
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, canonical(item)]));
  return value;
}
export function reviewValueChanges(snapshot: Record<string, unknown>, previous: Record<string, unknown>) {
  const values = (s: Record<string, unknown>): Record<string, unknown> => ({
    ...record(s.mapping), ...record(s.answers),
    ...Object.fromEntries(Object.entries(record(s.identity)).map(([key, value]) => [`identity.${key}`, value])),
    ...Object.fromEntries(Object.entries(record(s.repetitions)).map(([key, value]) => [`repetitions.${key}`, value])),
    ...('lot_ids' in s ? { 'scope.lot_ids': s.lot_ids } : {}),
  });
  const current = values(snapshot), before = values(previous);
  return [...new Set([...Object.keys(current), ...Object.keys(before)])].filter(key => JSON.stringify(canonical(current[key])) !== JSON.stringify(canonical(before[key]))).map(key => ({ key, before: before[key], current: current[key] }));
}
