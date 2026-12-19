import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AnalisiCostiDialog from '@/components/quotes/AnalisiCostiDialog';
import { analisiVuota, type AnalisiCosti, type VoceAnalisi } from '@/lib/preventivi/analisiCosti';
vi.mock('@/lib/campo/lingua/LinguaCampo', () => ({ useT: () => (text: string, p?: Record<string, unknown>) => text.replace(/\{(\w+)\}/g, (_, k) => String(p?.[k] ?? '')), intlCampo: () => 'it-IT' }));
vi.mock('@/components/quotes/StimaCostiPanel', () => ({ default: (): null => null }));
vi.mock('@/components/quotes/ProposteCostiMultiple', () => ({ default: (): null => null }));
vi.mock('@/components/quotes/CalendarioPreventivo', () => ({ default: (): null => null }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
afterEach(cleanup);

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
    expect(salvata.voci.caldaia[0]).toMatchObject({ prezzo: '2000', base: 'totale', fonte: 'Stima dal ricarico 30%' });
    expect(salvata.voci.omaggio).toBeUndefined();
  });
});
