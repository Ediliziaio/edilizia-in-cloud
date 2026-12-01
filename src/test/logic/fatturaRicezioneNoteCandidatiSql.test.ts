import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll,beforeAll,expect,it } from 'vitest';
const id=(n:number)=>`00000000-0000-4000-a000-${String(n).padStart(12,'0')}`;
let db:PGlite;
beforeAll(async()=>{
 db=new PGlite();await db.waitReady;
 const source=readFileSync('src/test/logic/fatturaRicezioneAutonomaSenzaDdtSql.test.ts','utf8');const fixture=source.match(/await db\.exec\(`([\s\S]*?)`\);/)?.[1];if(!fixture)throw new Error('Fixture mancata');
 await db.exec(fixture.replace(/\$\{id\((\d+)\)\}/g,(_m,n:string)=>id(Number(n))));
 await db.exec('alter table fatture_ricevute add column numero_fattura text,add column data_fattura date');
 for(const name of ['fattura-ricezione-autonoma-senza-ddt.sql','fattura-ricezione-autonoma-rettifica.sql','fattura-ricezione-autonoma-note-lettura.sql']) await db.exec(readFileSync(`docs/sql-proposte/${name}`,'utf8'));
 await db.exec(`insert into companies values('${id(1)}');
 insert into fatture_ricevute(id,company_id,fornitore_id,tipo_documento,righe,stato) values('${id(10)}','${id(1)}','${id(3)}','TD01','[{"numero_linea":1,"quantita":10,"unita_misura":"m","imponibile":100}]','ricevuta');
 insert into purchase_orders values('${id(4)}','${id(1)}','${id(3)}');insert into purchase_order_items values('${id(5)}','${id(1)}','${id(4)}','${id(6)}','m','Guarnizione','G1');insert into warehouse_stock values('${id(6)}','${id(1)}');
 insert into warehouse_movements values('${id(7)}','${id(1)}','${id(6)}','${id(2)}','carico',10,10,now());
 insert into warehouse_oda_scan_receipts_v3 values('${id(8)}','${id(1)}','${id(4)}','${id(5)}','${id(7)}','${id(2)}','${id(12)}',null,10,current_date);`);
 await db.query('select fattura_collega_ricezione_autonoma($1,$2,$3,10,$4,true)',[id(10),'1',id(8),id(20)]);
 await db.exec(`insert into fatture_ricevute(id,company_id,fornitore_id,tipo_documento,righe,stato,numero_fattura,data_fattura)
 select ('00000000-0000-4000-a000-'||lpad((100+i)::text,12,'0'))::uuid,'${id(1)}','${id(3)}','TD04','[{"numero_linea":1,"quantita":2,"unita_misura":"m","imponibile":20,"descrizione":"Guarnizione"}]','ricevuta','NC-'||i,'2026-01-01' from generate_series(1,27) i;
 insert into fatture_ricevute(id,company_id,fornitore_id,tipo_documento,righe,stato,numero_fattura)
 values('${id(50)}','${id(99)}','${id(3)}','TD04','[{"quantita":2,"unita_misura":"m","imponibile":20}]','ricevuta','esterna'),
 ('${id(51)}','${id(1)}','${id(99)}','TD04','[{"quantita":2,"unita_misura":"m","imponibile":20}]','ricevuta','altro fornitore'),
 ('${id(52)}','${id(1)}','${id(3)}','TD04','[{"quantita":2,"unita_misura":"m","imponibile":20}]','annullata','annullata'),
 ('${id(53)}','${id(1)}','${id(3)}','TD04','[{"quantita":2,"unita_misura":"pz","imponibile":20}]','ricevuta','altra unità'),
 ('${id(54)}','${id(1)}','${id(3)}','TD04','[{"quantita":2,"unita_misura":"m","imponibile":22}]','ricevuta','altro prezzo');`);
},60000);
afterAll(async()=>await db.close());
async function quota(){return (await db.query<{id:string}>('select id from fattura_ricezione_autonoma_quote')).rows[0].id;}
type Pagina={candidati:{nota_id:string;riga:string;residuo:number}[];altra_pagina:boolean;dopo_nota:string;dopo_posizione:number};
async function page(q:string,after:string|null=null,pos:number|null=null){return (await db.query<{v:Pagina}>('select fattura_ricezione_note_candidati($1,$2,$3) v',[q,after,pos])).rows[0].v;}
it('filtra azienda, fornitore, stato, unità e prezzo prima di paginare',async()=>{
 const q=await quota(),a=await page(q);expect(a.candidati).toHaveLength(25);expect(a.altra_pagina).toBe(true);
 expect(a.candidati.every(c=>Number(c.nota_id.slice(-12))>=101)).toBe(true);
 const b=await page(q,a.dopo_nota,a.dopo_posizione);expect(b.candidati).toHaveLength(2);expect(b.altra_pagina).toBe(false);expect(b.candidati.every(c=>!a.candidati.some(v=>v.nota_id===c.nota_id))).toBe(true);
});
it('sottrae le rettifiche registrate e non riutilizza la stessa riga',async()=>{
 const q=await quota();await db.query('select fattura_rettifica_ricezione_autonoma($1,1,$2,$3,$4,$5,true)',[q,'Storno',id(101),'1',id(21)]);
 const a=await page(q);expect(a.candidati.find(c=>c.nota_id===id(101))?.residuo).toBe(1);
});
it('nega lettura con deposito, azienda o ruolo non autorizzato',async()=>{
 const q=await quota();await db.exec("select set_config('test.denied','yes',false)");await expect(page(q)).rejects.toThrow('Non puoi');await db.exec("select set_config('test.denied','no',false)");
 await db.exec("create or replace function public.warehouse_location_access_v3(uuid,uuid) returns void language plpgsql as $$begin raise exception 'deposito negato' using errcode='42501';end$$");
 await expect(page(q)).rejects.toThrow('deposito negato');
 await expect(db.query('select fattura_ricezione_note_candidati($1,null,null)',[id(999)])).rejects.toThrow('Non puoi');
});
