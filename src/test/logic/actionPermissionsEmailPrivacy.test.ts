import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { authorizationEmailDatabase, EMAIL_TEST_MESSAGE as M } from "../fixtures/authorizationEmailDatabase";
import { AUTH_COMPANY_A as A, AUTH_COMPANY_B as B, AUTH_STAFF as U } from "../fixtures/authorizationDatabase";

let db: PGlite;
const C = "10000000-0000-4000-8000-000000000006";
const query = (sql: string, args: unknown[] = []) => db.query<Record<string, unknown>>(sql, args);
const value = async (sql: string, args: unknown[] = []) => Object.values((await query(sql, args)).rows[0])[0];
const actor = async () => {
  await db.exec("RESET ROLE");
  await query("SELECT set_config('request.jwt.claim.sub',$1,true)", [U]);
  await db.exec("SET LOCAL ROLE authenticated");
};
const rules = async () => {
  await query("UPDATE public.staff_permissions SET can_view_marketing_email=false,action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3", [JSON.stringify({ version: 1, actions: Object.fromEntries(["email_operativa.1", "email_operativa.2", "email_operativa.10", "email_operativa.11"].map(id => [id, { decision: "allow", scope: "company" }])) }), U, A]);
  await actor();
};
const run = (fn: () => Promise<void>) => async () => {
  await db.exec("RESET ROLE;BEGIN");
  try { await fn(); } finally { await db.exec("ROLLBACK;RESET ROLE"); }
};
beforeAll(async () => {
  db = await authorizationEmailDatabase();
  await db.exec(readFileSync("supabase/migrations/20290810183000_action_permissions_email_private_resources.sql", "utf8"));
  await db.exec(`UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id IN('email_operativa.1','email_operativa.2','email_operativa.10','email_operativa.11');
    ALTER TABLE public.email_inbox ADD COLUMN IF NOT EXISTS da_rivedere boolean;
    ALTER TABLE public.email_inbox ADD COLUMN IF NOT EXISTS classificato_at timestamptz;
    ALTER TABLE public.mittenti_noti ADD COLUMN email text;
    CREATE TABLE public.email_correzioni(company_id uuid,user_id uuid,email_id uuid,mittente_email text,evento text,categoria_prima text,categoria_dopo text,entita_tipo_dopo text,entita_id_dopo uuid,classificato_da_prima text);
    CREATE FUNCTION public.upsert_mittente_noto(text,public.email_categoria_v2,text,uuid,text) RETURNS void LANGUAGE sql AS $$SELECT$$;
    UPDATE public.email_inbox SET from_email='sender@example.test',classificato_da='manuale';`);
}, 30_000);
afterAll(async () => { await db?.close(); });

describe("email explicit grants retain mailbox privacy and commercial source", () => {
  it("runs the actual owned reclassification command without a marketing grant", run(async () => {
    await rules();
    await query("SELECT public.reclassify_email_manuale($1,'preventivo',NULL,NULL)", [M]);
    expect(await value("SELECT categoria FROM public.email_inbox WHERE id=$1", [M])).toBe("preventivo");
    await db.exec("RESET ROLE");
    expect(await value("SELECT can_view_marketing_email FROM public.staff_permissions WHERE user_id=$1 AND company_id=$2", [U, A])).toBe(false);
  }));
  it("runs the actual owned correction and records its native audit", run(async () => {
    await rules();
    expect(await value("SELECT public.registra_correzione_email($1,'annulla',NULL,NULL,NULL)", [M])).toMatchObject({ ok: true, evento: "annulla" });
    await db.exec("RESET ROLE");
    expect(await value("SELECT count(*)::int FROM public.email_correzioni WHERE user_id=$1 AND email_id=$2", [U, M])).toBe(1);
  }));
  it.each(["reclassify_email_manuale", "registra_correzione_email"])("does not let a company grant call %s on a coworker's private message", async (command) => run(async () => {
    await query("UPDATE public.email_inbox SET user_id=$1 WHERE id=$2", [C, M]);
    await rules();
    const args = "SELECT public." + (command === "reclassify_email_manuale" ? "reclassify_email_manuale($1,'preventivo',NULL,NULL)" : "registra_correzione_email($1,'annulla',NULL,NULL,NULL)");
    await expect(query(args, [M])).rejects.toMatchObject({ code: "42501" });
  })());
  it.each(["source", "unresolved", "tenant"])("rejects the native %s restriction before a correction", async (kind) => run(async () => {
    if (kind === "source") await query("UPDATE public.email_inbox SET source_denied=true WHERE id=$1", [M]);
    if (kind === "unresolved") await query("UPDATE public.email_inbox SET commercial_unresolved=true WHERE id=$1", [M]);
    if (kind === "tenant") await query("UPDATE public.email_inbox SET company_id=$1 WHERE id=$2", [B, M]);
    await rules();
    await expect(query("SELECT public.reclassify_email_manuale($1,'preventivo',NULL,NULL)", [M])).rejects.toMatchObject({ code: kind === "tenant" ? "P0001" : "42501" });
  })());
  it("allows an actually shared native staff mailbox and retains its tenant guard", run(async () => {
    await db.exec("CREATE OR REPLACE FUNCTION public.is_email_staff_interno() RETURNS boolean LANGUAGE sql STABLE AS $$SELECT true$$");
    await query("UPDATE public.email_inbox SET user_id=NULL WHERE id=$1", [M]);
    await rules();
    await query("SELECT public.reclassify_email_manuale($1,'preventivo',NULL,NULL)", [M]);
    expect(await value("SELECT categoria FROM public.email_inbox WHERE id=$1", [M])).toBe("preventivo");
  }));
  it.each(["load", "deadline"])("keeps the %s parent private even when the child shares the tenant", async (kind) => run(async () => {
    await query("UPDATE public.email_inbox SET user_id=$1 WHERE id=$2", [C, M]);
    const table = kind === "load" ? "email_ddt_carico" : "email_scadenza_bozza";
    await query(`INSERT INTO public.${table}(id,company_id,email_id) VALUES($1,$2,$1)`, [M, A]);
    await rules();
    await expect(query("SELECT public.authorization_email_resource_guard($1,$2,'email_operativa.10')", [M, kind])).rejects.toMatchObject({ code: "42501" });
  })());
  it("retains standalone native loads without a mail parent", run(async () => {
    await query("INSERT INTO public.email_ddt_carico(id,company_id) VALUES($1,$2)", [M, A]);
    await rules();
    await query("SELECT public.authorization_email_resource_guard($1,'load','email_operativa.10')", [M]);
  }));
  it("keeps the no-rules inherited fast path and the existing command ACL", run(async () => {
    await actor();
    await query("SELECT public.reclassify_email_manuale($1,'preventivo',NULL,NULL)", [M]);
    await db.exec("RESET ROLE");
    expect(await value("SELECT count(*)::int FROM private.email_snapshot_probe")).toBe(0);
    expect(await value("SELECT has_function_privilege('authenticated','public.authorization_email_resource_guard(uuid,text,text)','execute')")).toBe(true);
    expect(await value("SELECT has_function_privilege('anon','public.authorization_email_resource_guard(uuid,text,text)','execute')")).toBe(false);
    expect(await value("SELECT has_function_privilege('authenticated','private.authorization_email_message_visible(uuid,uuid,uuid)','execute')")).toBe(false);
  }));
});
