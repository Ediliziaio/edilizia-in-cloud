import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { authorizationEmailConfirmationDatabase } from "../fixtures/authorizationEmailConfirmationDatabase";
import { EMAIL_TEST_MESSAGE as M } from "../fixtures/authorizationEmailDatabase";
import {
  AUTH_ADMIN as ADMIN,
  AUTH_COMPANY_A as A,
  AUTH_COMPANY_B as B,
  AUTH_STAFF as U,
} from "../fixtures/authorizationDatabase";
let db: PGlite;
const D = "ef700000-0000-4000-8000-000000000001",
  C = "10000000-0000-4000-8000-000000000004",
  X = "ef700000-0000-4000-8000-000000000002";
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
        "email_operativa.10": { decision: "allow", scope: "company" },
      }),
    ],
  );
  await as(target);
};
beforeAll(async () => {
  db = await authorizationEmailConfirmationDatabase();
  await db.exec(
    `UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'],delegable=true,grant_check='private.authorization_email_settings_eligible(uuid,uuid,text)'::regprocedure,delegation_check='private.authorization_email_confirmation_capacity(uuid,text)'::regprocedure WHERE action_id='email_operativa.10';
 UPDATE public.staff_permissions SET can_view_marketing_email=false,can_manage_payments=false,can_edit_warehouse=false WHERE user_id='${U}';
 INSERT INTO public.email_documento_estratto(id,company_id,email_id,stato,tipo,campi,created_at)VALUES('${D}','${A}','${M}','da_confermare','fattura','{"totale":{"valore":"100"}}',now());
 INSERT INTO public.email_scadenza_bozza(id,company_id,email_id,stato,amount,due_date,direzione)VALUES('${D}','${A}','${M}','bozza',100,'2026-12-10','uscita');
 INSERT INTO public.email_ddt_carico(id,company_id,email_id,stato,righe)VALUES('${D}','${A}','${M}','bozza','[]');
 INSERT INTO public.email_opportunita_bozza(id,company_id,email_id,stato,richiesta_sintesi)VALUES('${D}','${A}','${M}','bozza','Synthetic request');
 INSERT INTO public.email_evento_bozza(id,company_id,email_id,stato,inizio,ambiguo)VALUES('${D}','${A}','${M}','bozza','2026-12-10',false);`,
  );
}, 30_000);
afterAll(async () => {
  await db?.close();
});
describe("finite operational email confirmations", () => {
  it(
    "does not grant a new command or reader when no override exists",
    run(async () => {
      await as();
      expect(
        await value(
          "SELECT count(*)::int FROM public.email_documento_estratto",
        ),
      ).toBe(0);
      expect(
        await value(
          "SELECT public.authorization_email_confirmation_item('document',$1)",
          [D],
        ),
      ).toBeNull();
      await expect(
        query(
          "SELECT public.authorization_email_confirmation_status('document',$1,'confermato')",
          [D],
        ),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it.each(["document", "load", "deadline", "opportunity", "event"])(
    "grants the actual %s reader without changing marketing or the native whitelist",
    (kind) =>
      run(async () => {
        await grant();
        expect(await value("SELECT public.is_email_staff_interno()")).toBe(
          false,
        );
        expect(
          await value(
            "SELECT public.authorization_email_confirmation_item($1,$2)",
            [kind, D],
          ),
        ).toMatchObject({ id: D, company_id: A, email_id: M });
        expect(
          await value(
            "SELECT count(*)::int FROM public.email_documento_estratto",
          ),
        ).toBe(0);
        expect(
          await value(
            "SELECT count(*)::int FROM public.authorization_email_confirmation_list($1,$2)",
            [B, kind],
          ),
        ).toBe(0);
      })(),
  );
  it(
    "never reaches coworker, unresolved or forbidden commercial source mail",
    run(async () => {
      await grant();
      await db.exec("RESET ROLE");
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
      await expect(
        query(
          "SELECT public.authorization_email_confirmation_status('document',$1,'confermato')",
          [D],
        ),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "preserves source RLS and overlays on every read",
    run(async () => {
      await grant();
      await db.exec("RESET ROLE");
      await query(
        "UPDATE public.email_inbox SET source_denied=true WHERE id=$1",
        [M],
      );
      await as();
      expect(
        await value(
          "SELECT public.authorization_email_confirmation_item('document',$1)",
          [D],
        ),
      ).toBeNull();
    }),
  );
  it(
    "does not expose unresolved source mail through a definer command",
    run(async () => {
      await grant();
      await db.exec("RESET ROLE");
      await query(
        "UPDATE public.email_inbox SET commercial_unresolved=true WHERE id=$1",
        [M],
      );
      await as();
      expect(
        await value(
          "SELECT public.authorization_email_confirmation_item('document',$1)",
          [D],
        ),
      ).toBeNull();
      await expect(
        query(
          "SELECT public.authorization_email_confirmation_status('document',$1,'confermato')",
          [D],
        ),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "records actor and server time, permits only defined transitions, and is idempotent",
    run(async () => {
      await grant();
      await query(
        "SELECT public.authorization_email_confirmation_status('document',$1,'confermato')",
        [D],
      );
      await query(
        "SELECT public.authorization_email_confirmation_status('document',$1,'confermato')",
        [D],
      );
      await db.exec("RESET ROLE");
      expect(
        await value(
          "SELECT confirmed_by FROM public.email_documento_estratto WHERE id=$1",
          [D],
        ),
      ).toBe(U);
      expect(
        await value(
          "SELECT confirmed_at IS NOT NULL FROM public.email_documento_estratto WHERE id=$1",
          [D],
        ),
      ).toBe(true);
      await as();
      await expect(
        query(
          "SELECT public.authorization_email_confirmation_status('document',$1,'scartato')",
          [D],
        ),
      ).rejects.toMatchObject({ code: "22023" });
    }),
  );
  it(
    "keeps native scadenzario permission and idempotent accounting writes",
    run(async () => {
      await grant();
      await db.exec("SAVEPOINT native_denial");
      await expect(
        query(
          "SELECT public.authorization_email_confirmation_commit('deadline',$1)",
          [D],
        ),
      ).rejects.toMatchObject({ code: "42501" });
      await db.exec("ROLLBACK TO native_denial;RESET ROLE");
      await query(
        "UPDATE public.staff_permissions SET can_manage_payments=true WHERE user_id=$1",
        [U],
      );
      await as();
      const first = await value(
        "SELECT public.authorization_email_confirmation_commit('deadline',$1)",
        [D],
      );
      expect(first).toHaveProperty("scadenza_id");
      expect(
        await value(
          "SELECT public.authorization_email_confirmation_commit('deadline',$1)",
          [D],
        ),
      ).toEqual(first);
      expect(await value("SELECT count(*)::int FROM public.scadenze")).toBe(1);
    }),
  );
  it(
    "keeps native warehouse permission before any movement",
    run(async () => {
      await grant();
      // Da L6 (main, 07/12/2026) conferma chi ha Magazzino, Commesse o Acquisti: senza nessuno dei tre, no.
      await db.exec("RESET ROLE");
      await query("UPDATE public.staff_permissions SET can_edit_warehouse=false,can_edit_orders=false,can_manage_purchasing=false WHERE user_id=$1", [U]);
      await as();
      await db.exec("SAVEPOINT native_denial");
      await expect(
        query(
          "SELECT public.authorization_email_confirmation_commit('load',$1)",
          [D],
        ),
      ).rejects.toMatchObject({ code: "42501" });
      await db.exec("ROLLBACK TO native_denial;RESET ROLE");
      await query(
        "UPDATE public.staff_permissions SET can_edit_warehouse=true WHERE user_id=$1",
        [U],
      );
      await as();
      expect(
        await value(
          "SELECT public.authorization_email_confirmation_commit('load',$1)",
          [D],
        ),
      ).toMatchObject({ ok: true, caricati: [] });
    }),
  );
  it(
    "keeps native command bodies intact except the one replaced whitelist gate",
    run(async () => {
      expect(
        await value(
          "SELECT prosrc=(SELECT prosrc FROM pg_proc WHERE oid='public.conferma_carico_ddt(uuid,uuid)'::regprocedure) FROM pg_proc WHERE oid='private.authorization_email_confirm_load(uuid,uuid)'::regprocedure",
        ),
      ).toBe(true);
      expect(
        await value(
          "SELECT prosrc=replace((SELECT prosrc FROM pg_proc WHERE oid='public.email_scadenza_conferma(uuid)'::regprocedure),'IF NOT public.is_email_staff_interno() THEN RAISE EXCEPTION ''forbidden''; END IF;','-- Persisted source and action checked by the finite confirmation command.') FROM pg_proc WHERE oid='private.authorization_email_confirm_deadline(uuid)'::regprocedure",
        ),
      ).toBe(true);
      expect(
        await value(
          "SELECT has_function_privilege('authenticated','private.authorization_email_confirm_deadline(uuid)','EXECUTE')",
        ),
      ).toBe(false);
    }),
  );
  it(
    "does not confirm an ambiguous event or a discarded deadline",
    run(async () => {
      await grant();
      await db.exec("RESET ROLE");
      await query(
        "UPDATE public.email_evento_bozza SET ambiguo=true WHERE id=$1",
        [D],
      );
      await as();
      await db.exec("SAVEPOINT invalid_state");
      await expect(
        query(
          "SELECT public.authorization_email_confirmation_status('event',$1,'aggiunto')",
          [D],
        ),
      ).rejects.toMatchObject({ code: "22023" });
      await db.exec("ROLLBACK TO invalid_state");
      await query(
        "SELECT public.authorization_email_confirmation_status('deadline',$1,'scartata')",
        [D],
      );
      await expect(
        query(
          "SELECT public.authorization_email_confirmation_commit('deadline',$1)",
          [D],
        ),
      ).rejects.toMatchObject({ code: "22023" });
    }),
  );
  it(
    "preserves readonly and immediate revocation",
    run(async () => {
      await grant();
      await db.exec("RESET ROLE");
      await query(
        "UPDATE public.staff_permissions SET sola_lettura=true WHERE user_id=$1",
        [U],
      );
      await as();
      await expect(
        query(
          "SELECT public.authorization_email_confirmation_status('document',$1,'confermato')",
          [D],
        ),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "delegates the real confirmation action without granting mailbox privacy",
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
        "INSERT INTO private.authorization_delegations(company_id,delegate_user_id,granted_by,action_ids,max_scope,recipient_mode)VALUES($1,$2,$2,ARRAY['email_operativa.10'],'company','branch')",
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
              "email_operativa.10": { decision: "allow", scope: "company" },
            }),
          ],
        ),
      ).toMatchObject({ changed: true });
      await as(C);
      expect(
        await value(
          "SELECT public.authorization_email_confirmation_item('document',$1)",
          [D],
        ),
      ).toBeNull();
      await db.exec("RESET ROLE");
      await query(
        "INSERT INTO public.email_inbox(id,company_id,user_id)VALUES($1,$2,$3)",
        [X, A, C],
      );
      await query(
        "UPDATE public.email_documento_estratto SET email_id=$1 WHERE id=$2",
        [X, D],
      );
      await as(C);
      await query(
        "SELECT public.authorization_email_confirmation_status('document',$1,'confermato')",
        [D],
      );
      expect(
        await value(
          "SELECT public.authorization_email_confirmation_item('document',$1)",
          [D],
        ),
      ).toMatchObject({ stato: "confermato" });
    }),
  );
});
