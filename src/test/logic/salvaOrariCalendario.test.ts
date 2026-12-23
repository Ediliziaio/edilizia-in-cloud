/**
 * Gli orari di prenotazione si salvano tutti insieme o per niente (22/12/2026). Gira la funzione VERA della migrazione
 * su PostgreSQL vero, con le regole per azienda ridotte all'osso.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";

const SQL = readFileSync("supabase/migrations/20291231202042_salva_orari_calendario_in_un_colpo.sql", "utf8");
const A = "00000000-0000-0000-0000-00000000000a", B = "00000000-0000-0000-0000-00000000000b", CAL = "00000000-0000-0000-0000-0000000000c1";
let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated;
    create table marketing_calendars (id uuid primary key, company_id uuid not null);
    create table marketing_calendar_availability (
      id uuid primary key default gen_random_uuid(), company_id uuid not null, calendar_id uuid not null references marketing_calendars(id),
      day_of_week integer, start_time time not null, end_time time not null, is_enabled boolean not null default true, specific_date date);
    insert into marketing_calendars values ('${CAL}', '${A}');
    insert into marketing_calendar_availability (company_id, calendar_id, day_of_week, start_time, end_time) values ('${A}', '${CAL}', 1, '09:00', '18:00');
    insert into marketing_calendar_availability (company_id, calendar_id, start_time, end_time, specific_date) values ('${A}', '${CAL}', '10:00', '11:00', '2026-12-24');
    alter table marketing_calendars enable row level security;
    alter table marketing_calendar_availability enable row level security;
    create policy leggi on marketing_calendars for select using (company_id::text = current_setting('prova.azienda', true));
    create policy leggi on marketing_calendar_availability for select using (company_id::text = current_setting('prova.azienda', true));
    create policy scrivi on marketing_calendar_availability for all using (company_id::text = current_setting('prova.azienda', true) and current_setting('prova.scrive', true) = 'si');
    grant select, insert, delete on marketing_calendar_availability to authenticated;
    grant select on marketing_calendars to authenticated;
  `);
  await db.exec(SQL);
}, 60_000);
afterAll(async () => db?.close());
beforeEach(async () => { await db.exec("begin"); });
afterEach(async () => { await db.exec("rollback"); });

const come = (azienda: string, scrive = true) => db.exec(`set local prova.azienda = '${azienda}'; set local prova.scrive = '${scrive ? "si" : "no"}'; set local role authenticated;`);
const viste = async () => (await db.query<{ id: string }>("select id from marketing_calendar_availability where specific_date is null")).rows.map((r) => r.id);
const salva = (inizio: string, v: string[] | null, fine = "18:00") =>
  db.query("select salva_orari_calendario($1, $2, $3::jsonb, $4::uuid[])", [A, CAL, JSON.stringify([1, 2].map((g) => ({ day_of_week: g, start_time: inizio, end_time: fine, is_enabled: true }))), v]);
const codice = async (p: Promise<unknown>) => p.then(() => "nessun errore", (e: { code?: string }) => e.code);

it("sostituisce la settimana e lascia stare le date singole", async () => {
  await come(A);
  await salva("08:30", await viste());
  const r = await db.query<{ start_time: string; specific_date: unknown }>("select start_time::text, specific_date from marketing_calendar_availability order by specific_date nulls first");
  expect(r.rows.map((x) => x.start_time)).toEqual(["08:30:00", "08:30:00", "10:00:00"]);
});

it("chi aveva letto orari superati si ferma con PT409: con 40001 PostgREST ripeterebbe la richiesta senza fine", async () => {
  await come(A);
  const vecchie = await viste();
  await salva("08:30", vecchie);
  expect(await codice(salva("12:00", vecchie))).toBe("PT409");
  expect(SQL).not.toContain("40001");
});

it("senza sapere che cosa c'era (null o vuoto) non si sovrascrive", async () => {
  await come(A);
  expect(await codice(salva("12:00", null))).toBe("PT409");
});

it("orari al contrario, chi legge soltanto, un'altra azienda e gli anonimi sono respinti", async () => {
  const v = await viste();
  const prova = async (prepara: () => Promise<unknown>, chiama: () => Promise<unknown>) => {
    await db.exec("savepoint p"); await prepara(); const c = await codice(chiama()); await db.exec("rollback to p"); return c;
  };
  expect(await prova(() => come(A), () => salva("19:00", v))).toBe("22023");
  expect(await prova(() => come(A, false), () => salva("08:30", v))).toBe("42501");
  expect(await prova(() => come(B), () => salva("08:30", v))).toBe("P0002");
  expect(await prova(() => db.exec("set local role anon"), () => salva("08:30", v))).toBe("42501");
  expect(await viste()).toEqual(v);
});
