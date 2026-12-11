import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { authorizationEmailConfirmationDatabase } from "../fixtures/authorizationEmailConfirmationDatabase";
import { EMAIL_TEST_MESSAGE as M } from "../fixtures/authorizationEmailDatabase";
import {
  AUTH_ADMIN as ADMIN,
  AUTH_COMPANY_A as A,
  AUTH_STAFF as U,
} from "../fixtures/authorizationDatabase";
let db: PGlite;
const D = "ef750000-0000-4000-8000-000000000001",
  C = "10000000-0000-4000-8000-000000000004";
const query = (sql: string, args: unknown[] = []) =>
  db.query<Record<string, unknown>>(sql, args);
const value = async (sql: string, args: unknown[] = []) =>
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
const fix = async () => {
  await db.exec("RESET ROLE");
  await db.exec(
    readFileSync(
      "supabase/migrations/20290912187500_action_permissions_email_confirmation_reading.sql",
      "utf8",
    ).replace(/^BEGIN;\n/m, "").replace(/\nCOMMIT;\s*$/, ""),
  );
  await as();
};
beforeAll(async () => {
  db = await authorizationEmailConfirmationDatabase();
  await db.exec(
    `UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'],delegable=true,grant_check='private.authorization_email_settings_eligible(uuid,uuid,text)'::regprocedure,delegation_check='private.authorization_email_confirmation_capacity(uuid,text)'::regprocedure WHERE action_id='email_operativa.10';
 INSERT INTO public.email_documento_estratto(id,company_id,email_id,stato,tipo,campi)VALUES('${D}','${A}','${M}','da_confermare','fattura','{}');`,
  );
}, 30_000);
afterAll(async () => {
  await db?.close();
});
describe("confirmation mutation is separate from native reading", () => {
  it(
    "native readonly/inherit keeps the same captured staff SELECT before and after",
    run(async () => {
      await query(
        "UPDATE public.user_roles SET role='worker'WHERE user_id=$1",
        [U],
      );
      await query(
        'UPDATE public.staff_permissions SET sola_lettura=true,action_permissions=\'{"version":1,"actions":{}}\'WHERE user_id=$1',
        [U],
      );
      await as();
      expect(await value("SELECT public.is_email_staff_interno()")).toBe(true);
      const before = await value(
        "SELECT count(*)::int FROM public.email_documento_estratto WHERE id=$1",
        [D],
      );
      expect(before).toBe(1);
      await fix();
      expect(
        await value(
          "SELECT count(*)::int FROM public.email_documento_estratto WHERE id=$1",
          [D],
        ),
      ).toBe(before);
      expect(
        await value(
          "SELECT public.authorization_email_confirmation_item('document',$1)",
          [D],
        ),
      ).toMatchObject({ id: D });
      await expect(
        query(
          "SELECT public.authorization_email_confirmation_status('document',$1,'confermato')",
          [D],
        ),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "a deny10 preserves native1/2 consultation and still forbids confirming",
    run(async () => {
      await query(
        "UPDATE public.user_roles SET role='worker'WHERE user_id=$1",
        [U],
      );
      await query(
        "UPDATE public.staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2",
        [
          JSON.stringify({
            version: 1,
            actions: {
              "email_operativa.10": { decision: "deny", scope: "company" },
            },
          }),
          U,
        ],
      );
      await as();
      expect(
        await value(
          "SELECT count(*)::int FROM public.email_documento_estratto WHERE id=$1",
          [D],
        ),
      ).toBe(1);
      expect(
        await value(
          "SELECT public.authorization_email_confirmation_item('document',$1)",
          [D],
        ),
      ).toBeNull();
      await fix();
      expect(
        await value(
          "SELECT count(*)::int FROM public.email_documento_estratto WHERE id=$1",
          [D],
        ),
      ).toBe(1);
      expect(
        await value(
          "SELECT public.authorization_email_confirmation_item('document',$1)",
          [D],
        ),
      ).toMatchObject({ id: D });
      await expect(
        query(
          "SELECT public.authorization_email_confirmation_status('document',$1,'confermato')",
          [D],
        ),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "a readonly positive10 keeps only its already source-bound reader and no mutation grant",
    run(async () => {
      await as(ADMIN);
      const rev = await value(
        "SELECT action_permissions_revision FROM public.staff_permissions WHERE user_id=$1 AND company_id=$2",
        [U, A],
      );
      await query(
        "SELECT public.authorization_save_user($1,$2,$3,'{}',$4::jsonb)",
        [
          A,
          U,
          rev,
          JSON.stringify({
            "email_operativa.10": { decision: "allow", scope: "company" },
          }),
        ],
      );
      await db.exec("RESET ROLE");
      await query(
        "UPDATE public.staff_permissions SET sola_lettura=true WHERE user_id=$1",
        [U],
      );
      await as();
      expect(
        await value(
          "SELECT public.authorization_email_confirmation_item('document',$1)",
          [D],
        ),
      ).toBeNull();
      await fix();
      expect(
        await value(
          "SELECT public.authorization_email_confirmation_item('document',$1)",
          [D],
        ),
      ).toMatchObject({ id: D });
      expect(
        await value(
          "SELECT public.authorization_allowed(public.authorization_snapshot(),'email_operativa.10',$1,false,true,true,$2)",
          [A, U],
        ),
      ).toBe(false);
      await db.exec("SAVEPOINT forbidden_mutation");
      await expect(
        query(
          "SELECT public.authorization_email_confirmation_status('document',$1,'confermato')",
          [D],
        ),
      ).rejects.toMatchObject({ code: "42501" });
      await db.exec("ROLLBACK TO forbidden_mutation;RESET ROLE");
      expect(
        await value(
          "SELECT read_only_blocked FROM private.authorization_actions WHERE action_id='email_operativa.10'",
        ),
      ).toBe(true);
      await query("UPDATE public.email_inbox SET user_id=$1 WHERE id=$2", [
        C,
        M,
      ]);
      await as();
      expect(
        await value(
          "SELECT public.authorization_email_confirmation_item('document',$1)",
          [D],
        ),
      ).toBeNull();
    }),
  );
});
