import { useRef } from 'react';
import type { ActivityStatus } from './AIActivity';

export const inProgress = (status: ActivityStatus) => status === 'queued' || status === 'running';

export function preparationLeaseExpired(run: { status: ActivityStatus; lease_expires_at?: string | null }, checkedAt: number) {
 return inProgress(run.status) && run.lease_expires_at !== undefined
  && (!run.lease_expires_at || Date.parse(run.lease_expires_at) <= checkedAt);
}

// Reusing the UUID after a lost response recovers the accepted operation.
// Keys and UUIDs stay in this tab's memory and never include session credentials.
export function useJobRequest() {
 const operation = useRef<{ key: string; id: string } | null>(null);
 return async function submit<T>(key: string, send: (id: string) => Promise<T>) {
  const request = operation.current?.key === key ? operation.current : { key, id: crypto.randomUUID() };
  operation.current = request;
  const result = await send(request.id);
  if (operation.current === request) operation.current = null;
  return result;
 };
}
