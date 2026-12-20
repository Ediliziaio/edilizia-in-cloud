// Database PostgreSQL temporaneo in memoria, senza connessioni alla produzione.
import {PGlite} from "@electric-sql/pglite";
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
const [azienda,ditta,scheda,contratto,utente,ufficio,id,altro]=Array.from({length:8},()=>crypto.randomUUID());
const migrazione = nome=>readFileSync(new URL("../supabase/migrations/"+nome,import.meta.url),"utf8");
const autorizza=migrazione("20281028003000_subappalti_lavori_misure_sal.sql").match(/create or replace function public.subappalto_lavori_autorizza[^]*?end \$\$;/i)[0];
try{
await db.exec(`
create role anon;
create role authenticated;
create schema auth;
create function auth.uid() returns uuid language sql as $$select current_setting('test.uid')::uuid$$;
create function public.utente_bloccato() returns boolean language sql as $$select false$$;
create function public.utente_sola_lettura(uuid) returns boolean language sql as $$select coalesce(current_setting('test.lettura',true),'off')='on'$$;
create function public.has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$select $1='${ufficio}' and $3='${azienda}'$$;
create function public.puo_vedere_costi(uuid,uuid) returns boolean language sql as $$select $1='${ufficio}' and $2='${azienda}'$$;
create table public.orders(id uuid,company_id uuid,order_code text,description text);
create table public.campo_avvisi_azienda(company_id uuid,sub_vede_pagamenti boolean);
create table public.subappaltatori(id uuid primary key,user_id uuid,company_id uuid,is_active boolean);
create table public.subappaltatori_sicurezza(id uuid primary key,campo_subappaltatore_id uuid,company_id uuid,piva text);
create table public.fatture_ricevute(company_id uuid,contratto_subappalto_id uuid,cedente_piva text,numero_fattura text,data_fattura date,totale_documento numeric,tipo_documento text,stato text);
insert into public.fatture_ricevute values
 ('${azienda}','${contratto}','IT12345678901','A',current_date,100,'TD01','ricevuta'),
 ('${azienda}','${contratto}','99999999999','B',current_date,100,'TD01','ricevuta'),
 ('${altro}','${contratto}','12345678901','C',current_date,100,'TD01','ricevuta');
create table public.contratti_subappalto(id uuid primary key,subappaltatore_id uuid,company_id uuid,stato text,numero_contratto text,descrizione_lavori text,order_id uuid,importo_contrattuale numeric,oneri_sicurezza numeric,ritenuta_garanzia_pct numeric,modalita_pagamento text);
create table public.sal_subappaltatori(contratto_id uuid,company_id uuid,stato text,importo_lordo numeric,importo_netto numeric,pagato_registrato numeric,ritenuta_importo numeric,numero_sal int,data_emissione date,data_pagamento date);
insert into public.subappaltatori values('${ditta}','${utente}','${azienda}',true);
insert into public.subappaltatori_sicurezza values('${scheda}','${ditta}','${azienda}','12345678901');
insert into public.contratti_subappalto values('${contratto}','${scheda}','${azienda}','attivo');
insert into public.sal_subappaltatori values('${contratto}','${azienda}','verificato',100,95,30,5,1);
${autorizza}
${migrazione("20291215170001_proposte_sal_ditta.sql")}
set role authenticated;
set test.uid='${utente}';
`);
const leggi=async sql=>(await db.query("select public."+sql+" as dati")).rows[0].dati;
const elenco=app=>leggi(`proposte_sal_leggi('${contratto}',${app})`);
const invia=(chi,quanto=20)=>leggi(`proposta_sal_invia('${chi}','${contratto}',current_date,${quanto},'Posa infissi')`);
const rispondi=()=>leggi(`proposta_sal_rispondi('${id}','${contratto}','presa_in_carico','In esame',null)`);
const [c]=await leggi("campo_sub_contratti()");
assert.deepEqual(c.fatture.map(f=>f.numero),["A"]);
assert.equal(c.pagato,30);assert.equal(c.da_pagare,65);assert.equal(c.sal[0].versato,30);
await assert.rejects(invia(id,-1));await invia(id);await assert.rejects(invia(altro));
assert.equal((await elenco(true)).length,1);assert.deepEqual(await elenco(false),[]);
await assert.rejects(rispondi());
await db.exec(`set test.uid='${altro}'`);
assert.deepEqual(await elenco(true),[]);await assert.rejects(invia(altro),/Contratto non disponibile/);
await db.exec(`set test.uid='${ufficio}'`);
assert.equal((await elenco(false)).length,1);
await db.exec("set test.lettura='on'");
await assert.rejects(rispondi(),/non autorizzata/);
await db.exec("set test.lettura='off'");
await rispondi();await assert.rejects(rispondi());
await assert.rejects(db.query("select * from public.proposte_sal_ditta"),/permission denied/);
await db.exec(`set test.uid='${utente}'`);
assert.equal((await elenco(true))[0].esito,"presa_in_carico");
assert.equal((await leggi("campo_sub_contratti()"))[0].sal.length,1);
await db.exec(`reset role;insert into public.campo_avvisi_azienda values('${azienda}',false);set role authenticated`);
assert.deepEqual(await elenco(true),[]);assert.deepEqual(await leggi("campo_sub_contratti()"),[]);
await assert.rejects(invia(altro),/Contratto non disponibile/);
await db.exec("reset role;update public.campo_avvisi_azienda set sub_vede_pagamenti=true; update public.subappaltatori set is_active=false;set role authenticated");
assert.deepEqual(await elenco(true),[]);assert.deepEqual(await leggi("campo_sub_contratti()"),[]);
await assert.rejects(invia(altro),/Contratto non disponibile/);
console.log("OK · parziali, permessi, duplicati, proposte, concorrenza e visibilità app");
}finally{await db.close()}
