import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { QuoteChatRequest, QuoteChatResult } from '../../../supabase/functions/_shared/quoteConversation';
import { emptyChatDocument } from '@/lib/preventivi/quoteChatDocument';
import { emptyQuoteProject } from '@/lib/preventivi/quoteProject';
import { schedaLavoroAi } from '@/lib/preventivi/schedaLavoroAi';
import { localSnapshot } from './localPlanFixtures';
const planReader = vi.hoisted(() => vi.fn());
vi.mock('@/lib/preventivi/planReading', async importOriginal => ({ ...await importOriginal<typeof import('@/lib/preventivi/planReading')>(), readPlanLocally: planReader }));
vi.mock('@/lib/prezzario/queries', () => ({ usePrezzarioFonti: () => ({ data: [] as unknown[], isFetching: false, error: null as null, refetch: vi.fn() }) }));
import Workspace from '@/components/quotes/dev/QuoteAssistedWorkspace';
const companyId = 'd2000000-0000-4000-a000-000000000002';
function reply(r: QuoteChatRequest): QuoteChatResult {
  return { version: 1, turnId: r.turnId, revision: r.revision, model: 'test', simulated: false, references: [], turn: { version: 1, message: 'Ho preparato la tinteggiatura, prezzo da definire.', title: 'Facciata da completare', questions: [], warnings: [], searches: [], proposals: [{ id: 'paint', title: 'Tinteggiatura esterna', description: 'Facciata', unit: 'mq', quantity: 120, quantityBasis: 'Quantità dichiarata', referenceId: null }] } };
}
afterEach(cleanup);
describe('Workspace inline della chat principale', () => {
  it('completa un dato localmente conservando il messaggio in composizione', () => {
    const call = vi.fn(), onChange = vi.fn(); const doc = structuredClone(localSnapshot().document);
    doc.lines = [{ ...doc.lines[0], quantity: 6, unit: 'mq', price: null, estimate: undefined, pricing: undefined, description: 'Posa pavimento' }];
    render(<Workspace companyId={companyId} onBack={vi.fn()} simulated={false} transport={call} embedded={{ title: 'Computo', presentation: 'main-chat', document: doc, project: emptyQuoteProject(), onChange, preview: () => null, proposedWork: [] }} />);
    const composer = screen.getByRole('textbox', { name: 'Messaggio all’assistente preventivi' });
    fireEvent.change(composer, { target: { value: 'Conserva questa richiesta' } });
    fireEvent.click(screen.getByRole('button', { name: /^Da completare ·/ }));
    const panel = screen.getByRole('region', { name: 'Completa i dati mancanti' });
    expect(within(panel).queryByLabelText(/Qual è la quantità/)).toBeNull();
    fireEvent.change(within(panel).getByLabelText(/prezzo di vendita/), { target: { value: '32,50' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Conferma dato' }));
    expect(composer).toHaveValue('Conserva questa richiesta'); expect(call).not.toHaveBeenCalled();
    expect(onChange.mock.calls.at(-1)?.[0].lines[0].price).toBe(32.5);
    expect(onChange.mock.calls.at(-1)?.[0].lines[0].quantity).toBe(6);
  });

  it.each(['main-chat', 'dialog'] as const)('offre un avvio chiaro in %s senza inviare o sostituire il testo', async presentation => {
    const call = vi.fn();
    render(<Workspace companyId={companyId} onBack={vi.fn()} simulated={false} transport={call}
      embedded={{ title: 'Computo', presentation, document: emptyChatDocument(), project: emptyQuoteProject(), onChange: vi.fn(), preview: () => null, proposedWork: [] }} />);
    const start = screen.getByRole('group', { name: 'Inizia con Silvio' });
    const textbox = screen.getByRole('textbox', { name: 'Messaggio all’assistente preventivi' });
    fireEvent.click(within(start).getByRole('button', { name: 'Descrivi i lavori' }));
    expect(textbox).toHaveValue('Vorrei un preventivo per '); expect(textbox).toHaveFocus();
    fireEvent.change(textbox, { target: { value: 'Rinnovo bagno con doccia' } });
    fireEvent.click(within(start).getByRole('button', { name: 'Descrivi i lavori' }));
    expect(textbox).toHaveValue('Rinnovo bagno con doccia');
    const picker = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
    try {
      fireEvent.click(within(start).getByRole('button', { name: 'Aggiungi foto' }));
      expect((picker.mock.contexts[0] as HTMLInputElement).getAttribute('aria-label')).toBe('Foto e idee del progetto');
      fireEvent.click(within(start).getByRole('button', { name: 'Allega un disegno' }));
      expect((picker.mock.contexts[1] as HTMLInputElement).getAttribute('aria-label')).toBe('File planimetria');
    } finally { picker.mockRestore(); }
    expect(call).not.toHaveBeenCalled();
  });
  it('avvia una sola richiesta in StrictMode, mantiene le vecchie bolle e mostra la tabella nella chat', async () => {
    const call = vi.fn(async (r: QuoteChatRequest) => reply(r));
    render(<StrictMode><Workspace companyId={companyId} onBack={vi.fn()} simulated={false} transport={call}
      embedded={{ title: 'Computo', presentation: 'main-chat', document: emptyChatDocument(), project: emptyQuoteProject(), onChange: vi.fn(), preview: () => null, proposedWork: [],
        initialMessages: [{ role: 'user', text: 'Vorrei rifare la facciata.' }, { role: 'assistant', text: 'Qual è la superficie?' }],
        initialInput: 'Crea un computo per tinteggiatura facciata 120 mq, prezzo da definire.', autoStart: true }} /></StrictMode>);
    await waitFor(() => expect(call).toHaveBeenCalledOnce());
    await screen.findByRole('region', { name: 'Lavorazioni preparate da Silvio' });
    const log = screen.getByRole('log'); expect(log).toHaveTextContent('Vorrei rifare la facciata.'); expect(log).toHaveTextContent('Qual è la superficie?');
    expect(within(within(log).getByRole('table', { name: 'Lavorazioni del computo' })).getByRole('spinbutton', { name: 'Quantità voce 1' })).toHaveValue(120);
    expect(screen.queryByRole('main')).not.toBeInTheDocument(); expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getAllByRole('textbox', { name: 'Messaggio all’assistente preventivi' })).toHaveLength(1);
    expect(screen.queryByRole('tab', { name: /^Voci/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Usa queste lavorazioni' }));
    expect(within(within(log).getByRole('table', { name: 'Lavorazioni del computo' })).getByRole('spinbutton', { name: 'Prezzo voce 1' })).toHaveValue(null);
  });
  it('aspetta l’allegato iniziale prima di avviare la richiesta una volta sola', async () => {
    const reading = localSnapshot().plan!.reading;
    planReader.mockResolvedValue(reading);
    let finishRead!: (value: ArrayBuffer) => void;
    const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const file = { name: 'pianta.png', size: bytes.length, slice: () => ({ arrayBuffer: () => new Promise<ArrayBuffer>(resolve => { finishRead = resolve; }) }), arrayBuffer: async () => bytes.buffer } as File;
    const call = vi.fn(async (r: QuoteChatRequest) => reply(r));
    render(<StrictMode><Workspace companyId={companyId} onBack={vi.fn()} simulated={false} transport={call}
      embedded={{ title: 'Computo', presentation: 'main-chat', document: emptyChatDocument(), project: emptyQuoteProject(), onChange: vi.fn(), preview: () => null, proposedWork: [],
        initialFile: file, initialInput: 'Crea un computo per tinteggiatura 120 mq, prezzo da definire.', autoStart: true }} /></StrictMode>);
    await waitFor(() => expect(finishRead).toBeTypeOf('function'));
    expect(call).not.toHaveBeenCalled();
    await act(async () => { finishRead(bytes.buffer); });
    await waitFor(() => expect(call).toHaveBeenCalledOnce());
    expect(planReader).toHaveBeenCalledOnce();
  });
  it('se il testo iniziale supera il limite lo conserva e mostra come correggerlo', async () => {
    const call = vi.fn(), text = 'Crea un computo ' + 'x'.repeat(3000);
    render(<Workspace companyId={companyId} onBack={vi.fn()} simulated={false} transport={call}
      embedded={{ title: 'Computo', presentation: 'main-chat', document: emptyChatDocument(), project: emptyQuoteProject(), onChange: vi.fn(), preview: () => null, proposedWork: [], initialInput: text, autoStart: true }} />);
    await screen.findByText(/La descrizione supera 3.000 caratteri/);
    expect(screen.getByRole('textbox', { name: 'Messaggio all’assistente preventivi' })).toHaveValue(text);
    expect(call).not.toHaveBeenCalled();
  });
  it('spiega le impostazioni del preventivo senza riferirsi a finestre o wizard inesistenti', async () => {
    const call = vi.fn();
    render(<Workspace companyId={companyId} onBack={vi.fn()} simulated={false} transport={call}
      embedded={{ title: 'Computo', presentation: 'main-chat', document: emptyChatDocument(), project: emptyQuoteProject(), onChange: vi.fn(), preview: () => null, proposedWork: [] }} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Messaggio all’assistente preventivi' }), { target: { value: 'Imposta IVA al 10%' } });
    fireEvent.click(screen.getByRole('button', { name: 'Invia messaggio' }));
    await screen.findByText(/Puoi completare cliente, IVA e condizioni aprendo il preventivo/);
    expect(screen.getByRole('log')).not.toHaveTextContent('chiuso questa finestra');
    expect(call).not.toHaveBeenCalled();
  });
  it('la scheda del passo 2 arriva a Silvio nella richiesta e non finisce nelle note del progetto', async () => {
    const call = vi.fn(async (r: QuoteChatRequest) => reply(r)), changed = vi.fn(), snapshot = vi.fn();
    const datiLavoro = schedaLavoroAi('tetti', { immobile_superficie_mq: 132, numero_falde: 2 });
    render(<Workspace companyId={companyId} onBack={vi.fn()} simulated={false} transport={call}
      embedded={{ title: 'Computo', presentation: 'main-chat', document: emptyChatDocument(), project: { ...emptyQuoteProject(), notes: 'Nota originale' }, datiLavoro, onChange: changed, onSnapshot: snapshot, preview: () => null, proposedWork: [], initialInput: 'Crea un computo per il rifacimento del tetto, prezzo da definire.', autoStart: true }} />);
    await waitFor(() => expect(call).toHaveBeenCalledOnce());
    const richiesta = JSON.stringify(call.mock.calls[0][0]);
    expect(richiesta).toContain('Superficie della copertura: 132 m²'); expect(richiesta).toContain('Numero di falde: 2');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Interrompi risposta' })).not.toBeInTheDocument());
    expect(screen.getByRole('log')).not.toHaveTextContent('Numero di falde');
    expect(JSON.stringify([changed.mock.calls, snapshot.mock.calls])).not.toContain('Numero di falde');
  });
  it('una spiegazione non rinomina la bozza generica né inserisce proposte estranee', async () => {
    const call = vi.fn(async (r: QuoteChatRequest) => reply(r)), changed = vi.fn();
    render(<Workspace companyId={companyId} onBack={vi.fn()} simulated={false} transport={call}
      embedded={{ title: 'Computo', presentation: 'main-chat', document: emptyChatDocument(), project: emptyQuoteProject(), onChange: changed, preview: () => null, proposedWork: [], initialInput: 'Spiega le differenze fra doccia e vasca, senza modificare le voci.', autoStart: true }} />);
    await waitFor(() => expect(call).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Interrompi risposta' })).not.toBeInTheDocument());
    const current = changed.mock.calls.at(-1)?.[0];
    expect(current.title).toBe(emptyChatDocument().title); expect(current.lines).toEqual([]);
  });
  it('riprende cronologia e documento senza ripetere una richiesta al provider', () => {
    const initial = localSnapshot(); initial.plan = null; initial.rectangle = null;
    const call = vi.fn();
    render(<Workspace companyId={companyId} onBack={vi.fn()} simulated={false} transport={call}
      embedded={{ title: 'Computo', presentation: 'main-chat', document: emptyChatDocument(), project: emptyQuoteProject(), onChange: vi.fn(), preview: () => null, proposedWork: [],
        initial: { snapshot: initial, blob: null }, initialInput: 'Crea ancora', autoStart: true }} />);
    expect(screen.getByRole('log')).toHaveTextContent('Il mio progetto');
    expect(screen.getByRole('table', { name: 'Lavorazioni del computo' })).toBeInTheDocument();
    expect(call).not.toHaveBeenCalled();
  });
});
