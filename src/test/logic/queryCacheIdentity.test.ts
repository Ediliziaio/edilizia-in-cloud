import {QueryClient,dehydrate} from '@tanstack/react-query';
import {beforeEach,describe,it,expect,vi}from'vitest';
import type{PersistedClient}from'@tanstack/react-query-persist-client';
import {del,set} from 'idb-keyval';
const db=vi.hoisted(()=>new Map<string,unknown>());
vi.mock('idb-keyval',()=>({get:vi.fn(async(k:string)=>db.get(k)),set:vi.fn(async(k:string,v:unknown)=>{db.set(k,v)}),del:vi.fn(async(k:string)=>{db.delete(k)})}));
import {bindQueryCacheIdentity,createIdbPersister,removeIdentityQueryCache,shouldPersistQuery}from'@/lib/queryPersister';
const snapshot={timestamp:1,buster:'local',clientState:{mutations:[],queries:[]}} as PersistedClient;
beforeEach(()=>{db.clear();bindQueryCacheIdentity(null)});
describe('cache isolata per identità',()=>{
 it('non ripristina lo snapshot di un altro utente dopo un cambio di accesso',async()=>{
  let owner:string|null='admin';const p=createIdbPersister(()=>owner);bindQueryCacheIdentity(owner);await p.persistClient(snapshot);
  owner='magazzino';bindQueryCacheIdentity(owner);expect(await p.restoreClient()).toBeUndefined();
  expect(db.has('rq-cache-v2:admin')).toBe(true);
 });
 it('mantiene la cache offline della stessa identità',async()=>{
  bindQueryCacheIdentity('user');const p=createIdbPersister(()=>'user');await p.persistClient(snapshot);expect(await p.restoreClient()).toEqual(snapshot);
 });
 it('non scrive dati della vecchia sessione mentre la nuova identità è ancora in verifica',async()=>{
  bindQueryCacheIdentity('old');await createIdbPersister(()=>'new').persistClient(snapshot);expect(db.size).toBe(0);
 });
 it('scarta anche uno snapshot che arriva tardi durante il cambio utente',async()=>{
  let owner='old';bindQueryCacheIdentity(owner);const p=createIdbPersister(()=>owner);await p.persistClient(snapshot);
  const pending=p.restoreClient();owner='new';bindQueryCacheIdentity(owner);expect(await pending).toBeUndefined();
 });
 it('il logout rimuove la cache di quell’identità e il vecchio snapshot globale',async()=>{
  db.set('rq-cache-v1',snapshot);db.set('rq-cache-v2:old',{owner:'old',client:snapshot});expect(await removeIdentityQueryCache('old')).toBe(true);expect(db.size).toBe(0);
 });
 it('un errore IndexedDB non certifica la cancellazione',async()=>{
  vi.mocked(del).mockRejectedValueOnce(new Error('Disco non disponibile'));
  expect(await removeIdentityQueryCache('user')).toBe(false);
 });
 it('una cancellazione sospesa scade senza dichiarare successo',async()=>{
  vi.useFakeTimers();
  try{
   vi.mocked(del).mockImplementationOnce(()=>new Promise<void>(()=>{}));
   const risultato=removeIdentityQueryCache('user');
   await vi.advanceTimersByTimeAsync(3001);
   expect(await risultato).toBe(false);
  }finally{vi.useRealTimers();}
 });
});

describe('old descendant document snapshots cannot bypass a later resource revocation',()=>{
 it('filters quotes, orders, surveys and document descendants from same-user stale IndexedDB snapshots',async()=>{
  bindQueryCacheIdentity('user');const client=new QueryClient();const privateKeys=[['quote-lines','q'],['orders','detail','o'],['scheda-commessa','o'],['survey-media','s'],['oes-sections','o'],['documents','d'],['material-detail','m'],['file-preview','f'],['order','o'],['order_detail','o'],['appalto-sal','o'],['sal-document','s'],['computo-commessa','o'],['company-dashboard'],['dashboard-kpi'],['clienti'],['customers'],['cantieri'],['giornale-lavori'],['scadenze'],['campo-assignments'],['campo-mia-giornata']];for(const key of privateKeys)client.setQueryData(key,{title:'Private ancestor document',amount:4200});client.setQueryData(['warehouse-stock'],{count:3});const stale:PersistedClient={timestamp:1,buster:'old-build',clientState:dehydrate(client)};
  const persister=createIdbPersister(()=>'user');await persister.persistClient(stale);const restored=await persister.restoreClient();expect(restored?.clientState.queries.map(query=>query.queryKey)).toEqual([['warehouse-stock']]);for(const key of privateKeys)expect(shouldPersistQuery(key)).toBe(false);
 });
});

describe("scritture offline durante il caricamento", () => {
  it("salva solo l'ultimo snapshot di una serie sincrona di aggiornamenti", async () => {
    bindQueryCacheIdentity("azienda");
    const p = createIdbPersister(() => "azienda");
    vi.mocked(set).mockClear();
    await Promise.all(Array.from({ length: 100 }, (_, timestamp) => p.persistClient({ ...snapshot, timestamp })));
    expect(set).toHaveBeenCalledTimes(1);
    expect(await p.restoreClient()).toEqual({ ...snapshot, timestamp: 99 });
    await p.persistClient(snapshot);
    expect(set).toHaveBeenCalledTimes(2);
  });

  it("una revoca scarta anche le scritture ancora nella coda", async () => {
    bindQueryCacheIdentity("utente");
    const p = createIdbPersister(() => "utente");
    const write = p.persistClient(snapshot);
    await removeIdentityQueryCache("utente");
    await write;
    expect(db.size).toBe(0);
  });

  it("non accorpa snapshot di sessioni diverse", async () => {
    let owner = "prima";
    bindQueryCacheIdentity(owner);
    const p = createIdbPersister(() => owner);
    const old = p.persistClient(snapshot);
    owner = "dopo";
    bindQueryCacheIdentity(owner);
    await Promise.all([old, p.persistClient({ ...snapshot, timestamp: 2 })]);
    expect(db.has("rq-cache-v2:prima")).toBe(false);
    expect(await p.restoreClient()).toEqual({ ...snapshot, timestamp: 2 });
  });
});
