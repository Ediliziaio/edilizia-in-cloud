import { useEffect, useState } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChatDocument } from '@/lib/preventivi/quoteChatDocument';
import { emptyChatDocument } from '@/lib/preventivi/quoteChatDocument';
import { emptyQuoteProject } from '@/lib/preventivi/quoteProject';
import type { WizardAiSnapshot } from '@/lib/preventivi/wizardAiMemory';
import ComputoSilvioAi from '@/components/computo/ComputoSilvioAi';
import { bozzaVuota, voceVuota } from '@/lib/computo/editorNativo';
import QuoteWizardAiDialog, { type QuoteWizardAiDialogProps } from '@/components/quotes/QuoteWizardAiDialog';

const state = vi.hoisted(() => ({
  load: vi.fn(), save: vi.fn(), remove: vi.fn(),
  publish: null as null | ((state: WizardAiSnapshot) => void),
  received: null as null | { presentation?: string; initialMessages?: unknown[]; autoStart?: boolean; initial?: WizardAiSnapshot },
}));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ effectiveCompany: { id: 'd2000000-0000-4000-a000-000000000002', name: 'Demo' }, user: { id: 'owner' } }) }));
vi.mock('@/lib/preventivi/wizardAiMemory', () => ({ createWizardAiMemory: () => ({ load: state.load, save: state.save, remove: state.remove }) }));
vi.mock('@/components/quotes/dev/QuoteAssistedWorkspace', () => ({ default: function Workspace({ embedded }: { embedded: {
  document: ChatDocument; initial?: WizardAiSnapshot; initialMessages?: unknown[]; autoStart?: boolean; presentation?: string;
  onChange: (d: ChatDocument, pending: boolean) => void; onSnapshot: (s: WizardAiSnapshot) => void;
} }) {
  const [document, setDocument] = useState(embedded.initial?.snapshot.document ?? embedded.document);
  state.received = embedded;
  state.publish = embedded.onSnapshot;
  const { onChange, onSnapshot } = embedded;
  useEffect(() => {
    onChange(document, false);
    onSnapshot(snapshot(document));
  }, [document, onChange, onSnapshot]);
  return <section aria-label="Conversazione principale"><p>Conversazione nello stesso thread</p><button onClick={() => setDocument({ ...document, revision: document.revision + 1, title: 'Bagno aggiornato' })}>Proponi lavorazione</button></section>;
} }));
function snapshot(document: ChatDocument): WizardAiSnapshot {
  return { blob: null, snapshot: { version: 1, document, sessionId: 'c2000000-0000-4000-a000-000000000002', messages: [{ role: 'user', text: 'Bagno inventato' }], input: '', sourceId: null, model: null, interrupted: false, plan: null, rooms: [], selectedRoom: null, rectangle: null } };
}
const props = (): QuoteWizardAiDialogProps => ({
  companyId: 'd2000000-0000-4000-a000-000000000002', title: 'Nuovo computo', open: true, onOpenChange: vi.fn(),
  presentation: 'main-chat', initialMessages: [{ role: 'user', text: 'Il bagno misura 6 mq' }, { role: 'assistant', text: 'Quali finiture?' }], autoStart: true,
  document: emptyChatDocument(), project: emptyQuoteProject(), fingerprint: 'stable-chat-id', chapters: true,
  preview: () => null, onApply: vi.fn(),
  review: doc => ({ changes: doc.revision ? [{ id: 'v1', title: 'Posa pavimento', chapter: 'Finiture', kind: 'aggiunta', after: { quantity: null, unit: 'mq', price: null } }] : [], pending: 0 }),
});
beforeEach(() => { state.load.mockReset().mockResolvedValue(null); state.save.mockReset().mockImplementation(async (_scope, revision) => ({ revision: revision == null ? 1 : Number(revision) + 1 })); state.remove.mockReset(); state.publish = null; state.received = null; });
afterEach(cleanup);

describe('Computo nella chat principale', () => {
  it('non apre dialoghi, conserva la cronologia e dopo il salvataggio resta nella conversazione', async () => {
    const p = props(); render(<QuoteWizardAiDialog {...p} />);
    await screen.findByRole('region', { name: 'Conversazione principale' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(state.received).toMatchObject({ presentation: 'main-chat', initialMessages: p.initialMessages, autoStart: true });
    fireEvent.click(screen.getByRole('button', { name: 'Proponi lavorazione' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rivedi e salva' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salva preventivo' }));
    await waitFor(() => expect(p.onApply).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.getByText(/Preventivo salvato/)).toBeInTheDocument());
    expect(p.onOpenChange).not.toHaveBeenCalled(); expect(state.remove).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Rivedi e salva' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Proponi lavorazione' }));
    expect(screen.getByRole('button', { name: 'Rivedi e salva' })).toBeEnabled();
  });
  it('la ripresa mantiene lo stesso scope quando il computo vuoto diventa una bozza salvata con titolo e righe', async () => {
    const companyId = 'd2000000-0000-4000-a000-000000000002', draftId = 'c2000000-0000-4000-a000-000000000003';
    const initial = bozzaVuota();
    const ui = render(<ComputoSilvioAi companyId={companyId} draftId={draftId} bozza={initial} open presentation="main-chat" onOpenChange={vi.fn()} onApply={vi.fn()} renderPdf={async () => 'blob:test'} chiavePdf="test" />);
    await screen.findByRole('region', { name: 'Conversazione principale' });
    await waitFor(() => expect(state.save).toHaveBeenCalled());
    const [scope, , fingerprint, saved] = state.save.mock.calls.at(-1)!;
    ui.unmount();
    state.load.mockResolvedValue({ ...saved, revision: 1, fingerprint, chapters: {} });
    const persisted = { ...bozzaVuota(), titolo: 'Bagno salvato', voci: [{ ...voceVuota(), id: 'existing', descrizione: 'Posa pavimento', quantita: '6', prezzo: '80' }] };
    render(<ComputoSilvioAi companyId={companyId} draftId={draftId} bozza={persisted} open presentation="main-chat" onOpenChange={vi.fn()} onApply={vi.fn()} renderPdf={async () => 'blob:test'} chiavePdf="test" />);
    await screen.findByRole('region', { name: 'Conversazione principale' });
    expect(state.load.mock.calls.at(-1)?.[0]).toEqual(scope);
    expect(state.received?.initial?.snapshot.messages).toEqual(saved.snapshot.messages);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
  it('serializza gli snapshot e conserva il più recente durante una scrittura in corso', async () => {
    let release!: () => void;
    state.save.mockImplementationOnce(() => new Promise(resolve => { release = () => resolve({ revision: 1 }); }));
    render(<QuoteWizardAiDialog {...props()} />); await screen.findByRole('region', { name: 'Conversazione principale' });
    await waitFor(() => expect(state.save).toHaveBeenCalledOnce());
    act(() => { state.publish!(snapshot({ ...emptyChatDocument(), title: 'Versione più recente', revision: 3 })); });
    expect(state.save).toHaveBeenCalledOnce(); await act(async () => { release(); });
    await waitFor(() => expect(state.save).toHaveBeenCalledTimes(2));
    expect(state.save.mock.calls[1][1]).toBe(1);
    expect(state.save.mock.calls[1][3].snapshot.document.title).toBe('Versione più recente');
  });
  it('non chiude se il salvataggio locale fallisce e riprova prima di uscire', async () => {
    state.save.mockRejectedValue(new Error('Memoria piena'));
    const p = props(), ui = render(<QuoteWizardAiDialog {...p} />);
    await screen.findByText('Memoria piena');
    ui.rerender(<QuoteWizardAiDialog {...p} chiediChiusura={1} />);
    await waitFor(() => expect(state.save.mock.calls.length).toBeGreaterThan(1));
    expect(p.onOpenChange).not.toHaveBeenCalled();
    state.save.mockResolvedValue({ revision: 1 });
    ui.rerender(<QuoteWizardAiDialog {...p} chiediChiusura={2} />);
    await waitFor(() => expect(p.onOpenChange).toHaveBeenCalledWith(false));
    expect(state.save.mock.calls.at(-1)?.[3].snapshot.messages[0].text).toBe('Bagno inventato');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });
  it('conserva i capitoli scelti prima di tornare alla chat generale', async () => {
    const p = props(), ui = render(<QuoteWizardAiDialog {...p} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Proponi lavorazione' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rivedi e salva' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Capitolo di Posa pavimento' }), { target: { value: 'Rivestimenti bagno' } });
    ui.rerender(<QuoteWizardAiDialog {...p} chiediChiusura />);
    await waitFor(() => expect(p.onOpenChange).toHaveBeenCalledWith(false));
    expect(state.save.mock.calls.at(-1)?.[4]).toEqual({ v1: 'Rivestimenti bagno' });
  });
});
