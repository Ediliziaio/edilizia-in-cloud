import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyChatDocument, type ChatDocument } from '@/lib/preventivi/quoteChatDocument';
import { emptyQuoteProject } from '@/lib/preventivi/quoteProject';
import type { QuoteChatRequest, QuoteChatResult, QuoteChatProposal } from '../../../supabase/functions/_shared/quoteConversation';
import type { QuotePhotoAttachment } from '@/lib/preventivi/quotePhotoAttachments';
const mocks = vi.hoisted(() => ({ create: vi.fn(), sheet: vi.fn(), plan: vi.fn() }));
vi.mock('@/lib/preventivi/quotePhotoAttachments', async original => ({ ...await original<typeof import('@/lib/preventivi/quotePhotoAttachments')>(), createQuotePhoto: mocks.create, prepareQuotePhotoSheet: mocks.sheet }));
vi.mock('@/lib/preventivi/planReading', async original => ({ ...await original<typeof import('@/lib/preventivi/planReading')>(), readPlanLocally: mocks.plan }));
vi.mock('@/lib/prezzario/queries', () => ({ usePrezzarioFonti: () => ({ data: [] as unknown[], isFetching: false, error: null as null, refetch: vi.fn() }) }));
import Workspace from '@/components/quotes/dev/QuoteAssistedWorkspace';
const companyId = 'd2000000-0000-4000-a000-000000000002';
const photo = (): QuotePhotoAttachment => ({ id: 'a'.repeat(64), name: 'bagno.jpg', role: 'current', blob: new Blob(['jpeg'], { type: 'image/jpeg' }) });
const reply = (r: QuoteChatRequest): QuoteChatResult => ({ version: 1, turnId: r.turnId, revision: r.revision, model: 'test', simulated: false, references: [], turn: { version: 1, title: 'Bagno', message: 'Quali lavori desideri?', questions: [], warnings: [], searches: [], proposals: [{id:'unrequested',title:'Lavoro non richiesto',description:'Non deve entrare dal solo comando analisi',quantity:6,unit:'mq',quantityBasis:'Non confermata',referenceId:null}] } });
afterEach(() => { cleanup(); vi.clearAllMocks(); });
describe('foto nella chat del preventivo', () => {
  it('invia l’immagine anche quando la richiesta esplicita arriva dalla chat', async () => {
    mocks.create.mockResolvedValue(photo());
    mocks.sheet.mockResolvedValue({ attachmentId:'b'.repeat(64), page:1, dataUrl:'data:image/jpeg;base64,/9j/AAAA' });
    const call=vi.fn(async (r:QuoteChatRequest)=>reply(r));
    render(<Workspace companyId={companyId} onBack={vi.fn()} simulated={false} transport={call} embedded={{ title:'Bagno', presentation:'main-chat', document:emptyChatDocument(), project:emptyQuoteProject(), onChange:vi.fn(), preview:()=>null, initialFiles:[new File(['jpeg'],'bagno.jpg')] }} />);
    await screen.findByRole('region',{name:'Foto e idee del progetto'});
    fireEvent.change(screen.getByRole('textbox',{name:'Messaggio all’assistente preventivi'}),{target:{value:'Analizza immagine con AI: leggi la piantina allegata.'}});
    fireEvent.click(screen.getByRole('button',{name:'Invia messaggio'}));
    await waitFor(()=>expect(call).toHaveBeenCalledOnce());
    expect(call.mock.calls[0][0].advanced?.vision?.attachmentId).toBe('b'.repeat(64));
    expect(mocks.sheet).toHaveBeenCalledOnce();
  });

  it('carica foto senza OCR e senza analisi automatica, poi invia ruoli solo su azione esplicita', async () => {
    mocks.create.mockResolvedValue(photo());
    mocks.sheet.mockResolvedValue({ attachmentId: 'b'.repeat(64), page: 1, dataUrl: 'data:image/jpeg;base64,/9j/AAAA' });
    const call = vi.fn(async (r: QuoteChatRequest) => reply(r)), changed = vi.fn();
    render(<Workspace companyId={companyId} onBack={vi.fn()} simulated={false} transport={call} embedded={{ title: 'Bagno', presentation: 'main-chat', document: emptyChatDocument(), project: emptyQuoteProject(), onChange: changed, preview: () => null, initialFiles: [new File(['jpeg'], 'bagno.jpg')] }} />);
    await screen.findByRole('region', { name: 'Foto e idee del progetto' });
    expect(call).not.toHaveBeenCalled(); expect(mocks.plan).not.toHaveBeenCalled(); expect(mocks.sheet).not.toHaveBeenCalled();
    const pick = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
    fireEvent.click(screen.getByRole('button', { name: 'Aggiungi foto' }));
    expect(pick).toHaveBeenCalledOnce(); pick.mockRestore();
    fireEvent.change(screen.getByRole('combobox', { name: 'Tipo di riferimento: bagno.jpg' }), { target: { value: 'desired' } });
    fireEvent.click(screen.getByRole('button', { name: 'Analizza immagini con Silvio' }));
    await waitFor(() => expect(call).toHaveBeenCalledOnce());
    const req = call.mock.calls[0][0];
    expect(req.context?.plan?.attachmentId).toBe('b'.repeat(64)); expect(req.context?.plan?.texts).toEqual([]);
    expect(req.messages.map(m => m.text).join(' ')).toContain('Risultato desiderato');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Interrompi risposta' })).not.toBeInTheDocument());
    expect(changed.mock.calls.at(-1)?.[0].title).toBe(emptyChatDocument().title);
    expect(changed.mock.calls.at(-1)?.[0].lines).toEqual([]);
  });
  it('analizza foto con voci manuali senza creare proposte di modifica o esclusione', async () => {
    mocks.create.mockResolvedValue(photo());
    mocks.sheet.mockResolvedValue({ attachmentId: 'b'.repeat(64), page: 1, dataUrl: 'data:image/jpeg;base64,/9j/AAAA' });
    const original: QuoteChatProposal = { id:'manual', title:'Pavimento bagno', description:'Lavorazione dichiarata', quantity:6, unit:'mq', quantityBasis:'6 mq dichiarati', referenceId:null };
    const document: ChatDocument = { revision:0, title:'Bagno confermato', lines:[{...original, price:25, included:true, manual:true, reference:null, original}] };
    const changed = vi.fn();
    const call = vi.fn(async (r: QuoteChatRequest): Promise<QuoteChatResult> => {
      const result = reply(r);
      return {...result, turn:{...result.turn, title:'Titolo non richiesto', proposals:[{...original, quantity:99, quantityBasis:'Proposta non richiesta'}], excludeIds:['manual']}};
    });
    render(<Workspace companyId={companyId} onBack={vi.fn()} simulated={false} transport={call} embedded={{ title:'Bagno confermato', presentation:'main-chat', document, project:emptyQuoteProject(), onChange:changed, preview:()=>null, initialFiles:[new File(['jpeg'],'bagno.jpg')] }} />);
    await screen.findByRole('region',{name:'Foto e idee del progetto'});
    fireEvent.click(screen.getByRole('button',{name:'Analizza immagini con Silvio'}));
    await waitFor(()=>expect(call).toHaveBeenCalledOnce());
    await waitFor(()=>expect(screen.queryByRole('button',{name:'Interrompi risposta'})).not.toBeInTheDocument());
    expect(changed.mock.calls.at(-1)?.[0].title).toBe(document.title);
    expect(changed.mock.calls.at(-1)?.[0].lines).toEqual(document.lines);
    expect(screen.queryByRole('region',{name:'Modifiche proposte alle righe protette'})).not.toBeInTheDocument();
    expect(screen.queryByRole('button',{name:'Approva queste modifiche'})).not.toBeInTheDocument();
    expect(screen.queryByRole('button',{name:'Escludi voce 1'})).not.toBeInTheDocument();
  });
  it('stop durante preparazione non applica risultati tardivi né blocca un nuovo caricamento', async () => {
    let finish!: (value: QuotePhotoAttachment) => void;
    mocks.create.mockImplementationOnce(() => new Promise<QuotePhotoAttachment>(resolve => { finish = resolve; })).mockResolvedValue(photo());
    const call = vi.fn();
    render(<Workspace companyId={companyId} onBack={vi.fn()} simulated={false} transport={call} embedded={{ title: 'Bagno', presentation: 'main-chat', document: emptyChatDocument(), project: emptyQuoteProject(), onChange: vi.fn(), preview: () => null, initialFiles: [new File(['jpeg'], 'bagno.jpg')], initialInput: 'Prepara un bagno', autoStart: true }} />);
    await waitFor(() => expect(finish).toBeTypeOf('function'));
    expect(screen.getByText('Preparo le foto nel browser… Nessuna analisi AI avviata.')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Interrompi risposta' }));
    await act(async () => finish(photo()));
    expect(screen.queryByRole('region', { name: 'Foto e idee del progetto' })).not.toBeInTheDocument(); expect(call).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Foto e idee del progetto'), { target: { files: [new File(['jpeg'], 'bagno.jpg')] } });
    await screen.findByRole('region', { name: 'Foto e idee del progetto' }); expect(call).not.toHaveBeenCalled();
  });
  it('un disegno non leggibile ferma il batch e non avvia il preventivo senza avvertimento', async () => {
    mocks.plan.mockRejectedValue(new Error('Disegno non leggibile'));
    const bytes = new TextEncoder().encode('%PDF-broken');
    const drawing = { name: 'pianta.pdf', type: 'application/pdf', size: bytes.length, slice: () => ({ arrayBuffer: async () => bytes.buffer }), arrayBuffer: async () => bytes.buffer } as File;
    const call = vi.fn();
    render(<Workspace companyId={companyId} onBack={vi.fn()} simulated={false} transport={call} embedded={{ title: 'Bagno', presentation: 'main-chat', document: emptyChatDocument(), project: emptyQuoteProject(), onChange: vi.fn(), preview: () => null, initialFiles: [drawing, new File(['jpeg'], 'bagno.jpg')], initialInput: 'Prepara un bagno', autoStart: true }} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Disegno non leggibile');
    expect(mocks.create).not.toHaveBeenCalled(); expect(call).not.toHaveBeenCalled();
  });

});
