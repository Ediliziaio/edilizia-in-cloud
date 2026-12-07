/** Read-only catalog snapshot: real commercial dispatch/guard/raw/rls bodies.
 * Only local OID identifiers differ. Permission predicates are supplied by the
 * isolated domain fixture; the full-history fixture never uses this adapter. */
import{readFileSync}from 'node:fs';
export async function installCommercialPaymentWrappers(db){
const rows=JSON.parse(readFileSync('src/test/fixtures/incassi-importati/catalogo-commerciale.json','utf8'));
if(process.env.EIC_QA_CANCEL_HISTORY==='1'){
 const source=readFileSync('supabase/migrations/20281030294000_annulla_pagamento_importate.sql','utf8');
 const body=source.slice(source.indexOf('CREATE OR REPLACE FUNCTION public.annulla_pagamento_importata')).split('AS $function$')[1].split('$function$;')[0];
 for(const row of rows)if(/^private\.commercial_(raw|rls)_rpc_1044690\(uuid\)$/.test(row.signature))row.prosrc=body;
}

await db.exec("create function public.annulla_incasso_scadenza(p_scadenza_id uuid)returns jsonb language plpgsql as $$begin return public.annulla_incasso_scadenza_esegui(p_scadenza_id);end$$;");
const kinds=[['1025008','mark_scadenza_paid_con_richiesta','uuid,numeric,text,date,text,text,uuid'],['1044690','annulla_pagamento_importata','uuid'],['1097648','annulla_incasso_scadenza','uuid']];const ids={};
for(const[live,name,args]of kinds)ids[live]=(await db.query('select $1::regprocedure::oid::text oid',[`public.${name}(${args})`])).rows[0].oid;
await db.exec("create function private.commercial_rpc_restricted(uuid,uuid[])returns boolean language sql as $$select current_setting('app.restricted',true)='on'$$;create function private.commercial_rpc_assert_legacy(uuid,uuid[])returns void language plpgsql as $$begin if private.commercial_rpc_restricted($1,$2)then raise exception 'Restricted legacy'using errcode='42501';end if;end$$;");
for(const row of rows){
 if(row.signature==='annulla_incasso_scadenza_esegui(uuid)')continue;
 const kind=kinds.find(([live,name])=>row.signature.includes('rpc_'+live+'(')||row.signature.startsWith(name+'('));if(!kind)throw Error('Unknown captured signature');
 const mark=kind[0]==='1025008',name=row.signature.slice(0,row.signature.indexOf('('));let target=name.includes('.')?name:'public.'+name,body=row.prosrc;
 for(const[live,local]of Object.entries(ids)){target=target.replace('rpc_'+live,'rpc_'+local);body=body.replaceAll('rpc_'+live+'(','rpc_'+local+'(');}
 let args=mark?"p_scadenza_id uuid,p_amount numeric,p_payment_method text,p_payment_date date,p_notes text,p_account_label text,p_request uuid":kind[0]==='1044690'?'p_payment_id uuid':'p_scadenza_id uuid';
 if(target==='public.mark_scadenza_paid_con_richiesta')args="p_scadenza_id uuid,p_amount numeric,p_payment_method text default 'bonifico',p_payment_date date default current_date,p_notes text default null,p_account_label text default 'banca',p_request uuid default null";
 const sig=`${target}(${kind[2]})`;
 await db.exec(`create or replace function ${target}(${args})returns ${mark?'json':'jsonb'} language plpgsql security ${row.prosecdef?'definer':'invoker'} set search_path to ${row.proconfig[0]==='search_path=public'?'public':"''"} as $body$${body}$body$;revoke all on function ${sig} from public,anon,authenticated,service_role;`);
 if(row.proacl.includes('authenticated='))await db.exec(`grant execute on function ${sig} to authenticated;`);
 if(row.proacl.includes('service_role='))await db.exec(`grant execute on function ${sig} to service_role;`);
}
return ids;
}
