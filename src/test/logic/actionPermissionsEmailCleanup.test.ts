import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { authorizationEmailRulesDatabase } from "../fixtures/authorizationEmailRulesDatabase";
import { EMAIL_TEST_MESSAGE as M } from "../fixtures/authorizationEmailDatabase";
import {
  AUTH_ADMIN as ADMIN,
  AUTH_COMPANY_A as A,
  AUTH_COMPANY_B as B,
  AUTH_STAFF as U,
} from "../fixtures/authorizationDatabase";
let db: PGlite;
const P = "ef900000-0000-4000-8000-000000000001",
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
const grant = async (action = "email_operativa.8", target = U) => {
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
      JSON.stringify({ [action]: { decision: "allow", scope: "company" } }),
    ],
  );
  await as(target);
};
const archive = () =>
  value("SELECT public.authorization_email_cleanup_archive($1,'fattura')", [
    A,
  ]) as Promise<{ count: number; azione_id: string }>;
beforeAll(async () => {
  db = await authorizationEmailRulesDatabase();
  await db.exec(
    `ALTER TABLE public.bonifica_azioni ADD gruppo text,ADD azione text,ADD email_ids uuid[] NOT NULL DEFAULT '{}',ADD annullabile boolean NOT NULL DEFAULT true,ADD created_by uuid,ADD created_at timestamptz DEFAULT now();
 ALTER TABLE public.bonifica_azioni ENABLE ROW LEVEL SECURITY;GRANT SELECT ON public.bonifica_azioni TO authenticated;
 CREATE POLICY native_cleanup_history ON public.bonifica_azioni FOR SELECT TO authenticated USING(company_id=public.get_effective_company_id()AND public.is_email_staff_interno());
 UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'],delegable=true,grant_check='private.authorization_email_personal_eligible(uuid,uuid,text)'::regprocedure,delegation_check='private.authorization_email_operativa_8_capacity(uuid,text)'::regprocedure WHERE action_id='email_operativa.8';
 UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'],delegable=true,grant_check='private.authorization_email_settings_eligible(uuid,uuid,text)'::regprocedure,delegation_check='private.authorization_email_rules_capacity(uuid,text)'::regprocedure WHERE action_id='email_operativa.11';
 UPDATE public.email_inbox SET is_read=false,is_archived=false,is_trashed=false,is_personale=false,is_pec=false,categoria='fattura';
 INSERT INTO public.email_inbox(id,company_id,user_id,is_read,is_archived,is_trashed,is_personale,is_pec,categoria)VALUES('${P}','${A}','${U}',false,false,false,false,true,'fattura');
 UPDATE public.staff_permissions SET can_view_marketing_email=false WHERE user_id='${U}';`,
  );
  await db.exec(
    readFileSync(
      "supabase/migrations/20290810189000_action_permissions_email_cleanup_commands.sql",
      "utf8",
    ),
  );
}, 30_000);
afterAll(async () => {
  await db?.close();
});
describe("finite own-mail bulk archive and undo", () => {
  it(
    "does not grant a new bulk command with no override",
    run(async () => {
      await as();
      await db.exec("SAVEPOINT no_grant");
      await expect(
        query("SELECT * FROM public.authorization_email_cleanup_overview($1)", [
          A,
        ]),
      ).rejects.toMatchObject({ code: "42501" });
      await db.exec("ROLLBACK TO no_grant");
      await expect(archive()).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it.each(["email_operativa.8", "email_operativa.11"])(
    "%s preserves real inbox RLS and excludes PEC, colleague and tenant sources",
    (action) =>
      run(async () => {
        await grant(action);
        expect(await value("SELECT public.is_email_staff_interno()")).toBe(
          false,
        );
        expect(
          (await query(
            "SELECT * FROM public.authorization_email_cleanup_overview($1)",
            [A],
          )).rows,
        ).toEqual([{ categoria: "fattura", n: 1 }]);
        const result = await archive();
        expect(result).toMatchObject({ count: 1 });
        expect(
          await value(
            "SELECT count(*)::int FROM public.authorization_email_cleanup_overview($1)",
            [A],
          ),
        ).toBe(0);
        expect(
          await value(
            "SELECT is_archived FROM public.email_inbox WHERE id=$1",
            [M],
          ),
        ).toBe(true);
        expect(
          await value(
            "SELECT is_archived FROM public.email_inbox WHERE id=$1",
            [P],
          ),
        ).toBe(false);
        await db.exec("RESET ROLE");
        expect(
          await value(
            "SELECT created_by FROM public.bonifica_azioni WHERE id=$1",
            [result.azione_id],
          ),
        ).toBe(U);
      })(),
  );
  it(
    "undo is source-bound, returns finite metadata, and is idempotent",
    run(async () => {
      await grant();
      const { azione_id } = await archive();
      expect(
        await value("SELECT public.authorization_email_cleanup_undo($1,$2)", [
          A,
          azione_id,
        ]),
      ).toEqual({ count: 1, annullata: true });
      expect(
        await value("SELECT public.authorization_email_cleanup_undo($1,$2)", [
          A,
          azione_id,
        ]),
      ).toEqual({ count: 0, gia_annullata: true });
      expect(
        await value("SELECT is_archived FROM public.email_inbox WHERE id=$1", [
          M,
        ]),
      ).toBe(false);
    }),
  );
  it(
    "rejects a foreign company before the first write",
    run(async () => {
      await grant();
      await expect(
        query(
          "SELECT public.authorization_email_cleanup_archive($1,'fattura')",
          [B],
        ),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "a fresh8 denial blocks an11-granted cleanup and leaves messages untouched",
    run(async () => {
      await grant("email_operativa.11");
      await db.exec("RESET ROLE");
      await query(
        'UPDATE public.staff_permissions SET action_permissions=jsonb_set(action_permissions,\'{actions,email_operativa.8}\',\'{"decision":"deny","scope":"company"}\')WHERE user_id=$1',
        [U],
      );
      await as();
      expect(
        (await query(
          "SELECT * FROM public.authorization_email_cleanup_overview($1)",
          [A],
        )).rows,
      ).toEqual([{ categoria: "fattura", n: 1 }]);
      await expect(archive()).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "keeps native read-flag permission authoritative for archive side effects",
    run(async () => {
      await grant();
      await db.exec("RESET ROLE");
      await query(
        'UPDATE public.staff_permissions SET action_permissions=jsonb_set(action_permissions,\'{actions,email_operativa.7}\',\'{"decision":"deny","scope":"company"}\')WHERE user_id=$1',
        [U],
      );
      await as();
      await expect(archive()).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it.each(["bonifica_archivia_categoria", "bonifica_annulla"])(
    "keeps explicit read-flag denial on the real native %s command",
    (name) =>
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
                "email_operativa.7": { decision: "deny", scope: "company" },
              },
            }),
            U,
          ],
        );
        await query(
          "INSERT INTO public.bonifica_azioni(id,company_id,gruppo,azione,email_ids,created_by)VALUES($1,$2,'fattura','archivia',ARRAY[$3::uuid],$4)",
          [P, A, M, U],
        );
        await as();
        expect(await value("SELECT public.is_email_staff_interno()")).toBe(
          true,
        );
        await expect(
          name === "bonifica_archivia_categoria"
            ? query("SELECT public.bonifica_archivia_categoria('fattura')")
            : query("SELECT public.bonifica_annulla($1)", [P]),
        ).rejects.toMatchObject({ code: "42501" });
      })(),
  );
  it(
    "cannot use undo after source ownership changes",
    run(async () => {
      await grant();
      const { azione_id } = await archive();
      await db.exec("RESET ROLE");
      await query("UPDATE public.email_inbox SET user_id=$1 WHERE id=$2", [
        C,
        M,
      ]);
      await as();
      await expect(
        query("SELECT public.authorization_email_cleanup_undo($1,$2)", [
          A,
          azione_id,
        ]),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "cannot forge another person's undo record through a directly called helper",
    run(async () => {
      await grant();
      await expect(
        query(
          "SELECT private.authorization_email_cleanup_record($1,'fattura',ARRAY[$2::uuid,$3::uuid])",
          [A, M, P],
        ),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "delegates the real8 action and only the child's own mailbox can be archived",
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
        "INSERT INTO public.hr_profili(id,company_id,user_id,responsabile_id,nome,cognome)VALUES('20000000-0000-4000-8000-000000000001',$1,$2,NULL,'Root','Synthetic'),('20000000-0000-4000-8000-000000000002',$1,$3,'20000000-0000-4000-8000-000000000001','Child','Synthetic')",
        [A, U, C],
      );
      await query(
        "INSERT INTO private.authorization_delegations(company_id,delegate_user_id,granted_by,action_ids,max_scope,recipient_mode)VALUES($1,$2,$2,ARRAY['email_operativa.8'],'company','branch')",
        [A, U],
      );
      await grant();
      expect(
        await value(
          "SELECT public.authorization_save_user($1,$2,0,'{}',$3::jsonb)",
          [
            A,
            C,
            JSON.stringify({
              "email_operativa.8": { decision: "allow", scope: "company" },
            }),
          ],
        ),
      ).toMatchObject({ changed: true });
      await as(C);
      expect(await archive()).toMatchObject({ count: 0 });
      await db.exec("RESET ROLE");
      await query("UPDATE public.email_inbox SET user_id=$1 WHERE id=$2", [
        C,
        M,
      ]);
      await as(C);
      expect(await archive()).toMatchObject({ count: 1 });
    }),
  );
});
