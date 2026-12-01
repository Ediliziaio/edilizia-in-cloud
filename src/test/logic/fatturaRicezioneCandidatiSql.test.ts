import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll,beforeAll,expect,it } from 'vitest';
const id=(n:number)=>`00000000-0000-4000-a000-${String(n).padStart(12,'0')}`;
let db:PGlite;
beforeAll(async()=>{
 db=new PGlite();await db.waitReady;
 const source=readFileSync('src/test/logic/fatturaRicezioneAutonomaSenzaDdtSql.test.ts','utf8');
 const match=source.match(/await db\.exec\(`([\s\S]*?)`\);/);if(!match) throw new Error('Fixture mancata');
 await db.exec(match[1].replace(/\$\{id\((\d+)\)\}/g,(_m,n:string)=>id(Number(n))));
 await db.exec(`alter table warehouse_stock add column warehouse_id uuid,add column unita_misura text;
 create function public.unita_confrontabile(text) returns text language sql as $$select lower(coalesce($1,''))$$;
 alter table purchase_orders add column oda_number text;
 alter table fatture_ricevute add column numero_fattura text;
 create function public.warehouse_location_allowed_v3(uuid,uuid) returns boolean language sql as $$select $1='${id(1)}' and $2='${id(2)}'$$;
 create or replace function public.warehouse_access_v2(uuid,text) returns void language plpgsql as $$begin if current_setting('test.denied_warehouse',true)='yes' then raise exception 'magazzino negato' using errcode='42501';end if;end$$;`);
 for(const name of ['fattura-ricezione-autonoma-senza-ddt.sql','fattura-ricezione-autonoma-rettifica.sql','fattura-ricezione-autonoma-lettura.sql','ricezione-autonoma-unita-snapshot.sql']) await db.exec(readFileSync(`docs/sql-proposte/${name}`,'utf8'));
 await db.exec(`insert into companies values('${id(1)}');
 insert into fatture_ricevute(id,company_id,fornitore_id,tipo_documento,righe,stato) values('${id(10)}','${id(1)}','${id(3)}','TD01','[{"numero_linea":1,"descrizione":"Guarnizione","quantita":10,"unita_misura":"m","imponibile":100}]','ricevuta');
 insert into purchase_orders values('${id(4)}','${id(1)}','${id(3)}','ODA-1');
 insert into purchase_order_items(id,company_id,purchase_order_id,stock_item_id,unit_of_measure,description,sku) values('${id(5)}','${id(1)}','${id(4)}','${id(6)}','m','Guarnizione','G1');
 insert into warehouse_stock values('${id(6)}','${id(1)}','${id(2)}','m'),('${id(42)}','${id(99)}','${id(2)}','m'),('${id(60)}','${id(1)}','${id(99)}','m');
 insert into purchase_order_items(id,company_id,purchase_order_id,stock_item_id,unit_of_measure,description,sku) values('${id(61)}','${id(1)}','${id(4)}','${id(60)}','m','Altro deposito','D');
 insert into purchase_orders values('${id(40)}','${id(99)}','${id(3)}','ODA-ESTERNO');
 insert into purchase_order_items(id,company_id,purchase_order_id,stock_item_id,unit_of_measure,description,sku) values('${id(41)}','${id(99)}','${id(40)}','${id(42)}','m','Esterno','EXT');
 insert into warehouse_movements values('${id(43)}','${id(99)}','${id(42)}','${id(2)}','carico',10,10,now());
 insert into warehouse_oda_scan_receipts_v3 values('${id(2000)}','${id(99)}','${id(40)}','${id(41)}','${id(43)}','${id(2)}','${id(12)}',null,10,current_date);
 insert into warehouse_movements select ('00000000-0000-4000-a000-'||lpad((1000+i)::text,12,'0'))::uuid,'${id(1)}',case when i=1 then '${id(60)}'::uuid else '${id(6)}'::uuid end,case when i=1 then '${id(99)}'::uuid else '${id(2)}'::uuid end,'carico',10,10,now() from generate_series(1,28) i;
 insert into warehouse_oda_scan_receipts_v3 select ('00000000-0000-4000-a000-'||lpad((2000+i)::text,12,'0'))::uuid,'${id(1)}','${id(4)}',case when i=1 then '${id(61)}'::uuid else '${id(5)}'::uuid end,('00000000-0000-4000-a000-'||lpad((1000+i)::text,12,'0'))::uuid,case when i=1 then '${id(99)}'::uuid else '${id(2)}'::uuid end,'${id(12)}',null,10,current_date from generate_series(1,28) i;
 alter table warehouse_oda_scan_receipts_v3 disable trigger ricezione_unita_snapshot_guardia;
 update warehouse_oda_scan_receipts_v3 set unita_snapshot=null where id='${id(2003)}';
 alter table warehouse_oda_scan_receipts_v3 enable trigger ricezione_unita_snapshot_guardia;`);
},60000);
afterAll(async()=>await db.close());
const page=async(after:string|null=null)=> (await db.query<{v:{servizio_pronto:boolean;documento_compatibile?:boolean;candidati:{ricezione_id:string;puo_collegare?:boolean;unita_da_verificare?:boolean;quote?:{quota_id:string;residuo:number;rettifiche?:{motivo:string}[]}[]}[];altra_pagina?:boolean;dopo?:string}}>('select fattura_ricezioni_autonome_candidati($1,$2,$3) v',[id(10),'1',after])).rows[0].v;
it('non offre scrittura se i componenti economici non sono installati',async()=>{expect(await page()).toMatchObject({servizio_pronto:false,candidati:[]});});
it('filtra deposito prima del limite e pagina senza esporre altri depositi',async()=>{
 await db.exec(`create function private.ricezione_autonoma_costo_diretto(uuid,uuid) returns numeric language sql as $$select null::numeric$$;
 create function private.ricezione_autonoma_costo_certo(uuid,uuid) returns numeric language sql as $$select null::numeric -- RICEZIONE_DIRETTA_COSTO_V1
 $$;
 create function public.ddt_prezzo_stock(uuid,uuid) returns void language plpgsql as $$begin -- RICEZIONE_AUTONOMA_COSTO_V1
 return;end$$;
 create function private.ricezione_autonoma_scarico_incerto(uuid,uuid,timestamptz) returns boolean language sql as $$select false$$;
 create view private.office_order_economics_base as select private.ricezione_autonoma_scarico_incerto('${id(1)}','${id(6)}',now()) as n;
 create function public.fattura_ricezione_note_candidati(uuid,uuid,integer) returns jsonb language sql as $$select '{}'::jsonb -- UNITA_RICEZIONE_SNAPSHOT_V1
 $$;
 create function private.prova_trigger() returns trigger language plpgsql as $$begin return new;end$$;
 create trigger fattura_ricezione_costo after insert on fattura_ricezione_autonoma_quote for each row execute function private.prova_trigger();
 create trigger fattura_ricezione_rettifica_costo after insert on fattura_ricezione_autonoma_rettifiche for each row execute function private.prova_trigger();`);
 await db.query('select fattura_collega_ricezione_autonoma($1,$2,$3,$4,$5,true)',[id(10),'1',id(2002),4,id(88)]);
 await db.exec('alter table ricezione_autonoma_ddt_quote disable trigger fattura_ricezione_no_ddt');
 await db.query('insert into ricezione_autonoma_ddt_quote values($1,$2)',[id(1),id(2002)]);
 await db.exec('alter table ricezione_autonoma_ddt_quote enable trigger fattura_ricezione_no_ddt');
 const a=await page();expect(a.candidati.find(c=>c.ricezione_id===id(2003))?.unita_da_verificare).toBe(true);expect(a.candidati.find(c=>c.ricezione_id===id(2002))?.puo_collegare).toBe(false);expect(a.candidati.find(c=>c.ricezione_id===id(2002))?.quote?.[0]).toMatchObject({residuo:4});expect(a.servizio_pronto).toBe(true);expect(a.candidati).toHaveLength(25);expect(a.altra_pagina).toBe(true);expect(a.candidati.map(x=>x.ricezione_id)).not.toContain(id(2001));expect(a.candidati.map(x=>x.ricezione_id)).not.toContain(id(2000));
 const b=await page(a.dopo);expect(b.candidati).toHaveLength(2);expect(b.altra_pagina).toBe(false);expect(b.candidati.every(x=>!a.candidati.some(y=>y.ricezione_id===x.ricezione_id))).toBe(true);
 const quota=a.candidati.find(c=>c.ricezione_id===id(2002))!.quote![0];
 await db.query('select fattura_rettifica_ricezione_autonoma($1,4,$2,null,null,$3,false)',[quota.quota_id,'Abbinamento errato',id(89)]);
 const storico=(await page()).candidati.find(c=>c.ricezione_id===id(2002))!.quote![0];expect(storico.residuo).toBe(0);expect(storico.rettifiche?.[0].motivo).toBe('Abbinamento errato');
});
it('nega altre aziende e ruoli senza permesso',async()=>{
 await db.query("insert into fatture_ricevute(id,company_id,fornitore_id,tipo_documento,righe,stato) values($1,$2,$3,'TD01','[]','ricevuta')",[id(99),id(99),id(3)]);await expect(db.query('select fattura_ricezioni_autonome_candidati($1,$2,null)',[id(99),'1'])).rejects.toThrow('Non puoi');
 await db.exec("select set_config('test.denied','yes',false)");await expect(page()).rejects.toThrow('Non puoi');
 await db.exec("select set_config('test.denied','no',false),set_config('test.denied_warehouse','yes',false)");await expect(page()).rejects.toThrow('magazzino negato');
});
