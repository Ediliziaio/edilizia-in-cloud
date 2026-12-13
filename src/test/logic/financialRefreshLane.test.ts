import { afterEach, expect, it, vi } from 'vitest';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { refreshFinancialQueriesSerially } from '@/lib/finance/financialRefreshLane';
let stop: Array<()=>void>=[];
afterEach(()=>{stop.forEach(f=>f());stop=[];});
async function setup(){
 const client=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity,gcTime:Infinity}}});
 const state={revision:0,active:0,max:0,valid:true,fail:'',log:[] as string[]};
 const keys=[['orders-global-stats','company'],['orders','company','page'],['costs','company'],['orders','company','prima-pagina']] as const;
 const calls=keys.map(key=>{const observer=new QueryObserver(client,{queryKey:key,queryFn:async()=>{
  const label=key.join(':');state.active++;state.max=Math.max(state.max,state.active);state.log.push(label);
  try{await Promise.resolve();if(state.fail===key[0])throw new Error('Read failed');return {revision:state.revision,key:label};}finally{state.active--;}
 }});stop.push(observer.subscribe(()=>{}));return observer.getCurrentQuery();});
 await Promise.all(calls.map(q=>q.promise));state.max=0;state.log=[];
 return {client,state,calls};
}
it('rilegge gli stessi dati con una sola revalidation esplicita per volta e lista visibile prima dei totali',async()=>{
 const {client,state,calls}=await setup();state.revision=1;
 await refreshFinancialQueriesSerially(client,()=>true,()=>state.valid);
 expect(state.max).toBe(1);expect(state.log).toEqual(['orders:company:prima-pagina','orders:company:page','orders-global-stats:company','costs:company']);
 for(const q of calls){expect(q.state.data).toEqual({revision:1,key:q.queryKey.join(':')});expect(q.state.isInvalidated).toBe(false);}
});
it('una lettura fallita respinge il giro, senza spacciare gli altri lettori per aggiornati',async()=>{
 const {client,state,calls}=await setup();state.revision=1;state.fail='orders-global-stats';
 await expect(refreshFinancialQueriesSerially(client,()=>true,()=>true)).rejects.toThrow('Read failed');
 const costs=calls.find(q=>q.queryKey[0]==='costs')!;expect(costs.state.data).toEqual({revision:0,key:'costs:company'});expect(costs.state.isInvalidated).toBe(true);
});
it('non avvia altre letture quando la pagina o azienda diventano inattive',async()=>{
 const {client,state}=await setup();state.valid=false;
 await expect(refreshFinancialQueriesSerially(client,()=>true,()=>state.valid)).rejects.toThrow('deferred');expect(state.log).toEqual([]);
});
it('non risveglia osservatori disabled o cache inattive, ma li lascia stale',async()=>{
 const {client}=await setup();let disabledCalls=0,inactiveCalls=0;
 client.setQueryData(['costs','company','inactive'],{revision:0});
 client.setQueryDefaults(['costs','company','inactive'],{queryFn:async()=>{inactiveCalls++;return{revision:1};}});
 const observer=new QueryObserver(client,{queryKey:['costs','company','disabled'],enabled:false,initialData:{revision:0},queryFn:async()=>{disabledCalls++;return{revision:1};}});stop.push(observer.subscribe(()=>{}));
 await refreshFinancialQueriesSerially(client,()=>true,()=>true);
 expect(disabledCalls).toBe(0);expect(inactiveCalls).toBe(0);
 expect(client.getQueryState(['costs','company','disabled'])?.isInvalidated).toBe(true);expect(client.getQueryState(['costs','company','inactive'])?.isInvalidated).toBe(true);
});
it('include un nuovo osservatore nato durante la lane senza lasciare il suo dato vecchio',async()=>{
 const {client,state}=await setup();let release!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;});
 client.setQueryDefaults(['orders','company','prima-pagina'],{queryFn:async()=>{await gate;return{revision:1};}});
 // The observer owns query options, so hold the existing query's current function directly.
 const preview=client.getQueryCache().find({queryKey:['orders','company','prima-pagina']})!;preview.setOptions({...preview.options,queryFn:async()=>{await gate;return{revision:1};}});
 const lane=refreshFinancialQueriesSerially(client,()=>true,()=>true);await Promise.resolve();await Promise.resolve();
 client.setQueryData(['costs','new-reader'],{revision:0});let calls=0;
 const observer=new QueryObserver(client,{queryKey:['costs','new-reader'],staleTime:Infinity,queryFn:async()=>{calls++;return{revision:state.revision};}});stop.push(observer.subscribe(()=>{}));state.revision=1;release();await lane;
 expect(calls).toBe(1);expect(client.getQueryData(['costs','new-reader'])).toEqual({revision:1});
});
it('propaga una revoca e non avvia gli altri reader dopo il fallimento',async()=>{
 const {client,state}=await setup();const denied=Object.assign(new Error('Access revoked'),{code:'42501'});
 const preview=client.getQueryCache().find({queryKey:['orders','company','prima-pagina']})!;preview.setOptions({...preview.options,queryFn:async()=>{throw denied;}});
 await expect(refreshFinancialQueriesSerially(client,()=>true,()=>true)).rejects.toBe(denied);expect(state.log).toEqual([]);
 expect(client.getQueryState(['orders-global-stats','company'])?.isInvalidated).toBe(true);
});
it('abbandona prontamente la vecchia identità e non resuscita altri fetch dopo la risoluzione tardiva',async()=>{
 const {client,state}=await setup();let release!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;});const controller=new AbortController();
 const preview=client.getQueryCache().find({queryKey:['orders','company','prima-pagina']})!;preview.setOptions({...preview.options,queryFn:async()=>{await gate;return{revision:1};}});
 const lane=refreshFinancialQueriesSerially(client,()=>true,()=>state.valid,{signal:controller.signal});await Promise.resolve();await Promise.resolve();
 const reason=new Error('Identity changed');state.valid=false;controller.abort(reason);await expect(lane).rejects.toBe(reason);
 release();await Promise.resolve();await Promise.resolve();expect(state.log).toEqual([]);
});
it('una collisione focus non cancella o ripete il fetch già in corso',async()=>{
 const {client,state}=await setup();let release!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;});let previews=0;
 const key=['orders','company','prima-pagina'];const preview=client.getQueryCache().find({queryKey:key})!;preview.setOptions({...preview.options,queryFn:async()=>{previews++;await gate;return{revision:1};}});
 const lane=refreshFinancialQueriesSerially(client,()=>true,()=>true);await Promise.resolve();await Promise.resolve();
 const focus=client.refetchQueries({queryKey:key,exact:true,type:'active'},{cancelRefetch:false,throwOnError:true});release();await Promise.all([lane,focus]);expect(previews).toBe(1);expect(state.log).toHaveLength(3);
});
it('esce con errore retryable al budget, senza dichiarare aggiornati i reader restanti',async()=>{
 const {client,state}=await setup();state.revision=1;
 await expect(refreshFinancialQueriesSerially(client,()=>true,()=>true,{maxRefetches:1})).rejects.toThrow('budget');expect(state.log).toHaveLength(1);
 expect(client.getQueryState(['orders-global-stats','company'])?.isInvalidated).toBe(true);
});

it('mantiene la semantica dei reader static che refetchQueries non deve risvegliare',async()=>{
 const {client}=await setup();let calls=0;
 const observer=new QueryObserver(client,{queryKey:['costs','static'],staleTime:'static',initialData:{revision:0},queryFn:async()=>{calls++;return{revision:1};}});stop.push(observer.subscribe(()=>{}));
 await refreshFinancialQueriesSerially(client,()=>true,()=>true);expect(calls).toBe(0);expect(client.getQueryState(['costs','static'])?.isInvalidated).toBe(true);
});
it('usa cancelRefetch false e propaga gli errori in tutte le riletture esplicite',async()=>{
 const {client}=await setup();const spy=vi.spyOn(client,'refetchQueries');
 await refreshFinancialQueriesSerially(client,()=>true,()=>true);
 expect(spy).toHaveBeenCalled();for(const args of spy.mock.calls)expect(args[1]).toEqual({cancelRefetch:false,throwOnError:true});
});
it('la coda originale non accetta la fingerprint se la lane fallisce e la riprova invariata',async()=>{
 const {createFinancialLiveRefresh}=await import('@/lib/finance/financialLiveRefresh');
 const {client,state}=await setup();vi.useFakeTimers();let refreshes=0;
 const queue=createFinancialLiveRefresh({busy:()=>false,active:()=>true,visible:()=>true,online:()=>true,fingerprint:async()=> 'same-revision',refresh:()=>{refreshes++;return refreshFinancialQueriesSerially(client,()=>true,()=>true);}});
 try{
  state.fail='costs';queue.request();await vi.advanceTimersByTimeAsync(300);expect(refreshes).toBe(1);
  state.fail='';queue.request();await vi.advanceTimersByTimeAsync(600);expect(refreshes).toBe(2);
  queue.request();await vi.advanceTimersByTimeAsync(300);expect(refreshes).toBe(2);
 }finally{queue.dispose();client.clear();vi.useRealTimers();}
});
