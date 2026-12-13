import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const db=new PGlite();let checks=0;
try{
 await db.exec(`create role anon;create role authenticated;create schema auth;create schema private;
 create function auth.uid()returns uuid language sql stable as $$select nullif(current_setting('qa.actor',true),'')::uuid$$;
 grant usage on schema auth,private to authenticated;
 create table campo_rapportini(id uuid,company_id uuid,order_id uuid,descrizione_lavori text,costo_manodopera numeric);
 insert into campo_rapportini values('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000003','Prima',100);
 grant select(id,company_id,order_id,descrizione_lavori),update(descrizione_lavori)on campo_rapportini to authenticated;
 create function private.rendiconto_accesso_commerciale(o uuid,a text)returns boolean language sql as $$select auth.uid()is not null and coalesce(current_setting('qa.edit',true),'false')='true'$$;
 create function public.utente_sola_lettura(c uuid)returns boolean language sql as $$select coalesce(current_setting('qa.readonly',true),'false')='true'$$;
 create function public.assert_company_access(c uuid)returns void language sql as $$select$$;
 create function private.commercial_raw_rpc_901(p_id uuid,p_updated_at timestamptz,p_campi jsonb,p_motivo text)returns void language plpgsql security definer as $$declare r public.campo_rapportini;begin
 perform public.assert_company_access(null); -- can_edit_orders: conservata dal core
 select * into r from public.campo_rapportini where id=p_id;
 update public.campo_rapportini set descrizione_lavori=p_campi->>'descrizione_lavori'where id=p_id;
 end$$;
 create function private.commercial_rls_rpc_901(p_id uuid,p_updated_at timestamptz,p_campi jsonb,p_motivo text)returns void language plpgsql security invoker as $$declare r public.campo_rapportini;begin select * into r from public.campo_rapportini where id=p_id;end$$;
 create function public.rapportino_correggi(p_id uuid,p_updated_at timestamptz,p_campi jsonb,p_motivo text)returns void language plpgsql security invoker as $$begin perform private.commercial_rls_rpc_901(p_id,p_updated_at,p_campi,p_motivo);end$$;
 revoke all on function private.commercial_raw_rpc_901(uuid,timestamptz,jsonb,text)from public,authenticated,anon;
 set role authenticated;select set_config('qa.actor','00000000-0000-4000-8000-000000000004',false);select set_config('qa.edit','true',false);`);
 const call=()=>db.query(`select public.rapportino_correggi('00000000-0000-4000-8000-000000000001',null,'{"descrizione_lavori":"Dopo"}',null)`);
 await assert.rejects(call(),/permission denied for table campo_rapportini/);checks++;
 await db.exec('reset role');const sql=await readFile(new URL('../supabase/migrations/20290810110400_rapportino_correzione_autorizzata.sql',import.meta.url),'utf8');await db.exec(sql);await db.exec(sql);checks++;
 await db.exec('set role authenticated');await call();checks++;
 assert.equal((await db.query('select descrizione_lavori from campo_rapportini')).rows[0].descrizione_lavori,'Dopo');checks++;
 await assert.rejects(db.query('select costo_manodopera from campo_rapportini'),/permission denied/);checks++;
 await db.exec("select set_config('qa.edit','false',false)");await assert.rejects(call(),/non modificabile/);checks++;
 await db.exec("select set_config('qa.edit','true',false);select set_config('qa.readonly','true',false)");await assert.rejects(call(),/non modificabile/);checks++;
 await db.exec("select set_config('qa.readonly','false',false);select set_config('qa.actor','',false)");await assert.rejects(call(),/non modificabile/);checks++;
 console.log(JSON.stringify({checks,passed:true,environment:'PGlite: adattatore autorizzato, costi privati, nessun dato cliente'}));
}finally{await db.close();}
