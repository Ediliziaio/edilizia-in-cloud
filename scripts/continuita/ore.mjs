import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const db = new PGlite();
const read = (f) => readFileSync(f, "utf8");
const migration = (name) => read("supabase/migrations/" + name + ".sql");
const original = migration("20300130100600_marginalita_ore_rate_una_volta");
const offices = migration(
  "20300131170100_letture_ufficio_veloci_con_aree_riservate",
);
const fix =
  read("scripts/continuita/prerequisito-ore.sql") +
  migration("20300131218000_ore_commesse_con_calendario_di_prenotazione");
function part(text, start, end) {
  const a = text.indexOf(start),
    b = text.indexOf(end, a);
  assert(a >= 0 && b > a);
  return text.slice(a, b);
}
const id = (n) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const A = id(1),
  B = id(2);
const list = [
  ...Array.from({ length: 193 }, (_, i) => id(100 + i)),
  id(300),
  id(301),
  id(100),
];
const one = async (sql, params = []) =>
  (await db.query(sql, params)).rows[0].result;
try {
  await db.exec(read("scripts/continuita/fixture.sql"));
  await db.exec(
    read("src/test/security/fixtures/controlloCommerciale20261229.sql"),
  );
  await db.exec(
    migration("20300131217000_aree_riservate_amministratore_veloce"),
  );
  await db.exec(`
 CREATE TYPE app_role AS ENUM ('super_admin');
 CREATE FUNCTION auth.role() returns text language sql stable set search_path=public as $$select 'authenticated'::text$$;
 CREATE FUNCTION get_my_company_id() returns uuid language sql stable set search_path=public as $$select company_id from profiles where id=auth.uid()$$;
 CREATE FUNCTION get_effective_company_id() returns uuid language sql stable set search_path=public as $$select get_my_company_id()$$;
 CREATE FUNCTION get_user_company_id(uuid) returns uuid language sql stable set search_path=public as $$select company_id from profiles where id=$1$$;
 CREATE FUNCTION has_role(uuid,app_role) returns boolean language sql stable set search_path=public as $$select exists(select from user_roles where user_id=$1 and role=$2::text)$$;
 CREATE FUNCTION utente_bloccato() returns boolean language sql stable set search_path=public as $$select is_blocked from profiles where id=auth.uid()$$;
 CREATE FUNCTION utente_e_cliente_esterno() returns boolean language sql stable set search_path=public as $$select role='customer' from user_roles where user_id=auth.uid()$$;
 CREATE FUNCTION utente_senza_costi_ufficio() returns boolean language sql stable set search_path=public as $$select role='employee' from user_roles where user_id=auth.uid()$$;
 CREATE FUNCTION has_permission(uuid,text) returns boolean language sql stable set search_path=public as $$select role in ('company_staff','company_admin') from user_roles where user_id=$1$$;
 CREATE FUNCTION can_see_order(uuid,uuid,uuid) returns boolean language sql stable set search_path=public as $$select auth.uid() <> '${id(13)}'$$;
 CREATE FUNCTION private.office_diritti_commessa_visibile(uuid) returns jsonb language sql stable set search_path=public as $$select jsonb_build_object('personal',has_permission(auth.uid(),'can_view_orders'))$$;
 INSERT INTO companies(id) values ('${A}'),('${B}');
 INSERT INTO marketing_calendars VALUES ('${id(90)}','${A}','{"attivo":true}',null);
 CREATE TABLE order_employees(id serial,order_id uuid,hours_worked numeric,notes text);
 INSERT INTO orders(id,company_id) SELECT ('00000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,case when i<300 then '${A}'::uuid else '${B}'::uuid end FROM generate_series(100,301) i where i<293 or i>=300;
 INSERT INTO order_employees(order_id,hours_worked) select id,h from orders cross join unnest(array[1.25,2.50,null]::numeric[]) h where id<>'${id(301)}';
 CREATE VIEW orders_visibili AS SELECT * FROM orders WHERE company_id=get_my_company_id() and not utente_bloccato() and has_permission(auth.uid(),'can_view_orders') and (can_see_order(null,null,null) or id='${id(100)}');
 CREATE VIEW order_employees_visibili AS SELECT e.* FROM order_employees e join orders_visibili o on o.id=e.order_id where commercial_ancestor_access(null,to_jsonb(e));
 `);
  for (const [n, co, role, blocked] of [
    [11, A, "company_admin", false],
    [12, B, "company_admin", false],
    [13, A, "company_staff", false],
    [14, A, "employee", false],
    [15, A, "customer", false],
    [16, A, "company_admin", true],
    [17, A, "company_staff", false],
    [18, B, "employee", false],
    [19, B, "customer", false],
    [20, B, "company_staff", false],
  ]) {
    await db.query("insert into profiles values($1,$2,$3)", [
      id(n),
      co,
      blocked,
    ]);
    await db.query("insert into user_roles values($1,$2)", [id(n), role]);
  }
  await db.exec(
    part(
      original,
      "create or replace function private.azienda_commesse_tutte_visibili",
      "-- 3.",
    ),
  );
  // Uno schema parziale deve fermare il collaudo prima di toccare le RPC.
  await db.exec("BEGIN");
  try {
    await assert.rejects(db.exec(fix), /20300131170100/);
  } finally {
    await db.exec("ROLLBACK");
  }
  await db.exec(
    part(
      offices,
      "CREATE OR REPLACE FUNCTION private.commercial_commesse_tutte_visibili",
      "REVOKE ALL",
    ),
  );
  await db.exec(
    part(
      original,
      "create or replace function private.ore_commesse_unite",
      "revoke all on function private.rate_incassate_unite",
    ),
  );
  const base = new Map();
  for (const pass of ["prima", "dopo", "ripetuta", "ritorno"]) {
    const patched = pass === "dopo" || pass === "ripetuta";
    if (patched) await db.exec("BEGIN;" + fix + "\nCOMMIT;");
    if (pass === "ritorno")
      await db.exec(
        part(
          original,
          "create or replace function private.ore_commesse_unite",
          "revoke all on function private.rate_incassate_unite",
        ),
      );
    for (const [n, co, expected] of [
      [11, A, 193],
      [12, B, 1],
      [13, A, 1],
      [14, A, 0],
      [15, A, 0],
      [16, A, 0],
      [17, A, 193],
      [18, B, 0],
      [19, B, 0],
      [20, B, 1],
      [11, B, 0],
      [12, A, 0],
    ]) {
      await db.query("select set_config('prova.utente',$1,false)", [id(n)]);
      const fast = await one(
        "select private." +
          (patched
            ? "ore_commesse_strada_unita"
            : "azienda_commesse_senza_eccezioni") +
          "($1) result",
        [co],
      );
      const start = performance.now();
      const values = await one(
        "select public.ore_commesse($1,$2::uuid[]) result",
        [co, list],
      );
      const elapsed = Math.round(performance.now() - start);
      const key = n + "-" + (co === A ? "A" : "B");
      console.log(pass, key, fast, Object.keys(values).length, elapsed);
      assert.equal(Object.keys(values).length, expected);
      for (const [k, v] of Object.entries(values)) {
        assert.equal(v, 3.75);
        assert.equal(k === id(300), co === B);
      }
      if (pass === "prima") base.set(key, values);
      else assert.deepEqual(values, base.get(key));
      if (key === "11-A") assert.equal(fast, patched);
      if (n === 13 || n === 16) assert.equal(fast, false);
    }
  }
} catch (e) {
  console.error(e.message, e.where?.slice(0, 300));
  process.exitCode = 1;
} finally {
  await db.close();
}
