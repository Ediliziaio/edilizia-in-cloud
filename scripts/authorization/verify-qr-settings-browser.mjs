import assert from "node:assert/strict";
import {
  mkdtempSync,
  writeFileSync,
  rmSync,
  symlinkSync,
  realpathSync,
  existsSync,
  mkdirSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { browserFixtureClient } from "./browser-fixture-client.mjs";

/** Official QR settings/public reader and production RPC clients. Only the
 * Auth shell/legacy flag adapter is synthetic; all persistence and permission
 * decisions use local PostgreSQL/PostgREST. Never contacts a hosted project. */
export async function verifyQrSettingsBrowser(db, root) {
  const binary = process.env.EIC_AUTH_PGRST_BIN;
  if (process.env.EIC_AUTH_LOCAL_TEST !== "1" || !binary || !existsSync(binary))
    throw Error("An isolated local PostgREST binary is required");
  const { createServer } = await import("vite"),
    { chromium } = await import("@playwright/test");
  const directory = mkdtempSync(join(tmpdir(), "eic-qr-settings-browser-"));
  const A = "a0000000-0000-4000-8000-000000000001",
    U = "10000000-0000-4000-8000-000000000002";
  const secret = randomBytes(48).toString("hex"),
    b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const signed =
    b64({ alg: "HS256", typ: "JWT" }) +
    "." +
    b64({
      sub: U,
      role: "authenticated",
      exp: Math.floor(Date.now() / 1000) + 300,
    });
  const token =
    signed +
    "." +
    createHmac("sha256", secret).update(signed).digest("base64url");
  const actions = Object.fromEntries(
    [
      "can_view_settings_orders.7",
      ...Array.from({ length: 5 }, (_, i) => `trasversale.11.${i + 1}`),
    ].map((id) => [
      id,
      {
        decision: id === "trasversale.11.2" ? "allow" : "deny",
        scope: "company",
      },
    ]),
  );
  const policy = async () =>
    db.query(
      "UPDATE staff_permissions SET can_view_settings_orders=false,can_edit_settings_orders=false,action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
      [JSON.stringify({ version: 1, actions }), U, A],
    );
  const checks = [],
    errors = [],
    external = [],
    pendingRequests = new Set();
  let rest, vite, browser;
  const startedAt = performance.now();
  const stage = (name) => {
    if (process.env.EIC_AUTH_BROWSER_TRACE === "1")
      console.error(
        JSON.stringify({
          qr_browser_stage: name,
          elapsed_ms: Math.round(performance.now() - startedAt),
        }),
      );
  };
  const terminate = () => {
    stage("terminated");
    rest?.kill("SIGTERM");
    void browser?.close().catch(() => {});
    void vite?.close().catch(() => {});
    setTimeout(() => process.exit(124), 1000);
  };
  process.once("SIGTERM", terminate);
  const check = (name, value) => {
    assert(value, name);
    checks.push(name);
  };
  try {
    await policy();
    await db.query(
      "CREATE ROLE authenticator LOGIN NOINHERIT;GRANT authenticated,anon TO authenticator",
    );
    const config = join(directory, "postgrest.conf");
    writeFileSync(
      config,
      `db-uri = "postgresql://authenticator@127.0.0.1:6546/authorization_qr_settings_fixture"\ndb-schemas = "public"\ndb-anon-role = "anon"\njwt-secret = "${secret}"\nserver-host = "127.0.0.1"\nserver-port = 6547\ndb-pool = 3\ndb-channel-enabled = false\n`,
      { mode: 0o600 },
    );
    rest = spawn(binary, [config], { stdio: "ignore" });
    let ready = false;
    for (let i = 0; i < 100; i++) {
      try {
        const response = await fetch("http://127.0.0.1:6547/");
        if (response.ok) {
          ready = true;
          break;
        }
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    assert(ready, "Local PostgREST did not start");
    stage("postgrest-ready");
    symlinkSync(
      join(root, "node_modules"),
      join(directory, "node_modules"),
      "dir",
    );
    writeFileSync(
      join(directory, "client.ts"),
      browserFixtureClient(root, token),
      { mode: 0o600 },
    );
    writeFileSync(
      join(directory, "auth.ts"),
      `export const useAuth=()=>({user:{id:${JSON.stringify(U)}},profile:{company_id:${JSON.stringify(A)}},effectiveCompany:{id:${JSON.stringify(A)}},role:'company_staff',userRoles:['company_staff']});`,
    );
    writeFileSync(
      join(directory, "permissions.ts"),
      `import{useQuery}from'@tanstack/react-query';import{supabase}from'./client';import{parseStoredActionPolicy}from${JSON.stringify(join(root, "shared/authorization/policy.ts"))};
      export function usePermissions(){const query=useQuery({queryKey:['qr-browser-rights'],queryFn:async()=>{const{data,error}=await supabase.from('staff_permissions').select('can_view_settings_orders,can_edit_settings_orders,sola_lettura,action_permissions,action_permissions_revision').eq('company_id',${JSON.stringify(A)}).eq('user_id',${JSON.stringify(U)}).single();if(error)throw error;return data;}});return{isAdmin:false,isLoading:query.isLoading,canViewSettingsOrders:query.data?.can_view_settings_orders===true,canEditSettingsOrders:query.data?.can_edit_settings_orders===true,solaLettura:query.data?.sola_lettura===true,actionPolicy:parseStoredActionPolicy(query.data?.action_permissions),actionPermissionsRevision:query.data?.action_permissions_revision??0,actionPolicyInvalid:query.isError};}`,
    );
    writeFileSync(
      join(directory, "lingua.ts"),
      `import{it}from'date-fns/locale';export const useT=()=>((text,values={})=>text.replace(/\\{(\\w+)\\}/g,(_,key)=>values[key]??''));export const intlCampo=()=>'it-IT';export const dateFnsCampo=()=>it;`,
    );
    writeFileSync(
      join(directory, "index.html"),
      '<!doctype html><html lang="it"><head><meta charset="utf-8"><title>QR: collaudo locale</title></head><body><div id="root"></div><script type="module" src="/entry.tsx"></script></body></html>',
    );
    writeFileSync(
      join(directory, "entry.tsx"),
      `import React from'react';import{createRoot}from'react-dom/client';import{QueryClient,QueryClientProvider}from'@tanstack/react-query';import{BrowserRouter,Routes,Route}from'react-router-dom';import{Toaster}from'sonner';
      import SettingsQrCodici from${JSON.stringify(join(root, "src/pages/azienda/settings/SettingsQrCodici.tsx"))};import DynamicQrRedirect from${JSON.stringify(join(root, "src/pages/public/DynamicQrRedirect.tsx"))};import{ActionPermissionsProvider}from${JSON.stringify(join(root, "src/contexts/ActionPermissionsContext.tsx"))};import{usePermissions}from'./permissions';import${JSON.stringify(join(root, "src/index.css"))};
      const client=new QueryClient({defaultOptions:{queries:{retry:false}}});window.qaRefresh=()=>client.invalidateQueries({queryKey:['qr-browser-rights']});function App(){const permissions=usePermissions();return <ActionPermissionsProvider permissions={permissions} companyId=${JSON.stringify(A)} userId=${JSON.stringify(U)}><Routes><Route path="/qr/:token" element={<DynamicQrRedirect/>}/><Route path="/received" element={<p>Destinazione pubblica raggiunta</p>}/><Route path="*" element={<main data-testid="official-qr-frame" style={{maxWidth:1200,margin:'auto',padding:24}}><p>Collaudo locale con dati sintetici</p><SettingsQrCodici/></main>}/></Routes></ActionPermissionsProvider>;}createRoot(document.getElementById('root')!).render(<BrowserRouter><QueryClientProvider client={client}><App/><Toaster/></QueryClientProvider></BrowserRouter>);`,
    );
    vite = await createServer({
      configFile: false,
      root: directory,
      cacheDir: join(directory, ".vite"),
      logLevel: "error",
      esbuild: { jsx: "automatic" },
      css: { postcss: root },
      resolve: {
        alias: [
          {
            find: "@/integrations/supabase/client",
            replacement: join(directory, "client.ts"),
          },
          {
            find: "@/contexts/AuthContext",
            replacement: join(directory, "auth.ts"),
          },
          {
            find: "@/hooks/usePermissions",
            replacement: join(directory, "permissions.ts"),
          },
          {
            find: "@/lib/campo/lingua/LinguaCampo",
            replacement: join(directory, "lingua.ts"),
          },
          { find: "@", replacement: join(root, "src") },
        ],
      },
      server: {
        host: "127.0.0.1",
        port: 0,
        fs: {
          allow: [root, directory, realpathSync(join(root, "node_modules"))],
        },
        proxy: {
          "/rest/v1": {
            target: "http://127.0.0.1:6547",
            rewrite: (path) => path.replace(/^\/rest\/v1/, ""),
          },
        },
        headers: {
          "Content-Security-Policy":
            "default-src 'self'; connect-src 'self' ws:; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:",
        },
      },
    });
    await vite.listen();
    stage("vite-listening");
    // Prepare the fresh development graph before timing browser navigation.
    // This leaves the page/action timeouts unchanged and exercises the same
    // official modules; no component or server request is replaced.
    await vite.warmupRequest("/entry.tsx");
    stage("entry-prepared");
    await vite.waitForRequestsIdle();
    stage("module-graph-idle");
    const url = `http://127.0.0.1:${vite.httpServer.address().port}`;
    browser = await chromium.launch({
      headless: true,
      ...(process.env.EIC_AUTH_BROWSER_BIN
        ? { executablePath: process.env.EIC_AUTH_BROWSER_BIN }
        : {}),
    });
    const page = await browser.newPage({
      viewport: { width: 1440, height: 1000 },
    });
    page.setDefaultTimeout(10_000);
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("request", (request) => {
      if (!request.url().startsWith(url) && !request.url().startsWith("data:"))
        external.push(request.url());
    });
    page.on("request", (request) =>
      pendingRequests.add(new URL(request.url()).pathname),
    );
    page.on("requestfinished", (request) =>
      pendingRequests.delete(new URL(request.url()).pathname),
    );
    page.on("requestfailed", (request) =>
      pendingRequests.delete(new URL(request.url()).pathname),
    );
    await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 });
    stage("dom-ready");
    await page.waitForLoadState("networkidle", { timeout: 30_000 });
    stage("page-idle");
    await page.getByRole("button", { name: "Nuovo QR", exact: true }).waitFor();
    check(
      "isolated QR creation opens without warehouse tabs",
      (await page
        .getByRole("tab", { name: "Scansioni", exact: true })
        .count()) === 0,
    );
    await page.getByRole("button", { name: "Nuovo QR", exact: true }).click();
    await page
      .getByLabel("Nome del QR *", { exact: true })
      .fill("QR dal browser locale");
    await page.getByLabel("Destinazione *", { exact: true }).fill("/received");
    await page.getByRole("button", { name: "Crea QR", exact: true }).click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    const created = (
      await db.query(
        "SELECT id,public_token,created_by FROM company_qr_codes WHERE company_id=$1 AND name='QR dal browser locale'",
        [A],
      )
    ).rows[0];
    check(
      "official QR create persists its verified actor",
      created?.created_by === U,
    );
    actions["trasversale.11.2"].decision = "deny";
    actions["trasversale.11.3"].decision = "allow";
    await policy();
    await page.evaluate(() => window.qaRefresh());
    await page
      .getByRole("button", {
        name: "Modifica QR dal browser locale",
        exact: true,
      })
      .click();
    check(
      "independent editing omits scan statistics and export commands",
      (await page
        .getByRole("columnheader", { name: "Scansioni", exact: true })
        .count()) === 0 &&
        (await page.getByRole("button", { name: /Scarica QR/ }).count()) === 0,
    );
    await page
      .getByLabel("Nome del QR *", { exact: true })
      .fill("QR aggiornato dal browser");
    await page.getByRole("button", { name: "Salva", exact: true }).click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    check(
      "independent edit persists without full configuration consultation",
      (
        await db.query("SELECT name FROM company_qr_codes WHERE id=$1", [
          created.id,
        ])
      ).rows[0].name === "QR aggiornato dal browser",
    );
    await page
      .getByRole("button", {
        name: "Modifica QR aggiornato dal browser",
        exact: true,
      })
      .click();
    await page
      .getByLabel("Descrizione (facoltativa)", { exact: true })
      .fill("Bozza conservata");
    await page.evaluate(() => {
      window.qaFrame = document.querySelector(
        '[data-testid="official-qr-frame"]',
      );
    });
    actions["trasversale.11.3"].decision = "deny";
    actions["trasversale.11.1"].decision = "allow";
    const readableResponse=page.waitForResponse(async response=>response.url().endsWith('/rpc/authorization_qr_list')&&response.ok()&&(await response.json()).readable===true);
    await policy();
    await page.evaluate(() => window.qaRefresh());
    await readableResponse;
    await page.getByLabel('Descrizione (facoltativa)',{exact:true}).waitFor({state:'visible'});
    check(
      "permission revalidation retains the page and open draft",
      (await page.evaluate(
        () =>
          window.qaFrame ===
          document.querySelector('[data-testid="official-qr-frame"]'),
      )) &&
        (await page
          .getByLabel("Descrizione (facoltativa)", { exact: true })
          .inputValue()) === "Bozza conservata",
    );
    await page.getByRole("button", { name: "Salva", exact: true }).click();
    await page.getByText("QR non salvato", { exact: true }).waitFor();
    check(
      "revoked save does not alter PostgreSQL or discard draft",
      (
        await db.query("SELECT description FROM company_qr_codes WHERE id=$1", [
          created.id,
        ])
      ).rows[0].description === null &&
        (await page.getByRole("dialog").count()) === 1,
    );
    await page
      .getByLabel("Descrizione (facoltativa)", { exact: true })
      .fill("");
    await page.getByRole("button", { name: "Annulla", exact: true }).click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    actions["trasversale.11.1"].decision = "deny";
    actions["trasversale.11.4"].decision = "allow";
    await policy();
    await page.evaluate(() => window.qaRefresh());
    await page
      .getByRole("button", { name: "Archivia QR attuale", exact: true })
      .click();
    await page.getByText("QR archiviato", { exact: true }).waitFor();
    check(
      "archive-only command keeps destinations and statistics hidden",
      (await page
        .getByRole("columnheader", { name: "Scansioni", exact: true })
        .count()) === 0 &&
        (await page
          .getByText("https://example.test/old", { exact: true })
          .count()) === 0,
    );
    check(
      "native archive persists without an edit grant",
      (
        await db.query(
          "SELECT status FROM company_qr_codes WHERE id='ff180000-0000-4000-8000-000000000001'",
        )
      ).rows[0].status === "archived",
    );
    if (process.env.EIC_AUTH_BROWSER_OUTPUT) {
      mkdirSync(process.env.EIC_AUTH_BROWSER_OUTPUT, { recursive: true });
      await page.screenshot({
        path: join(
          process.env.EIC_AUTH_BROWSER_OUTPUT,
          "qr-settings-official-recon.png",
        ),
        fullPage: true,
      });
    }
    for (const action of Object.values(actions)) action.decision = "deny";
    await policy();
    await page.goto(`${url}/qr/${created.public_token}`, {
      waitUntil: "domcontentloaded",
      timeout: 30000,
    });
    await page
      .getByText("Destinazione pubblica raggiunta", { exact: true })
      .waitFor();
    check(
      "published QR resolves with configuration explicitly denied",
      page.url() === `${url}/received`,
    );
    check(
      "public browser scan retains the native counter and empty private frames",
      (
        await db.query("SELECT scan_count FROM company_qr_codes WHERE id=$1", [
          created.id,
        ])
      ).rows[0].scan_count === 1 &&
        (
          await db.query(
            "SELECT count(*)::int AS n FROM private.authorization_qr_frames",
          )
        ).rows[0].n === 0,
    );
    check(
      "browser reports no uncaught application errors",
      errors.length === 0,
    );
    check("no hosted or external service is contacted", external.length === 0);
    return { checks: checks.length, names: checks, production_access: false };
  } catch (error) {
    console.error(
      JSON.stringify({
        qr_browser_failure: {
          errors: errors.slice(0, 5),
          pending: Array.from(pendingRequests).slice(0, 12),
        },
      }),
    );
    throw error;
  } finally {
    await browser?.close();
    await vite?.close();
    if (rest && !rest.killed && rest.exitCode === null) {
      rest.kill("SIGTERM");
      await new Promise((resolve) => rest.once("exit", resolve));
    }
    await db.query(
      "UPDATE staff_permissions SET action_permissions=NULL WHERE user_id=$1 AND company_id=$2",
      [U, A],
    );
    await db.query(
      "UPDATE company_qr_codes SET status='active',archived_at=NULL WHERE id='ff180000-0000-4000-8000-000000000001'",
    );
    await db.query(
      "DELETE FROM company_qr_codes WHERE company_id=$1 AND name IN('QR dal browser locale','QR aggiornato dal browser')",
      [A],
    );
    rmSync(directory, { recursive: true, force: true });
    process.removeListener("SIGTERM", terminate);
  }
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  if (process.env.EIC_AUTH_LOCAL_TEST !== "1")
    throw Error("Only the isolated local cluster is accepted");
  const root = resolve(fileURLToPath(new URL("../..", import.meta.url)));
  const { Client } = createRequire(import.meta.url)(
    join(root, "scripts/fixtures/authorization-runtime/node_modules/pg"),
  );
  const client = new Client({
    host: "127.0.0.1",
    port: 6546,
    user: "postgres",
    database: "authorization_qr_settings_fixture",
    connectionTimeoutMillis: 3000,
  });
  await client.connect();
  try {
    const result = {
      qr_settings_browser: await verifyQrSettingsBrowser(client, root),
    };
    if (process.env.EIC_AUTH_BROWSER_OUTPUT)
      writeFileSync(
        join(
          process.env.EIC_AUTH_BROWSER_OUTPUT,
          "qr-settings-browser-result.json",
        ),
        JSON.stringify(result, null, 2) + "\n",
      );
    console.log(JSON.stringify(result));
  } finally {
    await client.end();
  }
}
