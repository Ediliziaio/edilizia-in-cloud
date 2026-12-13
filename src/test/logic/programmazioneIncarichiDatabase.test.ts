import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, afterAll, beforeEach, describe, expect, it } from "vitest";
const sql = readFileSync("supabase/migrations/20290803100000_programmazione_incarichi_continuativi.sql", "utf8");
const A="a0000000-0000-4000-a000-000000000001", B="b0000000-0000-4000-a000-000000000001";
const USER="a0000000-0000-4000-a000-000000000002", EMP="a0000000-0000-4000-a000-000000000003", OTHER="b0000000-0000-4000-a000-000000000004", TEAM="a0000000-0000-4000-a000-000000000005";
const HR="a0000000-0000-4000-a000-000000000006", HR2="a0000000-0000-4000-a000-000000000007";
const O="a0000000-0000-4000-a000-000000000008", O2="a0000000-0000-4000-a000-000000000009";
let db:PGlite;
type Result={versione:string,modifiche:number,gia_presenti:number,applicata:boolean,senza_account:number,avvisati:number,dettagli:unknown[]};
type OpParams={p_operazione:string,p_cantieri:string[],p_persone:string[],p_squadre:string[],p_ruolo:string,p_dal:string|null,p_al:string|null,p_fino_chiusura:boolean,p_anteprima:boolean,p_versione:string|null,p_ruolo_precedente:string|null,p_persona_sostitutiva:string|null,p_notifica:boolean};
async function op(args:Partial<OpParams>={}) {
 const p:OpParams={p_operazione:"assegna",p_cantieri:[O],p_persone:[HR],p_squadre:[],p_ruolo:"responsabile",p_dal:null,p_al:null,p_fino_chiusura:false,p_anteprima:true,p_versione:null,p_ruolo_precedente:null,p_persona_sostitutiva:null,p_notifica:false,...args};
 const r=await db.query<{r:Result}>(`select public.programmazione_incarichi_operazione($1,$2,$3::uuid[],$4::uuid[],$5::uuid[],$6,$7::date,$8::date,$9,$10,$11,$12,$13::uuid,$14) r`,[A,p.p_operazione,p.p_cantieri,p.p_persone,p.p_squadre,p.p_ruolo,p.p_dal,p.p_al,p.p_fino_chiusura,p.p_anteprima,p.p_versione,p.p_ruolo_precedente,p.p_persona_sostitutiva,p.p_notifica]);return r.rows[0].r;
}
async function apply(args:Parameters<typeof op>[0]={}){const preview=await op(args);return op({...args,p_anteprima:false,p_versione:preview.versione});}
async function count(table="programmazione_incarichi_cantiere"){return (await db.query<{n:number}>(`select count(*)::int n from public.${table}`)).rows[0].n;}
beforeAll(async()=>{
 db=new PGlite();await db.exec(readFileSync("src/test/fixtures/programmazioneIncarichi.sql","utf8"));await db.exec(sql);
},30_000);
beforeEach(async()=>{
 await db.exec(readFileSync("src/test/fixtures/programmazioneIncarichiSeed.sql","utf8"));
});
afterAll(async()=>{await db?.close();});
describe("incarichi continuativi: RPC reali SQL in Postgres isolato",()=>{
 it("anteprima non scrive, assegnazione multipla crea solo incarichi e audit",async()=>{const p=await op({p_cantieri:[O,O2],p_persone:[HR,HR2]});expect(p.modifiche).toBe(4);expect(await count()).toBe(0);const r=await op({p_cantieri:[O,O2],p_persone:[HR,HR2],p_anteprima:false,p_versione:p.versione});expect(r.applicata).toBe(true);expect(await count()).toBe(4);expect(await count('central_audit_log')).toBe(4);expect(await count('order_employees')).toBe(0);expect(await count('programmazione_interventi')).toBe(0);expect(await count('order_campo_assignments')).toBe(0);});
 it("deduplica selezioni e ritenta la stessa conferma senza duplicare",async()=>{const args={p_cantieri:[O,O,O2],p_persone:[HR,HR]};const p=await op(args);expect(p.modifiche).toBe(2);await op({...args,p_anteprima:false,p_versione:p.versione});const r=await op({...args,p_anteprima:false,p_versione:p.versione});expect(r.modifiche).toBe(0);expect(await count()).toBe(2);expect(await count('central_audit_log')).toBe(2);});
 it("50 cantieri per un responsabile non generano 50 giornate o conflitti orari",async()=>{const ids=Array.from({length:50},(_,i)=>`a0000000-0000-4000-b000-${String(i).padStart(12,'0')}`);for(const id of ids)await db.query("insert into public.orders(id,company_id,description,status)values($1,$2,'Prova','in_corso')",[id,A]);expect((await apply({p_cantieri:ids})).modifiche).toBe(50);expect(await count()).toBe(50);expect(await count('programmazione_interventi')).toBe(0);});
 it("accetta HR senza account senza creargli credenziali",async()=>{const p=await apply({p_persone:[HR2]});expect(p.senza_account).toBe(1);expect(await count()).toBe(1);expect(await count('profiles')).toBe(3);});
 it("rifiuta tenant errato, persona esterna e lotto misto senza scritture parziali",async()=>{await expect(apply({p_persone:[HR,OTHER]})).rejects.toMatchObject({code:'22023'});await db.query("update public.orders set company_id=$1 where id=$2",[B,O2]);await expect(apply({p_cantieri:[O,O2]})).rejects.toMatchObject({code:'PT409'});expect(await count()).toBe(0);expect(await count('central_audit_log')).toBe(0);});
 it("richiede azienda effettiva, permesso modifica e utente non bloccato/interno",async()=>{for(const setting of ["set test.readonly='true'","set test.edit='false'","set test.blocked='true'","set test.external='true'",`set test.company='${B}'`,"set test.actor=''"]){await db.exec(setting);await expect(op()).rejects.toMatchObject({code:'42501'});await db.exec(`set test.actor='${USER}';set test.company='${A}';set test.edit='true';set test.blocked='false';set test.external='false';set test.readonly='false'`);}expect(await count()).toBe(0);});
 it("non aggira Solo i propri né programma cantieri conclusi",async()=>{await db.exec(`set test.own='true';update public.orders set assigned_to='${EMP}'where id='${O2}'`);await expect(op({p_cantieri:[O,O2]})).rejects.toMatchObject({code:'PT409'});await db.exec(`update public.orders set status='completato'where id='${O}'`);await expect(op()).rejects.toMatchObject({code:'PT409'});});
 it("anteprima obsoleta annulla modifiche e audit, non sovrascrive un collega",async()=>{const p=await op();await apply({p_al:'2026-12-31'});const before=(await db.query("select*from public.programmazione_incarichi_cantiere")).rows;const audits=await count('central_audit_log');await expect(op({p_anteprima:false,p_versione:p.versione})).rejects.toMatchObject({code:'PT409'});expect((await db.query("select*from public.programmazione_incarichi_cantiere")).rows).toEqual(before);expect(await count('central_audit_log')).toBe(audits);});
 it("hash include tutti i parametri e composizione della squadra",async()=>{const p=await op({p_persone:[],p_squadre:[TEAM]});await db.exec(`delete from public.squadre_componenti where squadra_id='${TEAM}'`);await expect(op({p_persone:[],p_squadre:[TEAM],p_anteprima:false,p_versione:p.versione})).rejects.toMatchObject({code:'PT409'});expect(await count()).toBe(0);const p2=await op();await expect(op({p_ruolo:'tecnico',p_anteprima:false,p_versione:p2.versione})).rejects.toMatchObject({code:'PT409'});});
 it("revoca solo il ruolo selezionato, conserva accessi manuali e altri ruoli",async()=>{await apply();await apply({p_ruolo:'tecnico'});await db.query("insert into public.order_campo_assignments(order_id,user_id,is_capocantiere)values($1,$2,true)",[O,EMP]);await apply({p_operazione:'rimuovi'});expect((await db.query<{r:string}>("select ruolo r from public.programmazione_incarichi_cantiere where attivo")).rows).toEqual([{r:'tecnico'}]);expect(await count('order_campo_assignments')).toBe(1);expect(await count()).toBe(2);});
 it("modifica ruolo reale e sostituzione conservano lo storico",async()=>{await apply();await apply({p_operazione:'modifica_ruolo',p_ruolo_precedente:'responsabile',p_ruolo:'tecnico'});expect((await db.query<{r:string}>("select ruolo r from public.programmazione_incarichi_cantiere where attivo")).rows).toEqual([{r:'tecnico'}]);await apply({p_operazione:'sostituisci',p_ruolo:'tecnico',p_persona_sostitutiva:HR2});expect((await db.query<{h:string}>("select hr_profilo_id h from public.programmazione_incarichi_cantiere where attivo")).rows).toEqual([{h:HR2}]);expect(await count()).toBe(3);});
 it("date e revoca diventano permessi operativi vivi senza modificare gli accessi manuali",async()=>{await apply();await db.exec(`set test.actor='${EMP}'`);expect((await db.query<{ok:boolean}>(`select public.user_assigned_to_order('${O}')ok`)).rows[0].ok).toBe(true);await db.exec(`set test.actor='${USER}'`);await apply({p_operazione:'rimuovi'});await db.exec(`set test.actor='${EMP}'`);expect((await db.query<{ok:boolean}>(`select public.user_assigned_to_order('${O}')ok`)).rows[0].ok).toBe(false);expect(await count('order_campo_assignments')).toBe(0);});
 it("future e scadenze non danno accesso oggi, nuove assunzioni della squadra seguono automaticamente",async()=>{await apply({p_dal:'2099-01-01'});await db.exec(`set test.actor='${EMP}'`);expect((await db.query<{ok:boolean}>(`select public.user_assigned_to_order('${O}')ok`)).rows[0].ok).toBe(false);await db.exec(`set test.actor='${USER}'`);await apply({p_persone:[],p_squadre:[TEAM]});await db.exec(`set test.actor='${EMP}'`);expect((await db.query<{ok:boolean}>(`select public.user_assigned_to_order('${O}')ok`)).rows[0].ok).toBe(true);await db.exec(`delete from public.squadre_componenti;update public.external_teams set responsabile_hr_profilo_id=null`);expect((await db.query<{ok:boolean}>(`select public.user_assigned_to_order('${O}')ok`)).rows[0].ok).toBe(false);});
 it("fino chiusura cessa l'accesso a conclusione e lo ripristina alla riapertura",async()=>{await apply({p_fino_chiusura:true});await db.exec(`set test.actor='${EMP}';update public.orders set status='completato'where id='${O}'`);expect((await db.query<{ok:boolean}>(`select public.user_assigned_to_order('${O}')ok`)).rows[0].ok).toBe(false);await db.exec(`update public.orders set status='in_corso'where id='${O}'`);expect((await db.query<{ok:boolean}>(`select public.user_assigned_to_order('${O}')ok`)).rows[0].ok).toBe(true);});
 it("elenco paginato/filtri/indicatori non espone importi HR o commessa",async()=>{await apply();const r=(await db.query<{r:{cantieri:unknown[],totale:number,indicatori:{aperti:number,senza_personale:number},persone:unknown[]}}>(`select public.programmazione_cantieri_elenco('${A}','{}',0,1)r`)).rows[0].r;expect(r.cantieri).toHaveLength(1);expect(r.totale).toBe(2);expect(r.indicatori).toMatchObject({aperti:2,senza_personale:1});expect(JSON.stringify(r)).not.toMatch(/total_cost|hourly_rate|iban|codice_fiscale/);const f=(await db.query<{r:{totale:number}}>(`select public.programmazione_cantieri_elenco('${A}','{"solo":"senza_personale"}')r`)).rows[0].r;expect(f.totale).toBe(1);});
 it("I miei cantieri contiene solo i cantieri assegnati, senza importi",async()=>{await apply();await db.exec(`set test.actor='${EMP}'`);const r=(await db.query<{r:{id:string,ruoli:string[]}[]}>("select public.programmazione_miei_cantieri()r")).rows[0].r;expect(r).toHaveLength(1);expect(r[0]).toMatchObject({id:O,ruoli:['responsabile']});expect(JSON.stringify(r)).not.toMatch(/cost|total_amount|financ/);});
 it("rapporto consentito solo al proprio autore su incarico valido, mai già approvato",async()=>{
  await apply();await db.exec(`set test.actor='${EMP}';set role authenticated`);
  const insert=(author:string,order=O,approved=false)=>db.query("insert into public.campo_rapportini(id,order_id,company_id,data_lavoro,user_id,approvato)values(gen_random_uuid(),$1,$2,current_date,$3,$4)",[order,A,author,approved]);
  await expect(insert(EMP)).resolves.toBeTruthy();
  await db.exec("set test.readonly='true'");await expect(insert(EMP)).rejects.toMatchObject({code:'42501'});await db.exec("set test.readonly='false'");
  await expect(insert(USER)).rejects.toMatchObject({code:'42501'});
  await expect(insert(EMP,O,true)).rejects.toMatchObject({code:'42501'});
  await expect(insert(EMP,O2)).rejects.toMatchObject({code:'42501'});
  await db.exec(`reset role;set test.actor='${USER}'`);await apply({p_operazione:'rimuovi'});
  await db.exec(`set test.actor='${EMP}';set role authenticated`);await expect(insert(EMP)).rejects.toMatchObject({code:'42501'});await db.exec('reset role');
 });
 it("elenco e filtro persona comprendono accessi, righe e squadre preesistenti senza revocarli",async()=>{
  await db.query("insert into public.order_campo_assignments(order_id,user_id,is_capocantiere,company_id)values($1,$2,true,$3)",[O,EMP,A]);
  await db.query("insert into public.squadre_commesse(order_id,squadra_id,company_id,capocantiere)values($1,$2,$3,false)",[O2,TEAM,A]);
  const r=(await db.query<{r:{cantieri:{incarichi:{origine:string,nome:string}[]}[],totale:number}}>(`select public.programmazione_cantieri_elenco('${A}','{"persona_id":"${HR}"}')r`)).rows[0].r;
  expect(r.totale).toBe(2);expect(r.cantieri.flatMap(x=>x.incarichi).map(x=>x.origine).sort()).toEqual(['accesso_commessa','squadra_commessa']);
  expect(r.cantieri.flatMap(x=>x.incarichi).every(x=>x.nome)).toBe(true);
  expect((await apply({p_operazione:'rimuovi'})).modifiche).toBe(0);expect(await count('order_campo_assignments')).toBe(1);expect(await count('squadre_commesse')).toBe(1);
 });
 it("permutare le persone fra due squadre cambia il token anche se l'unione HR è identica",async()=>{
  const second='a0000000-0000-4000-c000-000000000001';
  await db.query("insert into public.external_teams values($1,$2,'Squadra B','interna',true,null)",[second,A]);
  await db.query("insert into public.squadre_componenti(company_id,squadra_id,hr_profilo_id)values($1,$2,$3)",[A,second,HR]);
  const args:Partial<OpParams>={p_persone:[],p_squadre:[TEAM,second]};const p=await op(args);
  await db.query("update public.squadre_componenti set squadra_id=case when squadra_id=$1 then $2::uuid else $1::uuid end where squadra_id=any($3::uuid[])",[TEAM,second,[TEAM,second]]);
  await expect(op({...args,p_anteprima:false,p_versione:p.versione})).rejects.toMatchObject({code:'PT409'});expect(await count()).toBe(0);
 });
 it("archiviati e conclusi legacy sono esclusi dalle assegnazioni anche se l'helper li tratta aperti",async()=>{
  await db.exec(`update public.orders set status='archiviato'where id='${O}'`);await expect(op()).rejects.toMatchObject({code:'PT409'});
  const r=(await db.query<{r:{totale:number}}>(`select public.programmazione_cantieri_elenco('${A}')r`)).rows[0].r;expect(r.totale).toBe(1);
 });
 it("ruolo operativo effettivo segue assegnazione, cambio e revoca senza ruolo aziendale",async()=>{
  const ruolo=async()=>(await db.query<{r:{capocantiere:boolean,caposquadra:boolean}}>(`select public.campo_mio_ruolo('${O}')r`)).rows[0].r;
  await apply();await apply({p_persone:[],p_squadre:[TEAM],p_ruolo:'operaio'});await db.exec(`set test.actor='${EMP}'`);expect(await ruolo()).toMatchObject({capocantiere:true,caposquadra:false});
  await db.exec(`set test.actor='${USER}'`);await apply({p_operazione:'modifica_ruolo',p_ruolo_precedente:'responsabile',p_ruolo:'caposquadra'});
  await db.exec(`set test.actor='${EMP}'`);expect(await ruolo()).toMatchObject({capocantiere:false,caposquadra:true});
  await db.exec(`set test.actor='${USER}'`);await apply({p_operazione:'rimuovi',p_ruolo:'caposquadra'});
  await db.exec(`set test.actor='${EMP}'`);expect(await ruolo()).toMatchObject({capocantiere:false,caposquadra:false});expect(await count('order_campo_assignments')).toBe(0);
 });
 it("migrazione ripetibile preserva incarichi, audit, ACL e dati preesistenti",async()=>{
  await apply();const before=(await db.query("select*from public.programmazione_incarichi_cantiere order by id")).rows;const n=await count('central_audit_log');
  await db.exec(sql);expect((await db.query("select*from public.programmazione_incarichi_cantiere order by id")).rows).toEqual(before);expect(await count('central_audit_log')).toBe(n);
 });
 it("responsabile senza accesso legacy vede e prepara realmente il rapportino di tutta la squadra",async()=>{
  await apply();await apply({p_persone:[HR2],p_ruolo:'operaio'});await db.exec(`set test.actor='${EMP}'`);
  const rapporto=(await db.query<{r:{nome:string,sono_io:boolean}[]}>(`select public.campo_squadra_rapportino('${O}')r`)).rows[0].r;
  expect(rapporto.map(x=>x.nome).sort()).toEqual(['Luca Bianchi','Mario Rossi']);expect(rapporto.filter(x=>x.sono_io)).toHaveLength(1);
  const oggi=(await db.query<{nome:string,is_capocantiere:boolean}>(`select*from public.campo_squadra_oggi('${O}')`)).rows;
  expect(oggi.map(x=>x.nome).sort()).toEqual(['Luca Bianchi','Mario Rossi']);expect(oggi.find(x=>x.nome==='Mario Rossi')?.is_capocantiere).toBe(true);
  await db.exec(`set test.actor='${USER}'`);await apply({p_operazione:'rimuovi'});await db.exec(`set test.actor='${EMP}'`);
  expect((await db.query<{r:unknown[]}>(`select public.campo_squadra_rapportino('${O}')r`)).rows[0].r).toEqual([]);
  await expect(db.query(`select*from public.campo_squadra_oggi('${O}')`)).rejects.toMatchObject({code:'42501'});
 });
 it("incarico squadra rende caposquadra solo il leader e limita il suo rapporto ai suoi componenti",async()=>{
  await apply({p_persone:[],p_squadre:[TEAM],p_ruolo:'caposquadra'});await db.exec(`set test.actor='${EMP}'`);
  const r=(await db.query<{r:{nome:string}[]}>(`select public.campo_squadra_rapportino('${O}')r`)).rows[0].r;expect(r.map(x=>x.nome).sort()).toEqual(['Luca Bianchi','Mario Rossi']);
  const role=(await db.query<{r:{caposquadra:boolean,capocantiere:boolean}}>(`select public.campo_mio_ruolo('${O}')r`)).rows[0].r;expect(role).toMatchObject({caposquadra:true,capocantiere:false});
  const oggi=(await db.query<{nome:string}>(`select*from public.campo_squadra_oggi('${O}')`)).rows;expect(oggi).toHaveLength(2);
 });
 it("notifiche disattivate per default e in anteprima; opt-in unico per account e lotto",async()=>{
  await apply();expect(await count('notifications')).toBe(0);
  const ids=Array.from({length:52},(_,i)=>`a0000000-0000-4000-d000-${String(i).padStart(12,'0')}`);for(const id of ids)await db.query("insert into public.orders(id,company_id,description,status)values($1,$2,'Prova','in_corso')",[id,A]);
  const args={p_cantieri:ids,p_persone:[HR,HR2],p_squadre:[TEAM],p_notifica:true};const p=await op(args);expect(await count('notifications')).toBe(0);
  const r=await op({...args,p_anteprima:false,p_versione:p.versione});expect(r.avvisati).toBe(1);expect(await count('notifications')).toBe(1);
  const retry=await op({...args,p_anteprima:false,p_versione:p.versione});expect(retry.avvisati).toBe(0);expect(await count('notifications')).toBe(1);
 });
 it("conflitto dopo anteprima non lascia incarichi, audit o notifiche parziali",async()=>{
  const p=await op({p_notifica:true});await apply({p_al:'2026-12-31'});const n=await count('central_audit_log');
  await expect(op({p_notifica:true,p_anteprima:false,p_versione:p.versione})).rejects.toMatchObject({code:'PT409'});expect(await count('notifications')).toBe(0);expect(await count('central_audit_log')).toBe(n);
 });
 it("caposquadra persona richiede la squadra reale, poi autorizza solo quella squadra",async()=>{
  await expect(op({p_ruolo:'caposquadra'})).rejects.toMatchObject({code:'22023'});
  await apply({p_persone:[],p_squadre:[TEAM],p_ruolo:'operaio'});await apply({p_ruolo:'caposquadra'});await db.exec(`set test.actor='${EMP}'`);
  expect((await db.query<{r:unknown[]}>(`select public.campo_squadra_rapportino('${O}')r`)).rows[0].r).toHaveLength(2);
  expect((await db.query(`select*from public.campo_squadra_oggi('${O}')`)).rows).toHaveLength(2);
 });
 it("WhatsApp legge gli incarichi con identità verificata e ACL solo service_role",async()=>{
  await apply();await db.exec('set role authenticated');
  await expect(db.query(`select*from public.programmazione_cantieri_operatore('${A}','${EMP}',null,null)`)).rejects.toMatchObject({code:'42501'});
  await db.exec("reset role;set test.actor='';set role service_role");
  const r=(await db.query<{order_id:string}>(`select*from public.programmazione_cantieri_operatore('${A}','${EMP}',null,null)`)).rows;expect(r).toEqual([{order_id:O}]);
  await expect(db.query(`select*from public.programmazione_cantieri_operatore('${B}','${EMP}',null,null)`)).rejects.toMatchObject({code:'42501'});await db.exec('reset role');
 });
 it("WhatsApp riconosce HR senza account solo con employee_id coerente e rifiuta identità incrociate",async()=>{
  const employee='a0000000-0000-4000-e000-000000000001';await db.query("insert into public.employees(id,company_id,first_name,last_name)values($1,$2,'Luca','Bianchi')",[employee,A]);await db.query("update public.hr_profili set employee_id=$1 where id=$2",[employee,HR2]);
  await apply({p_persone:[HR2]});await db.exec("set test.actor='';set role service_role");
  expect((await db.query<{order_id:string}>(`select*from public.programmazione_cantieri_operatore('${A}',null,'${employee}',null)`)).rows).toEqual([{order_id:O}]);
  await expect(db.query(`select*from public.programmazione_cantieri_operatore('${A}','${EMP}','${employee}',null)`)).rejects.toMatchObject({code:'42501'});await db.exec('reset role');
 });
 it("responsabile di commessa è distinto dagli incarichi e coerente con gli indicatori",async()=>{
  const r=(await db.query<{r:{cantieri:{responsabile:string,incarichi:unknown[]}[],indicatori:{senza_responsabile:number}}}>(`select public.programmazione_cantieri_elenco('${A}')r`)).rows[0].r;
  expect(r.cantieri.every(x=>x.responsabile==='Admin Demo'&&x.incarichi.length===0)).toBe(true);expect(r.indicatori.senza_responsabile).toBe(0);
 });
 it("niente INSERT/UPDATE/DELETE diretti da app e niente RPC anonime",async()=>{await db.exec('set role authenticated');await expect(db.query(`insert into public.programmazione_incarichi_cantiere(company_id,order_id,hr_profilo_id,ruolo)values('${A}','${O}','${HR}','operaio')`)).rejects.toMatchObject({code:'42501'});await db.exec('reset role;set role anon');await expect(op()).rejects.toMatchObject({code:'42501'});await db.exec('reset role');});
 it("valida limiti, null, intervalli e ruolo non consentito sul server",async()=>{const casi:Partial<OpParams>[]=[{p_persone:[]},{p_ruolo:'super_admin'},{p_al:'2026-01-01',p_dal:'2026-12-01'},{p_fino_chiusura:true,p_al:'2026-12-31'},{p_operazione:'modifica_ruolo'},{p_operazione:'sostituisci'}];for(const args of casi)await expect(op(args)).rejects.toMatchObject({code:'22023'});expect(await count()).toBe(0);});
});
