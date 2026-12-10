import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { isFinancialQuery, refreshFinancialQueries } from '@/lib/orders/financialRefresh';
import { createFinancialLiveRefresh } from '@/lib/finance/financialLiveRefresh';
const prefixes = ['orders-registered-payables','orders-margin-scope','orders-margin-fuori-pagina','elenco-commesse-dettagli','fattura-conto-generale','contabilita-generale'] as const;
const dispose: Array<()=>void> = [];
beforeEach(()=>vi.useFakeTimers());afterEach(()=>{dispose.splice(0).forEach(f=>f());vi.useRealTimers();});
it.each(prefixes)('il primo fingerprint aspetta il reader %s senza saltare il refresh iniziale',async prefix=>{
 const client=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity,gcTime:Infinity}}});
 const baseline=new QueryObserver(client,{queryKey:['orders','company','baseline'],initialData:0,queryFn:async()=>1});
 const stopBaseline=baseline.subscribe(()=>{});
 let release!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;});let reads=0;
 const reader=new QueryObserver(client,{queryKey:[prefix,'company'],queryFn:async()=>{await gate;return ++reads;}});const stopReader=reader.subscribe(()=>{});
 const predicate=(query:{queryKey:readonly unknown[]})=>isFinancialQuery(query.queryKey);
 const fingerprint=vi.fn(async()=> 'revision-one');const refresh=vi.fn(async()=>{await client.invalidateQueries({predicate},{cancelRefetch:false,throwOnError:true});});
 const queue=createFinancialLiveRefresh({busy:()=>client.isMutating()>0||client.isFetching({predicate})>0,active:()=>client.getQueryCache().findAll({predicate,type:'active'}).length>0,visible:()=>true,online:()=>true,fingerprint,refresh});
 dispose.push(()=>{queue.dispose();stopReader();stopBaseline();client.clear();});
 queue.request();await vi.advanceTimersByTimeAsync(1200);expect(fingerprint).not.toHaveBeenCalled();expect(refresh).not.toHaveBeenCalled();
 release();await vi.advanceTimersByTimeAsync(300);expect(fingerprint).toHaveBeenCalledTimes(1);expect(refresh).toHaveBeenCalledTimes(1);expect(reads).toBe(2);expect(client.getQueryData([prefix,'company'])).toBe(2);
 queue.request();await vi.advanceTimersByTimeAsync(300);expect(fingerprint).toHaveBeenCalledTimes(2);expect(refresh).toHaveBeenCalledTimes(1);
});
it('il normale commit aggiorna tutti i reader attivi e conserva le query estranee',async()=>{
 const client=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity,gcTime:Infinity}}});const stops:Array<()=>void>=[];
 for(const prefix of prefixes){const reader=new QueryObserver(client,{queryKey:[prefix,'company'],initialData:0,queryFn:async()=>1});stops.push(reader.subscribe(()=>{}));}
 client.setQueryData(['calendar','company'],0);
 dispose.push(()=>{stops.forEach(stop=>stop());client.clear();});
 refreshFinancialQueries(client,false);await Promise.all(client.getQueryCache().findAll({type:'active'}).map(q=>q.promise));
 for(const prefix of prefixes)expect(client.getQueryData([prefix,'company'])).toBe(1);
 expect(client.getQueryData(['calendar','company'])).toBe(0);expect(client.getQueryState(['calendar','company'])?.isInvalidated).toBe(false);
});
it('i reader inattivi sono soltanto marcati stale e non risvegliati',async()=>{
 const client=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity,gcTime:Infinity}}});const read=vi.fn(async()=>1);
 for(const prefix of prefixes){client.setQueryDefaults([prefix,'company'],{queryFn:read});client.setQueryData([prefix,'company'],0);}
 dispose.push(()=>client.clear());refreshFinancialQueries(client,false);await Promise.resolve();
 expect(read).not.toHaveBeenCalled();for(const prefix of prefixes){expect(client.getQueryData([prefix,'company'])).toBe(0);expect(client.getQueryState([prefix,'company'])?.isInvalidated).toBe(true);}
});
