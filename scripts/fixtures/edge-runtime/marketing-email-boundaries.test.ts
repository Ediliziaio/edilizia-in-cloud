/** Actual handlers, actual Supabase SDK and provider pipeline. Every HTTP
 * request stays on this synthetic transport; no external provider is called. */
import { strict as assert } from "node:assert";
type Handler = (r: Request) => Promise<Response> | Response;
const handlers: Record<string, Handler> = {},
  serve = Deno.serve,
  fetchNative = globalThis.fetch;
const C = "af291000-0000-4000-a000-000000000001",
  U = "af291000-0000-4000-a000-000000000010",
  K = "af291000-0000-4000-a000-000000000020",
  M = "af291000-0000-4000-a000-000000000030";
const environment: Record<string, string> = {
  SUPABASE_URL: "https://marketing-fixture.invalid",
  SUPABASE_SERVICE_ROLE_KEY: "synthetic-service",
  SUPABASE_ANON_KEY: "synthetic-anon",
  EMAIL_MARKETING_BATCH_SIZE: "1",
};
const saved = new Map(
  Object.keys(environment).map((k) => [k, Deno.env.get(k)]),
);
for (const [k, v] of Object.entries(environment)) Deno.env.set(k, v);
try {
  Deno.serve = ((h: Handler) => {
    handlers.campaign = h;
  }) as typeof Deno.serve;
  await import("../../../supabase/functions/send-email-campaign/index.ts");
  Deno.serve = ((h: Handler) => {
    handlers.worker = h;
  }) as typeof Deno.serve;
  await import("../../../supabase/functions/process-email-outbox/index.ts");
  Deno.serve = ((h: Handler) => {
    handlers.preview = h;
  }) as typeof Deno.serve;
  await import("../../../supabase/functions/send-test-email/index.ts");
} finally {
  Deno.serve = serve;
}
interface Scenario {
  badActor?: boolean;
  uncertainPrevious?: boolean;
  preview?: boolean;
  positive?: boolean;
  deny?: boolean;
  unavailable?: boolean;
  recipientDeny?: boolean;
  revokeAfterProvider?: boolean;
  missingPayment?: boolean;
  foreignProfile?: boolean;
  sourceMissing?: boolean;
  paid?: boolean;
}
function transport(s: Scenario = {}) {
  const calls: Array<
    {
      host: string;
      path: string;
      method: string;
      body: Record<string, unknown> | null;
      authorization: string | null;
    }
  > = [];
  let providers = 0;
  const campaign = {
    id: K,
    company_id: C,
    name: "Synthetic native campaign",
    status: "draft",
    subject: "Verified source",
    html_content: "<p>Body</p>{{unsubscribe_url}}",
    sender_email: "sender@example.test",
    sender_name: "Source Company",
    type: "broadcast",
  };
  globalThis.fetch = async (input, init) => {
    const r = new Request(input, init),
      u = new URL(r.url),
      body = r.method === "POST" || r.method === "PATCH"
        ? await r.clone().json().catch(() => null)
        : null;
    calls.push({
      host: u.hostname,
      path: u.pathname,
      method: r.method,
      body,
      authorization: r.headers.get("authorization"),
    });
    const json = (data: unknown, status = 200) =>
      Response.json(data, { status });
    if (u.hostname === "api.resend.com") {
      providers++;
      return s.revokeAfterProvider
        ? json({ message: "unknown prior outcome" }, 500)
        : json({ id: "synthetic-provider-id" });
    }
    assert.equal(
      u.hostname,
      "marketing-fixture.invalid",
      "no real HTTP is authorized",
    );
    if (u.pathname === "/auth/v1/user") {
      return json({ id: U, email: "caller@example.test" });
    }
    if (u.pathname === "/rest/v1/user_roles") return json([]);
    if (u.pathname === "/rest/v1/profiles") {
      return json({
        id: U,
        company_id: s.foreignProfile
          ? "af291000-0000-4000-a000-000000000002"
          : C,
      });
    }
    if (u.pathname === "/rest/v1/rpc/authorization_marketing_campaign_check") {
      assert.deepEqual(body, {
        _company: C,
        _campaign: K,
        _actor: r.headers.get("x-synthetic-system") ? null : body?._actor,
        _preview: s.preview ?? false,
      });
      assert.ok(
        body?._actor === U || body?._actor === null,
        "actor comes from actual Auth or persisted background source",
      );
      return s.unavailable ? json({ message: "unavailable" }, 503) : json({
        allowed: !(s.deny || s.revokeAfterProvider && providers > 0),
        source_required: !!s.positive,
        actor_id: s.badActor ? "forged-body-actor" : U,
      });
    }
    if (u.pathname === "/rest/v1/rpc/authorization_marketing_recipient_check") {
      assert.equal(body?._contact, M);
      assert.equal(body?._recipient, "recipient@example.test");
      return json(!s.recipientDeny);
    }
    if (u.pathname === "/rest/v1/email_campaigns") {
      if (r.method === "PATCH") {
        return u.searchParams.has("select") ? json({ id: K }) : json(null);
      }
      if (r.headers.get("authorization") === "Bearer synthetic-user") {
        return json(s.sourceMissing ? null : { id: K });
      }
      return json(campaign);
    }
    if (u.pathname === "/rest/v1/companies") {
      return json({
        payment_method: s.missingPayment ? "none" : "comped",
        status: "active",
        business_name: "Native Company",
      });
    }
    if (u.pathname === "/rest/v1/company_email_domains") {
      return json({
        id: "domain",
        is_active: true,
        ee_spf_verified: true,
        ee_dkim_verified: true,
      });
    }
    if (u.pathname === "/rest/v1/marketing_contacts") {
      const contacts = [{
        id: M,
        company_id: C,
        email: "recipient@example.test",
        first_name: "Synthetic",
        last_name: "Contact",
        unsubscribed: false,
        optout_email: false,
      }];
      // Prima di ogni gruppo il codice rilegge i contatti con id=in.(…): è un elenco.
      return json(
        u.searchParams.get("id")?.startsWith("eq.") ? contacts[0] : contacts,
      );
    }
    if (
      u.pathname === "/rest/v1/company_email_preferences" ||
      u.pathname === "/rest/v1/email_oauth_connections"
    ) return json(null);
    if (u.pathname === "/rest/v1/email_suppressions") return json([]);
    if (u.pathname === "/rest/v1/email_logs") {
      return json(
        r.method === "GET"
          ? (s.uncertainPrevious &&
              u.searchParams.get("metadata")?.startsWith("cs.")
            ? [{ id: "persisted-uncertain-attempt" }]
            : [])
          : null,
      );
    }
    if (u.pathname === "/rest/v1/company_billing_overrides") {
      return json({
        is_enabled: true,
        is_free: !s.paid,
        price_per_unit_eur: 1,
      });
    }
    // Quota mensile: zero email comprese, così l'invio a pagamento scala davvero il credito.
    if (u.pathname === "/rest/v1/rpc/get_company_email_quota") {
      return json({
        company_id: C,
        is_free: !s.paid,
        wallet_sends_blocked: false,
        remaining: 0,
        effective_price_eur: 1,
        wallet_balance_eur: 10,
      });
    }
    if (
      u.pathname === "/rest/v1/rpc/deduct_email_credits_with_log" ||
      u.pathname === "/rest/v1/rpc/add_email_credits_with_log"
    ) return json({ balance_before: 10, balance_after: 9 });
    if (u.pathname === "/rest/v1/rpc/impostazione_piattaforma") {
      const settings: Record<string, string> = {
        email_marketing_require_custom_domain: "false",
        email_marketing_provider: "resend",
        email_marketing_api_key: "synthetic-key",
        email_marketing_from_address: "sender@example.test",
        email_marketing_domain: "example.test",
        email_transactional_provider: "resend",
        email_transactional_api_key: "synthetic-key",
        email_transactional_from_address: "sender@example.test",
      };
      return json(settings[String(body?.p_chiave)] ?? "");
    }
    // Reproduce the actual phantom enterprise schema: both select/insert fail.
    // The campaign's existing direct provider fallback remains under the guard.
    if (u.pathname === "/rest/v1/email_outbox") {
      return json({
        code: "PGRST204",
        message: "Native enterprise columns unavailable",
      }, 400);
    }
    if (u.pathname === "/rest/v1/rpc/has_role") return json(false);
    if (u.pathname === "/rest/v1/rpc/claim_email_outbox_jobs") {
      return json(
        { code: "PGRST202", message: "Native claim RPC absent" },
        404,
      );
    }
    if (
      [
        "/rest/v1/email_delivery_log",
        "/rest/v1/system_health_metrics",
        "/rest/v1/edge_function_metrics",
      ].includes(u.pathname)
    ) return json(null);
    throw Error("Unexpected synthetic HTTP " + r.method + " " + u.pathname);
  };
  return calls;
}
const request = (body: unknown = {}, service = false) =>
  new Request("https://marketing-fixture.invalid/functions/v1/test?warmup=1", {
    method: "POST",
    headers: {
      authorization: "Bearer " +
        (service ? "synthetic-service" : "synthetic-user"),
      "content-type": "application/json",
    },
    body: JSON.stringify({
      campaignId: K,
      actor_id: "forged",
      company_id: "forged",
      ...body as object,
    }),
  });
const providerCalls = (calls: ReturnType<typeof transport>) =>
  calls.filter((c) => c.host === "api.resend.com");
for (const positive of [false, true]) {
  Deno.test(`campaign ${positive ? "new grant" : "inherited"}: real provider fallback stays operational under source guards`, async () => {
    const calls = transport({ positive });
    try {
      const r = await handlers.campaign(request());
      assert.equal(r.status, 200, await r.clone().text());
      assert.equal((await r.json()).sent, 1);
      assert.equal(providerCalls(calls).length, 1);
      assert.ok(
        calls.filter((c) =>
          c.path.endsWith("authorization_marketing_campaign_check")
        ).length >= 2,
      );
      assert.ok(
        calls.some((c) =>
          c.path.endsWith("authorization_marketing_recipient_check")
        ),
      );
      assert.equal(
        calls.some((c) =>
          c.path.endsWith("email_campaigns") && c.body?.status === "sent"
        ),
        true,
      );
    } finally {
      globalThis.fetch = fetchNative;
    }
  });
}
for (const unavailable of [false, true]) {
  Deno.test(`campaign initial ${unavailable ? "unavailable" : "deny"} never claims or sends`, async () => {
    const calls = transport({ deny: !unavailable, unavailable });
    try {
      const r = await handlers.campaign(request());
      assert.equal(r.status, unavailable ? 503 : 403);
      assert.equal(providerCalls(calls).length, 0);
      assert.ok(
        !calls.some((c) =>
          c.path.endsWith("email_campaigns") && c.method === "PATCH"
        ),
      );
    } finally {
      globalThis.fetch = fetchNative;
    }
  });
}
Deno.test("campaign new MCA grant uses real JWT source projection and never trusts body actor", async () => {
  const calls = transport({ positive: true, foreignProfile: true });
  try {
    const r = await handlers.campaign(request());
    assert.equal(r.status, 200, await r.clone().text());
    assert.equal(providerCalls(calls).length, 1);
    assert.ok(
      calls.some((c) =>
        c.path.endsWith("email_campaigns") &&
        c.authorization === "Bearer synthetic-user"
      ),
    );
  } finally {
    globalThis.fetch = fetchNative;
  }
});
Deno.test("campaign new grant with invisible source stops before payment/provider effects", async () => {
  const calls = transport({ positive: true, sourceMissing: true });
  try {
    const r = await handlers.campaign(request());
    assert.equal(r.status, 403);
    assert.equal(providerCalls(calls).length, 0);
  } finally {
    globalThis.fetch = fetchNative;
  }
});
Deno.test("campaign persisted recipient revocation stops provider and refunds only known unsent credit", async () => {
  const calls = transport({ recipientDeny: true, paid: true });
  try {
    const r = await handlers.campaign(request());
    assert.equal(r.status, 403, await r.clone().text());
    assert.equal(providerCalls(calls).length, 0);
    assert.equal(
      calls.find((c) => c.path.endsWith("add_email_credits_with_log"))?.body
        ?.p_amount,
      1,
    );
  } finally {
    globalThis.fetch = fetchNative;
  }
});
Deno.test("campaign revocation after uncertain provider response stops retry and never refunds uncertain delivery", async () => {
  const calls = transport({
    positive: true,
    revokeAfterProvider: true,
    paid: true,
  });
  try {
    const r = await handlers.campaign(request());
    assert.equal(r.status, 403, await r.clone().text());
    assert.equal(providerCalls(calls).length, 1);
    assert.equal(
      calls.some((c) => c.path.endsWith("add_email_credits_with_log")),
      false,
    );
    assert.ok(
      calls.some((c) =>
        c.path.endsWith("email_logs") &&
        (c.body?.metadata as Record<string, unknown> | undefined)
            ?.email_authorization_delivery === "uncertain"
      ),
    );
  } finally {
    globalThis.fetch = fetchNative;
  }
});
Deno.test("new campaign grant rejects ignored attachments rather than reporting a successful attachment send", async () => {
  const calls = transport({ positive: true });
  try {
    const r = await handlers.campaign(
      request({ attachments: [{ path: "forged" }] }),
    );
    assert.equal(r.status, 400);
    assert.equal(providerCalls(calls).length, 0);
  } finally {
    globalThis.fetch = fetchNative;
  }
});
Deno.test("native missing-payment precedence remains402 and never reaches provider", async () => {
  const calls = transport({ missingPayment: true, unavailable: true });
  try {
    const r = await handlers.campaign(request());
    assert.equal(r.status, 402);
    assert.equal(providerCalls(calls).length, 0);
    assert.equal(
      calls.some((c) =>
        c.path.endsWith("authorization_marketing_campaign_check")
      ),
      false,
    );
  } finally {
    globalThis.fetch = fetchNative;
  }
});
Deno.test("scheduled campaign uses persisted source with no request-supplied actor", async () => {
  const calls = transport({ positive: true });
  try {
    const r = await handlers.campaign(request({}, true));
    assert.equal(r.status, 200, await r.clone().text());
    assert.equal(providerCalls(calls).length, 1);
    assert.ok(
      calls.filter((c) =>
        c.path.endsWith("authorization_marketing_campaign_check")
      ).every((c) => c.body?._actor === null),
    );
  } finally {
    globalThis.fetch = fetchNative;
  }
});
Deno.test("native absent enterprise worker RPC still fails with zero provider traffic", async () => {
  const calls = transport();
  try {
    const r = await handlers.worker(request({}, true));
    assert.equal(r.status, 500);
    assert.equal(providerCalls(calls).length, 0);
    assert.ok(calls.some((c) => c.path.endsWith("claim_email_outbox_jobs")));
  } finally {
    globalThis.fetch = fetchNative;
  }
});
Deno.test("ordinary staff cannot invoke the enterprise worker", async () => {
  const calls = transport();
  try {
    const r = await handlers.worker(request());
    assert.equal(r.status, 403);
    assert.equal(providerCalls(calls).length, 0);
    assert.equal(
      calls.some((c) => c.path.endsWith("claim_email_outbox_jobs")),
      false,
    );
  } finally {
    globalThis.fetch = fetchNative;
  }
});
Deno.test("campaign preview deny uses its real handler before provider", async () => {
  const calls = transport({ preview: true, deny: true });
  try {
    const r = await handlers.preview(request({ to: "caller@example.test" }));
    assert.equal(r.status, 403, await r.clone().text());
    assert.equal(providerCalls(calls).length, 0);
  } finally {
    globalThis.fetch = fetchNative;
  }
});
Deno.test("allowed campaign preview uses the same real provider pipeline and verified campaign source", async () => {
  const calls = transport({ preview: true, positive: true });
  try {
    const r = await handlers.preview(request({ to: "caller@example.test" }));
    assert.equal(r.status, 200, await r.clone().text());
    assert.equal(providerCalls(calls).length, 1);
    assert.ok(
      calls.filter((c) =>
        c.path.endsWith("authorization_marketing_campaign_check")
      ).every((c) => c.body?._preview === true),
    );
  } finally {
    globalThis.fetch = fetchNative;
  }
});
Deno.test("new preview cannot use an invisible persisted contact for personalization", async () => {
  const calls = transport({
    preview: true,
    positive: true,
    recipientDeny: true,
  });
  try {
    const r = await handlers.preview(
      request({ to: "caller@example.test", previewContactId: M }),
    );
    assert.equal(r.status, 403, await r.clone().text());
    assert.equal(providerCalls(calls).length, 0);
  } finally {
    globalThis.fetch = fetchNative;
  }
});
Deno.test("native sender/domain testMode does not acquire a campaign-marketing prerequisite", async () => {
  const calls = transport({ deny: true });
  try {
    const r = await handlers.preview(
      request({
        to: "caller@example.test",
        testMode: true,
        company_id: C,
        stream: "transactional",
      }),
    );
    assert.equal(r.status, 200, await r.clone().text());
    assert.equal(providerCalls(calls).length, 1);
    assert.equal(
      calls.some((c) =>
        c.path.endsWith("authorization_marketing_campaign_check")
      ),
      false,
    );
  } finally {
    globalThis.fetch = fetchNative;
  }
});
Deno.test("a previous persisted uncertain delivery blocks manual retry without provider or credit changes", async () => {
  const calls = transport({ uncertainPrevious: true });
  try {
    const r = await handlers.campaign(request());
    assert.equal(r.status, 409, await r.clone().text());
    assert.equal(providerCalls(calls).length, 0);
    assert.equal(
      calls.some((c) => c.path.endsWith("deduct_email_credits_with_log")),
      false,
    );
  } finally {
    globalThis.fetch = fetchNative;
  }
});
Deno.test("malformed positive campaign authority cannot lose its verified actor", async () => {
  const calls = transport({ positive: true, badActor: true });
  try {
    const r = await handlers.campaign(request());
    assert.equal(r.status, 503, await r.clone().text());
    assert.equal(providerCalls(calls).length, 0);
  } finally {
    globalThis.fetch = fetchNative;
  }
});
Deno.test("fixture restores environment", () => {
  for (const [k, v] of saved) {
    if (v === undefined) Deno.env.delete(k);
    else Deno.env.set(k, v);
  }
  globalThis.fetch = fetchNative;
});
