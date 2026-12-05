import { beforeEach, describe, expect, it, vi } from 'vitest';
const copia = vi.hoisted(() => vi.fn());
vi.mock('@/lib/quotes/copiaPreventivoAtomica', () => ({ copiaPreventivoAtomica: copia }));
import { duplicaPreventivoDaElenco } from '@/lib/quotes/duplicaPreventivoDaElenco';
beforeEach(() => { copia.mockReset(); copia.mockResolvedValue({ id: 'nuova-bozza', nonAllegate: [], righe: 2, riusata: false }); });
describe('duplicazione degli altri moduli dall’elenco preventivi', () => {
  it.each(['bagni','tetti','climatizzazione','elettrico','termoidraulico','pavimenti','piscine'] as const)('copia %s e apre il suo editor, senza cadere nel flusso fotovoltaico', async (tipo) => {
    const r = await duplicaPreventivoDaElenco(tipo,'originale','azienda');
    expect(copia).toHaveBeenCalledWith({tipo,sourceId:'originale',companyId:'azienda',opzioni:{mantieniCliente:false,conAllegati:false}});
    expect(r.href).toBe(`/azienda/${tipo}/nuova-bozza/modifica`);
  });
  it('il computo mantiene il committente e apre la nuova bozza, conservando gli avvisi sugli allegati', async () => {
    const nonAllegate = [{ material_id:'foto',nome:'Foto',errore:{code:'STORAGE_COPY_REQUIRED'} }];
    copia.mockResolvedValue({ id:'nuova-bozza',nonAllegate,righe:2,riusata:false });
    const r = await duplicaPreventivoDaElenco('computo','originale','azienda');
    expect(copia).toHaveBeenCalledWith({tipo:'computo',sourceId:'originale',companyId:'azienda',opzioni:{mantieniCliente:true,conAllegati:false}});
    expect(r.href).toBe('/azienda/marketing/preventivi/computo?bozza=nuova-bozza');
    expect(r.nonAllegate).toEqual(nonAllegate);
  });
  it('un errore non attiva copie alternative o navigazione verso un altro modulo', async () => {
    copia.mockRejectedValue(new Error('Negato'));
    await expect(duplicaPreventivoDaElenco('computo','originale','azienda')).rejects.toThrow('Negato');
    expect(copia).toHaveBeenCalledTimes(1);
  });
});
