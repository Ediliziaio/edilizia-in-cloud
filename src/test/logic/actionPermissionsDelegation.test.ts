import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import {
  authorizationDatabaseFixture,
  AUTH_ADMIN,
  AUTH_STAFF,
  AUTH_COMPANY_A,
  AUTH_OTHER_ADMIN,
} from "../fixtures/authorizationDatabase";
let db: PGlite;
const child = "10000000-0000-4000-8000-000000000004";
const peer = "10000000-0000-4000-8000-000000000005";
const rootNode = "20000000-0000-4000-8000-000000000001";
const childNode = "20000000-0000-4000-8000-000000000002";
const actionId = "can_view_orders.3";
const sql = (q: string, args: unknown[] = []) => db.query(q, args);
const scalar = async (q: string, args: unknown[] = []) =>
  Object.values((await sql(q, args)).rows[0] as Record<string, unknown>)[0];
const actor = (id: string) =>
  db.exec(
    `RESET ROLE;SELECT set_config('request.jwt.claim.sub','${id}',false);SET ROLE authenticated;`,
  );
const owner = () => db.exec("RESET ROLE");
const deniedInTransaction=async(operation:()=>Promise<unknown>)=>{
  await db.exec('SAVEPOINT authorization_expected_denial');
  try{await expect(operation()).rejects.toThrow(/Non puoi/);}
  finally{await db.exec('ROLLBACK TO SAVEPOINT authorization_expected_denial;RELEASE SAVEPOINT authorization_expected_denial');}
};
const rule = (decision = "allow", scope = "branch") => ({
  [actionId]: { decision, scope },
});
const save = (
  target = child,
  revision = 0,
  legacy: Record<string, unknown> = {},
  changes: Record<string, unknown> = rule(),
) =>
  scalar(
    "SELECT public.authorization_save_user($1,$2,$3,$4::jsonb,$5::jsonb)",
    [
      AUTH_COMPANY_A,
      target,
      revision,
      JSON.stringify(legacy),
      JSON.stringify(changes),
    ],
  ) as Promise<{ revision: number; changed: boolean }>;
const grant = (
  revision = 0,
  actions = [actionId],
  expires: string | null = null,
  active = true,
) =>
  scalar(
    "SELECT public.authorization_save_delegation($1,$2,$3,$4::text[],$5::timestamptz,$6)",
    [AUTH_COMPANY_A, AUTH_STAFF, revision, actions, expires, active],
  ) as Promise<{ changed: boolean; delegation: { revision: number } }>;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(authorizationDatabaseFixture());
  for (const name of ["compatibility", "runtime", "delegation"]) {
    const version = {
      compatibility: "010000",
      runtime: "020000",
      delegation: "030000",
    }[name];
    await db.exec(
      readFileSync(
        `supabase/migrations/20290809${version}_action_permissions_${name}.sql`,
        "utf8",
      ),
    );
  }
  await sql("INSERT INTO profiles(id,company_id) VALUES($1,$3),($2,$3)", [
    child,
    peer,
    AUTH_COMPANY_A,
  ]);
  await sql(
    "INSERT INTO user_roles(user_id,role) VALUES($1,'company_staff'),($2,'company_staff')",
    [child, peer],
  );
  await sql(
    "INSERT INTO hr_profili(id,company_id,user_id,responsabile_id,nome,cognome) VALUES($1,$2,$3,NULL,'Responsabile','Test'),($4,$2,$5,$1,'Collega','Test')",
    [rootNode, AUTH_COMPANY_A, AUTH_STAFF, childNode, child],
  );
  await db.exec(`CREATE FUNCTION private.fixture_delegation_capacity(c uuid,s text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT jsonb_build_object('domain_allowed',private.authorization_target_in_company(c,auth.uid()),'legacy_allowed',coalesce((SELECT p.can_view_orders AND p.can_edit_orders AND NOT p.only_assigned FROM public.staff_permissions p WHERE p.user_id=auth.uid() AND p.company_id=c),false))$$;
  REVOKE ALL ON FUNCTION private.fixture_delegation_capacity(uuid,text) FROM PUBLIC,authenticated,anon;
  CREATE FUNCTION private.fixture_grant_capacity(c uuid,u uuid,s text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$SELECT private.authorization_target_in_company(c,u)$$;
  REVOKE ALL ON FUNCTION private.fixture_grant_capacity(uuid,uuid,text) FROM PUBLIC,authenticated,anon;
  UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company','branch','assigned','own'],delegable=true,delegation_check='private.fixture_delegation_capacity(uuid,text)'::regprocedure,grant_check='private.fixture_grant_capacity(uuid,uuid,text)'::regprocedure WHERE action_id='${actionId}';`);
}, 60000);
afterAll(async () => {
  await db?.close();
});

describe("bounded administration delegation", () => {
  it("does not confer management powers from a hierarchy alone", async () => {
    await actor(AUTH_STAFF);
    await expect(save()).rejects.toThrow(/Non puoi/);
  });
  it("allows only the administrator of the correct company to confer a delegation", async () => {
    await actor(AUTH_OTHER_ADMIN);
    await expect(grant()).rejects.toThrow(/Solo un amministratore/);
    await actor(AUTH_STAFF);
    await expect(grant()).rejects.toThrow(/Solo un amministratore/);
  });
  it("rejects expired, unbound, unknown and null actions atomically", async () => {
    await actor(AUTH_ADMIN);
    await expect(grant(0, [actionId], "2000-01-01")).rejects.toThrow(
      /non valida/,
    );
    await expect(grant(0, ["unknown"])).rejects.toThrow(/non disponibili/);
    await expect(grant(0, ["can_view_billing.3"])).rejects.toThrow(
      /non disponibili/,
    );
    await expect(grant(0, [])).rejects.toThrow(/non disponibili/);
  });
  it("records a delegation without rewriting current rights of any worker", async () => {
    await actor(AUTH_ADMIN);
    const result = await grant();
    expect(result.changed).toBe(true);
    expect(result.delegation.revision).toBe(1);
    await owner();
    expect(await scalar("SELECT count(*)::int FROM staff_permissions")).toBe(1);
    expect(
      await scalar(
        "SELECT action_permissions IS NULL AND can_view_orders AND can_edit_orders FROM staff_permissions WHERE user_id=$1",
        [AUTH_STAFF],
      ),
    ).toBe(true);
  });
  it("returns a minimal organization and only the delegates own management grant", async () => {
    await actor(AUTH_STAFF);
    const result = (await scalar(
      "SELECT public.authorization_organization_workspace($1)",
      [AUTH_COMPANY_A],
    )) as {
      people: Record<string, unknown>[];
      delegations: unknown[];
      can_manage_delegations: boolean;
    };
    expect(result.people).toHaveLength(2);
    expect(result.delegations).toHaveLength(1);
    expect(result.can_manage_delegations).toBe(false);
    for (const person of result.people)
      expect(Object.keys(person).sort()).toEqual(
        [
          "id",
          "user_id",
          "nome",
          "cognome",
          "responsabile_id",
          "mansione",
          "reparto",
          "sede_id",
        ].sort(),
      );
  });
  it("lets a manager save a bounded action on an actual descendant with revision checking", async () => {
    await actor(AUTH_STAFF);
    expect((await save()).revision).toBe(1);
    await expect(save()).rejects.toThrow(/Ricarica/);
  });
  it('redacts unrelated modules and account security on both read and save responses',async()=>{
    await owner();await db.exec('BEGIN');
    try{
      await sql("UPDATE staff_permissions SET must_change_password=true,can_view_billing=true,action_permissions=jsonb_set(action_permissions,ARRAY['actions','can_view_billing.3'],$1::jsonb) WHERE user_id=$2",[JSON.stringify({decision:'deny',scope:'legacy'}),child]);
      await actor(AUTH_STAFF);
      const workspace=await scalar('SELECT public.authorization_user_workspace($1,$2)',[AUTH_COMPANY_A,child]) as {revision:number;permissions:Record<string,unknown>;management:{mode:string;editable_actions:string[];allowed_scopes:Record<string,string[]>}};
      expect(workspace.management.mode).toBe('delegate');expect(workspace.management.editable_actions).toEqual([actionId]);
      expect(workspace.management.allowed_scopes[actionId]).not.toContain('company');
      expect(workspace.permissions).not.toHaveProperty('must_change_password');expect(workspace.permissions).not.toHaveProperty('can_view_billing');
      expect(Object.keys((workspace.permissions.action_permissions as {actions:object}).actions)).toEqual([actionId]);
      const result=await save(child,workspace.revision) as unknown as {permissions:Record<string,unknown>};
      expect(result.permissions).not.toHaveProperty('must_change_password');expect(result.permissions).not.toHaveProperty('can_view_billing');
      await owner();expect(await scalar("SELECT action_permissions->'actions'?'can_view_billing.3' FROM staff_permissions WHERE user_id=$1",[child])).toBe(true);
      await actor(AUTH_STAFF);expect(await scalar('SELECT public.authorization_can_manage_team($1)',[AUTH_COMPANY_A])).toBe(true);
      const org=await scalar('SELECT public.authorization_organization_workspace($1)',[AUTH_COMPANY_A]) as {manageable_user_ids:string[]};expect(org.manageable_user_ids).toEqual([child]);
    }finally{await db.exec('ROLLBACK');await owner();}
  });
  it('uses the targets role in this company rather than its administrator role in another',async()=>{
    await owner();await sql('UPDATE profiles SET company_id=$1 WHERE id=$2',['a0000000-0000-4000-8000-000000000002',child]);
    await sql("INSERT INTO user_roles(user_id,role) VALUES($1,'company_admin')",[child]);
    await sql("INSERT INTO multi_company_access(user_id,company_id,access_role,status) VALUES($1,$2,'company_staff','active')",[child,AUTH_COMPANY_A]);
    await actor(AUTH_STAFF);await expect(save(child,1)).resolves.toMatchObject({changed:false});
    await owner();expect(await scalar('SELECT count(*)::int FROM staff_permissions WHERE user_id=$1 AND company_id<>$2',[child,AUTH_COMPANY_A])).toBe(0);
    await sql('UPDATE profiles SET company_id=$1 WHERE id=$2',[AUTH_COMPANY_A,child]);await sql("DELETE FROM user_roles WHERE user_id=$1 AND role='company_admin'",[child]);await sql('DELETE FROM multi_company_access WHERE user_id=$1',[child]);
  });
  it('separates company data scope from the branch of people a manager may administer',async()=>{
    await owner();await db.exec('BEGIN');
    try{
      await actor(AUTH_ADMIN);await scalar("SELECT public.authorization_save_delegation($1,$2,1,$3::text[],NULL,true,'company','branch',$4::uuid[])",[AUTH_COMPANY_A,AUTH_STAFF,[actionId],[]]);
      await actor(AUTH_STAFF);expect((await save(child,1,{},rule('allow','company'))).revision).toBe(2);
      await deniedInTransaction(()=>save(peer));
    }finally{await db.exec('ROLLBACK');await owner();}
  });
  it('does not confuse owned resources with assigned resources or a branch',async()=>{
    await owner();await db.exec('BEGIN');
    try{
      await actor(AUTH_ADMIN);await scalar("SELECT public.authorization_save_delegation($1,$2,1,$3::text[],NULL,true,'company','branch',$4::uuid[])",[AUTH_COMPANY_A,AUTH_STAFF,[actionId],[]]);
      await owner();await sql('UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2',[JSON.stringify({version:1,actions:rule('allow','branch')}),AUTH_STAFF]);
      await actor(AUTH_STAFF);await deniedInTransaction(()=>save(child,1,{},rule('allow','company')));
      await deniedInTransaction(()=>save(child,1,{},rule('allow','own')));
      expect((await save(child,1,{},rule('allow','assigned'))).changed).toBe(true);
    }finally{await db.exec('ROLLBACK');await owner();}
  });
  it('enforces direct reports and explicitly selected descendants separately',async()=>{
    await owner();await db.exec('BEGIN');
    try{
      const intermediary='20000000-0000-4000-8000-000000000033';
      await sql("INSERT INTO hr_profili(id,company_id,user_id,responsabile_id,nome,cognome) VALUES($1,$2,NULL,$3,'Coordinamento','')",[intermediary,AUTH_COMPANY_A,rootNode]);
      await sql('UPDATE hr_profili SET responsabile_id=$1 WHERE id=$2',[intermediary,childNode]);
      await sql("INSERT INTO hr_profili(company_id,user_id,responsabile_id,nome,cognome) VALUES($1,$2,$3,'Collega','Altro')",[AUTH_COMPANY_A,peer,rootNode]);
      await actor(AUTH_ADMIN);await scalar("SELECT public.authorization_save_delegation($1,$2,1,$3::text[],NULL,true,'branch','direct',$4::uuid[])",[AUTH_COMPANY_A,AUTH_STAFF,[actionId],[]]);
      await actor(AUTH_STAFF);await deniedInTransaction(()=>save(child,1));
      await expect(save(peer)).resolves.toMatchObject({changed:true});
      await actor(AUTH_ADMIN);await scalar("SELECT public.authorization_save_delegation($1,$2,2,$3::text[],NULL,true,'branch','selected',$4::uuid[])",[AUTH_COMPANY_A,AUTH_STAFF,[actionId],[child]]);
      await actor(AUTH_STAFF);await expect(save(child,1)).resolves.toMatchObject({changed:false});
      await deniedInTransaction(()=>save(peer,1));
      await deniedInTransaction(()=>scalar('SELECT public.authorization_user_workspace($1,$2)',[AUTH_COMPANY_A,peer]));
      await owner();await sql('UPDATE hr_profili SET responsabile_id=NULL WHERE id=$1',[childNode]);await actor(AUTH_STAFF);
      await deniedInTransaction(()=>save(child,1));
    }finally{await db.exec('ROLLBACK');await owner();}
  });
  it('retains the actual hierarchy through an intermediate HR person without a login',async()=>{
    const intermediate='20000000-0000-4000-8000-000000000003';
    await owner();await sql("INSERT INTO hr_profili(id,company_id,user_id,responsabile_id,nome,cognome) VALUES($1,$2,NULL,$3,'Coordinamento','')",[intermediate,AUTH_COMPANY_A,rootNode]);
    await sql('UPDATE hr_profili SET responsabile_id=$1 WHERE id=$2',[intermediate,childNode]);await actor(AUTH_STAFF);
    const organization=await scalar('SELECT public.authorization_organization_workspace($1)',[AUTH_COMPANY_A]) as {people:{id:string;user_id:string|null}[]};
    expect(organization.people).toHaveLength(3);expect(organization.people.find(person=>person.id===intermediate)?.user_id).toBeNull();
    await expect(save(child,1)).resolves.toMatchObject({changed:false});
    await owner();await sql('UPDATE hr_profili SET responsabile_id=$1 WHERE id=$2',[rootNode,childNode]);await sql('DELETE FROM hr_profili WHERE id=$1',[intermediate]);
  });
  it("does not permit legacy module edits, self elevation, peers or out-of-company targets", async () => {
    await actor(AUTH_STAFF);
    await expect(save(child, 1, { can_edit_orders: true })).rejects.toThrow(
      /Non puoi/,
    );
    await expect(save(AUTH_STAFF)).rejects.toThrow(/Non puoi/);
    await expect(save(peer)).rejects.toThrow(/Non puoi/);
    await expect(save(AUTH_OTHER_ADMIN)).rejects.toThrow(/Non puoi/);
  });
  it("cannot widen a grant to company scope or reset a deny to broad legacy inheritance", async () => {
    await actor(AUTH_STAFF);
    for (const [decision, scope] of [
      ["allow", "company"],
      ["allow", "legacy"],
      ["inherit", "legacy"],
    ])
      await expect(save(child, 1, {}, rule(decision, scope))).rejects.toThrow(
        /Non puoi/,
      );
    await expect(
      save(
        child,
        1,
        {},
        { "can_view_billing.3": { decision: "deny", scope: "legacy" } },
      ),
    ).rejects.toThrow(/Non puoi/);
  });
  it("does not allow modifying an administrator even when HR lists them below the manager", async () => {
    await owner();
    await sql(
      "INSERT INTO user_roles(user_id,role) VALUES($1,'company_admin')",
      [child],
    );
    await actor(AUTH_STAFF);
    await expect(save(child, 1)).rejects.toThrow(/Non puoi/);
    await owner();
    await sql(
      "DELETE FROM user_roles WHERE user_id=$1 AND role='company_admin'",
      [child],
    );
  });
  it("cannot grant an activity the manager has lost or holds only for assigned resources", async () => {
    await owner();
    await sql(
      "UPDATE staff_permissions SET can_edit_orders=false WHERE user_id=$1",
      [AUTH_STAFF],
    );
    await actor(AUTH_STAFF);
    await expect(save(child, 1)).rejects.toThrow(/Non puoi/);
    await owner();
    await sql(
      "UPDATE staff_permissions SET can_edit_orders=true,only_assigned=true WHERE user_id=$1",
      [AUTH_STAFF],
    );
    await actor(AUTH_STAFF);
    await expect(save(child, 1)).rejects.toThrow(/Non puoi/);
    await owner();
    await sql(
      "UPDATE staff_permissions SET only_assigned=false,action_permissions=$1::jsonb WHERE user_id=$2",
      [
        JSON.stringify({ version: 1, actions: rule("deny", "legacy") }),
        AUTH_STAFF,
      ],
    );
    await actor(AUTH_STAFF);
    await expect(save(child, 1)).rejects.toThrow(/Non puoi/);
    await owner();
    await sql(
      "UPDATE staff_permissions SET action_permissions=NULL WHERE user_id=$1",
      [AUTH_STAFF],
    );
  });
  it("immediately rechecks organization moves and current blocking", async () => {
    await owner();
    await sql("UPDATE hr_profili SET responsabile_id=NULL WHERE id=$1", [
      childNode,
    ]);
    await actor(AUTH_STAFF);
    await expect(save(child, 1)).rejects.toThrow(/Non puoi/);
    await owner();
    await sql("UPDATE hr_profili SET responsabile_id=$1 WHERE id=$2", [
      rootNode,
      childNode,
    ]);
    await sql("UPDATE profiles SET is_blocked=true WHERE id=$1", [AUTH_STAFF]);
    await actor(AUTH_STAFF);
    await expect(save(child, 1)).rejects.toThrow(/Non puoi/);
    await owner();
    await sql("UPDATE profiles SET is_blocked=false WHERE id=$1", [AUTH_STAFF]);
  });
  it("respects read-only management even when an edit would only remove another persons access", async () => {
    await owner();
    await sql(
      "UPDATE staff_permissions SET sola_lettura=true WHERE user_id=$1",
      [AUTH_STAFF],
    );
    await actor(AUTH_STAFF);
    await expect(save(child, 1, {}, rule("deny", "legacy"))).rejects.toThrow(
      /Non puoi/,
    );
    await owner();
    await sql(
      "UPDATE staff_permissions SET sola_lettura=false WHERE user_id=$1",
      [AUTH_STAFF],
    );
  });
  it("rejects stale changes and emits no audit or revision update for an unchanged delegation", async () => {
    await actor(AUTH_ADMIN);
    await expect(grant(0)).rejects.toThrow(/Ricarica/);
    const count = await scalar(
      "SELECT count(*)::int FROM authorization_permission_audit",
    );
    expect((await grant(1)).changed).toBe(false);
    expect(
      await scalar("SELECT count(*)::int FROM authorization_permission_audit"),
    ).toBe(count);
  });
  it("revokes management immediately without silently rewriting prior approved user configurations", async () => {
    await actor(AUTH_ADMIN);
    expect((await grant(1, [actionId], null, false)).delegation.revision).toBe(
      2,
    );
    await actor(AUTH_STAFF);
    await expect(save(child, 1)).rejects.toThrow(/Non puoi/);
    await owner();
    expect(
      await scalar(
        "SELECT action_permissions_revision FROM staff_permissions WHERE user_id=$1",
        [child],
      ),
    ).toBe(1);
  });
  it("prevents a manager from reissuing or subdelegating its administration grant", async () => {
    await actor(AUTH_STAFF);
    await expect(grant(2, [actionId], null, true)).rejects.toThrow(
      /Solo un amministratore/,
    );
    await expect(
      sql("UPDATE private.authorization_delegations SET active=true"),
    ).rejects.toThrow(/permission denied/);
  });
});
