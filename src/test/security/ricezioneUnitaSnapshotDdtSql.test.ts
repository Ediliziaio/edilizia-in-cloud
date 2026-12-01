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
 declare d record; r record; gia numeric; gia_precedente numeric; q numeric;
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
 await db.exec("create schema private; create role service_role");
 await db.exec(readFileSync("docs/sql-proposte/ricezione-autonoma-unita-snapshot.sql", "utf8"));
 await db.exec(readFileSync("docs/sql-proposte/ricezione-autonoma-unita-snapshot.sql", "utf8"));
},60000);

afterAll(async () => { await db?.close(); });
const collega = async (q: number, rd: number, rr: number, key: number) => db.query("select ricezione_autonoma_collega_ddt($1,$2,(select id from warehouse_oda_scan_receipts_v3 limit 1),$3,$4,$5,$6)",[id(41),id(42),q,rd,rr,id(key)]);
it("non inventa unità per una ricezione storica e blocca il collegamento DDT",async()=>{
 expect((await db.query('select unita_snapshot from warehouse_oda_scan_receipts_v3')).rows).toEqual([{unita_snapshot:null}]);
 await expect(collega(1,6,6,44)).rejects.toThrow('Unità storica non verificata');
 await expect(db.query("update warehouse_oda_scan_receipts_v3 set unita_snapshot='m'")).rejects.toThrow('immutabile');
 expect((await db.query('select count(*)::int n from ricezione_autonoma_ddt_quote')).rows).toEqual([{n:0}]);
});
it("fotografa l’unità alla ricezione e usa quella anche se cambia l’ordine",async()=>{
 const scans=JSON.stringify([{stock_item_id:id(4),oda_item_id:id(5),quantity:4,expected_received:6,serial_numbers:[]}]);
 await db.query('select warehouse_receive_oda_autonoma($1,$2,$3::jsonb,$4,$5,$6)',[id(3),id(2),scans,'2026-11-30',id(90),null]);
 const rec=(await db.query<{id:string;unita_snapshot:string}>('select id,unita_snapshot from warehouse_oda_scan_receipts_v3 where request_id=$1',[id(90)])).rows[0];expect(rec.unita_snapshot).toBe('m');
 const elenco=(await db.query<{v:{candidati:{ricezione_id:string;unita_da_verificare:boolean;unit_of_measure:string|null}[]}}>('select ricezione_autonoma_candidati_ddt($1,null,null) v',[id(3)])).rows[0].v.candidati;
 expect(elenco.find(x=>x.ricezione_id===rec.id)).toMatchObject({unita_da_verificare:false,unit_of_measure:'m'});expect(elenco.some(x=>x.unita_da_verificare && x.unit_of_measure===null)).toBe(true);
 await expect(db.query("update warehouse_oda_scan_receipts_v3 set unita_snapshot='pz' where id=$1",[rec.id])).rejects.toThrow('immutabile');
 await db.query("update purchase_order_items set unit_of_measure='pz' where id=$1",[id(5)]);await db.query("update ddt_righe set unita_misura='pz' where id=$1",[id(42)]);
 const link=()=>db.query('select ricezione_autonoma_collega_ddt($1,$2,$3,4,6,4,$4)',[id(41),id(42),rec.id,id(91)]);
 await expect(link()).rejects.toThrow('unità');
 await db.query("update ddt_righe set unita_misura='m' where id=$1",[id(42)]);await link();
 expect((await db.query('select count(*)::int n,sum(quantity)::int q from warehouse_movements')).rows).toEqual([{n:2,q:10}]);
});
