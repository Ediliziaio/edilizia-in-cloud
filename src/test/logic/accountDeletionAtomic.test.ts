// @vitest-environment node
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const company = id(1), otherCompany = id(2), admin = id(10), user = id(11), replacement = id(12), foreign = id(13);
const migration = readFileSync("supabase/migrations/20290808120000_account_azienda_cancellazione_atomica.sql", "utf8");
let db: PGlite;
const scalar = async (sql: string, args: unknown[] = []) => Object.values((await db.query(sql, args)).rows[0] as object)[0];
const remove = (actor = admin, target = user, tenant = company, to: string | null = null) =>
  scalar("select public.elimina_account_azienda($1,$2,$3,$4,false)", [tenant, target, actor, to]);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(readFileSync("src/test/fixtures/commercial-resource-database.sql", "utf8"));
  await db.exec(readFileSync("supabase/migrations/20290801123100_commercial_resource_access.sql", "utf8"));
  await db.exec(readFileSync("src/test/fixtures/account-deletion-bootstrap.sql", "utf8"));
  await db.exec(migration);
}, 30_000);
afterAll(async () => db?.close());
beforeEach(async () => {
  await db.exec(`set session authorization postgres;reset role;
    truncate companies,profiles,user_roles,auth.users,staff_permissions,multi_company_access,team_members,
      marketing_contacts,salespeople,employees,subappaltatori,user_sessions,campo_rapportini,campo_timbrature,
      user_audit_log,storage.objects cascade;
    insert into companies(id) values('${company}'),('${otherCompany}');
    insert into auth.users values('${admin}','admin@example.test'),('${user}','worker@example.test'),
      ('${replacement}','replacement@example.test'),('${foreign}','foreign@example.test');
    insert into profiles(id,company_id,email) values('${admin}','${company}','admin@example.test'),
      ('${user}','${company}','worker@example.test'),('${replacement}','${company}','replacement@example.test'),
      ('${foreign}','${otherCompany}','foreign@example.test');
    insert into user_roles values('${admin}','company_admin'),('${user}','call_center'),('${user}','company_staff'),
      ('${replacement}','company_staff'),('${foreign}','company_admin');
    insert into staff_permissions(user_id,company_id) values('${user}','${company}');
    insert into auth.sessions(user_id) values('${user}');
    insert into user_sessions values('${user}','${company}');
    insert into team_members(user_id,company_id) values('${user}','${company}');
    insert into salespeople(company_id,user_id) values('${company}','${user}');
    insert into employees(company_id,user_id) values('${company}','${user}');
    insert into subappaltatori(company_id,user_id) values('${company}','${user}');
    insert into marketing_contacts(id,company_id,first_name,call_center_id)
      values('${id(40)}','${company}','Synthetic contact','${user}');
    set role service_role;
  `);
});

describe("cancellazione atomica e ricreazione con la stessa email", () => {
  it("elimina l'account intero e libera l'email, mantenendo contatti e storico", async () => {
    expect(await remove(admin, user, company, replacement)).toMatchObject({ success: true, revoked_access_only: false });
    expect(await scalar("select count(*)::int from auth.users where id=$1", [user])).toBe(0);
    for (const [table, column] of [["profiles", "id"], ["user_roles", "user_id"], ["staff_permissions", "user_id"], ["auth.sessions", "user_id"], ["user_sessions", "user_id"], ["team_members", "user_id"]]) {
      expect(await scalar(`select count(*)::int from ${table} where ${column}=$1`, [user]), table).toBe(0);
    }
    expect(await scalar("select count(*)::int from marketing_contacts where call_center_id is null")).toBe(1);
    expect(await scalar("select user_id from employees")).toBe(replacement);
    await db.query("insert into auth.users values($1,'worker@example.test')", [id(99)]);
    expect(await scalar("select count(*)::int from auth.users where email='worker@example.test'")).toBe(1);
    expect(await scalar("select count(*)::int from user_audit_log where action='user_deleted'")).toBe(1);
  });

  it("ripristina profilo, ruoli, permessi, sessioni e assegnazioni se il DELETE Auth fallisce", async () => {
    await db.exec(`reset role;create function auth.reject_delete() returns trigger language plpgsql as $$
      begin raise exception 'Synthetic Auth failure';end $$;
      create trigger reject_delete before delete on auth.users for each row execute function auth.reject_delete();set role service_role;`);
    try {
      await expect(remove(admin, user, company, replacement)).rejects.toThrow("Synthetic Auth failure");
      expect(await scalar("select count(*)::int from profiles where id=$1", [user])).toBe(1);
      expect(await scalar("select count(*)::int from user_roles where user_id=$1", [user])).toBe(2);
      for (const table of ["auth.sessions", "staff_permissions", "user_sessions", "team_members", "employees", "salespeople", "subappaltatori"]) {
        expect(await scalar(`select count(*)::int from ${table} where user_id=$1`, [user]), table).toBe(1);
      }
      expect(await scalar("select count(*)::int from user_audit_log")).toBe(0);
    } finally { await db.exec("reset role;drop trigger reject_delete on auth.users;drop function auth.reject_delete();"); }
  });

  it.each(["campo_rapportini", "campo_timbrature"])("conserva l'account se esistono ore in %s", async table => {
    await db.query(`insert into ${table} values($1)`, [user]);
    await expect(remove()).rejects.toThrow("ore lavorate");
    expect(await scalar("select count(*)::int from profiles where id=$1", [user])).toBe(1);
  });

  it.each(["owner", "owner_id"])("non abbandona i file Storage (%s)", async column => {
    await db.query(`insert into storage.objects(${column}) values($1)`, [user]);
    await expect(remove()).rejects.toThrow("file collegati");
    expect(await scalar("select count(*)::int from auth.users where id=$1", [user])).toBe(1);
  });

  it("revoca solo l'accesso secondario senza cancellare identità o azienda principale", async () => {
    await db.query("insert into multi_company_access values($1,$2,'company_staff','active',null)", [user, otherCompany]);
    await db.query("insert into staff_permissions(user_id,company_id) values($1,$2)", [user, otherCompany]);
    expect(await remove(foreign, user, otherCompany)).toMatchObject({ success: true, revoked_access_only: true });
    expect(await scalar("select count(*)::int from auth.users where id=$1", [user])).toBe(1);
    expect(await scalar("select count(*)::int from staff_permissions where user_id=$1", [user])).toBe(1);
    expect(await scalar("select count(*)::int from user_roles where user_id=$1", [user])).toBe(2);
  });

  it("rifiuta un amministratore estraneo anche dal servizio", async () => {
    await expect(remove(foreign)).rejects.toThrow("Solo gli amministratori");
  });
  it("rifiuta la cancellazione di se stessi e la riassegnazione fuori azienda", async () => {
    await expect(remove(admin, admin)).rejects.toThrow("non validi");
    await expect(remove(admin, user, company, foreign)).rejects.toThrow("stessa azienda");
  });
  it("rivalida amministratore sospeso o scaduto dentro la transazione", async () => {
    await db.query("insert into multi_company_access values($1,$2,'company_admin','suspended',null)", [foreign, company]);
    await expect(remove(foreign)).rejects.toThrow("Solo gli amministratori");
    await db.exec("update multi_company_access set status='active',expires_at=now()-interval '1 second'");
    await expect(remove(foreign)).rejects.toThrow("Solo gli amministratori");
  });
  it("non permette di fingere il super admin tramite il parametro della edge", async () => {
    await expect(scalar("select public.elimina_account_azienda($1,$2,$3,null,true)", [company, user, foreign])).rejects.toThrow("Solo gli amministratori");
  });
  it.each(["anon", "authenticated"])("%s non può chiamare né wrapper né funzione privata", async role => {
    await db.exec(`reset role;set role ${role}`);
    for (const schema of ["public", "private"]) {
      await expect(scalar(`select ${schema}.elimina_account_azienda($1,$2,$3,null,false)`, [company, user, admin])).rejects.toThrow("permission denied");
    }
  });
  it("la migrazione è idempotente e conserva gli ACL della guardia esistente", async () => {
    await db.exec("reset role");
    const before = await scalar("select proacl::text from pg_proc where oid='private.commercial_system_writer()'::regprocedure");
    await db.exec(migration);
    expect(await scalar("select proacl::text from pg_proc where oid='private.commercial_system_writer()'::regprocedure")).toBe(before);
  });
});

describe("FK commerciali durante la cancellazione ufficiale Auth", () => {
  it("riproduce il guasto prima del fix e consente poi il SET NULL del servizio Auth", async () => {
    await db.exec(`reset role;create or replace function private.commercial_system_writer() returns boolean language sql stable set search_path='' as $$
      select current_setting('role',true) in('service_role','postgres','supabase_admin') or
      (coalesce(current_setting('role',true),'none') in('none','') and session_user::text in('postgres','supabase_admin')) $$;
      set session authorization supabase_auth_admin;`);
    try {
      await expect(db.query("delete from auth.users where id=$1", [user])).rejects.toThrow("Commercial source scope denied");
    } finally { await db.exec("set session authorization postgres"); await db.exec(migration); }
    await db.exec("set session authorization supabase_auth_admin");
    try { await db.query("delete from auth.users where id=$1", [user]); }
    finally { await db.exec("set session authorization postgres"); }
    expect(await scalar("select call_center_id from marketing_contacts")).toBeNull();
  });
  it("una falsa claim service_role non rende interno un client authenticated", async () => {
    await db.exec(`reset role;create or replace function public.qa_commercial_is_system() returns boolean language sql
      security definer set search_path='' as $$select private.commercial_system_writer()$$;
      set role authenticated;select set_config('request.jwt.claims','{"role":"service_role"}',false);`);
    expect(await scalar("select public.qa_commercial_is_system()")).toBe(false);
  });
});
