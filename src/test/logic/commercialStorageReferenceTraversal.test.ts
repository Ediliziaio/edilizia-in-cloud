import {beforeAll,afterAll,it,expect} from 'vitest';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
let db:any;
const migration=readFileSync('supabase/migrations/20290801123800_commercial_storage_access.sql','utf8');
function definition(name:string){const start=migration.indexOf(`CREATE FUNCTION private.${name}(`);return migration.slice(start,migration.indexOf('$$;',start)+3);}
beforeAll(async()=>{
 if(process.env.COMMERCIAL_NATIVE_PG==='1'){
  const pg=(await import(/* @vite-ignore */pathToFileURL(resolve('work/commercial-access/postgres-tool/node_modules/pg/lib/index.js')).href)).default;
  const opts={host:'127.0.0.1',port:6545,user:'postgres',password:'isolated-fixture-only'},admin=new pg.Client({...opts,database:'postgres'});await admin.connect();const name='eic_reference_traversal_'+Date.now();await admin.query('CREATE DATABASE '+name);const client=new pg.Client({...opts,database:name});await client.connect();db={exec:(s:string)=>client.query(s),query:(s:string,a:unknown[])=>client.query(s,a),close:async()=>{await client.end();await admin.query('DROP DATABASE '+name);await admin.end()}};
 }else db=new PGlite();
 await db.exec('CREATE SCHEMA private');for(const name of ['commercial_storage_uuid','commercial_storage_bucket','commercial_storage_source_table','commercial_storage_decode','commercial_storage_reference','commercial_storage_references','commercial_storage_qualified_pattern','commercial_storage_qualified_candidate','commercial_storage_default_bucket','commercial_storage_row_references','commercial_storage_company'])await db.exec(definition(name));await db.exec(readFileSync('src/test/fixtures/commercial-storage-reference-legacy.sql','utf8'));
},60000);
afterAll(async()=>db?.close());
const q=async(s:string,a:unknown[]=[]) => (await db.query(s,a)).rows;
async function equivalent(cases:{value:unknown;bucket:string|null;key:string}[]){
 const result=await q(`SELECT count(*)::int compared,count(*)FILTER(WHERE private.fixture_storage_references_before(x.value,x.bucket,x.key) IS DISTINCT FROM private.commercial_storage_references(x.value,x.bucket,x.key))::int different,count(*)FILTER(WHERE private.fixture_storage_references_before(x.value,NULL,x.key) IS DISTINCT FROM CASE WHEN private.commercial_storage_qualified_candidate(x.value) THEN private.commercial_storage_references(x.value,NULL,x.key) ELSE '[]'::jsonb END)::int candidate_different,count(*)FILTER(WHERE private.commercial_storage_qualified_candidate(x.value) IS DISTINCT FROM coalesce((x.value::text) OPERATOR(pg_catalog.~) private.commercial_storage_qualified_pattern(),false))::int predicate_different FROM jsonb_to_recordset($1::jsonb) AS x(value jsonb,bucket text,key text)`,[JSON.stringify(cases)]);
 expect(result[0]).toEqual({compared:cases.length,different:0,candidate_different:0,predicate_different:0});
}
it('preserves exact outputs, duplicates, URL decoding, bucket inheritance, excluded keys and depth limits',async()=>{
 const values:unknown[]=[null,false,123,'raw.pdf',{path:'one.pdf',bucket:'quote-pdfs'},{path:123,bucket:'quote-pdfs'},{path:false,bucket:'quote-pdfs'},{path:null as null,bucket:'quote-pdfs'},
 {image_storage_paths:['one.jpg',123,false,null,['two.jpg'],{src:'three.jpg'}]},
 {url:'https://synthetic.invalid/storage/v1/object/sign/quote-pdfs/a%20b.pdf?token=synthetic',other_url:'https://synthetic.invalid/not-storage.pdf'},
 {raw_text:{path:'excluded.pdf'},notes:['ignore.pdf'],structured_fields:{url:'ignored.pdf'},input_json:{storage_bucket:'surveys',path:'survey.pdf',nested:{thumbnail_url:'thumb.jpg'}}},
 {path:'file.pdf',bucket:'quote-pdfs'},{bucket:'quote-pdfs',path:321},
 {url:'https://synthetic.invalid/\n/storage/v1/object/public/%71uote-pdfs/encoded.pdf'},
 {url:'https://synthetic.invalid/\u2028/storage/v1/object/public/quote-pdfs/unicode.pdf'},
 {url:'https://synthetic.invalid/storage/v1/object/public/quote-pdfs/slashes.pdf'},
 {bucket:'quote-pdfs',path:'unicode-\u03b1.pdf'},
 {rows:[{description:'irrelevant',unit_price:55,quantity:2,metadata:{file_url:'nested.pdf'}}]},
 {urls:['data:application/pdf;base64,synthetic','../bad.pdf','quote-materials/explicit.pdf','/quote-pdfs/leading.pdf','https://synthetic.invalid/storage/v1/object/public/quote-pdfs/%ZZ.pdf']},
 ];values.push({embedding:Array.from({length:2048},(_,i)=>i/2048),tags:Array.from({length:100},()=> 'tag'),urls:['nested.pdf',{path:'object.pdf'}]});let deep:unknown={path:'deep.pdf'};for(let i=0;i<20;i++)deep={nested:deep};values.push(deep);
 await equivalent(values.flatMap(value=>['quote-pdfs','surveys',null,'unknown'].flatMap(bucket=>['','image_storage_paths','items'].map(key=>({value,bucket,key})))));
});
it('matches the preserved algorithm on 1500 deterministic random nested JSON documents',async()=>{
 let seed=8122026;const rand=()=>{seed=(1664525*seed+1013904223)>>>0;return seed/4294967296};
 const pick=<T,>(a:T[])=>a[Math.floor(rand()*a.length)];const keys=['path','url','urls','src','storagePath','notes','description','raw_text','raw_extracted_json','structured_fields','related_entities','extraction_error','internal_notes','other','items','bucket','storage_bucket','preview_path'];
 const primitive=()=>pick([null,false,true,0,42,'plain text','relative.pdf','quote-materials/explicit.pdf','https://synthetic.invalid/storage/v1/object/public/quote-pdfs/a%2Fb.pdf','https://outside.invalid/file.pdf','quote-pdfs','surveys','../skip.pdf','data:synthetic']);
 function generate(depth:number):unknown{if(depth>6||rand()<.4)return primitive();if(rand()<.4)return Array.from({length:Math.floor(rand()*5)},()=>generate(depth+1));const row:Record<string,unknown>={};for(let i=0,n=Math.floor(rand()*6);i<n;i++)row[pick(keys)]=generate(depth+1);return row;}
 const cases=Array.from({length:1500},()=>({value:generate(0),bucket:pick(['quote-pdfs','surveys','computi',null]),key:pick(['','items','paths','url'])}));await equivalent(cases);
},30000);
it('measures string-heavy email-like JSON traversal with equal results',async()=>{
 const payload={id:'synthetic',company_id:'synthetic',body_html:'<p>Text only, no reference key</p>'.repeat(18000),body_text:'body '.repeat(4000),subject:'synthetic',rows:Array.from({length:100},(_,i)=>({description:'text',name:'line',quantity:i,unit_price:2,enabled:true,extra:null as null})),embedding:Array.from({length:2048},(_,i)=>i/2048),irrelevant_strings:Array.from({length:100},()=> 'synthetic'),attachments:[{bucket:'email-attachments',path:'synthetic/attachment.pdf'}]};
 await db.exec('CREATE TEMP TABLE fixture_reference_payload(value jsonb)');await q('INSERT INTO fixture_reference_payload SELECT $1::jsonb FROM generate_series(1,30)',[JSON.stringify(payload)]);
 const startOld=performance.now();const old=await q("SELECT sum(jsonb_array_length(private.fixture_storage_references_before(value,'email-attachments')))::int n FROM fixture_reference_payload");const oldMs=performance.now()-startOld;
 const startNew=performance.now();const current=await q("SELECT sum(jsonb_array_length(private.commercial_storage_references(value,'email-attachments')))::int n FROM fixture_reference_payload");const currentMs=performance.now()-startNew;expect(current).toEqual(old);
 mkdirSync('work/commercial-access',{recursive:true});writeFileSync(`work/commercial-access/storage-reference-traversal-${process.env.COMMERCIAL_NATIVE_PG==='1'?'native':'pglite'}.json`,JSON.stringify({syntheticOnly:true,documents:30,payload_bytes:JSON.stringify(payload).length,legacy_ms:oldMs,pruned_ms:currentMs,speedup:oldMs/currentMs,equal_results:true},null,2));
},30000);

function censusProjection(table:string){
 const start=migration.indexOf("  SELECT string_agg(format('%I',a.attname)");const end=migration.indexOf('  IF column_list IS NULL',start);
 return migration.slice(start,end).replace('INTO column_list','AS column_list').replace("to_regclass('public.'||t)",`'public.${table}'::regclass`);
}
it('projects the same references and resolver identity for JSON, arrays, composites, domains, casts and numeric paths',async()=>{
 await db.exec(`CREATE TABLE public.orders(id uuid PRIMARY KEY,company_id uuid);
 CREATE TYPE public.fixture_storage_container AS(file_url text,description text);
 CREATE DOMAIN public.fixture_json_domain AS jsonb;CREATE DOMAIN public.fixture_nested_domain AS public.fixture_json_domain;
 CREATE TYPE public.fixture_storage_enum AS ENUM('one');
 CREATE FUNCTION public.fixture_enum_json(public.fixture_storage_enum) RETURNS json LANGUAGE sql IMMUTABLE AS $$SELECT '{"bucket":"quote-pdfs","path":"cast.pdf"}'::json$$;
 CREATE CAST(public.fixture_storage_enum AS json) WITH FUNCTION public.fixture_enum_json(public.fixture_storage_enum);
 CREATE TABLE public.fixture_projection(id uuid PRIMARY KEY,company_id uuid,order_id uuid REFERENCES public.orders(id),bucket text,storage_bucket text,path numeric,
 body_html text,description jsonb,attachment json,payload jsonb,asset_urls text[],composite_container public.fixture_storage_container,
 domain_container public.fixture_nested_domain,cast_container public.fixture_storage_enum,amount numeric,enabled boolean,unrelated text);
 INSERT INTO public.orders VALUES('7c000000-0000-4000-a000-000000000001','7c000000-0000-4000-a000-000000000002');
 INSERT INTO public.fixture_projection VALUES('7c000000-0000-4000-a000-000000000003',NULL,'7c000000-0000-4000-a000-000000000001','quote-pdfs',NULL,123,
 repeat('irrelevant body',10000),'{"path":"excluded.pdf"}','{"file_url":"json.pdf"}','{"src":"jsonb.pdf"}',ARRAY['array.pdf'],ROW('composite.pdf','not a path'),'{"path":"domain.pdf"}','one',55,true,'not-a-reference');`);
 const columns=(await q(censusProjection('fixture_projection')))[0].column_list as string;
 expect(columns).not.toContain('body_html');expect(columns).not.toContain('description');for(const name of ['order_id','domain_container','cast_container','composite_container','asset_urls','path'])expect(columns).toContain(name);
 const result=await q(`SELECT private.commercial_storage_row_references('email_inbox',to_jsonb(full_row)) full_refs,private.commercial_storage_row_references('email_inbox',to_jsonb(projected)) projected_refs,
 private.commercial_storage_company('fixture_projection',to_jsonb(full_row)) full_company,private.commercial_storage_company('fixture_projection',to_jsonb(projected)) projected_company
 FROM public.fixture_projection full_row JOIN(SELECT ${columns} FROM public.fixture_projection) projected USING(id)`);
 expect(result[0].projected_refs).toEqual(result[0].full_refs);expect(result[0].projected_company).toBe(result[0].full_company);expect(result[0].full_company).toBe('7c000000-0000-4000-a000-000000000002');
});
it.runIf(process.env.COMMERCIAL_NATIVE_PG==='1'&&process.env.STORAGE_CENSUS_PERF==='1')('measures projected census with 150000 reference-free contacts and large email bodies',async()=>{
 await db.exec(`CREATE TABLE public.fixture_contacts(id uuid,company_id uuid,first_name text,email text,notes text,score integer,tags text[],qualificazione_json jsonb,ai_intent_signals jsonb);
 INSERT INTO public.fixture_contacts SELECT gen_random_uuid(),'7c000000-0000-4000-a000-000000000002','Synthetic','synthetic@example.invalid',repeat('irrelevant ',30),n,ARRAY['lead','customer'],'{"status":"open","rank":2}','{"score":2,"reason":"synthetic"}' FROM generate_series(1,150000)n;
 CREATE TABLE public.fixture_email(id uuid,company_id uuid,body_html text,body_text text,subject text,attachments jsonb);
 INSERT INTO public.fixture_email SELECT gen_random_uuid(),'7c000000-0000-4000-a000-000000000002',repeat('<p>synthetic body only</p>',24000),repeat('body ',1000),'Synthetic','[]' FROM generate_series(1,1000);`);
 const results:unknown[]=[];const pattern=(await q('SELECT private.commercial_storage_qualified_pattern() pattern'))[0].pattern as string;
 for(const table of ['fixture_contacts','fixture_email']){
  const columns=(await q(censusProjection(table)))[0].column_list as string;
  const start=performance.now();const projected=await q(`SELECT count(*)::int n,sum(jsonb_array_length(private.commercial_storage_references(to_jsonb(x),NULL)))::int refs FROM(SELECT ${columns} FROM public.${table})x WHERE (to_jsonb(x)::text) OPERATOR(pg_catalog.~) $1`,[pattern]);const projectedMs=performance.now()-start;
  const oldStart=performance.now();const full=await q(`SELECT count(*)::int n,sum(jsonb_array_length(private.commercial_storage_references(to_jsonb(x),NULL)))::int refs FROM public.${table} x`);const fullMs=performance.now()-oldStart;expect(projected[0].refs??0).toBe(full[0].refs??0);
  results.push({table,rows:full[0].n,candidate_rows:projected[0].n,refs:projected[0].refs??0,projected_ms:projectedMs,full_ms:fullMs,speedup:fullMs/projectedMs});
 }
 writeFileSync('work/commercial-access/storage-census-projection-native.json',JSON.stringify({syntheticOnly:true,equal_results:true,results},null,2));
},60000);
