import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { it } from "vitest";

it("Numero WhatsApp italiano conserva isolamento e idempotenza", async () => {
  const db = new PGlite();
  const id = (n: number) =>
    "30000000-0000-4000-a000-" + String(n).padStart(12, "0");
  const [company, contact, queue, other] = [2, 3, 4, 5].map(id);
  try {
    for (const file of [
      "src/test/fixtures/teamCalendarDatabase.sql",
      "supabase/migrations/20290311160000_team_calendars_atomic_booking.sql",
      "src/test/fixtures/commercial-booking-database.sql",
      "src/test/fixtures/commercial-messaging-database.sql",
      "supabase/migrations/20290801123500_commercial_messaging_scope.sql",
    ])
      await db.exec(readFileSync(file, "utf8"));
    await db.exec(
      "alter table marketing_contacts add column if not exists country text",
    );
    await db.query(
      "insert into marketing_contacts(id,company_id,phone,country) values ($1,$2,'3331234567','Italia')",
      [contact, company],
    );
    await db.query(
      "insert into automation_queue values ($1,$2,'contact',$3,null,true)",
      [queue, company, contact],
    );
    async function check(
      expected: boolean,
      to = "393331234567",
      who: string | null = contact,
      tenant = company,
      actor: string | null = null,
      channel = "whatsapp",
    ) {
      const { rows } = await db.query<{ result: { allowed: boolean } }>(
        "select commercial_message_send_context($1,$2,$3,null,$4,$5,$6) as result",
        [tenant, channel, queue, who, to, actor],
      );
      assert.equal(rows[0].result.allowed, expected);
    }
    await check(false);
    const patch = readFileSync(
      "supabase/migrations/20291224181100_automazioni_whatsapp_mobile_italiano.sql",
      "utf8",
    );
    await db.exec(patch);
    await db.exec(patch);
    await check(true);
    await check(false, "393331234568");
    await check(false, undefined, other);
    await check(false, undefined, null);
    await check(false, undefined, contact, other);
    await check(false, undefined, contact, company, other);
    await check(false, undefined, contact, company, null, "sms");
    await db.exec("update marketing_contacts set country=null");
    await check(false);
    await db.exec(
      "update marketing_contacts set country='IT',telefono_normalized='+393330000000'",
    );
    await check(false);
    await db.exec("update marketing_contacts set telefono_normalized=null");
    await db.query(
      "insert into marketing_contacts(id,company_id,phone) values ($1,$2,'+393331234567')",
      [other, company],
    );
    await check(false);
    await db.query("delete from marketing_contacts where id=$1", [other]);
    await check(true);
    await db.exec("update automation_queue set allowed=false");
    await check(false);
  } finally {
    await db.close();
  }
}, 60000);

it("Risposta email dal calendario conserva isolamento e idempotenza", async () => {
  const db = new PGlite();
  const [company, contact, pipeline, opportunity, calendar, other] = [
    1, 2, 3, 4, 5, 6,
  ].map((n) => "20000000-0000-4000-a000-" + String(n).padStart(12, "0"));
  try {
    for (const file of [
      "src/test/fixtures/commercial-integration-database.sql",
      "supabase/migrations/20290311160000_team_calendars_atomic_booking.sql",
      "supabase/migrations/20290801123100_commercial_resource_access.sql",
      "supabase/migrations/20290801123200_commercial_booking_configuration.sql",
      "supabase/migrations/20290801123300_commercial_workflow_isolation.sql",
      "supabase/migrations/20290801123400_commercial_reporting_integrity.sql",
      "supabase/migrations/20290801123500_commercial_messaging_scope.sql",
      "supabase/migrations/20290801123700_commercial_conversion_scope.sql",
      "supabase/migrations/20290801124000_commercial_scope_riga_appena_creata.sql",
    ])
      await db.exec(readFileSync(file, "utf8"));
    const q = (sql: string, args?: string[]) =>
      db.query<{ id: string }>(sql, args);
    await q("insert into companies(id) values($1)", [company]);
    await q(
      "insert into marketing_pipelines(id,company_id) values($1,$2),($3,$2)",
      [pipeline, company, other],
    );
    await q(
      "insert into marketing_calendars(id,company_id) values($1,$2),($3,$2)",
      [calendar, company, other],
    );
    await q(
      "insert into marketing_contacts(id,company_id) values($1,$2),($3,$2)",
      [contact, company, other],
    );
    await q(
      "insert into marketing_opportunities(id,company_id,contact_id,pipeline_id) values($1,$2,$3,$4)",
      [opportunity, company, contact, pipeline],
    );
    await q(
      "insert into appointments(company_id,calendar_id,contact_id,opportunity_id) values($1,$2,$3,$4)",
      [company, calendar, contact, opportunity],
    );
    const check = (c = company, p = pipeline, a = calendar, t = contact) =>
      q("select commercial_reply_route($1,$2,$3) as id", [
        c,
        t,
        JSON.stringify({
          pipeline_id: p,
          calendar_id: a,
          opportunity_id: opportunity,
        }),
      ]);
    await assert.rejects(check(), /Reply pipeline mismatch/);
    const patch = readFileSync(
      "supabase/migrations/20291224181000_automazioni_risposta_calendario_pubblico.sql",
      "utf8",
    );
    await db.exec(patch);
    await db.exec(patch);
    const first = (await check()).rows[0].id;
    assert.ok(first);
    assert.equal((await check()).rows[0].id, first);
    await assert.rejects(check(other));
    await assert.rejects(check(company, other));
    await assert.rejects(check(company, pipeline, other));
    await assert.rejects(check(company, pipeline, calendar, other));
    await q("delete from appointments");
    await assert.rejects(check(), /Reply pipeline mismatch/);
  } finally {
    await db.close();
  }
}, 60000);
