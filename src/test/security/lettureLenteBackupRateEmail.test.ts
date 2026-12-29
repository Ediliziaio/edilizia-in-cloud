import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

// 29/12/2026: backup da comprimere, rate di una fattura, contatto con la stessa email. Più veloci, stesse risposte.
const nome = "letture_lente_backup_rate_email.sql";
const pubblicata = readdirSync("supabase/migrations").find((f: string) => f.endsWith(`_${nome}`));
const sql: string = readFileSync(pubblicata ? `supabase/migrations/${pubblicata}` : `supabase/migrations-pending/${nome}`, "utf8");
const vecchia: string = readFileSync("supabase/migrations/20290107120000_backup_da_comprimere.sql", "utf8");
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const A = id(1), B = id(2);

let db: PGlite;
const valori = async (q: string, p: unknown[] = []) => (await db.query<{ v: string }>(q, p)).rows.map((r) => r.v);
const come = async (azienda: string, importi = true) => {
  await db.exec("reset role");
  await db.query("select set_config('t.azienda',$1,false),set_config('t.importi',$2,false)", [azienda, String(importi)]);
  await db.exec("set role authenticated");
};

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema private; create schema storage; grant usage on schema private to authenticated;
    create table storage.objects(name text, bucket_id text, metadata jsonb, created_at timestamptz);
    create function mia() returns uuid language sql stable as $$select nullif(current_setting('t.azienda',true),'')::uuid$$;
    create table order_installments(id uuid primary key, azienda uuid, documento_fiscale_id uuid);
    alter table order_installments enable row level security;
    create policy l on order_installments for select to authenticated using(azienda=mia());
    create view order_installments_visibili with(security_barrier=true,security_invoker=true) as
      select id, case when current_setting('t.importi',true)='true' then documento_fiscale_id end documento_fiscale_id from order_installments;
    create table marketing_contacts(id uuid primary key, company_id uuid, email text, deleted_at timestamptz);
    alter table marketing_contacts enable row level security;
    create policy l on marketing_contacts for select to authenticated using(company_id=mia());
    grant select on order_installments, order_installments_visibili, marketing_contacts to authenticated;`);
  await db.query(`insert into order_installments values($1,$5,$7),($2,$5,$7),($3,$6,$7),($4,$5,null)`, [id(11), id(12), id(13), id(14), A, B, id(90)]);
  await db.query(`insert into marketing_contacts values($1,$6,'Mario.Rossi@Esempio.it',null),($2,$6,'mario.rossi@esempio.it',null),
    ($3,$7,'mario.rossi@esempio.it',null),($4,$6,'mario_rossi@esempio.it',null),($5,$6,'via@esempio.it',now())`, [id(21), id(22), id(23), id(24), id(25), A, B]);
  const u = id(7), g = id(8);
  for (const [n, tipo, peso, ore, cartella] of [
    [`${A}/2026-12-01-backup.json`, "application/json", 100, 9, "company-exports"], [`${B}/2026-12-02-backup.json`, "application/json", 200, 8, "company-exports"],
    [`${A}/2026-12-03/orders/1.json`, "application/json", 300, 7, "company-exports"], [`${A}/2026-12-03-123456789-${g}/orders/2-${u}.json`, "application/json", 50, 6, "company-exports"],
    [`${A}/2026-12-04-backup.json.gz`, "application/gzip", 10, 6, "company-exports"], [`${A}/altro.json`, "application/json", 10, 6, "company-exports"],
    [`${A}/2026-12-05-backup.json`, "application/json", 10, 0, "company-exports"], [`${A}/2026-12-06-backup.json`, "application/json", 40000000, 6, "company-exports"],
    [`${A}/2026-12-07-backup.json`, "application/json", 10, 6, "altra"],
  ] as const) await db.query("insert into storage.objects values($1,$2,$3,now()-make_interval(hours=>$4))", [n, cartella, JSON.stringify({ mimetype: tipo, size: peso }), ore]);
  const corpo = vecchia.match(/create or replace function public\.admin_backup_da_comprimere[\s\S]*?\$(\w*)\$[\s\S]*?\$\1\$;/i)![0];
  // La stessa sostituzione fatta da 20290423122200 sul filtro dei nomi.
  const filtro = "|/[^/]+/\\d+\\.json)";
  expect(corpo).toContain(filtro);
  await db.exec(corpo.split("public.admin_backup_da_comprimere").join("public.backup_vecchia")
    .split(filtro).join("|(-\\d{9}-[0-9a-f-]{36})?/[^/]+/\\d+(-[0-9a-f-]{36})?\\.json)"));
  await db.exec(`begin; ${sql} commit;`);
});
afterAll(async () => { await db?.close(); });

describe("letture lente: backup, rate della fattura, email doppia", () => {
  it("il backup sceglie gli stessi file, nello stesso ordine", async () => {
    await db.exec("reset role");
    for (const [byte, azienda] of [[1, null], [250, null], [1e9, null], [1e9, A], [1e9, B]] as const) {
      const leggi = async (f: string) => (await db.query(`select * from ${f}($1,$2)`, [byte, azienda])).rows;
      expect(await leggi("admin_backup_da_comprimere")).toEqual(await leggi("backup_vecchia"));
    }
    expect((await db.query("select * from admin_backup_da_comprimere(1000000000)")).rows).toHaveLength(4);
  });

  it("le rate della fattura: solo quelle della propria azienda, niente a chi non vede gli importi", async () => {
    await come(A);
    expect((await valori("select rate_della_fattura($1) v", [id(90)])).sort()).toEqual([id(11), id(12)]);
    await come(B);
    expect(await valori("select rate_della_fattura($1) v", [id(90)])).toEqual([id(13)]);
    await come(A, false);
    expect(await valori("select rate_della_fattura($1) v", [id(90)])).toEqual([]);
  });

  it("la stessa email si trova senza guardare maiuscole, mai in un'altra azienda né tra gli eliminati", async () => {
    await come(A);
    const cerca = (azienda: string, email: string | null, escludi: string | null = null) => valori("select contatti_con_email($1,$2,$3) v", [azienda, email, escludi]);
    expect((await cerca(A, "MARIO.rossi@esempio.it")).sort()).toEqual([id(21), id(22)]);
    expect(await cerca(A, "mario.rossi@esempio.it", id(21))).toEqual([id(22)]);
    expect(await cerca(A, "mario_rossi@esempio.it")).toEqual([id(24)]);
    expect(await cerca(A, "via@esempio.it")).toEqual([]);
    expect(await cerca(A, null)).toEqual([]);
    expect(await cerca(B, "mario.rossi@esempio.it")).toEqual([]);
  });

  it("nessuna delle quattro funzioni è aperta agli anonimi", async () => {
    await db.exec("reset role");
    for (const f of ["private.rate_candidate_della_fattura(uuid)", "private.contatti_candidati_per_email(uuid,text)", "public.rate_della_fattura(uuid)", "public.contatti_con_email(uuid,text,uuid)"])
      expect(await valori("select has_function_privilege('anon',$1,'execute')::text v", [f])).toEqual(["false"]);
  });
});
