import { useEffect, useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AnalisiCostiDialog from '@/components/quotes/AnalisiCostiDialog';
import { analisiVuota, risorsaVuota, type AnalisiCosti, type VoceAnalisi } from '@/lib/preventivi/analisiCosti';
import { ErroreSalvataggioCosti } from '@/lib/preventivi/erroreSalvataggioCosti';

vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('@/components/quotes/StimaCostiPanel', () => ({ default: (): null => null }));
vi.mock('@/components/quotes/ProposteCostiMultiple', () => ({ default: (): null => null }));
vi.mock('@/components/quotes/CalendarioPreventivo', () => ({ default: (): null => null }));
Element.prototype.scrollIntoView = vi.fn();
afterEach(async () => { cleanup(); vi.clearAllMocks(); await new Promise(r => setTimeout(r, 5)); });

const base: VoceAnalisi = { id: 'muri', descrizione: 'Opere murarie', fase: 'Opere', quantita: 10, unita: 'm²', prezzo: 130, vendita: 1300, costoUnitario: null, inclusa: true };
const voci: VoceAnalisi[] = [base, { ...base, id: 'caldaia', descrizione: 'Fornitura caldaia', quantita: 1, unita: 'cad', prezzo: 2600, vendita: 2600 }];
const costo = (prezzo: string) => [{ ...risorsaVuota('altro'), nome: 'Costo complessivo', prezzo, base: 'unitaria' as const, unita: 'm²', fonte: 'Scritto a mano' }];

/** Il dato «sul server», che anche un collega può cambiare: chi salva da una versione vecchia viene rifiutato. */
function archivio(voci: AnalisiCosti['voci'] = {}) {
  const stato = { analisi: { ...analisiVuota(), voci } as AnalisiCosti, versione: 1, lento: 20, attesa: null as Promise<void> | null, guasto: null as Error | null, scritture: 0 };
  return Object.assign(stato, {
    collega: (id: string, prezzo: string) => { stato.analisi = { ...stato.analisi, voci: { ...stato.analisi.voci, [id]: costo(prezzo) } }; stato.versione++; },
    scrivi: (a: AnalisiCosti) => { stato.analisi = a; stato.versione++; stato.scritture++; return stato.versione; },
  });
}
let rilegge = () => {};
function Pagina({ server, chiudi = vi.fn(), aperta = true }: { server: ReturnType<typeof archivio>; chiudi?: () => void; aperta?: boolean }) {
  const [mio, imposta] = useState({ analisi: server.analisi, versione: server.versione });
  useEffect(() => { rilegge = () => imposta({ analisi: server.analisi, versione: server.versione }); }, [server]);
  return <AnalisiCostiDialog title="Prova" numero="P-1" revisione="Bozza" open={aperta} onOpenChange={chiudi} analisi={mio.analisi} voci={voci} imponibile={3900}
    onCompleta={async unisci => {
      if (server.guasto) throw server.guasto;
      const unita = unisci(server.analisi);
      if (unita !== server.analisi) server.scrivi(unita);
    }}
    onRicarica={async () => { if (server.guasto) throw server.guasto; rilegge(); return server.analisi; }}
    onSave={async a => {
      await (server.attesa ?? new Promise(r => setTimeout(r, server.lento)));
      if (server.guasto) throw server.guasto;
      if (server.versione !== mio.versione) throw new ErroreSalvataggioCosti('collega', 'cambiata');
      imposta({ analisi: a, versione: server.scrivi(a) });
    }} />;
}
const campo = (nome = 'Opere murarie') => screen.getByLabelText<HTMLInputElement>(`Costo di ${nome}`);
function scrivi(value: string, nome?: string) {
  fireEvent.focus(campo(nome));
  fireEvent.change(campo(nome), { target: { value } });
  fireEvent.blur(campo(nome));
}

describe('due persone sulla stessa analisi costi', () => {
  it('su righe diverse i costi si uniscono da soli, senza chiedere niente', async () => {
    const server = archivio();
    render(<Pagina server={server} />);
    server.collega('caldaia', '1900');
    scrivi('70');
    await waitFor(() => expect(server.scritture).toBe(1));
    expect(server.analisi.voci.muri[0].prezzo).toBe('70');
    expect(server.analisi.voci.caldaia[0].prezzo).toBe('1900');
    await waitFor(() => expect(campo('Fornitura caldaia').value).toBe('1900,00'));
    expect(screen.queryByText('Non salvato')).toBeNull();
  });
  it('sulla stessa riga chiede, con i due importi nella stessa misura', async () => {
    const server = archivio({ muri: costo('35') });
    render(<Pagina server={server} />);
    server.collega('muri', '37');
    scrivi('38');
    expect(await screen.findByRole('button', { name: 'Quello salvato: 37,00 €/m²' })).toBeTruthy();
    expect(server.scritture).toBe(0);
    fireEvent.click(screen.getByRole('button', { name: 'Il mio: 38,00 €/m²' }));
    await waitFor(() => expect(server.analisi.voci.muri[0].prezzo).toBe('38'));
  });
  it('se il dato del collega arriva da solo prima di «Riprova», non viene sovrascritto senza chiedere', async () => {
    const server = archivio({ muri: costo('26') });
    render(<Pagina server={server} />);
    server.guasto = new Error('rete');
    scrivi('45');
    await screen.findByText('Non salvato');
    server.guasto = null;
    server.collega('muri', '36');
    rilegge();
    await new Promise(r => setTimeout(r, 10));
    fireEvent.click(screen.getByRole('button', { name: 'Riprova' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Quello salvato: 36,00 €/m²' }));
    await waitFor(() => expect(campo().value).toBe('36,00'));
    expect(server.scritture).toBe(0);
    expect(server.analisi.voci.muri[0].prezzo).toBe('36');
  });
  it('se il dato cambia mentre si sta scrivendo nella riga, chiede invece di coprirlo', async () => {
    const server = archivio({ muri: costo('26') });
    render(<Pagina server={server} />);
    fireEvent.focus(campo());
    fireEvent.change(campo(), { target: { value: '45' } });
    server.collega('muri', '36');
    rilegge();
    await new Promise(r => setTimeout(r, 10));
    fireEvent.blur(campo());
    expect(await screen.findByRole('button', { name: 'Il mio: 45,00 €/m²' })).toBeTruthy();
    expect(server.scritture).toBe(0);
  });
  it('risposto alla domanda, un guasto successivo non accusa più il collega', async () => {
    const server = archivio({ muri: costo('35') });
    render(<Pagina server={server} />);
    server.collega('muri', '37');
    scrivi('38');
    await screen.findByRole('button', { name: /Il mio/ });
    scrivi('39');
    await waitFor(() => expect(server.analisi.voci.muri[0].prezzo).toBe('39'));
    server.guasto = new Error('rete');
    scrivi('40');
    expect(await screen.findByRole('button', { name: 'Riprova' })).toBeTruthy();
    expect(screen.queryByText(/Quale tieni/)).toBeNull();
    expect(screen.getByText(/controlla la connessione/)).toBeTruthy();
  });
  it('dal dettaglio unisce il lavoro del collega e si ferma solo se ha toccato gli stessi costi', async () => {
    const server = archivio({ muri: costo('35') });
    render(<Pagina server={server} />);
    fireEvent.click(screen.getByRole('button', { name: 'Opere murarie' }));
    fireEvent.click(await screen.findByRole('button', { name: /Costo complessivo/ }));
    fireEvent.change(await screen.findByDisplayValue('35'), { target: { value: '41' } });
    server.collega('caldaia', '1900');
    fireEvent.click(screen.getByRole('button', { name: 'Salva analisi' }));
    await waitFor(() => expect(server.scritture).toBe(1));
    expect(server.analisi.voci.caldaia[0].prezzo).toBe('1900');
    expect(server.analisi.voci.muri[0].prezzo).toBe('41');
    fireEvent.click(await screen.findByRole('button', { name: /Costo complessivo/ }));
    fireEvent.change(await screen.findByDisplayValue('41'), { target: { value: '42' } });
    server.collega('muri', '50');
    fireEvent.click(screen.getByRole('button', { name: 'Salva analisi' }));
    expect(await screen.findByRole('button', { name: /Quello salvato: 500,00/ })).toBeTruthy();
    expect(server.analisi.voci.muri[0].prezzo).toBe('50');
    fireEvent.click(screen.getByRole('button', { name: /Il mio: 420,00/ }));
    await waitFor(() => expect(server.analisi.voci.muri[0].prezzo).toBe('42'));
  });
});
describe('modifiche fatte mentre arrivano i dati di un collega', () => {
  it('nel dettaglio conta quello che c’era quando si è iniziato, non al clic su Salva', async () => {
    const server = archivio({ muri: costo('26') });
    render(<Pagina server={server} />);
    fireEvent.click(screen.getByRole('button', { name: 'Opere murarie' }));
    fireEvent.click(await screen.findByRole('button', { name: /Costo complessivo/ }));
    fireEvent.change(await screen.findByDisplayValue('26'), { target: { value: '35' } });
    server.collega('muri', '33');
    rilegge();
    await new Promise(r => setTimeout(r, 10));
    fireEvent.click(screen.getByRole('button', { name: 'Salva analisi' }));
    fireEvent.click(await screen.findByRole('button', { name: /Quello salvato: 330,00/ }));
    await waitFor(() => expect(screen.queryByText(/Quale tieni/)).toBeNull());
    expect(server.scritture).toBe(0);
    expect(campo().value).toBe('33,00');
  });
  it('un costo proprio salvato mentre si lavora nel dettaglio non viene attribuito a un collega', async () => {
    const server = archivio({ muri: costo('26') });
    render(<Pagina server={server} />);
    scrivi('31');
    fireEvent.click(screen.getByRole('button', { name: 'Opere murarie' }));
    fireEvent.click(await screen.findByRole('button', { name: /Costo complessivo/ }));
    server.lento = 40;
    fireEvent.change(await screen.findByDisplayValue('31'), { target: { value: '32' } });
    await waitFor(() => expect(server.analisi.voci.muri[0].prezzo).toBe('31'));
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Salva analisi' }).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Salva analisi' }));
    await waitFor(() => expect(server.analisi.voci.muri[0].prezzo).toBe('32'));
    expect(screen.queryByText(/Quale tieni/)).toBeNull();
  });
  it('sulla stessa voce chiede una volta sola, e la risposta nel dettaglio vale anche per la riga', async () => {
    const server = archivio({ muri: costo('35') });
    render(<Pagina server={server} />);
    let arriva = () => {};
    server.attesa = new Promise<void>(r => { arriva = r; });
    scrivi('40');
    fireEvent.click(screen.getByRole('button', { name: 'Opere murarie' }));
    fireEvent.click(await screen.findByRole('button', { name: /Costo complessivo/ }));
    const nelDettaglio = (await screen.findAllByDisplayValue('40')).find(c => c !== campo());
    fireEvent.change(nelDettaglio, { target: { value: '41' } });
    server.collega('muri', '42');
    server.attesa = null;
    arriva();
    await screen.findByText(/Quale tieni/);
    fireEvent.click(screen.getByRole('button', { name: 'Salva analisi' }));
    expect(await screen.findByRole('button', { name: /Il mio: 410,00/ })).toBeTruthy();
    expect(screen.getAllByText(/Quale tieni/)).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /Quello salvato: 420,00/ }));
    await waitFor(() => expect(screen.queryByText(/Quale tieni|non salvat/)).toBeNull());
    expect(server.analisi.voci.muri[0].prezzo).toBe('42');
    expect(campo().value).toBe('42,00');
  });
  it('se un collega cambia una riga ancora in fila, a finestra chiusa vince lui e lo si dice', async () => {
    const server = archivio();
    const { rerender } = render(<Pagina server={server} />);
    scrivi('42');
    scrivi('1900', 'Fornitura caldaia');
    rerender(<Pagina server={server} aperta={false} />);
    server.collega('caldaia', '1800');
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/«Fornitura caldaia»: intanto l’ha cambiato un collega/), expect.anything()));
    expect(server.analisi.voci.caldaia[0].prezzo).toBe('1800');
    expect(server.analisi.voci.muri[0].prezzo).toBe('42');
  });
  it('chiudendo senza aspettare si salvano anche i costi ancora in fila', async () => {
    const server = archivio();
    const { rerender } = render(<Pagina server={server} />);
    scrivi('42');
    scrivi('1900', 'Fornitura caldaia');
    rerender(<Pagina server={server} aperta={false} />);
    await waitFor(() => expect(server.analisi.voci.caldaia?.[0].prezzo).toBe('1900'));
    expect(server.analisi.voci.muri[0].prezzo).toBe('42');
    expect(toast.error).not.toHaveBeenCalled();
  });
});
describe('quando un costo non si può salvare', () => {
  it('dice se è cambiato il permesso, invece di dare la colpa alla rete', async () => {
    const server = archivio();
    server.guasto = new ErroreSalvataggioCosti('permesso', 'no');
    render(<Pagina server={server} />);
    scrivi('70');
    expect(await screen.findByText(/non è più in bozza/)).toBeTruthy();
    const errore = document.getElementById(campo().getAttribute('aria-describedby')!);
    expect(campo().getAttribute('aria-invalid')).toBe('true');
    expect(errore?.textContent).toBe('Non salvato');
  });
  it('se la finestra è già chiusa lo dice con un avviso', async () => {
    const server = archivio();
    const { rerender } = render(<Pagina server={server} />);
    server.guasto = new Error('rete');
    scrivi('70');
    rerender(<Pagina server={server} aperta={false} />);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('Costo non salvato per «Opere murarie»: controlla la connessione'), expect.anything()));
  });
});
