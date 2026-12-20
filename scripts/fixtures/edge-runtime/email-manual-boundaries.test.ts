/** Actual handlers and SDK, synthetic HTTP only. No database/provider socket. */
import { strict as assert } from "node:assert";

const U = "af240000-0000-4000-a000-000000000010";
const C = "af240000-0000-4000-a000-000000000001";
const OTHER = "af240000-0000-4000-a000-000000000002";
const D = "af240000-0000-4000-a000-000000000050";
type Handler = (request: Request) => Response | Promise<Response>;
const handlers: Record<string, Handler> = {};
const serve = Deno.serve, originalFetch = globalThis.fetch;
const settings: Record<string, string> = {
  SUPABASE_URL: "https://email-manual-fixture.invalid",
  SUPABASE_SERVICE_ROLE_KEY: "synthetic-service",
  SUPABASE_ANON_KEY: "synthetic-anon",
  EMAIL_OAUTH_STATE_SECRET: "synthetic-state",
  GOOGLE_GMAIL_CLIENT_ID: "synthetic.apps.googleusercontent.com",
  GOOGLE_GMAIL_CLIENT_SECRET: "synthetic-oauth",
};
const env = new Map(
  Object.keys(settings).map((key) => [key, Deno.env.get(key)]),
);
for (const [key, value] of Object.entries(settings)) Deno.env.set(key, value);
try {
  for (
    const [name, load] of [
      [
        "email-oauth-start",
        () => import("../../../supabase/functions/email-oauth-start/index.ts"),
      ],
      [
        "email-oauth-callback",
        () =>
          import("../../../supabase/functions/email-oauth-callback/index.ts"),
      ],
      [
        "send-invoice-email",
        () => import("../../../supabase/functions/send-invoice-email/index.ts"),
      ],
      [
        "send-documento-email",
        () =>
          import("../../../supabase/functions/send-documento-email/index.ts"),
      ],
      [
        "send-order-message",
        () => import("../../../supabase/functions/send-order-message/index.ts"),
      ],
      [
        "send-quote-signature",
        () =>
          import("../../../supabase/functions/send-quote-signature/index.ts"),
      ],
      [
        "email-imap-test",
        () => import("../../../supabase/functions/email-imap-test/index.ts"),
      ],
      [
        "manage-email-domain",
        () =>
          import("../../../supabase/functions/manage-email-domain/index.ts"),
      ],
    ] as const
  ) {
    Deno.serve = ((handler: Handler) => {
      handlers[name] = handler;
    }) as typeof Deno.serve;
    await load();
    assert.ok(handlers[name]);
  }
} finally {
  Deno.serve = serve;
}
const request = (body: unknown) =>
  new Request("https://email-manual-fixture.invalid/functions/v1/test", {
    method: "POST",
    headers: {
      Authorization: "Bearer synthetic-user",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });
const base64 = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_")
    .replace(/=+$/g, "");
async function state() {
  const enc = new TextEncoder();
  const payload = base64(
    enc.encode(
      JSON.stringify({
        user_id: U,
        company_id: C,
        provider: "gmail",
        nonce: "synthetic",
        iat: Date.now(),
      }),
    ),
  );
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(settings.EMAIL_OAUTH_STATE_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return payload + "." +
    base64(
      new Uint8Array(
        await crypto.subtle.sign("HMAC", key, enc.encode(payload)),
      ),
    );
}
interface Scenario {
  deny?: string;
  denyAfterPreparation?: boolean;
  unavailable?: boolean;
  connection?: boolean;
  atomicDeny?: boolean;
  delegated?: boolean;
  nativeDocument?: boolean;
  nativeQuote?: boolean;
  deniedQuoteAction?: 4 | 5;
  settingsGrant?: boolean;
  denyAtProvider?: boolean;
  retryThenRevoke?: boolean;
  explicitDocumentGrant?: boolean;
  nativeSource?: boolean;
  nativeQuoteRevokedAfterPdf?: boolean;
}
function transport(s: Scenario) {
  const calls: Array<
    { path: string; method: string; body: Record<string, unknown> | null }
  > = [];
  globalThis.fetch = async (input, init) => {
    const r = new Request(input, init), url = new URL(r.url);
    const body = r.method === "POST" || r.method === "PATCH"
      ? await r.clone().json().catch(() => null)
      : null;
    calls.push({ path: url.hostname + url.pathname, method: r.method, body });
    const json = (data: unknown, status = 200) =>
      Response.json(data, { status });
    if (url.hostname === "oauth2.googleapis.com") {
      return json({
        access_token: "synthetic",
        expires_in: 3600,
        scope: "email",
      });
    }
    if (url.hostname === "www.googleapis.com") {
      return json({ email: "own@example.test" });
    }
    if (url.hostname === "api.resend.com") {
      return s.retryThenRevoke ? Response.json({message:"rate limited"},{status:429,headers:{"Retry-After":"0"}}) : json({ id: "synthetic-provider-id" });
    }
    assert.equal(
      url.hostname,
      "email-manual-fixture.invalid",
      "no external network is authorized",
    );
    const path = url.pathname;
    if (path === "/auth/v1/user") {
      return json({ id: U, email: "own@example.test" });
    }
    if (path === "/rest/v1/profiles") {
      return json({
        id: U,
        company_id: s.delegated ? OTHER : C,
        first_name: "Synthetic",
      });
    }
    if (path === "/rest/v1/user_roles") {
      return json([{ role: s.delegated ? "accountant" : "company_staff" }]);
    }
    if (path === "/rest/v1/multi_company_access") {
      return json({ company_id: C, status: "active", expires_at: null });
    }
    if (path === "/rest/v1/active_impersonations") return json(null);
    if (path === "/rest/v1/rpc/authorization_email_connection_check") {
      assert.equal(
        r.headers.get("authorization"),
        "Bearer synthetic-service",
        "the permission RPC uses the service credential, never the user client",
      );
      assert.equal(body?._company, C);
      assert.equal(body?._actor, U);
      return s.unavailable
        ? json({ message: "temporary unavailable" }, 503)
        : json(s.connection !== false);
    }
    if (path === "/rest/v1/rpc/authorization_email_oauth_connect") {
      assert.equal(body?.p_user_id, U);
      assert.equal(body?.p_company_id, C);
      assert.equal(body?.p_email_address, "own@example.test");
      return s.atomicDeny
        ? json({ code: "42501", message: "connection denied" }, 403)
        : json(D);
    }
    if (path === "/rest/v1/rpc/email_seed_user_folders") return json(null);
    if (path === "/rest/v1/rpc/aziende_amministrate") return json([]);
    if (
      path === "/rest/v1/rpc/has_role" ||
      path === "/rest/v1/rpc/has_permission_for_company"
    ) return json(false);
    if (path === "/rest/v1/rpc/authorization_email_settings_check") {
      assert.equal(body?._company, C);
      assert.equal(body?._actor, U);
      return json(
        s.settingsGrant === true && body?._action === "email_caselle.5",
      );
    }
    if(path==="/rest/v1/rpc/authorization_email_document_needs_source") {
      assert.equal(body?._company,C);assert.equal(body?._actor,U);
      return s.unavailable?json({message:"temporary unavailable"},503):json(s.explicitDocumentGrant===true);
    }
    if(path==="/rest/v1/rpc/authorization_email_document_visible") {
      assert.equal(r.headers.get("authorization"),"Bearer synthetic-user");
      assert.equal(body?._company,C);assert.equal(body?._document,D);
      return json(s.nativeSource!==false);
    }
    if (path === "/rest/v1/rpc/authorization_email_service_check" || path === "/rest/v1/rpc/authorization_email_document_check") {
      if(path.endsWith("authorization_email_document_check")) {
        assert.equal(body?._document,D);
        assert.ok(["invoice","fiscal","quote","order"].includes(String(body?._kind)));
        assert.equal(body?._native_source,s.explicitDocumentGrant===true?true:null);
      }
      assert.equal(body?._company, C);
      assert.equal(body?._actor, U);
      const retryRevoked=s.retryThenRevoke && calls.some(c=>c.path==="api.resend.com/emails");
      const atProvider = s.denyAtProvider && calls.filter(c => c.body?._action === "email_documenti.2").length > 2;
      const afterPreparation = calls.filter((c) =>
        c.body?._action === "email_documenti.2"
      ).length > 1;
      return s.unavailable
        ? json({ message: "temporary unavailable" }, 503)
        : json(
          body?._action !== s.deny && !atProvider && !retryRevoked &&
            !(s.denyAfterPreparation && afterPreparation),
        );
    }
    if (path === "/rest/v1/rpc/puo_gestire_documento_fiscale") {
      return json(s.nativeDocument !== false);
    }
    if (path === "/rest/v1/rpc/authorization_vendite_negata") {
      assert.equal(body?._user,U);
      assert.equal(body?._company,C);
      assert.equal(body?._domain,"can_view_preventivi");
      assert.ok(body?._action===4 || body?._action===5);
      return json(body?._action===s.deniedQuoteAction);
    }
    if (path === "/rest/v1/rpc/preventivo_modificabile") {
      return json(s.nativeQuote !== false && !(s.nativeQuoteRevokedAfterPdf && calls.some(c=>c.path.endsWith("/generate-quote-pdf"))));
    }
    if (path === "/rest/v1/invoices") {
      return json({
        id: D,
        company_id: C,
        total: 100,
        invoice_lines: [],
        number: "1",
        document_type: "fattura",
      });
    }
    if (path === "/rest/v1/documenti_fiscali") {
      return json({
        id: D,
        company_id: C,
        tipo: "fattura",
        numero: "1",
        totale_documento: 100,
        cliente_snapshot: { ragione_sociale: "Recipient" },
        righe: [],
      });
    }
    if (path === "/rest/v1/quotes") {
      return json({ id: D, company_id: C, status: "bozza" });
    }
    if (path === "/rest/v1/orders") return json({ id: D, company_id: C });
    if (path === "/rest/v1/companies") {
      return json({ name: "Synthetic", id: C });
    }
    if (path === "/rest/v1/anagrafica_azienda") {
      return json({ company_id: C, ragione_sociale: "Synthetic" });
    }
    if (path === "/rest/v1/order_messages") return json(r.method === "POST" ? {id:D} : null);
    if (path === "/rest/v1/platform_settings") return json([]);
    if (path === "/functions/v1/generate-quote-pdf") return json({signed_url:settings.SUPABASE_URL+"/storage/v1/object/sign/quote-pdfs/synthetic.pdf"});
    if (path === "/storage/v1/object/sign/quote-pdfs/synthetic.pdf") return new Response("%PDF-1.7 synthetic",{headers:{"Content-Type":"application/pdf"}});
    if (path === "/rest/v1/company_email_preferences") return json(null);
    if (path === "/rest/v1/company_email_domains") return json([]);
    if (path === "/rest/v1/email_oauth_connections") {
      return json(
        url.searchParams.get("select")?.includes("user_id")
          ? {
            id: D,
            provider: "imap",
            user_id: U,
            company_id: C,
            email_address: "own@example.test",
          }
          : null,
      );
    }
    if (path === "/rest/v1/email_suppressions") return json([]);
    if (path === "/rest/v1/rpc/documento_email_richiesta") {
      return json(body?.p_esito ?? { stato: "inoltra" });
    }
    if (path === "/rest/v1/rpc/impostazione_piattaforma") {
      const key = String(body?.p_chiave ?? "");
      return json(
        key.endsWith("_api_key")
          ? "synthetic-provider-key"
          : key.endsWith("_provider")
          ? "resend"
          : "",
      );
    }
    if (path === "/rest/v1/rpc/get_company_email_quota") {
      return json({ is_free: true, effective_limit: -1, sent_this_month: 0 });
    }
    if (path === "/rest/v1/email_delivery_log") return json({ id: D });
    if (path === "/rest/v1/billing_sync_log") return json(null, 201);
    throw new Error("Unexpected synthetic HTTP endpoint: " + path);
  };
  return calls;
}
for (const connection of [true, false]) {
  Deno.test(`manual OAuth start ${connection ? "inherits access without marketing" : "denial stops before consent"}`, async () => {
    const calls = transport({ connection });
    try {
      const r = await handlers["email-oauth-start"](
        request({
          company_id: C,
          provider: "gmail",
          redirect_uri: "https://example.test/callback",
        }),
      );
      assert.equal(r.status, connection ? 200 : 403);
      if (connection) {
        assert.ok(
          (await r.json()).auth_url.includes(
            "synthetic.apps.googleusercontent.com",
          ),
        );
      }
      assert.equal(
        calls.some((c) => !c.path.startsWith("email-manual-fixture.invalid")),
        false,
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
}
Deno.test("OAuth callback rechecks the signed company and blocks atomic denial after provider identity", async () => {
  const calls = transport({ atomicDeny: true });
  try {
    const r = await handlers["email-oauth-callback"](
      request({
        code: "synthetic",
        state: await state(),
        redirect_uri: "https://example.test/callback",
      }),
    );
    assert.equal(r.status, 403);
    assert.ok(
      calls.some((c) => c.path.endsWith("authorization_email_oauth_connect")),
    );
    assert.equal(
      calls.some((c) => c.path.endsWith("email_oauth_upsert_connection")),
      false,
      "automatic refresh remains a separate command",
    );
    assert.equal(
      calls.some((c) => c.path.endsWith("email_seed_user_folders")),
      false,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
Deno.test("OAuth permission lookup failure returns 503 without exchanging tokens", async () => {
  const calls = transport({ unavailable: true });
  try {
    const r = await handlers["email-oauth-callback"](
      request({
        code: "synthetic",
        state: await state(),
        redirect_uri: "https://example.test/callback",
      }),
    );
    assert.equal(r.status, 503);
    assert.equal(
      calls.some((c) => c.path.startsWith("oauth2.googleapis.com")),
      false,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
Deno.test("manual IMAP test denial precedes decryption and any socket", async () => {
  const calls = transport({ deny: "email_caselle.3" });
  try {
    const r = await handlers["email-imap-test"](request({ connection_id: D }));
    assert.equal(r.status, 403);
    assert.equal(
      calls.some((c) => c.path.endsWith("email_imap_get_credentials")),
      false,
    );
    assert.equal(
      calls.some((c) => c.path.endsWith("email_imap_record_test")),
      false,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
for (const name of ["send-invoice-email", "send-documento-email"]) {
  for (const delegated of [false, true]) {
    Deno.test(`${name}: inherited ${delegated ? "delegated/incassi popup" : "primary company"} send retains its native route`, async () => {
      const calls = transport({ delegated });
      try {
        const r = await handlers[name](
          request({
            invoice_id: D,
            documento_id: D,
            to_email: "recipient@example.test",
          }),
        );
        assert.equal(r.status, 200, JSON.stringify(await r.clone().json()));
        assert.ok(calls.some((c) => c.path === "api.resend.com/emails"));
        assert.equal(
          calls.some((c) =>
            String(c.body?._permission ?? "").includes("marketing")
          ),
          false,
        );
        assert.ok(calls.some((c) => c.body?._action === "email_documenti.2"));
      } finally {
        globalThis.fetch = originalFetch;
      }
    });
  }
}
for (
  const name of [
    "send-invoice-email",
    "send-documento-email",
    "send-quote-signature",
    "send-order-message",
  ]
) {
  Deno.test(`${name}: deny stops before send or document mutation`, async () => {
    const calls = transport({ deny: "email_documenti.2" });
    try {
      const r = await handlers[name](
        request({
          invoice_id: D,
          documento_id: D,
          quote_id: D,
          order_id: D,
          channel: "email",
          body: "Synthetic",
          to_email: "recipient@example.test",
        }),
      );
      assert.equal(r.status, 403);
      assert.equal(
        calls.some((c) => c.path === "api.resend.com/emails"),
        false,
      );
      assert.equal(
        calls.some((c) =>
          ["POST", "PATCH", "DELETE"].includes(c.method) &&
          !c.path.includes("/rpc/")
        ),
        false,
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
}
for (const name of ["send-invoice-email", "send-documento-email"]) {
  Deno.test(`${name}: revocation during document preparation stops before provider`, async () => {
    const calls = transport({ denyAfterPreparation: true });
    try {
      const r = await handlers[name](
        request({
          invoice_id: D,
          documento_id: D,
          to_email: "recipient@example.test",
        }),
      );
      assert.equal(r.status, 403);
      assert.equal(
        calls.some((c) => c.path === "api.resend.com/emails"),
        false,
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
}
Deno.test("native document permission remains required before an email grant is considered", async () => {
  const calls = transport({ nativeDocument: false });
  try {
    const r = await handlers["send-documento-email"](
      request({ documento_id: D, to_email: "recipient@example.test" }),
    );
    assert.equal(r.status, 403);
    assert.equal(calls.some((c) => c.body?._action), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
Deno.test("DNS action grant opens its real handler without granting marketing or changing the sender", async () => {
  const calls = transport({ settingsGrant: true });
  try {
    const r = await handlers["manage-email-domain"](
      request({ company_id: C, action: "get_status" }),
    );
    assert.equal(r.status, 200, JSON.stringify(await r.clone().json()));
    assert.ok(
      calls.some((c) => c.path.endsWith("authorization_email_settings_check")),
    );
    assert.equal(
      calls.some((c) =>
        ["POST", "PATCH", "DELETE"].includes(c.method) &&
        !c.path.includes("/rpc/")
      ),
      false,
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

for (const name of ["send-quote-signature","send-order-message"]) {
  Deno.test(`${name}: native positive send keeps source-bound authorization through the real provider pipeline`,async()=>{
    const calls=transport({});
    try {
      const r=await handlers[name](request({quote_id:D,order_id:D,channel:"email",body:"Native message",mode:"solo_pdf",recipient_email:"recipient@example.test",to_email:"recipient@example.test"}));
      assert.equal(r.status,200,JSON.stringify(await r.clone().json()));
      assert.ok(calls.some(c=>c.path==="api.resend.com/emails"));
      assert.ok(calls.filter(c=>c.path.endsWith("authorization_email_document_check")).length>=4);
    }finally{globalThis.fetch=originalFetch;}
  });
}
for (const name of ["send-invoice-email","send-documento-email"]) {
 Deno.test(`${name}: revocation inside the unified provider preflight prevents every external attempt`,async()=>{
  const calls=transport({denyAtProvider:true});
  try{
   const r=await handlers[name](request({invoice_id:D,documento_id:D,to_email:"recipient@example.test"}));
   assert.equal(r.status,403,JSON.stringify(await r.clone().json()));
   assert.equal(calls.some(c=>c.path==="api.resend.com/emails"),false);
  }finally{globalThis.fetch=originalFetch;}
 });
}
Deno.test("native quote edit revocation after PDF generation still prevents the real send pipeline",async()=>{
 const calls=transport({nativeQuoteRevokedAfterPdf:true});
 try{
  const r=await handlers["send-quote-signature"](request({quote_id:D,mode:"solo_pdf",recipient_email:"recipient@example.test"}));
  assert.equal(r.status,403,JSON.stringify(await r.clone().json()));
  assert.ok(calls.some(c=>c.path.endsWith("/generate-quote-pdf")));
  assert.equal(calls.some(c=>c.path==="api.resend.com/emails"),false);
 }finally{globalThis.fetch=originalFetch;}
});
Deno.test("imported document permission is checked again after provider429 before any retry or fallback",async()=>{
 const calls=transport({retryThenRevoke:true});
 try{
  const r=await handlers["send-invoice-email"](request({invoice_id:D,to_email:"recipient@example.test"}));
  assert.equal(r.status,403,JSON.stringify(await r.clone().json()));
  assert.equal(calls.filter(c=>c.path==="api.resend.com/emails").length,1);
  assert.ok(calls.filter(c=>c.path.endsWith("authorization_email_document_check")).length>=8);
 }finally{globalThis.fetch=originalFetch;}
});
for(const nativeSource of [true,false]) {
 Deno.test(`new document grant checks real JWT source in the collections/MCA path: ${nativeSource}`,async()=>{
  const calls=transport({explicitDocumentGrant:true,nativeSource,delegated:true});
  try{
   const r=await handlers["send-invoice-email"](request({invoice_id:D,to_email:"recipient@example.test",company_id:OTHER,_native_source:true}));
   assert.equal(r.status,nativeSource?200:403,JSON.stringify(await r.clone().json()));
   assert.ok(calls.some(c=>c.path.endsWith("authorization_email_document_visible")));
   assert.equal(calls.some(c=>c.path==="api.resend.com/emails"),nativeSource);
  }finally{globalThis.fetch=originalFetch;}
 });
}
Deno.test("preventivo: negare invio impedisce anche la preparazione del PDF",async()=>{
  const calls=transport({deniedQuoteAction:4});
  try {
    const response=await handlers["send-quote-signature"](request({quote_id:D,mode:"solo_pdf",recipient_email:"recipient@example.test"}));
    assert.equal(response.status,403);
    assert.ok(calls.some(c=>c.path.endsWith("/authorization_vendite_negata") && c.body?._action===4));
    assert.ok(!calls.some(c=>c.path.endsWith("/generate-quote-pdf") || c.path==="api.resend.com/emails"));
  }finally{globalThis.fetch=originalFetch;}
});
Deno.test("manual fixture restores environment", () => {
  for (const [key, value] of env) {
    if (value === undefined) Deno.env.delete(key);
    else Deno.env.set(key, value);
  }
});
