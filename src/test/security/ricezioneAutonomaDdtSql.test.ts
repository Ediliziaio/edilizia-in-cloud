import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";

const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
let db: PGlite;

beforeAll(async () => {
 db = new PGlite(); await db.waitReady;
 const fixture = readFileSync("src/test/security/ricezioneOdaAutonomaSql.test.ts", "utf8");
 let ddl = fixture.match(/await db\.exec\(`([\s\S]*?)`\);/)?.[1];
 if (!ddl) throw new Error("Fixture magazzino non trovata");
 ddl = ddl.replace(/\$\{id\((\d+)\)\}/g, (_all,n: string) => id(Number(n)));
 await db.exec(ddl);
 const storico = readFileSync("supabase/migrations/20290420125000_magazzino_flussi_transazionali.sql", "utf8");
 const funzione = (pattern: RegExp) => { const m=storico.match(pattern); if(!m) throw new Error("Funzione non trovata"); return m[0]; };
 await db.exec(funzione(/CREATE OR REPLACE FUNCTION public\.receive_from_oda_via_scans\([\s\S]*?\nEND \$\$;/).replace("PERFORM public.warehouse_location_access_v3(c,p_warehouse_id);", "PERFORM public.warehouse_location_access_v3(c,p_warehouse_id); PERFORM public.warehouse_receipt_assert_v4(p_oda_id);"));
 await db.exec(funzione(/CREATE OR REPLACE FUNCTION public\.warehouse_receipt_totals_v4\([\s\S]*?\n\$\$;/));
 await db.exec(funzione(/CREATE OR REPLACE FUNCTION public\.warehouse_receipt_assert_v4\([\s\S]*?\nEND \$\$;/));
 await db.exec(readFileSync("docs/sql-proposte/ricezione-oda-autonoma.sql", "utf8"));
 await db.exec(`alter table ddt_ricezione add column supplier_id uuid, add column stato text, add column numero_ddt text, add column data_ricezione date;
 alter table purchase_order_items add column description text;
 create table companies(id uuid primary key);
 insert into companies values('${id(1)}');
 create table ddt_righe(id uuid primary key,company_id uuid,ddt_ricezione_id uuid,purchase_order_item_id uuid,quantita numeric,unita_misura text,descrizione text);
 create table ddt_consegne(id uuid primary key default gen_random_uuid(),company_id uuid,ddt_id uuid,riga_id uuid,quantita numeric,operazione_id uuid,purchase_order_item_id uuid);
 create function utente_bloccato() returns boolean language sql as $$select false$$;
 create function utente_e_cliente_esterno() returns boolean language sql as $$select false$$;
 create function utente_sola_lettura(uuid) returns boolean language sql as $$select false$$;
 create function user_can_access_company(uuid) returns boolean language sql as $$select $1='${id(1)}'::uuid$$;
 create function warehouse_location_allowed_v3(uuid,uuid) returns boolean language sql as $$select $1='${id(1)}'::uuid and $2='${id(2)}'::uuid$$;
 create function ddt_unita(text) returns text language sql as $$select coalesce($1,'')$$;
 create function ddt_conferma_consegna(p_id uuid,p_ddt uuid,p_righe jsonb) returns jsonb language plpgsql as $$
 declare d record; r record; po public.purchase_orders%rowtype; gia numeric; gia_precedente numeric; q numeric;
 begin
  select * into d from ddt_ricezione where id=p_ddt for update;
  select * into r from ddt_righe where id=(p_righe->0->>'riga_id')::uuid for update;
  q:=(p_righe->0->>'quantita')::numeric;
  select coalesce(sum(quantita),0) into gia from ddt_consegne where riga_id=r.id;
  select coalesce(sum(quantita),0) into gia_precedente from ddt_consegne where riga_id=r.id and operazione_id <> p_id;
  if p_righe->0 ? 'residuo_atteso' and (p_righe->0->>'residuo_atteso')::numeric <> r.quantita-gia_precedente then raise exception 'residuo cambiato';end if;
  if gia+q>r.quantita then raise exception 'residuo insufficiente';end if;
  insert into ddt_consegne(company_id,ddt_id,riga_id,quantita,operazione_id) values(d.company_id,d.id,r.id,q,p_id);
  update warehouse_stock set quantity=quantity+q where id='${id(4)}';
  return jsonb_build_object('gia',gia,'gia_precedente',gia_precedente);
 end$$;
 create function oda_registra_arrivo(p_oda_id uuid,p_righe jsonb,p_num text,p_data date,p_wh uuid,p_note text,p_file text,p_ddt_id uuid) returns void language plpgsql as $$
 declare v_company_id uuid:='${id(1)}';
begin
 IF v_company_id IS NULL THEN RAISE EXCEPTION 'Nessuna azienda attiva'; END IF;
 return;end$$;
 update purchase_orders set supplier_id='${id(40)}' where id='${id(3)}';
 insert into ddt_ricezione(id,company_id,purchase_order_id,warehouse_id,supplier_id,stato) values('${id(41)}','${id(1)}','${id(3)}','${id(2)}','${id(40)}','da_verificare');
 insert into ddt_righe values('${id(42)}','${id(1)}','${id(41)}','${id(5)}',6,'m',null);`);
 const scans=JSON.stringify([{stock_item_id:id(4),oda_item_id:id(5),quantity:6,expected_received:0,serial_numbers:[]}]);
 await db.query("select warehouse_receive_oda_autonoma($1,$2,$3::jsonb,$4,$5,$6)",[id(3),id(2),scans,"2026-11-30",id(43),null]);
 await db.exec(readFileSync("docs/sql-proposte/collega-ricezione-autonoma-ddt.sql", "utf8"));
 await db.exec(readFileSync("docs/sql-proposte/collega-ricezione-autonoma-ddt.sql", "utf8"));
},60000);

afterAll(async () => { await db?.close(); });
const collega = async (q: number, rd: number, rr: number, key: number) => db.query("select ricezione_autonoma_collega_ddt($1,$2,(select id from warehouse_oda_scan_receipts_v3 limit 1),$3,$4,$5,$6)",[id(41),id(42),q,rd,rr,id(key)]);
it("non ignora ricezioni di ordini senza fornitore quando la bolla ha un fornitore", async () => {
 await db.query("update purchase_orders set supplier_id=null where id=$1",[id(3)]);
 await db.query("update ddt_righe set purchase_order_item_id=null where id=$1",[id(42)]);
 const candidati=await db.query<{v:{candidati:Array<{riga_id:string}>}}>("select ricezione_autonoma_candidati_ddt($1) v",[id(3)]);
 expect(candidati.rows[0].v.candidati.some(x=>x.riga_id===id(42))).toBe(true);
 await expect(db.query("select ddt_conferma_consegna($1,$2,$3::jsonb)",[id(98),id(41),JSON.stringify([{riga_id:id(42),quantita:1}])])).rejects.toThrow("ricezioni precedenti");
 await db.query("update purchase_orders set supplier_id=$1 where id=$2",[id(40),id(3)]);
 await db.query("update ddt_righe set purchase_order_item_id=$1 where id=$2",[id(5),id(42)]);
});
it("blocca una bolla non ancora abbinata quando esiste una ricezione precedente dello stesso fornitore", async () => {
 await db.query("update ddt_righe set purchase_order_item_id=null where id=$1",[id(42)]);
 const righe=JSON.stringify([{riga_id:id(42),quantita:3}]);
 await expect(db.query("select ddt_conferma_consegna($1,$2,$3::jsonb)",[id(46),id(41),righe])).rejects.toThrow("ricezioni precedenti");
 await expect(db.query("select oda_registra_arrivo($1,$2::jsonb,null,null,null,null,null,$3)",[id(3),"[]",id(41)])).rejects.toThrow("Bolla collegata");
 expect((await db.query("select quantity from warehouse_stock")).rows).toEqual([{quantity:"6"}]);
 await db.query("update ddt_righe set purchase_order_item_id=$1 where id=$2",[id(5),id(42)]);
});
it("collega quantità parziale senza nuovi carichi e rende idempotente il retry", async () => {
 const prima=await db.query<{ v: { candidati: Array<{ residuo_ddt: number; residuo_ricezione: number; collegata: number }> } }>("select ricezione_autonoma_candidati_ddt($1) v",[id(3)]);
 expect(prima.rows[0].v.candidati).toMatchObject([{residuo_ddt:6,residuo_ricezione:6,collegata:0}]);
 const a=await collega(3.5,6,6,44), b=await collega(3.5,6,6,44);
 expect(a.rows).toEqual(b.rows);
 expect((await db.query("select quantity from warehouse_stock")).rows).toEqual([{quantity:"6"}]);
 expect((await db.query("select count(*)::int as n from warehouse_movements")).rows).toEqual([{n:1}]);
 expect((await db.query("select quantita from ricezione_autonoma_ddt_quote")).rows).toEqual([{quantita:"3.5"}]);
 const dopo=await db.query<{ v: { candidati: Array<{ residuo_ddt: number; residuo_ricezione: number; collegata: number }> } }>("select ricezione_autonoma_candidati_ddt($1) v",[id(3)]);
 expect(dopo.rows[0].v.candidati).toMatchObject([{residuo_ddt:2.5,residuo_ricezione:2.5,collegata:3.5}]);
 await expect(collega(1,6,6,45)).rejects.toThrow("cambiate");
});
it("blocca la ricezione DDT ordinaria sulla quota già collegata", async () => {
 const righe=JSON.stringify([{riga_id:id(42),quantita:3}]);
 await expect(db.query("select ddt_conferma_consegna($1,$2,$3::jsonb)",[id(46),id(41),righe])).rejects.toThrow("ricezioni precedenti");
 await expect(db.query("select oda_registra_arrivo($1,$2::jsonb,null,null,null,null,null,$3)",[id(3),"[]",id(41)])).rejects.toThrow("Bolla collegata");
 expect((await db.query("select quantity from warehouse_stock")).rows).toEqual([{quantity:"6"}]);
});
it("nega collegamenti a fornitori o aziende diverse", async () => {
 await expect(db.query("select ricezione_autonoma_candidati_ddt($1)",[id(99)])).rejects.toThrow("Non puoi");
 await db.exec("set test.denied='yes'");
 await expect(db.query("select ricezione_autonoma_candidati_ddt($1)",[id(3)])).rejects.toThrow("non autorizzato");
 await db.exec("set test.denied='no'");
 await db.query("insert into warehouses(id) values($1) on conflict do nothing",[id(99)]);
 await db.query("update warehouse_oda_scan_receipts_v3 set warehouse_id=$1",[id(99)]);
 const nascosta=await db.query<{v:{candidati:unknown[];altra_pagina:boolean}}>("select ricezione_autonoma_candidati_ddt($1) v",[id(3)]);
 expect(nascosta.rows[0].v).toMatchObject({candidati:[],altra_pagina:false});
 await db.query("update warehouse_oda_scan_receipts_v3 set warehouse_id=$1",[id(2)]);
 await db.query("update ddt_ricezione set supplier_id=$1 where id=$2",[id(99),id(41)]);
 await expect(collega(1,2.5,2.5,47)).rejects.toThrow("fornitore");
 await db.query("update ddt_ricezione set company_id=$1 where id=$2",[id(99),id(41)]);
 await expect(collega(1,2.5,2.5,48)).rejects.toThrow("Non puoi");
 expect((await db.query("select count(*)::int as n from warehouse_movements")).rows).toEqual([{n:1}]);
});
it("consente una consegna distinta solo dopo verifica motivata e circoscritta alla riga", async () => {
 await db.query("update ddt_ricezione set company_id=$1,supplier_id=$2 where id=$3",[id(1),id(40),id(41)]);
 await db.query("insert into ddt_righe values($1,$2,$3,null,2,'m','Articolo DDT'),($4,$2,$3,null,2,'m','Altra riga')",[id(51),id(1),id(41),id(52)]);
 const ricezione=(await db.query<{id:string}>("select id from warehouse_oda_scan_receipts_v3 limit 1")).rows[0].id;
 const verifica=(riga:string,motivo:string,key:number)=>db.query("select ricezione_autonoma_escludi_ddt($1,$2,$3,$4,$5)",[id(41),riga,ricezione,motivo,id(key)]);
 await expect(verifica(id(51),"no",53)).rejects.toThrow("Indica perché");
 const a=await verifica(id(51),"Consegna diversa verificata",54), b=await verifica(id(51),"Consegna diversa verificata",54);
 expect(a.rows).toEqual(b.rows);
 expect((await db.query("select motivazione,created_by from ricezione_autonoma_ddt_esclusioni")).rows).toEqual([{motivazione:"Consegna diversa verificata",created_by:id(9)}]);
 const righe=(riga:string)=>JSON.stringify([{riga_id:riga,quantita:1}]);
 await expect(db.query("select ddt_conferma_consegna($1,$2,$3::jsonb)",[id(55),id(41),righe(id(52))])).rejects.toThrow("ricezioni precedenti");
 await db.query("select ddt_conferma_consegna($1,$2,$3::jsonb)",[id(56),id(41),righe(id(51))]);
 expect((await db.query("select quantity from warehouse_stock")).rows).toEqual([{quantity:"7"}]);
});
it("esclude i depositi negati prima di pagina e indicatore, anche al ventiseiesimo risultato", async () => {
 await db.exec(`insert into purchase_orders(id,company_id,status,oda_number,supplier_id) values('${id(700)}','${id(1)}','confermato','ALTRA','${id(740)}');
 insert into ddt_ricezione(id,company_id,purchase_order_id,warehouse_id,supplier_id,stato) values('${id(741)}','${id(1)}','${id(700)}','${id(2)}','${id(740)}','da_verificare');
 insert into purchase_order_items(id,company_id,purchase_order_id,stock_item_id,quantity,unit_of_measure) values('${id(701)}','${id(1)}','${id(700)}','${id(4)}',10,'m');
 insert into ddt_righe(id,company_id,ddt_ricezione_id,purchase_order_item_id,quantita,unita_misura)
 select ('00000000-0000-4000-a000-'||lpad((800+g)::text,12,'0'))::uuid,'${id(1)}','${id(741)}','${id(701)}',1,'m' from generate_series(1,25) g;
 insert into warehouse_oda_scan_receipts_v3(id,company_id,purchase_order_id,purchase_order_item_id,quantity_received,warehouse_id,request_id,movimento_id)
 select '${id(710)}',company_id,'${id(700)}','${id(701)}',1,'${id(2)}',request_id,movimento_id from warehouse_oda_scan_receipts_v3 where purchase_order_id='${id(3)}' limit 1;
 insert into warehouse_oda_scan_receipts_v3(id,company_id,purchase_order_id,purchase_order_item_id,quantity_received,warehouse_id,request_id,movimento_id)
 select '${id(711)}',company_id,'${id(700)}','${id(701)}',1,'${id(99)}',request_id,movimento_id from warehouse_oda_scan_receipts_v3 where purchase_order_id='${id(3)}' limit 1;`);
 const leggi=()=>db.query<{v:{candidati:Array<{ricezione_id:string}>;altra_pagina:boolean;dopo_ricezione:string;dopo_riga:string}}>("select ricezione_autonoma_candidati_ddt($1) v",[id(700)]);
 const prima=(await leggi()).rows[0].v;
 expect(prima.candidati).toHaveLength(25);expect(prima.altra_pagina).toBe(false);
 await db.exec(`insert into warehouse_oda_scan_receipts_v3(id,company_id,purchase_order_id,purchase_order_item_id,quantity_received,warehouse_id,request_id,movimento_id)
 select '${id(712)}',company_id,purchase_order_id,purchase_order_item_id,quantity_received,warehouse_id,request_id,movimento_id from warehouse_oda_scan_receipts_v3 where id='${id(710)}';`);
 const conAltra=(await leggi()).rows[0].v;
 expect(conAltra.altra_pagina).toBe(true);
 const seconda=await db.query<{v:{candidati:Array<{ricezione_id:string}>;altra_pagina:boolean}}>("select ricezione_autonoma_candidati_ddt($1,$2,$3) v",[id(700),conAltra.dopo_ricezione,conAltra.dopo_riga]);
 expect(seconda.rows[0].v.candidati).toHaveLength(25);
 expect(seconda.rows[0].v.candidati.every(x=>x.ricezione_id===id(712))).toBe(true);
 expect(seconda.rows[0].v.altra_pagina).toBe(false);
});
it("revoca con motivazione, conserva audit, protegge replay e blocca dopo movimenti DDT", async () => {
 await db.exec(`insert into ddt_ricezione(id,company_id,supplier_id,stato) values('${id(750)}','${id(1)}','${id(40)}','da_verificare');
 insert into ddt_righe values('${id(751)}','${id(1)}','${id(750)}','${id(5)}',3,'m','Cemento');`);
 const ricezione=(await db.query<{id:string}>("select id from warehouse_oda_scan_receipts_v3 where purchase_order_id=$1 limit 1",[id(3)])).rows[0].id;
 const esclusione=await db.query<{v:{verifica_id:string}}>("select ricezione_autonoma_escludi_ddt($1,$2,$3,$4,$5) v",[id(750),id(751),ricezione,"Verifica iniziale diversa",id(752)]);
 const eid=esclusione.rows[0].v.verifica_id;
 const revoca=(key:number,motivo="Verifica iniziale errata")=>db.query("select ricezione_autonoma_revoca_esclusione($1,$2,$3,$4)",[id(750),eid,motivo,id(key)]);
 await expect(revoca(753,"errore")).rejects.toThrow("motivo");
 await db.exec("set test.denied='yes'");await expect(revoca(753)).rejects.toThrow("non autorizzato");await db.exec("set test.denied='no'");
 const a=await revoca(753),b=await revoca(753);expect(a.rows).toEqual(b.rows);
 expect((await db.query("select revoked_by,revoked_reason from ricezione_autonoma_ddt_esclusioni where id=$1",[eid])).rows).toEqual([{revoked_by:id(9),revoked_reason:"Verifica iniziale errata"}]);
 await expect(revoca(754)).rejects.toThrow("già revocata");
 const successiva=await db.query<{v:{verifica_id:string}}>("select ricezione_autonoma_escludi_ddt($1,$2,$3,$4,$5) v",[id(750),id(751),ricezione,"Nuova verifica diversa",id(755)]);
 await db.query("insert into goods_receipts(company_id,ddt_ricezione_id,quantity_received) values($1,$2,1)",[id(1),id(750)]);
 await expect(db.query("select ricezione_autonoma_revoca_esclusione($1,$2,$3,$4)",[id(750),successiva.rows[0].v.verifica_id,"Verifica iniziale errata",id(757)])).rejects.toThrow("già registrazioni");
 await db.query("delete from goods_receipts where ddt_ricezione_id=$1",[id(750)]);
 await db.query("insert into warehouse_oda_scan_receipts_v3(id,company_id,purchase_order_id,purchase_order_item_id,quantity_received,warehouse_id,request_id,movimento_id,ddt_ricezione_id) select $1,company_id,purchase_order_id,purchase_order_item_id,1,warehouse_id,request_id,movimento_id,$2 from warehouse_oda_scan_receipts_v3 where id=$3",[id(758),id(750),ricezione]);
 await expect(db.query("select ricezione_autonoma_revoca_esclusione($1,$2,$3,$4)",[id(750),successiva.rows[0].v.verifica_id,"Verifica iniziale errata",id(757)])).rejects.toThrow("già registrazioni");
 await db.query("delete from warehouse_oda_scan_receipts_v3 where id=$1",[id(758)]);
 await db.query("insert into ddt_consegne(company_id,ddt_id,riga_id,quantita,operazione_id) values($1,$2,$3,1,$4)",[id(1),id(750),id(751),id(756)]);
 await expect(db.query("select ricezione_autonoma_revoca_esclusione($1,$2,$3,$4)",[id(750),successiva.rows[0].v.verifica_id,"Verifica iniziale errata",id(757)])).rejects.toThrow("già registrazioni");
});
it("pagina un volume di 100 ricezioni e 1000 righe senza restituire più di 25 combinazioni", async () => {
 await db.exec(`insert into warehouse_oda_scan_receipts_v3(id,company_id,purchase_order_id,purchase_order_item_id,order_item_id,quantity_received,receipt_date,warehouse_id,confirmed_by,request_id,notes,movimento_id,ddt_ricezione_id)
 select md5('ricezione-'||g)::uuid,company_id,purchase_order_id,purchase_order_item_id,order_item_id,quantity_received,receipt_date,warehouse_id,confirmed_by,request_id,notes,movimento_id,ddt_ricezione_id from warehouse_oda_scan_receipts_v3 cross join generate_series(1,99) g where purchase_order_id='${id(3)}' limit 99;
 insert into ddt_righe(id,company_id,ddt_ricezione_id,purchase_order_item_id,quantita,unita_misura,descrizione)
 select md5('riga-'||g)::uuid,'${id(1)}','${id(41)}','${id(5)}',6,'m','Riga prova' from generate_series(1,997) g;`);
 const inizio=performance.now();
 const prima=await db.query<{v:{candidati:Array<{ricezione_id:string;riga_id:string}>;altra_pagina:boolean;dopo_ricezione:string;dopo_riga:string}}>("select ricezione_autonoma_candidati_ddt($1) v",[id(3)]);
 const ms=performance.now()-inizio;
 const p=prima.rows[0].v;
 expect(p.candidati).toHaveLength(25); expect(p.altra_pagina).toBe(true);
 const seconda=await db.query<{v:{candidati:Array<{ricezione_id:string;riga_id:string}>}}>("select ricezione_autonoma_candidati_ddt($1,$2,$3) v",[id(3),p.dopo_ricezione,p.dopo_riga]);
 expect(seconda.rows[0].v.candidati).toHaveLength(25);
 const chiavi=[...p.candidati,...seconda.rows[0].v.candidati].map(x=>`${x.ricezione_id}:${x.riga_id}`);
 expect(new Set(chiavi).size).toBe(50);
 console.info(`Fixture PGlite 100×1000: prima pagina 25 righe in ${ms.toFixed(0)} ms`);
},60000);

it("serializza e blocca i quattro percorsi legacy sulle bolle con verifiche", async () => {
 await db.exec(`create function insert_goods_receipt_atomic(p_order_item_id uuid,p_warehouse_id uuid,p_quantity_received numeric,p_quality_check_status text,p_supplier_id uuid,p_ddt_number text,p_ddt_photo_url text,p_ddt_ricezione_id uuid,p_quality_notes text,p_notes text) returns uuid language plpgsql as $$
begin
 return p_order_item_id; end$$;
 create function warehouse_register_carico_v2(p_warehouse_id uuid,p_supplier_id uuid,p_scans jsonb,p_request_id uuid,p_ddt_ricezione_id uuid,p_notes text) returns jsonb language plpgsql as $$
begin
 return '{}'::jsonb; end$$;`);
 const proposta=readFileSync("docs/sql-proposte/guardia-ddt-arrivi-legacy.sql","utf8");
 await db.exec(proposta);await db.exec(proposta);
 const p=id(750);
 await expect(db.query("select receive_from_oda_via_scans($1,$2,'[]'::jsonb,null,$3)",[id(3),id(2),p])).rejects.toThrow("conferma DDT per riga");
 await expect(db.query("select insert_goods_receipt_atomic($1,$2,1,'ok',null,null,null,$3,null,null)",[id(5),id(2),p])).rejects.toThrow("conferma DDT per riga");
 await expect(db.query("select warehouse_register_carico_v2($1,null,'[]'::jsonb,$2,$3,null)",[id(2),id(990),p])).rejects.toThrow("conferma DDT per riga");
 await expect(db.query("select oda_registra_arrivo($1,'[]'::jsonb,null,null,null,null,null,$2)",[id(3),p])).rejects.toThrow("conferma DDT per riga");
 await db.query("insert into ddt_ricezione(id,company_id,supplier_id,stato) values($1,$2,$3,'da_verificare')",[id(991),id(1),id(992)]);
 await expect(db.query("select warehouse_register_carico_v2($1,null,'[]'::jsonb,$2,$3,null)",[id(2),id(993),id(991)])).resolves.toBeTruthy();
 const scans=JSON.stringify([{stock_item_id:id(4),oda_item_id:id(5),quantity:1,expected_received:6,serial_numbers:[]}]);
 const count=(await db.query("select count(*)::int n from warehouse_movements")).rows;
 await expect(db.query("select warehouse_receive_oda_autonoma($1,$2,$3::jsonb,$4,$5,null)",[id(3),id(2),scans,"2026-11-30",id(994)])).rejects.toThrow("consegne DDT non riconciliate");
 expect((await db.query("select count(*)::int n from warehouse_movements")).rows).toEqual(count);
});
