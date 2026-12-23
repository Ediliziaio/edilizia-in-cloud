/**
 * Team e messaggi dello studio (supabase/migrations/20300119105000, non applicato) su un database isolato:
 * riattivazione di un collega, «letto» solo da chi deve rispondere, campanella dell'altra parte senza doppioni.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const STUDIO = id(1), TITOLARE = id(2), COLLEGA = id(3), LETTORE = id(4), AMMINISTRATORE_STUDIO = id(5), USCITO = id(6), USCITO_ADMIN = id(7), BLOCCATO = id(8);
const AMM_ALFA = id(20), DIPENDENTE = id(21), ALFA = id(11);
type Riga = Record<string, unknown>;

let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  const base = readFileSync("src/test/security/studioTeamSostituzioni.test.ts", "utf8");
  const appoggio = base.slice(base.indexOf("  -- Le tabelle che le funzioni SQL"), base.indexOf("  insert into auth.users"));
  await db.exec(`
  create schema auth; create schema private; create role authenticated; create role anon;
  grant usage on schema auth, public to authenticated, anon;
  create table auth.users(id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid', true), '')::uuid$$;
  create table profiles(id uuid primary key, first_name text, last_name text, email text, is_blocked boolean default false, company_id uuid);
  create function utente_bloccato() returns boolean language sql stable security definer as $$select coalesce((select is_blocked from public.profiles where id=auth.uid()),false)$$;
  create table user_roles(user_id uuid, role text);
  create function e_amministratore_di(p_azienda uuid) returns boolean language sql stable security definer set search_path to 'public' as $f$
    select exists (select 1 from public.profiles p join public.user_roles r on r.user_id = p.id and r.role = 'company_admin'
      where p.id = auth.uid() and not coalesce(p.is_blocked, false) and p.company_id = p_azienda) $f$;
  create table companies(id uuid primary key, name text);
  create table accountant_firms(id uuid primary key, status text, name text, brand_name text);
  create table accountant_firm_members(firm_id uuid, user_id uuid, role text, status text);
  create table accountant_company_access(firm_id uuid, company_id uuid, status text, access_mode text);
  create table notifications(id uuid primary key default gen_random_uuid(), company_id uuid not null, user_id uuid not null, type text not null, title text not null,
    body text, entity_type text, entity_id uuid, action_url text, is_read boolean not null default false, is_dismissed boolean not null default false, created_at timestamptz default now());
  create table accountant_notifications(id uuid primary key default gen_random_uuid(), firm_id uuid not null, user_id uuid not null, type text not null, title text not null,
    body text, entity_type text, entity_id uuid, action_url text, is_read boolean not null default false, is_dismissed boolean not null default false,
    read_at timestamptz, created_at timestamptz default now());
  ${appoggio}
  insert into auth.users select unnest(array['${TITOLARE}','${COLLEGA}','${LETTORE}','${AMMINISTRATORE_STUDIO}','${USCITO}','${USCITO_ADMIN}','${BLOCCATO}','${AMM_ALFA}','${DIPENDENTE}']::uuid[]);
  insert into companies values('${ALFA}','Alfa srl');
  insert into profiles(id,first_name,last_name,company_id,is_blocked) values('${TITOLARE}','Anna','Verdi',null,false),('${COLLEGA}','Marco','Testa',null,false),
    ('${LETTORE}','Sara','L',null,false),('${AMMINISTRATORE_STUDIO}','Ada','Admin',null,false),('${USCITO}','Ugo','U',null,false),('${USCITO_ADMIN}','Ivo','I',null,false),
    ('${BLOCCATO}','Bruno','B',null,true),('${AMM_ALFA}','Paolo','Rossi','${ALFA}',false),('${DIPENDENTE}','Dino','D','${ALFA}',false);
  insert into user_roles values('${AMM_ALFA}','company_admin'),('${DIPENDENTE}','employee');
  insert into accountant_firms values('${STUDIO}','active','Studio Bianchi','Bianchi & Associati');
  insert into accountant_company_access values('${STUDIO}','${ALFA}','active','operational');
  `);
  for (const f of ["20300119090000_area_studio_commercialista", "20300119095000_studio_revisione_mese", "20300119101000_studio_team_sostituzioni",
    "20300119102000_studio_messaggi_impresa", "20300119105000_studio_team_e_messaggi", "20300119105000_studio_team_e_messaggi"])
    await db.exec(readFileSync(`supabase/migrations/${f}.sql`, "utf8"));
}, 60_000);
afterAll(() => db?.close());
beforeEach(() => db.exec(`reset role; truncate studio_messaggi, studio_clienti, studio_sostituzioni, notifications, accountant_notifications, accountant_firm_members;
  insert into accountant_firm_members values('${STUDIO}','${TITOLARE}','owner','active'),('${STUDIO}','${COLLEGA}','collaborator','active'),
    ('${STUDIO}','${LETTORE}','viewer','active'),('${STUDIO}','${AMMINISTRATORE_STUDIO}','admin','active'),('${STUDIO}','${USCITO}','collaborator','suspended'),
    ('${STUDIO}','${USCITO_ADMIN}','admin','suspended'),('${STUDIO}','${BLOCCATO}','collaborator','suspended');
  insert into studio_clienti(firm_id,company_id,responsabile) values('${STUDIO}','${ALFA}','${COLLEGA}');`));

async function come<T = Riga>(utente: string, sql: string, valori: unknown[] = []) {
  await db.exec(`reset role; select set_config('test.uid','${utente}',false); set role authenticated`);
  return (await db.query<T>(sql, valori)).rows;
}
const diretto = async <T = Riga>(sql: string) => { await db.exec("reset role"); return (await db.query<T>(sql)).rows; };
const stato = async (u: string) => (await diretto<{ status: string }>(`select status from accountant_firm_members where user_id='${u}'`))[0].status;

describe("colleghi disattivati", () => {
  it("il titolare li vede e li riattiva; un amministratore non riattiva un amministratore; chi è bloccato resta fuori", async () => {
    expect((await come<{ nome: string }>(TITOLARE, "select nome from studio_colleghi_disattivati($1)", [STUDIO])).map((r) => r.nome)).toEqual(["Bruno B", "Ivo I", "Ugo U"]);
    await expect(come(COLLEGA, "select * from studio_colleghi_disattivati($1)", [STUDIO])).rejects.toThrow();
    await come(AMMINISTRATORE_STUDIO, "select studio_riattiva_collega($1,$2)", [STUDIO, USCITO]);
    expect(await stato(USCITO)).toBe("active");
    await expect(come(AMMINISTRATORE_STUDIO, "select studio_riattiva_collega($1,$2)", [STUDIO, USCITO_ADMIN])).rejects.toThrow(/solo il titolare/);
    await come(TITOLARE, "select studio_riattiva_collega($1,$2)", [STUDIO, USCITO_ADMIN]);
    expect(await stato(USCITO_ADMIN)).toBe("active");
    await expect(come(TITOLARE, "select studio_riattiva_collega($1,$2)", [STUDIO, BLOCCATO])).rejects.toThrow(/bloccata/);
    await expect(come(TITOLARE, "select studio_riattiva_collega($1,$2)", [STUDIO, COLLEGA])).rejects.toThrow(/non risulta disattivata/);
    await expect(come(COLLEGA, "select studio_riattiva_collega($1,$2)", [STUDIO, BLOCCATO])).rejects.toThrow();
  });
});

describe("messaggi: campanella e «letto»", () => {
  it("l'impresa scrive: suona solo a chi segue il cliente, una volta sola; il lettore apre ma il «letto» resta a chi risponde", async () => {
    await come(AMM_ALFA, "select azienda_scrivi_allo_studio($1,$2,'Vi mando le fatture')", [ALFA, STUDIO]);
    await come(AMM_ALFA, "select azienda_scrivi_allo_studio($1,$2,'E anche gli estratti')", [ALFA, STUDIO]);
    expect(await diretto("select user_id, title, body, action_url from accountant_notifications")).toEqual([
      { user_id: COLLEGA, title: "Messaggio da Alfa srl", body: "E anche gli estratti", action_url: `/commercialista/clienti/${ALFA}#messaggi` }]);
    expect(await come(LETTORE, "select studio_messaggi_letti($1,$2) r", [STUDIO, ALFA])).toEqual([{ r: 0 }]);
    expect(await diretto("select count(*)::int n from studio_messaggi where letto_il is null")).toEqual([{ n: 2 }]);
    expect(await come(COLLEGA, "select studio_messaggi_letti($1,$2) r", [STUDIO, ALFA])).toEqual([{ r: 2 }]);
    expect(await diretto("select is_read from accountant_notifications")).toEqual([{ is_read: true }]);
    // Un messaggio nuovo dopo la lettura apre una notifica nuova.
    await come(AMM_ALFA, "select azienda_scrivi_allo_studio($1,$2,'Domanda')", [ALFA, STUDIO]);
    expect(await diretto("select count(*)::int n from accountant_notifications where not is_read")).toEqual([{ n: 1 }]);
  });

  it("senza responsabile suona a titolari e amministratori", async () => {
    await diretto(`update studio_clienti set responsabile = null`);
    await come(AMM_ALFA, "select azienda_scrivi_allo_studio($1,$2,'Ciao')", [ALFA, STUDIO]);
    expect((await diretto<{ user_id: string }>("select user_id from accountant_notifications order by user_id")).map((r) => r.user_id)).toEqual([TITOLARE, AMMINISTRATORE_STUDIO].sort());
    // Il titolare può comunque segnare letto.
    expect(await come(TITOLARE, "select studio_messaggi_letti($1,$2) r", [STUDIO, ALFA])).toEqual([{ r: 1 }]);
  });

  it("lo studio scrive: suona agli amministratori dell'impresa, non ai dipendenti", async () => {
    await come(COLLEGA, "select studio_scrivi_messaggio($1,$2,'Ci mandate gli estratti?')", [STUDIO, ALFA]);
    await come(COLLEGA, "select studio_scrivi_messaggio($1,$2,'Grazie')", [STUDIO, ALFA]);
    expect(await diretto("select user_id, title, body, action_url from notifications")).toEqual([
      { user_id: AMM_ALFA, title: "Messaggio da Bianchi & Associati", body: "Grazie", action_url: "/azienda/impostazioni/persone" }]);
  });

  it("le funzioni nuove sono chiuse ad anon", async () => {
    expect(await diretto(`select p.proname from pg_proc p where p.proname in ('studio_colleghi_disattivati','studio_riattiva_collega','studio_messaggio_avvisa','studio_messaggi_letti')
      and has_function_privilege('anon', p.oid, 'execute')`)).toEqual([]);
  });
});
