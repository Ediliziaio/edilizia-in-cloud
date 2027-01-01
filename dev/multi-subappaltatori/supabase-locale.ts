// Adattatore esclusivo della configurazione Vite locale: tutte le operazioni vanno al PostgreSQL dimostrativo.
import type { SupabaseClient } from "@supabase/supabase-js";
const collaudo = location.pathname.includes('collaudo') ? new URLSearchParams(location.search).get('dati') ?? 'reale' : undefined;
async function request(dati: object) {
  const payload = collaudo ? {...dati,collaudo} : dati;
  const res = await fetch('/api/multi-subappaltatori', {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
  if(!res.ok) throw new Error('Server locale non disponibile');
  return res.json();
}
function from(table: string) {
  let range: [number,number] | undefined;
  const filters: [string,unknown][]=[];
  const query = {
    select: () => query,
    eq: (k:string,v:unknown) => {filters.push([k,v]);return query;},
    order: () => query,
    limit: () => query,
    range: (from:number,to:number) => {range=[from,to];return query;},
    then: (ok: (r:unknown)=>unknown,ko?:(e:unknown)=>unknown) => request({table,filters,range}).then(ok,ko),
  };
  return query;
}
export const supabase = {from,rpc:(fn:string,args:unknown)=>request({fn,args})} as unknown as SupabaseClient;
