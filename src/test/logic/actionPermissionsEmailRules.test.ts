import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { authorizationEmailRulesDatabase } from "../fixtures/authorizationEmailRulesDatabase";
import { EMAIL_TEST_OUTBOX as O } from "../fixtures/authorizationEmailDatabase";
import {
  AUTH_ADMIN as ADMIN,
  AUTH_COMPANY_A as A,
  AUTH_COMPANY_B as B,
  AUTH_STAFF as U,
} from "../fixtures/authorizationDatabase";
let db: PGlite;
const C = "10000000-0000-4000-8000-000000000004",
  I = "ef800000-0000-4000-8000-000000000001";
const query = (sql: string, args: unknown[] = []) =>
  db.query<Record<string, unknown>>(sql, args);
const value = async (sql: string, args: unknown[] = []) =>
  Object.values((await query(sql, args)).rows[0])[0];
const as = async (user = U, role = "authenticated") => {
  await db.exec("RESET ROLE");
  await query("SELECT set_config('request.jwt.claim.sub',$1,true)", [user]);
  await db.exec(`SET LOCAL ROLE ${role}`);
};
const run = (fn: () => Promise<void>) => async () => {
  await db.exec("RESET ROLE;BEGIN");
  try {
    await fn();
  } finally {
    await db.exec("ROLLBACK;RESET ROLE");
  }
};
const grant = async (target = U) => {
  await as(ADMIN);
  const rev = await value(
    "SELECT action_permissions_revision FROM public.staff_permissions WHERE user_id=$1 AND company_id=$2",
    [target, A],
  );
  await query(
    "SELECT public.authorization_save_user($1,$2,$3,'{}',$4::jsonb)",
    [
      A,
      target,
      rev,
      JSON.stringify({
        "email_operativa.11": { decision: "allow", scope: "company" },
      }),
    ],
  );
  await as(target);
};
const command = (
  kind: string,
  id: string | null,
  input: Record<string, unknown> = {},
) =>
  value("SELECT public.authorization_email_sequence_command($1,$2,$3::jsonb)", [
    kind,
    id,
    JSON.stringify(input),
  ]);
const save = async (input: Record<string, unknown> = {}) => {
  const r = await command("save", null, {
    company_id: A,
    nome: "Synthetic sequence",
    tipo: "altro",
    step: [{
      offset_giorni: 0,
      oggetto: "Native subject",
      corpo_template: "Synthetic body",
    }],
    ...input,
  }) as { id: string };
  return r.id;
};
beforeAll(async () => {
  db = await authorizationEmailRulesDatabase();
  await db.exec(
    `UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'],delegable=true,grant_check='private.authorization_email_settings_eligible(uuid,uuid,text)'::regprocedure,delegation_check='private.authorization_email_rules_capacity(uuid,text)'::regprocedure WHERE action_id='email_operativa.11';UPDATE public.staff_permissions SET can_view_marketing_email=false WHERE user_id='${U}';`,
  );
}, 30_000);
afterAll(async () => {
  await db?.close();
});
describe("finite rule and sequence grants", () => {
  it(
    "keeps origins and native implementation clones private and checks service-only",
    run(async () => {
      expect(
        await value(
          "SELECT has_table_privilege('authenticated','private.authorization_email_sequence_origins','SELECT')",
        ),
      ).toBe(false);
      expect(
        await value(
          "SELECT has_function_privilege('authenticated','private.authorization_email_sequence_enroll(uuid,text,text,uuid,text,uuid,jsonb,timestamptz,uuid)','EXECUTE')",
        ),
      ).toBe(false);
      expect(
        await value(
          "SELECT has_function_privilege('authenticated','public.authorization_email_sequence_execution_check(uuid,uuid,uuid)','EXECUTE')",
        ),
      ).toBe(false);
      expect(
        await value(
          "SELECT has_function_privilege('anon','public.authorization_email_sequence_command(text,uuid,jsonb)','EXECUTE')",
        ),
      ).toBe(false);
    }),
  );
  it(
    "does not grant a new sequence API without an explicit rule",
    run(async () => {
      await as();
      await expect(save()).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "keeps real routing-rule CRUD RLS without a marketing prerequisite",
    run(async () => {
      await grant();
      const id = await value(
        "INSERT INTO public.email_regole(company_id,nome,origine,stato,priorita,combinatore,condizioni,azioni)VALUES($1,'Native rule','manuale','attiva',100,'AND','[]','[]')RETURNING id",
        [A],
      );
      await query(
        "UPDATE public.email_regole SET stato='disattivata' WHERE id=$1",
        [id],
      );
      expect(
        await value("SELECT stato FROM public.email_regole WHERE id=$1", [id]),
      ).toBe("disattivata");
      await query("DELETE FROM public.email_regole WHERE id=$1", [id]);
      expect(await value("SELECT count(*)::int FROM public.email_regole")).toBe(
        0,
      );
    }),
  );
  it(
    "creates a private owned sequence and preserves the native approval boundary",
    run(async () => {
      await grant();
      const id = await save({ created_by: C, attiva: true });
      const rows = (await query(
        "SELECT * FROM public.authorization_email_sequence_list($1,'sequence')",
        [A],
      )).rows;
      expect(rows).toHaveLength(1);
      await db.exec("SAVEPOINT native_denial");
      await expect(
        command("enroll", id, { destinatario: "recipient@example.test" }),
      ).rejects.toMatchObject({ message: "sequenza_non_attiva" });
      await db.exec("ROLLBACK TO native_denial");
      expect(await command("approve", id, { attiva: true })).toMatchObject({
        attiva: true,
        approvata_da: U,
        created_by: U,
      });
      expect(
        await command("enroll", id, { destinatario: "recipient@example.test" }),
      ).toMatchObject({ company_id: A, created_by: U, stato: "attiva" });
      expect(await value("SELECT public.is_email_staff_interno()")).toBe(false);
      expect(await value("SELECT count(*)::int FROM public.sequenze")).toBe(0);
    }),
  );
  it(
    "never adopts a colleague's sender connection or tenant",
    run(async () => {
      await grant();
      await db.exec("RESET ROLE");
      const conn = await value(
        "SELECT id FROM public.email_oauth_connections WHERE user_id<>$1 LIMIT 1",
        [U],
      );
      await as();
      await db.exec("SAVEPOINT wrong_sender");
      await expect(save({ oauth_connection_id: conn })).rejects.toMatchObject({
        code: "42501",
      });
      await db.exec("ROLLBACK TO wrong_sender");
      await expect(save({ company_id: B })).rejects.toMatchObject({
        code: "42501",
      });
    }),
  );
  it(
    "does not create a linked document/thread source from untrusted input",
    run(async () => {
      await grant();
      const id = await save();
      await command("approve", id, { attiva: true });
      await expect(
        command("enroll", id, {
          destinatario: "recipient@example.test",
          entita_tipo: "scadenza",
          entita_id: I,
        }),
      ).rejects.toMatchObject({ code: "22023" });
    }),
  );
  it(
    "preserves terminal opt-out/bounce native states",
    run(async () => {
      await grant();
      const id = await save();
      await command("approve", id, { attiva: true });
      const e = await command("enroll", id, {
        destinatario: "recipient@example.test",
      }) as { id: string };
      await db.exec("RESET ROLE");
      await query(
        "UPDATE public.sequenze_esecuzioni SET stato='opt_out' WHERE id=$1",
        [e.id],
      );
      await as();
      await expect(command("run", e.id, { stato: "attiva" })).rejects
        .toMatchObject({ message: "esecuzione_non_riavviabile" });
    }),
  );
  it(
    "requires the persisted delivery result before advancing a manual send",
    run(async () => {
      await grant();
      const id = await save();
      await command("approve", id, { attiva: true });
      const e = await command("enroll", id, {
        destinatario: "recipient@example.test",
      }) as { id: string };
      await db.exec("RESET ROLE");
      const conn = await value(
        "SELECT oauth_connection_id FROM public.sequenze_esecuzioni WHERE id=$1",
        [e.id],
      );
      await query(
        "UPDATE public.email_outbox SET oauth_connection_id=$1,status='draft' WHERE id=$2",
        [conn, O],
      );
      await query(
        "INSERT INTO public.sequenze_invii(id,esecuzione_id,sequenza_id,company_id,step_index,outbox_id,stato)VALUES($1,$2,$3,$4,0,$5,'in_attesa_conferma')",
        [I, e.id, id, A, O],
      );
      await as();
      await db.exec("SAVEPOINT pending_send");
      await expect(command("send", I, { azione: "inviato" })).rejects
        .toMatchObject({ code: "42501" });
      await db.exec("ROLLBACK TO pending_send;RESET ROLE");
      await query("UPDATE public.email_outbox SET status='sent' WHERE id=$1", [
        O,
      ]);
      await as();
      expect(await command("send", I, { azione: "inviato" })).toMatchObject({
        stato: "completata",
      });
    }),
  );
  it(
    "rechecks service execution and actual delivery after revocation, including inherit",
    run(async () => {
      await grant();
      const id = await save();
      await command("approve", id, { attiva: true });
      const e = await command("enroll", id, {
        destinatario: "recipient@example.test",
      }) as { id: string };
      await db.exec("RESET ROLE");
      const conn = await value(
        "SELECT oauth_connection_id FROM public.sequenze_esecuzioni WHERE id=$1",
        [e.id],
      );
      await query(
        "UPDATE public.email_outbox SET oauth_connection_id=$1 WHERE id=$2",
        [conn, O],
      );
      await query(
        "INSERT INTO public.sequenze_invii(id,esecuzione_id,sequenza_id,company_id,step_index,outbox_id,stato)VALUES($1,$2,$3,$4,0,$5,'in_attesa_conferma')",
        [I, e.id, id, A, O],
      );
      await as("", "service_role");
      expect(
        await value(
          "SELECT public.authorization_email_sequence_execution_check($1,$2,$3)",
          [A, e.id, conn],
        ),
      ).toBe(true);
      expect(
        await value("SELECT public.authorization_email_delivery_check($1,$2)", [
          A,
          O,
        ]),
      ).toBe(true);
      await db.exec("RESET ROLE");
      await query(
        "UPDATE public.staff_permissions SET action_permissions=action_permissions#-'{actions,email_operativa.11}' WHERE user_id=$1 AND company_id=$2",
        [U, A],
      );
      await as("", "service_role");
      expect(
        await value(
          "SELECT public.authorization_email_sequence_execution_check($1,$2,$3)",
          [A, e.id, conn],
        ),
      ).toBe(false);
      expect(
        await value("SELECT public.authorization_email_delivery_check($1,$2)", [
          A,
          O,
        ]),
      ).toBe(false);
    }),
  );
  it(
    "editing deactivates approval and a stopped source cannot be delivered from a warm cron cache",
    run(async () => {
      await grant();
      const id = await save();
      await command("approve", id, { attiva: true });
      const e = await command("enroll", id, {
        destinatario: "recipient@example.test",
      }) as { id: string };
      await command("save", id, {
        nome: "Updated",
        tipo: "altro",
        step: [{ oggetto: "Edited", corpo_template: "Edited" }],
      });
      await db.exec("RESET ROLE");
      const conn = await value(
        "SELECT oauth_connection_id FROM public.sequenze WHERE id=$1",
        [id],
      );
      await as("", "service_role");
      expect(
        await value(
          "SELECT public.authorization_email_sequence_execution_check($1,$2,$3)",
          [A, e.id, conn],
        ),
      ).toBe(false);
    }),
  );
  it(
    "retains durable outbox provenance after sequence/source deletion",
    run(async () => {
      await grant();
      const id = await save();
      await command("approve", id, { attiva: true });
      const e = await command("enroll", id, {
        destinatario: "recipient@example.test",
      }) as { id: string };
      await db.exec("RESET ROLE");
      const conn = await value(
        "SELECT oauth_connection_id FROM public.sequenze_esecuzioni WHERE id=$1",
        [e.id],
      );
      await query(
        "UPDATE public.email_outbox SET oauth_connection_id=$1 WHERE id=$2",
        [conn, O],
      );
      await query(
        "INSERT INTO public.sequenze_invii(id,esecuzione_id,sequenza_id,company_id,step_index,outbox_id,stato)VALUES($1,$2,$3,$4,0,$5,'in_attesa_conferma')",
        [I, e.id, id, A, O],
      );
      await db.exec(
        "DELETE FROM public.sequenze_invii;DELETE FROM public.sequenze_esecuzioni;DELETE FROM public.sequenze",
      );
      expect(
        await value(
          "SELECT count(*)::int FROM private.authorization_email_sequence_deliveries",
        ),
      ).toBe(1);
      await as("", "service_role");
      expect(
        await value("SELECT public.authorization_email_delivery_check($1,$2)", [
          A,
          O,
        ]),
      ).toBe(false);
    }),
  );
  it(
    "profile removal revokes a tracked source without converting it to legacy",
    run(async () => {
      await grant();
      const id = await save();
      await command("approve", id, { attiva: true });
      const e = await command("enroll", id, {
        destinatario: "recipient@example.test",
      }) as { id: string };
      await db.exec("RESET ROLE");
      const conn = await value(
        "SELECT oauth_connection_id FROM public.sequenze_esecuzioni WHERE id=$1",
        [e.id],
      );
      await query("DELETE FROM public.staff_permissions WHERE user_id=$1", [U]);
      await query("DELETE FROM public.user_roles WHERE user_id=$1", [U]);
      await query("DELETE FROM public.profiles WHERE id=$1", [U]);
      expect(
        await value(
          "SELECT count(*)::int FROM private.authorization_email_sequence_origins WHERE sequence_id=$1",
          [id],
        ),
      ).toBe(1);
      await as("", "service_role");
      expect(
        await value(
          "SELECT public.authorization_email_sequence_execution_check($1,$2,$3)",
          [A, e.id, conn],
        ),
      ).toBe(false);
    }),
  );
  it(
    "keeps ordinary non-sequence delivery unchanged",
    run(async () => {
      await as("", "service_role");
      expect(
        await value("SELECT public.authorization_email_delivery_check($1,$2)", [
          A,
          O,
        ]),
      ).toBe(true);
    }),
  );
  it(
    "retains the native finite learning aggregates without marketing",
    run(async () => {
      await query(
        "INSERT INTO public.email_metriche_giorno(company_id,giorno,totale,da_regola,da_haiku,da_manuale,da_rivedere)VALUES($1,current_date,10,7,2,1,1)",
        [A],
      );
      await grant();
      expect(
        await value("SELECT public.authorization_email_learning($1,30)", [A]),
      ).toMatchObject({ totale: 10, north_star_l1_perc: 70, da_regola: 7 });
      await expect(
        query("SELECT public.authorization_email_learning($1,30)", [B]),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "revokes all new sequence APIs after membership/role loss",
    run(async () => {
      await grant();
      const id = await save();
      await db.exec("RESET ROLE");
      await query(
        "UPDATE public.user_roles SET role='customer' WHERE user_id=$1",
        [U],
      );
      await as();
      expect(
        (await query(
          "SELECT * FROM public.authorization_email_sequence_list($1,'sequence')",
          [A],
        )).rows,
      ).toHaveLength(0);
      await expect(command("approve", id, { attiva: true })).rejects
        .toMatchObject({ code: "42501" });
    }),
  );
  it(
    "delegates rules through the real HR contract and the child's owned API",
    run(async () => {
      await query("INSERT INTO public.profiles(id,company_id)VALUES($1,$2)", [
        C,
        A,
      ]);
      await query("INSERT INTO public.user_roles VALUES($1,'company_staff')", [
        C,
      ]);
      await query(
        "INSERT INTO public.staff_permissions(user_id,company_id,can_view_marketing_email)VALUES($1,$2,false)",
        [C, A],
      );
      await query(
        "INSERT INTO public.email_oauth_connections(company_id,user_id,status)VALUES($1,$2,'active')",
        [A, C],
      );
      await query(
        "INSERT INTO public.hr_profili(id,company_id,user_id,responsabile_id,nome,cognome)VALUES('20000000-0000-4000-8000-000000000001',$1,$2,NULL,'Root','Synthetic'),('20000000-0000-4000-8000-000000000002',$1,$3,'20000000-0000-4000-8000-000000000001','Child','Synthetic')",
        [A, U, C],
      );
      await query(
        "INSERT INTO private.authorization_delegations(company_id,delegate_user_id,granted_by,action_ids,max_scope,recipient_mode)VALUES($1,$2,$2,ARRAY['email_operativa.11'],'company','branch')",
        [A, U],
      );
      await grant();
      const owned = await save();
      expect(
        await value(
          "SELECT public.authorization_save_user($1,$2,0,'{}',$3::jsonb)",
          [
            A,
            C,
            JSON.stringify({
              "email_operativa.11": { decision: "allow", scope: "company" },
            }),
          ],
        ),
      ).toMatchObject({ changed: true });
      await as(C);
      expect(
        (await query(
          "SELECT * FROM public.authorization_email_sequence_list($1,'sequence')",
          [A],
        )).rows,
      ).toHaveLength(0);
      const child = await save();
      expect(child).not.toBe(owned);
    }),
  );
});
