import type { QueryClient, Query } from '@tanstack/react-query';

export class FinancialRefreshDeferred extends Error {
  constructor(message = 'Financial revalidation deferred until active') { super(message); this.name = 'FinancialRefreshDeferred'; }
}

type LaneOptions = { signal?: AbortSignal; maxRefetches?: number };
const priority = (query: Query): number =>
  query.queryKey[0] === 'scadenzario' && query.queryKey[1] === 'list' ? -1
  : query.queryKey[0] === 'orders'
  ? query.queryKey[2] === 'prima-pagina' ? 0 : 1
  : query.queryKey[0] === 'orders-global-stats' ? 2 : 3;

/** Revalidate active readers without a second parallel burst; the revision queue accepts only a complete successful pass. */
export async function refreshFinancialQueriesSerially(
  client: QueryClient,
  predicate: (query: Query) => boolean,
  mayContinue: () => boolean,
  options: LaneOptions = {},
): Promise<void> {
  const assertActive = () => {
    options.signal?.throwIfAborted();
    if (!mayContinue()) throw new FinancialRefreshDeferred();
  };
  assertActive();
  // Preserve stale state for inactive/disabled readers without waking them.
  await client.invalidateQueries({ predicate, refetchType: 'none' });
  const initialReaders = client.getQueryCache().findAll({ predicate, type: 'active' }).length;
  const budget = options.maxRefetches ?? Math.max(1, initialReaders + 8);
  let runs = 0;
  const refreshed = new Set<Query>();
  for (;;) {
    assertActive();
    // New observers and dependent query keys are included on every iteration.
    const reader = client.getQueryCache().findAll({ predicate, type: 'active' })
      .filter(query => !query.isDisabled() && !query.isStatic())
      .filter(query => !refreshed.has(query) || query.state.isInvalidated || query.state.fetchStatus !== 'idle' || query.state.status === 'pending')
      .sort((a,b) => priority(a) - priority(b))[0];
    if (!reader) { assertActive(); return; }
    if (runs++ >= budget) throw new FinancialRefreshDeferred('Financial revalidation budget reached; revision remains unaccepted');
    const refetch = client.refetchQueries({ predicate: query => query === reader, type: 'active' }, {
      cancelRefetch: false, throwOnError: true,
    });
    // Cancel lane ownership promptly without cancelling a request shared by other observers.
    if (options.signal) {
      const signal = options.signal;
      await new Promise<void>((resolve, reject) => {
        const aborted = () => reject(signal.reason ?? new FinancialRefreshDeferred());
        if (signal.aborted) { aborted(); return; }
        signal.addEventListener('abort', aborted, { once: true });
        refetch.then(resolve, reject).finally(() => signal.removeEventListener('abort', aborted));
      });
    } else await refetch;
    assertActive();
    refreshed.add(reader);
    if (reader.isActive() && reader.state.fetchStatus === 'paused')
      throw new FinancialRefreshDeferred('Financial revalidation paused; revision remains unaccepted');
  }
}
