import { PGlite } from "@electric-sql/pglite";
import type { Giornata, Intervento } from "@/lib/programmazione/giornata";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12,"0")}`;
const company = id(10), persona = id(20), order = id(30);
const intervento = (n=1, persone=[persona], inizio="08:00", fine="12:00"):Intervento => ({ id:id(100+n),tipo:"commessa",orderId:order,titolo:`Cantiere ${n}`,codice:null,indirizzo:null,faseId:null,note:null,persone,mezzi:[],esterni:[],capoId:null,inizio,fine });
const giorno = (data="2026-12-07", interventi:Intervento[]=[intervento()]):Giornata => ({ giorno:data,interventi });
let db: PGlite;
const q = (sql: string,args: unknown[]=[]) => db.query(sql,args);
const verifica = async (giornate: unknown[]) => (await db.query<{ r: {versioni: Record<string,number>;problemi: Array<{tipo:string}>;precedenti: Record<string,unknown>} }>("select public.programmazione_verifica_giorni($1,$2::jsonb) r",[company,JSON.stringify(giornate)])).rows[0].r;
const salva = (giornate: unknown[],versioni: Record<string,number>,richiesta=id(90),azienda=company) => db.query<{ r:{versioni:Record<string,number>;giaApplicata:boolean} }>("select public.programmazione_salva_giorni($1,$2::jsonb,$3::jsonb,$4) r",[azienda,JSON.stringify(giornate),JSON.stringify(versioni),richiesta]);
const count = async (table:string) => (await db.query<{n:number}>(`select count(*)::int n from public.${table}`)).rows[0].n;
beforeAll(async()=>{
 db=new PGlite();await db.waitReady;
 await db.exec(readFileSync("src/test/fixtures/programmazioneGiorniAtomici.sql","utf8"));
 await db.exec(readFileSync("supabase/migrations/20290724103600_programmazione_fasi_assistenza.sql","utf8"));
 const sql=readFileSync("supabase/migrations/20290804110000_programmazione_giorni_atomici.sql","utf8");
 await db.exec(sql);await db.exec(sql);
},60000);
afterAll(async()=>{await db?.close();});
beforeEach(async()=>{
 await db.exec(`reset role;select set_config('test.user','${id(99)}',false);select set_config('test.permesso','si',false);
 select set_config('test.readonly','no',false),set_config('test.external','no',false),set_config('test.blocked','no',false),set_config('test.company','own',false),set_config('test.hidden_order','',false);
 truncate public.programmazione_giornate cascade;truncate public.orders,public.hr_profili,public.hr_richieste,public.hr_assenze_eventi,public.hr_giornate,public.test_riposi,public.user_action_log;
 insert into public.orders(id,company_id,status,deleted_at) values('${order}','${company}','in_corso',null),('${id(31)}','${id(11)}','in_corso',null);
 insert into public.hr_profili values('${persona}','${company}',null,true,'Mario','Demo'),('${id(21)}','${company}',null,true,'Luca','Demo'),('${id(22)}','${id(11)}',null,true,'Altra','Azienda');`);
});
describe("batch programmazione nativo",()=>{
 it("prepara due giorni insieme, non pubblica né notifica e registra autore senza dettagli HR",async()=>{
  const giornate=[giorno(),giorno("2026-12-08")];const a=await verifica(giornate);expect(a.problemi).toEqual([]);
  const r=await salva(giornate,a.versioni);expect(r.rows[0].r.versioni).toEqual({"2026-12-07":1,"2026-12-08":1});
  expect(await count("programmazione_interventi")).toBe(2);expect(await count("user_action_log")).toBe(2);
  const giorni=await q("select stato,pubblicata_at from public.programmazione_giornate");expect(giorni.rows).toEqual([{stato:"bozza",pubblicata_at:null},{stato:"bozza",pubblicata_at:null}]);
 });
 it("cinquanta giornate restano atomiche e il retry identico non duplica log né aumenta versioni",async()=>{
  const giornate=Array.from({length:50},(_,n)=>giorno(new Date(Date.UTC(2026,11,7+n)).toISOString().slice(0,10)));
  const a=await verifica(giornate);await salva(giornate,a.versioni);const r=await salva(giornate,a.versioni);
  expect(r.rows[0].r.giaApplicata).toBe(true);expect(await count("user_action_log")).toBe(50);expect(await count("programmazione_interventi")).toBe(50);
 });
 it("un errore sul secondo giorno non salva neppure il primo né bozze vuote",async()=>{
  const giornate=[giorno(),giorno("2026-12-08",[{...intervento(2),orderId:id(31)}])];
  await expect(salva(giornate,{"2026-12-07":0,"2026-12-08":0})).rejects.toMatchObject({code:"22023"});
  expect(await count("programmazione_giornate")).toBe(0);expect(await count("user_action_log")).toBe(0);
 });
 it("rifiuta la versione di un collega senza sostituire i suoi dati",async()=>{
  const g=[giorno()];await salva(g,{"2026-12-07":0});
  await expect(salva([giorno("2026-12-07",[intervento(2)])],{"2026-12-07":0},id(91))).rejects.toMatchObject({code:"PT409"});
  expect((await q("select titolo from public.programmazione_interventi")).rows).toEqual([{titolo:"Cantiere 1"}]);
 });
 it("un retry non sovrascrive una modifica successiva fatta dal percorso giornaliero",async()=>{
  const g=[giorno()];await salva(g,{"2026-12-07":0});
  await q("select public.programmazione_salva($1,'2026-12-07',$2::jsonb,1,true)",[company,JSON.stringify([intervento(2)])]);
  await expect(salva(g,{"2026-12-07":0})).rejects.toMatchObject({code:"PT409"});
 });
 it("uno stesso UUID non può essere riciclato per un payload diverso",async()=>{
  await salva([giorno()],{"2026-12-07":0});
  await expect(salva([giorno("2026-12-07",[intervento(2)])],{"2026-12-07":0})).rejects.toMatchObject({code:"22023"});
 });
 it("l'anteprima conserva la versione e la giornata precedente per l'annullamento",async()=>{
  await salva([giorno()],{"2026-12-07":0});const a=await verifica([giorno("2026-12-07",[intervento(2)])]);
  expect(a.versioni["2026-12-07"]).toBe(1);expect(a.precedenti["2026-12-07"]).toMatchObject({giorno:"2026-12-07",interventi:[{titolo:"Cantiere 1"}]});
 });
 it.each(["can_edit_orders","can_view_operai"])("il permesso %s è verificato prima di creare righe",async permesso=>{
  await q("select set_config('test.permesso',$1,false)",[permesso]);
  await expect(salva([giorno()],{"2026-12-07":0})).rejects.toMatchObject({code:"42501"});expect(await count("programmazione_giornate")).toBe(0);
 });
 it("nega altra azienda e sessione anonima",async()=>{
  await expect(salva([giorno()],{"2026-12-07":0},id(90),id(11))).rejects.toMatchObject({code:"42501"});
  await q("select set_config('test.user','',false)");await expect(salva([giorno()],{"2026-12-07":0})).rejects.toMatchObject({code:"42501"});
 });
 it.each([['readonly','si'],['external','si'],['blocked','si'],['company','other']])("nega il contesto %s anche con can_edit_orders=true",async(flag,value)=>{
  await q("select set_config($1,$2,false)",[`test.${flag}`,value]);await expect(verifica([giorno()])).rejects.toMatchObject({code:'42501'});
  await expect(salva([giorno()],{'2026-12-07':0})).rejects.toMatchObject({code:'42501'});expect(await count('programmazione_giornate')).toBe(0);
 });
 it("non legge versioni né sostituisce un giorno contenente cantieri fuori dal proprio magazzino",async()=>{
  await salva([giorno()],{'2026-12-07':0});await q("select set_config('test.hidden_order',$1,false)",[order]);
  await expect(verifica([giorno('2026-12-07',[])])).rejects.toMatchObject({code:'42501'});
  await expect(salva([giorno('2026-12-07',[])],{'2026-12-07':1},id(91))).rejects.toMatchObject({code:'42501'});
  expect(await count('programmazione_interventi')).toBe(1);
 });
 it("non programma un nuovo cantiere fuori dal perimetro del magazzino",async()=>{
  await q("select set_config('test.hidden_order',$1,false)",[order]);await expect(verifica([giorno()])).rejects.toMatchObject({code:'42501'});
 });
 it("EXECUTE non è pubblico e gli autenticati non leggono motivazioni sanitarie nell'anteprima",async()=>{
  expect((await q("select has_function_privilege('anon','public.programmazione_salva_giorni(uuid,jsonb,jsonb,uuid)','execute') permesso")).rows).toEqual([{permesso:false}]);
  const a=await verifica([giorno()]);expect(JSON.stringify(a)).not.toContain('tipo_contratto');
 });
 it.each(["completato","annullato","archiviato","sospeso","cancelled"])("non copia nei cantieri %s",async status=>{
  await q("update public.orders set status=$1 where id=$2",[status,order]);
  expect((await verifica([giorno()])).problemi).toEqual(expect.arrayContaining([expect.objectContaining({tipo:"cantiere_non_operativo"})]));
  await expect(salva([giorno()],{"2026-12-07":0})).rejects.toMatchObject({code:"22023"});
 });
 it("un cantiere riaperto torna programmabile",async()=>{
  await q("update public.orders set status='completato' where id=$1",[order]);expect((await verifica([giorno()])).problemi).not.toEqual([]);
  await q("update public.orders set status='in_corso' where id=$1",[order]);expect((await verifica([giorno()])).problemi).toEqual([]);
 });
 it.each(['fulfillment_status','current_status_id'])("considera la chiusura del flusso %s anche con status in_corso",async campo=>{
  await q(`update public.orders set ${campo}=$1 where id=$2`,[campo==='fulfillment_status'?'completed':id(999),order]);
  expect((await verifica([giorno()])).problemi[0].tipo).toBe('cantiere_non_operativo');
 });
 it("le assenze del giorno di destinazione bloccano senza riusare quelle del giorno aperto",async()=>{
  await q("insert into public.hr_richieste(company_id,profilo_id,stato,tipo,data_inizio,data_fine) values($1,$2,'approvata','malattia','2026-12-08','2026-12-09')",[company,persona]);
  expect((await verifica([giorno()])).problemi).toEqual([]);const a=await verifica([giorno("2026-12-08")]);
  expect(a.problemi).toEqual([{giorno:"2026-12-08",tipo:"assenza",personaId:persona,bloccante:true}]);expect(JSON.stringify(a)).not.toContain('malattia');
 });
 it("un permesso di un'ora è un avviso senza inventare la fascia o bloccare tutto il giorno",async()=>{
  await q("insert into public.hr_richieste values($1,$2,'approvata','permesso','2026-12-07',null,1)",[company,persona]);
  await q("insert into public.hr_giornate values($1,$2,'2026-12-07','permesso',7)",[company,persona]);
  const a=await verifica([giorno()]);expect(a.problemi).toContainEqual({giorno:'2026-12-07',tipo:'assenza_oraria',personaId:persona,bloccante:false});
  await expect(salva([giorno()],a.versioni)).resolves.toBeTruthy();
 });
 it.each(["manuale","giornata","riposo"])("considera indisponibilità %s",async fonte=>{
  if(fonte==="manuale") await q("insert into public.hr_assenze_eventi values($1,$2,'ferie','2026-12-07',null)",[company,persona]);
  if(fonte==="giornata") await q("insert into public.hr_giornate(company_id,profilo_id,data,stato) values($1,$2,'2026-12-07','ferie')",[company,persona]);
  if(fonte==="riposo") await q("insert into public.test_riposi values($1,'2026-12-07')",[persona]);
  expect((await verifica([giorno()])).problemi[0].tipo).toBe('assenza');
 });
 it("assenze di altra azienda, richieste rifiutate e rimborsi non bloccano",async()=>{
  await q("insert into public.hr_richieste(company_id,profilo_id,stato,tipo,data_inizio,data_fine) values($1,$2,'approvata','malattia','2026-12-07',null),($3,$2,'rifiutata','ferie','2026-12-07',null),($3,$2,'approvata','rimborso','2026-12-07',null)",[id(11),persona,company]);
  expect((await verifica([giorno()])).problemi).toEqual([]);
 });
 it("la verifica server ripetuta al salvataggio vede un'assenza aggiunta dopo l'anteprima",async()=>{
  const a=await verifica([giorno()]);await q("insert into public.test_riposi values($1,'2026-12-07')",[persona]);
  await expect(salva([giorno()],a.versioni)).rejects.toMatchObject({code:'22023'});expect(await count('programmazione_giornate')).toBe(0);
 });
 it("una persona senza account lavora su tre cantieri consecutivi, gli orari adiacenti sono validi",async()=>{
  await q("insert into public.orders(id,company_id,status) values($1,$3,'in_corso'),($2,$3,'in_corso')",[id(32),id(33),company]);
  const giornate=[giorno("2026-12-07",[intervento(1,[persona],"08:00","10:00"),{...intervento(2,[persona],"10:00","12:00"),orderId:id(32)},{...intervento(3,[persona],"13:00","15:00"),orderId:id(33)}])];
  const a=await verifica(giornate);expect(a.problemi).toEqual([]);await salva(giornate,a.versioni);
  expect((await db.query<{n:number}>("select count(distinct order_id)::int n from public.programmazione_interventi")).rows[0].n).toBe(3);
 });
 it("la sovrapposizione riguarda gli orari, non il numero di assegnazioni",async()=>{
  expect((await verifica([giorno("2026-12-07",[intervento(),intervento(2,[persona],"11:00","13:00")])])).problemi).toContainEqual({giorno:"2026-12-07",tipo:"sovrapposizione",bloccante:true});
  expect((await verifica([giorno("2026-12-07",[intervento(),intervento(2,[id(21)],"11:00","13:00")])])).problemi).toEqual([]);
 });
 it("non esegue payload incompleti, duplicati o privi di versione",async()=>{
  for(const payload of [[giorno(),giorno()],[{giorno:'2026-13-40',interventi:[]}],[{giorno:'2026-12-07',interventi:[{persone:null as unknown}]}]]) await expect(verifica(payload)).rejects.toBeTruthy();
  await expect(salva([giorno()],{})).rejects.toMatchObject({code:'22023'});expect(await count('programmazione_giornate')).toBe(0);
 });
 it("un dipendente di altra azienda non viene scartato silenziosamente",async()=>{
  await expect(salva([giorno("2026-12-07",[intervento(1,[id(22)])])],{"2026-12-07":0})).rejects.toMatchObject({code:'22023'});expect(await count('programmazione_giornate')).toBe(0);
 });
});
