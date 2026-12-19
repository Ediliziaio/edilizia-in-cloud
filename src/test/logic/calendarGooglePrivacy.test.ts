// @vitest-environment node
import { expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
it.each([true, false])(
  "colonna privacy preesistente %s · isola le aziende e oscura solo le importazioni anche dopo la disconnessione",
  async (existing) => {
    const db = new PGlite();
    const [a, b, user, g, c, x] = [1, 2, 3, 4, 5, 6].map((i) =>
      "00000000-0000-0000-0000-00000000000" + i
    );
    try {
      await db.exec(`
 create role authenticated;create role anon;
 create table appointments(id uuid primary key,company_id uuid,title text);
 create table google_calendar_settings(company_id uuid,user_id uuid${existing ? ",event_privacy text default 'full'" : ""});
 create table google_calendar_busy_slots(company_id uuid,user_id uuid,summary text);
 create table google_calendar_event_map(company_id uuid,appointment_id uuid,user_id uuid,source text);
 alter table appointments enable row level security;
 create policy company on appointments for select to authenticated using(company_id='${a}');
 grant select on appointments to authenticated;
 insert into appointments values ('${g}','${a}','Visita privata'),('${c}','${a}','Cliente'),('${x}','${b}','Altra azienda');
 insert into google_calendar_settings(company_id,user_id) values ('${a}','${user}'),('${b}','${user}');
 insert into google_calendar_busy_slots values ('${a}','${user}','Visita privata'),('${b}','${user}','Altro');
 insert into google_calendar_event_map values ('${a}','${g}','${user}','google'),('${a}','${c}','${user}','crm');
 `);
      await db.exec(
        readFileSync(
          "supabase/migrations/20291214203000_calendar_google_privacy.sql",
          "utf8",
        ),
      );
      await db.exec(
        `insert into google_calendar_event_map values ('${b}','${x}','${user}','google'); set role authenticated`,
      );
      const titles = async () =>
        (await db.query("select title from appointments order by title")).rows;
      expect(
        (await db.query("select appointment_id from calendar_google_origins"))
          .rows,
      ).toEqual([{ appointment_id: g }]);
      expect(await titles()).toHaveLength(2);
      for (const privacy of ["busy_only", "full", "busy_only"]) {
        await db.exec(
          `reset role;update google_calendar_settings set event_privacy='${privacy}' where company_id='${a}';set role authenticated`,
        );
        expect(await titles()).toHaveLength(privacy === "full" ? 2 : 1);
      }
      expect((await db.query("select * from calendar_google_origins")).rows)
        .toEqual([]);
      await db.exec(
        "reset role;delete from google_calendar_settings;delete from google_calendar_event_map;set role authenticated",
      );
      expect(await titles()).toEqual([{ title: "Cliente" }]);
      await db.exec("reset role");
      expect(
        (await db.query(
          "select summary from google_calendar_busy_slots order by company_id",
        )).rows,
      ).toEqual([{ summary: null }, { summary: "Altro" }]);
      expect(await titles()).toHaveLength(3);
    } finally {
      await db.close();
    }
  },
  30000,
);
