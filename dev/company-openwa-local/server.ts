import { localWhatsAppRpc } from "./whatsappAuthorization.ts";
import {
  handleLocalAutomation,
  initializeLocalAutomations,
  localAutomationAdmin,
  LocalAutomationError,
  tickLocalAutomations,
} from "./automations.ts";
/** Local-only host for the production company WhatsApp handlers. No hosted writes. */
import { createServer } from "node:http";
import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { startLocalWorkers } from "./workers.ts";
import { openLocalDatabase } from "./database.ts";
import {
  inboundEnvelope,
  verifyOpenWaSignature,
} from "../../supabase/functions/_shared/companyOpenWaPolicy.ts";
import { hostedPhoneContacts } from "./contacts.ts";
import { createCompanyOpenWaHandler } from "../../supabase/functions/_shared/companyOpenWaHandler.ts";
import { createCompanyOpenWaWebhook } from "../../supabase/functions/_shared/companyOpenWaWebhook.ts";
import {
  authorizeCompanyOpenWa,
  requireCompanyOpenWaSuperAdmin,
} from "../../supabase/functions/_shared/companyOpenWaAuth.ts";

const ROOT = process.cwd();
const DATA = resolve(ROOT, "work/company-openwa-local-data");
const BASE = "http://127.0.0.1:8799";
const ORIGIN = "http://127.0.0.1:5192";
const GATEWAY = "http://127.0.0.1:2785";
const COMPANIES = new Set([
  "3f52a5ed-0b4f-4f8f-8b92-a13f3361e474",
  "d2000000-0000-4000-a000-000000000002",
]);
await mkdir(DATA, { recursive: true, mode: 0o700 });
await chmod(DATA, 0o700);
const publicEnv = await readFile(
  resolve(ROOT, "work/completion-build/.env.public"),
  "utf8",
);
const value = (key: string) =>
  publicEnv.split("\n").map((l) => l.split(/=(.*)/s)).find(([k]) => k === key)
    ?.[1]?.replace(/^["']|["']$/g, "") ?? "";
const url = value("VITE_SUPABASE_URL"),
  key = value("VITE_SUPABASE_PUBLISHABLE_KEY");
if (!url.startsWith("https://") || !key) {
  throw new Error("Public authentication configuration unavailable");
}
const secretFile = resolve(DATA, "secrets.json");
let secrets: { webhook: string; storage: string; gateway: string };
try {
  secrets = JSON.parse(await readFile(secretFile, "utf8"));
} catch (e: any) {
  if (e.code !== "ENOENT") throw e;
  secrets = {
    webhook: randomBytes(32).toString("hex"),
    storage: randomBytes(32).toString("hex"),
    gateway: randomBytes(32).toString("hex"),
  };
  await writeFile(secretFile, JSON.stringify(secrets), {
    mode: 0o600,
    flag: "wx",
  });
}
await chmod(secretFile, 0o600);
// PGlite is a single-process database. Refuse overlapping hosts/restarts.
const lock = resolve(DATA, "runtime.lock");
try {
  await mkdir(lock, { mode: 0o700 });
} catch (e: any) {
  if (e.code !== "EEXIST") throw e;
  const pid = Number(
    await readFile(resolve(lock, "pid"), "utf8").catch(() => "0"),
  );
  let alive = false;
  try {
    if (pid > 0) {
      process.kill(pid, 0);
      alive = true;
    }
  } catch { /* The previous process has exited. */ }
  if (alive || !pid) {
    throw new Error("A local WhatsApp backend already owns this database", {
      cause: e,
    });
  }
  await rm(lock, { recursive: true });
  await mkdir(lock, { mode: 0o700 });
}
await writeFile(resolve(lock, "pid"), String(process.pid), { mode: 0o600 });
const { db, admin: databaseAdmin } = await openLocalDatabase(
  resolve(DATA, "postgres"),
);
const local: any = databaseAdmin;
await initializeLocalAutomations(db, databaseAdmin);
const mediaDir = resolve(DATA, "media");
await mkdir(mediaDir, { recursive: true, mode: 0o700 });
const mediaPath = (path: string) => {
  if (
    !/^[a-zA-Z0-9_./-]+$/.test(path) ||
    path.split("/").some((v) => v === ".." || v === "")
  ) throw new Error("Invalid media path");
  return resolve(mediaDir, path);
};
const signature = (path: string, expires: string) =>
  createHmac("sha256", secrets.storage).update(path + "\n" + expires).digest(
    "hex",
  );
local.storage = {
  from: (bucket: string) => {
    if (bucket !== "company-openwa-media") throw new Error("Invalid bucket");
    return {
      download: async (path: string) => {
        try {
          return {
            data: new Blob([await readFile(mediaPath(path))]),
            error: null as null,
          };
        } catch (e) {
          return { data: null as null, error: e };
        }
      },
      upload: async (
        path: string,
        bytes: Uint8Array,
        opts: { upsert?: boolean } = {},
      ) => {
        try {
          const target = mediaPath(path);
          await mkdir(resolve(target, ".."), { recursive: true, mode: 0o700 });
          await writeFile(target, bytes, {
            mode: 0o600,
            flag: opts.upsert ? "w" : "wx",
          });
          return { error: null as null };
        } catch (e) {
          return { error: e };
        }
      },
      remove: async (paths: string[]) => {
        try {
          for (const p of paths) await rm(mediaPath(p), { force: true });
          return { error: null as null };
        } catch (e) {
          return { error: e };
        }
      },
      createSignedUrl: async (path: string, seconds = 300) => {
        try {
          mediaPath(path);
          const expires = String(Date.now() + Math.min(seconds, 900) * 1000);
          return {
            data: {
              signedUrl: BASE + "/media?path=" + encodeURIComponent(path) +
                "&expires=" + expires + "&signature=" +
                signature(path, expires),
            },
            error: null as null,
          };
        } catch (e) {
          return { data: null as null, error: e };
        }
      },
    };
  },
};
// The only hosted calls are JWT validation, reads, and the read-only permission RPC.
const identityTables = new Set([
  "profiles",
  "user_roles",
  "multi_company_access",
  "active_impersonations",
  "staff_permissions",
  "companies",
  "marketing_contacts",
  "automation_flows",
  "automation_enrollments",
  "automation_queue",
]);
function readonlyClient(token: string) {
  return createClient(url, key, {
    global: {
      headers: { Authorization: "Bearer " + token },
      fetch: async (input: any, init: any = {}) => {
        const u = new URL(
          typeof input === "string" ? input : input.url ?? String(input),
        );
        const method = String(
          init.method ?? (input instanceof Request ? input.method : "GET"),
        ).toUpperCase();
        const allowed = (u.origin === new URL(url).origin) &&
          ((method === "GET" &&
            (u.pathname === "/auth/v1/user" ||
              u.pathname.startsWith("/rest/v1/"))) ||
            (method === "POST" &&
              u.pathname === "/rest/v1/rpc/has_permission_for_company"));
        if (!allowed) {
          throw new Error("Local runtime forbids hosted mutations");
        }
        return fetch(input, { ...init, signal: AbortSignal.timeout(15000) });
      },
    },
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
const remote = async (path: string, init: RequestInit = {}) => {
  if (
    !(path.startsWith("/api/sessions") || path === "/api/health/ready") ||
    path.includes("..")
  ) throw new Error("Invalid gateway path");
  const r = await fetch(GATEWAY + path, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      "X-API-Key": secrets.gateway,
      ...init.headers,
    },
    signal: AbortSignal.timeout(15000),
  });
  const text = await r.text();
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { ok: r.ok, status: r.status, text, json };
};
const contexts = new Map<string, any>();
const requestContexts = new WeakMap<object, any>();
async function authorize(
  admin: any,
  user: string,
  company: string,
  permissions: string[],
  options = {},
) {
  await authorizeCompanyOpenWa(admin, user, company, permissions, options);
  const ctx = requestContexts.get(admin);
  if (ctx) {
    contexts.set(company + "|" + user, {
      ...ctx,
      admin,
      verifiedAt: Date.now(),
    });
  }
}
async function authenticate(req: Request) {
  const token = req.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (!token) {
    throw new Response(JSON.stringify({ error: "Accesso richiesto" }), {
      status: 401,
    });
  }
  const reader = readonlyClient(token);
  const { data, error } = await reader.auth.getUser(token);
  if (error || !data.user) {
    throw new Response(
      JSON.stringify({ error: "Sessione scaduta. Accedi nuovamente." }),
      { status: 401 },
    );
  }
  const body = await req.clone().json().catch(() => ({}));
  if (!COMPANIES.has(body.company_id)) {
    throw new Response(
      JSON.stringify({
        error:
          "Prova locale disponibile solo per Demo Azienda 2 e Solaria Edilizia.",
      }),
      { status: 403 },
    );
  }
  const hybrid = localAutomationAdmin(db, {
    ...local,
    from: (table: string) =>
      identityTables.has(table) ? reader.from(table) : local.from(table),
    rpc: async (name: string, args: any) => {
      if (name === "has_permission_for_company") {
        return reader.rpc(name, args);
      }
      if (name === "company_openwa_contacts") {
        try {
          // RLS can hide opposed contacts from a restricted native-record reader.
          // The local trial requires complete, unrestricted CRM visibility here.
          await authorizeCompanyOpenWa(hybrid, data.user.id, args.p_company, [
            "can_view_marketing_contacts",
          ]);
          return {
            data: await hostedPhoneContacts(
              reader,
              args.p_company,
              args.p_phone,
            ),
            error: null as null,
          };
        } catch (e) {
          return {
            data: null as null,
            error: { message: (e as Error).message },
          };
        }
      }
      return local.rpc(name, args);
    },
    auth: {
      admin: {
        getUserById: async (id: string) =>
          id === data.user.id
            ? { data: { user: data.user }, error: null as null }
            : {
              data: { user: null as null },
              error: new Error("Access denied"),
            },
      },
    },
  });
  hybrid.rpc=localWhatsAppRpc({...hybrid,rpc:hybrid.rpc.bind(hybrid)},reader,data.user.id,body.company_id);
  requestContexts.set(hybrid, {
    reader,
    userId: data.user.id,
    companyId: body.company_id,
  });
  // Preserve current hosted company status locally for webhook/queue gates.
  const company = await reader.from("companies").select("id,status").eq(
    "id",
    body.company_id,
  ).maybeSingle();
  if (company.error || !company.data) {
    throw new Response(
      JSON.stringify({
        error: "Impossibile verificare l’accesso aziendale.",
      }),
      { status: 403 },
    );
  }
  await db.query("UPDATE companies SET status=$1 WHERE id=$2", [
    company.data.status,
    body.company_id,
  ]);
  return { userId: data.user.id, admin: hybrid, readClient: reader };
}
const handler = createCompanyOpenWaHandler({
  authenticate,
  authorize,
  authorizeRecord: (a: any, u: string, c: string, p: string[]) =>
    authorize(a, u, c, p, { allowRowScoped: true }),
  superAdmin: requireCompanyOpenWaSuperAdmin,
  remote,
  webhook: async () => ({
    url: BASE + "/functions/v1/company-openwa-webhook",
    secret: secrets.webhook,
  }),
});
const stopWorkers = startLocalWorkers({
  local,
  contexts,
  remote,
  db,
  webhook: async () => ({
    url: BASE + "/functions/v1/company-openwa-webhook",
    secret: secrets.webhook,
  }),
});
const json = (body: any, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "cache-control": "no-store",
    },
  });
const server = createServer(async (incoming, outgoing) => {
  try {
    const requestUrl = new URL(incoming.url ?? "/", BASE);
    if (incoming.headers.host !== "127.0.0.1:8799") {
      outgoing.writeHead(403);
      outgoing.end();
      return;
    }
    if (incoming.headers.origin && incoming.headers.origin !== ORIGIN) {
      outgoing.writeHead(403);
      outgoing.end();
      return;
    }
    let response: Response;
    if (requestUrl.pathname === "/health") {
      response = json({
        ok: true,
        mode: "local",
        database: "postgresql-pglite",
        companies: (await db.query(
          `SELECT c.id,c.name,a.enabled,a.suspended,(SELECT count(*)::int FROM company_openwa_sessions s WHERE s.company_id=c.id AND s.revoked_at IS NULL) AS sessions FROM companies c JOIN company_openwa_access a ON a.company_id=c.id WHERE c.id=ANY($1::uuid[]) ORDER BY c.name`,
          [[...COMPANIES]],
        )).rows,
        hostedWrites: false,
        automations:{enabled:true,flows:(await db.query<{count:number}>('SELECT count(*)::int AS count FROM automation_flows')).rows[0].count,runs:(await db.query<{count:number}>('SELECT count(*)::int AS count FROM automation_enrollments')).rows[0].count},
        sessions: (await db.query(
          "SELECT id,company_id,state,revoked_at,revocation_pending,(provider_session_id IS NOT NULL) AS provider_bound,last_error FROM company_openwa_sessions",
        )).rows,
        audit: (await db.query(
          "SELECT company_id,action FROM company_openwa_audit ORDER BY created_at DESC LIMIT 10",
        )).rows,
      });
    } else if (requestUrl.pathname === "/media") {
      const path = requestUrl.searchParams.get("path") ?? "",
        expires = requestUrl.searchParams.get("expires") ?? "",
        sig = requestUrl.searchParams.get("signature") ?? "";
      const expected = signature(path, expires);
      const valid = /^[a-f0-9]{64}$/.test(sig) &&
        timingSafeEqual(Buffer.from(sig), Buffer.from(expected)) &&
        Number(expires) > Date.now() && Number(expires) <= Date.now() + 900000;
      if (!valid) response = json({ error: "Link scaduto" }, 403);
      else {
        const bytes = await readFile(mediaPath(path));
        response = new Response(bytes, {
          headers: {
            "content-type": path.endsWith(".pdf")
              ? "application/pdf"
              : path.endsWith(".png")
              ? "image/png"
              : path.endsWith(".jpg")
              ? "image/jpeg"
              : "application/octet-stream",
            "cache-control": "no-store",
            "x-content-type-options": "nosniff",
          },
        });
      }
    } else if (
      ["/functions/v1/company-openwa", "/functions/v1/company-openwa-webhook"]
        .includes(requestUrl.pathname) && incoming.method === "POST"
    ) {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of incoming) {
        size += chunk.length;
        if (size > 12000000) throw new Error("Payload too large");
        chunks.push(chunk);
      }
      const req = new Request(requestUrl, {
        method: "POST",
        headers: incoming.headers as HeadersInit,
        body: Buffer.concat(chunks),
      });
      if (requestUrl.pathname.endsWith("-webhook")) {
        // Do not ingest against stale hosted suspension/access state while the app is closed.
        const raw = await req.clone().text();
        const validSignature = await verifyOpenWaSignature(
          secrets.webhook,
          raw,
          req.headers.get("x-openwa-signature") ??
            req.headers.get("x-signature") ??
            req.headers.get("x-hub-signature-256"),
        );
        if (!validSignature) {
          outgoing.writeHead(401, { "content-type": "application/json" });
          outgoing.end(JSON.stringify({ error: "Invalid signature" }));
          return;
        }
        const payload = JSON.parse(raw);
        const { sessionId: providerId } = inboundEnvelope(
          payload,
          req.headers.get("x-openwa-event"),
        );
        const session = typeof providerId === "string"
          ? await local.from("company_openwa_sessions").select("company_id").eq(
            "provider_session_id",
            providerId,
          ).maybeSingle()
          : null;
        const fresh = session?.data &&
          [...contexts.values()].find((ctx) =>
            ctx.companyId === session.data.company_id &&
            Date.now() - ctx.verifiedAt < 60000
          );
        response = fresh
          ? await createCompanyOpenWaWebhook({
            admin: fresh.admin,
            secret: async () => secrets.webhook,
          })(req)
          : json({
            error: "Apri WhatsApp Locale per verificare lo stato aziendale.",
          }, 503);
      } else {
        const body = await req.clone().json().catch(() => ({}));
        if (
          typeof body.action === "string" &&
          body.action.startsWith("automation_")
        ) {
          try {
            const auth = await authenticate(req);
            await authorize(auth.admin, auth.userId, body.company_id, [
              "can_edit_marketing_automations",
              "can_edit_automazioni",
              "can_edit_marketing",
            ]);
            const ctx = {
              admin: auth.admin,
              userId: auth.userId,
              companyId: body.company_id,
              verifiedAt: Date.now(),
            };
            if (body.action === "automation_contacts") {
              await authorizeCompanyOpenWa(
                auth.admin,
                auth.userId,
                body.company_id,
                ["can_view_marketing_contacts"],
              );
              const search = String(body.search ?? "").trim().slice(0, 100);
              if (search.length < 2) response = json({ contacts: [] });
              else {
                const safe = search.replace(/[%_*]/g, "");
                const results = await Promise.all(
                  ["first_name", "last_name", "phone"].map((field) =>
                    auth.readClient.from("marketing_contacts").select(
                      "id,first_name,last_name,phone,marketing_consent",
                    ).eq("company_id", body.company_id).ilike(
                      field,
                      "%" + safe + "%",
                    ).limit(20)
                  ),
                );
                if (results.some((result) => result.error)) {
                  throw new LocalAutomationError(
                    "Impossibile leggere i contatti autorizzati",
                    403,
                  );
                }
                response = json({
                  contacts: [...new Map(
                    results.flatMap((result) => result.data ?? []).map(
                      (contact) => [contact.id, contact],
                    ),
                  ).values()].slice(0, 30),
                });
              }
            } else {response = json(
                await handleLocalAutomation(db, ctx, body.action, body),
              );}
          } catch (error) {
            response = error instanceof Response ? error : json({
              error: error instanceof Error
                ? error.message
                : "Automazione non disponibile",
            }, error instanceof LocalAutomationError ? error.status : 503);
          }
        } else response = await handler(req);
      }
    } else response = json({ error: "Not found" }, 404);
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  } catch (e) {
    console.error(
      "Local request failed:",
      e instanceof Error ? e.message : "unavailable",
    );
    outgoing.writeHead(503, { "content-type": "application/json" });
    outgoing.end(
      JSON.stringify({
        error: "Backend locale temporaneamente non disponibile.",
      }),
    );
  }
});
server.listen(
  8799,
  "127.0.0.1",
  () =>
    console.log(
      "Company WhatsApp backend: " + BASE +
        " (local database, hosted writes forbidden)",
    ),
);
let automationBusy = false;
const automationTimer = setInterval(async () => {
  if (automationBusy) return;
  automationBusy = true;
  try {
    for (const ctx of [...contexts.values()]) {
      if (Date.now() - ctx.verifiedAt >= 60000) continue;
      const check = await ctx.reader.auth.getUser();
      if (check.error || check.data?.user?.id !== ctx.userId) continue;
      await tickLocalAutomations(db, ctx);
    }
  } catch {
    console.warn("[local-openwa] automation tick unavailable; retrying later");
  } finally {
    automationBusy = false;
  }
}, 3000);
automationTimer.unref();
const shutdown = () => {
  clearInterval(automationTimer);
  stopWorkers();
  server.close(() =>
    void db.close().then(async () => {
      await rm(lock, { recursive: true });
      process.exit(0);
    })
  );
};
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
