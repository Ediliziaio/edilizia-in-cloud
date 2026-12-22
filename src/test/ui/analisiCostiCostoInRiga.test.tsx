import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AnalisiCostiDialog from '@/components/quotes/AnalisiCostiDialog';
import { analisiVuota, analizzaPreventivo, risorsaVuota, type AnalisiCosti, type VoceAnalisi } from '@/lib/preventivi/analisiCosti';
vi.mock('@/lib/campo/lingua/LinguaCampo', () => ({ useT: () => (text: string, p?: Record<string, unknown>) => text.replace(/\{(\w+)\}/g, (_, k) => String(p?.[k] ?? '')), intlCampo: () => 'it-IT' }));
vi.mock('@/components/quotes/StimaCostiPanel', () => ({ default: (): null => null }));
vi.mock('@/components/quotes/ProposteCostiMultiple', () => ({ default: (): null => null }));
vi.mock('@/components/quotes/CalendarioPreventivo', () => ({ default: (): null => null }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
// Radix rimette il fuoco un attimo dopo lo smontaggio: si aspetta, o l'ambiente di prova è già chiuso.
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
  expect(screen.getByText(/Manca il costo di 1 lavorazione su 3/)).toBeTruthy();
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
