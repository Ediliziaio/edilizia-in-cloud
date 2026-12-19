import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterEach, expect, it, vi } from 'vitest';
import { GareApi } from './api';
import { WorkspaceProvider } from './WorkspaceContext';
import type { Member, Workspace } from './types';

const member: Member = {
 company_id: 'company', user_id: 'member', role: 'editor',
 company: { id: 'company', name: 'Impresa', profile: {} },
};
const client = {} as SupabaseClient;
const workspace = { tenders: [] } as unknown as Workspace;

afterEach(() => {
 cleanup();
 vi.restoreAllMocks();
});

it('conserva i dati digitati quando il fascicolo non si aggiorna e consente di riprovare', async () => {
 const load = vi.spyOn(GareApi.prototype, 'workspace')
  .mockResolvedValueOnce(workspace)
  .mockRejectedValueOnce(Error('Servizio temporaneamente indisponibile'))
  .mockResolvedValue(workspace);
 const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } });
 render(<QueryClientProvider client={cache}>
  <WorkspaceProvider member={member} client={client}>
   <textarea aria-label="Nota di revisione" />
  </WorkspaceProvider>
 </QueryClientProvider>);
 fireEvent.change(await screen.findByRole('textbox', { name: 'Nota di revisione' }), { target: { value: 'Verifica dei requisiti da conservare' } });

 await act(() => cache.invalidateQueries({ queryKey: ['gare', member.company_id] }));

 expect(await screen.findByRole('alert')).toHaveTextContent('Servizio temporaneamente indisponibile');
 expect(screen.getByRole('textbox', { name: 'Nota di revisione' })).toHaveValue('Verifica dei requisiti da conservare');
 fireEvent.click(screen.getByRole('button', { name: 'Riprova' }));
 await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
 expect(load).toHaveBeenCalledTimes(3);
 expect(screen.getByRole('textbox', { name: 'Nota di revisione' })).toHaveValue('Verifica dei requisiti da conservare');
});
