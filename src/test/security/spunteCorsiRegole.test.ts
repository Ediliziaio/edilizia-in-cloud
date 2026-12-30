import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/** D09: la tabella delle spunte dei corsi, con le regole della migrazione: ognuno vede e scrive solo le sue. */
const nome = "spunte_corsi_account.sql";
const percorso = `supabase/migrations/20300205090000_${nome}`;
const [azienda, altra] = [1, 2].map((n) => `10000000-0000-4000-8000-00000000000${n}`);
const [io, collega] = [1, 2].map((n) => `20000000-0000-4000-8000-00000000000${n}`);
let db: PGlite;

async function come(utente: string, query: string) {
  await db.exec(`select set_config('prova.utente','${utente}',false); set role authenticated;`);
  try {
    return (await db.query(query)).rows;
  } finally {
    await db.exec("reset role");
  }
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    grant usage on schema auth, public to authenticated;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('prova.utente', true), '')::uuid $$;
    create table auth.users(id uuid primary key);
    create table public.companies(id uuid primary key);
    create function public.user_can_access_company(c uuid) returns boolean language sql stable as $$ select c = '${azienda}'::uuid $$;
    create function public.utente_bloccato() returns boolean language sql stable as $$ select false $$;
    insert into auth.users values ('${io}'), ('${collega}');
    insert into public.companies values ('${azienda}'), ('${altra}');
  `);
  const sql = readFileSync(percorso, "utf8");
  await db.exec(sql);
  await db.exec(sql); // idempotente
}, 60_000);
afterAll(async () => { await db.close(); });

const scrivi = (user: string, company = azienda) =>
  `insert into portal_course_spunte(company_id,user_id,course_id,moduli) values('${company}','${user}','c','{m1}')
   on conflict (company_id,user_id,course_id) do update set moduli = excluded.moduli`;

describe("regole di portal_course_spunte", () => {
  it("scrivo e rileggo le mie, il collega non le vede e non le tocca", async () => {
    await come(io, scrivi(io));
    await come(io, scrivi(io));
    expect(await come(io, "select moduli from portal_course_spunte")).toHaveLength(1);
    expect(await come(collega, "select * from portal_course_spunte")).toHaveLength(0);
    expect(await come(collega, "delete from portal_course_spunte returning 1")).toHaveLength(0);
  });
  it("non si scrive a nome di un altro né in un'azienda non mia", async () => {
    await expect(come(collega, scrivi(io))).rejects.toThrow(/row-level security/);
    await expect(come(io, scrivi(io, altra))).rejects.toThrow(/row-level security/);
  });
});
