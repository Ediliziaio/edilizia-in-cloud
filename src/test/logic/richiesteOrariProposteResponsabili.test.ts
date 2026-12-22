import { readFileSync } from "node:fs";
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setup } from "../fixtures/hrSaldoUnicoSetup";

const company = "10000000-0000-4000-8000-000000000001", profilo = "10000000-0000-4000-8000-000000000002", req = "10000000-0000-4000-8000-000000000003";
const admin = profilo; // nella prova di base auth.uid() è già questo id, amministratore
const dipendente = "20000000-0000-4000-8000-000000000001", capo = "20000000-0000-4000-8000-000000000002", estraneo = "20000000-0000-4000-8000-000000000003";
const profiloCapo = "30000000-0000-4000-8000-000000000002", ufficio = "40000000-0000-4000-8000-000000000001", squadra = "40000000-0000-4000-8000-000000000002";
const file = (n: string) => readFileSync(`supabase/migrations/${n}`, "utf8");

describe("richieste: orari, altre date, responsabili, allegati e promemoria", () => {
  let db: PGlite;
  const come = (chi: string) => db.exec(`select set_config('test.uid','${chi}',false)`);
  const una = async <T,>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows[0];
  const stato = () => una<{ stato: string; dal: string; al: string; proposta: string | null; nota: string | null }>("select stato, data_inizio::text dal, data_fine::text al, proposta_stato proposta, note_risposta nota from hr_richieste where id=$1", [req]);
  const decidi = (s: string) => db.query("select hr_update_richiesta_stato($1,$2)", [req, s]);
  const timbrature = async () => (await db.query<{ tipo: string; ora: string }>(`select tipo, to_char("timestamp" at time zone 'Europe/Rome','HH24:MI') ora from hr_timbrature order by "timestamp"`)).rows.map((x) => `${x.tipo} ${x.ora}`);

  beforeAll(async () => {
    db = await setup();
    const avviso = file("20260717082548_notify_hr_richiesta_best_effort.sql").match(/create or replace function public\.notify_hr_richiesta\(\)[\s\S]*?\$(function)?\$;/i)![0];
    await db.exec(`
      create schema if not exists private; create schema storage;
      grant usage on schema auth, private, storage to authenticated;
      create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
      create table storage.objects(id uuid default gen_random_uuid(), bucket_id text, name text); alter table storage.objects enable row level security; grant select, insert on storage.objects to authenticated;
      create or replace function auth.uid() returns uuid language sql stable as $f$select coalesce(nullif(current_setting('test.uid',true),''),'${admin}')::uuid$f$;
      create or replace function e_amministratore_di(uuid) returns boolean language sql as $f$select $1='${company}' and auth.uid()='${admin}'$f$;
      create or replace function puo_modificare_persone(uuid) returns boolean language sql as $f$select $1='${company}' and auth.uid()='${admin}'$f$;
      create or replace function puo_vedere_persone(uuid) returns boolean language sql as $f$select $1='${company}' and auth.uid()='${admin}'$f$;
      create function has_permission_for_company(uuid,text,uuid) returns boolean language sql as $f$select $1='${admin}' and $3='${company}' and not coalesce(current_setting('test.exadmin',true)='si',false)$f$;
      create function utente_bloccato() returns boolean language sql as $f$select false$f$;
      alter table profiles add column is_blocked boolean;
      insert into profiles(id,company_id) values('${dipendente}','${company}'),('${capo}','${company}'),('${estraneo}','${company}');
      create table user_roles(user_id uuid, role text); insert into user_roles values('${admin}','company_admin'),('${capo}','company_staff');
      create table staff_permissions(user_id uuid, company_id uuid, sola_lettura boolean);
      alter table hr_profili add column user_id uuid, add column attivo boolean default true;
      update hr_profili set user_id='${dipendente}', attivo=true;
      insert into hr_profili(id,company_id,nome,cognome,user_id) values('${profiloCapo}','${company}','Capo','Squadra','${capo}');
      alter table hr_richieste add column user_id uuid, add column motivo text, add column allegato_url text;
      create table company_uffici(id uuid, company_id uuid, responsabile_id uuid, attivo boolean); insert into company_uffici values('${ufficio}','${company}','${capo}',true);
      create table ufficio_membri(ufficio_id uuid, profile_id uuid, company_id uuid); insert into ufficio_membri values('${ufficio}','${dipendente}','${company}'),('${ufficio}','${capo}','${company}');
      create table external_teams(id uuid, company_id uuid, responsabile_hr_profilo_id uuid, is_active boolean, kind text); insert into external_teams values('${squadra}','${company}','${profiloCapo}',true,'interna');
      create table squadre_componenti(squadra_id uuid, hr_profilo_id uuid); insert into squadre_componenti values('${squadra}','${profilo}');
      create table hr_timbrature(id uuid primary key default gen_random_uuid(), company_id uuid, profilo_id uuid, tipo text, "timestamp" timestamptz, data_evento date generated always as (("timestamp" at time zone 'Europe/Rome')::date) stored, fonte text, note text, validata boolean, validata_da uuid);
      create table notifications(id uuid default gen_random_uuid(), company_id uuid, user_id uuid, type text, title text, body text, entity_type text, entity_id uuid, action_url text, created_at timestamptz default now());
      create function create_notification(uuid,uuid,text,text,text,text,uuid,text) returns uuid language sql as $f$insert into public.notifications(company_id,user_id,type,title,body,entity_type,entity_id,action_url) values($1,$2,$3,$4,$5,$6,$7,$8) returning id$f$;
      ${avviso}
      create trigger avviso after insert on hr_richieste for each row execute function notify_hr_richiesta();
      create function notify_hr_richiesta_esito() returns trigger language plpgsql as $f$begin
        if new.stato not in ('approvata', 'rifiutata') then return new; end if;
        perform case new.tipo when 'rol' then 'Richiesta di ROL' else 'Richiesta' end;
        perform case when new.stato = 'approvata' then ' approvata' else ' non approvata' end;
        perform case when new.stato = 'approvata' then 'L''ufficio ha approvato la tua richiesta.' else '' end; return new; end;$f$;`);
    // Le parole cercate dalla migrazione precedente nell'avviso di esito sono provate nel suo test: qui serve solo il resto.
    const passaggi = file("20291230090000_richieste_passaggi_sicuri.sql").replace(/,\n {4}\('public\.notify_hr_richiesta_esito\(\)'[\s\S]*?\n {2}\) as x/, "\n  ) as x");
    await db.exec(passaggi);
    await db.exec(file("20291231090000_richieste_orari_proposte_responsabili.sql"));
    // Rilanciarla non deve cambiare niente né fallire.
    await db.exec(file("20291231090000_richieste_orari_proposte_responsabili.sql"));
    await db.exec("alter table hr_richieste enable row level security; grant select on hr_profili to authenticated; grant select, insert on hr_richieste to authenticated; create policy leggi on hr_richieste for select to authenticated using (true)");
  }, 120000);
  afterAll(async () => { await db.close(); });
  beforeEach(async () => {
    await db.exec(`reset role; select set_config('test.exadmin','',false); delete from hr_timbrature; delete from notifications; delete from hr_giornate; delete from hr_richieste_regole; delete from hr_richieste;
      insert into hr_richieste(id,company_id,profilo_id,tipo,data_inizio,data_fine,stato,created_at) values('${req}','${company}','${profilo}','ferie','2026-04-03','2026-04-03','in_attesa',now()-interval '5 days'); delete from notifications;`);
    await come(admin);
  });
  const regole = (u: boolean, s: boolean) => db.query("insert into hr_richieste_regole values($1,$2,$3)", [company, u, s]);

  it("senza una scelta dell'azienda decide solo l'amministrazione, come oggi", async () => {
    await come(capo);
    await expect(decidi("approvata")).rejects.toThrow("Permessi insufficienti");
    expect((await una<{ r: unknown[] }>("select hr_richieste_da_decidere() r")).r).toEqual([]);
    await come(dipendente);
    await expect(decidi("approvata")).rejects.toThrow("Permessi insufficienti");
    await come(admin);
    await decidi("approvata"); await decidi("revocata");
    expect((await stato()).stato).toBe("revocata");
  });

  it.each([["ufficio", true, false], ["squadra", false, true]])("il responsabile dell'%s decide i suoi e nient'altro", async (_n, u, s) => {
    await regole(u, s); await come(capo);
    const righe = (await una<{ r: { id: string; nome: string }[] }>("select hr_richieste_da_decidere() r")).r;
    expect(righe.map((x) => [x.id, x.nome])).toEqual([[req, "Test Persona"]]);
    await decidi("approvata"); // legge il saldo a ore senza poter aprire la scheda
    await expect(db.query("select hr_leggi_registro_personale($1,$2)", [company, profilo])).rejects.toThrow("Accesso non consentito");
    await expect(decidi("revocata")).rejects.toThrow("Solo un amministratore");
    await come(estraneo);
    await expect(decidi("rifiutata")).rejects.toThrow("Permessi insufficienti");
  });

  it("nessun responsabile decide le proprie richieste, né se è in sola lettura", async () => {
    await regole(true, true);
    await db.query("update hr_richieste set profilo_id=$1", [profiloCapo]); await come(capo);
    await expect(decidi("approvata")).rejects.toThrow("Permessi insufficienti");
    await db.query("update hr_richieste set profilo_id=$1", [profilo]);
    await db.exec(`insert into staff_permissions values('${capo}','${company}',true)`);
    await expect(decidi("approvata")).rejects.toThrow("Permessi insufficienti");
    await db.exec("delete from staff_permissions");
  });

  it("al responsabile arriva l'avviso, ma non il motivo di una malattia", async () => {
    await regole(true, true);
    await db.query("insert into hr_richieste(id,company_id,profilo_id,tipo,data_inizio,data_fine,stato,motivo) values(gen_random_uuid(),$1,$2,'malattia','2026-05-04','2026-05-04','in_attesa','diagnosi riservata')", [company, profilo]);
    const avvisi = (await db.query<{ user_id: string; body: string }>("select user_id, body from notifications")).rows;
    expect(avvisi).toHaveLength(2);
    expect(avvisi.find((a) => a.user_id === capo)!.body).not.toContain("diagnosi");
    expect(avvisi.find((a) => a.user_id === admin)!.body).toContain("diagnosi");
    await come(capo);
    expect(JSON.stringify((await una<{ r: unknown }>("select hr_richieste_da_decidere() r")).r)).not.toContain("diagnosi");
  });

  it("altre date: accettate con un tocco la richiesta è approvata con le date nuove", async () => {
    await db.exec("update hr_richieste set data_inizio='2099-04-03',data_fine='2099-04-03'");
    await db.query("select hr_richiesta_proponi_date($1,'2099-04-08','2099-04-09','Quella settimana manca Luca')", [req]);
    expect((await una<{ user_id: string }>("select user_id from notifications")).user_id).toBe(dipendente);
    await come(estraneo);
    await expect(db.query("select hr_richiesta_rispondi_proposta($1,true,'2099-04-08','2099-04-09')", [req])).rejects.toThrow("non trovata");
    await come(dipendente);
    await expect(db.query("select hr_richiesta_rispondi_proposta($1,true,'2099-04-10','2099-04-10')", [req])).rejects.toThrow("rileggila");
    await db.query("select hr_richiesta_rispondi_proposta($1,true,'2099-04-08','2099-04-09')", [req]);
    expect(await stato()).toEqual({ stato: "approvata", dal: "2099-04-08", al: "2099-04-09", proposta: "accettata", nota: "Quella settimana manca Luca" });
    expect((await una<{ da: string }>("select approvata_da::text da from hr_richieste")).da).toBe(admin);
  });

  it("altre date: rifiutate resta da decidere; e non valgono se chi le ha proposte non può più approvare", async () => {
    await db.query("select hr_richiesta_proponi_date($1,'2099-04-08','2099-04-08')", [req]);
    await come(dipendente);
    await db.exec("select set_config('test.exadmin','si',false)");
    await expect(db.query("select hr_richiesta_rispondi_proposta($1,true,'2099-04-08','2099-04-08')", [req])).rejects.toThrow("non può più approvarle");
    expect(await stato()).toMatchObject({ stato: "in_attesa", dal: "2026-04-03" });
    await db.query("select hr_richiesta_rispondi_proposta($1,false,'2099-04-08','2099-04-08')", [req]);
    expect(await stato()).toMatchObject({ stato: "in_attesa", dal: "2026-04-03", proposta: "rifiutata" });
    expect((await una<{ title: string }>("select title from notifications where user_id=$1", [admin])).title).toBe("Test Persona non può in quelle date");
  });

  it("il dipendente non può scriversi da solo una proposta finta e accettarla", async () => {
    await come(dipendente); await db.exec("set role authenticated");
    const id = crypto.randomUUID();
    await db.query("insert into hr_richieste(id,company_id,profilo_id,user_id,tipo,data_inizio,data_fine,stato,proposta_stato,proposta_inizio,proposta_fine,proposta_da) values($1,$2,$3,$4,'ferie','2099-05-04','2099-05-04','in_attesa','in_attesa','2099-05-05','2099-05-05',$5)", [id, company, profilo, dipendente, admin]);
    await expect(db.query("select hr_richiesta_rispondi_proposta($1,true,'2099-05-05','2099-05-05')", [id])).rejects.toThrow("rileggila");
    await expect(db.query("select private.hr_decidi_richiesta($1,'approvata',null,$2)", [id, admin])).rejects.toThrow("permission denied");
    await expect(db.query("select hr_richieste_promemoria()")).rejects.toThrow("permission denied");
  });

  const rettifica = (e: string | null, u: string | null) => db.query("update hr_richieste set tipo='rettifica_timbratura', rettifica_entrata=$1, rettifica_uscita=$2", [e, u]);
  const timbra = (tipo: string, ora: string) => db.query(`insert into hr_timbrature(company_id,profilo_id,tipo,"timestamp") values($1,$2,$3,('2026-04-03 '||$4)::timestamp at time zone 'Europe/Rome')`, [company, profilo, tipo, ora]);

  it("rettifica: approvando si sposta l'entrata e si aggiunge l'uscita dimenticata; annullando torna com'era", async () => {
    await timbra("entrata", "08:40"); await rettifica("08:00", "17:30");
    await decidi("approvata");
    expect(await timbrature()).toEqual(["entrata 08:00", "uscita 17:30"]);
    await decidi("revocata");
    expect(await timbrature()).toEqual(["entrata 08:40"]);
  });

  it("rettifica: con due turni non sposta l'uscita del mattino", async () => {
    for (const [a, b] of [["entrata", "08:00"], ["uscita", "12:00"], ["entrata", "13:00"]]) await timbra(a, b);
    await rettifica(null, "17:00"); await decidi("approvata");
    expect(await timbrature()).toEqual(["entrata 08:00", "uscita 12:00", "entrata 13:00", "uscita 17:00"]);
  });

  it("rettifica: un orario che non torna non cambia niente", async () => {
    for (const [a, b] of [["entrata", "08:00"], ["uscita", "12:00"], ["entrata", "13:00"], ["uscita", "17:00"]]) await timbra(a, b);
    await rettifica(null, "12:30");
    await expect(decidi("approvata")).rejects.toThrow("non torna con le altre timbrature");
    expect((await stato()).stato).toBe("in_attesa");
    expect(await timbrature()).toContain("uscita 17:00");
  });

  it("rettifica: annullando non tocca una timbratura cambiata a mano dopo", async () => {
    await timbra("entrata", "08:40"); await rettifica("08:00", null); await decidi("approvata");
    await db.exec(`update hr_timbrature set "timestamp"="timestamp"+interval '5 minutes'`);
    await decidi("revocata");
    expect(await timbrature()).toEqual(["entrata 08:05"]);
  });

  it("allegati: li aprono la persona e l'amministrazione, non il responsabile né un estraneo", async () => {
    await regole(true, true);
    const mio = `${company}/${profilo}/certificato.pdf`;
    await come(dipendente); await db.exec("set role authenticated");
    await db.query("insert into storage.objects(bucket_id,name) values('hr-richieste',$1) returning id", [mio]);
    await expect(db.query("insert into storage.objects(bucket_id,name) values('hr-richieste',$1)", [`${company}/${profiloCapo}/x.pdf`])).rejects.toThrow("row-level security");
    await db.query("select hr_richiesta_allega($1,$2)", [req, mio]);
    await expect(db.query("select hr_richiesta_allega($1,$2)", [req, `${company}/${profiloCapo}/x.pdf`])).rejects.toThrow("Non puoi allegare");
    const visti = async (chi: string) => { await come(chi); return (await db.query("select 1 from storage.objects")).rows.length; };
    expect([await visti(dipendente), await visti(admin), await visti(capo), await visti(estraneo)]).toEqual([1, 1, 0, 0]);
  });

  it("promemoria: tre giorni prima e il giorno prima, una volta sola, mai per quelle appena arrivate", async () => {
    await regole(true, true);
    const fra = (n: number) => db.query("update hr_richieste set data_inizio=(now() at time zone 'Europe/Rome')::date+$1::int, data_fine=(now() at time zone 'Europe/Rome')::date+$1::int", [n]);
    const lancia = async () => (await una<{ n: number }>("select hr_richieste_promemoria() n")).n;
    await fra(2); expect(await lancia()).toBe(0);
    await fra(1); expect(await lancia()).toBe(2); expect(await lancia()).toBe(0);
    await db.exec("delete from notifications; update hr_richieste set created_at=now()");
    expect(await lancia()).toBe(0);
  });
});
