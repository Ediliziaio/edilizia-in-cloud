import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { authorizationEmailNativeDatabase } from "../fixtures/authorizationEmailTestDatabase";
import {
  authorizationMarketingEmailDatabase,
  MARKETING_CAMPAIGN as C,
} from "../fixtures/authorizationMarketingEmailDatabase";
import {
  AUTH_ADMIN as ADMIN,
  AUTH_COMPANY_A as A,
  AUTH_COMPANY_B as B,
  AUTH_STAFF as U,
} from "../fixtures/authorizationDatabase";
let db: PGlite;
const query = (sql: string, args: unknown[] = []) =>
  db.query<Record<string, unknown>>(sql, args);
const val = async (sql: string, args: unknown[] = []) =>
  Object.values((await query(sql, args)).rows[0])[0];
const as = async (user = U) => {
  await db.exec("RESET ROLE");
  await query("SELECT set_config('request.jwt.claim.sub',$1,true)", [user]);
  await db.exec("SET LOCAL ROLE authenticated");
};
const run = (fn: () => Promise<void>) => async () => {
  await db.exec("RESET ROLE;BEGIN");
  try {
    await fn();
  } finally {
    await db.exec("ROLLBACK;RESET ROLE");
  }
};
async function rule(action: string, decision = "allow") {
  await as(ADMIN);
  const rev = await val(
    "SELECT action_permissions_revision FROM public.staff_permissions WHERE user_id=$1 AND company_id=$2",
    [U, A],
  );
  await query(
    "SELECT public.authorization_save_user($1,$2,$3,'{}',$4::jsonb)",
    [A, U, rev, JSON.stringify({ [action]: { decision, scope: "company" } })],
  );
  await as();
}
beforeAll(async () => {
  db = await authorizationMarketingEmailDatabase({ database: await authorizationEmailNativeDatabase() });
}, 30000);
afterAll(async () => {
  await db?.close();
});
describe("marketing actions preserve tenant/native source boundaries", () => {
  it(
    "no override preserves the native campaign SELECT denial and empty fast context",
    run(async () => {
      await as();
      expect(
        await val("SELECT public.authorization_marketing_email_read_context()"),
      ).toEqual({});
      expect(await val("SELECT count(*)::int FROM public.email_campaigns"))
        .toBe(0);
    }),
  );
  it(
    "positive1 reads real campaigns without personal-mail ownership or send grants",
    run(async () => {
      await rule("can_view_marketing_email.1");
      expect(await val("SELECT count(*)::int FROM public.email_campaigns"))
        .toBe(1);
      expect(
        await val(
          "SELECT count(*)::int FROM public.email_oauth_connections WHERE user_id<>auth.uid()",
        ),
      ).toBe(0);
      expect(
        await val(
          "SELECT count(*)::int FROM public.email_campaigns WHERE company_id=$1",
          [B],
        ),
      ).toBe(0);
      await db.exec("SAVEPOINT mutation");
      await expect(
        query(
          "INSERT INTO public.email_campaigns(company_id,name)VALUES($1,'Denied')",
          [A],
        ),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "positive2 creates and edits while the commercial fence still denies excluded sources",
    run(async () => {
      await rule("can_view_marketing_email.2");
      expect(
        (await query(
          "INSERT INTO public.email_campaigns(company_id,name,status,created_by)VALUES($1,'New','draft',$2)RETURNING id",
          [A, U],
        )).rows,
      ).toHaveLength(1);
      expect(
        (await query(
          "UPDATE public.email_campaigns SET name='Edited' WHERE id=$1 RETURNING id",
          [C],
        )).rows,
      ).toHaveLength(1);
      await db.exec(
        "SELECT set_config('test.marketing.source_denied','on',true)",
      );
      expect(await val("SELECT count(*)::int FROM public.email_campaigns"))
        .toBe(0);
    }),
  );
  it(
    "deny1 restricts native readers without treating deny2 as a read denial",
    run(async () => {
      await db.exec("RESET ROLE");
      await query(
        "UPDATE public.staff_permissions SET can_view_marketing_email=true WHERE user_id=$1",
        [U],
      );
      await rule("can_view_marketing_email.2", "deny");
      expect(await val("SELECT count(*)::int FROM public.email_campaigns"))
        .toBe(1);
      await rule("can_view_marketing_email.1", "deny");
      expect(await val("SELECT count(*)::int FROM public.email_campaigns"))
        .toBe(0);
    }),
  );
  it(
    "positive4 exposes finite result metadata and real log statistics, not campaign bodies",
    run(async () => {
      await rule("can_view_marketing_email.4");
      expect(await val("SELECT count(*)::int FROM public.email_campaigns"))
        .toBe(0);
      const meta = (await query(
        "SELECT * FROM public.authorization_marketing_campaign_results($1)",
        [A],
      )).rows;
      expect(meta).toHaveLength(1);
      expect(meta[0]).not.toHaveProperty("html_content");
      expect(await val("SELECT count(*)::int FROM public.email_logs")).toBe(1);
      expect(
        (await query(
          "SELECT * FROM public.authorization_marketing_stats_summary($1)",
          [A],
        )).rows[0],
      ).toMatchObject({ total: 1, opened: 1 });
      expect(
        (await query(
          "SELECT * FROM public.authorization_marketing_stats_by_campaign($1)",
          [A],
        )).rows,
      ).toHaveLength(1);
      expect(
        (await query(
          "SELECT * FROM public.authorization_marketing_stats_by_date($1)",
          [A],
        )).rows,
      ).toHaveLength(1);
    }),
  );
  it(
    "deny4 fences both raw and invoker native stats paths",
    run(async () => {
      await rule("can_view_marketing_email.4", "deny");
      await db.exec("RESET ROLE");
      const oid = await val(
        "SELECT oid::text FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname='get_email_stats_summary'",
      );
      for (const kind of ["raw", "rls"]) {
        await as();
        await db.exec("SAVEPOINT denied");
        await expect(
          query(`SELECT * FROM private.commercial_${kind}_rpc_${oid}($1)`, [A]),
        ).rejects.toMatchObject({ code: "42501" });
        await db.exec("ROLLBACK TO denied");
      }
    }),
  );
  it(
    "positive2 cannot create/reclassify another person's folder",
    run(async () => {
      await rule("can_view_marketing_email.2");
      expect(
        (await query(
          "INSERT INTO public.email_folders(company_id,name,folder_type)VALUES($1,'Campaign','campaign')RETURNING id",
          [A],
        )).rows,
      ).toHaveLength(1);
      await expect(
        query(
          "INSERT INTO public.email_folders(company_id,user_id,name,folder_type)VALUES($1,$2,'Private','campaign')",
          [A, ADMIN],
        ),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "read-only blocks new mutation grants but keeps positive result reads",
    run(async () => {
      await rule("can_view_marketing_email.2");
      await rule("can_view_marketing_email.4");
      await db.exec("RESET ROLE");
      await query(
        "UPDATE public.staff_permissions SET sola_lettura=true WHERE user_id=$1",
        [U],
      );
      await as();
      expect(
        await val(
          "SELECT count(*)::int FROM public.authorization_marketing_campaign_results($1)",
          [A],
        ),
      ).toBe(1);
      await expect(
        query(
          "INSERT INTO public.email_campaigns(company_id,name)VALUES($1,'Denied')",
          [A],
        ),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "positive3 schedules existing content without edit rights and persists verified actor",
    run(async () => {
      await rule("can_view_marketing_email.3");
      await query(
        "SELECT public.authorization_marketing_campaign_schedule($1,$2,now()+interval'1 day')",
        [A, C],
      );
      await db.exec("RESET ROLE");
      expect(
        await val(
          "SELECT actor_id FROM private.authorization_marketing_campaign_origins WHERE campaign_id=$1",
          [C],
        ),
      ).toBe(U);
      expect(
        await val(
          "SELECT private.authorization_marketing_campaign_authority($1,$2,NULL)",
          [A, C],
        ),
      ).toMatchObject({ allowed: true, source_required: true, actor_id: U });
      await rule("can_view_marketing_email.3", "inherit");
      await db.exec("RESET ROLE");
      expect(
        await val(
          "SELECT private.authorization_marketing_campaign_authority($1,$2,NULL)",
          [A, C],
        ),
      ).toMatchObject({ allowed: false });
    }),
  );
  it(
    "new positive2 cannot forge scheduling, counters, creator or result status",
    run(async () => {
      await rule("can_view_marketing_email.2");
      await rule("can_view_marketing_email.3", "deny");
      for (
        const sql of [
          "UPDATE public.email_campaigns SET status='scheduled',scheduled_at=now()+interval'1 day' WHERE id=$1",
          "UPDATE public.email_campaigns SET sent_count=10 WHERE id=$1",
          "UPDATE public.email_campaigns SET created_by=NULL WHERE id=$1",
          "UPDATE public.email_campaigns SET status='sent' WHERE id=$1",
        ]
      ) {
        await db.exec("SAVEPOINT forgery");
        await expect(query(sql, [C])).rejects.toMatchObject({ code: "42501" });
        await db.exec("ROLLBACK TO forgery");
      }
    }),
  );
  it(
    "source revocation, expired company membership and read-only revoke a queued grant",
    run(async () => {
      await rule("can_view_marketing_email.3");
      await query(
        "SELECT public.authorization_marketing_campaign_schedule($1,$2,now()+interval'1 day')",
        [A, C],
      );
      await db.exec("RESET ROLE");
      await query(
        "INSERT INTO public.commercial_resource_policies VALUES($1,'campaign',$2)",
        [A, C],
      );
      await db.exec(
        "SELECT set_config('test.marketing.source_denied','on',true)",
      );
      expect(
        await val(
          "SELECT private.authorization_marketing_campaign_authority($1,$2,NULL)",
          [A, C],
        ),
      ).toMatchObject({ allowed: false });
      await db.exec(
        "SELECT set_config('test.marketing.source_denied','off',true)",
      );
      await query(
        "UPDATE public.staff_permissions SET sola_lettura=true WHERE user_id=$1",
        [U],
      );
      expect(
        await val(
          "SELECT private.authorization_marketing_campaign_authority($1,$2,NULL)",
          [A, C],
        ),
      ).toMatchObject({ allowed: false });
    }),
  );
  it(
    "fresh recipient proof binds actual address, opt-out and commercial source",
    run(async () => {
      await rule("can_view_marketing_email.3");
      await db.exec("RESET ROLE");
      const contact = "ee910000-0000-4000-8000-000000000099";
      await query(
        "INSERT INTO public.marketing_contacts(id,company_id,email)VALUES($1,$2,'real@example.test')",
        [contact, A],
      );
      expect(
        await val(
          "SELECT public.authorization_marketing_recipient_check($1,$2,$3,'real@example.test',$4)",
          [A, C, contact, U],
        ),
      ).toBe(true);
      expect(
        await val(
          "SELECT public.authorization_marketing_recipient_check($1,$2,$3,'forged@example.test',$4)",
          [A, C, contact, U],
        ),
      ).toBe(false);
      await query(
        "UPDATE public.marketing_contacts SET unsubscribed=true WHERE id=$1",
        [contact],
      );
      expect(
        await val(
          "SELECT public.authorization_marketing_recipient_check($1,$2,$3,'real@example.test',$4)",
          [A, C, contact, U],
        ),
      ).toBe(false);
      await query(
        "UPDATE public.marketing_contacts SET unsubscribed=false WHERE id=$1",
        [contact],
      );
      await db.exec(
        "SELECT set_config('test.marketing.contact_denied','on',true)",
      );
      expect(
        await val(
          "SELECT public.authorization_marketing_recipient_check($1,$2,$3,'real@example.test',$4)",
          [A, C, contact, U],
        ),
      ).toBe(false);
    }),
  );
  it(
    "untracked internal native delivery stays native; direct service checks cannot be called by staff",
    run(async () => {
      await db.exec("RESET ROLE");
      expect(
        await val(
          "SELECT private.authorization_marketing_campaign_authority($1,$2,NULL)",
          [A, C],
        ),
      ).toEqual({ allowed: true, source_required: false });
      await as();
      await expect(
        query(
          "SELECT public.authorization_marketing_campaign_check($1,$2,$3)",
          [A, C, U],
        ),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "shared native personal/document template routes survive marketing denial, while the finite marketing command denies",
    run(async () => {
      await db.exec("RESET ROLE");
      await query(
        "UPDATE public.staff_permissions SET can_view_marketing_email=true WHERE user_id=$1",
        [U],
      );
      await rule("can_view_marketing_email.2", "deny");
      await rule("can_view_marketing_email.1", "deny");
      const template = await val(
        "INSERT INTO public.email_templates(company_id,name,subject,body_text)VALUES($1,'Native document template','Native','Body')RETURNING id",
        [A],
      );
      expect(
        (await query(
          "UPDATE public.email_templates SET name='Personal template' WHERE id=$1 RETURNING id",
          [template],
        )).rows,
      ).toHaveLength(1);
      await expect(
        query(
          "SELECT public.authorization_marketing_template_command($1,'update',$2,'{\"name\":\"Denied marketing edit\"}')",
          [A, template],
        ),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "new positive2 uses the finite template command and preserves native template source/RLS",
    run(async () => {
      await rule("can_view_marketing_email.2");
      const created = await val(
        'SELECT public.authorization_marketing_template_command($1,\'create\',NULL,\'{"name":"New template","html_content":"<p>Body</p>","type":"html"}\')',
        [A],
      ) as { id: string };
      expect(
        await val("SELECT name FROM public.email_templates WHERE id=$1", [
          created.id,
        ]),
      ).toBe("New template");
      await query(
        "SELECT public.authorization_marketing_template_command($1,'delete',$2)",
        [A, created.id],
      );
      expect(
        await val(
          "SELECT count(*)::int FROM public.email_templates WHERE id=$1",
          [created.id],
        ),
      ).toBe(0);
    }),
  );
  it(
    "native administrator can take over scheduling without the previous grant actor surviving in background",
    run(async () => {
      await rule("can_view_marketing_email.3");
      await query(
        "SELECT public.authorization_marketing_campaign_schedule($1,$2,now()+interval'1 day')",
        [A, C],
      );
      await as(ADMIN);
      await query(
        "UPDATE public.email_campaigns SET scheduled_at=scheduled_at WHERE id=$1",
        [C],
      );
      await db.exec("RESET ROLE");
      expect(
        await val(
          "SELECT actor_id FROM private.authorization_marketing_campaign_origins WHERE campaign_id=$1",
          [C],
        ),
      ).toBe(U);
      await as(ADMIN);
      await query(
        "UPDATE public.email_campaigns SET scheduled_at=now()+interval'2 days' WHERE id=$1",
        [C],
      );
      await db.exec("RESET ROLE");
      expect(
        await val(
          "SELECT actor_id FROM private.authorization_marketing_campaign_origins WHERE campaign_id=$1",
          [C],
        ),
      ).toBe(ADMIN);
      expect(
        await val(
          "SELECT private.authorization_marketing_campaign_authority($1,$2,NULL)",
          [A, C],
        ),
      ).toMatchObject({
        allowed: true,
        source_required: false,
        actor_id: ADMIN,
      });
    }),
  );
  it(
    "new campaign grant expires with real MCA membership instead of treating the old primary profile as its tenant",
    run(async () => {
      await rule("can_view_marketing_email.3");
      await query(
        "SELECT public.authorization_marketing_campaign_schedule($1,$2,now()+interval'1 day')",
        [A, C],
      );
      await db.exec("RESET ROLE");
      await query("UPDATE public.profiles SET company_id=$1 WHERE id=$2", [
        B,
        U,
      ]);
      await query(
        "INSERT INTO public.multi_company_access(user_id,company_id,status,access_role,expires_at)VALUES($1,$2,'active','company_staff',now()+interval'1 day')",
        [U, A],
      );
      expect(
        await val(
          "SELECT private.authorization_marketing_campaign_authority($1,$2,NULL)",
          [A, C],
        ),
      ).toMatchObject({ allowed: true });
      await query(
        "UPDATE public.multi_company_access SET expires_at=now()-interval'1 hour' WHERE user_id=$1 AND company_id=$2",
        [U, A],
      );
      expect(
        await val(
          "SELECT private.authorization_marketing_campaign_authority($1,$2,NULL)",
          [A, C],
        ),
      ).toMatchObject({ allowed: false });
    }),
  );
  it(
    "delegated recipient branch gets only the granted marketing action and no private mailbox",
    run(async () => {
      const child = "10000000-0000-4000-8000-000000000004";
      await query("INSERT INTO public.profiles(id,company_id)VALUES($1,$2)", [
        child,
        A,
      ]);
      await query("INSERT INTO public.user_roles VALUES($1,'company_staff')", [
        child,
      ]);
      await query(
        "INSERT INTO public.staff_permissions(user_id,company_id,can_view_marketing_email)VALUES($1,$2,false)",
        [child, A],
      );
      await query(
        "INSERT INTO public.hr_profili(id,company_id,user_id,responsabile_id,nome,cognome)VALUES('20000000-0000-4000-8000-000000000001',$1,$2,NULL,'Root','Synthetic'),('20000000-0000-4000-8000-000000000002',$1,$3,'20000000-0000-4000-8000-000000000001','Child','Synthetic')",
        [A, U, child],
      );
      await query(
        "INSERT INTO private.authorization_delegations(company_id,delegate_user_id,granted_by,action_ids,max_scope,recipient_mode)VALUES($1,$2,$2,ARRAY['can_view_marketing_email.4'],'company','branch')",
        [A, U],
      );
      await rule("can_view_marketing_email.4");
      expect(
        await val(
          "SELECT public.authorization_save_user($1,$2,0,'{}',$3::jsonb)",
          [
            A,
            child,
            JSON.stringify({
              "can_view_marketing_email.4": {
                decision: "allow",
                scope: "company",
              },
            }),
          ],
        ),
      ).toMatchObject({ changed: true });
      await as(child);
      expect(
        await val(
          "SELECT count(*)::int FROM public.authorization_marketing_campaign_results($1)",
          [A],
        ),
      ).toBe(1);
      expect(
        await val(
          "SELECT count(*)::int FROM public.email_oauth_connections WHERE user_id=$1",
          [U],
        ),
      ).toBe(0);
    }),
  );
  it(
    "native completed-campaign preview remains usable while a real new send remains stopped",
    run(async () => {
      await db.exec("RESET ROLE");
      await query(
        "UPDATE public.email_campaigns SET status='sent' WHERE id=$1",
        [C],
      );
      expect(
        await val(
          "SELECT private.authorization_marketing_campaign_authority($1,$2,$3,false)",
          [A, C, U],
        ),
      ).toMatchObject({ allowed: false });
      expect(
        await val(
          "SELECT private.authorization_marketing_campaign_authority($1,$2,$3,true)",
          [A, C, U],
        ),
      ).toMatchObject({ allowed: true });
    }),
  );
  it(
    "new3 gets only a finite persisted-segment count without a contact SELECT grant, and2 is required for proposed edits",
    run(async () => {
      await rule("can_view_marketing_email.3");
      await db.exec("RESET ROLE");
      await db.exec(
        "ALTER POLICY marketing_contact_source ON public.marketing_contacts USING(false)",
      );
      await query(
        "INSERT INTO public.marketing_contacts(id,company_id,email,tags,source)VALUES(gen_random_uuid(),$1,'one@example.test',ARRAY['client'],'native'),(gen_random_uuid(),$1,'unsub@example.test',ARRAY['client'],'native')",
        [A],
      );
      await query(
        "UPDATE public.marketing_contacts SET unsubscribed=true WHERE email='unsub@example.test'",
      );
      await as();
      expect(await val("SELECT count(*)::int FROM public.marketing_contacts"))
        .toBe(0);
      expect(
        await val(
          "SELECT public.authorization_marketing_campaign_recipient_count($1,$2)",
          [A, C],
        ),
      ).toBe(1);
      await db.exec("SAVEPOINT proposed");
      await expect(
        query(
          'SELECT public.authorization_marketing_campaign_recipient_count($1,$2,true,\'{"tags":["client"]}\')',
          [A, C],
        ),
      ).rejects.toMatchObject({ code: "42501" });
      await db.exec("ROLLBACK TO proposed");
      await rule("can_view_marketing_email.2");
      expect(
        await val(
          'SELECT public.authorization_marketing_campaign_recipient_count($1,$2,true,\'{"tags":["missing"]}\')',
          [A, C],
        ),
      ).toBe(0);
    }),
  );
  it.each([2, 3])(
    "read-only positive%s retains actual source reading without unblocking mutation",
    (n) =>
      run(async () => {
        await rule(`can_view_marketing_email.${n}`);
        await db.exec("RESET ROLE");
        await query(
          "UPDATE public.staff_permissions SET sola_lettura=true WHERE user_id=$1",
          [U],
        );
        await as();
        expect(await val("SELECT count(*)::int FROM public.email_campaigns"))
          .toBe(1);
        expect(
          await val(
            "SELECT public.authorization_marketing_email_granted(public.authorization_marketing_email_read_context(),$1,$2)",
            [A, `can_view_marketing_email.${n}`],
          ),
        ).toBe(false);
        if (n === 3) {
          expect(
            await val(
              "SELECT public.authorization_marketing_campaign_recipient_count($1,$2)",
              [A, C],
            ),
          ).toBe(0);
        }
        await expect(
          query(
            "INSERT INTO public.email_campaigns(company_id,name)VALUES($1,'Denied')",
            [A],
          ),
        ).rejects.toMatchObject({ code: "42501" });
      })(),
  );
});

/** Live and reconstructed historical definitions differ in one recipient
 * comment and the deliberate Europe/Rome date expression. Neither is silently
 * normalized to the other. The real historical DDL constructs all four cores. */
describe("marketing native source compatibility", () => {
  it.each([false, true])(
    "preserves source behavior and native ACL for historical=%s",
    async (historicalSources) => {
      type Core = {
        name: string;
        kind: string;
        body: string;
        acl: string | null;
        owner: number;
        definer: boolean;
      };
      const names = [
        "get_email_stats_summary",
        "get_email_stats_by_campaign",
        "get_email_stats_by_date",
        "get_email_campaign_recipients",
      ];
      const nativeRows = async (database: PGlite) =>
        (await database.query<Core>(
          `SELECT e.proname AS name,CASE WHEN p.oid=e.oid THEN 'entry'WHEN p.proname='commercial_raw_rpc_'||e.oid::text THEN 'raw'ELSE 'rls'END AS kind,p.prosrc AS body,p.proacl::text AS acl,p.proowner::int AS owner,p.prosecdef AS definer FROM pg_proc e JOIN pg_proc p ON(p.oid=e.oid OR p.pronamespace='private'::regnamespace AND p.proname IN('commercial_raw_rpc_'||e.oid::text,'commercial_rls_rpc_'||e.oid::text))WHERE e.pronamespace='public'::regnamespace AND e.proname=ANY($1)ORDER BY e.proname,kind`,
          [names],
        )).rows;
      const evaluate = async (database: PGlite) => {
        const entries = (await database.query<{ name: string; oid: string }>(
          "SELECT proname AS name,oid::text FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname=ANY($1)",
          [names],
        )).rows;
        const result: Record<string, Record<string, unknown>[]> = {};
        for (const entry of entries) {
          expect(entry.oid).toMatch(/^\d+$/);
          result[entry.name] = (await database.query<Record<string, unknown>>(
            `SELECT * FROM private.commercial_raw_rpc_${entry.oid}($1,$2)`,
            [A, C],
          )).rows;
        }
        return result;
      };
      let before: Core[] = [],
        resultsBefore: Record<string, Record<string, unknown>[]> = {};
      const historical = await authorizationMarketingEmailDatabase({
        historicalSources,
        beforeMarketing: async (database) => {
          await database.exec("SET TIME ZONE 'UTC'");
          await database.query(
            "SELECT set_config('request.jwt.claim.sub',$1,false)",
            [U],
          );
          await database.exec(
            "UPDATE public.email_logs SET event_timestamp='2026-01-01T23:30:00Z'",
          );
          before = await nativeRows(database);
          resultsBefore = await evaluate(database);
        },
      });
      try {
        const after = await nativeRows(historical);
        expect(after).toHaveLength(12);
        for (const row of before) {
          const updated = after.find((r) =>
            r.name === row.name && r.kind === row.kind
          )!;
          expect({
            acl: updated.acl,
            owner: updated.owner,
            definer: updated.definer,
          }).toEqual({ acl: row.acl, owner: row.owner, definer: row.definer });
          if (row.kind === "entry") expect(updated.body).toBe(row.body);
          else if (row.name !== "get_email_campaign_recipients") {
            expect(
              updated.body.replace(
                "BEGIN PERFORM public.authorization_marketing_results_guard(p_company_id,false);",
                "BEGIN",
              ),
            ).toBe(row.body);
          } else {expect(updated.body).toContain(
              row.body.trim().replace(/;\s*$/, ""),
            );}
        }
        expect(await evaluate(historical)).toEqual(resultsBefore);
        expect(resultsBefore.get_email_stats_by_date[0].date_label).toBe(
          historicalSources ? "2026-01-02" : "2026-01-01",
        );
      } finally {
        await historical.close();
      }
    },
    30000,
  );
});
