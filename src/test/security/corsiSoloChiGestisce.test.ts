import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const leggi = (nome: string) => readFileSync(`supabase/migrations/${nome}`, "utf8");
const sql = leggi("20300107090000_corsi_solo_chi_gestisce.sql");
// La funzione vera dei permessi, non una copia di comodo.
const permessi = leggi("20281018190000_campo_file_per_commessa.sql")
  .match(/create or replace function public\.has_permission_for_company[\s\S]*?\$function\$;/i)![0];

const [azienda, altra, piattaforma] = [1, 2, 3].map((n) => `10000000-0000-4000-8000-00000000000${n}`);
const [admin, gestore, operaio, collega, cliente, bloccato, scaduto, estraneo, sa] =
  [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `20000000-0000-4000-8000-00000000000${n}`);

let db: PGlite;

/** Esegue come farebbe l'app: con l'utente e il ruolo di chi è entrato. */
async function come<T = Record<string, unknown>>(utente: string, query: string, valori: unknown[] = []) {
  await db.exec(`select set_config('prova.utente','${utente}',false); set role authenticated;`);
  try {
    const r = await db.query<T>(query, valori);
    return { righe: r.rows, toccate: r.affectedRows ?? 0 };
  } finally {
    await db.exec("reset role");
  }
}
const vietato = /row-level security/;
const corso = (titolo: string) => JSON.stringify({ id: "sicurezza", title: titolo, status: "pubblicato", modules: [{ id: "m1", title: "Uno" }], assets: [{ id: "a1", title: "Foglio", type: "pdf", moduleId: "m1" }] });
const salva = (utente: string, titolo: string, company = azienda) => come(utente, "select upsert_portal_course($1::uuid,$2::jsonb)", [company, corso(titolo)]);
const uno = async <T>(query: string) => (await db.query<{ v: T }>(query)).rows[0]?.v;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema private; create schema storage;
    grant usage on schema auth, private, storage, public to authenticated;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('prova.utente', true), '')::uuid $$;
    create type public.app_role as enum ('super_admin','company_admin','company_staff','customer');
    create table public.companies(id uuid primary key);
    create table public.profiles(id uuid primary key, company_id uuid, is_blocked boolean);
    create table public.user_roles(user_id uuid, role public.app_role);
    create table public.multi_company_access(user_id uuid, company_id uuid, status text, expires_at timestamptz, access_role public.app_role);
    create table public.staff_permissions(user_id uuid, company_id uuid, can_manage_portal boolean default false, can_view_formazione boolean default true);
    create function public.has_role(_u uuid, _r public.app_role) returns boolean language sql stable security definer as $$ select exists(select 1 from public.user_roles where user_id=_u and role=_r) $$;
    create function public.get_user_company_id(_u uuid) returns uuid language sql stable security definer as $$ select company_id from public.profiles where id=_u $$;
    create function public.chiamante_anonimo() returns boolean language sql stable as $$ select auth.uid() is null $$;
    create function public.utente_bloccato() returns boolean language sql stable security definer as $$ select exists(select 1 from public.profiles where id=auth.uid() and coalesce(is_blocked,false)) $$;
    create function public.utente_e_cliente_esterno() returns boolean language sql stable security definer as $$ select exists(select 1 from public.user_roles where user_id=auth.uid() and role='customer') and not exists(select 1 from public.user_roles where user_id=auth.uid() and role<>'customer') $$;
    create function public.set_updated_at() returns trigger language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
    create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text, name text);
    alter table storage.objects enable row level security;
    create function storage.foldername(n text) returns text[] language sql immutable as $$ select (string_to_array(n,'/'))[1:array_length(string_to_array(n,'/'),1)-1] $$;
    ${permessi}
    insert into public.companies values('${azienda}'),('${altra}'),('${piattaforma}');
    insert into public.profiles(id,company_id,is_blocked) values
      ('${admin}','${azienda}',false),('${gestore}','${azienda}',false),('${operaio}','${azienda}',false),('${collega}','${azienda}',false),
      ('${cliente}','${azienda}',false),('${bloccato}','${azienda}',true),('${scaduto}','${altra}',false),('${estraneo}','${altra}',false),('${sa}','${piattaforma}',false);
    insert into public.user_roles values
      ('${admin}','company_admin'),('${gestore}','company_staff'),('${operaio}','company_staff'),('${collega}','company_staff'),
      ('${cliente}','customer'),('${bloccato}','company_staff'),('${scaduto}','company_staff'),('${estraneo}','company_admin'),('${sa}','super_admin');
    insert into public.staff_permissions(user_id,company_id,can_manage_portal) values
      ('${gestore}','${azienda}',true),('${operaio}','${azienda}',false),('${collega}','${azienda}',false),('${bloccato}','${azienda}',true),('${scaduto}','${azienda}',true);
    insert into public.multi_company_access values('${scaduto}','${azienda}','active',now()-interval '1 day','company_staff');
  `);
  await db.exec(leggi("20260523173000_company_learning_portal.sql"));
  await db.exec(leggi("20270527000000_portal_admin_grants.sql"));
  await db.exec("grant select,insert,update,delete on all tables in schema public, storage to authenticated;");
}, 120000);
afterAll(() => db.close());

describe("i corsi li scrive solo chi li gestisce", () => {
  it("prima del blocco un operaio poteva riscrivere un corso (è il difetto che si chiude)", async () => {
    await salva(admin, "Sicurezza");
    await salva(operaio, "Riscritto dall'operaio");
    expect(await uno("select title v from portal_courses")).toBe("Riscritto dall'operaio");
    await db.exec(`begin;${sql};commit`);
    await db.exec(`begin;${sql};commit`); // si può rilanciare
  });

  it("amministratore, chi ha il permesso e super admin salvano; tutti gli altri no", async () => {
    for (const [chi, titolo] of [[admin, "Dall'amministratore"], [gestore, "Da chi gestisce"], [sa, "Dal super admin"]]) {
      await salva(chi, titolo);
      expect(await uno("select title v from portal_courses")).toBe(titolo);
    }
    for (const chi of [operaio, cliente, bloccato, scaduto, estraneo]) await expect(salva(chi, "Non deve passare")).rejects.toThrow(vietato);
    expect(await uno("select title v from portal_courses")).toBe("Dal super admin");
    expect(await uno("select count(*)::int v from portal_course_modules")).toBe(1);
    expect(await uno("select count(*)::int v from portal_course_assets")).toBe(1);
  });

  it("chi non gestisce legge il corso ma non elimina né modifica niente", async () => {
    expect((await come(operaio, "select id from portal_courses")).righe).toHaveLength(1);
    expect((await come(operaio, "select id from portal_course_modules")).righe).toHaveLength(1);
    for (const t of ["portal_courses", "portal_course_modules", "portal_course_assets"]) {
      expect((await come(operaio, `delete from ${t}`)).toccate).toBe(0);
      expect((await come(operaio, `update ${t} set title='x'`)).toccate).toBe(0);
    }
  });
});

describe("ognuno segue il proprio corso", () => {
  const iscrivi = "insert into portal_course_enrollments(company_id,course_id,user_id,status,progress_percent,due_at,assigned_by) values($1,'sicurezza',$2,'in_corso',$3,$4,$5)";

  it("l'operaio inizia e va avanti da solo, con le stesse chiamate dell'app", async () => {
    const avanza = `insert into portal_course_enrollments(company_id,course_id,user_id,status,progress_percent,completed_at) values($1,'sicurezza',$2,'in_corso',$3,null)
      on conflict (company_id,course_id,user_id) do update set status=excluded.status, progress_percent=excluded.progress_percent, completed_at=excluded.completed_at`;
    await come(operaio, avanza, [azienda, operaio, 30]);
    await come(operaio, avanza, [azienda, operaio, 60]);
    expect(await uno(`select progress_percent v from portal_course_enrollments where user_id='${operaio}'`)).toBe(60);
  });

  it("chi gestisce assegna con la scadenza; la persona non la sposta e non si toglie il corso", async () => {
    await come(gestore, iscrivi, [azienda, collega, 0, "2027-01-31", gestore]);
    await come(collega, "update portal_course_enrollments set progress_percent=50, due_at='2030-01-01', assigned_by=null where user_id=$1", [collega]);
    const r = (await db.query<{ p: number; d: string; a: string }>("select progress_percent p, to_char(due_at,'YYYY-MM-DD') d, assigned_by a from portal_course_enrollments where user_id=$1", [collega])).rows[0];
    expect(r).toEqual({ p: 50, d: "2027-01-31", a: gestore });
    expect((await come(collega, "delete from portal_course_enrollments")).toccate).toBe(0);
    await come(gestore, "update portal_course_enrollments set due_at='2027-02-28' where user_id=$1", [collega]);
    expect(await uno(`select to_char(due_at,'YYYY-MM-DD') v from portal_course_enrollments where user_id='${collega}'`)).toBe("2027-02-28");
  });

  it("nessuno vede né tocca l'avanzamento di un collega; chi gestisce vede tutti", async () => {
    expect((await come<{ user_id: string }>(operaio, "select user_id from portal_course_enrollments")).righe).toEqual([{ user_id: operaio }]);
    expect((await come(operaio, "update portal_course_enrollments set progress_percent=1 where user_id=$1", [collega])).toccate).toBe(0);
    await expect(come(operaio, iscrivi, [azienda, admin, 0, null, null])).rejects.toThrow(vietato);
    for (const chi of [admin, gestore]) expect((await come(chi, "select id from portal_course_enrollments")).righe).toHaveLength(2);
    expect((await come(estraneo, "select id from portal_course_enrollments")).righe).toHaveLength(0);
  });

  it("nel registro si scrive solo a nome proprio e non si cancella", async () => {
    const scrivi = "insert into portal_course_activity(company_id,course_id,actor_id,event_type) values($1,'sicurezza',$2,'module_completed')";
    await come(operaio, scrivi, [azienda, operaio]);
    await expect(come(operaio, scrivi, [azienda, collega])).rejects.toThrow(vietato);
    expect((await come(operaio, "select id from portal_course_activity")).righe).toHaveLength(2); // «riscritto» di prima e questo
    for (const chi of [operaio, gestore]) expect((await come(chi, "delete from portal_course_activity")).toccate).toBe(0);
  });
});

describe("i file dei corsi", () => {
  const file = `insert into storage.objects(bucket_id,name) values('portal-materials',$1)`;
  const visti = async (chi: string) => (await come(chi, "select id from storage.objects where bucket_id='portal-materials'")).righe.length;

  it("li carica e li toglie chi gestisce; li apre chi lavora in azienda", async () => {
    await come(gestore, file, [`${azienda}/sicurezza/1-foglio.pdf`]);
    for (const chi of [operaio, cliente, bloccato, scaduto, estraneo]) await expect(come(chi, file, [`${azienda}/sicurezza/2-foglio.pdf`])).rejects.toThrow(vietato);
    expect((await come(operaio, "delete from storage.objects")).toccate).toBe(0);
    for (const chi of [admin, gestore, operaio, sa]) expect(await visti(chi)).toBe(1);
    for (const chi of [cliente, bloccato, scaduto, estraneo]) expect(await visti(chi)).toBe(0);
    expect((await come(gestore, "delete from storage.objects")).toccate).toBe(1);
  });

  it("i corsi dati dalla piattaforma restano leggibili, e solo leggibili", async () => {
    await salva(sa, "Della piattaforma", piattaforma);
    await come(sa, file, [`${piattaforma}/sicurezza/1-foglio.pdf`]);
    await db.query("insert into portal_course_grants(source_company_id,course_id,target_company_id) values($1,'sicurezza',$2)", [piattaforma, azienda]);
    expect((await come(operaio, "select id from portal_courses where company_id=$1", [piattaforma])).righe).toHaveLength(1);
    expect(await visti(operaio)).toBe(1);
    expect(await visti(estraneo)).toBe(0);
    for (const chi of [admin, gestore]) expect((await come(chi, "update portal_courses set title='x' where company_id=$1", [piattaforma])).toccate).toBe(0);
    expect((await come(admin, "delete from portal_courses where company_id=$1", [piattaforma])).toccate).toBe(0);
  });
});

it("il permesso si calcola una volta per lettura, non riga per riga", async () => {
  const piano = (await come<Record<string, string>>(operaio, "explain select * from portal_course_enrollments")).righe.map((r) => Object.values(r)[0]).join("\n");
  expect(piano).toMatch(/hashed SubPlan/);
  expect(piano.split("\n").filter((r) => /Filter:/.test(r)).join()).not.toContain("corsi_gestibili");
});

it("chi gestisce elimina il corso e con lui se ne vanno contenuti e iscrizioni", async () => {
  expect((await come(gestore, "delete from portal_courses where company_id=$1 and id='sicurezza' returning id", [azienda])).righe).toHaveLength(1);
  await come(gestore, "delete from portal_course_enrollments where company_id=$1 and course_id='sicurezza'", [azienda]);
  for (const t of ["portal_course_modules", "portal_course_assets", "portal_course_enrollments"]) expect(await uno(`select count(*)::int v from ${t} where company_id='${azienda}'`)).toBe(0);
});
