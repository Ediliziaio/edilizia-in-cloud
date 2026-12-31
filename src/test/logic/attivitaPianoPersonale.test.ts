/// <reference types="node" />
// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { it, expect } from "vitest";
import { critical } from "@/lib/attivita/taskPlus";

it("mantiene permessi, ordine e durata anche dopo due aggiornamenti della vista", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create schema auth;
    create function auth.uid() returns int language sql as 'select 1';
    create function public.utente_in_ufficio(int,int) returns boolean language sql as 'select $2=3';
    create table tasks(id text, assigned_to int, ufficio_id int,due_date date);
    create view tasks_personali_e_aree with(security_invoker=true) as select t.*,false as area_mia from tasks t;
    create role operatore;
    grant usage on schema auth to operatore;
    grant select on tasks,tasks_personali_e_aree to operatore;
    alter table tasks enable row level security;
    create policy visibili on tasks for select using(id<>'nascosta');
    alter table tasks add column segreto text, add column planned_start date;
    insert into tasks values ('a',1,null,'2026-12-05',null,'2026-12-01'),('b',2,3,'2026-12-06',null,'2026-12-06'),
      ('altra',2,4,null,null,null),('nascosta',1,null,null,null,null);`);
    const sql = readFileSync(
      "supabase/migrations/20300206223000_attivita_inizio_personale.sql",
      "utf8",
    );
    await db.exec(sql);
    await db.exec(sql);
    await db.exec("set role operatore");
    const { rows } = await db.query<{
      id: string;
      planned_start: string;
      due_date: string;
    }>(
      "select id,planned_start::text,due_date::text from tasks_personali_e_aree order by id",
    );
    expect(rows.map((r) => r.id)).toEqual(["a", "b"]);
    expect(critical(rows, [["a", "b"]])?.days).toBe(6);
    expect(
      (await db.query("select * from tasks_personali_e_aree")).fields.map(
        (f) => f.name,
      ),
    ).toEqual([
      "id",
      "assigned_to",
      "ufficio_id",
      "due_date",
      "area_mia",
      "planned_start",
    ]);
  } finally {
    await db.close();
  }
}, 60000);
