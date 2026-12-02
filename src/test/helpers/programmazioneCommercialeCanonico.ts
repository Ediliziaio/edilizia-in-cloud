import {readFileSync} from 'node:fs';
import type {PGlite} from '@electric-sql/pglite';
export const read=(path:string)=>readFileSync(path,'utf8');

/** Estrazione del corpo effettivo, non una traduzione della regola nel test. */
export function routine(sql:string,name:string):string {
 const match=new RegExp(`create(?:\\s+or\\s+replace)?\\s+function\\s+${name.replaceAll('.','\\.')}\\s*\\(`,'i').exec(sql);
 if(!match)throw new Error(`Funzione canonica non trovata: ${name}`);
 const tail=sql.slice(match.index),body=/\bas\s+(\$[a-zA-Z0-9_]*\$)/i.exec(tail);
 if(!body)throw new Error(`Corpo canonico non riconosciuto: ${name}`);
 const start=body.index+body[0].length,end=tail.indexOf(body[1],start);
 if(end<0)throw new Error(`Corpo canonico non terminato: ${name}`);
 return tail.slice(0,end+body[1].length+1).replace(/^create\s+function/i,'create or replace function');
}
export function table(sql:string,name:string):string {
 const start=sql.indexOf(`CREATE TABLE public.${name} (`),end=sql.indexOf('\n);',start);
 if(start<0||end<0)throw new Error(`Tabella canonica non trovata: ${name}`);
 return sql.slice(start,end+4);
}

export async function installCanonicalAccess(db:PGlite):Promise<void>{
 // I vecchi helper controllabili del fixture non partecipano a questi test.
 // Si conservano solo i loro OID, eventualmente referenziati da policy di03,
 // mentre tutti i percorsi del cruscotto e delle sorgenti usano i nomi canonici.
 await db.exec('alter function private.commercial_ancestor_allowed(uuid,uuid,jsonb,text,integer,text[])rename to fixture_ancestor_non_usato;alter function private.commercial_governo_attivo(uuid)rename to fixture_governo_non_usato;alter function public.commercial_ancestor_access(uuid,jsonb,text)rename to fixture_access_non_usato;');
 const resource=read('supabase/migrations/20290801123100_commercial_resource_access.sql');
 await db.exec(table(resource,'commercial_resource_policies'));await db.exec(table(resource,'commercial_resource_grants'));
 for(const name of ['commercial_member','commercial_admin','commercial_resource_exists','commercial_feature_enabled','commercial_module_allowed','commercial_principal_matches','commercial_decision','commercial_opportunity_visible','commercial_actor_scope_allowed','commercial_uuid'])await db.exec(routine(resource,`private.${name}`));
 const workflow=read('supabase/migrations/20290801123300_commercial_workflow_isolation.sql');
 for(const name of ['commercial_record_scope','commercial_actor_row_allowed','commercial_ancestor_allowed'])await db.exec(routine(workflow,`private.${name}`));
 await db.exec(routine(read('supabase/migrations/20290801130000_commercial_scorciatoia_governo_spento.sql'),'private.commercial_governo_attivo'));
 const latest=read('supabase/migrations/20290801130300_commercial_scorciatoia_anche_sulle_righe_figlie.sql');
 await db.exec(routine(latest,'private.commercial_azienda_della_riga'));await db.exec(routine(latest,'public.commercial_ancestor_access'));
}
