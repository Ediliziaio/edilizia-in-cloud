import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll,beforeAll,expect,it } from "vitest";

const id=(n:number)=>"00000000-0000-4000-a000-"+String(n).padStart(12,"0");
const [azienda,pianta,utente,preventivo,ordine,riga,oda]=[1,2,3,4,5,6,7].map(id);
let db:PGlite;
beforeAll(async()=>{
  db=new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create schema auth;
    grant usage on schema auth to authenticated;
    create function auth.uid() returns uuid language sql as $$select '${utente}'::uuid$$;
    create function public.get_my_company_id() returns uuid language sql as $$select current_setting('test.azienda')::uuid$$;
    create function public.utente_sola_lettura(uuid) returns boolean language sql as $$select false$$;
    create function public.commercial_ancestor_access(uuid,jsonb,text) returns boolean language sql as $$select true$$;
    create table planimetrie(id uuid primary key,company_id uuid,versione_corrente integer,quote_id uuid,contact_id uuid,deleted_at timestamp);
    create table quotes(id uuid primary key,company_id uuid,quote_number text,status text,title text,contact_id uuid,created_by uuid,deleted_at timestamp,signed_at timestamp);
    create table quote_items(id uuid default gen_random_uuid(),quote_id uuid,company_id uuid,sort_order integer,name text,quantity numeric,unit_of_measure text,unit_price numeric,prezzo_acquisto numeric,computo_voce_id uuid);
    create table orders(id uuid,company_id uuid,quote_id uuid);
    create table order_items(id uuid,order_id uuid,name text,quantity numeric,unita_misura text,unit_price numeric,purchase_price numeric,computo_voce_id uuid,position integer);
    create table purchase_orders(id uuid,company_id uuid,order_id uuid,oda_number text,status text);
    create table purchase_order_items(id uuid,company_id uuid,purchase_order_id uuid,order_item_id uuid,quantity numeric,quantity_received numeric,unit_of_measure text);
    create table warehouse_movements(company_id uuid,order_id uuid,order_item_id uuid);
    create table computo_voci_misure(company_id uuid,voce_id uuid,planimetria_id uuid,planimetria_versione int,planimetria_chiavi text[]);
    create function public.generate_quote_number(uuid) returns text language sql as $$select 'P-1'::text$$;
    create function public.save_quote_items_atomic(uuid,uuid,jsonb) returns jsonb language plpgsql as $$
    begin
      insert into public.quote_items(quote_id,company_id,sort_order,name,quantity,unit_of_measure,unit_price,prezzo_acquisto)
      select $1,$2,n-1,v->>'name',(v->>'quantity')::numeric,v->>'unit_of_measure',(v->>'unit_price')::numeric,5 from jsonb_array_elements($3) with ordinality x(v,n);
      return jsonb_build_object('ok',true,'inserted',jsonb_array_length($3));
    end;$$;
    grant select,insert,update on all tables in schema public to authenticated;
    insert into planimetrie values ('${pianta}','${azienda}',2,null,null,null);
    insert into orders values ('${ordine}','${azienda}','${preventivo}');
    insert into order_items values ('${riga}','${ordine}','Gres',3,'mq',10,5,null,0);
    insert into purchase_orders values ('${oda}','${azienda}','${ordine}','ODA1','ricevuto');
    insert into purchase_order_items values (gen_random_uuid(),'${azienda}','${oda}','${riga}',3,3,'mq');
    insert into warehouse_movements values ('${azienda}','${ordine}','${riga}');
  `);
  const sql=readFileSync("supabase/migrations/20300205165237_planimetria_traccia_commessa.sql","utf8");
  await db.exec(sql);
  await db.exec(sql);
  await db.exec(`
    alter table order_items add column planimetria_documento_id uuid, add column origini jsonb;
    alter table warehouse_movements add column id uuid default gen_random_uuid(), add column created_at timestamp default now(),
      add column movement_type text default 'uscita', add column quantity numeric default 3, add column rientro_commessa boolean default false;
    create table order_attachments(id uuid,order_id uuid,file_name text,revisione text);
    grant select on order_attachments to authenticated;
    update order_items set origini='[{"tipo":"planimetria","conteggio_id":"C1","simbolo":"presa"}]';
  `);
  await db.exec(readFileSync("supabase/migrations/20300206102000_planimetria_storico_movimenti.sql","utf8"));
  await db.exec(`set role authenticated;set test.azienda='${azienda}'`);
},60000);
afterAll(async()=>db.close());
it("salva origine e offerta insieme, rifiuta ambiguità e isola le aziende",async()=>{
  const crea=(chiave:string)=>db.query("select planimetria_crea_preventivo($1,$2,2,$3,'Lavori',null,$4)",[azienda,pianta,preventivo,JSON.stringify([{name:"Gres",quantity:3,unit_price:10,unit_of_measure:"mq",origine_pianta:{chiave,variante:"A"}}])]);
  await expect(crea("")).rejects.toThrow();
  expect((await db.query("select * from quotes")).rows).toHaveLength(0);
  await crea("pavimento");
  await crea("altro");
  const leggi=async()=> (await db.query<{d:unknown[]}>("select planimetria_traccia_commessa($1) d",[ordine])).rows[0].d;
  expect(await leggi()).toMatchObject([{origine:{pianta,versione:2,chiave:"pavimento",variante:"A"},preventivo,metodo:"confronto",acquisti:[{id:oda,ricevuta:3}],movimenti:1}]);
  expect(await leggi()).toMatchObject([{conteggi:[{id:"C1",simbolo:"presa"}],cronologia:[{tipo:"uscita",quantita:3}]}]);
  await db.exec("update quote_items set id=gen_random_uuid()");
  expect(await leggi()).toMatchObject([{origine:{originale:false}}]);
  await db.exec("insert into quote_items select gen_random_uuid(),quote_id,company_id,1,name,quantity,unit_of_measure,20,prezzo_acquisto,null from quote_items");
  expect(await leggi()).toMatchObject([{origine:null,metodo:"confronto"}]);
  await db.exec("insert into order_items select gen_random_uuid(),order_id,name,quantity,unita_misura,unit_price,purchase_price,null,1 from order_items");
  expect(await leggi()).toMatchObject([{metodo:"da_verificare",origine:null},{metodo:"da_verificare",origine:null}]);
  await db.exec(`set test.azienda='${id(50)}'`);
  expect(await leggi()).toEqual([]);
  expect((await db.query("select * from planimetria_origini_offerta")).rows).toHaveLength(0);
  await expect(db.exec("delete from planimetria_origini_offerta")).rejects.toThrow();
});
