import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { beforeAll, afterAll, beforeEach, it, expect } from "vitest";
import { compatibili, verifica, valoriCompilati } from "@/lib/custom-fields/anagrafica";

const [a,b,c,p,f,g] = Array.from({length:6}, (_, i) => "10000000-0000-4000-8000-00000000000"+i);
const sql = (nome:string) => readFileSync("supabase/"+nome+".sql","utf8");
let db: PGlite;
beforeAll(async()=>{
  db=new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create function auth.uid() returns uuid language sql as $$select '${a}'::uuid$$;
    create function e_amministratore_di(uuid) returns boolean language sql as $$select current_setting('test.admin')='si' and $1='${a}'$$;
    create function utente_sola_lettura(uuid) returns boolean language sql as $$select current_setting('test.sola')='si'$$;
    create function has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$select $3='${a}'$$;
    create table companies(id uuid primary key, customer_portal_enabled boolean);
    create table profiles(id uuid primary key,company_id uuid,first_name text,last_name text,email text,phone text,address text,fiscal_code text,vat_number text,site_address text,notes text,
      marketing_contact_id uuid,is_business boolean,business_name text,city text,postal_code text,province text,country text,site_city text,site_postal_code text,site_province text,
      portal_disabled boolean,is_blocked boolean,customer_type text default 'privato',deleted_at timestamptz);
    create table user_roles(user_id uuid,role text);
    create table marketing_contacts(deleted_at timestamptz,id uuid primary key default gen_random_uuid(),company_id uuid,first_name text,last_name text,email text,phone text,company_name text,fiscal_code text,vat_number text,city text,province text,tags text[],notes text,source text,sede_id uuid,customer_profile_id uuid,contact_type text);
    create table marketing_custom_fields(id uuid primary key,company_id uuid,object_type text,field_type text,deleted_at timestamptz,is_required boolean default false,name text,options text[]);
    create table marketing_contact_field_values(contact_id uuid,field_id uuid,value text,unique(contact_id,field_id));
    create table marketing_opportunity_field_values(opportunity_id uuid,field_id uuid,value text);
    create table entity_custom_field_values(company_id uuid,entity_type text,entity_id uuid,field_id uuid,value text,unique(entity_type,entity_id,field_id));
    alter table entity_custom_field_values enable row level security;
    grant usage on schema public,auth to authenticated, service_role;
    grant all on all tables in schema public to authenticated, service_role;
  `);
  const original=sql("migrations/20281026160000_campi_personalizzati_validazione_alias");
  await db.exec(original.slice(original.indexOf("CREATE OR REPLACE FUNCTION public.cf_target"), original.indexOf("CREATE OR REPLACE FUNCTION public.cf_keep_aliases")));
  await db.exec("begin;"+sql("migrations/20291214200005_anagrafiche_campi")+"commit;");
},60000);
afterAll(async()=>{ await db.close(); });
beforeEach(async()=>{
  await db.exec(`reset role; set test.admin='si'; set test.sola='no';
    truncate companies,profiles,user_roles,marketing_contacts,marketing_custom_fields,marketing_contact_field_values,entity_custom_field_values,cf_storico_anagrafiche;
    insert into companies values('${a}',false),('${b}',false);
    insert into marketing_contacts(id,company_id) values('${c}','${a}');
    insert into marketing_custom_fields(id,company_id,object_type,field_type,name,is_required) values
      ('${f}','${a}','customer','number','Zona',true),('${g}','${b}','customer','text','Zona',false);
    set role service_role;`);
});
const converti=(valori:Record<string,string>={[f]:"0"})=>db.query("select converti_contatto_atomico($1,$2)",[
  JSON.stringify({id:p,company_id:a,marketing_contact_id:c,portal_disabled:true,is_blocked:true,vat_number:"01234567890",fiscal_code:"CF",country:"CH"}), JSON.stringify(valori)]);
const righe=async(tabella:string)=>(await db.query("select * from "+tabella)).rows;
it("salva i dati, collega entrambi i lati e blocca una seconda conversione",async()=>{
  await converti();
  await expect(converti()).rejects.toThrow(/già presente/);
  expect(await righe("profiles")).toMatchObject([{id:p,marketing_contact_id:c,fiscal_code:"CF",vat_number:"01234567890",country:"CH"}]);
  expect(await righe("marketing_contacts")).toMatchObject([{customer_profile_id:p}]);
  expect(await righe("entity_custom_field_values")).toMatchObject([{entity_id:p,value:"0"}]);
});
it("rifiuta il campo omonimo dell’altra azienda, il numero errato e il campo omesso",async()=>{
  for(const dati of [{[f]:"1",[g]:"zona"}, {[f]:"abc"}, {}]) await expect(converti(dati)).rejects.toThrow();
  expect(await righe("profiles")).toHaveLength(0);
  expect(await righe("user_roles")).toHaveLength(0);
});
it("revoca tutte le scritture se il collegamento non si salva",async()=>{
  await db.exec("reset role; create function salta() returns trigger language plpgsql as $$begin return null;end$$; create trigger salta before update on marketing_contacts for each row execute function salta();set role service_role;");
  try { await expect(converti()).rejects.toThrow(/Collegamento/); }
  finally {await db.exec("reset role; drop trigger salta on marketing_contacts;");}
  for (const tabella of ["profiles","user_roles","entity_custom_field_values"]) expect(await righe(tabella)).toEqual([]);
});
it("protegge il campo per ruolo, scheda, sola lettura e archiviazione",async()=>{
  await converti();
  await db.exec(`reset role;update marketing_custom_fields set anagrafica='{"soloAdmin":true,"ambito":"committente"}' where id='${f}'; set role authenticated;`);
  expect(await righe("entity_custom_field_values")).toEqual([]);
  await db.exec("reset role; update profiles set customer_type='appaltatore';set role authenticated;");
  expect(await righe("entity_custom_field_values")).toHaveLength(1);
  await db.exec("set test.admin='no'");
  expect(await righe("entity_custom_field_values")).toEqual([]);
  await db.exec("set test.admin='si';set test.sola='si'");
  expect((await db.query("update entity_custom_field_values set value='2' returning *")).rows).toEqual([]);
  await db.exec("reset role; set test.sola='no';update marketing_custom_fields set deleted_at=now();set role authenticated;");
  expect(await righe("entity_custom_field_values")).toEqual([]);
  await db.exec("reset role");
  await expect(db.query("delete from marketing_custom_fields where id=$1",[f])).rejects.toThrow(/ancora valori/);
  await db.exec("reset role; update marketing_custom_fields set deleted_at=null,name='Zona nuova'; set role authenticated;");
  expect(await righe("entity_custom_field_values")).toMatchObject([{value:"0"}]);
  expect((await righe("cf_storico_anagrafiche")).length).toBeGreaterThan(1);
});
it("creazione rapida atomica con falso esplicito, valori obbligatori e azienda",async()=>{
  await db.exec(`reset role;update marketing_custom_fields set object_type='contact',field_type='checkbox' where id='${f}';set role authenticated;`);
  const crea=(co:string,dati:object)=>db.query("select crea_contatto_con_campi($1,$2,$3)",[co,JSON.stringify({first_name:"A",phone:"12345"}),JSON.stringify(dati)]);
  await expect(crea(a,{})).rejects.toThrow(/obbligatorio/);
  await expect(crea(b,{})).rejects.toThrow(/consentita/);
  await expect(crea(a,{[f]:"no"})).rejects.toThrow();
  await crea(a,{[f]:"false"});
  expect(await righe("marketing_contacts")).toHaveLength(2);
  expect(await righe("marketing_contact_field_values")).toMatchObject([{value:"false"}]);
});
it("blocca il requisito solo alla conversione",async()=>{
  await db.exec(`reset role;update marketing_custom_fields set object_type='contact',is_required=false,anagrafica='{"conversione":true}' where id='${f}';set role service_role;`);
  await expect(converti({})).rejects.toThrow(/obbligatorio/);
});
it("non perde zero o falso e non copia campi con opzioni incompatibili",()=>{
  const campo={id:f,name:"Zona",field_type:"select",options:["A"],is_required:true};
  expect(compatibili(campo,{...campo,options:["B"]})).toBe(false);
  expect(verifica([campo],{[f]:[]})).toBeTruthy();
  expect(valoriCompilati([campo,{...campo,id:g}],{[f]:false,[g]:0})).toEqual({[f]:"false",[g]:"0"});
});
