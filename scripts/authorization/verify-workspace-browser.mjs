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

export async function prepareWorkspaceBrowserFixture(db) {
  // Create selector metadata before PostgREST builds its schema cache.
  await db.query(`CREATE TABLE public.marketing_pipelines(id uuid PRIMARY KEY,company_id uuid NOT NULL,name text NOT NULL);
    ALTER TABLE public.marketing_pipelines ENABLE ROW LEVEL SECURITY;
    GRANT SELECT ON public.marketing_pipelines TO authenticated;
    CREATE POLICY pipeline_fixture_admin ON public.marketing_pipelines FOR SELECT TO authenticated
      USING(public.authorization_is_administrator(company_id));`);
}

/** Official workspace + official RPC client + real local PostgREST/PostgreSQL.
 * Only translation/auth shell values are synthetic; authorization API calls,
 * save conflicts, SQL triggers and permission rows are real in the fixture DB.
 * Optional local driver: never connects to a hosted project. */
export async function verifyWorkspaceBrowser(db, token, root) {
  const { createServer } = await import("vite");
  const { chromium } = await import("@playwright/test");
  const directory = mkdtempSync(join(tmpdir(), "eic-permissions-browser-"));
  const A = "a0000000-0000-4000-8000-000000000001";
  const admin = "10000000-0000-4000-8000-000000000001";
  const staff = "10000000-0000-4000-8000-000000000002";
  symlinkSync(
    join(root, "node_modules"),
    join(directory, "node_modules"),
    "dir",
  );
  let vite, browser;
  const checks = [];
  const errors = [],
    external = [];
  const check = (name, condition) => {
    assert(condition, name);
    checks.push(name);
  };
  try {
    // Selector fixture only: existing business RLS remains authoritative.
    const salesPipeline = "ba000000-0000-4000-8000-000000000001";
    const servicePipeline = "ba000000-0000-4000-8000-000000000002";
    await db.query(
      "INSERT INTO public.marketing_pipelines(id,company_id,name) VALUES($1,$3,'Vendite'),($2,$3,'Assistenza'),('ba000000-0000-4000-8000-000000000003','a0000000-0000-4000-8000-000000000002','Altra azienda')",
      [salesPipeline, servicePipeline, A],
    );
    await db.query(
      "UPDATE staff_permissions SET can_view_orders=true,can_edit_orders=true,can_manage_purchasing=true,can_view_costs=false,can_view_order_amounts=true WHERE user_id=$1 AND company_id=$2",
      [staff, A],
    );
    const baseline = (
      await db.query(
        "SELECT to_jsonb(s)-'action_permissions'-'action_permissions_revision'-'updated_at' AS row FROM staff_permissions s WHERE user_id=$1 AND company_id=$2",
        [staff, A],
      )
    ).rows[0].row;
    writeFileSync(
      join(directory, "client.ts"),
      `import {createClient} from '@supabase/supabase-js';
      const token=${JSON.stringify(token(admin))};
      export const supabase=createClient(window.location.origin,token,{accessToken:async()=>token,auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});`,
      { mode: 0o600 },
    );
    writeFileSync(
      join(directory, "auth.ts"),
      `export const useAuth=()=>({user:{id:${JSON.stringify(admin)}},profile:{company_id:${JSON.stringify(A)}},effectiveCompany:{id:${JSON.stringify(A)}},role:'company_admin'});`,
    );
    writeFileSync(
      join(directory, "lingua.ts"),
      `export const useT=()=>((text,values={})=>text.replace(/\\{(\\w+)\\}/g,(_,key)=>values[key]??''));`,
    );
    writeFileSync(
      join(directory, "index.html"),
      `<!doctype html><html lang="it"><head><meta charset="utf-8"><title>Permessi: collaudo locale</title></head><body><div id="root"></div><script type="module" src="/entry.tsx"></script></body></html>`,
    );
    writeFileSync(
      join(directory, "entry.tsx"),
      `
      import React from 'react';import{createRoot}from'react-dom/client';
      import{QueryClient,QueryClientProvider}from'@tanstack/react-query';import{MemoryRouter}from'react-router-dom';
      import{AuthorizationWorkspace}from${JSON.stringify(join(root, "src/components/users/AuthorizationWorkspace.tsx"))};
      import{Toaster}from'sonner';
      import${JSON.stringify(join(root, "src/index.css"))};
      const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
      createRoot(document.getElementById('root')!).render(<MemoryRouter><QueryClientProvider client={client}>
        <main style={{maxWidth:1400,margin:'auto',padding:24}} data-testid="official-frame">
          <p>Collaudo locale con dati sintetici e server PostgreSQL isolato</p>
          <AuthorizationWorkspace companyId=${JSON.stringify(A)} userId=${JSON.stringify(staff)} userName="Persona di collaudo" role="company_staff"/>
        </main><Toaster/></QueryClientProvider></MemoryRouter>);`,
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
    const port = vite.httpServer.address().port;
    const url = `http://127.0.0.1:${port}`;
    browser = await chromium.launch({
      headless: true,
      ...(process.env.EIC_AUTH_BROWSER_BIN
        ? { executablePath: process.env.EIC_AUTH_BROWSER_BIN }
        : {}),
    });
    const context = await browser.newContext({
      viewport: { width: 1600, height: 1100 },
    });
    context.on("page", (page) => {
      page.on("pageerror", (error) => errors.push(String(error)));
      page.on("request", (request) => {
        if (
          !request.url().startsWith(url) &&
          !request.url().startsWith("data:")
        )
          external.push(request.url());
      });
    });
    const open = async () => {
      const page = await context.newPage();
      await page.goto(url, { waitUntil: "networkidle" });
      await page
        .getByPlaceholder("Cerca un’attività, un modulo o email…")
        .fill("Sedi");
      await page
        .getByLabel("Consultare sedi · Autorizzazione", { exact: true })
        .waitFor();
      return page;
    };
    const first = await open(),
      second = await open();
    const frame = first.getByRole("region", {
      name: "Autorizzazioni di Persona di collaudo",
      exact: true,
    });
    await frame.evaluate((element) => (element.dataset.qaMounted = "retained"));
    await first
      .getByLabel("Consultare sedi · Autorizzazione", { exact: true })
      .selectOption("deny");
    await second
      .getByLabel("Creare sede · Autorizzazione", { exact: true })
      .selectOption("allow");
    const submit = async (page) => {
      const pending = page.waitForResponse(
        (response) =>
          response.url().endsWith("/rpc/authorization_save_user") &&
          response.request().method() === "POST",
      );
      await page
        .getByRole("button", { name: "Salva permessi", exact: true })
        .click();
      return pending;
    };
    const saved = await submit(first);
    check(
      "Official client saves a real SQL permission change",
      saved.status() === 200,
    );
    await first
      .getByRole("button", { name: "Salva permessi", exact: true })
      .isDisabled()
      .then((value) => {
        if (!value)
          return first
            .getByRole("button", { name: "Salvataggio…", exact: true })
            .waitFor({ state: "detached" });
      });
    const row = (
      await db.query(
        "SELECT to_jsonb(s)-'action_permissions'-'action_permissions_revision'-'updated_at' AS row,action_permissions FROM staff_permissions s WHERE user_id=$1 AND company_id=$2",
        [staff, A],
      )
    ).rows[0];
    assert.deepEqual(row.row, baseline);
    check(
      "An action-only browser save preserves inherited fields",
      row.action_permissions.actions["trasversale.1.1"].decision === "deny",
    );
    const conflict = await submit(second);
    await second.getByText("Permessi non salvati", { exact: true }).waitFor();
    check("A stale save displays an explicit recoverable error", true);
    check(
      "A stale second browser tab receives HTTP 409",
      conflict.status() === 409,
    );
    check(
      "A conflict retains the second tab draft",
      (await second
        .getByLabel("Creare sede · Autorizzazione", { exact: true })
        .inputValue()) === "allow",
    );
    await first
      .getByLabel("Consultare sedi · Autorizzazione", { exact: true })
      .selectOption("allow");
    await first
      .getByRole("button", { name: "Aree e organigramma", exact: true })
      .click();
    await first
      .getByRole("radio", { name: "Solo aree selezionate", exact: true })
      .check();
    await first.getByRole("checkbox", { name: "Tecnico", exact: true }).check();
    const combined = await submit(first);
    check(
      "Areas and actions commit in the same SQL transaction",
      combined.status() === 200,
    );
    const final = (
      await db.query(
        "SELECT to_jsonb(s)-'action_permissions'-'action_permissions_revision'-'updated_at' AS row,action_permissions FROM staff_permissions s WHERE user_id=$1 AND company_id=$2",
        [staff, A],
      )
    ).rows[0];
    assert.deepEqual(final.row, { ...baseline, visible_areas: ["tecnico"] });
    check(
      "Shared browser save preserves all other inherited fields",
      final.action_permissions.actions["trasversale.1.1"].decision === "allow",
    );
    await first
      .getByRole("button", { name: "Dati, limiti e modelli", exact: true })
      .click();
    await first
      .getByRole("radio", { name: "Solo le pipeline selezionate", exact: true })
      .check();
    await first
      .getByRole("checkbox", { name: "Assistenza", exact: true })
      .uncheck();
    await first
      .getByRole("switch", {
        name: "Distingui visualizzazione e modifica",
        exact: true,
      })
      .check();
    await first
      .getByRole("textbox", { name: "Cerca un modulo attuale", exact: true })
      .fill("Ordini e Commesse");
    const inheritedEdit = first.getByRole("switch", {
      name: "Ordini e Commesse · Modifica",
      exact: true,
    });
    check(
      "Separating view and edit keeps the existing edit enabled",
      await inheritedEdit.isChecked(),
    );
    await inheritedEdit.uncheck();
    await first
      .getByRole("button", { name: "Annulla ultima", exact: true })
      .click();
    check(
      "Undo restores a legacy module edit in the shared draft",
      await inheritedEdit.isChecked(),
    );
    const baselineSave = await submit(first);
    check(
      "Pipeline and editor-mode choices save through real HTTP",
      baselineSave.status() === 200,
    );
    const baselineFinal = (
      await db.query(
        "SELECT to_jsonb(s)-'action_permissions'-'action_permissions_revision'-'updated_at' AS row FROM staff_permissions s WHERE user_id=$1 AND company_id=$2",
        [staff, A],
      )
    ).rows[0].row;
    assert.deepEqual(baselineFinal, {
      ...baseline,
      visible_areas: ["tecnico"],
      permessi_dettagliati: true,
      pipeline_visibili: [salesPipeline],
    });
    check(
      "The real trigger preserves edit and purchasing cost semantics",
      baselineFinal.can_edit_orders === true &&
        baselineFinal.can_view_costs === false,
    );
    check(
      "Successful saves retain the mounted workspace",
      (await frame.getAttribute("data-qa-mounted")) === "retained",
    );
    check(
      "The real client never connects to a hosted project",
      external.length === 0,
    );
    check("No browser exceptions during real HTTP saves", errors.length === 0);
    return { checks: checks.length, names: checks, production_access: false };
  } finally {
    await browser?.close();
    await vite?.close();
    rmSync(directory, { recursive: true, force: true });
  }
}
