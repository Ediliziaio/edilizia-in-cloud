import type { DatabaseSync } from "node:sqlite";
export interface ContrattoRiga {id:string;company_id:string;profilo_id:string|null;revisione:number;valido_dal:string;dati:Record<string,unknown>;richiesta_id:string;created_by:string;created_at:string}
function canonical(value:unknown):string {
 if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
 if(value!==null&&typeof value==='object')return '{'+Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>JSON.stringify(k)+':'+canonical(v)).join(',')+'}';
 return JSON.stringify(value);
}
export function contrattiStore(db:DatabaseSync){
 db.exec(`create table if not exists contratti(id text primary key,company_id text not null,profilo_id text,revisione integer not null,valido_dal text not null,dati text not null,richiesta_id text not null,created_by text not null,created_at text not null,unique(company_id,richiesta_id));create unique index if not exists contratti_rev on contratti(company_id,coalesce(profilo_id,''),revisione);`);
 const decode=(r:Record<string,unknown>)=>({...r,dati:JSON.parse(String(r.dati))}) as unknown as ContrattoRiga;
 const elenco=(company:string,profile:string|null)=>db.prepare('select * from contratti where company_id=? and (profilo_id is null or profilo_id=?) order by revisione desc').all(company,profile).map(r=>decode(r));
 return {elenco,salva(company:string,profile:string|null,dal:string,dati:Record<string,unknown>,attesa:number,richiesta:string,actor:string){
  db.exec('begin immediate');try{
   const old=db.prepare('select * from contratti where company_id=? and richiesta_id=?').get(company,richiesta);
   if(old){if(old.profilo_id!==profile||old.valido_dal!==dal||canonical(JSON.parse(String(old.dati)))!==canonical(dati))throw new Error('Richiesta già usata con dati diversi');db.exec('commit');return decode(old);}
   const current=Number(db.prepare('select coalesce(max(revisione),0) as n from contratti where company_id=? and profilo_id is ?').get(company,profile)!.n);
   if(!Number.isSafeInteger(attesa)||attesa!==current)throw new Error('Configurazione aggiornata da un altro utente: ricarica prima di salvare');
   const row={id:crypto.randomUUID(),company_id:company,profilo_id:profile,revisione:current+1,valido_dal:dal,dati,richiesta_id:richiesta,created_by:actor,created_at:new Date().toISOString()};
   db.prepare('insert into contratti values(?,?,?,?,?,?,?,?,?)').run(row.id,company,profile,row.revisione,dal,JSON.stringify(dati),richiesta,actor,row.created_at);db.exec('commit');return row;
  }catch(e){db.exec('rollback');throw e;}
 }};
}
