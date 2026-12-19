// @vitest-environment node
import { expect, it, vi } from "vitest";
import { screenAddresses } from "../../../supabase/functions/send-email-campaign/audience";
import { stillEligible } from "../../../supabase/functions/send-email-campaign/policy";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

it("isola i filtri personali e collega clic e opportunità una sola volta entro 30 giorni", async () => {
  const db = new PGlite();
  const id = (n: number) => "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
  const [a,b,user,other,contact,campaign,log] = [1,2,3,4,5,6,7].map(id);
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      grant usage on schema auth to authenticated;
      create table auth.users(id uuid primary key);
      create table companies(id uuid primary key);
      insert into auth.users values ('${user}'), ('${other}');
      insert into companies values ('${a}'), ('${b}');
      create function auth.uid() returns uuid language sql stable as $$ select current_setting('app.uid')::uuid $$;
      create function public.get_user_company_id(uuid) returns uuid language sql stable as $$ select '${a}'::uuid $$;
      create table email_campaigns(id uuid, company_id uuid, name text);
      create table email_logs(id uuid, company_id uuid, campaign_id uuid, contact_id uuid, status text,
        clicked_at timestamptz, event_timestamp timestamptz, delivered_at timestamptz, opened_at timestamptz,
        bounced_at timestamptz, complaint_at timestamptz, unsubscribed_at timestamptz);
      create table marketing_opportunities(id uuid, company_id uuid, contact_id uuid, created_at timestamptz,
        status text, value numeric, deleted_at timestamptz);
      grant select on email_campaigns,email_logs,marketing_opportunities to authenticated;
      insert into email_campaigns values ('${campaign}','${a}','Promo');
      insert into email_logs(id,company_id,campaign_id,contact_id,status,clicked_at)
        select gen_random_uuid(),'${a}','${campaign}','${contact}','clicked','2026-01-01' from generate_series(1,2);
      update email_logs set id='${log}' where ctid=(select ctid from email_logs limit 1);
      insert into marketing_opportunities values
        (gen_random_uuid(),'${a}','${contact}','2026-01-02','won',400,null),
        (gen_random_uuid(),'${a}','${contact}','2026-01-30','open',600,null),
        (gen_random_uuid(),'${a}','${contact}','2026-01-31','won',500,null),
        (gen_random_uuid(),'${b}','${contact}','2026-01-02','won',800,null),
        (gen_random_uuid(),'${a}','${contact}','2025-12-30','won',100,null),
        (gen_random_uuid(),'${a}','${contact}','2026-01-03','won',200,now());
    `);
    await db.exec(readFileSync("supabase/migrations/20291214100000_email_segments_results.sql", "utf8"));
    await db.exec(`set role authenticated; set app.uid = '${user}'`);
    const save = (company: string) => db.query("insert into email_saved_segments(company_id,name,filters) values ($1,'Lead',$2)", [company, JSON.stringify({groups:[["A","B"]]})]);
    await save(a);
    await expect(save(b)).rejects.toThrow();
    expect((await db.query("select * from email_saved_segments")).rows).toHaveLength(1);
    await db.exec(`set app.uid = '${other}'`);
    expect((await db.query("delete from email_saved_segments returning id")).rows).toHaveLength(0);
    expect((await db.query("select * from email_saved_segments")).rows).toHaveLength(0);
    expect((await db.query("select email_click_outcomes($1,$2) as report", [a,campaign])).rows)
      .toEqual([{ report: { total: 2, won: 1, value: 400 } }]);
    const history = await db.query("select * from email_contact_history($1,$2,$3)", [a,campaign,log]);
    expect(history.rows).toHaveLength(2);
    expect(history.rows[0]).toMatchObject({ contact_id: contact, campaign_name: "Promo", kind: "clicked" });
    expect((await db.query("select * from email_contact_history($1,$2,$3)", [b,campaign,log])).rows).toHaveLength(0);
  } finally { await db.close(); }
}, 90000);

it("ricontrolla revoche, email cambiate e blocchi prima del fornitore simulato", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create table contacts(id text primary key, email text, opted_in boolean default true);
      insert into contacts(id,email) values
        ('1',' Cliente@example.test '),('2','cliente@example.test'),('3','revoca@example.test'),
        ('4','errata'),('5','blocco@example.test'),('6','vecchia@example.test');
    `);
    const optedIn = async () => (await db.query<{ id: string; email: string }>(
      "select id,email from contacts where opted_in order by id"
    )).rows;
    const preview = screenAddresses(await optedIn());
    expect(preview).toMatchObject({ invalid: 1, duplicates: 1 });
    expect(preview.unique).toHaveLength(4);
    await db.exec("update contacts set opted_in=false where id='3'; update contacts set email='nuova@example.test' where id='6'");
    const send = vi.fn(async (_email: string) => ({ status: "accepted" }));
    const remaining = stillEligible(preview.unique, await optedIn(), new Map([["blocco@example.test", true]]));
    for (const contact of remaining) await send(contact.email);
    expect(send.mock.calls).toEqual([["cliente@example.test"]]);
  } finally { await db.close(); }
}, 90000);
