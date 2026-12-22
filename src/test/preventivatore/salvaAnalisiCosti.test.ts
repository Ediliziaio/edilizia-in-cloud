import { beforeEach, describe, expect, it, vi } from 'vitest';
import { analisiVuota } from '@/lib/preventivi/analisiCosti';
import { motivoMancato } from '@/lib/preventivi/erroreSalvataggioCosti';

type Risposta = { data: { versione: number } | null; error: { code: string } | null };
const risposte: Risposta[] = [];
const richieste: string[] = [];
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: () => {
  const catena: Record<string, unknown> = {};
  for (const passo of ['select', 'eq']) catena[passo] = () => catena;
  for (const scrittura of ['update', 'insert']) catena[scrittura] = () => { richieste.push(scrittura); return catena; };
  for (const fine of ['single', 'maybeSingle']) catena[fine] = async () => risposte.shift();
  return catena;
} } }));
import { salvaAnalisiCostiPreventivo } from '@/hooks/useAnalisiCostiPreventivo';

const ambito = { companyId: 'a', tipo: 'computo' as const, id: 'd' };
const salva = (versione: number) => salvaAnalisiCostiPreventivo(ambito, analisiVuota(), versione);
const motivo = (versione: number) => salva(versione).then(() => 'salvato', motivoMancato);
beforeEach(() => { risposte.length = 0; richieste.length = 0; });

describe('perché i costi non si sono salvati', () => {
  it('salvataggio riuscito: restituisce la versione nuova', async () => {
    risposte.push({ data: { versione: 4 }, error: null });
    expect(await salva(3)).toBe(4);
    expect(richieste).toEqual(['update']);
  });
  it('la versione è andata avanti: ha salvato un collega', async () => {
    risposte.push({ data: null, error: null }, { data: { versione: 4 }, error: null });
    expect(await motivo(3)).toBe('collega');
  });
  it('la versione è la stessa ma il database rifiuta: non si può più modificare', async () => {
    risposte.push({ data: null, error: null }, { data: { versione: 3 }, error: null });
    expect(await motivo(3)).toBe('permesso');
  });
  it('l’analisi non si vede più: è stato tolto il permesso, non è un collega', async () => {
    risposte.push({ data: null, error: null }, { data: null, error: null });
    expect(await motivo(3)).toBe('permesso');
  });
  it('primo salvataggio in due nello stesso momento: collega, non errore', async () => {
    risposte.push({ data: null, error: { code: '23505' } }, { data: { versione: 1 }, error: null });
    expect(await motivo(0)).toBe('collega');
  });
  it('permesso negato e guasto di rete restano distinti', async () => {
    risposte.push({ data: null, error: { code: '42501' } }, { data: null, error: { code: '' } });
    expect(await motivo(0)).toBe('permesso');
    expect(await motivo(3)).toBe('rete');
  });
});
