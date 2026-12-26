import { afterAll, beforeAll, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  authorizationWhatsAppDatabase,
  WA_CONTACT as K,
  WA_JOB as J,
  WA_MESSAGE as M,
  WA_NUMBER as N,
  WA_SESSION as S,
} from "../fixtures/authorizationWhatsAppDatabase";
import {
  AUTH_ADMIN as ADMIN,
  AUTH_COMPANY_A as A,
  AUTH_COMPANY_B as B,
  AUTH_STAFF as U,
} from "../fixtures/authorizationDatabase";
let db: PGlite;
const q = (sql: string, args: unknown[] = []) =>
  db.query<Record<string, unknown>>(sql, args);
const v = async (sql: string, args: unknown[] = []) =>
  Object.values((await q(sql, args)).rows[0])[0];
const as = async (user = U) => {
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
async function rule(n: number, decision = "allow") {
  await as(ADMIN);
  const rev = await v(
    "SELECT action_permissions_revision FROM public.staff_permissions WHERE user_id=$1 AND company_id=$2",
    [U, A],
  );
  await q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4::jsonb)", [
    A,
    U,
    rev,
    JSON.stringify({
      ["can_view_marketing_whatsapp." + n]: { decision, scope: "company" },
    }),
  ]);
  await as();
}
beforeAll(async () => {
  db = await authorizationWhatsAppDatabase();
}, 30000);
afterAll(async () => {
  await db?.close();
});
it(
  "default has empty context and keeps the original message area policy",
  run(async () => {
    await as();
    expect(await v("SELECT public.authorization_whatsapp_read_context()"))
      .toEqual({});
    expect(await v("SELECT count(*)::int FROM public.whatsapp_messages")).toBe(
      0,
    );
  }),
);
it(
  "positive1 reads finite real messages without raw table or secret sender access",
  run(async () => {
    await rule(1);
    const rows = await v("SELECT public.authorization_whatsapp_messages($1)", [
      A,
    ]);
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: M,
          content_text: "Native WhatsApp body",
        }),
      ]),
    );
    expect(await v("SELECT count(*)::int FROM public.whatsapp_messages")).toBe(
      0,
    );
    expect(
      await v(
        "SELECT to_jsonb(x)FROM public.authorization_whatsapp_senders($1)x",
        [A],
      ),
    ).not.toHaveProperty("access_token_encrypted");
  }),
);
it(
  "combined source view preserves both independent SMS and WhatsApp denials",
  run(async () => {
    await rule(1, "deny");
    await db.exec("RESET ROLE");
    expect(
      (await q(
        "SELECT canale FROM private.authorization_sms_conversation_messages",
      )).rows.map((r) => r.canale),
    ).toEqual(["sms", "email"]);
    await db.exec("SELECT set_config('test.wa.sms_denied','on',true)");
    expect(
      (await q(
        "SELECT canale FROM private.authorization_sms_conversation_messages",
      )).rows.map((r) => r.canale),
    ).toEqual(["email"]);
  }),
);
it(
  "read-only queue grant retains consultation while refusing mutations",
  run(async () => {
    await rule(3);
    await db.exec("RESET ROLE");
    await q(
      "UPDATE public.staff_permissions SET sola_lettura=true WHERE user_id=$1",
      [U],
    );
    expect(
      await v(
        "SELECT public.authorization_whatsapp_action_check($1,$2,3,true)",
        [A, U],
      ),
    ).toMatchObject({ allowed: true, granted: true });
    expect(
      await v(
        "SELECT public.authorization_whatsapp_action_check($1,$2,3,false)",
        [A, U],
      ),
    ).toMatchObject({ allowed: false });
  }),
);

const serviceCheck = async (n: number, read = false) => {
  await db.exec("RESET ROLE");
  return v("SELECT public.authorization_whatsapp_action_check($1,$2,$3,$4)", [
    A,
    U,
    n,
    read,
  ]);
};
for (const n of [1, 2, 3, 4]) {
  it(
    "deny" + n + " is independent and service-only",
    run(async () => {
      await rule(n, "deny");
      expect(await serviceCheck(n)).toMatchObject({ allowed: false });
      expect(await serviceCheck(n === 4 ? 1 : n + 1)).toMatchObject({
        allowed: true,
      });
      await as();
      await expect(
        q("SELECT public.authorization_whatsapp_action_check($1,$2,$3)", [
          A,
          U,
          n,
        ]),
      ).rejects.toMatchObject({ code: "42501" });
    }),
  );
}
it(
  "positive1 respects source privacy, office scope and foreign tenant",
  run(async () => {
    await rule(1);
    await db.exec("SELECT set_config('test.wa.source_denied','on',true)");
    expect(await v("SELECT public.authorization_whatsapp_messages($1)", [A]))
      .toEqual([]);
    await db.exec("SELECT set_config('test.wa.source_denied','off',true)");
    expect(await v("SELECT public.authorization_whatsapp_messages($1)", [B]))
      .toEqual([]);
    await db.exec("RESET ROLE");
    await q(
      "UPDATE public.staff_permissions SET only_assigned=true WHERE user_id=$1",
      [U],
    );
    await as();
    expect(await v("SELECT public.authorization_whatsapp_messages($1)", [A]))
      .toEqual([]);
  }),
);
it(
  "positive2 source does not open conversations and deny1 does not close its real window",
  run(async () => {
    await rule(2);
    await rule(1, "deny");
    expect(await v("SELECT public.authorization_whatsapp_messages($1)", [A]))
      .toEqual([]);
    expect(
      await v("SELECT public.authorization_whatsapp_window($1,$2,$3)", [
        A,
        "+393331234567",
        N,
      ]),
    ).toMatchObject({ open: true });
    expect(
      await v("SELECT public.authorization_whatsapp_window($1,$2,$3)", [
        A,
        "+393339999999",
        N,
      ]),
    ).toMatchObject({ open: false });
  }),
);
it(
  "Meta attempts bind the actual operation owner, sender, actor and recipient",
  run(async () => {
    await rule(2);
    await db.exec("RESET ROLE");
    const owner = "af240000-0000-4000-8000-000000000022";
    await q(
      "INSERT INTO public.whatsapp_operations(id,company_id,operation_key,kind,fingerprint,owner,context)VALUES($1,$2,'test-send','send',repeat('a',64),$3,jsonb_build_object('wa_number_id',$4::text))",
      [J, A, owner, N],
    );
    const check = (
      c = A,
      u = U,
      o = owner,
      n = N,
      phone = "phone-id",
      to = "393331234567",
    ) =>
      v(
        "SELECT public.authorization_whatsapp_meta_attempt($1,$2,$3,$4,$5,$6,$7)",
        [c, u, J, o, n, phone, to],
      );
    expect(await check()).toBe(true);
    expect(await check(A, U, owner, N, "phone-id", "393339999999")).toBe(false);
    expect(await check(B)).toBe(false);
    expect(await check(A, U, K)).toBe(false);
    expect(await check(A, U, owner, N, "foreign-phone")).toBe(false);
    await q(
      "UPDATE public.whatsapp_operations SET status='completed'WHERE id=$1",
      [J],
    );
    expect(await check()).toBe(false);
  }),
);
it(
  "revocation after claim prevents the next actual Meta attempt",
  run(async () => {
    await rule(2);
    await db.exec("RESET ROLE");
    await q(
      "INSERT INTO public.whatsapp_operations(id,company_id,operation_key,kind,fingerprint,owner,context)VALUES($1,$2,'claimed','send',repeat('a',64),$3,jsonb_build_object('wa_number_id',$4::text))",
      [J, A, K, N],
    );
    expect(
      await v(
        "SELECT public.authorization_whatsapp_meta_attempt($1,$2,$3,$4,$5,$6,$7)",
        [A, U, J, K, N, "phone-id", "393331234567"],
      ),
    ).toBe(true);
    await rule(2, "deny");
    await db.exec("RESET ROLE");
    expect(
      await v(
        "SELECT public.authorization_whatsapp_meta_attempt($1,$2,$3,$4,$5,$6,$7)",
        [A, U, J, K, N, "phone-id", "393331234567"],
      ),
    ).toBe(false);
  }),
);
it(
  "OpenWA pre-provider requires persisted actor, live session and sending state",
  run(async () => {
    await rule(2);
    await db.exec("RESET ROLE");
    await q(
      "INSERT INTO public.company_openwa_messages(id,company_id,session_id,chat_id,direction,status,commercial_actor_id)VALUES($1,$2,$3,'393331234567@c.us','outbound','sending',$4)",
      [J, A, S, U],
    );
    const check = () =>
      v("SELECT public.authorization_whatsapp_openwa_attempt($1,$2,$3)", [
        A,
        U,
        J,
      ]);
    expect(await check()).toBe(true);
    await q(
      "UPDATE public.company_openwa_sessions SET revocation_pending=true WHERE id=$1",
      [S],
    );
    expect(await check()).toBe(false);
    await q(
      "UPDATE public.company_openwa_sessions SET revocation_pending=false WHERE id=$1",
      [S],
    );
    await q(
      "UPDATE public.company_openwa_messages SET status='sent'WHERE id=$1",
      [J],
    );
    expect(await check()).toBe(false);
  }),
);
it(
  "native enqueue and cancellation retain service-only ACL and actual queued state",
  run(async () => {
    await rule(2);
    await rule(3);
    await db.exec("RESET ROLE");
    const job = await v(
      "SELECT public.company_openwa_enqueue_job($1,$2,$3,$4,'real-source','body','marketing','source-fingerprint','08:00','20:00','Europe/Rome',NULL,NULL,NULL,NULL)",
      [A, S, K, U],
    ) as { id: string };
    expect(job).toHaveProperty("id");
    expect(
      await v("SELECT public.commercial_openwa_cancel_job($1,$2,$3)", [
        A,
        U,
        job.id,
      ]),
    ).toBe(true);
    await expect(
      q("SELECT public.commercial_openwa_cancel_job($1,$2,$3)", [A, U, job.id]),
    ).rejects.toMatchObject({ code: "P0001" });
  }),
);
it(
  "queue provider check requires both send and queue plus actual persisted actor",
  run(async () => {
    await rule(2);
    await rule(3);
    await db.exec("RESET ROLE");
    await q(
      "INSERT INTO public.company_openwa_jobs(id,company_id,session_id,contact_id,recipient_phone,actor_id,source_key,fingerprint,purpose,body,status)VALUES($1,$2,$3,$4,'393331234567',$5,'actual','hash','marketing','body','processing')",
      [J, A, S, K, U],
    );
    expect(
      await v("SELECT public.authorization_whatsapp_job_check($1,$2,$3)", [
        A,
        U,
        J,
      ]),
    ).toBe(true);
    await rule(2, "deny");
    await db.exec("RESET ROLE");
    expect(
      await v("SELECT public.authorization_whatsapp_job_check($1,$2,$3)", [
        A,
        U,
        J,
      ]),
    ).toBe(false);
  }),
);
it(
  "media denial preserves an independently RLS-visible acquired DDT only",
  run(async () => {
    await db.exec("RESET ROLE");
    await q(
      "UPDATE public.whatsapp_messages SET media_storage_path=$1 WHERE id=$2",
      [A + "/native.jpg", M],
    );
    await q(
      "INSERT INTO storage.objects(bucket_id,name)VALUES('whatsapp-media',$1),('whatsapp-media',$2)",
      [A + "/native.jpg", A + "/other.jpg"],
    );
    await rule(1);
    expect(
      await v("SELECT public.authorization_whatsapp_media_source($1,$2)", [
        A,
        M,
      ]),
    ).toBe(A + "/native.jpg");
    await rule(1, "deny");
    expect(await v("SELECT count(*)::int FROM storage.objects")).toBe(0);
    await db.exec("RESET ROLE");
    await q(
      "INSERT INTO public.ddt_ricezione(company_id,numero_ddt,created_by,ddt_file_bucket,ddt_file_url)VALUES($1,'Native acquired DDT',$2,'whatsapp-media',$3)",
      [A, U, A + "/native.jpg"],
    );
    await as();
    expect(await v("SELECT count(*)::int FROM storage.objects")).toBe(1);
    expect(
      await v("SELECT public.authorization_whatsapp_media_source($1,$2)", [
        A,
        M,
      ]),
    ).toBe(null);
  }),
);
it(
  "configuration leaf never grants native Meta administrator or secret column",
  run(async () => {
    await rule(4);
    expect(await v("SELECT public.puo_gestire_whatsapp($1)", [A])).toBe(false);
    await expect(
      q("SELECT access_token_encrypted FROM public.ai_whatsapp_numbers"),
    ).rejects.toMatchObject({ code: "42501" });
  }),
);
it(
  "delegation capacity distinguishes four native authorities and read-only domains",
  run(async () => {
    await as();
    await db.exec("RESET ROLE");
    for (const n of [1, 2, 3, 4]) {
      expect(
        await v(
          `SELECT private.authorization_whatsapp_${n}_capacity($1,'company')`,
          [A],
        ),
      ).toMatchObject({ legacy_allowed: false, domain_allowed: true });
    }
    await q(
      "UPDATE public.staff_permissions SET can_edit_settings_integrations=true WHERE user_id=$1",
      [U],
    );
    expect(
      await v(
        "SELECT private.authorization_whatsapp_2_capacity($1,'company')",
        [A],
      ),
    ).toMatchObject({ legacy_allowed: true });
    expect(
      await v(
        "SELECT private.authorization_whatsapp_4_capacity($1,'company')",
        [A],
      ),
    ).toMatchObject({ legacy_allowed: true });
    await q(
      "UPDATE public.staff_permissions SET sola_lettura=true WHERE user_id=$1",
      [U],
    );
    expect(
      await v(
        "SELECT private.authorization_whatsapp_4_capacity($1,'company')",
        [A],
      ),
    ).toMatchObject({ domain_allowed: false });
  }),
);

it(
  "owned API binds the actor to auth.uid and rejects malformed actions",
  run(async () => {
    await rule(2);
    expect(
      await v("SELECT public.authorization_whatsapp_self_check($1,2)", [A]),
    ).toMatchObject({ allowed: true });
    expect(
      await v("SELECT public.authorization_whatsapp_self_check($1,NULL)", [A]),
    ).toMatchObject({ allowed: false });
    expect(
      await v("SELECT public.authorization_whatsapp_self_check($1,2)", [B]),
    ).toMatchObject({ allowed: false });
  }),
);
it(
  "SECDEF broadcast child writes cannot bypass a persisted parent denial",
  run(async () => {
    await db.exec("RESET ROLE");
    await q(
      "INSERT INTO public.whatsapp_broadcasts(id,company_id)VALUES($1,$2)",
      [J, A],
    );
    await rule(3, "deny");
    await db.exec("RESET ROLE");
    await expect(
      q(
        "INSERT INTO public.whatsapp_broadcast_recipients(broadcast_id,contact_id,phone)VALUES($1,$2,'393331234567')",
        [J, K],
      ),
    ).rejects.toMatchObject({ code: "42501" });
  }),
);
it(
  "delegated branch receives only the explicitly granted WhatsApp action",
  run(async () => {
    const child = "10000000-0000-4000-8000-000000000004";
    await db.exec("RESET ROLE");
    await q("INSERT INTO public.profiles(id,company_id)VALUES($1,$2)", [
      child,
      A,
    ]);
    await q("INSERT INTO public.user_roles VALUES($1,'company_staff')", [
      child,
    ]);
    await q(
      "INSERT INTO public.staff_permissions(user_id,company_id,can_view_marketing_whatsapp)VALUES($1,$2,false)",
      [child, A],
    );
    await q(
      "INSERT INTO public.hr_profili(id,company_id,user_id,responsabile_id,nome,cognome)VALUES('20000000-0000-4000-8000-000000000001',$1,$2,NULL,'Root','Synthetic'),('20000000-0000-4000-8000-000000000002',$1,$3,'20000000-0000-4000-8000-000000000001','Child','Synthetic')",
      [A, U, child],
    );
    await q(
      "INSERT INTO private.authorization_delegations(company_id,delegate_user_id,granted_by,action_ids,max_scope,recipient_mode)VALUES($1,$2,$2,ARRAY['can_view_marketing_whatsapp.2'],'company','branch')",
      [A, U],
    );
    await rule(2);
    expect(
      await v("SELECT public.authorization_save_user($1,$2,0,'{}',$3::jsonb)", [
        A,
        child,
        JSON.stringify({
          "can_view_marketing_whatsapp.2": {
            decision: "allow",
            scope: "company",
          },
        }),
      ]),
    ).toMatchObject({ changed: true });
    await as(child);
    expect(
      await v("SELECT public.authorization_whatsapp_self_check($1,2)", [A]),
    ).toMatchObject({ allowed: true, granted: true });
    expect(await v("SELECT public.authorization_whatsapp_messages($1)", [A]))
      .toEqual([]);
    expect(await v("SELECT public.puo_gestire_whatsapp($1)", [A])).toBe(false);
  }),
);
