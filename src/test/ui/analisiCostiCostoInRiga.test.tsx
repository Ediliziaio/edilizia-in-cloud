import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AnalisiCostiDialog from '@/components/quotes/AnalisiCostiDialog';
import { analisiVuota, analizzaPreventivo, risorsaVuota, type AnalisiCosti, type VoceAnalisi } from '@/lib/preventivi/analisiCosti';
vi.mock('@/lib/campo/lingua/LinguaCampo', () => ({ useT: () => (text: string, p?: Record<string, unknown>) => text.replace(/\{(\w+)\}/g, (_, k) => String(p?.[k] ?? '')), intlCampo: () => 'it-IT' }));
vi.mock('@/components/quotes/StimaCostiPanel', () => ({ default: (): null => null }));
vi.mock('@/components/quotes/ProposteCostiMultiple', () => ({ default: (): null => null }));
vi.mock('@/components/quotes/CalendarioPreventivo', () => ({ default: (): null => null }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
// Radix rimette il fuoco un attimo dopo lo smontaggio: si aspetta, o l'ambiente di prova è già chiuso.
// Il browser finto dei test non sa scorrere la pagina.
Element.prototype.scrollIntoView = vi.fn();
afterEach(async () => { cleanup(); await new Promise(r => setTimeout(r, 5)); });

const base: Pick<VoceAnalisi, 'fase' | 'prezzo' | 'costoUnitario' | 'inclusa'> = { fase: 'Opere edili', prezzo: null, costoUnitario: null, inclusa: true };
const voci: VoceAnalisi[] = [
  { ...base, id: 'muri', descrizione: 'Opere murarie', quantita: 10, unita: 'm²', vendita: 1300 },
  { ...base, id: 'caldaia', descrizione: 'Fornitura caldaia', quantita: 1, unita: 'cad', vendita: 2600 },
  { ...base, id: 'omaggio', descrizione: 'Pulizia in omaggio', quantita: 1, unita: 'cad', vendita: 0 },
];
function apri(analisi: AnalisiCosti = analisiVuota()) {
  const onSave = vi.fn(async (_: AnalisiCosti) => undefined);
  render(<AnalisiCostiDialog title="Prova" numero="P-1" revisione="Bozza" open onOpenChange={vi.fn()} analisi={analisi} voci={voci} imponibile={3900} onSave={onSave} />);
  return onSave;
}

describe('costo scritto nella riga', () => {
  it('salva il costo per unità della voce, senza toccare le altre', async () => {
    const onSave = apri();
    const campo = screen.getByLabelText('Costo di Opere murarie');
    fireEvent.change(campo, { target: { value: '70' } });
    fireEvent.blur(campo);
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const salvata = onSave.mock.calls[0][0];
    expect(Object.keys(salvata.voci)).toEqual(['muri']);
    expect(salvata.voci.muri).toHaveLength(1);
    expect(salvata.voci.muri[0]).toMatchObject({ prezzo: '70', base: 'unitaria', quantita: '1', fonte: 'Scritto a mano' });
  });
  it('una riga senza costo resta «Da completare» anche se ci sono spese generali in percentuale', () => {
    apri({ ...analisiVuota(), voci: { muri: [{ ...risorsaVuota('altro'), nome: 'Costo complessivo', prezzo: '50', base: 'unitaria', unita: 'm²' }] },
      generali: [{ ...risorsaVuota('spese'), nome: 'Spese generali', prezzo: '10', base: 'percentuale' }] });
    const riga = (nome: string) => within(screen.getByLabelText(`Costo di ${nome}`).closest('tr'));
    // Una volta sotto il nome (schermi stretti) e una nella colonna Stato: devono dire la stessa cosa.
    expect(riga('Fornitura caldaia').getAllByText('Da completare')).toHaveLength(2);
    expect(riga('Fornitura caldaia').queryByText('Costi parziali')).toBeNull();
  });
  it('non salva un testo che non è un numero', async () => {
    const onSave = apri();
    const campo = screen.getByLabelText('Costo di Opere murarie');
    fireEvent.change(campo, { target: { value: 'boh' } });
    fireEvent.blur(campo);
    await new Promise(r => setTimeout(r, 20));
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe('ricarico unico', () => {
  it('calcola il costo dal prezzo di vendita solo per le voci senza costo e con un prezzo', async () => {
    const giaFatta = { ...analisiVuota(), voci: { muri: [{ id: '11111111-1111-4111-8111-111111111111', tipo: 'altro' as const, nome: 'Costo complessivo', unita: 'm²', quantita: '1', fattore: '1', prezzo: '70', base: 'unitaria' as const, fonte: 'Scritto a mano' }] } };
    const onSave = apri(giaFatta);
    fireEvent.change(screen.getByLabelText('Ricarico in percentuale'), { target: { value: '30' } });
    fireEvent.click(screen.getByRole('button', { name: 'Applica alle voci senza costo' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const salvata = onSave.mock.calls[0][0];
    expect(salvata.voci.muri[0].prezzo).toBe('70');
    expect(salvata.voci.caldaia[0]).toMatchObject({ prezzo: '2000', base: 'unitaria', fonte: 'Stima dal ricarico 30%' });
    expect(salvata.voci.omaggio).toBeUndefined();
  });
  it('per le voci a misura salva il costo per unità, così segue la quantità', async () => {
    const onSave = apri();
    fireEvent.click(screen.getByRole('button', { name: 'Applica alle voci senza costo' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    const muri = onSave.mock.calls[0][0].voci.muri;
    expect(muri[0]).toMatchObject({ prezzo: '100', base: 'unitaria', fonte: 'Stima dal ricarico 30%' });
    const costo = (quantita: number) => analizzaPreventivo({ ...analisiVuota(), voci: { muri } }, [{ ...voci[0], quantita }], 1300).righe[0].costo;
    expect(costo(10)).toBe(100000);
    expect(costo(12)).toBe(120000);
  });
});

it('con un costo comune incompleto conta solo le voci davvero senza costo', () => {
  const costo = (id: string, prezzo: string) => ({ ...risorsaVuota('altro'), id, nome: 'Costo', quantita: '1', base: 'totale' as const, prezzo });
  const comuni = [costo('g', '')];
  apri({ ...analisiVuota(), generali: comuni, voci: { muri: [costo('a', '100')], omaggio: [costo('b', '10')] } });
  expect(screen.getByText(/Manca solo il costo di «Fornitura caldaia»/)).toBeTruthy();
  cleanup();
  apri({ ...analisiVuota(), generali: comuni, voci: { muri: [costo('a', '100')], caldaia: [costo('c', '50')], omaggio: [costo('b', '10')] } });
  expect(screen.getByText(/Manca un prezzo nei costi comuni/)).toBeTruthy();
});

describe('modifiche non salvate', () => {
  function modifica() {
    const chiudi = vi.fn(), onSave = vi.fn(async (_: AnalisiCosti) => undefined);
    render(<AnalisiCostiDialog title="Prova" numero="P-1" revisione="Bozza" open onOpenChange={chiudi} analisi={analisiVuota()} voci={voci} imponibile={3900} voceIniziale="muri" onSave={onSave} />);
    fireEvent.click(screen.getByRole('button', { name: 'Inserisci costo a corpo' }));
    return { chiudi, onSave };
  }
  it('chiudendo la finestra chiede, e non butta via niente finché non si sceglie', () => {
    const { chiudi, onSave } = modifica();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(chiudi).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Continua a modificare' }));
    expect(screen.getByText('Costo a corpo')).toBeTruthy();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Esci senza salvare' }));
    expect(chiudi).toHaveBeenCalledWith(false);
    expect(onSave).not.toHaveBeenCalled();
  });
  it('«Salva ed esci» dal dettaglio salva e chiude solo il dettaglio', async () => {
    const { chiudi, onSave } = modifica();
    fireEvent.click(screen.getByRole('button', { name: 'Chiudi dettaglio' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salva ed esci' }));
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Dettaglio costi' })).toBeNull());
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(chiudi).not.toHaveBeenCalled();
  });
  it('senza modifiche si chiude subito', () => {
    const chiudi = vi.fn();
    render(<AnalisiCostiDialog title="Prova" numero="P-1" revisione="Bozza" open onOpenChange={chiudi} analisi={analisiVuota()} voci={voci} imponibile={3900} voceIniziale="muri" onSave={vi.fn()} />);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(chiudi).toHaveBeenCalledWith(false);
  });
});

describe('scrivere i costi uno dopo l’altro', () => {
  function Pagina({ salva, chiudi }: { salva: (a: AnalisiCosti) => Promise<void>; chiudi: () => void }) {
    const [analisi, cambia] = useState(analisiVuota());
    return <AnalisiCostiDialog title="Prova" numero="P-1" revisione="Bozza" open onOpenChange={chiudi} analisi={analisi} voci={voci} imponibile={3900}
      onSave={async a => { await salva(a); cambia(a); }} />;
  }
  it('Invio passa al costo dopo e nessun costo si perde mentre il primo si salva', async () => {
    const attese: Array<() => void> = [];
    const salva = vi.fn((_: AnalisiCosti) => new Promise<void>(ok => attese.push(ok)));
    const chiudi = vi.fn();
    render(<Pagina salva={salva} chiudi={chiudi} />);
    const muri = screen.getByLabelText('Costo di Opere murarie');
    const caldaia = screen.getByLabelText<HTMLInputElement>('Costo di Fornitura caldaia');
    muri.focus();
    fireEvent.change(muri, { target: { value: '70' } });
    fireEvent.keyDown(muri, { key: 'Enter' });
    expect(document.activeElement).toBe(caldaia);
    await waitFor(() => expect(salva).toHaveBeenCalledTimes(1));
    expect(caldaia.disabled).toBe(false);
    fireEvent.change(caldaia, { target: { value: '1500' } });
    fireEvent.keyDown(caldaia, { key: 'Enter' });
    // Si chiede di chiudere mentre i costi sono in viaggio: aspetta che arrivino.
    fireEvent.click(screen.getByRole('button', { name: 'Chiudi' }));
    fireEvent.click(screen.getByRole('button', { name: 'Chiudi' }));
    expect(chiudi).not.toHaveBeenCalled();
    attese[0]();
    await waitFor(() => expect(salva).toHaveBeenCalledTimes(2));
    expect(Object.keys(salva.mock.calls[1][0].voci).sort()).toEqual(['caldaia', 'muri']);
    expect(chiudi).not.toHaveBeenCalled();
    attese[1]();
    await waitFor(() => expect(chiudi).toHaveBeenCalledTimes(1));
  });
  it('se il salvataggio non riesce il costo resta segnato, si riprova e non si esce senza saperlo', async () => {
    const salva = vi.fn(async (_: AnalisiCosti): Promise<void> => { throw new Error('Analisi non salvata.'); });
    const chiudi = vi.fn();
    render(<Pagina salva={salva} chiudi={chiudi} />);
    const muri = screen.getByLabelText<HTMLInputElement>('Costo di Opere murarie');
    fireEvent.change(muri, { target: { value: '70' } });
    fireEvent.blur(muri);
    await screen.findByText('Non salvato');
    expect(muri.value).toBe('70');
    fireEvent.click(screen.getByRole('button', { name: 'Chiudi' }));
    fireEvent.click(screen.getByRole('button', { name: 'Chiudi' }));
    expect(chiudi).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Esci senza salvare' })).toBeTruthy();
    salva.mockImplementation(async () => undefined);
    fireEvent.click(screen.getByRole('button', { name: 'Riprova' }));
    await waitFor(() => expect(chiudi).toHaveBeenCalledTimes(1));
    expect(salva.mock.calls.at(-1)![0].voci.muri[0].prezzo).toBe('70');
  });
  it('ripensandoci mentre il costo è in viaggio vale l’ultimo scritto, anche se è quello di prima', async () => {
    const attese: Array<() => void> = [];
    const salva = vi.fn((_: AnalisiCosti) => new Promise<void>(ok => attese.push(ok)));
    render(<Pagina salva={salva} chiudi={vi.fn()} />);
    const muri = screen.getByLabelText<HTMLInputElement>('Costo di Opere murarie');
    const scrivi = (value: string) => { fireEvent.change(muri, { target: { value } }); fireEvent.blur(muri); };
    scrivi('80');
    await waitFor(() => expect(salva).toHaveBeenCalledTimes(1));
    scrivi('');
    attese[0]();
    await waitFor(() => expect(salva).toHaveBeenCalledTimes(2));
    expect(salva.mock.calls[1][0].voci.muri).toEqual([]);
    expect(muri.value).toBe('');
    attese[1]();
    await new Promise(r => setTimeout(r, 20));
    expect(muri.value).toBe('');
  });
  it('cliccando fuori dalla finestra il costo che si stava scrivendo si salva prima di chiudere', async () => {
    const salva = vi.fn(async (_: AnalisiCosti) => undefined);
    const chiudi = vi.fn();
    render(<Pagina salva={salva} chiudi={chiudi} />);
    const muri = screen.getByLabelText<HTMLInputElement>('Costo di Opere murarie');
    muri.focus();
    fireEvent.change(muri, { target: { value: '1.500' } });
    await new Promise(r => setTimeout(r, 5));
    fireEvent.pointerDown(document.body);
    fireEvent.click(document.body);
    await waitFor(() => expect(chiudi).toHaveBeenCalledTimes(1));
    expect(salva).toHaveBeenCalledTimes(1);
    // «1.500» sono millecinquecento, non uno e mezzo.
    expect(salva.mock.calls[0][0].voci.muri[0].prezzo).toBe('1500');
  });
  it('se mentre aspetta di chiudere si torna a scrivere, la finestra resta aperta', async () => {
    const attese: Array<() => void> = [];
    const chiudi = vi.fn();
    render(<Pagina salva={() => new Promise<void>(ok => attese.push(ok))} chiudi={chiudi} />);
    const muri = screen.getByLabelText('Costo di Opere murarie');
    fireEvent.change(muri, { target: { value: '70' } });
    fireEvent.blur(muri);
    fireEvent.click(screen.getByRole('button', { name: 'Chiudi' }));
    expect(screen.getByText('Salvo l’ultimo costo, poi chiudo…')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Costo di Fornitura caldaia'), { target: { value: '15' } });
    await waitFor(() => expect(attese).toHaveLength(1));
    attese[0]();
    await new Promise(r => setTimeout(r, 20));
    expect(chiudi).not.toHaveBeenCalled();
  });
  it('«Applica» premuto subito dopo aver scritto un costo parte coi dati aggiornati', async () => {
    const attese: Array<() => void> = [];
    const salva = vi.fn((_: AnalisiCosti) => new Promise<void>(ok => attese.push(ok)));
    render(<Pagina salva={salva} chiudi={vi.fn()} />);
    const muri = screen.getByLabelText('Costo di Opere murarie');
    fireEvent.change(muri, { target: { value: '70' } });
    fireEvent.blur(muri);
    fireEvent.click(screen.getByRole('button', { name: 'Applica alle voci senza costo' }));
    await waitFor(() => expect(salva).toHaveBeenCalledTimes(1));
    attese[0]();
    await waitFor(() => expect(salva).toHaveBeenCalledTimes(2));
    expect(salva.mock.calls[1][0].voci.muri[0].prezzo).toBe('70');
    expect(salva.mock.calls[1][0].voci.caldaia[0].prezzo).toBe('2000');
    attese[1]();
    await new Promise(r => setTimeout(r, 20));
  });
  it('un costo corretto dal dettaglio dopo un salvataggio fallito non viene più riscritto da «Riprova»', async () => {
    const salva = vi.fn(async (_: AnalisiCosti): Promise<void> => { throw new Error('rete'); });
    render(<Pagina salva={salva} chiudi={vi.fn()} />);
    const muri = screen.getByLabelText('Costo di Opere murarie');
    fireEvent.change(muri, { target: { value: '25' } });
    fireEvent.blur(muri);
    await screen.findByText('Non salvato');
    // Cercando altro la riga sparisce: quando torna deve avere ancora quello che si era scritto.
    const cerca = screen.getByPlaceholderText('Cerca lavorazione…');
    fireEvent.change(cerca, { target: { value: 'caldaia' } });
    expect(screen.queryByLabelText('Costo di Opere murarie')).toBeNull();
    fireEvent.change(cerca, { target: { value: '' } });
    expect(screen.getByLabelText<HTMLInputElement>('Costo di Opere murarie').value).toBe('25,00');
    salva.mockImplementation(async () => undefined);
    // Provare a uscire e poi rimettersi al lavoro: l'avviso di uscita non deve ricomparire da solo.
    fireEvent.click(screen.getByRole('button', { name: 'Chiudi' }));
    fireEvent.click(screen.getByRole('button', { name: 'Opere murarie' }));
    fireEvent.click(await screen.findByRole('button', { name: /Costo complessivo/ }));
    fireEvent.change(await screen.findByDisplayValue('25'), { target: { value: '26' } });
    expect(screen.queryByText('Hai modifiche non salvate.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Salva analisi' }));
    await waitFor(() => expect(screen.queryByText('Non salvato')).toBeNull());
    expect(salva.mock.calls.at(-1)![0].voci.muri[0].prezzo).toBe('26');
    expect(screen.queryByRole('button', { name: 'Riprova' })).toBeNull();
  });
  it('Esc annulla il costo che si sta scrivendo senza chiudere la finestra', async () => {
    const salva = vi.fn(async (_: AnalisiCosti) => undefined);
    const chiudi = vi.fn();
    render(<Pagina salva={salva} chiudi={chiudi} />);
    const muri = screen.getByLabelText<HTMLInputElement>('Costo di Opere murarie');
    fireEvent.change(muri, { target: { value: '70' } });
    fireEvent.keyDown(muri, { key: 'Escape' });
    expect(muri.value).toBe('');
    expect(chiudi).not.toHaveBeenCalled();
    fireEvent.keyDown(muri, { key: 'Escape' });
    expect(chiudi).toHaveBeenCalledTimes(1);
  });
});

describe('margine onesto', () => {
  const costo = (id: string, prezzo: string, fonte = 'Scritto a mano') => [{ ...risorsaVuota('altro'), id, nome: 'Costo', base: 'totale' as const, prezzo, fonte }];
  it('finché manca un costo mostra il margine delle lavorazioni complete', () => {
    apri({ ...analisiVuota(), voci: { muri: costo('a', '1000'), omaggio: costo('b', '0') } });
    expect(screen.getByText('Margine fin qui').nextElementSibling?.textContent).toMatch(/300,00/);
    expect(screen.queryByText('Margine previsto')).toBeNull();
  });
  it('dice quando i costi vengono dal ricarico e non da costi veri', () => {
    apri({ ...analisiVuota(), voci: { muri: costo('a', '1000', 'Stima dal ricarico 30%'), caldaia: costo('c', '2000', 'Stima dal ricarico 30%'), omaggio: costo('b', '0') } });
    expect(screen.getByText('Margine indicativo')).toBeTruthy();
    expect(screen.getByText(/2 costi su 3 vengono dal ricarico/)).toBeTruthy();
  });
  it('nel dettaglio il margine si aggiorna mentre si scrive, prima di salvare', async () => {
    const onSave = apri();
    fireEvent.click(screen.getByRole('button', { name: /Opere murarie$/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Inserisci costo a corpo' }));
    fireEvent.change(screen.getByLabelText('Costo unitario € risorsa 1'), { target: { value: '1000' } });
    const pannello = screen.getByRole('region', { name: 'Dettaglio costi' });
    expect(within(pannello).getByText('Margine').nextElementSibling?.textContent).toMatch(/300,00/);
    expect(onSave).not.toHaveBeenCalled();
  });
  it('trova con un clic le lavorazioni in perdita', () => {
    apri({ ...analisiVuota(), voci: { muri: costo('a', '1500'), caldaia: costo('c', '2000') } });
    fireEvent.click(screen.getByRole('button', { name: 'In perdita 1' }));
    expect(screen.getByRole('button', { name: /Opere murarie$/ })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Fornitura caldaia$/ })).toBeNull();
  });
  it('completato l’ultimo costo il filtro si spegne e torna tutto l’elenco', () => {
    const pagina = (voci2: AnalisiCosti['voci']) => <AnalisiCostiDialog title="Prova" numero="P-1" revisione="Bozza" open onOpenChange={vi.fn()} analisi={{ ...analisiVuota(), voci: voci2 }} voci={voci} imponibile={3900} onSave={vi.fn()} />;
    const quasi = { muri: costo('a', '1000'), caldaia: costo('c', '2000') };
    const { rerender } = render(pagina(quasi));
    fireEvent.click(screen.getByRole('button', { name: 'Da completare 1' }));
    expect(screen.queryByRole('button', { name: /Opere murarie$/ })).toBeNull();
    rerender(pagina({ ...quasi, omaggio: costo('b', '0') }));
    expect(screen.getByRole('button', { name: /Opere murarie$/ })).toBeTruthy();
    expect(screen.queryByText('Nessuna lavorazione da mostrare.')).toBeNull();
  });
  it('la quota dei costi comuni si legge a fianco e il conto della riga torna', () => {
    const muri = [{ ...risorsaVuota('altro'), id: 'a', nome: 'Costo', base: 'unitaria' as const, prezzo: '70', fonte: 'Scritto a mano' }];
    apri({ ...analisiVuota(), generali: costo('g', '390'), voci: { muri, caldaia: costo('c', '2000'), omaggio: costo('b', '0') } });
    const riga = screen.getByLabelText('Costo di Opere murarie').closest('tr')!;
    expect(riga.textContent).toMatch(/× 10 m² = 700,00/);
    expect(riga.textContent).toMatch(/\+ 1\d\d,\d\d.€ comuni/);
  });
  it('le spese generali in percentuale si aggiungono con un clic e il totale segue mentre si scrive', async () => {
    const onSave = apri({ ...analisiVuota(), voci: { muri: costo('a', '1000'), caldaia: costo('c', '2000'), omaggio: costo('b', '0') } });
    fireEvent.click(screen.getByRole('button', { name: 'Costi della fase Opere edili' }));
    fireEvent.click(screen.getByRole('button', { name: 'Spese generali in %' }));
    fireEvent.change(screen.getByLabelText('Percentuale risorsa 1'), { target: { value: '10' } });
    expect(screen.getByText('Costo comune').nextElementSibling?.textContent).toMatch(/300,00/);
    fireEvent.click(screen.getByRole('button', { name: 'Salva analisi' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0].fasi['Opere edili'][0]).toMatchObject({ tipo: 'spese', base: 'percentuale', prezzo: '10' });
  });
  it('nelle voci in percentuale si scrive il costo totale, non un costo per ogni euro', async () => {
    const onSave = vi.fn(async (_: AnalisiCosti) => undefined);
    render(<AnalisiCostiDialog title="Prova" numero="P-1" revisione="Bozza" open onOpenChange={vi.fn()} analisi={analisiVuota()} imponibile={1000}
      voci={[{ ...voci[0], id: 'oneri', descrizione: 'Oneri di cantiere', unita: '%', quantita: 10000, vendita: 1000 }]} onSave={onSave} />);
    const campo = screen.getByLabelText('Costo di Oneri di cantiere');
    fireEvent.change(campo, { target: { value: '500' } });
    fireEvent.blur(campo);
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0][0].voci.oneri[0]).toMatchObject({ prezzo: '500', base: 'totale' });
  });
  it('senza tutti i prezzi di vendita non dice di quanto alzare o scontare', async () => {
    render(<AnalisiCostiDialog title="Prova" numero="P-1" revisione="Bozza" open onOpenChange={vi.fn()} imponibile={1300} onSave={vi.fn()}
      analisi={{ ...analisiVuota(), voci: { muri: costo('a', '1000'), caldaia: costo('c', '2000'), omaggio: costo('b', '0') } }}
      voci={voci.map(v => v.id === 'caldaia' ? { ...v, vendita: null } : v)} />);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Altro' }), { key: 'Enter' });
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Simula totale' }));
    expect(await screen.findByText(/Mancano dei prezzi di vendita/)).toBeTruthy();
    expect(screen.queryByText(/devi aumentare il prezzo/)).toBeNull();
  });
  it('se un collega ha salvato nel frattempo, «Riprova» tiene i suoi costi e aggiunge il proprio', async () => {
    const salvati = vi.fn();
    function Condivisa() {
      const [analisi, imposta] = useState(analisiVuota());
      const [aggiornata, segna] = useState(false);
      return <AnalisiCostiDialog title="Prova" numero="P-1" revisione="Bozza" open onOpenChange={vi.fn()} imponibile={3900} voci={voci} analisi={analisi}
        onRicarica={async () => { const nuova = { ...analisiVuota(), voci: { caldaia: costo('c', '1900') } }; imposta(nuova); segna(true); return nuova; }}
        onSave={async a => { if (!aggiornata) throw new Error('L’analisi è cambiata nel frattempo.'); salvati(a); imposta(a); }} />;
    }
    render(<Condivisa />);
    const muri = screen.getByLabelText('Costo di Opere murarie');
    fireEvent.change(muri, { target: { value: '70' } });
    fireEvent.blur(muri);
    fireEvent.click(await screen.findByRole('button', { name: 'Riprova' }));
    await waitFor(() => expect(salvati).toHaveBeenCalledTimes(1));
    expect(salvati.mock.calls[0][0].voci.muri[0].prezzo).toBe('70');
    expect(salvati.mock.calls[0][0].voci.caldaia[0].prezzo).toBe('1900');
    await waitFor(() => expect(screen.queryByText('Non salvato')).toBeNull());
  });
  it('se il collega ha cambiato proprio quella riga, chiede quale costo tenere', async () => {
    const salvati = vi.fn();
    function Condivisa() {
      const [analisi, imposta] = useState(analisiVuota());
      const [aggiornata, segna] = useState(false);
      return <AnalisiCostiDialog title="Prova" numero="P-1" revisione="Bozza" open onOpenChange={vi.fn()} imponibile={3900} voci={voci} analisi={analisi}
        onRicarica={async () => { const nuova = { ...analisiVuota(), voci: { muri: costo('m', '900') } }; imposta(nuova); segna(true); return nuova; }}
        onSave={async a => { if (!aggiornata) throw new Error('L’analisi è cambiata nel frattempo.'); salvati(a); imposta(a); }} />;
    }
    render(<Condivisa />);
    const muri = screen.getByLabelText('Costo di Opere murarie');
    fireEvent.change(muri, { target: { value: '70' } });
    fireEvent.blur(muri);
    fireEvent.click(await screen.findByRole('button', { name: 'Riprova' }));
    const mio = await screen.findByRole('button', { name: /Il mio: 700,00/ });
    expect(screen.getByRole('button', { name: /Quello salvato: 900,00/ })).toBeTruthy();
    expect(salvati).not.toHaveBeenCalled();
    fireEvent.click(mio);
    await waitFor(() => expect(salvati).toHaveBeenCalledTimes(1));
    expect(salvati.mock.calls[0][0].voci.muri[0].prezzo).toBe('70');
    await waitFor(() => expect(screen.queryByText('Non salvato')).toBeNull());
  });
});
