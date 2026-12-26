import { beforeAll, afterAll, describe, it, expect } from "vitest";
import { ledgerTestDatabase, type LedgerTestDatabase } from "../fixtures/authorizationLedgerTestDatabase";
import { authorizationBillingFixture } from "../fixtures/authorizationBilling";
import { AUTH_COMPANY_A as A, AUTH_COMPANY_B as B, AUTH_STAFF as U, AUTH_ADMIN as ADMIN } from "../fixtures/authorizationDatabase";
const CHILD = "ff610000-0000-4000-8000-000000000001", PEER = "ff610000-0000-4000-8000-000000000002";
const ids = [1,2,3,4,5,6,7,8,9].map(n => `can_view_billing.${n}`);
let db: LedgerTestDatabase;
const q = (sql: string, args: unknown[] = []) => db.query<Record<string, unknown>>(sql, args);
const actor = async (id = ADMIN) => { await db.exec("RESET ROLE");await q("SELECT set_config('request.jwt.claim.sub',$1,true)", [id]);await db.exec("SET LOCAL ROLE authenticated"); };
const run = (fn: () => Promise<void>) => async () => { await db.exec("RESET ROLE;BEGIN");try { await q("UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE 'can_view_billing.%'");await actor();await fn(); } finally { await db.exec("ROLLBACK;RESET ROLE"); } };
const rules = (keys = ids, decision = "allow", scope = "company") => Object.fromEntries(keys.map(id => [id, { decision, scope }]));
const save = async (target: string, changes: Record<string, unknown>, revision = 0, legacy = {}) => (await q("SELECT public.authorization_save_user($1,$2,$3,$4,$5) result", [A, target, revision, JSON.stringify(legacy), JSON.stringify(changes)])).rows[0].result as { changed: boolean; revision: number };
const revision = async (target: string) => Number((await q("SELECT action_permissions_revision revision FROM public.staff_permissions WHERE user_id=$1 AND company_id=$2", [target,A])).rows[0]?.revision ?? 0);
const grant = () => q("SELECT public.authorization_save_delegation($1,$2,0,$3::text[],NULL,true,'company','direct','{}'::uuid[]) result", [A, U, `{${ids.join(",")}}`]);
const rejected = async (operation: () => Promise<unknown>, code = "42501") => { await db.exec("SAVEPOINT denied");try { await expect(operation()).rejects.toMatchObject({ code }); } finally { await db.exec("ROLLBACK TO denied;RELEASE denied"); } };
beforeAll(async () => {
 db = await ledgerTestDatabase(authorizationBillingFixture(), "groups");
 await q("INSERT INTO public.profiles(id,company_id) VALUES($1,$3),($2,$3)", [CHILD, PEER, A]);
 await q("INSERT INTO public.user_roles(user_id,role) VALUES($1,'company_staff'),($2,'company_staff')", [CHILD, PEER]);
 await q("INSERT INTO public.hr_profili(id,company_id,user_id,nome,cognome) VALUES($1,$2,$3,'Manager','Billing')", [U,A,U]);
 await q("INSERT INTO public.hr_profili(id,company_id,user_id,responsabile_id,nome,cognome) VALUES($1,$2,$3,$4,'Child','Billing')", [CHILD,A,CHILD,U]);
},30_000);
afterAll(async () => { await db?.close(); });
describe("all nine fiscal actions can be saved/delegated by real permission APIs", () => {
 it("adds only finite adapters and leaves readiness disabled", async () => {
  expect((await q("SELECT count(*)::int n FROM private.authorization_actions WHERE action_id=ANY($1::text[]) AND NOT binding_ready AND delegable AND grant_check IS NOT NULL AND delegation_check IS NOT NULL AND scope_options=ARRAY['legacy','company']", [`{${ids.join(",")}}`])).rows).toEqual([{n:9}]);
 });
 it("saves all nine independent company grants without changing legacy flags, then preserves no-op", run(async () => {
  const first = await save(CHILD,rules());expect(first.changed).toBe(true);
  expect(await save(CHILD,rules(),first.revision)).toMatchObject({changed:false,revision:first.revision});
  await db.exec("RESET ROLE");expect((await q("SELECT can_view_billing,action_permissions FROM public.staff_permissions WHERE user_id=$1 AND company_id=$2", [CHILD,A])).rows[0]).toMatchObject({can_view_billing:false,action_permissions:{version:1,actions:rules()}});
 }));
 it("accepts legacy-scope grants through the administrator API and restores inheritance", run(async () => {
  const first=await save(CHILD,rules(ids,"allow","legacy"));expect(first.changed).toBe(true);
  expect(await save(CHILD,rules(ids,"inherit","legacy"),first.revision)).toMatchObject({changed:true});
 }));
 it("rejects all seven new mutation grants without consultation and rolls back the prospective row", run(async () => {
  for(const id of ids.slice(1,8)) await rejected(() => save(CHILD,rules([id])),"22023");
  await db.exec("RESET ROLE");expect((await q("SELECT user_id FROM public.staff_permissions WHERE user_id=$1",[CHILD])).rows).toEqual([]);
 }));
 it("uses saved delegation and the manager's actual positive actions to save every action for a direct child", run(async () => {
  await save(U,rules(),await revision(U),{can_view_billing:false});await grant();await actor(U);
  expect(await save(CHILD,rules())).toMatchObject({changed:true});
  await rejected(() => save(PEER,rules()));
  await rejected(() => save(CHILD,rules(ids,"allow","branch"),1));
  await rejected(() => save(CHILD,rules(ids,"inherit","legacy"),1));
 }));
 it("does not delegate unrelated mutations from consultation alone", run(async () => {
  await save(U,rules([ids[0]]),await revision(U),{can_view_billing:false});await grant();await actor(U);
  expect(await save(CHILD,rules([ids[0]]))).toMatchObject({changed:true});
  for(const id of ids.slice(1,8)) await rejected(() => save(CHILD,rules([id]),1));
 }));
 it("rechecks revoked consultation, read-only status, blocked and foreign targets", run(async () => {
  const original=await save(U,rules(),await revision(U),{can_view_billing:false});await grant();
  await save(U,{...rules(ids.slice(1),"inherit","legacy"),...rules([ids[0]],"deny")},original.revision);
  await actor(U);await rejected(() => save(CHILD,rules()));
  await actor();await save(U,rules(),await revision(U),{sola_lettura:false});
  await db.exec("RESET ROLE");await q("UPDATE public.staff_permissions SET sola_lettura=true WHERE user_id=$1 AND company_id=$2",[U,A]);await actor(U);await rejected(() => save(CHILD,rules()));
  await actor();await db.exec("RESET ROLE");await q("UPDATE public.profiles SET is_blocked=true WHERE id=$1",[U]);await actor(U);await rejected(() => save(CHILD,rules()));
  await actor();
  await rejected(() => q("SELECT public.authorization_save_user($1,$2,0,'{}',$3)",[B,PEER,JSON.stringify(rules())]));
 }));
});
