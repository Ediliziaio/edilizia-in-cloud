/** Actual handlers, actual Supabase SDK and source checks, synthetic HTTP only. */
import { strict as assert } from "node:assert";
type Handler = (req: Request) => Promise<Response> | Response;
const handlers: Record<string, Handler> = {},
  serve = Deno.serve,
  nativeFetch = fetch;
const C = "af240000-0000-4000-8000-000000000001",
  U = "af240000-0000-4000-8000-000000000010",
  N = "af240000-0000-4000-8000-000000000020",
  M = "af240000-0000-4000-8000-000000000030";
const env = {
  SUPABASE_URL: "https://wa-fixture.invalid",
  SUPABASE_ANON_KEY: "synthetic-anon",
  SUPABASE_SERVICE_ROLE_KEY: "synthetic-service",
  INTERNAL_CRON_SECRET: "synthetic-cron",
};
const previous = new Map(Object.keys(env).map((k) => [k, Deno.env.get(k)]));
for (const [k, v] of Object.entries(env)) Deno.env.set(k, v);
try {
  for (
    const [name, path] of [
      ["send", "whatsapp-send"],
      ["locale", "company-openwa"],
      ["media", "whatsapp-media-access"],
      ["connect", "whatsapp-connect"],
      ["templates", "whatsapp-templates"],
      ["profile", "whatsapp-profilo"],
      ["sync", "sync-meta-templates"],
    ]
  ) {
    Deno.serve = ((h: Handler) => {
      handlers[name] = h;
    }) as typeof Deno.serve;
    await import("../../../supabase/functions/" + path + "/index.ts");
  }
} finally {
  Deno.serve = serve;
}
interface Scenario {
  deny?: boolean;
  unavailable?: boolean;
  positive?: boolean;
  revoke?: boolean;
  commercialDeny?: boolean;
  consent?: "blocked" | "unavailable";
  missingPayment?: boolean;
  foreign?: boolean;
  missingSender?: boolean;
  onlyAssigned?: boolean;
  admin?: boolean;
  missingMedia?: boolean;
  revokeAction?: boolean;
}
function transport(s: Scenario = {}) {
  const calls: {
    path: string;
    body: Record<string, unknown> | null;
    authorization: string | null;
  }[] = [];
  let providers = 0, attempts = 0, actionChecks = 0;
  globalThis.fetch = async (input, init) => {
    const req = new Request(input, init),
      url = new URL(req.url),
      body = ["POST", "PATCH"].includes(req.method)
        ? await req.clone().json().catch(() => null)
        : null;
    calls.push({
      path: url.pathname,
      body,
      authorization: req.headers.get("authorization"),
    });
    const json = (data: unknown, status = 200) =>
      Response.json(data, { status });
    if (url.hostname === "graph.facebook.com") {
      providers++;
      return json({ messages: [{ id: "wamid.synthetic" }], success: true });
    }
    assert.equal(
      url.hostname,
      "wa-fixture.invalid",
      "No HTTP can reach a real provider",
    );
    if (url.pathname === "/auth/v1/user") {
      return json({
        id: U,
        email: "office@example.test",
        role: "authenticated",
        aud: "authenticated",
      });
    }
    if (url.pathname.startsWith("/storage/v1/object/sign/")) {
      return json({
        signedURL: "/object/sign/whatsapp-media/synthetic?token=short",
      });
    }
    const rpc = url.pathname.match(/\/rpc\/(.+)$/)?.[1];
    if (rpc) {
      if (rpc === "wa_care_consent") {
        assert.equal(body?.p_company,C);
        assert.ok(body?.p_phone);
        return s.consent==="unavailable" ? json({message:"unavailable"},503) : json(s.consent!=="blocked");
      }
      if (rpc === "authorization_whatsapp_action_check") {
        actionChecks++;
        assert.equal(body?._actor, U);
        return s.unavailable ? json({ message: "unavailable" }, 503) : json({
          allowed: !s.deny && !(s.revokeAction && actionChecks >= 3),
          granted: s.positive ?? false,
        });
      }
      if (rpc === "authorization_whatsapp_meta_attempt") {
        attempts++;
        assert.equal(body?._actor, U);
        assert.equal(body?._operation, M);
        return json(!(s.revoke && attempts >= 2));
      }
      if (rpc === "authorization_whatsapp_media_source") {
        return json(s.missingMedia ? null : C + "/persisted.jpg");
      }
      if (rpc === "user_can_access_company") return json(!s.foreign);
      if (rpc === "utente_bloccato") return json(false);
      if (rpc === "has_permission_for_company") return json(false);
      if (rpc === "commercial_message_send_context") {
        return json({
          allowed: !s.commercialDeny,
          scope: null,
          contact_id: null,
        });
      }
      if (rpc === "resolve_company_feature") {
        return json([{ is_enabled: true }]);
      }
      if (rpc === "whatsapp_window_status") {
        return json({ open: true, lastInboundAt: new Date().toISOString() });
      }
      if (rpc === "whatsapp_operation_claim") {
        return json({ id: M, state: "claimed" });
      }
      if (rpc === "whatsapp_operation_charge") return json({ success: true });
      if (rpc === "whatsapp_operation_finish") return json(true);
      if (rpc === "commercial_openwa_visible_jobs") {
        return json([{
          id: M,
          status: "queued",
          purpose: "marketing",
          attempts: 0,
          max_attempts: 3,
        }]);
      }
      if (rpc === "commercial_openwa_cancel_job") return json(true);
      if (rpc === "commercial_openwa_threads") {
        return json([{ id: M, body: "Authorized native conversation" }]);
      }
      throw Error("Unhandled real RPC " + rpc);
    }
    const table = url.pathname.match(/\/rest\/v1\/([^/]+)$/)?.[1];
    if (table) {
      if (req.method !== "GET") return json(body ?? {});
      const single = req.headers.get("accept")?.includes("object");
      const row = table === "profiles"
        ? { id: U, company_id: s.foreign ? "foreign" : C, is_blocked: false }
        : table === "user_roles"
        ? { role: s.admin ? "company_admin" : "company_staff" }
        : table === "staff_permissions"
        ? {
          only_assigned: !!s.onlyAssigned,
          only_my_warehouse: false,
          sola_lettura: false,
        }
        : table === "companies"
        ? {
          id: C,
          status: "active",
          payment_method: s.missingPayment ? "none" : "comped",
        }
        : table === "company_billing_overrides"
        ? { is_enabled: true, is_free: true }
        : table === "ai_whatsapp_numbers"
        ? (s.missingSender ? null : {
          id: N,
          company_id: C,
          phone_number_id: "phone-id",
          access_token_encrypted: "opaque-synthetic-token",
          numero: "+39021234567",
          waba_id: "waba-id",
        })
        : table === "company_openwa_access"
        ? {
          company_id: C,
          enabled: true,
          suspended: false,
          preferred_provider: "meta",
        }
        : null;
      return json(single ? row : row ? [row] : []);
    }
    throw Error("Unhandled real SDK HTTP " + url.pathname);
  };
  return { calls, providers: () => providers, attempts: () => attempts };
}
const request = (body: unknown, service = false) =>
  new Request("https://wa-fixture.invalid/functions/v1/test", {
    method: "POST",
    headers: {
      Authorization: "Bearer " +
        (service ? "synthetic-service" : "synthetic-user-jwt"),
      "Content-Type": "application/json",
      "user-agent": "pg_net",
    },
    body: JSON.stringify(body),
  });
const sendBody = {
  company_id: C,
  to: "+393331234567",
  wa_number_id: N,
  type: "text",
  text: "Preserved native text",
  idempotency_key: "native-key",
};
const test = (name: string, fn: () => Promise<void>) =>
  Deno.test({
    name,
    sanitizeOps: false,
    sanitizeResources: false,
    fn: async () => {
      try {
        await fn();
      } finally {
        globalThis.fetch = nativeFetch;
      }
    },
  });
for (const positive of [false, true]) {
  test(
    "Meta " + (positive ? "new grant" : "inherited membership") +
      " sends through native billing, sender and operation",
    async () => {
      const t = transport({ positive });
      const res = await handlers.send(request(sendBody));
      assert.equal(res.status, 200, await res.text());
      assert.equal(t.providers(), 1);
      assert.equal(t.attempts(), 2);
    },
  );
}
for (
  const [scenario, status] of [
    [{ deny: true }, 403],
    [{ unavailable: true }, 503],
    [{ revoke: true }, 403],
    [{ commercialDeny: true }, 403],
    [{ consent: "blocked" }, 403],
    [{ consent: "unavailable" }, 503],
    [{ missingPayment: true }, 402],
    [{ foreign: true }, 403],
    [{ missingSender: true }, 400],
  ] as [Scenario, number][]
) {
  test(
    "Meta blocks " + JSON.stringify(scenario) + " before provider",
    async () => {
      const t = transport(scenario);
      const res = await handlers.send(request(sendBody));
      assert.equal(res.status, status, await res.text());
      assert.equal(t.providers(), 0);
    },
  );
}
test("native service automation sends without inventing a human actor", async () => {
  const t = transport({ deny: true });
  const res = await handlers.send(request(sendBody, true));
  assert.equal(res.status, 200, await res.text());
  assert(
    !t.calls.some((c) =>
      c.path.endsWith("authorization_whatsapp_action_check")
    ),
  );
  assert.equal(t.providers(), 1);
});
for (
  const action of ["threads", "list_queue", "cancel_queue", "set_provider"]
) {
  test("OpenWA new grant operates real " + action, async () => {
    const t = transport({ positive: true });
    const res = await handlers.locale(
      request({ company_id: C, action, job_id: M, provider: "openwa" }),
    );
    assert.equal(res.status, 200, await res.text());
    assert.equal(t.providers(), 0);
  });
  test(
    "OpenWA deny blocks " + action + " before source mutations/provider",
    async () => {
      const t = transport({ deny: true });
      const res = await handlers.locale(
        request({ company_id: C, action, job_id: M, provider: "openwa" }),
      );
      assert.equal(res.status, 403, await res.text());
      assert(
        !t.calls.some((c) => c.path.endsWith("commercial_openwa_cancel_job")),
      );
      assert.equal(t.providers(), 0);
    },
  );
}
test("whole conversation grant preserves only-assigned native restriction", async () => {
  transport({ positive: true, onlyAssigned: true });
  assert.equal(
    (await handlers.locale(request({ company_id: C, action: "threads" })))
      .status,
    403,
  );
});
for (const name of ["connect", "templates", "profile", "sync"]) {
  test(
    "positive4 does not promote staff to native Meta administrator " + name,
    async () => {
      const t = transport({ positive: true });
      const res = await handlers[name](
        request({
          company_id: C,
          wa_number_id: N,
          action: "create",
          azione: "salva",
          code: "synthetic",
        }),
      );
      assert.equal(res.status, 403, await res.text());
      assert.equal(t.providers(), 0);
    },
  );
}
test("media signs only source returned under verified JWT, never caller path", async () => {
  const t = transport();
  const res = await handlers.media(
    request({
      company_id: C,
      message_id: M,
      path: "foreign/stolen",
      bucket: "private",
    }),
  );
  assert.equal(res.status, 200, await res.text());
  const sign = t.calls.find((c) =>
    c.path.startsWith("/storage/v1/object/sign/")
  );
  assert(sign?.path.endsWith(C + "/persisted.jpg"));
  assert(sign);
  assert.equal(sign.authorization, "Bearer synthetic-service");
  const source = t.calls.find((c) =>
    c.path.endsWith("authorization_whatsapp_media_source")
  );
  assert.equal(source?.authorization, "Bearer synthetic-user-jwt");
});
test("media missing native source cannot sign anything", async () => {
  const t = transport({ missingMedia: true });
  assert.equal(
    (await handlers.media(request({ company_id: C, message_id: M }))).status,
    403,
  );
  assert(!t.calls.some((c) => c.path.startsWith("/storage/")));
});

for (const name of ["connect", "templates", "profile", "sync"]) {
  test(
    "native Meta admin policy unavailable stops " + name + " before provider",
    async () => {
      const t = transport({ admin: true, unavailable: true });
      const res = await handlers[name](
        request({
          company_id: C,
          wa_number_id: N,
          action: "create",
          azione: "salva",
          code: "synthetic",
        }),
      );
      assert.equal(res.status, 503, await res.text());
      assert.equal(t.providers(), 0);
    },
  );
}
for (const revokeAction of [false, true]) {
  test(
    "native admin template preserves creation and checks again immediately before provider " +
      revokeAction,
    async () => {
      const t = transport({ admin: true, revokeAction });
      const res = await handlers.templates(request({
        company_id: C,
        wa_number_id: N,
        action: "create",
        template: {
          name: "native_model",
          category: "UTILITY",
          language: "it",
          components: [{ type: "BODY", text: "Native template body" }],
        },
      }));
      assert.equal(res.status, revokeAction ? 403 : 200, await res.text());
      assert.equal(t.providers(), revokeAction ? 0 : 1);
    },
  );
}
test("automatic native template refresh does not acquire a human permission prerequisite", async () => {
  const t = transport({ deny: true });
  const res = await handlers.sync(request({}, true));
  assert.equal(res.status, 200, await res.text());
  assert.equal(t.providers(), 1);
  assert(
    !t.calls.some((c) =>
      c.path.endsWith("authorization_whatsapp_action_check")
    ),
  );
});
Deno.test("restore WhatsApp synthetic environment", () => {
  for (const [k, v] of previous) {
    if (v === undefined) Deno.env.delete(k);
    else Deno.env.set(k, v);
  }
});
