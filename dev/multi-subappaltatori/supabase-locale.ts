// Adattatore esclusivo della configurazione Vite locale: tutte le operazioni vanno al PostgreSQL dimostrativo.
import type { SupabaseClient } from "@supabase/supabase-js";
const sal = location.pathname.includes('collaudo-sal');
const collaudo = location.pathname.includes('collaudo') ? new URLSearchParams(location.search).get('dati') ?? 'reale' : undefined;
async function request(dati: object) {
  const payload = sal ? {...dati,sal} : collaudo ? {...dati,collaudo} : dati;
  const res = await fetch('/api/multi-subappaltatori', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
  if(!res.ok) throw new Error('Server locale non disponibile');
  return res.json();
}
function from(table: string) {
  let range: [number,number] | undefined;
  const filters: [string,unknown][]=[];
  let uno = false;
  const query = {
    select: () => query,
    eq: (k:string,v:unknown) => {filters.push([k,v]);return query;},
    order: () => query,
    limit: () => query,
    single: () => {uno=true;return query;},
    maybeSingle: () => {uno=true;return query;},
    range: (from:number,to:number) => {range=[from,to];return query;},
    then: (ok: (r:unknown)=>unknown,ko?:(e:unknown)=>unknown) => request({table,filters,range}).then((r)=>uno&&!r.error?{...r,data:r.data[0]??null}:r).then(ok,ko),
  };
  return query;
}
// Pagina SAL: letture e modifiche generiche; gli altri metodi si possono concatenare e non fanno niente.
function fromSal(table: string) {
  const filters: [string, unknown][] = [];
  let update: unknown, uno = false;
  const q: unknown = new Proxy({}, { get: (_, m) => {
    if (m === 'then') return (ok: (r: unknown) => unknown, ko?: (e: unknown) => unknown) =>
      request({ table, filters, update }).then((r) => uno && !r.error ? { ...r, data: r.data[0] ?? null } : r).then(ok, ko);
    return (...a: unknown[]) => {
      if (m === 'eq' || m === 'in') filters.push([a[0] as string, a[1]]);
      if (m === 'update') update = a[0];
      if (m === 'single' || m === 'maybeSingle') uno = true;
      return q;
    };
  } });
  return q;
}
const canale: unknown = new Proxy({}, { get: () => () => canale });
const auth = { getUser: async () => ({ data: { user: null }, error: null }), getSession: async () => ({ data: { session: null }, error: null }),
  onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) };
export const supabase = {from: sal ? fromSal : from,rpc:(fn:string,args:unknown)=>request({fn,args}),channel:()=>canale,removeChannel:async()=>'ok',auth} as unknown as SupabaseClient;
