import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";

/** Le funzioni vere della produzione, prima e dopo la strada breve dell'amministratore, sulle stesse righe. */
const FUNZIONI = readFileSync("src/test/security/fixtures/controlloCommerciale20261229.sql", "utf8");
const MIGRAZIONE = readFileSync("supabase/migrations/20300131217000_aree_riservate_amministratore_veloce.sql", "utf8");
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const A = id(1), B = id(2), ADMIN = id(11), STAFF = id(12), ESTRANEO = id(13), SUPER = id(14), BLOCCATO = id(15);
const CAL = id(21), CAL_B = id(22);
let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema private;
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('prova.utente',true),'')::uuid$$;
    create table companies(id uuid primary key, subscription_plan_id uuid);
    create table profiles(id uuid primary key, company_id uuid, is_blocked boolean);
    create table user_roles(user_id uuid, role text);
    create table multi_company_access(user_id uuid, company_id uuid, status text, access_role text, expires_at timestamptz);
    create table marketing_calendars(id uuid primary key, company_id uuid, booking_settings jsonb, booking_pipeline_id uuid);
    create table marketing_pipelines(id uuid primary key, company_id uuid);
    create table commercial_resource_policies(company_id uuid, resource_type text, resource_id uuid, mode text);
    create table commercial_resource_grants(company_id uuid, resource_type text, resource_id uuid, effect text, actions text[], subject_type text, subject_id uuid);
    create table staff_permissions(user_id uuid, company_id uuid, pipeline_visibili uuid[], only_assigned boolean, permessi_dettagliati boolean, sola_lettura boolean);
    create table teams(id uuid, company_id uuid, leader_id uuid);
    create table team_members(team_id uuid, company_id uuid, user_id uuid);
    create table company_feature_overrides(company_id uuid, feature_key text, is_enabled boolean, expires_at timestamptz);
    create table plan_feature_defaults(plan_id uuid, feature_key text, is_enabled boolean);
    create table platform_feature_flags(key text, plans_included text[], default_value boolean);
    create table subscription_plans(id uuid, slug text);
    create table marketing_contacts(id uuid primary key, company_id uuid, deleted_at timestamptz);
    create table marketing_opportunities(id uuid primary key, company_id uuid, contact_id uuid, pipeline_id uuid, deleted_at timestamptz, assigned_to uuid, call_center_id uuid, follower_id uuid);
    create table quotes(id uuid primary key, company_id uuid, contact_id uuid, opportunity_id uuid, deleted_at timestamptz);
    create table orders(id uuid primary key, company_id uuid, opportunity_id uuid, quote_id uuid, deleted_at timestamptz);
    create table invoices(id uuid primary key, company_id uuid, order_id uuid, quote_id uuid, deleted_at timestamptz);
    create table appointments(id uuid primary key, company_id uuid, calendar_id uuid, contact_id uuid, opportunity_id uuid, order_id uuid);
    create table surveys(id uuid primary key, company_id uuid, appointment_id uuid, contact_id uuid, opportunity_id uuid, order_id uuid);
    create table tasks(id uuid primary key, company_id uuid, contact_id uuid, opportunity_id uuid, order_id uuid);
    create function has_permission_for_company(uuid,text,uuid) returns boolean language sql stable as $$select true$$;
    create function can_accountant_access_company(uuid,text) returns boolean language sql stable as $$select false$$;
    create function user_can_write_accountant_company(uuid) returns boolean language sql stable as $$select false$$;
  `);
  await db.exec(FUNZIONI);
  // Il controllo di prima resta accanto, con un altro nome, per il confronto.
  await db.exec(`do $$ begin execute replace(pg_get_functiondef('public.commercial_ancestor_access(uuid,jsonb,text)'::regprocedure),
    'public.commercial_ancestor_access','public.prima'); end $$;`);
  await db.exec(`
    insert into companies(id) values ('${A}'),('${B}');
    insert into profiles values ('${ADMIN}','${A}',false),('${STAFF}','${A}',false),('${ESTRANEO}','${B}',false),('${SUPER}',null,false),('${BLOCCATO}','${A}',true);
    insert into user_roles values ('${ADMIN}','company_admin'),('${STAFF}','employee'),('${ESTRANEO}','company_admin'),('${SUPER}','super_admin'),('${BLOCCATO}','company_admin');
    insert into marketing_calendars values ('${CAL}','${A}','{"attivo":true}',null),('${CAL_B}','${B}',null,null);
    insert into marketing_contacts values ('${id(31)}','${A}',null),('${id(32)}','${A}',now()),('${id(33)}','${B}',null);
    insert into marketing_opportunities(id,company_id,contact_id) values ('${id(41)}','${A}','${id(31)}'),('${id(42)}','${B}','${id(33)}');
    insert into marketing_opportunities(id,company_id,deleted_at) values ('${id(43)}','${A}',now());
    insert into quotes(id,company_id,contact_id,opportunity_id) values ('${id(51)}','${A}','${id(31)}','${id(41)}'),('${id(52)}','${B}',null,null);
    insert into orders(id,company_id,opportunity_id,quote_id) values ('${id(61)}','${A}',null,null),('${id(62)}','${A}','${id(41)}','${id(51)}'),('${id(63)}','${B}',null,null);
    insert into invoices(id,company_id,order_id) values ('${id(71)}','${A}','${id(62)}'),('${id(72)}','${B}',null);
    insert into appointments(id,company_id,calendar_id,contact_id) values ('${id(81)}','${A}','${CAL}','${id(31)}'),('${id(82)}','${A}',null,null),('${id(83)}','${B}',null,null);
    insert into surveys(id,company_id,appointment_id) values ('${id(91)}','${A}','${id(81)}'),('${id(92)}','${B}',null);
    insert into tasks(id,company_id,order_id) values ('${id(101)}','${A}','${id(62)}'),('${id(102)}','${B}',null);
  `);
  await db.exec(MIGRAZIONE);
  await db.exec(MIGRAZIONE); // due volte: la seconda non deve cambiare niente
}, 120_000);
afterAll(async () => { await db?.close(); });

// Ogni collegamento diretto: assente, giusto, di un'altra azienda, inesistente, eliminato.
const VALORI: Record<string, (string | null)[]> = {
  order_id: [null, id(61), id(62), id(63), id(999)],
  invoice_id: [null, id(71), id(72), id(999)],
  quote_id: [null, id(51), id(52), id(999)],
  opportunity_id: [null, id(41), id(42), id(43), id(999)],
  appointment_id: [null, id(81), id(82), id(83), id(999)],
  task_id: [null, id(101), id(102), id(999)],
  survey_id: [null, id(91), id(92), id(999)],
  contact_id: [null, id(31), id(32), id(33), id(999)],
  calendar_id: [null, CAL, CAL_B, id(999)],
};
const righe: Record<string, unknown>[] = [];
const campi = Object.keys(VALORI);
for (const x of campi) for (const vx of VALORI[x]) for (const y of campi) for (const vy of VALORI[y]) {
  if (y >= x) righe.push({ company_id: A, [x]: vx, [y]: vy });
}
righe.push(
  { company_id: A, commercial_unresolved: true }, { company_id: B, order_id: id(63) }, { company_id: null, order_id: id(61) }, {},
  { company_id: A, metadata: { appointment_id: id(83) } }, { company_id: A, metadata: { _commercial_scope: { calendar_id: CAL_B } } },
  { company_id: A, entity_type: "appointment", entity_id: id(83) }, { company_id: A, pipeline_id: id(999) },
);

async function confronta(utente: string, azienda: string | null, azione: string | null) {
  return db.transaction(async (tx) => {
    await tx.query("select set_config('prova.utente',$1,true)", [utente]);
    const r = await tx.query<{ r: unknown; prima: boolean | null; dopo: boolean | null }>(
      `select r, public.prima($1::uuid,r,$2) prima, public.commercial_ancestor_access($1::uuid,r,$2) dopo from jsonb_array_elements($3::jsonb) r`,
      [azienda, azione, JSON.stringify(righe)]);
    return r.rows;
  });
}

describe("aree riservate: strada breve dell'amministratore", () => {
  it.each([
    ["amministratore", ADMIN], ["dipendente", STAFF], ["altra azienda", ESTRANEO], ["super admin", SUPER], ["bloccato", BLOCCATO], ["nessuno", ""],
  ])("%s: vede e scrive le stesse righe di prima", async (_nome, utente) => {
    for (const [azienda, azione] of [[A, "view"], [A, "edit"], [A, "create"], [A, "azione_inventata"], [B, "view"], [null, "view"]] as const) {
      const diverse = (await confronta(utente, azienda, azione)).filter((x) => x.prima !== x.dopo);
      expect(diverse, `${azienda} ${azione}`).toEqual([]);
    }
  }, 120_000);

  it("il confronto prova qualcosa: ci sono righe ammesse e righe vietate", async () => {
    const admin = await confronta(ADMIN, A, "view");
    expect(admin.filter((x) => x.dopo).length).toBeGreaterThan(50);
    expect(admin.filter((x) => !x.dopo).length).toBeGreaterThan(50);
    const staff = await confronta(STAFF, A, "view");
    expect(staff.find((x) => (x.r as { appointment_id?: string }).appointment_id === id(81))?.dopo).toBe(false);
  }, 60_000);

  it("un documento di un'altra azienda resta vietato anche all'amministratore", async () => {
    const r = await confronta(ADMIN, A, "create");
    for (const [campo, altrui] of [["order_id", id(63)], ["quote_id", id(52)], ["invoice_id", id(72)], ["contact_id", id(33)], ["calendar_id", CAL_B]]) {
      expect(r.filter((x) => (x.r as Record<string, unknown>)[campo] === altrui).every((x) => x.dopo === false), campo).toBe(true);
    }
  }, 60_000);

  it("le funzioni nuove non si chiamano dal browser", async () => {
    const r = await db.query<{ n: number }>(`select count(*)::int n from pg_proc p where p.proname in ('commercial_admin_nota','commercial_riga_semplice_in_ordine')
      and (has_function_privilege('authenticated',p.oid,'execute') or has_function_privilege('anon',p.oid,'execute'))`);
    expect(r.rows[0].n).toBe(0);
  });

  it("la ricostruzione del database (CI) riconosce il corpo che c'è adesso", async () => {
    const r = await db.query<{ m: string }>("select md5(prosrc) m from pg_proc where oid='public.commercial_ancestor_access(uuid,jsonb,text)'::regprocedure");
    expect(readFileSync("scripts/fixtures/commesse-figlie-catena-verificata.sql", "utf8")).toContain(`'${r.rows[0].m}'`);
  });

  it("è molto più veloce del controllo completo", async () => {
    const tempo = async (f: string) => db.transaction(async (tx) => {
      await tx.query("select set_config('prova.utente',$1,true)", [ADMIN]);
      const t = performance.now();
      await tx.query(`select count(*) from generate_series(1,1500) where public.${f}($1::uuid,$2::jsonb,'view')`,
        [A, JSON.stringify({ company_id: A, order_id: id(62), invoice_id: id(71) })]);
      return performance.now() - t;
    });
    const prima = await tempo("prima"), dopo = await tempo("commercial_ancestor_access");
    console.info(`1500 righe: prima ${Math.round(prima)} ms, dopo ${Math.round(dopo)} ms`);
    expect(dopo).toBeLessThan(prima / 3);
  }, 60_000);
});
