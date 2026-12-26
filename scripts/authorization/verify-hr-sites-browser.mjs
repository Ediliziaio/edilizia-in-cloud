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

/** Official PersonalePage/TabSedi/hooks and production RPC client. Only the
 * Auth shell/legacy flag adapter is synthetic; all persistence and permission
 * decisions use local PostgreSQL/PostgREST. Never contacts a hosted project. */
export async function verifyHrSitesBrowser(db, root) {
  const binary = process.env.EIC_AUTH_PGRST_BIN;
  if (process.env.EIC_AUTH_LOCAL_TEST !== "1" || !binary || !existsSync(binary))
    throw Error("An isolated local PostgREST binary is required");
  const { createServer } = await import("vite"),
    { chromium } = await import("@playwright/test");
  const directory = mkdtempSync(join(tmpdir(), "eic-hr-sites-browser-"));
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
    Array.from({ length: 7 }, (_, i) => [
      `trasversale.2.${i + 1}`,
      { decision: [1, 5].includes(i + 1) ? "allow" : "deny", scope: "company" },
    ]),
  );
  const policy = async () =>
    db.query(
      "UPDATE staff_permissions SET can_view_persone=false,can_edit_persone=false,action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
      [JSON.stringify({ version: 1, actions }), U, A],
    );
  const checks = [],
    errors = [],
    external = [],
    pendingRequests = new Set();
  let rest, vite, browser;
  const startedAt = performance.now();
  const stage = name => {
    if (process.env.EIC_AUTH_BROWSER_TRACE === "1") console.error(JSON.stringify({ hr_browser_stage: name, elapsed_ms: Math.round(performance.now() - startedAt) }));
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
      `db-uri = "postgresql://authenticator@127.0.0.1:6546/authorization_hr_sites_fixture"\ndb-schemas = "public"\ndb-anon-role = "anon"\njwt-secret = "${secret}"\nserver-host = "127.0.0.1"\nserver-port = 6547\ndb-pool = 3\ndb-channel-enabled = false\n`,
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
      export function usePermissions(){const query=useQuery({queryKey:['hr-browser-rights'],queryFn:async()=>{const{data,error}=await supabase.from('staff_permissions').select('can_view_persone,can_edit_persone,sola_lettura,action_permissions,action_permissions_revision').eq('company_id',${JSON.stringify(A)}).eq('user_id',${JSON.stringify(U)}).single();if(error)throw error;return data;}});return{isAdmin:false,isLoading:query.isLoading,canViewPersone:query.data?.can_view_persone===true,canEditPersone:query.data?.can_edit_persone===true,solaLettura:query.data?.sola_lettura===true,actionPolicy:parseStoredActionPolicy(query.data?.action_permissions),actionPermissionsRevision:query.data?.action_permissions_revision??0,actionPolicyInvalid:query.isError};}`,
    );
    writeFileSync(
      join(directory, "lingua.ts"),
      `import{it}from'date-fns/locale';export const useT=()=>((text,values={})=>text.replace(/\\{(\\w+)\\}/g,(_,key)=>values[key]??''));export const intlCampo=()=>'it-IT';export const dateFnsCampo=()=>it;`,
    );
    writeFileSync(
      join(directory, "index.html"),
      '<!doctype html><html lang="it"><head><meta charset="utf-8"><title>Sedi HR: collaudo locale</title></head><body><div id="root"></div><script type="module" src="/entry.tsx"></script></body></html>',
    );
    writeFileSync(
      join(directory, "entry.tsx"),
      `import React from'react';import{createRoot}from'react-dom/client';import{QueryClient,QueryClientProvider}from'@tanstack/react-query';import{MemoryRouter}from'react-router-dom';import{Toaster}from'sonner';
      import PersonalePage from${JSON.stringify(join(root, "src/pages/azienda/personale/PersonalePage.tsx"))};import{ActionPermissionsProvider}from${JSON.stringify(join(root, "src/contexts/ActionPermissionsContext.tsx"))};import{usePermissions}from'./permissions';import${JSON.stringify(join(root, "src/index.css"))};
      const client=new QueryClient({defaultOptions:{queries:{retry:false}}});window.qaRefresh=()=>client.invalidateQueries({queryKey:['hr-browser-rights']});function App(){const permissions=usePermissions();return <ActionPermissionsProvider permissions={permissions} companyId=${JSON.stringify(A)} userId=${JSON.stringify(U)}><main data-testid="official-hr-frame" style={{maxWidth:1200,margin:'auto',padding:24}}><p>Collaudo locale con dati sintetici</p><PersonalePage/></main></ActionPermissionsProvider>;}createRoot(document.getElementById('root')!).render(<MemoryRouter initialEntries={['/azienda/personale?tab=sedi']}><QueryClientProvider client={client}><App/><Toaster/></QueryClientProvider></MemoryRouter>);`,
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
    check(
      "official HR page mounts the isolated sites surface",
      (await page
        .getByRole("heading", { name: "Sedi e aree di timbratura" })
        .count()) === 1,
    );
    check(
      "unrelated private HR tabs do not mount",
      (await page.getByRole("tab").count()) === 0,
    );
    await page.evaluate(() => {
      window.qaFrame = document.querySelector(
        '[data-testid="official-hr-frame"]',
      );
    });
    const output = process.env.EIC_AUTH_BROWSER_OUTPUT;
    if (output) {
      mkdirSync(output, { recursive: true });
      await page.screenshot({
        path: join(output, "hr-sites-official-recon.png"),
        fullPage: true,
      });
    }
    await page.getByRole("button", { name: "Nuova sede", exact: true }).click();
    check(
      "creation grant leaves GPS controls disabled",
      await page.getByLabel("Latitudine", { exact: true }).isDisabled(),
    );
    await page
      .getByLabel("Nome sede *", { exact: true })
      .fill("Sede dal browser locale");
    await page.getByRole("button", { name: "Crea sede", exact: true }).click();
    await page
      .getByRole("heading", { name: "Sede dal browser locale", exact: true })
      .waitFor();
    check(
      "official save persisted one site in PostgreSQL",
      (
        await db.query(
          "SELECT count(*)::int AS n FROM hr_sedi WHERE company_id=$1 AND nome='Sede dal browser locale'",
          [A],
        )
      ).rows[0].n === 1,
    );
    check(
      "save keeps the official page frame mounted",
      await page.evaluate(
        () =>
          window.qaFrame ===
          document.querySelector('[data-testid="official-hr-frame"]'),
      ),
    );
    await page.getByRole("button", { name: "Nuova sede", exact: true }).click();
    await page
      .getByLabel("Nome sede *", { exact: true })
      .fill("Bozza conservata");
    actions["trasversale.2.5"].decision = "deny";
    await policy();
    await page.getByRole("button", { name: "Crea sede", exact: true }).click();
    await page
      .getByRole("alert")
      .filter({ hasText: "Salvataggio non riuscito" })
      .waitFor();
    check(
      "server revocation preserves the official dialog draft",
      (await page.getByLabel("Nome sede *", { exact: true }).inputValue()) ===
        "Bozza conservata",
    );
    check(
      "revocation leaves no partial database record",
      (
        await db.query(
          "SELECT count(*)::int AS n FROM hr_sedi WHERE company_id=$1 AND nome='Bozza conservata'",
          [A],
        )
      ).rows[0].n === 0,
    );
    await page.getByRole("button", { name: "Annulla", exact: true }).click();
    await page
      .getByRole("button", { name: "Dettagli sede Sede attuale", exact: true })
      .click();
    actions["trasversale.2.1"].decision = "deny";
    await policy();
    await page.evaluate(() => window.qaRefresh());
    await page
      .getByRole("status")
      .filter({ hasText: "Non sei autorizzato a consultare le sedi HR." })
      .waitFor();
    check(
      "read revocation closes previously opened details",
      (await page.getByRole("dialog").count()) === 0,
    );
    check(
      "read refresh keeps the official frame mounted",
      await page.evaluate(
        () =>
          window.qaFrame ===
          document.querySelector('[data-testid="official-hr-frame"]'),
      ),
    );
    actions["trasversale.2.3"].decision = "allow";
    await policy();
    await page.evaluate(() => window.qaRefresh());
    const assignmentSurface = page.getByRole("region", { name: "Assegna personale", exact: true });
    await assignmentSurface.getByText("Sede attuale", { exact: true }).waitFor();
    stage("assignment-references-ready");
    check("assignment grant remains usable with site configuration denied", await assignmentSurface.isVisible());
    check("assignment-only surface exposes names without GPS configuration", (await page.getByLabel("Latitudine", { exact: true }).count()) === 0 && (await page.getByRole("button", { name: "Dettagli sede Sede attuale", exact: true }).count()) === 0);
    await assignmentSurface.getByText("Sede attuale", { exact: true }).locator("..").getByRole("button", { name: "Assegna personale", exact: true }).click();
    await page.getByRole("checkbox", { name: "Persona Azienda", exact: true }).check();
    await page.getByRole("button", { name: "Salva assegnazione", exact: true }).click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    stage("assignment-saved");
    check("assignment-only official save changes the selected native site link", (await db.query("SELECT sede_id FROM hr_profili WHERE id='30000000-0000-4000-8000-000000000001'")).rows[0].sede_id === "20000000-0000-4000-8000-000000000001");
    actions["trasversale.2.3"].decision = "deny";
    actions["trasversale.2.6"].decision = "allow";
    await policy();await page.evaluate(() => window.qaRefresh());
    const management = page.getByRole("region", { name: "Gestisci sedi", exact: true });
    await management.getByText("Sede attuale", { exact: true }).locator("..").getByRole("button", { name: "Modifica o disattiva", exact: true }).click();
    await page.getByLabel("Nome sede *", { exact: true }).waitFor();
    check("independent anagrafica editing loads its own fields without GPS", (await page.getByLabel("Latitudine", { exact: true }).count()) === 0);
    await page.getByLabel("Nome sede *", { exact: true }).fill("Sede aggiornata dal browser");
    await page.getByRole("button", { name: "Salva configurazione", exact: true }).click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    check("independent anagrafica save preserves GPS in PostgreSQL", (await db.query("SELECT nome='Sede aggiornata dal browser' AND lat IS NULL AND lng IS NULL AND raggio_mt=200 AS ok FROM hr_sedi WHERE id='20000000-0000-4000-8000-000000000001'")).rows[0].ok === true);
    actions["trasversale.2.6"].decision = "deny";
    actions["trasversale.2.7"].decision = "allow";
    await policy();await page.evaluate(() => window.qaRefresh());
    await management.getByText("Sede dal browser locale", { exact: true }).locator("..").getByRole("button", { name: "Elimina sede non assegnata", exact: true }).click();
    await page.getByRole("button", { name: "Elimina definitivamente", exact: true }).click();
    await page.getByRole("alertdialog").waitFor({ state: "hidden" });
    check("independent deletion removes only the unassigned site with configuration denied", (await db.query("SELECT count(*)::int AS n FROM hr_sedi WHERE company_id=$1 AND nome='Sede dal browser locale'",[A])).rows[0].n === 0);
    check(
      "browser reports no uncaught application errors",
      errors.length === 0,
    );
    check("no hosted or external service is contacted", external.length === 0);
    return { checks: checks.length, names: checks, production_access: false };
  } catch (error) {
    console.error(
      JSON.stringify({
        hr_browser_failure: {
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
    await db.query("UPDATE hr_profili SET sede_id=NULL WHERE id='30000000-0000-4000-8000-000000000001'");
    await db.query("UPDATE hr_sedi SET nome='Sede attuale' WHERE id='20000000-0000-4000-8000-000000000001'");
    await db.query(
      "DELETE FROM hr_sedi WHERE company_id=$1 AND nome='Sede dal browser locale'",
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
    database: "authorization_hr_sites_fixture",
    connectionTimeoutMillis: 3000,
  });
  await client.connect();
  try {
    const result = {
      hr_sites_browser: await verifyHrSitesBrowser(client, root),
    };
    if (process.env.EIC_AUTH_BROWSER_OUTPUT)
      writeFileSync(
        join(
          process.env.EIC_AUTH_BROWSER_OUTPUT,
          "hr-sites-browser-result.json",
        ),
        JSON.stringify(result, null, 2) + "\n",
      );
    console.log(JSON.stringify(result));
  } finally {
    await client.end();
  }
}
