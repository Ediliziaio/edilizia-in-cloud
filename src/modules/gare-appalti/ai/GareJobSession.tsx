import { useEffect } from 'react';
import { useServiceStatus } from './useServiceStatus';
import { useWorkspace } from '../WorkspaceContext';

// Long-running jobs reuse the user's current access token in memory.
export function GareJobSession() {
  const { api } = useWorkspace();
  const status = useServiceStatus('monitor');
  const reachable = status.isSuccess;
  useEffect(() => {
    // Il rinnovo mantiene le sessioni dei job attivi anche quando il modello è in pausa.
    if (!reachable) return;
    let pending = false;
    async function renew() {
      if (pending) return;
      pending = true;
      try {
        await api.ai('renew', {});
      } catch {
        // The AI panel shows interrupted jobs and lets the user resume them.
      } finally {
        pending = false;
      }
    }
    void renew();
    const interval = window.setInterval(renew, 45_000);
    return () => window.clearInterval(interval);
  }, [api, reachable]);
  if (!status.isError && status.data?.available !== false) return null;

  return (
    <div role="status" className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
      <p>Elaborazioni automatiche da collegare: per ora l’assistente non lavora. Gare, fascicolo e documenti disponibili.</p>
      <button type="button" className="font-semibold underline underline-offset-2" disabled={status.isFetching} onClick={() => status.refetch()}>
        {status.isFetching ? 'Verifica…' : 'Verifica collegamento'}
      </button>
    </div>
  );
}
