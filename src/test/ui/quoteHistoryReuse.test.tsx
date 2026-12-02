import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QuoteHistoryReuse } from '@/components/quotes/dev/QuoteHistoryReuse';
import { emptyChatDocument } from '@/lib/preventivi/quoteChatDocument';
const state = vi.hoisted(() => ({ company: 'tenant', edit: true, list: vi.fn(), detail: vi.fn() }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { id: 'user' }, effectiveCompany: { id: state.company } }) }));
vi.mock('@/hooks/usePermissions', () => ({ usePermissions: () => ({ isLoading: false, canViewPreventivi: true, canEditPreventivi: state.edit, solaLettura: false }) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));
vi.mock('@/lib/preventivi/quoteHistoryReuse', async original => ({ ...await original<typeof import('@/lib/preventivi/quoteHistoryReuse')>(), listQuoteHistory: state.list, readQuoteHistoryDocument: state.detail }));
afterEach(() => { cleanup(); state.company = 'tenant'; state.edit = true; vi.clearAllMocks(); });
const quote = { key: 'classic:old', id: 'old', source: 'classic' as const, title: 'Bagno precedente', date: '2024-01-01', status: 'accepted' };
describe('selezione storico inline', () => {
  it('richiede scelta esplicita e mantiene i prezzi disattivati', async () => {
    state.list.mockResolvedValue({ documents: [quote], warnings: [] });
    state.detail.mockResolvedValue({ ...quote, warnings: [], rows: [{ id: 'r', title: 'Posa bagno', description: '', unit: 'mq', price: 72 }] });
    const apply = vi.fn(); render(<QuoteHistoryReuse companyId="tenant" document={emptyChatDocument()} onApply={apply} onClose={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: /Bagno precedente/ }));
    const checkbox = await screen.findByRole('checkbox', { name: /Riusa prezzi/ }); expect((checkbox as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByRole('checkbox', { name: /Posa bagno/ })); fireEvent.click(screen.getByRole('button', { name: /Usa lavorazioni/ }));
    expect(apply.mock.calls[0][0].lines[0]).toMatchObject({ price: null, quantity: null, included: false });
  });
  it('non legge documenti se mancano permessi o cambia azienda', async () => {
    state.edit = false; const props = { companyId: 'tenant', document: emptyChatDocument(), onApply: vi.fn(), onClose: vi.fn() };
    const view = render(<QuoteHistoryReuse {...props} />); await waitFor(() => expect(screen.getByRole('status').textContent).toContain('permessi'));
    expect(state.list).not.toHaveBeenCalled(); state.edit = true; state.company = 'other'; view.rerender(<QuoteHistoryReuse {...props} />); expect(state.list).not.toHaveBeenCalled();
  });
});
