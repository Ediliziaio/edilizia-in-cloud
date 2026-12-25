import type {QuoteChatResult} from '../../../supabase/functions/_shared/quoteConversation';
import { useEffect, useState } from 'react';
import { act, fireEvent, render, screen, within, waitFor, cleanup } from '@testing-library/react/pure';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatDocument } from '@/lib/preventivi/quoteChatDocument';
import { emptyChatDocument, applyChatResult, selectChatDraftLines } from '@/lib/preventivi/quoteChatDocument';
import { emptyQuoteProject } from '@/lib/preventivi/quoteProject';
import QuoteWizardAiDialog, { type WizardAiReview } from '@/components/quotes/QuoteWizardAiDialog';
import ComputoSilvioAi from '@/components/computo/ComputoSilvioAi';
import { bozzaVuota, misuraVuota, voceVuota, leggiBozzaComputo, calcolaVoce } from '@/lib/computo/editorNativo';
import NativeComputoAiDialog, { type NativeComputoAiContext } from '@/components/quotes/NativeComputoAiDialog';
import type { NativeComputoModule } from '@/lib/preventivi/wizardAiDraft';
const state = vi.hoisted(() => ({ company: 'd2000000-0000-4000-a000-000000000002', owner: 'user', pending: [] as Promise<unknown>[], dispatch: vi.fn(), load: vi.fn(async () => null), save: vi.fn(async () => ({ revision: 'saved' })), remove: vi.fn(async () => {}) }));
vi.mock('@/lib/preventivi/wizardAiMemory', () => ({ createWizardAiMemory: () => ({ load: state.load, save: state.save, remove: state.remove }) }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ effectiveCompany: { id: state.company, name: 'Demo Azienda 2' }, user: { id: state.owner } }) }));
vi.mock('@/components/quotes/dev/QuoteAssistedWorkspace', () => ({ default: function Workspace({ embedded }: { embedded: { document: ChatDocument; initial?: import('@/lib/preventivi/wizardAiMemory').WizardAiSnapshot; initialInput?: string; onSnapshot: (state: import('@/lib/preventivi/wizardAiMemory').WizardAiSnapshot) => void; onChange: (doc: ChatDocument, busy: boolean) => void; preview: (doc: ChatDocument) => React.ReactNode } }) {
  const [current, setCurrent] = useState(embedded.initial?.snapshot.document ?? embedded.document);
  const { onChange, onSnapshot } = embedded;
  useEffect(() => {
    onChange(current, false);
    onSnapshot({ snapshot: { version: 1, document: current, messages: [{ role: 'user', text: 'Demolizione pavimento' }], input: 'Nota non inviata', sessionId: 'c2000000-0000-4000-a000-000000000002', sourceId: null, model: null, interrupted: false, plan: null, rooms: [], selectedRoom: null, rectangle: null }, blob: null });
  }, [onChange, onSnapshot, current]);
  const document: ChatDocument = { ...embedded.document, revision: 1, lines: [...embedded.document.lines, { id: 'new', title: 'Demolizione pavimento', description: 'Rimozione controllata', quantity: 12, unit: 'mq', quantityBasis: 'Misura confermata', referenceId: null, price: 18, included: true, manual: true, reference: null,
    original: { id: 'new', title: 'Demolizione pavimento', description: '', quantity: 12, unit: 'mq', quantityBasis: 'Misura confermata', referenceId: null } }] };
  const incomplete:ChatDocument={...embedded.document,revision:1,lines:[6,19.32].map((quantity,index):ChatDocument['lines'][number]=>{
    const original:ChatDocument['lines'][number]['original']={id:`open-${index}`,title:`Lavorazione aperta ${index+1}`,description:'Prezzo da inserire dopo',quantity,unit:'mq',quantityBasis:'Misura dichiarata',referenceId:null};
    return {...original,original,reference:null,manual:false,included:false,draftIncluded:true,price:null};
  })};
  const transferHuman=(body:boolean)=>{
    const message=body?'Una unica voce a corpo complessiva 9500 euro.':'Massetto cementizio 64 mq spessore 6 cm, prezzo da definire; sola posa di gres 64 mq omaggio, prezzo intenzionale confermato zero.';
    const proposals:ChatDocument['lines'][number]['original'][]=body
      ?[{id:'body',title:'Riscaldamento a pavimento a corpo',description:'Voce complessiva',unit:'a corpo',quantity:1,quantityBasis:'Una voce a corpo dichiarata',referenceId:null,userPrice:{amount:9500,quote:'unica voce a corpo complessiva 9500 euro'}}]
      :[{id:'massetto',title:'Massetto cementizio',description:'Spessore 6 cm',unit:'mq',quantity:64,quantityBasis:'64 mq dichiarati',referenceId:null},{id:'posa',title:'Sola posa di gres',description:'Materiale escluso',unit:'mq',quantity:64,quantityBasis:'64 mq dichiarati',referenceId:null}];
    const turnId='d2000000-0000-4000-a000-000000000002';
    const result:QuoteChatResult={version:1,turnId,revision:embedded.document.revision,model:'fixture',simulated:true,references:[],turn:{version:1,title:'Bozza',message:'Proposta',questions:[],warnings:[],searches:[],proposals}};
    const applied=applyChatResult(embedded.document,result,turnId,null,{humanMessages:[{role:'user',text:message}]}).document;
    setCurrent(selectChatDraftLines(applied,applied.lines.map(line=>line.id)));
  };
  return <><button onClick={()=>transferHuman(false)}>Trasferisci omaggio umano</button><button onClick={()=>transferHuman(true)}>Trasferisci a corpo dichiarato</button><button onClick={()=>setCurrent(incomplete)}>Trasferisci proposte incomplete nella bozza</button>{embedded.initialInput && <p>{embedded.initialInput}</p>}<button onClick={() => setCurrent(document)}>Proponi voce confermata</button><button onClick={() => embedded.onChange(document, true)}>Richiesta in corso</button>{embedded.preview(document)}</>;
} }));
vi.mock('@/components/shared/PdfBlobLivePreviewPanel', () => ({ PdfBlobLivePreviewPanel: function Preview({ renderBlobUrl, depsKey }: { renderBlobUrl: () => Promise<string>; depsKey: string }) {
  useEffect(() => { const task = Promise.resolve().then(renderBlobUrl); void task.catch(() => {}); state.pending.push(task); }, [depsKey, renderBlobUrl]); return <div>PDF nativo</div>;
} }));
vi.mock('@/lib/preventivi/nativeComputoPreview', () => ({ nativeComputoPreview: (...args: unknown[]) => state.dispatch(...args) }));
// La preview carica il renderer con import dinamico: deve terminare prima che Vitest smonti i mock.
afterEach(async () => { await act(async () => { await vi.dynamicImportSettled(); await Promise.all(state.pending.splice(0)); }); cleanup(); state.company = 'd2000000-0000-4000-a000-000000000002'; state.owner = 'user'; vi.clearAllMocks(); state.load.mockReset(); state.load.mockResolvedValue(null); state.save.mockReset(); state.save.mockResolvedValue({ revision: 'saved' }); state.remove.mockReset(); state.remove.mockResolvedValue(undefined); });
const props = () => ({ companyId: state.company, open: true, onOpenChange: vi.fn(), title: 'Modello scelto', document: emptyChatDocument(), project: emptyQuoteProject(), fingerprint: 'original',
  preview: () => <div>Anteprima del modello selezionato</div>, review: (doc: ChatDocument) => ({ changes: doc.lines.map(row => ({ id: row.id, title: row.title, chapter: 'Demolizioni', kind: 'aggiunta' as const })), pending: 0 }), onApply: vi.fn() });

describe('wizard AI isolated modal', () => {
  it('has no write on opening, reviewing or cancel, even with generated lines', async () => {
    const p = props(); render(<QuoteWizardAiDialog {...p} />);
    await screen.findByRole('button', { name: 'Proponi voce confermata' }); fireEvent.click(screen.getByRole('button', { name: 'Proponi voce confermata' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rivedi e applica' })); expect(screen.getByRole('region', { name: 'Riepilogo modifiche prima di applicare' })).toBeInTheDocument();
    // La X del riepilogo riporta alla chat: non chiude Silvio e non chiede di salvare.
    expect(p.onApply).not.toHaveBeenCalled(); fireEvent.click(screen.getByRole('button', { name: 'Chiudi' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Riepilogo modifiche prima di applicare' })).not.toBeInTheDocument());
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(); expect(p.onOpenChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole('button', { name: 'Chiudi' })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Chiudi senza salvare' })); await waitFor(() => expect(p.onOpenChange).toHaveBeenCalledWith(false)); expect(p.onApply).not.toHaveBeenCalled(); expect(p.document.lines).toHaveLength(0);
  });
  it('opens a real confirmation above the workspace from the top X, even with no changes', async () => {
    const p = props(); render(<QuoteWizardAiDialog {...p} />);
    await screen.findByRole('button', { name: 'Proponi voce confermata' });
    fireEvent.click(screen.getAllByRole('button', { name: 'Chiudi' }).at(-1)!);
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Vuoi salvare il lavoro');
    expect(screen.getByRole('button', { name: 'Salva e chiudi' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Continua a lavorare' })).toHaveFocus();
    expect(p.onOpenChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Continua a lavorare' }));
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(p.onOpenChange).not.toHaveBeenCalled(); expect(state.save).not.toHaveBeenCalled();
  });
  it('opens the same confirmation with Escape', async () => {
    const p = props();
    render(<QuoteWizardAiDialog {...p} />);
    const action = await screen.findByRole('button', { name: 'Proponi voce confermata' });
    // Il dialog di caricamento viene smontato. Invia Esc al controllo della sessione
    // dopo che React ha completato il passaggio del focus e degli effetti di Radix.
    await act(async () => { action.focus(); });
    expect(action).toHaveFocus();
    fireEvent.keyDown(action, { key: 'Escape', code: 'Escape' });
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('Vuoi salvare il lavoro');
    expect(p.onOpenChange).not.toHaveBeenCalled();
    expect(p.onApply).not.toHaveBeenCalled();
  });
  it('saves chat and draft locally, closes only on success, and resumes without applying', async () => {
    const p = props(), view = render(<QuoteWizardAiDialog {...p} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Proponi voce confermata' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Chiudi' })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Salva e chiudi' }));
    await waitFor(() => expect(p.onOpenChange).toHaveBeenCalledWith(false));
    expect(state.save).toHaveBeenCalledTimes(1); expect(p.onApply).not.toHaveBeenCalled();
    const args = state.save.mock.calls[0] as unknown as [unknown, unknown, string, import('@/lib/preventivi/wizardAiMemory').WizardAiSnapshot, Record<string, string>];
    expect(args[3].snapshot.document.lines).toHaveLength(1);
    expect(args[3].snapshot.input).toBe('Nota non inviata');
    view.unmount();
    state.load.mockResolvedValueOnce({ ...args[3], fingerprint: args[2], chapters: args[4], version: 1, revision: 'saved' } as never);
    render(<QuoteWizardAiDialog {...p} />);
    await screen.findByRole('button', { name: 'Proponi voce confermata' });
    expect(screen.getByRole('button', { name: 'Rivedi e applica' })).toBeEnabled();
    expect(p.onApply).not.toHaveBeenCalled();
  });
  it('keeps the confirmation and conversation open if saving fails', async () => {
    state.save.mockRejectedValueOnce(new Error('Spazio esaurito nel browser'));
    const p = props(); render(<QuoteWizardAiDialog {...p} />);
    await screen.findByRole('button', { name: 'Proponi voce confermata' });
    fireEvent.click(screen.getAllByRole('button', { name: 'Chiudi' })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Salva e chiudi' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Spazio esaurito');
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    expect(p.onOpenChange).not.toHaveBeenCalled(); expect(p.onApply).not.toHaveBeenCalled();
  });
  it('closing without saving preserves the last saved copy and discards only this session’s edits', async () => {
    const p = props();
    state.load.mockResolvedValueOnce({ snapshot: { document: p.document }, fingerprint: p.fingerprint, chapters: {}, version: 1, revision: 'previous-copy', blob: null } as never);
    render(<QuoteWizardAiDialog {...p} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Proponi voce confermata' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Chiudi' })[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Chiudi senza salvare' }));
    await waitFor(() => expect(p.onOpenChange).toHaveBeenCalledWith(false));
    expect(state.save).not.toHaveBeenCalled(); expect(state.remove).not.toHaveBeenCalled(); expect(p.onApply).not.toHaveBeenCalled();
  });
  it('does not save across accounts and still allows discarding', async () => {
    const p = props(), view = render(<QuoteWizardAiDialog {...p} />);
    await screen.findByRole('button', { name: 'Proponi voce confermata' });
    state.owner = 'someone-else'; view.rerender(<QuoteWizardAiDialog {...p} />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Chiudi' })[0]);
    expect(screen.getByRole('button', { name: 'Salva e chiudi' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Chiudi senza salvare' }));
    await waitFor(() => expect(p.onOpenChange).toHaveBeenCalledWith(false));
    expect(state.save).not.toHaveBeenCalled();
  });
  it('does not retarget a saved draft if company and quote change while memory is loading', async () => {
    let finish!: (saved: null) => void;
    state.load.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const p = props(), view = render(<QuoteWizardAiDialog {...p} />);
    state.company = 'b2000000-0000-4000-a000-000000000002';
    view.rerender(<QuoteWizardAiDialog {...p} companyId={state.company} fingerprint="other-quote" />);
    await act(async () => finish(null));
    expect(screen.getByRole('alert')).toHaveTextContent('azienda attiva');
    expect(screen.queryByRole('button', { name: 'Proponi voce confermata' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rivedi e applica' })).toBeDisabled();
  });
  it('waits for a running request before saving but permits closing without saving', async () => {
    const p = props(); render(<QuoteWizardAiDialog {...p} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Richiesta in corso' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Chiudi' })[0]);
    expect(screen.getByRole('button', { name: 'Salva e chiudi' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Chiudi senza salvare' }));
    await waitFor(() => expect(p.onOpenChange).toHaveBeenCalledWith(false));
    expect(state.save).not.toHaveBeenCalled();
  });
  it('blocks double saves and dismissing while the local transaction is pending', async () => {
    let finish!: (saved: { revision: string }) => void;
    state.save.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const p = props(); render(<QuoteWizardAiDialog {...p} />);
    await screen.findByRole('button', { name: 'Proponi voce confermata' });
    fireEvent.click(screen.getAllByRole('button', { name: 'Chiudi' })[0]);
    const save = screen.getByRole('button', { name: 'Salva e chiudi' });
    act(() => { save.click(); save.click(); });
    expect(state.save).toHaveBeenCalledTimes(1); expect(p.onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Continua a lavorare' })).toBeDisabled();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    await act(async () => finish({ revision: 'saved' }));
    expect(p.onOpenChange).toHaveBeenCalledWith(false);
  });
  it('applies only after the second explicit confirmation and passes edited chapters', async () => {
    const p = props(); render(<QuoteWizardAiDialog {...p} chapters />);
    fireEvent.click(await screen.findByRole('button', { name: 'Proponi voce confermata' })); fireEvent.click(screen.getByRole('button', { name: 'Rivedi e applica' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Capitolo di Demolizione pavimento' }), { target: { value: 'Preparazione cantiere' } });
    expect(p.onApply).not.toHaveBeenCalled(); fireEvent.click(screen.getByRole('button', { name: 'Conferma e applica al preventivo' }));
    await waitFor(() => expect(p.onApply).toHaveBeenCalledTimes(1)); expect(p.onApply.mock.calls[0][1]).toEqual({ new: 'Preparazione cantiere' }); expect(p.document.lines).toHaveLength(0);
  });
  it('blocks apply if the parent quote changes while the modal is open', async () => {
    const p = props(), view = render(<QuoteWizardAiDialog {...p} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Proponi voce confermata' })); view.rerender(<QuoteWizardAiDialog {...p} fingerprint="new revision" />);
    expect(screen.getByRole('alert')).toHaveTextContent('preventivo è cambiato'); expect(screen.getByRole('button', { name: 'Rivedi e applica' })).toBeDisabled(); expect(p.onApply).not.toHaveBeenCalled();
  });
  it('unmounts the workspace and blocks cross-tenant application', async () => {
    const p = props(), view = render(<QuoteWizardAiDialog {...p} />); await screen.findByRole('button', { name: 'Proponi voce confermata' });
    state.company = 'other'; view.rerender(<QuoteWizardAiDialog {...p} />); expect(screen.getByRole('alert')).toHaveTextContent('azienda attiva è cambiata'); expect(screen.queryByRole('button', { name: 'Proponi voce confermata' })).not.toBeInTheDocument();
  });
  it('cannot confirm while an AI request is still running', async () => {
    const p = props(); render(<QuoteWizardAiDialog {...p} />); fireEvent.click(await screen.findByRole('button', { name: 'Richiesta in corso' })); expect(screen.getByRole('button', { name: 'Rivedi e applica' })).toBeDisabled();
  });
  it('unmounts chat and blocks apply when the account changes inside the same company', async () => {
    const p = props(), view = render(<QuoteWizardAiDialog {...p} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Proponi voce confermata' }));
    state.owner = 'another-user'; view.rerender(<QuoteWizardAiDialog {...p} />);
    expect(screen.getByRole('alert')).toHaveTextContent('account');
    expect(screen.queryByRole('button', { name: 'Proponi voce confermata' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rivedi e applica' })).toBeDisabled(); expect(p.onApply).not.toHaveBeenCalled();
  });
  it('does not retarget an open draft when both the active company and props change', async () => {
    const p = props(), view = render(<QuoteWizardAiDialog {...p} />);
    await screen.findByRole('button', { name: 'Proponi voce confermata' });
    state.company = 'b2000000-0000-4000-a000-000000000002'; view.rerender(<QuoteWizardAiDialog {...p} companyId={state.company} />);
    expect(screen.getByRole('alert')).toHaveTextContent('azienda attiva');
    expect(screen.queryByRole('button', { name: 'Proponi voce confermata' })).not.toBeInTheDocument(); expect(p.onApply).not.toHaveBeenCalled();
  });
  it('keeps the modal and original data on apply failure', async () => {
    const p = props(); p.onApply.mockImplementation(() => { throw new Error('Revisione superata'); }); render(<QuoteWizardAiDialog {...p} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Proponi voce confermata' })); fireEvent.click(screen.getByRole('button', { name: 'Rivedi e applica' })); fireEvent.click(screen.getByRole('button', { name: 'Conferma e applica al preventivo' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Revisione superata'); expect(p.onOpenChange).not.toHaveBeenCalled();
  });
  it('blocks double submit even before the pending React update commits', async () => {
    const p = props(); let finish: () => void = () => {}; p.onApply.mockImplementation(() => new Promise<void>(resolve => { finish = resolve; })); render(<QuoteWizardAiDialog {...p} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Proponi voce confermata' })); fireEvent.click(screen.getByRole('button', { name: 'Rivedi e applica' })); const button = screen.getByRole('button', { name: 'Conferma e applica al preventivo' });
    act(() => { button.click(); button.click(); }); expect(p.onApply).toHaveBeenCalledTimes(1);
    // La chat resta dietro al riepilogo, ferma finché il salvataggio non finisce.
    expect(screen.getByRole('button', { name: 'Proponi voce confermata', hidden: true })).toBeDisabled(); expect(screen.getByRole('button', { name: 'Torna alla chat' })).toBeDisabled(); await act(async () => finish());
  });
  it('keeps an invalid chapter field available to correct instead of trapping the review', async () => {
    const p = props(), review = (doc: ChatDocument, chapters: Record<string, string>) => {
      if (chapters.new === '') throw new Error('Indica un capitolo valido');
      return p.review(doc);
    };
    render(<QuoteWizardAiDialog {...p} review={review} chapters />);
    fireEvent.click(await screen.findByRole('button', { name: 'Proponi voce confermata' })); fireEvent.click(screen.getByRole('button', { name: 'Rivedi e applica' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Capitolo di Demolizione pavimento' }), { target: { value: '' } });
    expect(screen.getByRole('alert')).toHaveTextContent('capitolo valido'); expect(screen.getByRole('button', { name: 'Conferma e applica al preventivo' })).toBeDisabled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Capitolo di Demolizione pavimento' }), { target: { value: 'Preparazione' } });
    expect(screen.getByRole('button', { name: 'Conferma e applica al preventivo' })).toBeEnabled();
  });
});

it('nel computo propone il capitolo di partenza e lascia intatta la voce esistente da prezzare', async () => {
  const esistente = { ...voceVuota(), capitolo: 'Opere murarie', descrizione: 'Ripresa intonaco', costo: '12,30',
    misure: [{ ...misuraVuota(), descrizione: 'Parete nord', formula: '2*3' }] };
  const bozza = { ...bozzaVuota(), titolo: 'Ristrutturazione demo', voci: [esistente] };
  const onApply = vi.fn();
  render(<ComputoSilvioAi open onOpenChange={vi.fn()} bozza={bozza} companyId={state.company} draftId="computo"
    renderPdf={async () => ""} chiavePdf="bozza" capitoloIniziale="Preparazione superfici" onApply={onApply} />);
  expect(await screen.findByText(/capitolo «Preparazione superfici»/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Proponi voce confermata' }));
  fireEvent.click(screen.getByRole('button', { name: 'Rivedi e applica' }));

  const capitolo = screen.getByRole('textbox', { name: 'Capitolo di Demolizione pavimento' });
  expect(capitolo).toHaveValue('Preparazione superfici');
  expect(onApply).not.toHaveBeenCalled();
  fireEvent.change(capitolo, { target: { value: 'Demolizioni' } });
  fireEvent.click(screen.getByRole('button', { name: 'Conferma e applica al preventivo' }));
  await waitFor(() => expect(onApply).toHaveBeenCalledTimes(1));
  const [voci] = onApply.mock.calls[0];
  expect(voci[0]).toEqual(esistente);
  expect(voci[1]).toMatchObject({ capitolo: 'Demolizioni', quantita: '12', prezzo: '18' });
});

describe('all eight computo engines keep their native preview payload', () => {
  it('blocks a foreign project before rendering its PDF or mounting chat', () => {
    const context: NativeComputoAiContext = { module: 'bagni', title: 'Wrong', project: { id: 'project', company_id: 'other' }, media: [] };
    render(<NativeComputoAiDialog context={context} rows={[]} companyId={state.company} projectId="project" open onOpenChange={vi.fn()} onApply={vi.fn()} />);
    expect(screen.getByRole('alert')).toHaveTextContent('altra azienda'); expect(state.dispatch).not.toHaveBeenCalled();
  });
  it.each<NativeComputoModule>(['bagni', 'climatizzazione', 'elettrico', 'termoidraulico', 'pavimenti', 'piscine', 'ristrutturazione', 'tetti'])('%s uses its project snapshot, company, photos and model template', async module => {
    const context: NativeComputoAiContext = { module, title: `Selected ${module}`, project: { id: 'project', company_id: state.company, iva_pct: 10, cliente_nome: 'Cliente sintetico', modello_snapshot: { modelId: 'specific', template: { cover_image_url: '/selected.jpg' } } }, template: { company_id: state.company, cover_image_url: '/base.jpg' }, media: [{ id: 'original-media' }] };
    const apply = vi.fn(); render(<NativeComputoAiDialog context={context} rows={[]} companyId={state.company} projectId="project" open onOpenChange={vi.fn()} onApply={apply} />);
    await waitFor(() => expect(state.dispatch).toHaveBeenCalled()); expect(state.dispatch.mock.calls[0][0]).toBe(module); const payload = state.dispatch.mock.calls[0][1];
    expect(payload.progetto).toEqual(context.project); expect(payload.template).toEqual(context.template); expect(payload.media).toEqual(context.media); expect(payload.computo[0]).toMatchObject({ company_id: state.company, progetto_id: 'project', unita_misura: 'mq', quantita: 12, prezzo_unitario: 18 });
    expect(apply).not.toHaveBeenCalled();
  });
});


describe('Riepilogo reale delle bozze incomplete',()=>{
  it('Rivedi e applica mostra prezzi mancanti come da definire e applica ancora null',async()=>{
    const apply=vi.fn();
    const context:NativeComputoAiContext={module:'bagni',title:'Bozza aperta',project:{id:'project',company_id:state.company,iva_pct:22},media:[]};
    render(<NativeComputoAiDialog context={context} rows={[]} companyId={state.company} projectId="project" open onOpenChange={vi.fn()} onApply={apply}/>);
    fireEvent.click(await screen.findByRole('button',{name:'Trasferisci proposte incomplete nella bozza'}));
    fireEvent.click(screen.getByRole('button',{name:'Rivedi e applica'}));
    const review=screen.getByRole('region',{name:'Riepilogo modifiche prima di applicare'});
    const righe=within(review).getAllByRole('row').filter(row=>within(row).queryByRole('spinbutton',{name:/^Quantità/}));
    expect(righe.map(row=>(within(row).getByRole('spinbutton',{name:/^Quantità/}) as HTMLInputElement).value)).toEqual(['6','19.32']);
    for(const row of righe){expect(within(row).getByRole('spinbutton',{name:/^Prezzo/})).toHaveValue(null);expect(within(row).getByRole('spinbutton',{name:/^Prezzo/})).toHaveAttribute('placeholder','Da definire');}
    expect(review).not.toHaveTextContent('0,00');expect(apply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button',{name:'Conferma e applica al preventivo'}));
    await waitFor(()=>expect(apply).toHaveBeenCalledOnce());
    expect(apply.mock.calls[0][0].map((row:{prezzo_unitario:number|null})=>row.prezzo_unitario)).toEqual([null,null]);
  });
  it('distingue quantità e prezzi null da zero esplicito sia Prima sia Dopo',async()=>{
    const p=props();
    render(<QuoteWizardAiDialog {...p} review={():WizardAiReview=>({pending:0,changes:[
      {id:'missing-before',title:'Quantità da definire',chapter:'Opere',kind:'modifica',before:{quantity:null,unit:'mq',price:null},after:{quantity:0,unit:'mq',price:0}},
      {id:'missing-after',title:'Dati da completare',chapter:'Opere',kind:'modifica',before:{quantity:0,unit:'mq',price:0},after:{quantity:null,unit:'mq',price:null}},
    ]})}/>);
    await screen.findByRole('button',{name:'Proponi voce confermata'});
    fireEvent.click(screen.getByRole('button',{name:'Rivedi e applica'}));
    const review=screen.getByRole('region',{name:'Riepilogo modifiche prima di applicare'});
    const celle=(titolo:string)=>within(within(review).getByText(titolo).closest('tr')!).getAllByRole('cell').map(cella=>cella.textContent!.replace(/\s+/g,' '));
    // N., lavorazione, capitolo, prima, quantità, unità, prezzo…
    expect(celle('Quantità da definire').slice(3,7)).toEqual(['da definire mq × da definire','0','mq','0,00 €']);
    expect(celle('Dati da completare').slice(3,7)).toEqual(['0 mq × 0,00 €','da definire','mq','da definire']);
  });
});


describe('Mandati umani dal decoder al computo generico reale',()=>{
  it.each([false,true])('conserva omaggio o base a corpo nel payload applicato (corpo=%s)',async body=>{
    const bozza=bozzaVuota(),onApply=vi.fn();
    render(<ComputoSilvioAi bozza={bozza} companyId={state.company} draftId="computo" open onOpenChange={vi.fn()} onApply={onApply} renderPdf={async()=>''} chiavePdf="human-mandate"/>);
    fireEvent.click(await screen.findByRole('button',{name:body?'Trasferisci a corpo dichiarato':'Trasferisci omaggio umano'}));
    fireEvent.click(screen.getByRole('button',{name:'Rivedi e applica'}));
    fireEvent.click(screen.getByRole('button',{name:'Conferma e applica al preventivo'}));
    await waitFor(()=>expect(onApply).toHaveBeenCalledOnce());
    const saved=leggiBozzaComputo(JSON.stringify({...bozza,voci:onApply.mock.calls[0][0]}));
    if(body){expect(saved.voci[0]).toMatchObject({corpo:true,prezzo:'9500',progressione_dati:{basePrezzo:'corpo'}});expect(calcolaVoce(saved.voci[0]).importo).toBe(9500);}
    else{expect(saved.voci.map(v=>v.prezzo)).toEqual(['','0']);expect(saved.voci[1].progressione_dati).toMatchObject({trattamento:'omaggio',vendita:{stato:'confermato'}});expect(saved.voci.map(v=>calcolaVoce(v).importo)).toEqual([null,0]);}
  });
});
