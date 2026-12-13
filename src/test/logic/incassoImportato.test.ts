import { beforeEach, describe, expect, it, vi } from 'vitest';
import { preparaIncassoImportato } from '@/lib/fatturazione/incassoImportato';
const dati={importo:30,data:'2026-01-03',metodo:'cash'};
const ok={data:{esito:'registrato',pagamento_id:'payment',replayed:false},error:null as null};
beforeEach(()=>sessionStorage.clear());
describe('incasso importato: esiti incerti e separazione richieste',()=>{
 it('retry e reload conservano la chiave fino alla conferma del chiamante',async()=>{
  const rpc=vi.fn().mockRejectedValueOnce(new Error('Rete interrotta')).mockResolvedValue(ok);
  await expect(preparaIncassoImportato(rpc,'c','i','u',dati)).rejects.toThrow('Rete');
  const key=rpc.mock.calls[0][1].p_key;vi.resetModules();
  const reloaded=await import('@/lib/fatturazione/incassoImportato');
  const res=await reloaded.preparaIncassoImportato(rpc,'c','i','u',dati);expect(rpc.mock.calls[1][1].p_key).toBe(key);
  res.completa();await reloaded.preparaIncassoImportato(rpc,'c','i','u',dati);expect(rpc.mock.calls[2][1].p_key).not.toBe(key);
 });
 it('un importo cambiato recupera un pagamento già registrato senza secondo invio',async()=>{
  const rpc=vi.fn().mockResolvedValueOnce(ok).mockResolvedValueOnce({data:'registrato',error:null});
  await preparaIncassoImportato(rpc,'c','i','u',dati);
  await expect(preparaIncassoImportato(rpc,'c','i','u',{...dati,importo:40})).rejects.toThrow('già stata registrata');
  expect(rpc.mock.calls.map(c=>c[0])).toEqual(['registra_incasso_importato_idempotente','recupera_incasso_importato_pendente']);
 });
 it('sigilla una richiesta mai ricevuta prima di inviarne una differente',async()=>{
  const rpc=vi.fn().mockResolvedValueOnce(ok).mockResolvedValueOnce({data:'non_registrato',error:null}).mockResolvedValueOnce(ok);
  await preparaIncassoImportato(rpc,'c','i','u',dati);await preparaIncassoImportato(rpc,'c','i','u',{...dati,importo:40});
  expect(rpc.mock.calls[2][1].p_key).not.toBe(rpc.mock.calls[0][1].p_key);
 });
 it('recupero fallito o ambiguo blocca una nuova registrazione',async()=>{
  const rpc=vi.fn().mockResolvedValueOnce(ok).mockResolvedValueOnce({data:null,error:{message:'Indisponibile'}});
  await preparaIncassoImportato(rpc,'c','i','u',dati);await expect(preparaIncassoImportato(rpc,'c','i','u',{...dati,importo:40})).rejects.toThrow('Indisponibile');expect(rpc).toHaveBeenCalledTimes(2);
 });
 it('separa aziende, fatture e persone e la vecchia conferma non cancella la nuova chiave',async()=>{
  const rpc=vi.fn().mockResolvedValue(ok);
  const old=await preparaIncassoImportato(rpc,'c','i','u',dati);
  for(const scope of [['c2','i','u'],['c','i2','u'],['c','i','u2']])await preparaIncassoImportato(rpc,...scope as [string,string,string],dati);
  expect(new Set(rpc.mock.calls.map(c=>c[1].p_key)).size).toBe(4);
  old.completa();await preparaIncassoImportato(rpc,'c','i','u',dati);const key=rpc.mock.calls.at(-1)![1].p_key;
  old.completa();await preparaIncassoImportato(rpc,'c','i','u',dati);expect(rpc.mock.calls.at(-1)![1].p_key).toBe(key);
 });
 it('risposta invalida conserva la chiave e sessione assente non chiama il server',async()=>{
  const rpc=vi.fn().mockResolvedValueOnce({data:{esito:'registrato'},error:null}).mockResolvedValue(ok);
  await expect(preparaIncassoImportato(rpc,'c','i','u',dati)).rejects.toThrow('non confermato');await preparaIncassoImportato(rpc,'c','i','u',dati);expect(rpc.mock.calls[1][1].p_key).toBe(rpc.mock.calls[0][1].p_key);
  await expect(preparaIncassoImportato(rpc,'c','i','',dati)).rejects.toThrow('Sessione');expect(rpc).toHaveBeenCalledTimes(2);
 });
});
