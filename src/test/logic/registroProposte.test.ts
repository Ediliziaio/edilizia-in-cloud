// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import migrazione from "../../../supabase/migrations/20300131061000_registro_proposte_ricerca.sql?raw";
import { expect, it } from "vitest";

it("cerca UUID e frammenti prima del limite rispettando le policy del lettore", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create table public.action_proposals_audit_log (
        id int, company_id int, proposal_id uuid, event_type text, event_data jsonb,
        user_id uuid, ip_address inet, created_at int
      );
      alter table public.action_proposals_audit_log enable row level security;
      create policy esempio on public.action_proposals_audit_log for select to authenticated using (company_id = 1);
      grant select on public.action_proposals_audit_log to authenticated;
      insert into public.action_proposals_audit_log (id, company_id, proposal_id, created_at)
        select n, 1, '00000000-0000-0000-0000-000000000000', n from generate_series(3, 505) n;
      insert into public.action_proposals_audit_log (id, company_id, proposal_id, created_at) values
        (1, 1, '00000000-0000-0000-0000-0000a1b20000', 1),
        (2, 2, '00000000-0000-0000-0000-0000a1b20000', 2);
    `);
    await expect(db.query("select id from action_proposals_audit_log where proposal_id ilike '%a1b2%'"))
      .rejects.toMatchObject({ code: "42883" });
    await db.exec(migrazione);
    await db.exec("set role authenticated");
    for (const termine of ["%A1b2%", "%00000000-0000-0000-0000-0000a1b20000%"]) {
      const risultato = await db.query("select id from action_proposals_audit_search where proposal_id ilike $1 order by created_at desc limit 500", [termine]);
      expect(risultato.rows).toEqual([{ id: 1 }]);
    }
    await db.exec("reset role; set role anon");
    await expect(db.query("select id from action_proposals_audit_search")).rejects.toMatchObject({ code: "42501" });
  } finally {
    await db.close();
  }
}, 30_000);
