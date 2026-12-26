import { afterAll, beforeAll, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { authorizationDatabaseFixture, AUTH_ADMIN, AUTH_STAFF as U, AUTH_COMPANY_A as A, AUTH_COMPANY_B as B } from "../fixtures/authorizationDatabase";
import { authorizationLocationsFixture } from "../fixtures/authorizationLocations";
import { authorizationVariationStorageNative } from "../fixtures/authorizationVariationStorage";

interface Db { exec(sql: string): Promise<unknown>; query<T extends Record<string, unknown>>(sql: string, args?: unknown[]): Promise<{ rows: T[] }>; close(): Promise<void> }
interface Client { connect(): Promise<void>; end(): Promise<void>; query(sql: string, args?: unknown[]): Promise<{ rows: Record<string, unknown>[] }> }
let db: Db, control: Client | undefined;
const O = "ff610000-0000-4000-8000-000000000001", V = "ff620000-0000-4000-8000-000000000001", D = "ff630000-0000-4000-8000-000000000001", E = "ff640000-0000-4000-8000-000000000001";
const status = "can_view_order_payment_status.1", evidence = "can_approve_variations.1", approval = "can_approve_variations.2";
const q = (sql: string, args: unknown[] = []) => db.query<Record<string, unknown>>(sql, args);
const scalar = async (sql: string, args: unknown[] = []) => Object.values((await q(sql, args)).rows[0])[0];
const policy = async (rules: Record<string, "allow" | "deny"> = {}) => {
  await db.exec("RESET ROLE");
  await q("UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3", [Object.keys(rules).length ? JSON.stringify({ version: 1, actions: Object.fromEntries(Object.entries(rules).map(([id, decision]) => [id, { decision, scope: "company" }])) }) : null, U, A]);
};
const as = async (role = "authenticated") => { await db.exec(`SET LOCAL ROLE ${role}`); };
const run = (check: () => Promise<void>) => async () => { await db.exec("BEGIN"); try { await check(); } finally { await db.exec("ROLLBACK;RESET ROLE"); } };
const reject = async (sql: string, args: unknown[] = [], code?: string) => {
  await db.exec("SAVEPOINT expected_denial");
  try { const result = expect(q(sql, args)).rejects; if (code) await result.toMatchObject({ code }); else await result.toBeDefined(); }
  finally { await db.exec("ROLLBACK TO expected_denial;RELEASE expected_denial"); }
};
const commit = (action: string, payload: object = {}) => scalar("SELECT public.variation_workflow_commit($1,$2,$3,$4,0,$5::jsonb)", [action, U, O, V, JSON.stringify(payload)]);
const permission = () => scalar("SELECT public.authorization_variation_permissions($1)", [A]);
const proposal = async () => {
  await q("INSERT INTO order_variation_documents(id,variation_id,company_id,order_id,source_revision,pdf_path,pdf_name,pdf_size,document_hash,public_terms,context,attachments,created_by) VALUES($1,$2,$3,$4,1,$5,'Proposal.pdf',100,$6,'{}','{}','[]',$7)", [D, V, A, O, `${A}/${O}/${V}/${D}/proposal.pdf`, "a".repeat(64), U]);
  await q("UPDATE ordini_variazione SET current_document_id=$1 WHERE id=$2", [D, V]);
};
const copy = { id: E, pdf_path: `${A}/${O}/${V}/evidence/${E}.pdf`, file_name: "Signed.pdf", file_size: 100, document_hash: "b".repeat(64), proposal_hash: "a".repeat(64) };

beforeAll(async () => {
  if (process.env.EIC_AUTH_ORDER_RELATED_PG === "1") {
    if (process.env.EIC_AUTH_LOCAL_TEST !== "1") throw Error("Only the isolated local cluster is accepted");
    const { Client: PgClient } = createRequire(import.meta.url)(resolve("scripts/fixtures/authorization-runtime/node_modules/pg")) as { Client: new (options: object) => Client };
    const config = { host: "127.0.0.1", port: Number(process.env.EIC_AUTH_ORDERS_PG_PORT ?? 6556), user: "postgres", connectionTimeoutMillis: 3000 };
    control = new PgClient({ ...config, database: "postgres" });await control.connect();
    expect(await (async () => Object.values((await control!.query("SHOW server_version")).rows[0])[0])()).toMatch(/^17\./);
    await control.query("CREATE DATABASE authorization_order_related_fixture");
    const c = new PgClient({ ...config, database: "authorization_order_related_fixture" });await c.connect();
    db = { exec: sql => c.query(sql), query: async <T extends Record<string, unknown>>(sql: string, args?: unknown[]) => await c.query(sql, args) as { rows: T[] }, close: () => c.end() };
  } else db = new PGlite();
  await db.exec(authorizationDatabaseFixture());await db.exec(authorizationLocationsFixture);
  for (const [version, name] of [["20300131000100", "compatibility"], ["20300131000200", "runtime"], ["20300131000300", "delegation"], ["20300131000400", "resource_bindings"]]) await db.exec(readFileSync(`supabase/migrations/${version}_action_permissions_${name}.sql`, "utf8"));
  const orders = readFileSync("supabase/migrations/20300131003200_action_permissions_orders.sql", "utf8");
  await db.exec("CREATE FUNCTION private.authorization_order_allowed" + orders.split("CREATE FUNCTION private.authorization_order_allowed")[1].split("REVOKE ALL ON FUNCTION private.authorization_order_allowed")[0]);
  await db.exec(`
   ALTER TABLE public.orders ADD COLUMN total_amount numeric DEFAULT 1000;
   CREATE TABLE public.order_installments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),order_id uuid,is_paid boolean NOT NULL DEFAULT false,amount numeric DEFAULT 500);
   CREATE FUNCTION private.office_visible_order(o uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT EXISTS(SELECT 1 FROM public.orders WHERE id=o AND company_id=public.get_my_company_id()) AND NOT public.utente_bloccato()$$;
   CREATE FUNCTION private.office_order_rights(o uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT jsonb_build_object('payments',public.has_permission_for_company(auth.uid(),'can_view_order_amounts',company_id) OR public.has_permission_for_company(auth.uid(),'can_view_order_payment_status',company_id)) FROM public.orders WHERE id=o AND private.office_visible_order(o)$$;
   CREATE TABLE public.ordini_variazione(id uuid PRIMARY KEY,company_id uuid,order_id uuid,numero_odv int,titolo text,descrizione text,motivazione text,impatto_economico numeric DEFAULT 0,impatto_giorni int DEFAULT 0,status text DEFAULT 'bozza',created_by uuid,work_phase_id uuid,day_unit text,current_document_id uuid,note_interne text,firma_token text,link_expires_at timestamptz,link_revoked_at timestamptz,richiesto_il timestamptz,richiesto_da text,approval_channel text,approval_evidence_id uuid,approved_document_hash text,firmato_da text,offline_signed_on date,approval_recorded_at timestamptz);
   CREATE TABLE public.order_variation_workspaces(variation_id uuid PRIMARY KEY,order_id uuid,company_id uuid,revision int,content jsonb,context jsonb,current_document_id uuid,updated_at timestamptz);
   CREATE TABLE public.order_variation_documents(id uuid PRIMARY KEY,variation_id uuid,company_id uuid,order_id uuid,source_revision int,pdf_path text,pdf_name text,pdf_size int,document_hash text,public_terms jsonb,context jsonb,attachments jsonb,created_by uuid,UNIQUE(variation_id,source_revision));
   CREATE TABLE public.order_variation_evidence(id uuid PRIMARY KEY,variation_id uuid,document_id uuid,company_id uuid,order_id uuid,pdf_path text,file_name text,file_size int,document_hash text,uploaded_by uuid,created_at timestamptz DEFAULT now());
   CREATE TABLE public.order_attachments(id uuid PRIMARY KEY,order_id uuid,file_name text,file_url text,file_type text,file_size int,uploaded_by uuid,visible_to_customer boolean,access_scope text);
   CREATE TABLE public.order_work_phases(id uuid PRIMARY KEY,order_id uuid,company_id uuid,end_date date);
   CREATE TABLE public.user_action_log(company_id uuid,user_id uuid,azione text,tabella text,record_id text,etichetta text,campi_modificati text[]);
   GRANT USAGE ON SCHEMA public,private,auth TO service_role;
   GRANT USAGE ON SCHEMA private TO authenticated;
   GRANT SELECT ON public.orders,public.order_installments TO authenticated;
   GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
  `);
  const historical = readFileSync("supabase/migrations/20290314000002_protezione_economia_collaboratori_ufficio.sql", "utf8");
  const statusDefinition = "create or replace function public.commessa_stato_incassi(p_order_id uuid)" + historical.split("create or replace function public.commessa_stato_incassi(p_order_id uuid)")[1].split("revoke all on function public.commessa_stato_incassi")[0];
  await db.exec(statusDefinition);
  // Exercise both factory copies without replacing any global dispatcher.
  const oid = await scalar("SELECT 'public.commessa_stato_incassi(uuid)'::regprocedure::oid");
  await db.exec(statusDefinition.replace("public.commessa_stato_incassi(", `private.commercial_raw_rpc_${oid}(`));
  await db.exec(statusDefinition.replace("public.commessa_stato_incassi(", `private.commercial_rls_rpc_${oid}(`).replace("security definer", "security invoker"));
  await db.exec(`CREATE FUNCTION public.commercial_guard_rpc_${oid}(p_order_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$BEGIN RETURN private.commercial_raw_rpc_${oid}(p_order_id);END$$;
   CREATE OR REPLACE FUNCTION public.commessa_stato_incassi(p_order_id uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER AS $$BEGIN RETURN public.commercial_guard_rpc_${oid}(p_order_id);END$$;
   GRANT EXECUTE ON FUNCTION private.commercial_raw_rpc_${oid}(uuid),private.commercial_rls_rpc_${oid}(uuid) TO authenticated`);
  const workflow = readFileSync("supabase/migrations/20290701090000_lavoro_extra_accettato_senza_documento.sql", "utf8");
  await db.exec("CREATE OR REPLACE FUNCTION public.variation_workflow_commit" + workflow.split("CREATE OR REPLACE FUNCTION public.variation_workflow_commit")[1]);
  // Come in produzione dal 25/12/2026: i documenti della variante dicono chi li può leggere.
  const ambito = readFileSync("supabase/migrations/20300129213000_ambito_documenti_dal_server.sql", "utf8");
  await db.exec("do $variante$" + ambito.split("do $variante$")[1].split("$variante$;")[0] + "$variante$;");
  for (const file of ["20300131005600_action_permissions_order_payment_status.sql", "20300131005700_action_permissions_variation_approvals.sql", "20300131010100_action_permissions_order_related_delegation_contract.sql"]) await db.exec(readFileSync(`supabase/migrations/${file}`, "utf8"));
  expect(await scalar("SELECT count(*)::int FROM private.authorization_actions WHERE action_id=ANY($1) AND binding_ready", [[status, evidence, approval]])).toBe(0);
  await q("UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id=ANY($1)", [[status, evidence, approval, "can_view_orders.1"]]);
  await q("UPDATE staff_permissions SET must_change_password=false,can_approve_variations=true,can_view_order_amounts=false,can_view_order_payment_status=false WHERE user_id=$1", [U]);
  await q("INSERT INTO public.orders(id,company_id) VALUES($1,$2)", [O, A]);
  await q("INSERT INTO public.order_installments(order_id,is_paid) VALUES($1,true),($1,false)", [O]);
  await q("INSERT INTO public.ordini_variazione(id,company_id,order_id,numero_odv,titolo,descrizione,impatto_economico) VALUES($1,$2,$3,1,'Real proposal','Native workflow',50)", [V, A, O]);
  await q("SELECT set_config('request.jwt.claim.sub',$1,false)", [U]);
});
afterAll(async () => { await db?.close();if (control) { await control.query("DROP DATABASE IF EXISTS authorization_order_related_fixture");await control.end(); } });

it("runs the actual four-valued installment aggregate without amounts or dates", run(async () => {
  await policy({ [status]: "allow" });await as();
  expect(await scalar("SELECT public.commessa_stato_incassi($1)", [O])).toEqual({ status: "parziale" });
  await db.exec("RESET ROLE");await q("UPDATE order_installments SET is_paid=true WHERE order_id=$1", [O]);await as();
  expect(await scalar("SELECT public.commessa_stato_incassi($1)", [O])).toEqual({ status: "rate_incassate" });
  await db.exec("RESET ROLE");await q("UPDATE order_installments SET is_paid=false WHERE order_id=$1", [O]);await as();
  expect(await scalar("SELECT public.commessa_stato_incassi($1)", [O])).toEqual({ status: "da_incassare" });
  await db.exec("RESET ROLE");await q("DELETE FROM order_installments WHERE order_id=$1", [O]);await as();
  expect(await scalar("SELECT public.commessa_stato_incassi($1)", [O])).toEqual({ status: "senza_piano" });
}));
it("denies inherited status explicitly and restores its original native authority", run(async () => {
  await q("UPDATE staff_permissions SET can_view_order_payment_status=true WHERE user_id=$1", [U]);
  await policy({ [status]: "deny" });await as();await reject("SELECT public.commessa_stato_incassi($1)", [O], "42501");
  await policy();await as();expect(await scalar("SELECT public.commessa_stato_incassi($1)", [O])).toEqual({ status: "parziale" });
}));
it("keeps a positive status grant within consultation and the existing resource scope", run(async () => {
  await reject("UPDATE staff_permissions SET action_permissions=$1 WHERE user_id=$2", [JSON.stringify({ version: 1, actions: { [status]: { decision: "allow", scope: "company" }, "can_view_orders.1": { decision: "deny", scope: "company" } } }), U], "22023");
  await db.exec("SET LOCAL session_replication_role=replica");await policy({ [status]: "allow", "can_view_orders.1": "deny" });await db.exec("SET LOCAL session_replication_role=origin");
  await as();await reject("SELECT public.commessa_stato_incassi($1)", [O], "42501");
  await policy({ [status]: "allow" });await q("UPDATE orders SET company_id=$1 WHERE id=$2", [B, O]);await as();await reject("SELECT public.commessa_stato_incassi($1)", [O], "42501");
}));
it("preserves native copy-upload authority without promoting acceptance", run(async () => {
  await q("UPDATE staff_permissions SET can_approve_variations=false WHERE user_id=$1", [U]);await as();
  expect(await permission()).toEqual({ evidence: true, approve: false });
}));
it.each([status, evidence, approval])("uses the real JSONB delegation dispatcher for only the authorized %s", action => run(async () => {
  await policy(Object.fromEntries([status, evidence, approval].map(id => [id, id === action ? "allow" as const : "deny" as const])));
  for (const id of [status, evidence, approval]) expect(await scalar("SELECT private.authorization_delegation_capacity($1,$2,'company')", [A, id])).toBe(id === action);
  expect(await scalar("SELECT private.authorization_delegation_capacity($1,$2,'own')", [A, action])).toBe(false);
  expect(await scalar("SELECT private.authorization_delegation_capacity($1,$2,'company')", [B, action])).toBe(false);
})());
it.each([status, evidence, approval])("confers %s through the actual delegated API and runs the subordinate's native command", action => run(async () => {
  const child = "ff660000-0000-4000-8000-000000000001", managerNode = "ff660000-0000-4000-8000-000000000002", childNode = "ff660000-0000-4000-8000-000000000003";
  await q("INSERT INTO profiles(id,company_id) VALUES($1,$2)", [child, A]);await q("INSERT INTO user_roles(user_id,role) VALUES($1,'company_staff')", [child]);
  await q("INSERT INTO staff_permissions(user_id,company_id,must_change_password,can_view_orders,can_edit_orders,can_approve_variations,can_view_order_amounts,can_view_order_payment_status) VALUES($1,$2,false,true,true,false,false,false)", [child, A]);
  await q("INSERT INTO hr_profili(id,company_id,user_id,responsabile_id) VALUES($1,$2,$3,NULL),($4,$2,$5,$1)", [managerNode, A, U, childNode, child]);
  await policy(Object.fromEntries([status, evidence, approval].map(id => [id, id === action ? "allow" as const : "deny" as const])));
  await q("SELECT set_config('request.jwt.claim.sub',$1,true)", [AUTH_ADMIN]);await as();
  expect(await scalar("SELECT public.authorization_save_delegation($1,$2,0,$3,NULL,true,'company','branch','{}')", [A, U, [status, evidence, approval]])).toMatchObject({ changed: true });
  await q("SELECT set_config('request.jwt.claim.sub',$1,true)", [U]);
  expect(await scalar("SELECT public.authorization_save_user($1,$2,0,'{}',$3)", [A, child, JSON.stringify({ [action]: { decision: "allow", scope: "company" } })])).toMatchObject({ changed: true });
  const other = [status, evidence, approval].find(id => id !== action)!;
  await reject("SELECT public.authorization_save_user($1,$2,1,'{}',$3)", [A, child, JSON.stringify({ [other]: { decision: "allow", scope: "company" } })], "42501");
  await q("SELECT set_config('request.jwt.claim.sub',$1,true)", [child]);
  if (action === status) expect(await scalar("SELECT public.commessa_stato_incassi($1)", [O])).toEqual({ status: "parziale" });
  else {
    await db.exec("RESET ROLE");if (action === evidence) await proposal();await as("service_role");
    const payload = action === evidence ? copy : { confirmed: true, signer_name: "Subordinate native acceptance" };
    const result = await scalar("SELECT public.variation_workflow_commit($1,$2,$3,$4,0,$5)", [action === evidence ? "evidence" : "approve_interno", child, O, V, JSON.stringify(payload)]);
    expect(result).toMatchObject(action === evidence ? { evidence: { id: E, uploaded_by: child } } : { variation: { status: "approvato", approval_channel: "interno" } });
  }
  await db.exec("RESET ROLE");expect(await scalar("SELECT can_approve_variations FROM staff_permissions WHERE user_id=$1", [child])).toBe(false);
})());
it("blocks a signed-copy insert through the service-only native transaction", run(async () => {
  await policy({ [evidence]: "deny" });await as("service_role");
  await reject("SELECT public.variation_workflow_commit('evidence',$1,$2,$3,0,'{}')", [U, O, V], "42501");
  await db.exec("RESET ROLE");expect(await scalar("SELECT count(*)::int FROM order_variation_evidence")).toBe(0);
}));
it("stores a positive signed copy through the actual native workflow without approving it", run(async () => {
  await q("UPDATE staff_permissions SET can_approve_variations=false WHERE user_id=$1", [U]);
  await proposal();await policy({ [evidence]: "allow", [approval]: "deny" });await as("service_role");
  expect(await commit("evidence", copy)).toMatchObject({ variation: { status: "bozza" }, evidence: { id: E, document_id: D, uploaded_by: U } });
  await db.exec("RESET ROLE");expect(await scalar("SELECT count(*)::int FROM order_attachments WHERE id=$1", [E])).toBe(1);
}));
it("records a positive offline approval against exactly its signed copy and original document", run(async () => {
  await proposal();await policy({ [approval]: "allow" });await as("service_role");await commit("evidence", copy);
  expect(await commit("approve_offline", { evidence_id: E, confirmed: true, signer_name: "Synthetic signer", signed_on: "2026-12-01" })).toMatchObject({ variation: { status: "approvato", approval_channel: "offline", approval_evidence_id: E, approved_document_hash: "a".repeat(64) } });
}));
it("reproduces the actual signed-copy parent mismatch and recognizes only native variation paths before upload", run(async () => {
  await db.exec(`CREATE TABLE private.commercial_storage_links(bucket_id text,object_path text,source_type text,source_id uuid);
   ALTER TABLE public.order_attachments ADD COLUMN commercial_pipeline_id uuid,ADD COLUMN commercial_calendar_id uuid,ADD COLUMN commercial_opportunity_id uuid,
    ADD CONSTRAINT native_attachment_order FOREIGN KEY(order_id) REFERENCES public.orders(id);
   ALTER TABLE public.ordini_variazione ADD CONSTRAINT native_variation_order FOREIGN KEY(order_id) REFERENCES public.orders(id);
   CREATE FUNCTION private.commercial_database_scope(c uuid,t text,r jsonb) RETURNS jsonb LANGUAGE sql STABLE AS $$SELECT '{"valid":true,"scope":{"pipeline_id":null,"calendar_id":null,"opportunity_id":null}}'::jsonb$$;`);
  await db.exec(authorizationVariationStorageNative());
  await db.exec("CREATE TRIGGER a0_commercial_storage_scope BEFORE INSERT OR UPDATE ON public.order_attachments FOR EACH ROW EXECUTE FUNCTION private.commercial_storage_metadata_scope()");
  await proposal();await policy({ [approval]: "allow", [evidence]: "allow" });await as("service_role");
  await reject("SELECT public.variation_workflow_commit('evidence',$1,$2,$3,0,$4)", [U, O, V, JSON.stringify(copy)], "42501");
  await db.exec("RESET ROLE");expect(await scalar("SELECT count(*)::int FROM order_variation_evidence")).toBe(0);
  await db.exec(readFileSync("supabase/migrations/20300131010000_action_permissions_variation_storage_parent.sql", "utf8").replace(/^BEGIN;$/m, "").replace(/^COMMIT;$/m, ""));
  const classify = (path: string, bucket = "order-variation-documents") => scalar("SELECT private.commercial_storage_path_sources($1,$2)", [bucket, path]);
  const expected = [{ source_type: "ordini_variazione", source_id: V, company_id: A }];
  // Neither document nor evidence metadata exists for these new upload ids.
  expect(await classify(`${A}/${O}/${V}/evidence/ff650000-0000-4000-8000-000000000001.pdf`)).toEqual(expected);
  expect(await classify(`${A}/${O}/${V}/ff650000-0000-4000-8000-000000000002/proposal.pdf`)).toEqual(expected);
  expect(await classify(`${A}/${O}/${V}/ff650000-0000-4000-8000-000000000002/ff650000-0000-4000-8000-000000000003.pdf`)).toEqual(expected);
  for (const bad of [`${B}/${O}/${V}/evidence/${E}.pdf`, `${A}/${B}/${V}/evidence/${E}.pdf`, `${A}/${O}/${B}/evidence/${E}.pdf`, `${A}/${O}/${V}/evidence/file.pdf`, `${A}/${O}/${V}/invalid/${E}.pdf`])
    await reject("SELECT private.commercial_storage_path_sources('order-variation-documents',$1)", [bad], "42501");
  expect(await classify(`${A}/${O}/${V}/evidence/${E}.pdf`, "order-attachments")).toEqual([{ source_type: "order_items", source_id: O, company_id: A }]);
  await as("service_role");
  expect(await commit("evidence", copy)).toMatchObject({ variation: { status: "bozza" }, evidence: { id: E, uploaded_by: U } });
  expect(await commit("approve_offline", { evidence_id: E, confirmed: true, signer_name: "Synthetic signer", signed_on: "2026-12-01" })).toMatchObject({ variation: { status: "approvato", approval_channel: "offline", approval_evidence_id: E } });
}));
it("validates read and native edit dependencies against a complete candidate and preserves no-ops", run(async () => {
  await q("UPDATE staff_permissions SET can_view_orders=false,can_edit_orders=false WHERE user_id=$1", [U]);
  const rules = JSON.stringify({ version: 1, actions: { [approval]: { decision: "allow", scope: "company" } } });
  await reject("UPDATE staff_permissions SET action_permissions=$1 WHERE user_id=$2", [rules, U], "22023");
  await q("UPDATE staff_permissions SET can_view_orders=true,can_edit_orders=true,action_permissions=$1 WHERE user_id=$2", [rules, U]);
  await q("UPDATE staff_permissions SET action_permissions=action_permissions,updated_at=now() WHERE user_id=$1", [U]);
  expect(await scalar("SELECT can_edit_orders FROM staff_permissions WHERE user_id=$1", [U])).toBe(true);
  await reject("UPDATE staff_permissions SET can_view_orders=false WHERE user_id=$1", [U], "22023");
}));
it("rejects an unusable grant through the actual administration API with full revision and audit rollback", run(async () => {
  await q("UPDATE staff_permissions SET can_view_orders=false WHERE user_id=$1", [U]);
  const audits = await scalar("SELECT count(*)::int FROM authorization_permission_audit WHERE target_user_id=$1", [U]);
  const revision = await scalar("SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1", [U]);
  await q("SELECT set_config('request.jwt.claim.sub',$1,true)", [AUTH_ADMIN]);await as();
  await reject("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)", [A, U, revision, JSON.stringify({ [status]: { decision: "allow", scope: "company" } })], "22023");
  await db.exec("RESET ROLE");expect(await scalar("SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1", [U])).toBe(revision);
  expect(await scalar("SELECT count(*)::int FROM authorization_permission_audit WHERE target_user_id=$1", [U])).toBe(audits);
}));
it("accepts native consultation, native edit and positive approval together through the actual API", run(async () => {
  await q("UPDATE staff_permissions SET can_view_orders=false,can_edit_orders=false,can_approve_variations=false WHERE user_id=$1", [U]);
  const revision = await scalar("SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1", [U]);
  await q("SELECT set_config('request.jwt.claim.sub',$1,true)", [AUTH_ADMIN]);await as();
  expect(await scalar("SELECT public.authorization_save_user($1,$2,$3,$4,$5)", [A, U, revision, JSON.stringify({ can_view_orders: true, can_edit_orders: true }), JSON.stringify({ [approval]: { decision: "allow", scope: "company" } })])).toMatchObject({ changed: true });
  await db.exec("RESET ROLE");expect(await scalar("SELECT can_approve_variations FROM staff_permissions WHERE user_id=$1", [U])).toBe(false);
}));
it("accepts independently and retains native channel, actor, audit and idempotency", run(async () => {
  await q("UPDATE staff_permissions SET can_approve_variations=false WHERE user_id=$1", [U]);await policy({ [approval]: "allow" });await as("service_role");
  const first = await commit("approve_interno", { confirmed: true, signer_name: "Synthetic customer" }) as { variation: Record<string, unknown> };
  expect(first.variation).toMatchObject({ status: "approvato", approval_channel: "interno", firmato_da: "Synthetic customer" });
  expect((await commit("approve_interno", { confirmed: true })) as object).toMatchObject({ variation: { status: "approvato", approval_channel: "interno" } });
  await db.exec("RESET ROLE");expect(await scalar("SELECT user_id FROM user_action_log LIMIT 1")).toBe(U);
  expect(await scalar("SELECT count(*)::int FROM order_work_phases")).toBe(0); // Full-history fixture proves the actual phase-creation trigger separately.
}));
it("keeps native acceptance constraints and the native edit prerequisite", run(async () => {
  await policy({ [approval]: "allow" });await as("service_role");await reject("SELECT public.variation_workflow_commit('approve_interno',$1,$2,$3,0,'{}')", [U, O, V]);
  await db.exec("RESET ROLE");await reject("UPDATE staff_permissions SET can_edit_orders=false WHERE user_id=$1", [U], "22023");
  await db.exec("SET LOCAL session_replication_role=replica");await q("UPDATE staff_permissions SET can_edit_orders=false WHERE user_id=$1", [U]);await db.exec("SET LOCAL session_replication_role=origin");
  await as("service_role");await reject("SELECT public.variation_workflow_commit('approve_interno',$1,$2,$3,0,'{\"confirmed\":true}')", [U, O, V]);
}));
it("denies acceptance independently while keeping signed copies permitted", run(async () => {
  await policy({ [approval]: "deny" });await as();expect(await permission()).toEqual({ evidence: true, approve: false });
  await as("service_role");await reject("SELECT public.variation_workflow_commit('approve_interno',$1,$2,$3,0,'{\"confirmed\":true}')", [U, O, V]);
}));
it("keeps offline signature evidence and document identity mandatory", run(async () => {
  await policy({ [approval]: "allow" });await as("service_role");await reject("SELECT public.variation_workflow_commit('approve_offline',$1,$2,$3,0,$4)", [U, O, V, JSON.stringify({ evidence_id: E, confirmed: true, signer_name: "Synthetic signer", signed_on: "2026-12-01" })]);
}));
it("keeps positive mutations closed for a read-only or blocked actor", run(async () => {
  await policy({ [approval]: "allow", [evidence]: "allow" });await q("UPDATE staff_permissions SET sola_lettura=true WHERE user_id=$1", [U]);await as();expect(await permission()).toEqual({ evidence: false, approve: false });
  await db.exec("RESET ROLE");await q("UPDATE staff_permissions SET sola_lettura=false WHERE user_id=$1", [U]);await q("UPDATE profiles SET is_blocked=true WHERE id=$1", [U]);await as();expect(await permission()).toEqual({ evidence: false, approve: false });
}));
it("never lets a browser call the native workflow or supply another approval actor", run(async () => {
  await as();await reject("SELECT public.variation_workflow_commit('approve_interno',$1,$2,$3,0,'{\"confirmed\":true}')", [U, O, V], "42501");
  await reject("SELECT private.authorization_variation_allowed($1,$2,$3)", [U, A, approval], "42501");
}));
it("keeps metadata unready and finite, and refuses a grant without native editing", run(async () => {
  await db.exec("RESET ROLE");await q("UPDATE staff_permissions SET can_edit_orders=false WHERE user_id=$1", [U]);
  await reject("UPDATE staff_permissions SET action_permissions=$1 WHERE user_id=$2", [JSON.stringify({ version: 1, actions: { [approval]: { decision: "allow", scope: "company" } } }), U], "22023");
  expect(await scalar("SELECT scope_options FROM private.authorization_actions WHERE action_id=$1", [evidence])).toEqual(["legacy", "company"]);
}));
it("keeps the canonical guard dispatcher unchanged and refuses an incomplete native pair", run(async () => {
  const oid = await scalar("SELECT 'public.commessa_stato_incassi(uuid)'::regprocedure::oid");
  expect(await scalar("SELECT prosrc FROM pg_proc WHERE oid='public.commessa_stato_incassi(uuid)'::regprocedure")).toBe(`BEGIN RETURN public.commercial_guard_rpc_${oid}(p_order_id);END`);
  await db.exec(`DROP FUNCTION private.commercial_rls_rpc_${oid}(uuid)`);
  const migration = readFileSync("supabase/migrations/20300131005600_action_permissions_order_payment_status.sql", "utf8");
  await expect(db.exec("DO $native$" + migration.split("DO $native$")[1].split("END $native$;")[0] + "END $native$;")).rejects.toMatchObject({ message: "Rami dello stato incassi commessa incompleti." });
}));
