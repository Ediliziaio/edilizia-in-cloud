import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterEach, expect, it } from "vitest";
let db: PGlite | undefined;
afterEach(async()=>{await db?.close();db=undefined;});
const id=(n:number)=>`00000000-0000-4000-a000-${String(n).padStart(12,"0")}`;
it("le commesse normali non attivano i crediti fiscali; quelle a misura conservano gli importi",async()=>{
 db=new PGlite();
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema auth;create schema private;
 create function auth.uid()returns uuid language sql as $$select '${id(1)}'::uuid$$;
 create function public.utente_bloccato()returns boolean language sql as $$select false$$;
 create function public.user_can_access_company(uuid)returns boolean language sql as $$select $1='${id(1)}'::uuid$$;
 create function public.has_permission_for_company(uuid,text,uuid)returns boolean language sql as $$select current_setting('qa.no_amounts',true)is distinct from 'yes' or $2<>'can_view_order_amounts'$$;
 create table public.orders(id uuid primary key,company_id uuid,order_type text,valorizzazione text,deleted_at timestamptz);
 create table public.documenti_fiscali(id uuid,company_id uuid,sdi_stato text);
 create table public.unita_immobiliari(id uuid,company_id uuid,order_id uuid);
 create table public.unita_movimenti(unita_id uuid,stornato_at timestamptz,tipo text,prima_nota_id uuid,importo numeric,importo_cassa numeric);
 create function private.fattura_crediti_per_commessa_scope(p_company uuid,p_ordini uuid[],p_documento uuid)
 returns table(order_id uuid,documento_id uuid,invoice_id uuid,numero text,pagato_lordo numeric,scadenza date,credito_lordo numeric)
 language plpgsql stable security definer set search_path='' as $$
 begin
  if p_ordini is distinct from array['${id(3)}'::uuid] then raise exception 'Richiesto calcolo non necessario';end if;
  return query select '${id(3)}'::uuid,null::uuid,'${id(6)}'::uuid,'QA',20::numeric,'2026-01-01'::date,100::numeric;
 end$$;
 insert into public.orders values('${id(2)}','${id(1)}','cliente',null,null),('${id(3)}','${id(1)}','appaltatore_lavoro','a_misura',null),('${id(4)}','${id(1)}','appaltatore_lavoro','a_corpo',null);
 `);
 const original=readFileSync('supabase/migrations/20290313155500_commesse_storico_dipendenze.sql','utf8').match(/create or replace function public\.commesse_importi_finanziari\([\s\S]+?\nend \$\$;/i)![0];
 await db.exec(original.replace('select d.* from public.commessa_documenti_credito(p_company_id) d','select d.* from private.fattura_crediti_per_commessa_scope(p_company_id,coalesce(p_ids,\'{}\'::uuid[]),null) d'));
 // The discovery helper must preserve the registered implementation boundary in production.
 await db.exec(readFileSync('supabase/migrations/20290803090000_fattura_rpc_implementazioni.sql','utf8'));
 await expect(db.query('select * from public.commesse_importi_finanziari($1,$2::uuid[])',[id(1),[id(2),id(3),id(4)]])).rejects.toThrow('Richiesto calcolo non necessario');
 await db.exec(readFileSync('supabase/migrations/20290808091000_commesse_crediti_solo_a_misura.sql','utf8'));
 const result=await db.query<{id:string;crediti_misura:{fatturato:number;incassato:number;residuo:number}|null}>('select id,crediti_misura from public.commesse_importi_finanziari($1,$2::uuid[])order by id',[id(1),[id(2),id(3),id(4)]]);
 expect(result.rows).toEqual([{id:id(2),crediti_misura:null},{id:id(3),crediti_misura:expect.objectContaining({fatturato:100,incassato:20,residuo:80})},{id:id(4),crediti_misura:null}]);
 expect((await db.query('select * from public.commesse_importi_finanziari($1,$2::uuid[])',[id(1),[id(2),id(4)]])).rows).toHaveLength(2);
 expect((await db.query('select * from public.commesse_importi_finanziari($1,$2::uuid[])',[id(1),[]])).rows).toEqual([]);
 await db.exec("select set_config('qa.no_amounts','yes',false)");
 const hidden=await db.query<{crediti_misura:unknown}>('select crediti_misura from public.commesse_importi_finanziari($1,$2::uuid[])',[id(1),[id(3)]]);expect(hidden.rows).toEqual([{crediti_misura:null}]);
});
