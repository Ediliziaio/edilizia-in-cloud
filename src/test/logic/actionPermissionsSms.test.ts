import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  authorizationSmsDatabase,
  SMS_CAMPAIGN as C,
  SMS_CONTACT as K,
  SMS_MESSAGE as M,
} from "../fixtures/authorizationSmsDatabase";
import {
  AUTH_ADMIN as ADMIN,
  AUTH_COMPANY_A as A,
  AUTH_COMPANY_B as B,
  AUTH_STAFF as U,
} from "../fixtures/authorizationDatabase";
let db: PGlite;
const query = (sql: string, args: unknown[] = []) =>
  db.query<Record<string, unknown>>(sql, args);
const val = async (sql: string, args: unknown[] = []) =>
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
async function rule(n: number, decision = "allow") {
  await as(ADMIN);
  const rev = await val(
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
        ["can_view_sms_marketing." + n]: { decision, scope: "company" },
      }),
    ],
  );
  await as();
}
const authority = async (campaign: string | null = C, sending = false) => {
  await db.exec("RESET ROLE");
  return val("SELECT public.authorization_sms_send_check($1,$2,$3,$4)", [
    A,
    U,
    campaign,
    sending,
  ]) as Promise<{ allowed: boolean; granted: boolean }>;
};
beforeAll(async () => {
  db = await authorizationSmsDatabase();
}, 30000);
afterAll(async () => {
  await db?.close();
});
describe("three SMS actions retain native company and causal sources", () => {
  it(
    "inherit has an empty fast context and keeps native membership preparation",
    run(async () => {
      await as();
      expect(await val("SELECT public.authorization_sms_read_context()"))
        .toEqual({});
      expect(await val("SELECT count(*)::int FROM public.sms_campaigns")).toBe(
        1,
      );
      expect(await val("SELECT count(*)::int FROM public.sms_log")).toBe(0);
      expect(await authority()).toMatchObject({ allowed: false });
      expect(await authority(null)).toMatchObject({
        allowed: true,
        granted: false,
      });
    }),
  );
  it(
    "prepare grant creates a draft without send authority or foreign tenant",
    run(async () => {
      await rule(1);
      expect(
        (await query(
          "INSERT INTO public.sms_campaigns(company_id,nome,messaggio,mittente)VALUES($1,'Prepared','Body','Company')RETURNING id",
          [A],
        )).rows,
      ).toHaveLength(1);
      expect(await authority()).toMatchObject({ allowed: false });
      await as();
      await expect(
        query(
          "INSERT INTO public.sms_campaigns(company_id,nome,messaggio,mittente)VALUES($1,'Foreign','Body','Company')",
          [B],
        ),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "deny preparation blocks mutations but preserves source reads for sending",
    run(async () => {
      await rule(1, "deny");
      await rule(2);
      expect(await val("SELECT count(*)::int FROM public.sms_campaigns")).toBe(
        1,
      );
      expect(await authority()).toMatchObject({ allowed: true, granted: true });
      await as();
      expect(
        (await query(
          "UPDATE public.sms_campaigns SET stato='annullata'WHERE id=$1 RETURNING id",
          [C],
        )).rows,
      ).toHaveLength(1);
    }),
  );
  it(
    "pure send cannot edit campaign content",
    run(async () => {
      await rule(1, "deny");
      await rule(2);
      await expect(
        query(
          "UPDATE public.sms_campaigns SET messaggio='Spoofed'WHERE id=$1",
          [C],
        ),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "deny send prevents cancellation even with prepare allowed",
    run(async () => {
      await rule(1);
      await rule(2, "deny");
      await expect(
        query("UPDATE public.sms_campaigns SET stato='annullata'WHERE id=$1", [
          C,
        ]),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "prepare grant cannot forge delivery counters or force the provider state",
    run(async () => {
      await rule(1);
      await expect(
        query("UPDATE public.sms_campaigns SET inviati=42 WHERE id=$1", [C]),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "readonly positive mutation retains its source but forbids preparation and sending",
    run(async () => {
      await rule(1);
      await rule(2);
      await db.exec("RESET ROLE");
      await query(
        "UPDATE public.staff_permissions SET sola_lettura=true WHERE user_id=$1",
        [U],
      );
      await as();
      expect(await val("SELECT count(*)::int FROM public.sms_campaigns")).toBe(
        1,
      );
      expect(
        await val(
          "SELECT public.authorization_sms_read_context()->$1->'can_view_sms_marketing.1'->>'read_granted'",
          [A],
        ),
      ).toBe("true");
      expect(await authority()).toMatchObject({ allowed: false });
    }),
  );
  it(
    "native send remains available and explicit deny overrides it",
    run(async () => {
      await db.exec("RESET ROLE");
      await query(
        "UPDATE public.staff_permissions SET can_view_sms_marketing=true WHERE user_id=$1",
        [U],
      );
      expect(await authority()).toMatchObject({
        allowed: true,
        granted: false,
      });
      await rule(2, "deny");
      expect(await authority()).toMatchObject({ allowed: false });
    }),
  );
  it(
    "receipts grant exposes finite real rows without bypassing raw area policy",
    run(async () => {
      await rule(3);
      const rows = (await query(
        "SELECT * FROM public.authorization_sms_campaign_receipts($1,$2)",
        [A, C],
      )).rows;
      expect(rows).toHaveLength(1);
      expect(rows[0]).not.toHaveProperty("provider_response");
      expect(rows[0]).not.toHaveProperty("costo");
      expect(await val("SELECT count(*)::int FROM public.sms_log")).toBe(0);
      expect(
        (await query(
          "SELECT * FROM public.authorization_sms_campaign_receipts($1,$2)",
          [B, C],
        )).rows,
      ).toHaveLength(0);
    }),
  );
  it(
    "deny receipts narrows existing log reads but preserves campaign preparation sources",
    run(async () => {
      await db.exec("RESET ROLE");
      await query(
        "UPDATE public.staff_permissions SET can_view_sms_marketing=true WHERE user_id=$1",
        [U],
      );
      await as();
      expect(await val("SELECT count(*)::int FROM public.sms_log")).toBe(1);
      await rule(3, "deny");
      expect(await val("SELECT count(*)::int FROM public.sms_log")).toBe(0);
      expect(await val("SELECT count(*)::int FROM public.sms_campaigns")).toBe(
        1,
      );
    }),
  );
  it(
    "new result projections retain commercial source restrictions",
    run(async () => {
      await rule(3);
      await db.exec("SELECT set_config('test.sms.source_denied','on',true)");
      expect(
        (await query(
          "SELECT * FROM public.authorization_sms_campaign_receipts($1,$2)",
          [A, C],
        )).rows,
      ).toHaveLength(0);
      await db.exec("SELECT set_config('test.sms.message_denied','on',true)");
      expect(
        (await query(
          "SELECT * FROM public.authorization_sms_message_receipts($1)",
          [A],
        )).rows,
      ).toHaveLength(0);
    }),
  );
  it(
    "receipt source filters and pagination use the real manual message",
    run(async () => {
      await rule(3);
      const rows = (await query(
        "SELECT * FROM public.authorization_sms_message_receipts($1,1,$2)",
        [A, JSON.stringify({ search: "Persisted" })],
      )).rows;
      expect(rows).toHaveLength(1);
      expect(rows[0].message).toMatchObject({ id: M, body: "Persisted body" });
      expect(
        (await query(
          "SELECT * FROM public.authorization_sms_message_receipts($1,1,$2)",
          [A, JSON.stringify({ search: "unmatched" })],
        )).rows,
      ).toHaveLength(0);
    }),
  );
  it(
    "provider recipient check revalidates consent, exact number, template and state",
    run(async () => {
      await rule(2);
      await db.exec("RESET ROLE");
      await query(
        "UPDATE public.sms_campaigns SET stato='in_corso'WHERE id=$1",
        [C],
      );
      const check = () =>
        val(
          "SELECT public.authorization_sms_recipient_check($1,$2,$3,$4,$5,$6,$7)",
          [A, U, C, K, "+393331234567", "Hello {{nome}}", "Company"],
        );
      expect(await check()).toBe(true);
      await query("UPDATE public.sms_contacts SET opt_out=true WHERE id=$1", [
        K,
      ]);
      expect(await check()).toBe(false);
      await query("UPDATE public.sms_contacts SET opt_out=false WHERE id=$1", [
        K,
      ]);
      await query(
        "UPDATE public.sms_campaigns SET messaggio='Changed'WHERE id=$1",
        [C],
      );
      expect(await check()).toBe(false);
    }),
  );
  it(
    "persisted message check binds actor/body/number and contact provenance before provider",
    run(async () => {
      await rule(2);
      await db.exec("RESET ROLE");
      const check = (
        body = "Persisted body",
        actor = U,
        contact: string | null = null,
      ) =>
        val(
          "SELECT public.authorization_sms_message_check($1,$2,$3,$4,$5,$6)",
          [A, actor, M, "+393331234567", body, contact],
        );
      expect(await check()).toBe(true);
      expect(await check("Body changed")).toBe(false);
      expect(await check("Persisted body", ADMIN)).toBe(false);
      expect(await check("Persisted body", U, K)).toBe(false);
      await db.exec("SELECT set_config('test.sms.message_denied','on',true)");
      expect(await check()).toBe(false);
    }),
  );
  it(
    "service source RPCs cannot be invoked by the authenticated caller",
    run(async () => {
      await rule(2);
      await expect(
        query("SELECT public.authorization_sms_send_check($1,$2,$3)", [
          A,
          U,
          C,
        ]),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
  it(
    "grant recipient must have active office membership, not field or expired MCA",
    run(async () => {
      await rule(2);
      await db.exec("RESET ROLE");
      await query("UPDATE public.profiles SET company_id=$1 WHERE id=$2", [
        B,
        U,
      ]);
      await query(
        "INSERT INTO public.multi_company_access VALUES($1,$2,'company_staff','active',NULL)",
        [U, A],
      );
      expect(await authority()).toMatchObject({ allowed: true, granted: true });
      await query(
        "UPDATE public.multi_company_access SET expires_at=now()-interval'1 day'WHERE user_id=$1",
        [U],
      );
      expect(await authority()).toMatchObject({ allowed: false });
    }),
  );
  it(
    "provider status grants require a source-bound persisted receipt and tenant",
    run(async () => {
      await rule(3);
      await db.exec("RESET ROLE");
      await query("UPDATE public.sms_messages SET telnyx_id=$1 WHERE id=$2", [
        "provider-id",
        M,
      ]);
      expect(
        await val("SELECT public.authorization_sms_status_check($1,$2,$3)", [
          A,
          U,
          "provider-id",
        ]),
      ).toBe(true);
      expect(
        await val("SELECT public.authorization_sms_status_check($1,$2,$3)", [
          A,
          U,
          "unknown-provider-id",
        ]),
      ).toBe(false);
      expect(
        await val("SELECT public.authorization_sms_status_check($1,$2,$3)", [
          B,
          U,
          "provider-id",
        ]),
      ).toBe(false);
    }),
  );
  it(
    "SMS delegation capacity stays independent for each action and excludes field recipients",
    run(async () => {
      await as(ADMIN);
      for (const n of [1, 2, 3]) {
        await db.exec("RESET ROLE");
        expect(
          await val(
            `SELECT private.authorization_sms_${n}_capacity($1,'company')->>'domain_allowed'`,
            [A],
          ),
        ).toBe("true");
      }
      await db.exec(
        "UPDATE public.user_roles SET role='worker'WHERE user_id='" + U + "'",
      );
      await as();
      await db.exec("RESET ROLE");
      expect(
        await val(
          "SELECT private.authorization_sedi_grant_eligible($1,$2,'company')",
          [A, U],
        ),
      ).toBe(false);
    }),
  );
  it(
    "preparation grant covers real SMS contacts/templates and deny1 closes both",
    run(async () => {
      await rule(1);
      expect(
        (await query(
          "INSERT INTO public.sms_templates(company_id,nome,messaggio)VALUES($1,'Prepared template','Body')RETURNING id",
          [A],
        )).rows,
      ).toHaveLength(1);
      expect(
        (await query(
          "UPDATE public.sms_contacts SET nome='Prepared recipient'WHERE id=$1 RETURNING id",
          [K],
        )).rows,
      ).toHaveLength(1);
      await rule(1, "deny");
      expect(
        (await query(
          "UPDATE public.sms_contacts SET nome='Denied'WHERE id=$1 RETURNING id",
          [K],
        )).rows,
      ).toHaveLength(0);
      await expect(
        query(
          "INSERT INTO public.sms_templates(company_id,nome,messaggio)VALUES($1,'Denied template','Body')",
          [A],
        ),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
});
