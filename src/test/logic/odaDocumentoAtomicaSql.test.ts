import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, beforeEach, afterAll, expect, it } from "vitest";
const company="00000000-0000-4000-a000-000000000001", order="00000000-0000-4000-a000-000000000002", supplier="00000000-0000-4000-a000-000000000003", other="00000000-0000-4000-a000-000000000099";
let db:PGlite;
beforeAll(async()=>{
 db=new PGlite();await db.waitReady;
 await db.exec(readFileSync("src/test/fixtures/oda-documento/schema.sql","utf8"));
 await db.exec(readFileSync("supabase/migrations/20290811120000_oda_documento_creazione_atomica.sql","utf8"));
},60000);
beforeEach(async()=>{await db.exec(`reset role;reset qa.readonly;reset qa.purchasing;reset qa.commercial;reset qa.order_visible;truncate purchase_order_items,purchase_orders,order_attachments,order_items,suppliers,orders;insert into orders values('${order}','${company}'),('${other}','${other}');insert into suppliers values('${supplier}','${company}'),('${other}','${other}');set role authenticated;`);});
afterAll(async()=>{await db?.close();});
const line=(description="Materiale")=>({description,quantity:2,unit_price:10,vat_rate:22,unit_of_measure:"pz"});
const header={origine:"documento",attachment_url:`orders/${order}/file.pdf`,file_name:"file.pdf",file_size:100,file_type:"application/pdf"};
const request="00000000-0000-4000-a000-000000000005";
const create=(rows:Record<string,unknown>[]=[line()],id=request,head=header,hash:string|null="a".repeat(64),tenant=company,job=order,vendor=supplier)=>db.query<{result:{poId:string,riutilizzata:boolean}}>("select crea_oda_documento_atomica($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7) as result",[tenant,job,vendor,id,JSON.stringify(head),JSON.stringify(rows),hash]);
it("crea testata righe e allegato insieme, replay identico restituisce lo stesso ordine",async()=>{const a=await create(),b=await create();expect(b.rows[0].result).toMatchObject({poId:a.rows[0].result.poId,riutilizzata:true});expect((await db.query('select * from purchase_orders')).rows).toHaveLength(1);expect((await db.query('select * from order_attachments')).rows).toHaveLength(1);});
it("un errore nella seconda riga annulla testata righe e allegato",async()=>{await expect(create([line(),line("FAIL")])).rejects.toThrow();expect((await db.query('select * from purchase_orders')).rows).toHaveLength(0);expect((await db.query('select * from purchase_order_items')).rows).toHaveLength(0);expect((await db.query('select * from order_attachments')).rows).toHaveLength(0);});
it("stesso request con dati diversi rifiutato, stesso file con altro request apre l'originale",async()=>{await create();await expect(create([line("Modificata")])).rejects.toThrow("dati diversi");expect((await create([line()],other)).rows[0].result.riutilizzata).toBe(true);expect((await db.query('select * from purchase_orders')).rows).toHaveLength(1);});
it("nega altre aziende e allegati fuori commessa prima di creare",async()=>{await expect(create([line()],request,header,null,other,other,other)).rejects.toThrow('non accessibili');await expect(create([line()],request,{...header,attachment_url:`orders/${other}/file.pdf`})).rejects.toThrow('Percorso');expect((await db.query('select * from purchase_orders')).rows).toHaveLength(0);});
it("allegato invalido annulla anche le righe e identità creazione è immutabile",async()=>{await expect(create([line()],request,{...header,file_size:0})).rejects.toThrow('Metadati');await create();await expect(db.exec('update purchase_orders set creation_request_id=null')).rejects.toThrow('non modificabile');});
it("quantità e aliquote invalide non producono ordini parziali",async()=>{await expect(create([{...line(),quantity:0}])).rejects.toThrow('Riga');await expect(create([{...line(),vat_rate:101}])).rejects.toThrow('Riga');expect((await db.query('select * from purchase_orders')).rows).toHaveLength(0);});
it("file già importato su un altro fornitore produce conflitto senza riattribuzione",async()=>{await create();await db.exec(`reset role;insert into suppliers values('${order}','${company}');set role authenticated;`);await expect(create([line()],other,header,"a".repeat(64),company,order,order)).rejects.toThrow('altro ordine');expect((await db.query('select * from purchase_orders')).rows).toHaveLength(1);});

it("un raw INSERT non può forgiare request, impronta o documento certificati",async()=>{for(const col of ['creation_request_id','creation_fingerprint','source_document_sha256']) {const value=col==='creation_request_id'?request:'a'.repeat(64);await expect(db.query(`insert into purchase_orders(company_id,${col}) values($1,$2)`,[company,value])).rejects.toThrow('riservata');}expect((await db.query('select * from purchase_orders')).rows).toHaveLength(0);});
const payload=(rows=[line()])=>({company_id:company,order_id:order,supplier_id:supplier,testata:header,righe:rows,source_sha256:'a'.repeat(64)});
const seal=(id:string,data=payload())=>db.query('select oda_sigilla_creazione($1,$2,$3::jsonb,$4)',[id,request,JSON.stringify(data),'a'.repeat(64)]);
it("invocazione diretta del sigillo nega ordine vuoto, altrui o sola lettura",async()=>{const r=await db.query<{id:string}>(`insert into purchase_orders(company_id,order_id,supplier_id,created_by,status,origine,attachment_url) values($1,$2,$3,$4,'bozza','documento',$5) returning id`,[company,order,supplier,company,header.attachment_url]);const id=r.rows[0].id;await expect(seal(id)).rejects.toThrow('Righe mancanti');await db.exec(`update purchase_orders set created_by='${other}'`);await expect(seal(id)).rejects.toThrow('non autorizzato');await db.exec(`update purchase_orders set created_by='${company}';set qa.readonly='true'`);await expect(seal(id)).rejects.toThrow('non autorizzato');});
it("sigillo e RPC ricontrollano acquisti e accesso commerciale correnti",async()=>{await db.exec("set qa.purchasing='false'");await expect(create()).rejects.toThrow('non autorizzato');await db.exec("reset qa.purchasing;set qa.commercial='false'");await expect(create()).rejects.toThrow('non autorizzato');expect((await db.query('select * from purchase_orders')).rows).toHaveLength(0);});
it("non certifica un payload con IVA, sconti o importi diversi dalle righe reali",async()=>{const created=await create();const id=created.rows[0].result.poId;for(const change of [{unit_price:9},{vat_rate:0},{discount_percent:20},{discount_fixed:1},{discount_excluded:true}]){await expect(seal(id,payload([{...line(),...change}]))).rejects.toThrow('Righe diverse');}});

it("ordine generico senza commessa conserva righe libere e allegato nello staging acquisti",async()=>{const h={...header,attachment_url:`${company}/controlli-fornitore/oda-import-${request}/file.pdf`};await create([line()],request,h,'a'.repeat(64),company,null as unknown as string,supplier);expect((await db.query('select order_id,attachment_url from purchase_orders')).rows).toEqual([{order_id:null,attachment_url:h.attachment_url}]);expect((await db.query('select * from order_attachments')).rows).toHaveLength(0);expect((await db.query('select * from purchase_order_items')).rows).toHaveLength(1);});

it("un sigillo diretto con payload corretto resta idempotente e non accetta un'impronta discordante",async()=>{const r=await create();await seal(r.rows[0].result.poId);await expect(seal(r.rows[0].result.poId,{...payload(),source_sha256:'b'.repeat(64)})).rejects.toThrow('Impronta payload');expect((await db.query('select * from purchase_orders')).rows).toHaveLength(1);});

it("propaga sconto fisso/esclusione e vieta al client la quota derivata globale",async()=>{await create([{...line(),discount_fixed:1,discount_excluded:true}]);expect((await db.query('select discount_fixed,discount_excluded from purchase_order_items')).rows).toEqual([{discount_fixed:'1',discount_excluded:true}]);const otherRequest='00000000-0000-4000-a000-000000000033';await expect(create([{...line(),global_discount_amount:1}],otherRequest,header,null)).rejects.toThrow('Riga');});

it("un ordine certificato cui sono state tolte tutte le righe non viene ripresentato come importazione completa",async()=>{await create();await db.exec('reset role;delete from purchase_order_items;set role authenticated');await expect(create()).rejects.toThrow('non contiene righe');await expect(create([line()],other)).rejects.toThrow('non contiene righe');expect((await db.query('select * from purchase_orders')).rows).toHaveLength(1);});

it("il comando rifiuta precisioni non rappresentabili prima di perdere cifre",async()=>{for(const r of [{...line(),unit_price:1.12345},{...line(),discount_percent:1.123},{...line(),discount_fixed:0.001},{...line(),vat_rate:22.001}]) await expect(create([r])).rejects.toThrow('Riga');expect((await db.query('select * from purchase_orders')).rows).toHaveLength(0);});

it("il comando usa la proiezione ufficio e ne rispetta la revoca anche se la tabella grezza è leggibile",async()=>{
 expect((await db.query('select id from orders where id=$1',[order])).rows).toHaveLength(1);
 await db.exec("set qa.order_visible='false'");
 await expect(create()).rejects.toThrow('non accessibili');
 expect((await db.query('select * from purchase_orders')).rows).toHaveLength(0);
 expect((await db.query('select * from purchase_order_items')).rows).toHaveLength(0);
 expect((await db.query('select * from order_attachments')).rows).toHaveLength(0);
});
it("una creazione già certificata non aggira la successiva revoca della commessa",async()=>{
 await create();await db.exec("set qa.order_visible='false'");await expect(create()).rejects.toThrow('non accessibili');
 expect((await db.query('select * from purchase_orders')).rows).toHaveLength(1);
});
it("il corpo produttivo non legge direttamente la tabella commesse grezza",async()=>{
 const body=(await db.query<{body:string}>("select prosrc body from pg_proc where oid='public.crea_oda_documento_atomica(uuid,uuid,uuid,uuid,jsonb,jsonb,text)'::regprocedure")).rows[0].body;
 expect(body).toContain('FROM public.orders_visibili WHERE id=p_order_id AND company_id=p_company_id');
 expect(body).not.toMatch(/\bfrom\s+public[.]orders\b/i);
});
