// @vitest-environment node
// Schema minimo isolato. Si esegue il ramo cedolini del generatore, simulando la persistenza finale.
import {PGlite} from "@electric-sql/pglite";
import {it} from "vitest";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const txt=(file:string)=>readFileSync(file,"utf8");
const doc={anno:2026,mese:9,attesi:{DM10:30000,CXX:3000,"1001":10000},netto:100000,
  cassa:0,cassaDipendenti:0,cassaAzienda:0,accantonamento:0,inail:2000,ratei:3000,
  contabilita:{stipendi:110000,compensi:11000,competenze:0,anticipi:0,inps:10000,quotaCxx:1000,quotaInail:0,trattenute:0,erogazioni:0}};
const data={paghe:[{lordo:1100,netto:900,ritenute_irpef:100,contributi_dipendente:100,contributi_datore:200}],
  righe:[["inps","1","DM10",300,0],["inps","1","CXX",30,0],["erario","1001",null,100,0]]};
const gen=txt('src/test/fixtures/bancaQuote/commercial_raw_rpc_1159044.sql').split("ELSIF e.tipo = 'cedolini' THEN")[1].split('-- Il mese si registra una volta')[0]

const c='00000000-0000-0000-0000-000000000001'
it("anteprima, conferma atomica e secondo invio sullo stesso mese",async()=>{
const db=new PGlite();
try {
await db.exec(`create role authenticated;create role anon;create role service_role;
create schema auth;create function auth.uid() returns uuid language sql as $$select '${c}'::uuid$$;
create function auth.role() returns text language sql as $$select 'authenticated'$$;
create function utente_bloccato() returns boolean language sql as $$select false$$;
create function e_amministratore_di(uuid) returns boolean language sql as $$select $1=auth.uid()$$;
create function contabilita_puo_scrivere(uuid) returns boolean language sql as $$select $1=auth.uid()$$;
create function contabilita_data_utile(uuid,date) returns date language sql as $$select $2$$;
create table companies(id uuid primary key default auth.uid());insert into companies default values;
create table f24_versamenti(id uuid primary key,company_id uuid,anno int,mese int,quadra_letto boolean,saldo numeric);
insert into f24_versamenti values(auth.uid(),auth.uid(),2026,9,true,430);
create table f24_versamenti_righe(company_id uuid,versamento_id uuid,anno int,mese int,sezione text,codice text,causale text,debito numeric,credito numeric);
create table hr_cedolini(company_id uuid,anno int,mese int,stato text,lordo numeric,ritenute_irpef numeric,contributi_dipendente numeric,contributi_datore numeric,netto numeric);
create table contabilita_conti(id uuid default gen_random_uuid(),company_id uuid default auth.uid(),codice_standard text,codice text,movimentabile boolean default true,attivo boolean default true);
insert into contabilita_conti(codice) select unnest(array['05.20','30.10','30.11','30.12','30.03','30.40','13.12','13.20','13.30','13.31','12.01']);
create table contabilita_scritture(id uuid default gen_random_uuid(),company_id uuid,origine text,origine_id uuid,storno_di uuid,a_mano boolean default false,data_registrazione date);
create table contabilita_righe(scrittura_id uuid,conto_id uuid,dare numeric,avere numeric);
${txt('supabase/migrations/20290210130000_contabilita_genera_corretta.sql').split('CREATE OR REPLACE FUNCTION public.contabilita_riga(').slice(1).map(s=>'CREATE OR REPLACE FUNCTION public.contabilita_riga('+s.split('REVOKE')[0])[0]}
create function public.contabilita_genera_da_documenti(p_company uuid,p_anno int,p_solo uuid) returns jsonb language plpgsql set search_path=public as $$
declare v_cedolini boolean; k jsonb; e record;r record;dif numeric;v_righe jsonb;sid uuid;
begin
 select jsonb_object_agg(codice,id) into k from contabilita_conti;
 select p_solo id,make_date(p_anno,9,30) data into e;
 ${gen}
 -- Il mese si registra una volta
 select id into sid from contabilita_scritture where origine_id=p_solo;
 if sid is null then insert into contabilita_scritture(company_id,origine,origine_id,data_registrazione) values(p_company,'cedolini',p_solo,e.data) returning id into sid;end if;
 delete from contabilita_righe where scrittura_id=sid;
 insert into contabilita_righe select sid,(j->>'conto_id')::uuid,coalesce((j->>'dare')::numeric,0),coalesce((j->>'avere')::numeric,0) from jsonb_array_elements(v_righe) j;
 return '{}';end $$;`)
for(const r of data.paghe)await db.query("insert into hr_cedolini values(auth.uid(),2026,9,'emesso',$1,$2,$3,$4,$5)",[r.lordo,r.ritenute_irpef,r.contributi_dipendente,r.contributi_datore,r.netto])
for(const a of data.righe)await db.query("insert into f24_versamenti_righe values(auth.uid(),auth.uid(),$6,9,$1,$2,$3,$4,$5)",[...a,['3802','3848'].includes(String(a[1]))?2025:2026])
const migration = txt('supabase/migrations/20291214174000_stprim_paghe.sql')
await db.exec(migration)
const generator = "select pg_get_functiondef('public.contabilita_genera_da_documenti(uuid,integer,uuid)'::regprocedure) as body"
const first = await db.query(generator)
await db.exec(migration)
assert.deepEqual((await db.query(generator)).rows, first.rows)
const call=async (ok=true,docu=doc,company=c)=>(await db.query<{val: {centesimi:number}[]}>("select paghe_conferma_stprim($1,auth.uid(),repeat('a',64),$2,$3) val",[company,docu,ok])).rows[0].val
await assert.rejects(call(true,doc,'00000000-0000-0000-0000-000000000002'),/Accesso negato/)
const preview=await call(false)
assert.equal(preview.reduce((s,r)=>s+r.centesimi,0),0)
assert.equal((await db.query('select * from paghe_prospetti')).rows.length,0)
await assert.rejects(call(true,{...doc,netto:doc.netto+1}),/non quadrato/)
await db.exec("update f24_versamenti_righe set debito=debito+1 where codice='1001'")
await assert.rejects(call(),/F24 non riconciliato/)
await db.exec("update f24_versamenti_righe set debito=debito-1 where codice='1001'")
const a=await call()
assert.deepEqual(a,await call())
const sums=(await db.query<{codice:string;v:number}>("select codice,round(100*sum(dare-avere))::int as v from contabilita_righe join contabilita_conti on conto_id=id group by codice")).rows
const get=(k:string)=>sums.find(r=>r.codice===k)!.v
assert.equal(get('13.20'),-33000);assert.equal(get('13.12'),-10000);assert.equal(get('13.30'),-100000)
assert.equal(sums.reduce((s,r)=>s+r.v,0),0)
await db.exec("create or replace function contabilita_data_utile(uuid,date) returns date language sql as $$select $2+1$$")
await assert.rejects(call(),/Periodo chiuso/)
 } finally {await db.close()}
},30000);
