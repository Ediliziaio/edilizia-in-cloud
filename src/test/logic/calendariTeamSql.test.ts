// @vitest-environment node
import { expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
it(
  "salva solo nella società consentita, protegge aggiornamenti concorrenti e oscura le fasce",
  async () => {
    const db = new PGlite();
    const sql = readFileSync(
      "supabase/migrations/20291214191000_calendari_gestione_team.sql",
      "utf8",
    );
    const [a, b, user, conn] = [1, 2, 3, 4].map((i) =>
      "00000000-0000-0000-0000-00000000000" + i
    );
    try {
      await db.exec(`
 create schema private;
 create role anon;create role authenticated;create role service_role;
 create function has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$select $1='${a}'::uuid$$;
 create table google_calendar_connections(id uuid,company_id uuid,user_id uuid,status text);
 create table google_calendar_settings(company_id uuid,user_id uuid,connection_id uuid,primary_calendar_id text, conflict_calendar_ids text[],sync_mode text,event_privacy text,import_google_events_to_crm boolean,updated_at timestamptz,unique(company_id,user_id));
 create table user_calendar_preferences(company_id uuid,user_id uuid unique,sync_direction text,sync_enabled boolean,updated_at timestamptz);
 create table google_calendar_busy_slots(company_id uuid,user_id uuid,summary text);
 insert into google_calendar_connections values ('${conn}','${a}','${user}','connected');
 insert into google_calendar_busy_slots values ('${a}','${user}','Titolo'),('${b}','${user}','Altro');`);
      const fix = readFileSync("supabase/migrations/20291214191001_calendari_conflitto_preferenze.sql", "utf8");
      await db.exec(sql.replaceAll("PT409","40001"));
      await db.exec(fix);
      await db.exec(fix);
      expect((await db.query("select prosrc from pg_proc where proname='salva_calendario_team'")).rows[0]).toMatchObject({prosrc:expect.stringContaining("PT409")});
      await db.exec(sql);
      await db.exec(sql);
      const save = (company = a, actor = a, all = false) =>
        db.exec(
          `select salva_calendario_team('${company}','${actor}','${conn}','${user}',null,null,true,'both','primary',array['B'],'busy_only',${all})`,
        );
      await expect(save(b)).rejects.toThrow(/Collegamento/);
      await expect(save(a, b)).rejects.toThrow(/autorizzata/);
      await expect(save(a, a, true)).rejects.toThrow(/non valide/);
      await save();
      await expect(save()).rejects.toMatchObject({code:"PT409"});
      await db.exec(
        `insert into google_calendar_busy_slots values ('${a}','${user}','Nuovo')`,
      );
      expect(
        (await db.query(
          "select summary from google_calendar_busy_slots order by company_id",
        )).rows,
      ).toEqual([{ summary: null }, { summary: null }, { summary: "Altro" }]);
      expect(
        (await db.query(
          "select sync_direction,sync_mode from user_calendar_preferences join google_calendar_settings using(company_id,user_id)",
        )).rows,
      ).toEqual([{ sync_direction: "both", sync_mode: "two_way" }]);
      expect(
        (await db.query(
          "select direction from private.log_preferenze_calendario",
        )).rows,
      ).toHaveLength(1);
    } finally {
      await db.close();
    }
  },
  60000,
);
