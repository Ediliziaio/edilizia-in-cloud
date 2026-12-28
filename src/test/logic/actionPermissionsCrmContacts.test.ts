import { afterAll, beforeAll, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { authorizationCrmContactsDatabase } from "../fixtures/authorizationCrmContacts";
let db: PGlite;
const id = (n: number) =>
  `af260000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const C = id(1),
  FOREIGN = id(2),
  ADMIN = id(3),
  USER = id(4),
  OTHER = id(5),
  PUBLIC = id(6),
  PRIVATE = id(7),
  PIPE = id(8), FOREIGN_CONTACT=id(9);
const q = (sql: string, args: unknown[] = []) =>
  db.query<Record<string, unknown>>(sql, args);
const v = async (sql: string, args: unknown[] = []) =>
  Object.values((await q(sql, args)).rows[0])[0];
const as = async (user = USER) => {
  await db.exec("RESET ROLE");
  await q("SELECT set_config('request.jwt.claim.sub',$1,true)", [user]);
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
async function rule(n: number, decision = "allow", scope = "company") {
  await as(ADMIN);
  const rev = await v(
    "SELECT action_permissions_revision FROM staff_permissions WHERE user_id=$1 AND company_id=$2",
    [USER, C],
  );
  await v("SELECT authorization_save_user($1,$2,$3,'{}',$4::jsonb)", [
    C,
    USER,
    rev,
    JSON.stringify({
      ["can_view_marketing_contacts." + n]: { decision, scope },
    }),
  ]);
  await as();
}
beforeAll(async () => {
  db = await authorizationCrmContactsDatabase();
  await q("INSERT INTO companies(id)VALUES($1),($2)", [C, FOREIGN]);
  await q("INSERT INTO profiles(id,company_id)VALUES($1,$4),($2,$4),($3,$4)", [
    ADMIN,
    USER,
    OTHER,
    C,
  ]);
  await q(
    "INSERT INTO user_roles(user_id,role)VALUES($1,'company_admin'),($2,'company_staff'),($3,'company_staff')",
    [ADMIN, USER, OTHER],
  );
  await q(
    "INSERT INTO staff_permissions(user_id,company_id,can_view_marketing_contacts,can_edit_marketing_contacts,can_view_orders,can_view_marketing_opportunities,can_edit_marketing_opportunities,can_edit_marketing,can_view_marketing)VALUES($1,$2,false,false,false,false,false,false,false)",
    [USER, C],
  );
  await q(
    "INSERT INTO company_feature_overrides(company_id,feature_key,is_enabled)VALUES($1,'crm_advanced_access',true)",
    [C],
  );
  await q(
    "INSERT INTO marketing_pipelines(id,company_id,name)VALUES($1,$2,'Private')",
    [PIPE, C],
  );
  await q(
    "INSERT INTO marketing_contacts(id,company_id,assigned_to,first_name,email)VALUES($1,$3,$4,'Public source','public@example.test'),($2,$3,$4,'Private source','private@example.test')",
    [PUBLIC, PRIVATE, C, USER],
  );
  await q("INSERT INTO marketing_contacts(id,company_id,first_name)VALUES($1,$2,'Foreign source')",[FOREIGN_CONTACT,FOREIGN]);
  await q(
    "UPDATE marketing_contacts SET commercial_pipeline_id=$1 WHERE id=$2",
    [PIPE, PRIVATE],
  );
  await db.exec("BEGIN");
  await as(ADMIN);
  await v(
    "SELECT commercial_save_resource_access($1,'pipeline',$2,'{\"mode\":\"admin\"}')",
    [C, PIPE],
  );
  await db.exec("COMMIT;RESET ROLE");
}, 60000);
afterAll(async () => {
  await db?.close();
});
it(
  "NULL keeps both native read and write paths without adding a coarse permission",
  run(async () => {
    await as();
    expect(
      await v("SELECT authorization_crm_record($1,'contacts',$2)", [C, PUBLIC]),
    ).toBe(null);
    expect(
      await v(
        "SELECT authorization_crm_modify($1,'contacts',$2,'{\"first_name\":\"Unused\"}')",
        [C, PUBLIC],
      ),
    ).toBe(null);
    await db.exec("RESET ROLE");
    expect(
      await v("SELECT first_name FROM marketing_contacts WHERE id=$1", [
        PUBLIC,
      ]),
    ).toBe("Public source");
  }),
);
it(
  "positive read1 consults the real public source and never opens a private pipeline",
  run(async () => {
    await rule(1);
    expect(await v("SELECT count(*)::int FROM marketing_contacts")).toBe(0);
    expect(
      await v("SELECT authorization_crm_record($1,'contacts',$2)", [C, PUBLIC]),
    ).toMatchObject({ id: PUBLIC, first_name: "Public source" });
    await expect(
      q("SELECT authorization_crm_record($1,'contacts',$2)", [C, PRIVATE]),
    ).rejects.toMatchObject({ code: "42501" });
  }),
);
it(
  "positive modify3 writes through actual source/trigger guards without coarse CRM flags",
  run(async () => {
    await rule(3);
    expect(
      await v(
        "SELECT authorization_crm_modify($1,'contacts',$2,'{\"first_name\":\"Changed through finite command\"}')",
        [C, PUBLIC],
      ),
    ).toMatchObject({
      id: PUBLIC,
      first_name: "Changed through finite command",
    });
    await db.exec("RESET ROLE");
    expect(
      await v(
        "SELECT can_edit_marketing_contacts FROM staff_permissions WHERE user_id=$1",
        [USER],
      ),
    ).toBe(false);
  }),
);
it(
  "deny3 blocks mutation and rollback leaves the original source intact",
  run(async () => {
    await rule(3, "deny");
    await db.exec("SAVEPOINT denied");
    await expect(
      q(
        "SELECT authorization_crm_modify($1,'contacts',$2,'{\"first_name\":\"Must not write\"}')",
        [C, PUBLIC],
      ),
    ).rejects.toMatchObject({ code: "42501" });
    await db.exec("ROLLBACK TO SAVEPOINT denied;RESET ROLE");
    expect(
      await v("SELECT first_name FROM marketing_contacts WHERE id=$1", [
        PUBLIC,
      ]),
    ).toBe("Public source");
  }),
);
it(
  "read-only modify grant retains its finite form source and cannot write",
  run(async () => {
    await rule(3);
    await db.exec("RESET ROLE");
    await q("UPDATE staff_permissions SET sola_lettura=true WHERE user_id=$1", [
      USER,
    ]);
    await as();
    expect(
      await v("SELECT authorization_crm_record($1,'contacts',$2,'modify')", [
        C,
        PUBLIC,
      ]),
    ).toMatchObject({ id: PUBLIC });
    await expect(
      q(
        "SELECT authorization_crm_modify($1,'contacts',$2,'{\"first_name\":\"Denied\"}')",
        [C, PUBLIC],
      ),
    ).rejects.toMatchObject({ code: "42501" });
  }),
);
it(
  "native assigned-only source remains decisive for a new company grant",
  run(async () => {
    await rule(1);
    await db.exec("RESET ROLE");
    await q(
      "UPDATE staff_permissions SET only_assigned=true WHERE user_id=$1",
      [USER],
    );
    await q("UPDATE marketing_contacts SET assigned_to=$1 WHERE id=$2", [
      OTHER,
      PUBLIC,
    ]);
    await as();
    await expect(
      q("SELECT authorization_crm_record($1,'contacts',$2)", [C, PUBLIC]),
    ).rejects.toMatchObject({ code: "42501" });
  }),
);
it(
  "foreign tenant, assignment changes and caller-selected tables cannot pass the adapter",
  run(async () => {
    await rule(3);
    await db.exec("SAVEPOINT foreign_request");
    await expect(
      q(
        "SELECT authorization_crm_modify($1,'contacts',$2,'{\"first_name\":\"Foreign\"}')",
        [C, FOREIGN_CONTACT],
      ),
    ).rejects.toMatchObject({ code: "42501" });
    await db.exec("ROLLBACK TO SAVEPOINT foreign_request");
    await expect(
      q("SELECT authorization_crm_modify($1,'contacts',$2,$3::jsonb)", [
        C,
        PUBLIC,
        JSON.stringify({ assigned_to: OTHER }),
      ]),
    ).rejects.toMatchObject({ code: "22023" });
  }),
);

it('deny read1 narrows every native contact reader while inherited readers keep their native output',run(async()=>{
 await db.exec('RESET ROLE');await q('UPDATE staff_permissions SET can_view_marketing_contacts=true WHERE user_id=$1 AND company_id=$2',[USER,C]);await as();
 const ids=async(sql:string)=>(await q(sql,[C])).rows.map(r=>r.id).sort();
 const readers=async()=>({search:await ids("SELECT id FROM marketing_contacts_cerca('source',$1,50,0)"),
  email:await ids("SELECT id FROM contatti_per_email($1,ARRAY['public@example.test'])"),
  groups:await ids("SELECT id FROM marketing_contatti_dei_gruppi($1,'[]'::jsonb)")});
 const before=await readers();
 expect(before.search).toContain(PUBLIC);expect(before.email).toEqual([PUBLIC]);expect(before.groups).toContain(PUBLIC);
 expect([...before.search,...before.email,...before.groups]).not.toContain(FOREIGN_CONTACT);
 await rule(1,'deny');
 expect(await readers()).toEqual({search:[],email:[],groups:[]});
 expect(await ids("SELECT id FROM authorization_crm_contacts_groups($1,'[]'::jsonb)")).toEqual([]);
}));
// Production appointments_lettura_authenticated reads marketing_contacts only in its
// "I am that contact" e-mail branch: staff read appointments through the calendar
// branch, so a contacts.1 denial must hide the contact, never the staff calendar.
it('deny read1 hides the contact but keeps a contact-linked appointment readable',run(async()=>{
 await db.exec('RESET ROLE');await q('UPDATE staff_permissions SET can_view_marketing_contacts=true WHERE user_id=$1 AND company_id=$2',[USER,C]);
 const APPOINTMENT=id(40);await q("INSERT INTO appointments(id,company_id,contact_id,title)VALUES($1,$2,$3,'Sopralluogo')",[APPOINTMENT,C,PUBLIC]);
 await as();
 expect(await v('SELECT count(*)::int FROM marketing_contacts WHERE id=$1',[PUBLIC])).toBe(1);
 expect(await v('SELECT count(*)::int FROM appointments WHERE id=$1',[APPOINTMENT])).toBe(1);
 await rule(1,'deny');
 expect(await v('SELECT count(*)::int FROM marketing_contacts WHERE id=$1',[PUBLIC])).toBe(0);
 expect((await q('SELECT contact_id,title FROM appointments WHERE id=$1',[APPOINTMENT])).rows).toEqual([{contact_id:PUBLIC,title:'Sopralluogo'}]);
}));

it('private contact modification requires its native pipeline ACL but never a values grant',run(async()=>{
 await db.exec('RESET ROLE');await q('UPDATE staff_permissions SET can_view_marketing_opportunities=true,can_edit_marketing_opportunities=true WHERE user_id=$1',[USER]);await as(ADMIN);
 await v("SELECT commercial_save_resource_access($1,'pipeline',$2,$3::jsonb)",[C,PIPE,JSON.stringify({mode:'users',grants:[{subject_type:'user',subject_id:USER,effect:'allow',actions:['view','view_opportunities','edit']}]})]);
 await rule(3);const row=await v("SELECT authorization_crm_modify($1,'contacts',$2,'{\"first_name\":\"Private authorized change\"}')",[C,PRIVATE]);expect(row).toMatchObject({id:PRIVATE,first_name:'Private authorized change'});expect(row).not.toHaveProperty('value');expect(row).not.toHaveProperty('commercial_pipeline_id');
}));
it('the real native registry keeps raw/rls classes and all global implementations unchanged',run(async()=>{
 await db.exec('RESET ROLE');expect(await v('SELECT count(*)::int FROM private.commercial_rpc_versions')).toBeGreaterThan(0);
 const entry=await v('SELECT to_regprocedure(signature)::oid::text FROM private.commercial_rpc_versions ORDER BY signature LIMIT 1') as string;
 expect(await v("SELECT prosecdef FROM pg_proc WHERE pronamespace='private'::regnamespace AND proname=$1",['commercial_raw_rpc_'+entry])).toBe(true);
 expect(await v("SELECT prosecdef FROM pg_proc WHERE pronamespace='private'::regnamespace AND proname=$1",['commercial_rls_rpc_'+entry])).toBe(false);
 expect(await v("SELECT prosrc LIKE'%commercial_rls_rpc_%'FROM pg_proc WHERE oid=$1::oid",[entry])).toBe(true);
 // The native predicate is intentionally exempt from the factory whitelist.
 expect(await v("SELECT prosecdef FROM pg_proc WHERE oid='public.contatti_seguiti_da_me()'::regprocedure")).toBe(true);
 expect(await v('SELECT count(*)::int FROM private.crm_native_before b JOIN pg_proc p ON p.oid=b.oid WHERE md5(p.prosrc)IS DISTINCT FROM b.hash OR p.proacl IS DISTINCT FROM b.proacl OR p.prosecdef IS DISTINCT FROM b.prosecdef')).toBe(0);
}));

it('creation2 uses a finite plain source and does not allow assignment or a commercial parent',run(async()=>{await rule(2);const created=await v("SELECT authorization_crm_contact_create($1,'{\"first_name\":\"New source\"}')",[C]);expect(created).toMatchObject({first_name:'New source',assigned_to:USER});await expect(q("SELECT authorization_crm_contact_create($1,$2::jsonb)",[C,JSON.stringify({first_name:'Bad',commercial_pipeline_id:PIPE})])).rejects.toMatchObject({code:'22023'});}));
it('assignment4 is distinct from ordinary modification and validates the real recipient tenant',run(async()=>{await rule(4);expect(await v("SELECT authorization_crm_contact_assign($1,$2,$3::jsonb)",[C,PUBLIC,JSON.stringify({assigned_to:OTHER})])).toMatchObject({assigned_to:OTHER});await expect(q("SELECT authorization_crm_contact_assign($1,$2,$3::jsonb)",[C,PUBLIC,JSON.stringify({assigned_to:id(99)})])).rejects.toMatchObject({code:'42501'});}));
it('readonly3 gets a finite list source without direct raw access',run(async()=>{await rule(3);await db.exec('RESET ROLE');await q('UPDATE staff_permissions SET sola_lettura=true WHERE user_id=$1',[USER]);await as();expect((await q("SELECT id FROM authorization_crm_contacts($1,'modify')",[C])).rows).toEqual([{id:PUBLIC}]);expect(await v('SELECT count(*)::int FROM marketing_contacts')).toBe(0);}));
it('raw native mutation triggers honor deny even when an existing writer has coarse access',run(async()=>{await rule(3,'deny');await db.exec('RESET ROLE');await q('UPDATE staff_permissions SET can_edit_marketing_contacts=true,can_view_marketing_contacts=true WHERE user_id=$1',[USER]);await as();await expect(q("UPDATE marketing_contacts SET first_name='Bypass' WHERE id=$1",[PUBLIC])).rejects.toMatchObject({code:'42501'});}));

it('delete7 is finite, checks the real private descendant graph and is atomic for the whole requested set',run(async()=>{await rule(7);await db.exec('SAVEPOINT deletion');await expect(q("SELECT authorization_crm_contacts_delete($1,$2::uuid[])",[C,[PUBLIC,PRIVATE]])).rejects.toMatchObject({code:'42501'});await db.exec('ROLLBACK TO SAVEPOINT deletion;RESET ROLE');expect(await v('SELECT count(*)::int FROM marketing_contacts WHERE id=ANY($1::uuid[])',[[PUBLIC,PRIVATE]])).toBe(2);await as();expect(await v('SELECT authorization_crm_contacts_delete($1,$2::uuid[])',[C,[PUBLIC]])).toBe(1);}));
it('delete7 cannot detach an existing child that the native user cannot update',run(async()=>{await rule(7);await db.exec('RESET ROLE');await q('INSERT INTO quotes(id,company_id,contact_id)VALUES($1,$2,$3)',[id(30),C,PUBLIC]);await as();await db.exec('SAVEPOINT deletion');await expect(q('SELECT authorization_crm_contacts_delete($1,$2::uuid[])',[C,[PUBLIC]])).rejects.toMatchObject({code:'42501'});await db.exec('ROLLBACK TO SAVEPOINT deletion;RESET ROLE');expect(await v('SELECT contact_id FROM quotes WHERE id=$1',[id(30)])).toBe(PUBLIC);expect(await v('SELECT count(*)::int FROM marketing_contacts WHERE id=$1',[PUBLIC])).toBe(1);}));
it('import5: native writer imports by default; an explicit deny closes every import gate, other companies untouched',run(async()=>{
 await db.exec('RESET ROLE');await q('UPDATE staff_permissions SET can_edit_marketing_contacts=true,can_view_marketing_contacts=true WHERE user_id=$1',[USER]);await as();
 expect(await v("SELECT puo_gestire_importazione($1,'contatti')",[C])).toBe(true);
 expect(await v('SELECT authorization_crm_import_check($1)',[C])).toBe(true);
 await rule(5,'deny');
 expect(await v("SELECT puo_gestire_importazione($1,'contatti')",[C])).toBe(false);
 expect(await v("SELECT puo_gestire_importazione($1,'opportunita')",[C])).toBe(false);
 expect(await v('SELECT authorization_crm_import_check($1)',[C])).toBe(false);
 await as(ADMIN);expect(await v("SELECT puo_gestire_importazione($1,'contatti')",[C])).toBe(true);
}));
it('import5: the overlay never widens — allow without the native writer still cannot manage imports',run(async()=>{
 await db.exec('RESET ROLE');await q("UPDATE private.authorization_actions SET binding_ready=true WHERE action_id='can_view_marketing_contacts.5'");await rule(5);
 expect(await v("SELECT puo_gestire_importazione($1,'contatti')",[C])).toBe(false);
 expect(await v('SELECT authorization_crm_import_check($1)',[C])).toBe(true);
}));
it('import5: the check is not callable anonymously and needs an identity',run(async()=>{
 await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub','',true)");await db.exec('SET LOCAL ROLE authenticated');
 expect(await v('SELECT authorization_crm_import_check($1)',[C])).toBe(false);
 await db.exec('RESET ROLE;SET LOCAL ROLE anon');await db.exec('SAVEPOINT anon');await expect(q('SELECT authorization_crm_import_check($1)',[C])).rejects.toMatchObject({code:'42501'});await db.exec('ROLLBACK TO SAVEPOINT anon');
}));

it('modify3 salva «non contattare», consenso e lingua: gli stessi campi che manda la scheda',run(async()=>{
 await rule(3);
 for(const patch of [{optout_email:true,optout_at:'2026-12-28T08:00:00Z'},{optout_reason:'Ha chiesto di non essere chiamato'},{marketing_consent:true,marketing_consent_at:'2026-12-28T08:00:00Z',marketing_consent_source:'manuale'},{preferred_language:'romeno'}]){
  const row=await v("SELECT authorization_crm_modify($1,'contacts',$2,$3::jsonb)",[C,PUBLIC,JSON.stringify(patch)]) as Record<string,unknown>;
  for(const campo of Object.keys(patch))expect(row,campo).toHaveProperty(campo);
 }
}));
it('ogni campo che la scheda del contatto scrive è fra quelli ammessi',run(async()=>{
 await db.exec('RESET ROLE');
 const ammessi=await v("SELECT edit_fields FROM private.authorization_crm_resources WHERE resource='contacts'") as string[];
 const scheda=readFileSync('src/pages/azienda/marketing/MarketingContactDetail.tsx','utf8');
 const dnd=readFileSync('src/components/marketing/ContactDndTab.tsx','utf8');
 const campi=new Set([...scheda.matchAll(/updateField\.mutate\(\{ field: "([a-z_]+)"/g),...dnd.matchAll(/(?:onUpdate\("|field: "|\{ )([a-z]+_[a-z_]+)(?:"|:)/g),...dnd.matchAll(/^\s+(marketing_[a-z_]+):/gm)].map(m=>m[1]));
 for(const assegnazione of ['assigned_to','call_center_id','follower_id'])campi.delete(assegnazione);
 expect(campi.size).toBeGreaterThan(20);expect(campi).toContain('optout_at');expect(campi).toContain('marketing_consent_source');
 expect([...campi].filter(c=>!ammessi.includes(c))).toEqual([]);
}));
it('creation2 salva i campi personalizzati nella stessa transazione, con i controlli della creazione normale',run(async()=>{
 await db.exec('RESET ROLE');
 await q("INSERT INTO marketing_custom_fields(id,company_id,name,object_type,is_required)VALUES($1,$2,'Origine','contact',true),($3,$4,'Altrui','contact',false)",[id(40),C,id(41),FOREIGN]);
 await rule(2);
 const crea=(extra?:object)=>v('SELECT authorization_crm_contact_create($1,$2::jsonb)',[C,JSON.stringify({first_name:'Con campi',...(extra?{valori_extra:extra}:{})})]);
 for(const [extra,errore] of [[undefined,'Campo obbligatorio: Origine'],[{[id(40)]:'Fiera',[id(41)]:'x'},'Campo contatto non disponibile']] as const){
  await db.exec('SAVEPOINT prova');await expect(crea(extra)).rejects.toThrow(errore);await db.exec('ROLLBACK TO SAVEPOINT prova');
 }
 const creato=await crea({[id(40)]:'Fiera'}) as {id:string};
 await db.exec('RESET ROLE');
 expect((await q('SELECT field_id,value FROM marketing_contact_field_values WHERE contact_id=$1',[creato.id])).rows).toEqual([{field_id:id(40),value:'Fiera'}]);
}));
