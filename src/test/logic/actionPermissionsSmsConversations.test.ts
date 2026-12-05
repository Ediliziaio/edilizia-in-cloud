import { afterAll, beforeAll, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
const C = "af232000-0000-4000-8000-000000000001",
  U = "af232000-0000-4000-8000-000000000002",
  K = "af232000-0000-4000-8000-000000000003";
let db: PGlite;
const q = (sql: string, args: unknown[] = []) =>
  db.query<Record<string, unknown>>(sql, args);
const val = async (sql: string, args: unknown[] = []) =>
  Object.values((await q(sql, args)).rows[0])[0];
let before: Record<string, unknown>[];
const metadata = () =>
  q(`SELECT p.oid,p.prosrc,p.proacl,p.proowner,p.prosecdef FROM pg_proc p WHERE p.proname IN('conversazioni_non_lette','conversazioni_lista','conversazione_timeline','conversazioni_cerca')OR p.pronamespace='private'::regnamespace AND p.proname LIKE 'commercial_rls_rpc_%'ORDER BY p.oid`);
beforeAll(async () => {
  db = new PGlite();
  for (
    const file of [
      "src/test/fixtures/commercial-integration-database.sql",
      "src/test/fixtures/commercial-opportunity-read-models.sql",
      "src/test/fixtures/commercial-workflow-transitions.sql",
      "supabase/migrations/20290311160000_team_calendars_atomic_booking.sql",
      "supabase/migrations/20290801123100_commercial_resource_access.sql",
      "supabase/migrations/20290801123200_commercial_booking_configuration.sql",
      "supabase/migrations/20290801123300_commercial_workflow_isolation.sql",
      "supabase/migrations/20290801123400_commercial_reporting_integrity.sql",
      "supabase/migrations/20290801123500_commercial_messaging_scope.sql",
      "supabase/migrations/20290801123600_commercial_automation_data_scope.sql",
      "supabase/migrations/20290801123900_commercial_workflow_transitions.sql",
      "supabase/migrations/20290801124100_commercial_flow_execution_actor.sql",
      "src/test/fixtures/commercial-privileged-api.sql",
      "src/test/fixtures/commercial-conversation-unread-acl.sql",
    ]
  ) await db.exec(readFileSync(file, "utf8"));
  const search = readFileSync(
    "supabase/migrations/20280916810000_messaggi_instagram_messenger.sql",
    "utf8",
  ).match(
    /CREATE OR REPLACE FUNCTION public\.conversazioni_cerca\([\s\S]*?\$function\$;/,
  )![0];
  await db.exec(search);
  // Isolated module dependency: real action-context semantics are separately
  // covered by actionPermissionsSms; this fixture keeps the real conversation
  // sources and commercial factory and varies only the SMS decision input.
  await db.exec(
    `CREATE FUNCTION public.authorization_sms_read_context()RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER AS $$SELECT CASE WHEN current_setting('test.sms.deny',true)='on'THEN jsonb_build_object('${C}',jsonb_build_object('can_view_sms_marketing.3',jsonb_build_object('allowed',false)))ELSE '{}'::jsonb END$$;
 CREATE FUNCTION public.authorization_sms_overlay(c jsonb,a uuid,k text)RETURNS boolean LANGUAGE sql IMMUTABLE AS $$SELECT coalesce((c->a::text->k->>'allowed')::boolean,true)$$;
 CREATE FUNCTION public.is_super_admin(p_user uuid)RETURNS boolean LANGUAGE sql STABLE AS $$SELECT public.has_role(p_user,'super_admin')$$;`,
  );
  await db.exec("DROP FUNCTION public.conversazioni_puo_accedere(uuid)");
  await db.exec(
    readFileSync(
      "supabase/migrations/20290126130000_conversazioni_solo_staff.sql",
      "utf8",
    ),
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20290801124900_commercial_privileged_rpc_boundary.sql",
      "utf8",
    ),
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20290808160000_conversazioni_non_lette_invoker_acl.sql",
      "utf8",
    ),
  );
  await q("INSERT INTO companies(id)VALUES($1)", [C]);
  await q("INSERT INTO profiles(id,company_id)VALUES($1,$2)", [U, C]);
  await q("INSERT INTO user_roles(user_id,role)VALUES($1,'company_admin')", [
    U,
  ]);
  await q(
    "INSERT INTO company_feature_overrides(company_id,feature_key,is_enabled)VALUES($1,'crm_advanced_access',true)",
    [C],
  );
  await q(
    "INSERT INTO marketing_contacts(id,company_id,email,phone,first_name)VALUES($1,$2,'source@example.test','+393331234567','Source')",
    [K, C],
  );
  await q(
    "INSERT INTO email_inbox(id,company_id,from_email,received_at,raw_text)VALUES(gen_random_uuid(),$1,'source@example.test',now()-interval'1 minute','Native EMAIL source')",
    [C],
  );
  await q(
    "INSERT INTO sms_logs(company_id,contact_id,direction,from_number,to_number,body,status,created_at)VALUES($1,$2,'inbound','+393331234567','+39021234567','Native SMS source','received',now())",
    [C, K],
  );
  before = (await metadata()).rows;
  await db.exec(
    readFileSync(
      "supabase/migrations/20290810232000_action_permissions_sms_conversations.sql",
      "utf8",
    ),
  );
  await db.exec(
    `SELECT set_config('request.jwt.claim.sub','${U}',false);SELECT set_config('fixture.company_id','${C}',false);SET ROLE authenticated;`,
  );
}, 30000);
afterAll(async () => {
  await db?.close();
});
it("inherit retains both native SMS and email through the real raw timeline", async () => {
  const rows = (await q(
    "SELECT canale,testo FROM public.conversazione_timeline('contatto',$1)",
    [K],
  )).rows;
  expect(rows.map((r) => r.canale)).toEqual(
    expect.arrayContaining(["sms", "email"]),
  );
});
it("deny3 filters SMS from timeline, list preview and search while preserving email", async () => {
  await db.exec("SELECT set_config('test.sms.deny','on',false)");
  const timeline = (await q(
    "SELECT canale,testo FROM public.conversazione_timeline('contatto',$1)",
    [K],
  )).rows;
  expect(timeline.some((r) => r.canale === "sms")).toBe(false);
  expect(timeline.some((r) => r.canale === "email")).toBe(true);
  expect(
    (await q("SELECT anteprima FROM public.conversazioni_lista($1)", [C]))
      .rows[0].anteprima,
  ).toBe("Native EMAIL source");
  expect(
    (await q("SELECT * FROM public.conversazioni_cerca($1,$2)", [
      C,
      "Native SMS",
    ])).rows,
  ).toHaveLength(0);
  expect(
    (await q("SELECT * FROM public.conversazioni_cerca($1,$2)", [
      C,
      "Native EMAIL",
    ])).rows,
  ).toHaveLength(1);
});
it("the existing invoker timeline also filters SMS through the real restrictive policy", async () => {
  await db.exec("RESET ROLE");
  await db.exec(
    `CREATE POLICY authorization_sms_receipts ON public.sms_logs AS RESTRICTIVE FOR SELECT TO authenticated USING(public.authorization_sms_overlay((SELECT public.authorization_sms_read_context()),company_id,'can_view_sms_marketing.3'));`,
  );
  await q("UPDATE public.user_roles SET role='company_staff'WHERE user_id=$1", [
    U,
  ]);
  await q(
    "INSERT INTO public.staff_permissions(user_id,company_id)VALUES($1,$2)",
    [U, C],
  );
  const entry = await val(
    "SELECT 'public.conversazione_timeline(text,uuid)'::regprocedure::oid::text",
  );
  await db.exec("SET ROLE authenticated");
  const rows = (await q(
    `SELECT canale FROM private.commercial_rls_rpc_${entry}('contatto',$1)`,
    [K],
  )).rows;
  expect(rows.some((r) => r.canale === "sms")).toBe(false);
  expect(rows.some((r) => r.canale === "email")).toBe(true);
});
it("public dispatchers and every existing invoker body/ACL/owner remain identical", async () => {
  await db.exec("RESET ROLE");
  expect((await metadata()).rows).toEqual(before);
  expect(
    await val(
      "SELECT has_table_privilege('authenticated','private.authorization_sms_conversation_messages','SELECT')",
    ),
  ).toBe(false);
});
