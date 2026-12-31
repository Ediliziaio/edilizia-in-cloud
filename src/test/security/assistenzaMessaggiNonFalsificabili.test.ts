// @vitest-environment node
/** S-01: l'azienda legge la conversazione con l'assistenza e vi aggiunge messaggi a proprio nome, basta. */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

const MIGRAZIONE = "supabase/migrations/20300206214000_assistenza_messaggi_non_falsificabili.sql";
const AZIENDA = "10000000-0000-4000-a000-000000000001", ALTRA = "10000000-0000-4000-a000-000000000002";
const TITOLARE = "20000000-0000-4000-a000-000000000001", TEAM = "20000000-0000-4000-a000-000000000002";
let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  // Tabella e regole com'erano in produzione il 31/12/2026.
  await db.exec(`
    create role authenticated; create schema auth;
    create type public.app_role as enum ('company_admin','super_admin');
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('app.uid',true),'')::uuid$$;
    grant usage on schema auth to authenticated;
    create function public.has_role(u uuid, r public.app_role) returns boolean language sql stable as
      $$select case r when 'super_admin' then u='${TEAM}' else u='${TITOLARE}' end$$;
    create function public.get_user_company_id(u uuid) returns uuid language sql stable as
      $$select case when u='${TITOLARE}' then '${AZIENDA}'::uuid end$$;
    create table public.support_messages(id uuid primary key default gen_random_uuid(), company_id uuid not null,
      sender_id uuid not null, sender_role text not null default 'company', message text not null, created_at timestamptz not null default now());
    alter table public.support_messages enable row level security;
    grant select,insert,update,delete on public.support_messages to authenticated;
    create policy "Company admins can manage their support messages" on public.support_messages
      using (has_role((select auth.uid()),'company_admin') and company_id=get_user_company_id((select auth.uid())));
    create policy "Super admins can manage all support messages" on public.support_messages using (has_role((select auth.uid()),'super_admin'));
  `);
}, 120_000);
afterAll(async () => { await db?.close(); });

async function come(utente: string) { await db.exec(`select set_config('app.uid','${utente}',false); set role authenticated;`); }
beforeEach(async () => {
  await db.exec(`reset role; truncate public.support_messages;
    insert into public.support_messages(company_id,sender_id,sender_role,message) values ('${AZIENDA}','${TEAM}','super_admin','Risposta del team'),('${ALTRA}','${TEAM}','super_admin','Altra azienda');`);
  await come(TITOLARE);
});
const scrivi = (p: { azienda?: string; mittente?: string; ruolo?: string; quando?: string } = {}) => db.query<{ id: string }>(
  "insert into public.support_messages(company_id,sender_id,sender_role,message,created_at) values ($1,$2,$3,'Ciao',coalesce($4::timestamptz,now())) returning id",
  [p.azienda ?? AZIENDA, p.mittente ?? TITOLARE, p.ruolo ?? "company", p.quando ?? null]);

it("prima della correzione il titolare poteva firmare come il team e cancellarne le risposte", async () => {
  expect((await scrivi({ mittente: TEAM, ruolo: "super_admin" })).rows).toHaveLength(1);
  expect((await db.query("delete from public.support_messages returning id")).rows).toHaveLength(2);
});

it("applicata due volte non dà errore (idempotente)", async () => {
  await db.exec("reset role");
  const sql = readFileSync(MIGRAZIONE, "utf8");
  for (let i = 0; i < 2; i++) await db.exec(`begin; ${sql} commit;`);
});

it("il messaggio normale passa, con la RETURNING che usa il client", async () => {
  expect((await scrivi()).rows).toHaveLength(1);
  expect((await db.query("select id from public.support_messages")).rows).toHaveLength(2);
});

it.each([
  ["ruolo del team", { ruolo: "super_admin" }], ["mittente altrui", { mittente: TEAM }],
  ["altra azienda", { azienda: ALTRA }], ["data nel passato", { quando: "2026-01-01" }],
])("rifiuta: %s", async (_n, p) => {
  await expect(scrivi(p)).rejects.toThrow(/row-level security/);
});

it("non modifica e non cancella niente, nemmeno i propri messaggi", async () => {
  await scrivi();
  expect((await db.query("update public.support_messages set message='x' returning id")).rows).toHaveLength(0);
  expect((await db.query("delete from public.support_messages returning id")).rows).toHaveLength(0);
});

it("il team di piattaforma continua a rispondere e a gestire", async () => {
  await come(TEAM);
  expect((await scrivi({ mittente: TEAM, ruolo: "super_admin" })).rows).toHaveLength(1);
  expect((await db.query("update public.support_messages set message='corretto' returning id")).rows).toHaveLength(3);
});
