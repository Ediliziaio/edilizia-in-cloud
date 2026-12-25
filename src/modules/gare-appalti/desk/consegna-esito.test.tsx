import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { GareDocument, Participation, Tender, Workspace } from '../types';
import { Consegna } from './Consegna';
import { Esito } from './Esito';

const env = vi.hoisted(() => ({ rpc: vi.fn(), upload: vi.fn(), update: vi.fn(), buildExport: vi.fn(), edit: true, data: {} as Workspace, revisione: 9 }));
vi.mock('../api', () => ({ downloadBlob: vi.fn() }));
vi.mock('../WorkspaceContext', () => ({ useWorkspace: () => ({ canEdit: env.edit, data: env.data, refresh: vi.fn(async () => {}), api: { companyId: 'c', upload: env.upload, update: env.update, buildExport: env.buildExport, exportBlob: vi.fn(), client: { rpc: env.rpc, from: () => ({ select: () => ({ eq: () => ({ single: async () => ({ data: { revision: env.revisione }, error: null as unknown }) }) }) }) } } }) }));
const p = { id: 'p', tender_id: 't', stage: 'in_revisione', revision: 4, responsible: 'Anna' } as Participation;
const t = { id: 't', title: 'Scuola' } as Tender;
const offerta = { id: 'd', tender_id: 't', participation_id: 'p', category: 'economica', name: 'Offerta.pdf', status: 'approvato' } as GareDocument;
const pacchetto = { id: 'e', participation_id: 'p', draft: false, created_at: '2026-12-20T09:00:00Z', manifest: { documents: [{ id: 'd' }] } };
const run = async (azione: () => Promise<unknown>) => { await azione(); };
const mostra = (nodo: React.ReactNode) => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>{nodo}</MemoryRouter></QueryClientProvider>);
const consegna = (part = p, blockers: string[] = []) => mostra(<Consegna participation={part} tender={t} blockers={{ data: blockers, isPending: false, isError: false }} busy={false} run={run}/>);
beforeEach(() => {
 vi.clearAllMocks(); env.edit = true; env.rpc.mockResolvedValue({ data: 'x', error: null }); env.upload.mockResolvedValue({ id: 'ric' }); env.update.mockResolvedValue({}); env.buildExport.mockResolvedValue({ blob: new Blob(), name: 'f.zip' });
 env.data = { documents: [offerta], exports: [], submissions: [], submissionLots: [], journeys: [], lots: [{ id: 'l', tender_id: 't', code: '1', title: 'Unico' }], participationLots: [{ participation_id: 'p', lot_id: 'l' }] } as unknown as Workspace;
});
afterEach(cleanup);

it('con controlli aperti non si prepara il pacchetto né si registra l’invio', () => {
 consegna(p, ['Garanzia da allegare']);
 expect(screen.getByText('Resta 1 cosa da chiudere: è in «Cosa manca».')).toBeInTheDocument();
 expect(screen.getByRole('button', { name: 'Prepara il pacchetto' })).toBeDisabled();
 expect(screen.getByRole('button', { name: 'Registra l’invio' })).toBeDisabled();
});
it('prepara il pacchetto finale dopo aver segnato la pratica pronta', async () => {
 consegna(); fireEvent.click(screen.getByRole('button', { name: 'Prepara il pacchetto' }));
 await waitFor(() => expect(env.buildExport).toHaveBeenCalledWith('p', false));
 expect(env.update).toHaveBeenCalledWith('participations', 'p', { stage: 'pronta' }, 4);
});
it('se un file è cambiato dopo il pacchetto chiede di rifarlo', () => {
 env.data.exports = [pacchetto] as unknown as Workspace['exports'];
 env.data.documents = [{ ...offerta, id: 'nuovo' }]; consegna();
 expect(screen.getByText('La pratica è cambiata dopo l’ultimo pacchetto: va rifatto.')).toBeInTheDocument();
 expect(screen.getByRole('button', { name: 'Registra l’invio' })).toBeDisabled();
});
it('registra l’invio con la ricevuta caricata e la revisione riletta', async () => {
 env.data.exports = [pacchetto] as unknown as Workspace['exports'];
 consegna(); fireEvent.click(screen.getByRole('button', { name: 'Registra l’invio' }));
 const d = within(screen.getByRole('dialog'));
 fireEvent.change(d.getByLabelText('Protocollo del portale'), { target: { value: 'PROT-1' } });
 // jsdom non mette nel modulo un file scelto da una prova: lo si dà alla lettura del campo.
 const leggi = FormData.prototype.get, file = new File(['x'], 'ricevuta.pdf');
 const spia = vi.spyOn(FormData.prototype, 'get').mockImplementation(function (this: FormData, campo: string) { return campo === 'ricevuta' ? file : leggi.call(this, campo); });
 fireEvent.click(d.getByRole('checkbox')); fireEvent.submit(d.getByRole('button', { name: 'Registra l’invio' }).closest('form')!);
 await waitFor(() => expect(env.rpc).toHaveBeenCalledWith('gare_record_lot_submission', expect.objectContaining({ pid: 'p', package_id: 'e', lot_ids: ['l'], receipt: 'ric', reference: 'PROT-1', expected_revision: 9 })));
 spia.mockRestore();
 expect(env.upload.mock.calls[0][1]).toMatchObject({ category: 'ricevuta', participation_id: 'p' });
});
it('«Vinta» e «Persa» aspettano l’invio registrato', () => {
 mostra(<Esito participation={p}/>);
 expect(screen.getByRole('button', { name: 'Vinta' })).toBeDisabled();
 expect(screen.getByRole('button', { name: 'Annullata dall’ente' })).toBeEnabled();
});
it('registra la vittoria con l’importo scritto all’italiana', async () => {
 mostra(<Esito participation={{ ...p, stage: 'presentata' }}/>);
 fireEvent.click(screen.getByRole('button', { name: 'Vinta' }));
 fireEvent.change(screen.getByLabelText('Importo aggiudicato (€)'), { target: { value: '398.500,50' } });
 fireEvent.change(screen.getByLabelText(/Due parole/), { target: { value: 'Primi in graduatoria' } });
 fireEvent.submit(screen.getByRole('button', { name: 'Registra l’esito' }).closest('form')!);
 await waitFor(() => expect(env.rpc).toHaveBeenCalledWith('gare_registra_esito', { pid: 'p', tipo: 'vinta', source_id: null, note: 'Primi in graduatoria', importo: 398500.5, expected_revision: 4 }));
});
it('la gara vinta porta alla commessa, e poi la riapre', () => {
 const vinta = { ...p, stage: 'esito', esito_tipo: 'vinta', importo_aggiudicato: 398500.5, outcome: 'Primi' } as Participation;
 const { unmount } = mostra(<Esito participation={vinta}/>);
 expect(screen.getByRole('link', { name: 'Crea la commessa' })).toHaveAttribute('href', '/azienda/ordini/nuovo?gara=p');
 unmount(); mostra(<Esito participation={{ ...vinta, order_id: 'o' }}/>);
 expect(screen.getByRole('link', { name: 'Apri la commessa' })).toHaveAttribute('href', '/azienda/ordini/o');
});
