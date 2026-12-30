import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

// PostgreSQL effettivo, due connessioni e migrazioni del prodotto. Nessun client
// simulato né database aziendale: il cluster effimero ascolta solo su socket Unix.
// Le tabelle degli altri moduli sono fixture; le loro policy non sono sotto test.
const root = fileURLToPath(new URL("../../", import.meta.url));
const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const U = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const EDITOR = "eeeeeeee-eeee-4eee-aeee-eeeeeeeeeeee";
const V = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const CUSTOMER = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const CUSTOMER_B = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const ORDER_A = "10000000-0000-4000-8000-000000000001";
const ORDER_B = "10000000-0000-4000-8000-000000000002";
const QUOTE_A = "20000000-0000-4000-8000-000000000001";
const QUOTE_B = "20000000-0000-4000-8000-000000000002";
const PORT = 54917;
const doc = JSON.stringify(JSON.parse(await readFile(join(root,"shared/planimetrie/esempi/bilocale.json"),"utf8")));
const literal = s => "'" + String(s).replaceAll("'","''") + "'";
const executable = name => {
  const r = spawnSync("which", [name], { encoding:"utf8" });
  return r.status === 0 ? r.stdout.trim() : null;
};
const initdb = executable("initdb"), pgctl = executable("pg_ctl"), psql = executable("psql");
const migration = name => readFile(join(root,"supabase/migrations",name),"utf8");
async function fn(file, name) {
  const sql=await migration(file);
  const expression=new RegExp("create\\s+(?:or\\s+replace\\s+)?function\\s+public\\."+name+"\\s*\\([\\s\\S]*?\\bas\\s+(\\$[a-z_]*\\$)[\\s\\S]*?\\1\\s*;","i");
  const match=sql.match(expression);
  assert.ok(match,`Funzione originale non trovata: ${name}`);
  return match[0];
}
function run(binary,args,input="") {
  return new Promise((resolve,reject)=>{
    const child=spawn(binary,args,{stdio:["pipe","pipe","pipe"]});
    let stdout="",stderr="";
    child.stdout.on("data",d=>stdout+=d);child.stderr.on("data",d=>stderr+=d);
    child.on("error",reject);
    child.on("close",code=>code===0?resolve(stdout.trim()):reject(new Error(stderr.trim()||`Uscita ${code}`)));
    child.stdin.end(input);
  });
}

test("archivio planimetrie: migrazioni PostgreSQL reali, riapertura, CAS concorrente, RLS e collegamenti", {
  skip:!initdb||!pgctl||!psql ? "Richiede initdb, pg_ctl e psql locali" : false,
  timeout:60000,
},async t=>{
  // /tmp evita il limite di lunghezza del percorso dei socket di macOS.
  const dir=await mkdtemp(join(process.platform==="darwin"?"/tmp":tmpdir(),"eic-planimetrie-db-"));
  const data=join(dir,"data");
  let started=false;
  try {
    await run(initdb,["-D",data,"-A","trust","-U","postgres","--no-locale","-E","UTF8"]);
    await run(pgctl,["-D",data,"-l",join(dir,"postgres.log"),"-o",`-k ${dir} -p ${PORT} -c listen_addresses='' -F`,"-w","start"]);
    started=true;
    const args=["-X","-q","-A","-t","-v","ON_ERROR_STOP=1","-v","VERBOSITY=verbose","-h",dir,"-p",String(PORT),"-U","postgres","-d","postgres"];
    const sql=q=>run(psql,args,q);
    const session=(user=U,company=A)=>`SET ROLE authenticated; SET request.jwt.claim.sub=${literal(user)}; SET request.jwt.claims='{"role":"authenticated"}'; SET request.headers=${literal(JSON.stringify({"x-azienda-scheda":company}))};\n`;
    const query=(q,user=U,company=A)=>sql(session(user,company)+q);
    const create=(title="Casa di prova",extras="")=>`SELECT public.planimetria_crea(p_company_id=>'${A}',p_titolo=>${literal(title)},p_documento=>${literal(doc)}::jsonb${extras});`;
    const save=(id,expected,nota="Modifica locale")=>`SELECT public.planimetria_salva_versione('${id}',${literal(doc)}::jsonb,'{"controllo":23}'::jsonb,'manuale',${literal(nota)},${expected});`;
    await sql(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
CREATE SCHEMA auth; CREATE SCHEMA storage;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
GRANT USAGE ON SCHEMA auth TO authenticated,service_role;
CREATE TYPE public.app_role AS ENUM('company_admin','staff','customer','super_admin');
CREATE TABLE public.companies(id uuid PRIMARY KEY);
CREATE TABLE public.profiles(id uuid PRIMARY KEY,company_id uuid REFERENCES companies(id),is_blocked boolean DEFAULT false);
CREATE TABLE public.user_roles(user_id uuid,role public.app_role);
CREATE TABLE public.staff_permissions(user_id uuid,company_id uuid,sola_lettura boolean DEFAULT false);
CREATE TABLE public.multi_company_access(user_id uuid,company_id uuid,status text,access_role text,expires_at timestamptz);
CREATE TABLE public.active_impersonations(admin_user_id uuid,target_company_id uuid,expires_at timestamptz,created_at timestamptz);
CREATE TABLE public.active_company_selection(user_id uuid,company_id uuid);
CREATE TABLE public.orders(id uuid PRIMARY KEY,company_id uuid);
CREATE TABLE public.quotes(id uuid PRIMARY KEY,company_id uuid);
CREATE TABLE public.computo_uploads(id uuid PRIMARY KEY,company_id uuid);
CREATE TABLE public.surveys(id uuid PRIMARY KEY,company_id uuid);
CREATE TABLE public.marketing_contacts(id uuid PRIMARY KEY,company_id uuid);
CREATE TABLE public.computo_voci_misure(id uuid PRIMARY KEY,company_id uuid);
CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),bucket_id text,name text);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
GRANT USAGE ON SCHEMA storage TO authenticated;
GRANT SELECT,INSERT,DELETE ON storage.objects TO authenticated;
CREATE FUNCTION storage.foldername(text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT string_to_array($1,'/') $$;
INSERT INTO companies VALUES('${A}'),('${B}');
INSERT INTO profiles(id,company_id) VALUES('${U}','${A}'),('${V}','${B}'),('${CUSTOMER}','${A}'),('${CUSTOMER_B}','${B}');
INSERT INTO user_roles VALUES('${U}','staff'),('${V}','staff'),('${CUSTOMER}','customer'),('${CUSTOMER_B}','customer');
INSERT INTO staff_permissions VALUES('${U}','${A}',false),('${V}','${B}',false);
INSERT INTO profiles(id,company_id) VALUES('${EDITOR}','${A}');
INSERT INTO user_roles VALUES('${EDITOR}','staff');
INSERT INTO staff_permissions VALUES('${EDITOR}','${A}',false);
INSERT INTO orders VALUES('${ORDER_A}','${A}'),('${ORDER_B}','${B}');
INSERT INTO quotes VALUES('${QUOTE_A}','${A}'),('${QUOTE_B}','${B}');
GRANT SELECT ON profiles TO authenticated;
`);
    const helpers="20281012200000_funzioni_delle_regole_in_plpgsql.sql";
    for(const name of ["chiamante_anonimo","utente_bloccato","has_role","get_my_company_id","utente_e_cliente_esterno"])await sql(await fn(helpers,name));
    await sql(await fn("20280903260000_marketing_policy_permessi_una_volta.sql","aziende_con_permesso"));
    await sql(await fn("20280918130000_modifica_segue_visibilita_e_sola_lettura.sql","utente_sola_lettura"));
    await sql(await fn("20281127100000_azienda_per_scheda.sql","get_effective_company_id"));
    for(const file of ["20281030260000_planimetrie_base.sql","20290201100000_planimetrie_cliente_diretto.sql","20290601120000_planimetrie_azienda_scelta.sql","20290605100000_planimetrie_storage_azienda_scelta.sql"])await sql("BEGIN;\n"+await migration(file)+"\nCOMMIT;");

    await t.test("ripristina la RPC mancante senza alterare le policy, anche con due applicazioni della migrazione",async()=>{
      await sql("DROP FUNCTION public.planimetria_crea_cliente(uuid,text,jsonb,uuid,jsonb,text,text,uuid,uuid,uuid,uuid,uuid);");
      assert.equal(await sql("SELECT to_regprocedure('public.planimetria_crea_cliente(uuid,text,jsonb,uuid,jsonb,text,text,uuid,uuid,uuid,uuid,uuid)') IS NULL;"),"t");
      const policies=await sql("SELECT jsonb_agg(to_jsonb(p) ORDER BY tablename,policyname) FROM pg_policies p WHERE schemaname='public' AND tablename LIKE 'planimetrie%';");
      const repair=await migration("20261128222329_planimetria_crea_cliente_atomica_ripristino.sql");
      await sql("BEGIN;\n"+repair+"\nCOMMIT;");await sql("BEGIN;\n"+repair+"\nCOMMIT;");
      assert.equal(await sql("SELECT jsonb_agg(to_jsonb(p) ORDER BY tablename,policyname) FROM pg_policies p WHERE schemaname='public' AND tablename LIKE 'planimetrie%';"),policies);
      const access=JSON.parse(await sql("SELECT row_to_json(r) FROM (SELECT p.prosecdef,has_function_privilege('anon',p.oid,'EXECUTE') anon,has_function_privilege('authenticated',p.oid,'EXECUTE') authenticated FROM pg_proc p WHERE p.oid='public.planimetria_crea_cliente(uuid,text,jsonb,uuid,jsonb,text,text,uuid,uuid,uuid,uuid,uuid)'::regprocedure) r;"));
      assert.deepEqual(access,{prosecdef:false,anon:false,authenticated:true});
    });

    let id;
    await t.test("crea e riapre la versione 1 senza perdere documento e collegamenti",async()=>{
      id=await query(create("Villa Rossi",`,p_order_id=>'${ORDER_A}',p_quote_id=>'${QUOTE_A}'`));
      const r=JSON.parse(await query(`SELECT row_to_json(r) FROM (SELECT p.order_id,p.quote_id,p.versione_corrente,v.documento FROM planimetrie p JOIN planimetrie_versioni v ON v.planimetria_id=p.id AND v.numero=p.versione_corrente WHERE p.id='${id}') r;`));
      assert.equal(r.order_id,ORDER_A);assert.equal(r.quote_id,QUOTE_A);assert.equal(r.versione_corrente,1);assert.deepEqual(r.documento,JSON.parse(doc));
      assert.equal(await query(save(id,1)),"2");
      assert.equal(await query(`SELECT count(*) FROM planimetrie_versioni WHERE planimetria_id='${id}';`),"2");
      assert.equal(await query(`SELECT quantita->>'controllo' FROM planimetrie_versioni WHERE planimetria_id='${id}' AND numero=2;`),"23");
    });
    await t.test("cursori privati tra due editor, esclusi altri tenant e utenti in sola lettura",async()=>{
      await sql(`
        create schema realtime;
        create table realtime.messages(extension text);
        alter table realtime.messages enable row level security;
        create function realtime.topic() returns text language sql stable as $$ select current_setting('test.topic') $$;
        grant usage on schema realtime to authenticated;
        grant select,insert on realtime.messages to authenticated;
        create function public.commercial_ancestor_access(uuid,jsonb,text) returns boolean language sql as $$select true$$;
      `);
      await sql(await migration("20300206102100_planimetria_cursori_privati.sql"));
      const stanza=`set test.topic='eic-pianta:${id}';`;
      const invia=stanza+"insert into realtime.messages values ('broadcast');";
      const leggi=stanza+"select count(*) from realtime.messages;";
      await query(invia);
      assert.equal(await query(leggi,EDITOR),"1");
      assert.equal(await query(leggi,V,B),"0");
      await assert.rejects(query(invia,V,B),/42501/);
      await sql(`update staff_permissions set sola_lettura=true where user_id='${EDITOR}'`);
      await assert.rejects(query(invia,EDITOR),/42501/);
      await sql(`update staff_permissions set sola_lettura=false where user_id='${EDITOR}'`);
    });
    await t.test("due sessioni in competizione: il secondo salvataggio attende il lock e rifiuta la versione superata",async()=>{
      const child=spawn(psql,args,{stdio:["pipe","pipe","pipe"]});let stdout="",stderr="";
      let readyResolve,readyReject;const ready=new Promise((a,b)=>{readyResolve=a;readyReject=b;});
      child.stdout.on("data",d=>{stdout+=d;if(stdout.includes("LOCK_PRONTO"))readyResolve();});child.stderr.on("data",d=>stderr+=d);
      const done=new Promise((resolve,reject)=>{child.on("error",e=>{readyReject(e);reject(e);});child.on("close",c=>{if(!stdout.includes("LOCK_PRONTO"))readyReject(new Error(stderr));c===0?resolve():reject(new Error(stderr));});});
      child.stdin.end(session()+"BEGIN;\n"+save(id,2,"Prima sessione")+"\nSELECT 'LOCK_PRONTO';\nSELECT pg_sleep(0.6);\nCOMMIT;\n");
      await ready;const start=Date.now();
      await assert.rejects(query(save(id,2,"Seconda sessione"),EDITOR),/40001|PT409/);
      assert.ok(Date.now()-start>100,"La seconda connessione deve attendere il lock vero");await done;
      assert.equal(await query(`SELECT versione_corrente FROM planimetrie WHERE id='${id}';`),"3");
      assert.equal(await query(`SELECT count(*) FROM planimetrie_versioni WHERE planimetria_id='${id}';`),"3");
    });
    await t.test("documento non valido e collegamenti ad altra azienda annullano l’intera creazione",async()=>{
      const count=await query("SELECT count(*) FROM planimetrie;");
      await assert.rejects(query(`SELECT planimetria_crea('${A}','Non valida','{"schema":0,"livelli":[]}'::jsonb);`),/23514/);
      await assert.rejects(query(create("Commessa altrui",`,p_order_id=>'${ORDER_B}'`)),/42501/);
      await assert.rejects(query(create("Preventivo altrui",`,p_quote_id=>'${QUOTE_B}'`)),/42501/);
      assert.equal(await query("SELECT count(*) FROM planimetrie;"),count);
    });
    await t.test("cliente diretto salvato atomicamente e cliente altrui respinto",async()=>{
      const call=customer=>`SELECT planimetria_crea_cliente('${A}','Casa cliente',${literal(doc)}::jsonb,'${customer}');`;
      const own=await query(call(CUSTOMER));
      assert.equal(await query(`SELECT customer_id FROM planimetrie WHERE id='${own}';`),CUSTOMER);
      const count=await query("SELECT count(*) FROM planimetrie;");
      await assert.rejects(query(call(CUSTOMER_B)),/42501/);
      assert.equal(await query("SELECT count(*) FROM planimetrie;"),count);
    });
    await t.test("tenant diverso e header azienda non autorizzato non leggono né salvano",async()=>{
      assert.equal(await query(`SELECT count(*) FROM planimetrie WHERE id='${id}';`,V,B),"0");
      await assert.rejects(query(save(id,3),V,B),/P0002/);
      assert.equal(await query("SELECT count(*) FROM planimetrie;",U,B),"0");
      await assert.rejects(query(create(),U,B),/42501/);
      await assert.rejects(query(`UPDATE planimetrie SET company_id='${B}' WHERE id='${id}';`),/42501/);
    });
    await t.test("sola lettura conserva la lettura e nega scritture; utente bloccato ed esterno non leggono",async()=>{
      await sql(`UPDATE staff_permissions SET sola_lettura=true WHERE user_id='${U}' AND company_id='${A}';`);
      assert.equal(await query(`SELECT count(*) FROM planimetrie WHERE id='${id}';`),"1");
      await assert.rejects(query(create()),/42501/);await assert.rejects(query(save(id,3)),/P0002|42501/);
      await sql(`UPDATE staff_permissions SET sola_lettura=false WHERE user_id='${U}';UPDATE profiles SET is_blocked=true WHERE id='${U}';`);
      assert.equal(await query("SELECT count(*) FROM planimetrie;"),"0");await assert.rejects(query(create()),/42501/);
      await sql(`UPDATE profiles SET is_blocked=false WHERE id='${U}';`);
      assert.equal(await query("SELECT count(*) FROM planimetrie;",CUSTOMER,A),"0");
      await assert.rejects(query(create(),CUSTOMER,A),/42501/);
    });
    await t.test("accesso multi-azienda segue l’header autorizzato e la revoca ha effetto nel DB",async()=>{
      await sql(`INSERT INTO multi_company_access VALUES('${U}','${B}','active','staff',NULL);`);
      const other=await query(`SELECT planimetria_crea('${B}','Seconda azienda',${literal(doc)}::jsonb);`,U,B);
      assert.equal(await query(`SELECT count(*) FROM planimetrie WHERE id='${other}';`,U,B),"1");
      assert.equal(await query(`SELECT count(*) FROM planimetrie WHERE id='${other}';`,U,A),"0");
      await sql(`UPDATE multi_company_access SET status='revoked' WHERE user_id='${U}';`);
      assert.equal(await query(`SELECT count(*) FROM planimetrie WHERE id='${other}';`,U,B),"0");
    });
    await t.test("versioni immutabili, file e misure non possono appartenere a piante altrui",async()=>{
      await assert.rejects(query(`UPDATE planimetrie_versioni SET nota='Riscritta' WHERE planimetria_id='${id}';`),/42501/);
      await assert.rejects(query(`DELETE FROM planimetrie_versioni WHERE planimetria_id='${id}';`),/42501/);
      await assert.rejects(sql(`INSERT INTO planimetrie_file(company_id,planimetria_id,ruolo,formato,file_name,storage_path) VALUES('${B}','${id}','sorgente','pdf','test.pdf','${B}/${id}/test.pdf');`),/42501/);
      await assert.rejects(sql(`INSERT INTO computo_voci_misure(id,company_id,planimetria_id) VALUES(gen_random_uuid(),'${B}','${id}');`),/42501/);
      await assert.rejects(sql(`SET ROLE anon; SELECT planimetria_salva_versione('${id}',${literal(doc)}::jsonb);`),/42501/);
    });
  } finally {
    if(started)await run(pgctl,["-D",data,"-m","fast","-w","stop"]);
    await rm(dir,{recursive:true,force:true});
  }
});
