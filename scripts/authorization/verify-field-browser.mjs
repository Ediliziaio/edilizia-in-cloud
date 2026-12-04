import assert from "node:assert/strict";
import {
  mkdtempSync,
  writeFileSync,
  rmSync,
  symlinkSync,
  realpathSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { browserFixtureClient } from "./browser-fixture-client.mjs";

export async function prepareFieldBrowserFixture(db) {
  await db.query(`ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS order_code text,ADD COLUMN IF NOT EXISTS description text,ADD COLUMN IF NOT EXISTS indirizzo_lavori text,ADD COLUMN IF NOT EXISTS percentuale_avanzamento integer,ADD COLUMN IF NOT EXISTS work_start_date date,ADD COLUMN IF NOT EXISTS work_end_date date,ADD COLUMN IF NOT EXISTS work_start_time time,ADD COLUMN IF NOT EXISTS work_end_time time,ADD COLUMN IF NOT EXISTS work_address text,ADD COLUMN IF NOT EXISTS work_lat numeric,ADD COLUMN IF NOT EXISTS work_lng numeric;
   ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;GRANT SELECT ON public.orders TO authenticated;
   ALTER TABLE public.order_campo_assignments ADD FOREIGN KEY(order_id) REFERENCES public.orders(id);
   ALTER TABLE public.order_employees ADD FOREIGN KEY(order_id) REFERENCES public.orders(id);
   GRANT SELECT ON public.employees,public.subappaltatori,public.order_employees TO authenticated;
   CREATE POLICY field_browser_order_read ON public.orders FOR SELECT TO authenticated USING(company_id=public.get_my_company_id() AND NOT public.utente_bloccato() AND(public.user_assigned_to_order(id) OR public.has_permission_for_company(auth.uid(),'can_view_orders',company_id)));`);
}

/** Official Campo page/API on real isolated HTTP/SQL. The Auth shell, realtime
 * subscription and optional navigation-card list are fixtures; commands,
 * assignment scopes, guards, state confirmation and cache refresh are real. */
export async function verifyFieldBrowser(db, token, root) {
  const { createServer } = await import("vite"),
    { chromium } = await import("@playwright/test");
  const directory = mkdtempSync(join(tmpdir(), "eic-field-state-browser-"));
  symlinkSync(
    join(root, "node_modules"),
    join(directory, "node_modules"),
    "dir",
  );
  const A = "a0000000-0000-4000-8000-000000000001",
    U = "91000000-0000-4000-8000-000000000001",
    O = "91000000-0000-4000-8000-000000000002",
    F = "91000000-0000-4000-8000-000000000003",
    S = "91000000-0000-4000-8000-000000000004",
    E = "91000000-0000-4000-8000-000000000005";
  const F2 = "91000000-0000-4000-8000-000000000006",
    S2 = "91000000-0000-4000-8000-000000000007";
  const policy = {
    version: 1,
    actions: Object.fromEntries(
      ["1", "2", "3", "4"].map((n) => [
        "trasversale.5." + n,
        { decision: "allow", scope: "assigned" },
      ]),
    ),
  };
  const checks = [],
    errors = [],
    external = [],
    exceptions = [],
    failedScripts = [],
    debugPending = [];
  let vite, browser, page;
  const check = (name, value) => {
    assert(value, name);
    checks.push(name);
  };
  const savePolicy = () =>
    db.query(
      "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
      [JSON.stringify(policy), U, A],
    );
  try {
    await db.query("INSERT INTO profiles(id,company_id) VALUES($1,$2)", [U, A]);
    await db.query("INSERT INTO user_roles VALUES($1,'employee')", [U]);
    await db.query(
      "INSERT INTO staff_permissions(user_id,company_id,must_change_password,action_permissions) VALUES($1,$2,false,$3::jsonb)",
      [U, A, JSON.stringify(policy)],
    );
    await db.query(
      "UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['assigned'] WHERE action_id IN('trasversale.5.1','trasversale.5.2','trasversale.5.3','trasversale.5.4','trasversale.5.7')",
    );
    await db.query(
      "INSERT INTO orders(id,company_id,order_code,description) VALUES($1,$2,'QA-CAMPO','Commessa sintetica')",
      [O, A],
    );
    await db.query(
      "INSERT INTO order_work_phases(id,company_id,order_id,name,position) VALUES($1,$3,$4,'Fase assegnata',0),($2,$3,$4,'Fase non assegnata',1)",
      [F, F2, A, O],
    );
    await db.query(
      "INSERT INTO order_work_subphases(id,phase_id,name) VALUES($1,$2,'Posa controllata'),($3,$4,'Lavoro di altra persona')",
      [S, F, S2, F2],
    );
    await db.query(
      "INSERT INTO employees(id,company_id,user_id) VALUES($1,$2,$3)",
      [E, A, U],
    );
    await db.query(
      "INSERT INTO order_employees(order_id,employee_id,phase_id) VALUES($1,$2,$3)",
      [O, E, F],
    );
    await db.query(
      "INSERT INTO order_campo_assignments(company_id,order_id,user_id,da_lavori) VALUES($1,$2,$3,true)",
      [A, O, U],
    );
    await db.query(
      "UPDATE private.authorization_test_field_source SET visible=false,children_visible=false WHERE company_id=$1",
      [A],
    );
    await db.query(
      "UPDATE order_work_phases SET foto_urls=$1::jsonb WHERE id=$2",
      [
        JSON.stringify([
          "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7",
        ]),
        F,
      ],
    );
    writeFileSync(
      join(directory, "client.ts"),
      browserFixtureClient(root, token(U)),
      { mode: 0o600 },
    );
    writeFileSync(
      join(directory, "auth.ts"),
      `export const useAuth=()=>({user:{id:${JSON.stringify(U)}},profile:{company_id:${JSON.stringify(A)}},role:'employee'});`,
    );
    writeFileSync(
      join(directory, "sync.ts"),
      "export const useCommessaCampoSync=()=>{};",
    );
    writeFileSync(
      join(directory, "cards.ts"),
      "export const useCantieriTecnici=()=>({data:[],isError:false});",
    );
    writeFileSync(
      join(directory, "lingua.ts"),
      `export * from${JSON.stringify(join(root, "src/lib/campo/lingua/LinguaCampo.tsx"))};import{it}from'date-fns/locale';export const useT=()=>((text,values={})=>text.replace(/\\{(\\w+)\\}/g,(_,key)=>values[key]??''));export const intlCampo=()=>'it-IT';export const dateFnsCampo=()=>it;`,
    );
    writeFileSync(
      join(directory, "index.html"),
      '<!doctype html><html lang="it"><head><meta charset="utf-8"><title>Campo: collaudo locale</title></head><body><div id="root"></div><script type="module" src="/entry.js"></script></body></html>',
    );
    writeFileSync(
      join(directory, "entry.js"),
      `import React from'react';import{createRoot}from'react-dom/client';import{QueryClient,QueryClientProvider}from'@tanstack/react-query';import{MemoryRouter}from'react-router-dom';import{Toaster}from'sonner';import CampoAvanzamento from${JSON.stringify(join(root, "src/pages/campo/CampoAvanzamento.tsx"))};import{updateAuthorizationFieldState}from${JSON.stringify(join(root, "src/lib/authorization/api.ts"))};import{syncQueue}from${JSON.stringify(join(root, "src/lib/campo/sync-queue.ts"))};import{loadCampoAssignments}from${JSON.stringify(join(root, "src/lib/campo/assignments.ts"))};import{inviaRapportoInCoda}from${JSON.stringify(join(root, "src/lib/campo/rapportoInCoda.ts"))};import${JSON.stringify(join(root, "src/index.css"))};window.qaFieldCommand=updateAuthorizationFieldState;window.qaSites=loadCampoAssignments;window.qaQueue=syncQueue;syncQueue.registerProcessor(item=>inviaRapportoInCoda(item.payload,item.operationId));const client=new QueryClient({defaultOptions:{queries:{retry:false}}});const h=React.createElement;createRoot(document.getElementById('root')).render(h(MemoryRouter,{initialEntries:[${JSON.stringify("/campo/avanzamento?order_id=" + O)}]},h(QueryClientProvider,{client},h('main',{style:{maxWidth:1000,margin:'auto',padding:16},'data-testid':'campo-frame'},h('p',null,'Collaudo locale con dati sintetici'),h(CampoAvanzamento)),h(Toaster))));`,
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
            find: "@/hooks/useCommessaCampoSync",
            replacement: join(directory, "sync.ts"),
          },
          {
            find: "@/hooks/campo/useSchedaCantiere",
            replacement: join(directory, "cards.ts"),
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
    const url = "http://127.0.0.1:" + vite.httpServer.address().port;
    browser = await chromium.launch({
      headless: true,
      ...(process.env.EIC_AUTH_BROWSER_BIN
        ? { executablePath: process.env.EIC_AUTH_BROWSER_BIN }
        : {}),
    });
    page = await browser.newPage({
      viewport: { width: 1200, height: 1000 },
    });
    page.on("pageerror", (error) => errors.push(error.stack || String(error)));
    const protocol = await page.context().newCDPSession(page);
    await protocol.send("Runtime.enable");
    protocol.on("Runtime.exceptionThrown", (event) => {
      const e = event.exceptionDetails;
      exceptions.push({
        url: e.url,
        scriptId: e.scriptId,
        line: e.lineNumber,
        column: e.columnNumber,
        description: e.exception?.description,
        frames: e.stackTrace?.callFrames,
      });
      if (e.scriptId)
        debugPending.push(
          protocol
            .send("Debugger.enable")
            .then(() =>
              protocol.send("Debugger.getScriptSource", {
                scriptId: e.scriptId,
              }),
            )
            .then((result) =>
              failedScripts.push({
                url: e.url,
                start: result.scriptSource.slice(0, 1200),
              }),
            )
            .catch((error) =>
              failedScripts.push({ url: e.url, error: String(error) }),
            ),
        );
    });
    if (process.env.EIC_AUTH_BROWSER_DEBUGGER === "1") {
      await protocol.send("Debugger.enable");
      protocol.on("Debugger.scriptFailedToParse", (event) => {
        debugPending.push(
          protocol
            .send("Debugger.getScriptSource", { scriptId: event.scriptId })
            .then((result) =>
              failedScripts.push({
                url: event.url,
                start: result.scriptSource.slice(0, 1000),
              }),
            )
            .catch((error) =>
              failedScripts.push({ url: event.url, error: String(error) }),
            ),
        );
      });
    }
    page.on("request", (request) => {
      if (!request.url().startsWith(url) && !request.url().startsWith("data:"))
        external.push(request.url());
    });
    await page.goto(url, { waitUntil: "networkidle" });
    const frame = page.getByTestId("campo-frame");
    const siteRequests = [];
    const captureSites = (request) => {
      if (new URL(request.url()).pathname.startsWith("/rest/v1/"))
        siteRequests.push(new URL(request.url()).pathname);
    };
    page.on("request", captureSites);
    const sites = await page.evaluate(
      async ({ user, company }) => window.qaSites(user, company),
      { user: U, company: A },
    );
    page.off("request", captureSites);
    check(
      "The official assignment client reads the operational header without private CRM",
      sites.length === 1 &&
        sites[0].id === O &&
        sites[0].sources[0].kind === "operational",
    );
    check(
      "A normal assignment read uses one RPC and no legacy table fanout",
      siteRequests.length === 1 &&
        siteRequests[0].endsWith("/rpc/authorization_field_sites"),
    );

    await frame.waitFor({ timeout: 5000 });
    await frame.evaluate((element) => (element.dataset.qaMounted = "retained"));
    const checkbox = page.getByRole("checkbox", {
      name: "Posa controllata: da fare",
    });
    await checkbox.waitFor();
    await page.waitForFunction(() => {
      const e = document.querySelector('[role="checkbox"]');
      return e && e.getAttribute("aria-disabled") !== "true" && !e.disabled;
    });
    check(
      "Official progress page shows only the authoritative assigned phase",
      (await page.getByText("Fase assegnata", { exact: true }).isVisible()) &&
        (await page
          .getByText("Fase non assegnata", { exact: true })
          .count()) === 0,
    );
    check(
      "The progress page displays the permitted operational site title without a CRM grant",
      await page.getByText("QA-CAMPO", { exact: true }).isVisible(),
    );
    const removePhoto = page.getByRole("button", { name: "Rimuovi foto" });
    await removePhoto.waitFor();
    const deniedPhotoResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname.endsWith(
          "/rest/v1/rpc/authorization_field_photo_command",
        ),
    );
    await removePhoto.click();
    const deniedPhoto = await deniedPhotoResponse;
    await page
      .getByText("Non riesco a rimuovere la foto", { exact: true })
      .waitFor();
    check(
      "An unavailable native photo row produces an explicit denial instead of success",
      deniedPhoto.status() === 403,
    );
    check(
      "The denied photo removal retains its reference and mounted row",
      (
        await db.query("SELECT foto_urls FROM order_work_phases WHERE id=$1", [
          F,
        ])
      ).rows[0].foto_urls.length === 1 && (await removePhoto.isVisible()),
    );
    await db.query(
      "UPDATE private.authorization_test_field_source SET visible=true WHERE company_id=$1",
      [A],
    );
    const confirmedPhotoResponse = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        new URL(response.url()).pathname.endsWith(
          "/rest/v1/rpc/authorization_field_photo_command",
        ),
    );
    await removePhoto.click();
    const confirmedPhoto = await confirmedPhotoResponse;
    await removePhoto.waitFor({ state: "detached" });
    check(
      "A legitimately editable native photo still removes with a returned row",
      confirmedPhoto.status() === 200 &&
        (
          await db.query(
            "SELECT foto_urls FROM order_work_phases WHERE id=$1",
            [F],
          )
        ).rows[0].foto_urls.length === 0,
    );
    policy.actions["trasversale.5.4"] = { decision: "deny", scope: "assigned" };
    await savePolicy();
    const rawState = await page.evaluate(async (phase) => {
      const { supabase } = await import("/client.ts");
      return await supabase
        .from("order_work_phases")
        .update({ status: "completata", percentuale: 100 })
        .eq("id", phase)
        .select("id")
        .single();
    }, F);
    check(
      "A direct browser state write cannot bypass a saved state denial",
      rawState.error?.code === "42501",
    );
    policy.actions["trasversale.5.4"] = {
      decision: "allow",
      scope: "assigned",
    };
    await savePolicy();
    await db.query(
      "UPDATE private.authorization_test_field_source SET visible=false WHERE company_id=$1",
      [A],
    );
    const submit = async (label) => {
      const pending = page.waitForResponse(
        (response) =>
          response.url().endsWith("/rpc/authorization_field_state_command") &&
          response.request().method() === "POST",
      );
      await page.getByRole("checkbox", { name: label }).click();
      return pending;
    };
    const completed = await submit("Posa controllata: da fare");
    check(
      "Official progress checkbox completes through the real bounded command",
      completed.status() === 200,
    );
    await page
      .getByRole("checkbox", { name: "Posa controllata: fatta" })
      .waitFor();
    const saved = (
      await db.query(
        "SELECT fatta,percentuale,fatta_da FROM order_work_subphases WHERE id=$1",
        [S],
      )
    ).rows[0];
    check(
      "The native guard records the actor and coherent percentage",
      saved.fatta === true && saved.percentuale === 100 && saved.fatta_da === U,
    );
    policy.actions["trasversale.5.7"] = { decision: "deny", scope: "assigned" };
    await savePolicy();
    const denied = await submit("Posa controllata: fatta");
    check(
      "A fresh server reopen denial overrides a stale UI permission",
      denied.status() === 403,
    );
    check(
      "Denied reopen retains the existing checked row",
      await page
        .getByRole("checkbox", { name: "Posa controllata: fatta" })
        .isChecked(),
    );
    policy.actions["trasversale.5.7"].decision = "allow";
    await savePolicy();
    const reopened = await submit("Posa controllata: fatta");
    check(
      "A newly allowed reopen works without resetting the session",
      reopened.status() === 200,
    );
    await page
      .getByRole("checkbox", { name: "Posa controllata: da fare" })
      .waitFor();
    const foreign = await page.evaluate(async (id) => {
      try {
        await window.qaFieldCommand("subphase", id, true);
        return "allowed";
      } catch (error) {
        return error.code;
      }
    }, S2);
    check(
      "A direct browser call cannot complete another person’s phase",
      foreign === "42501",
    );
    let reportPosts = 0;
    page.on("request", (request) => {
      if (
        /\/rest\/v1\/campo_rapportini(?:_visibili)?$/.test(
          new URL(request.url()).pathname,
        ) &&
        request.method() === "POST"
      )
        reportPosts++;
    });
    const operation = "91000000-0000-4000-8000-000000000008";
    const queued = await page.evaluate(
      async ({ company, user, order, phase, operation }) => {
        await window.qaQueue.enqueue({
          type: "rapportino",
          operationId: operation,
          payload: {
            company_id: company,
            user_id: user,
            order_id: order,
            giorno: "2026-12-04",
            roleType: "employee",
            campi: {
              descrizione_lavori: "Bozza da conservare",
              fasi_lavorate: [{ phase_id: phase, percentuale: 0 }],
            },
            allegati: [],
            mezzi: [],
            bozzaCompilata: { descrizione: "Bozza da conservare" },
          },
        });
        await window.qaQueue.processQueue();
        await window.qaQueue.processQueue();
        return (await window.qaQueue.getAll("rapportino"))[0];
      },
      { company: A, user: U, order: O, phase: F2, operation },
    );
    check(
      "The real report sender classifies the fresh scope denial as a permanent queued failure",
      queued.status === "failed" &&
        queued.retryCount === 5 &&
        queued.lastError?.includes("fase non più autorizzata"),
    );
    check(
      "IndexedDB retains the report draft and stable operation identity after denial",
      queued.operationId === operation &&
        queued.payload.bozzaCompilata.descrizione === "Bozza da conservare" &&
        queued.payload.campi.fasi_lavorate[0].phase_id === F2,
    );
    check(
      "The denied queue item does not retry automatically or create a partial report",
      reportPosts === 1 &&
        (
          await db.query("SELECT id FROM campo_rapportini WHERE id=$1", [
            operation,
          ])
        ).rowCount === 0,
    );
    check(
      "Saves and denials retain the mounted Campo frame",
      (await frame.getAttribute("data-qa-mounted")) === "retained",
    );
    policy.actions["trasversale.5.1"] = { decision: "deny", scope: "assigned" };
    await savePolicy();
    const headerDeny = await page.evaluate(
      async ({ user, company }) => {
        try {
          await window.qaSites(user, company);
          return null;
        } catch (error) {
          return error.code;
        }
      },
      { user: U, company: A },
    );
    check(
      "A site-header denial is visible without broader assignment reads",
      headerDeny === "42501",
    );
    const validOperation = "91000000-0000-4000-8000-000000000009";
    const remaining = await page.evaluate(
      async ({ company, user, order, phase, operation }) => {
        await window.qaQueue.enqueue({
          type: "rapportino",
          operationId: operation,
          payload: {
            company_id: company,
            user_id: user,
            order_id: order,
            giorno: "2026-12-05",
            roleType: "employee",
            campi: {
              descrizione_lavori: "Invio assegnato indipendente dalla lista",
              fasi_lavorate: [{ phase_id: phase, percentuale: 0 }],
            },
            allegati: [],
            mezzi: [],
          },
        });
        await window.qaQueue.processQueue();
        return await window.qaQueue.getAll("rapportino");
      },
      { company: A, user: U, order: O, phase: F, operation: validOperation },
    );
    const confirmedReport = (
      await db.query(
        "SELECT id,user_id,order_id,invio_operazione_id FROM campo_rapportini WHERE id=$1",
        [validOperation],
      )
    ).rows[0];
    check(
      "An independently valid assigned report still saves through the protected view after header denial",
      confirmedReport?.user_id === U &&
        confirmedReport?.order_id === O &&
        confirmedReport?.invio_operazione_id === validOperation &&
        !remaining.some((item) => item.operationId === validOperation),
    );
    check(
      "A successful separate report preserves the rejected draft without automatic resend",
      remaining.some(
        (item) =>
          item.operationId === operation &&
          item.status === "failed" &&
          item.retryCount === 5,
      ) && reportPosts === 2,
    );
    check(
      "Independent report submission retains the mounted Campo frame",
      (await frame.getAttribute("data-qa-mounted")) === "retained",
    );
    await page.setViewportSize({ width: 390, height: 844 });
    check(
      "The official Campo page remains within the mobile viewport",
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    );
    check(
      "The field browser never connects to a hosted project",
      external.length === 0,
    );
    await Promise.all(debugPending);
    check("No browser exceptions in the real field flow", errors.length === 0);
    return { checks: checks.length, names: checks, production_access: false };
  } catch (error) {
    throw new Error(
      `Field browser failed. Runtime errors: ${JSON.stringify(errors)}. Exceptions: ${JSON.stringify(exceptions)}. Failed scripts: ${JSON.stringify(failedScripts)}. Body: ${
        (
          await page
            ?.locator("body")
            .innerText()
            .catch(() => "")
        )?.slice(0, 800) ?? ""
      }`,
      { cause: error },
    );
  } finally {
    await browser?.close();
    await vite?.close();
    rmSync(directory, { recursive: true, force: true });
    await db.query(
      "UPDATE private.authorization_actions SET binding_ready=false,scope_options=ARRAY['legacy'] WHERE action_id IN('trasversale.5.1','trasversale.5.2','trasversale.5.3','trasversale.5.4','trasversale.5.7')",
    );
  }
}
