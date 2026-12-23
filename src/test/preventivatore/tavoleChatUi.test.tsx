import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { TavolaTecnica } from '@/lib/preventivi/tavoleTecniche';
import type { QuoteChatTransport } from '@/lib/preventivi/quoteChatDocument';
vi.mock('@/lib/prezzario/queries', () => ({ usePrezzarioFonti: () => ({ data: [] as never[], isFetching: false, error: null as Error | null }) }));
vi.mock('@/lib/preventivi/leggiTavolaPdf', () => ({ leggiTavolePdf: vi.fn() }));
import { leggiTavolePdf } from '@/lib/preventivi/leggiTavolaPdf';
import Workspace from '@/components/quotes/dev/QuoteAssistedWorkspace';

const companyId = 'd2000000-0000-4000-a000-000000000002';
const tavola = (n: number): TavolaTecnica => ({ version: 1, id: String(n).repeat(64), name: `tavola-${n}.pdf`, size: 10, page: 1, titolo: `ABACO DELLE PARETI ${n}`, scala: 100, scalaDa: 'barra',
  locali: [{ codice: 'III 030', nome: 'Sala', area: 40, altezza: 2.7 }], tipi: [{ codice: `PAR 0${n}`, descrizione: 'parete divisoria in cartongesso', codiciPrezzo: ['ANP.ARC.001'], spessoreCm: 12.5, altezzaCm: null, sigla: null }],
  misure: [{ tipi: [`PAR 0${n}`], metri: 10, metriTratteggiati: 0, mq: null, pezzi: null, approssimato: false }], avvisi: n === 2 ? ['La scala grafica dà 1:200, il titolo dice 1:100.'] : [] });
const call = () => vi.fn<QuoteChatTransport>().mockImplementation(async r => ({ version: 1, revision: r.revision, turnId: r.turnId, simulated: false, model: 'test', references: [], turn: { version: 1, title: '', message: 'Va bene.', questions: [], warnings: [], searches: [], proposals: [] } }));
const pdf = (n: number) => new File([`%PDF-1.7 ${n}`], `tavola-${n}.pdf`, { type: 'application/pdf' });
const allega = (...files: File[]) => fireEvent.change(screen.getByLabelText('File planimetria'), { target: { files } });
const apri = (transport = call()) => { render(<Workspace companyId={companyId} onBack={vi.fn()} simulated={false} transport={transport} />); return transport; };
afterEach(() => { cleanup(); vi.mocked(leggiTavolePdf).mockReset(); });

describe('Più tavole tecniche nella chat di Silvio', () => {
  it('legge più PDF insieme senza AI e prepara le voci solo quando lo chiedi', async () => {
    vi.mocked(leggiTavolePdf).mockResolvedValueOnce([tavola(1)]).mockResolvedValueOnce([tavola(2)]); const transport = apri();
    allega(pdf(1), pdf(2));
    const riquadro = await screen.findByRole('region', { name: 'Tavole del progetto' });
    await waitFor(() => expect(riquadro).toHaveTextContent('ABACO DELLE PARETI 2'));
    expect(riquadro).toHaveTextContent('ABACO DELLE PARETI 1'); expect(screen.getAllByText(/La scala grafica dà 1:200/)).toHaveLength(1);
    // Due file sono un messaggio solo, coi nomi in fila: non due richieste uguali.
    const richieste = document.querySelectorAll('.quote-lab-message.user'); expect(richieste).toHaveLength(1);
    expect(richieste[0]).toHaveTextContent('Leggi queste 2 tavole'); expect(within(richieste[0] as HTMLElement).getAllByRole('listitem').map(li => li.getAttribute('title'))).toEqual(['tavola-1.pdf', 'tavola-2.pdf']);
    expect(transport).not.toHaveBeenCalled(); expect(screen.queryByText(/PAR 01 · parete/)).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Prepara le voci' }));
    await screen.findByRole('region', { name: 'Voci dalle tavole' });
    expect(document.body.textContent).toContain('PAR 01'); expect(document.body.textContent).toContain('PAR 02');
    // Fatto: il pulsante principale non resta acceso come se mancasse ancora quel passo.
    expect(screen.queryByRole('button', { name: 'Prepara le voci' })).not.toBeInTheDocument(); expect(screen.getByRole('button', { name: 'Aggiorna le voci', hidden: true })).toBeInTheDocument();
    expect(transport).not.toHaveBeenCalled(); expect(screen.getByTestId('live-quote-total')).toHaveTextContent('Importo da determinare');
  });
  it('manda alla conversazione solo il riassunto corto delle tavole', async () => {
    vi.mocked(leggiTavolePdf).mockResolvedValueOnce([tavola(1)]); const transport = apri(); allega(pdf(1));
    await screen.findByRole('region', { name: 'Tavole del progetto' });
    const casella = document.querySelector<HTMLTextAreaElement>('.quote-chat-compose-region textarea')!; fireEvent.change(casella, { target: { value: 'Quante pareti ci sono?' } }); fireEvent.keyDown(casella, { key: 'Enter' });
    await waitFor(() => expect(transport).toHaveBeenCalledOnce());
    const prova = transport.mock.calls[0][0].messages.find(m => m.text.startsWith('TAVOLE TECNICHE'))!.text;
    expect(prova).toContain('PAR 01: 10 m'); expect(prova.length).toBeLessThanOrEqual(2850); expect(JSON.stringify(transport.mock.calls[0][0])).not.toContain('%PDF');
  });
  it('si può togliere una tavola caricata per sbaglio', async () => {
    vi.mocked(leggiTavolePdf).mockResolvedValueOnce([tavola(1)]); apri(); allega(pdf(1));
    await screen.findByRole('region', { name: 'Tavole del progetto' });
    fireEvent.click(await screen.findByRole('button', { name: /Togli .*ABACO DELLE PARETI 1/ }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Tavole del progetto' })).not.toBeInTheDocument());
  });
  it('ignora una lettura arrivata dopo Stop', async () => {
    let fine!: (t: TavolaTecnica[]) => void; vi.mocked(leggiTavolePdf).mockImplementation(() => new Promise(r => { fine = r; })); apri(); allega(pdf(1));
    await waitFor(() => expect(leggiTavolePdf).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByRole('button', { name: /Interrompi/ })); await act(async () => fine([tavola(1)]));
    expect(screen.queryByRole('region', { name: 'Tavole del progetto' })).not.toBeInTheDocument();
  });
});
