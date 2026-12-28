import { beforeEach, describe, expect, it, vi } from 'vitest';
const { copia, rpc, costi } = vi.hoisted(() => ({ copia: vi.fn(), rpc: vi.fn(), costi: { letti: null as unknown, scrivi: vi.fn() } }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { rpc, from: () => {
  const q = { select: () => q, eq: () => q, maybeSingle: async () => ({ data: costi.letti, error: null as null }), insert: costi.scrivi };
  return q;
} } }));
vi.mock('@/lib/quotes/copiaPreventivoAtomica', () => ({ copiaPreventivoAtomica: copia }));
import { duplicaPreventivoDaElenco } from '@/lib/quotes/duplicaPreventivoDaElenco';
beforeEach(() => { costi.letti = null; costi.scrivi.mockReset(); costi.scrivi.mockResolvedValue({ error: null }); rpc.mockReset(); rpc.mockResolvedValue({ data: true, error: null }); copia.mockReset(); copia.mockResolvedValue({ id: 'nuova-bozza', nonAllegate: [], righe: 2, riusata: false }); });
describe('duplicazione degli altri moduli dall’elenco preventivi', () => {
  it.each(['bagni','tetti','climatizzazione','elettrico','termoidraulico','pavimenti','piscine'] as const)('copia %s e apre il suo editor, senza cadere nel flusso fotovoltaico', async (tipo) => {
    const r = await duplicaPreventivoDaElenco(tipo,'originale','azienda');
    expect(copia).toHaveBeenCalledWith({tipo,sourceId:'originale',companyId:'azienda',opzioni:{mantieniCliente:false,conAllegati:false,conAnalisiCosti:true}});
    expect(r.href).toBe(`/azienda/${tipo}/nuova-bozza/modifica`);
  });
  it('il computo mantiene il committente e apre la nuova bozza, conservando gli avvisi sugli allegati', async () => {
    const nonAllegate = [{ material_id:'foto',nome:'Foto',errore:{code:'STORAGE_COPY_REQUIRED'} }];
    copia.mockResolvedValue({ id:'nuova-bozza',nonAllegate,righe:2,riusata:false });
    const r = await duplicaPreventivoDaElenco('computo','originale','azienda');
    expect(copia).toHaveBeenCalledWith({tipo:'computo',sourceId:'originale',companyId:'azienda',opzioni:{mantieniCliente:true,conAllegati:false,conAnalisiCosti:true}});
    expect(r.href).toBe('/azienda/marketing/preventivi/computo?bozza=nuova-bozza');
    expect(r.nonAllegate).toEqual(nonAllegate);
  });
  it('senza la funzione «analisi costi» si riportano i costi scritti nelle voci, e se non riesce lo dice', async () => {
    rpc.mockResolvedValue({ data: false, error: null });
    costi.letti = { costi: { v1: '7' } };
    const r = await duplicaPreventivoDaElenco('computo','originale','azienda');
    expect(rpc).toHaveBeenCalledWith('puo_leggere_analisi_preventivo',{p_azienda:'azienda',p_tipo:'computo',p_id:'originale'});
    expect(copia).toHaveBeenCalledWith(expect.objectContaining({opzioni:{mantieniCliente:true,conAllegati:false,conAnalisiCosti:false}}));
    expect(costi.scrivi).toHaveBeenCalledWith({ company_id: 'azienda', draft_id: 'nuova-bozza', costi: { v1: '7' } });
    expect(r.costiNonCopiati).toBe(false);
    costi.scrivi.mockResolvedValue({ error: { code: '23505' } });
    expect((await duplicaPreventivoDaElenco('computo','originale','azienda')).costiNonCopiati).toBe(false);
    costi.scrivi.mockResolvedValue({ error: { code: '42501' } });
    expect((await duplicaPreventivoDaElenco('computo','originale','azienda')).costiNonCopiati).toBe(true);
  });
  it('dove l’analisi costi è accesa li copia il server, una volta sola', async () => {
    costi.letti = { costi: { v1: '7' } };
    await duplicaPreventivoDaElenco('computo','originale','azienda');
    expect(costi.scrivi).not.toHaveBeenCalled();
  });
  it('se il permesso non si legge la copia non parte: perderebbe i costi in silenzio', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'rete' } });
    await expect(duplicaPreventivoDaElenco('computo','originale','azienda')).rejects.toThrow('Non riesco a verificare i costi');
    expect(copia).not.toHaveBeenCalled();
  });
  it('un errore non attiva copie alternative o navigazione verso un altro modulo', async () => {
    copia.mockRejectedValue(new Error('Negato'));
    await expect(duplicaPreventivoDaElenco('computo','originale','azienda')).rejects.toThrow('Negato');
    expect(copia).toHaveBeenCalledTimes(1);
  });
});
