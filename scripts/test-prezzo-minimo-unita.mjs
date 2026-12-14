import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const db = new PGlite();
const a='00000000-0000-0000-0000-000000000001', b='00000000-0000-0000-0000-000000000002', g='00000000-0000-0000-0000-000000000003', u='00000000-0000-0000-0000-000000000004';
await db.exec(`
create role authenticated; create role anon;
create schema auth;create schema private;
grant usage on schema private to authenticated;
create table public.orders(id uuid,company_id uuid,commessa_generale_id uuid,deleted_at timestamptz);
create table public.commesse_generali(order_id uuid);
create table public.unita_immobiliari(order_id uuid,company_id uuid,divisa_il timestamptz,updated_at timestamptz,prezzo_listino numeric);
insert into orders values ('${g}','${a}',null,null),('${u}','${a}','${g}',null);
insert into commesse_generali values ('${g}');
insert into unita_immobiliari values ('${u}','${a}',null,null,365000);
create function auth.uid() returns uuid language sql as $$select current_setting('qa.actor')::uuid$$;
create function public.get_order_company_id(uuid) returns uuid language sql as $$select company_id from public.orders where id=$1$$;
create function public.utente_bloccato() returns boolean language sql as $$select false$$;
create function public.has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$select $1=$3 and $2<>current_setting('qa.deny')$$;
create function private.commercial_rpc_restricted(uuid,uuid[]) returns boolean language sql as $$select current_setting('qa.deny')='restricted'$$;
create function private.commercial_rpc_assert_legacy(uuid,uuid[]) returns void language sql as $$select null::void$$;
begin;
${readFileSync('supabase/migrations/20291214030000_unita_prezzo_minimo.sql','utf8')}
commit;
set role authenticated;
set qa.actor='${a}';set qa.deny='none';`);
const save = (v,prev)=>db.query('select public.generale_unita_minimo($1,$2,$3,$4)',[g,u,v,prev]);
await save(300000,null);
await assert.rejects(save(270000,null),{code:'P0002'});
await assert.rejects(save(-1,300000),{code:'22023'});
await assert.rejects(save(1.111,300000),{code:'22023'});
await db.exec(`set qa.actor='${b}'`);
await assert.rejects(save(0,300000),{code:'42501'});
await db.exec(`set qa.actor='${a}'`);
for (const deny of ['can_edit_orders','can_view_orders','can_view_order_amounts','restricted']) {
 await db.exec(`set qa.deny='${deny}'`);
 await assert.rejects(save(0,300000),{code:'42501'});
}
await db.exec("set qa.deny='none'");
await save(273541.52,300000);
await db.exec('reset role');
assert.deepEqual((await db.query('select prezzo_minimo::text m,prezzo_listino::text l from unita_immobiliari')).rows,[{m:'273541.52',l:'365000'}]);
await db.exec('set role authenticated');
await save(null,273541.52);
await db.exec('reset role;set role anon');
await assert.rejects(save(1,null),{code:'42501'});
await db.close();
console.log('OK: salvataggio, cancellazione minimo, listino invariato, conflitto, valori non validi, ruoli e azienda diversa');
