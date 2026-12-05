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

const databasePort = Number(process.env.EIC_AUTH_ORDERS_PG_PORT ?? 6546);
const restPort = Number(process.env.EIC_AUTH_ORDERS_REST_PORT ?? 6547);
if (![databasePort, restPort].every(port => Number.isInteger(port) && port > 1024 && port < 65536))
  throw Error("Invalid isolated order fixture ports");
const restUrl = `http://127.0.0.1:${restPort}`;

/** Official order header controls and action hook with synthetic Auth shell.
 * Actual local PostgreSQL/PostgREST mutations; this is a component browser
 * contract, not certification of every route in the full order workspace. */
export async function verifyOrderHeaderBrowser(db, root) {
  const binary = process.env.EIC_AUTH_PGRST_BIN;
  if (process.env.EIC_AUTH_LOCAL_TEST !== "1" || !binary || !existsSync(binary))
    throw Error("An isolated local PostgREST binary is required");
  const { createServer } = await import("vite"),
    { chromium } = await import("@playwright/test");
  const directory = mkdtempSync(join(tmpdir(), "eic-order-browser-"));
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
  const O = "ff210000-0000-4000-8000-000000000001";
  const actions = {};
  const policy = async () =>
    db.query(
      "UPDATE staff_permissions SET can_view_orders=true,can_edit_orders=true,action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
      [JSON.stringify({ version: 1, actions }), U, A],
    );
  const checks = [],
    errors = [],
    external = [],
    pendingRequests = new Set();
  let rest, vite, browser, originalOrder, originalPermissions, createdOrderId;
  const originalBindings = [];
  const startedAt = performance.now();
  const stage = (name) => {
    if (process.env.EIC_AUTH_BROWSER_TRACE === "1")
      console.error(
        JSON.stringify({
          orders_browser_stage: name,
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
    await db.query(
      "RESET ROLE;SELECT set_config('request.jwt.claim.sub','',false)",
    );
    if (
      !(await db.query("SELECT to_regclass('public.orders_visibili') existing"))
        .rows[0].existing
    )
      await db.query(
        "CREATE VIEW public.orders_visibili WITH(security_invoker=true) AS SELECT id,company_id,internal_notes,assigned_to,version,current_status_id,order_code,description,deleted_at,deleted_by FROM public.orders;GRANT SELECT,UPDATE ON public.orders_visibili TO authenticated",
      );
    originalOrder = (
      await db.query(
        "SELECT internal_notes,assigned_to,version,current_status_id,deleted_at,deleted_by,customer_id FROM orders WHERE id=$1",
        [O],
      )
    ).rows[0];
    originalPermissions = (
      await db.query(
        "SELECT can_view_orders,can_edit_orders,can_view_order_amounts,can_view_costs,action_permissions FROM staff_permissions WHERE user_id=$1 AND company_id=$2",
        [U, A],
      )
    ).rows[0];
    originalBindings.push(
      ...(
        await db.query(
          "SELECT action_id,binding_ready,scope_options FROM private.authorization_actions WHERE action_id IN('can_view_orders.1','can_view_orders.2','can_view_orders.3','can_view_orders.4','can_view_orders.5','can_view_orders.6','can_delete_orders.1')",
        )
      ).rows,
    );
    await policy();
    await db.query(
      "CREATE ROLE authenticator LOGIN NOINHERIT;GRANT authenticated,anon TO authenticator",
    );
    const config = join(directory, "postgrest.conf");
    writeFileSync(
      config,
      `db-uri = "postgresql://authenticator@127.0.0.1:${databasePort}/authorization_orders_fixture"\ndb-schemas = "public"\ndb-anon-role = "anon"\njwt-secret = "${secret}"\nserver-host = "127.0.0.1"\nserver-port = ${restPort}\ndb-pool = 3\ndb-channel-enabled = false\n`,
      { mode: 0o600 },
    );
    rest = spawn(binary, [config], { stdio: "ignore" });
    let ready = false;
    for (let i = 0; i < 100; i++) {
      try {
        const response = await fetch(`${restUrl}/`);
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
       export function usePermissions(){const q=useQuery({queryKey:['order-browser-rights'],queryFn:async()=>{const{data,error}=await supabase.from('staff_permissions').select('can_view_orders,can_edit_orders,can_delete_orders,sola_lettura,action_permissions,action_permissions_revision').eq('company_id',${JSON.stringify(A)}).eq('user_id',${JSON.stringify(U)}).single();if(error)throw error;return data;}});return{isAdmin:false,isLoading:q.isLoading,canViewOrders:q.data?.can_view_orders===true,canEditOrders:q.data?.can_edit_orders===true,canDeleteOrders:q.data?.can_delete_orders===true,solaLettura:q.data?.sola_lettura===true,actionPolicy:parseStoredActionPolicy(q.data?.action_permissions),actionPolicyInvalid:q.isError,actionPermissionsRevision:q.data?.action_permissions_revision??0};}`,
    );
    writeFileSync(
      join(directory, "staff.ts"),
      `export const useCompanyStaffUsers=()=>({data:[{id:${JSON.stringify(U)},first_name:'Operatore',last_name:'Sintetico'},{id:'10000000-0000-4000-8000-000000000001',first_name:'Responsabile',last_name:'Sintetico'}]});`,
    );
    writeFileSync(
      join(directory, "lingua.ts"),
      `import{it}from'date-fns/locale';export const useT=()=>((text,values={})=>text.replace(/\\{(\\w+)\\}/g,(_,key)=>values[key]??''));export const intlCampo=()=>'it-IT';export const dateFnsCampo=()=>it;`,
    );
    writeFileSync(
      join(directory, "index.html"),
      '<!doctype html><html lang="it"><head><meta charset="utf-8"><title>Commesse: collaudo locale</title></head><body><div id="root"></div><script type="module" src="/entry.tsx"></script></body></html>',
    );
    writeFileSync(
      join(directory, "entry.tsx"),
      `import React,{useState}from'react';import{createRoot}from'react-dom/client';import{QueryClient,QueryClientProvider,useQuery}from'@tanstack/react-query';import{BrowserRouter}from'react-router-dom';import{Toaster}from'sonner';
       import{CreateOrderActions}from${JSON.stringify(join(root, "src/components/orders/CreateOrderActions.tsx"))};
       import{OrdineNote}from${JSON.stringify(join(root, "src/components/orders/OrdineNote.tsx"))};
       import{OrderOperationalPanel}from${JSON.stringify(join(root, "src/components/orders/OrderOperationalPanel.tsx"))};
       import{OrderStatusWorkflow}from${JSON.stringify(join(root, "src/components/orders/OrderStatusWorkflow.tsx"))};
       import{OrdersTrashDialog}from${JSON.stringify(join(root, "src/components/orders/OrdersTrashDialog.tsx"))};
       import{OrderCustomerChange}from${JSON.stringify(join(root, "src/components/orders/OrderCustomerChange.tsx"))};
       import{orderStatusAction}from${JSON.stringify(join(root, "src/lib/authorization/orderAccess.ts"))};
       import{useOrderAuthorization}from${JSON.stringify(join(root, "src/hooks/useOrderAuthorization.ts"))};
       import{trashAuthorizedOrder,createAuthorizedOrder,changeAuthorizedOrderStatus,saveAuthorizedOrder}from${JSON.stringify(join(root, "src/lib/authorization/orders.ts"))};
       import{ActionPermissionsProvider}from${JSON.stringify(join(root, "src/contexts/ActionPermissionsContext.tsx"))};
       import{usePermissions}from'./permissions';import{supabase}from'./client';import${JSON.stringify(join(root, "src/index.css"))};
       const client=new QueryClient({defaultOptions:{queries:{retry:false}}});window.qaRefresh=()=>client.invalidateQueries({queryKey:['order-browser-rights']});
       window.qaDirectWrite=async(notes)=>{const{error}=await supabase.from('orders').update({internal_notes:notes}).eq('id',${JSON.stringify(O)}).eq('company_id',${JSON.stringify(A)});return error?.code??'success';};
       window.qaReadOrder=()=>supabase.from('orders').select('id,description,total_amount,financing_cost').eq('id',${JSON.stringify(O)}).maybeSingle();
       window.qaTrashOrder=()=>trashAuthorizedOrder({companyId:${JSON.stringify(A)},orderId:${JSON.stringify(O)},trashed:true});
       const workflowStatuses=[{id:'ff230000-0000-4000-8000-000000000001',name:'Da avviare',position:0,color:'#64748b'},{id:'ff230000-0000-4000-8000-000000000002',name:'In corso',position:1,color:'#f97316'}];
       function Header(){const a=useOrderAuthorization();window.qaEditAllowed=a.edit;window.qaArchiveAllowed=a.archive;window.qaCreateAllowed=a.create;window.qaReadAllowed=a.read;window.qaCustomerAllowed=a.customer;window.qaTrashAllowed=a.trash;const q=useQuery({queryKey:['order-browser-detail'],queryFn:async()=>{const{data,error}=await supabase.from('orders').select('internal_notes,assigned_to,version,current_status_id,customer_id').eq('id',${JSON.stringify(O)}).single();if(error)throw error;return data;}});const[draft,setDraft]=useState(''),[editing,setEditing]=useState(false),[saving,setSaving]=useState(false),[message,setMessage]=useState(''),[trashOpen,setTrashOpen]=useState(false);
       if(!q.data)return <p>Caricamento commessa</p>;
       return <main data-testid="order-header-frame" style={{maxWidth:1000,margin:'auto',padding:24}}><p>Collaudo locale con dati sintetici · componenti ufficiali commessa</p>{a.edit?<OrdineNote notes={q.data.internal_notes} editedNotes={draft} isEditing={editing} isSaving={saving} onNotesChange={setDraft} onEdit={()=>{if(a.edit){setDraft(q.data.internal_notes??'');setEditing(true);}}} onCancel={()=>setEditing(false)} onSave={async()=>{if(!a.edit)return;setSaving(true);try{if(a.scoped){await saveAuthorizedOrder({companyId:${JSON.stringify(A)},orderId:${JSON.stringify(O)},version:q.data.version,patch:{internal_notes:draft}});}else{const{error}=await supabase.from('orders').update({internal_notes:draft}).eq('id',${JSON.stringify(O)}).eq('company_id',${JSON.stringify(A)});if(error)throw error;}await client.invalidateQueries({queryKey:['order-browser-detail']});setEditing(false);setMessage('Nota salvata');}catch(e){setMessage(e.message);}finally{setSaving(false);}}}/>:<p>Note in sola lettura</p>}<OrderStatusWorkflow orderId=${JSON.stringify(O)} statuses={workflowStatuses} currentStatusId={q.data.current_status_id} canEdit={a.edit||a.archive} canChangeStatus={target=>a[orderStatusAction(workflowStatuses,{current_status_id:q.data.current_status_id},target)]} formatoData={v=>v} onStatusChange={async(statusId)=>{try{await changeAuthorizedOrderStatus({companyId:${JSON.stringify(A)},orderId:${JSON.stringify(O)},statusId});await client.invalidateQueries({queryKey:['order-browser-detail']});}catch(e){setMessage(e.message);}}}/>
       <OrderCustomerChange companyId=${JSON.stringify(A)} orderId=${JSON.stringify(O)} version={q.data.version} customerId={q.data.customer_id} canEdit={a.customer} onSaved={()=>client.invalidateQueries({queryKey:['order-browser-detail']})}/><OrderOperationalPanel orderId=${JSON.stringify(O)} companyId=${JSON.stringify(A)} initialAssignedTo={q.data.assigned_to} canEdit={a.assign} saveAssignment={a.scoped?async(assignedTo)=>{await saveAuthorizedOrder({companyId:${JSON.stringify(A)},orderId:${JSON.stringify(O)},version:q.data.version,patch:{assigned_to:assignedTo}});}:undefined}/><form onSubmit={async e=>{e.preventDefault();if(!a.create)return;try{const created=await createAuthorizedOrder({companyId:${JSON.stringify(A)},data:{company_id:${JSON.stringify(A)},description:'Browser initial order',current_status_id:'ff230000-0000-4000-8000-000000000001',sede_id:'ff240000-0000-4000-8000-000000000001',destination_warehouse_id:'ff250000-0000-4000-8000-000000000001',indirizzo_lavori:'Browser initial address',work_address:'Browser initial address'},items:[],installments:[]});window.qaCreatedOrder=created.id;setMessage('Commessa creata');}catch(e){setMessage(e.message);}}}><CreateOrderActions pending={false} created={false} canCreate={a.create} onCancel={()=>{}} onOpenCreated={()=>{}}/></form><button disabled={!a.trash} onClick={()=>setTrashOpen(true)}>Apri cestino</button><OrdersTrashDialog open={trashOpen} onOpenChange={setTrashOpen} companyId=${JSON.stringify(A)} onChanged={()=>client.invalidateQueries({queryKey:['order-browser-detail']})}/><p role="status">{message}</p></main>;}
       function App(){const p=usePermissions();window.qaCoarseEdit=p.canEditOrders;return <ActionPermissionsProvider permissions={p} companyId=${JSON.stringify(A)} userId=${JSON.stringify(U)}><Header/></ActionPermissionsProvider>;}
       createRoot(document.getElementById('root')).render(<BrowserRouter><QueryClientProvider client={client}><App/><Toaster/></QueryClientProvider></BrowserRouter>);`,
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
          {
            find: "@/hooks/useCompanyStaffUsers",
            replacement: join(directory, "staff.ts"),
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
            target: restUrl,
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
    page.on("response", async (response) => {
      if (
        response.url().includes("/rest/v1/") &&
        response.status() >= 400 &&
        process.env.EIC_AUTH_BROWSER_TRACE === "1"
      ) {
        const b = await response.json().catch(() => ({}));
        console.error(
          JSON.stringify({
            orders_browser_http: response.status(),
            path: new URL(response.url()).pathname,
            code: b.code,
            message: b.message,
          }),
        );
      }
    });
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
    await page.getByTestId("order-header-frame").waitFor();
    check(
      "inherited create stays enabled",
      await page
        .getByRole("button", { name: "Crea commessa", exact: true })
        .isEnabled(),
    );
    await page.getByRole("button", { name: "Modifica", exact: true }).click();
    const draft = page.getByRole("textbox");
    await draft.fill("Bozza conservata dopo cambio scheda");
    const node = await draft.elementHandle();
    await page.evaluate(async () => {
      window.dispatchEvent(new Event("blur"));
      window.dispatchEvent(new Event("focus"));
      await window.qaRefresh();
    });
    check(
      "focus retains draft and the same input node",
      (await draft.inputValue()) === "Bozza conservata dopo cambio scheda" &&
        (await node.evaluate((n) => n.isConnected)),
    );
    await page.getByRole("button", { name: "Salva", exact: true }).click();
    await page
      .getByRole("status")
      .filter({ hasText: "Nota salvata" })
      .waitFor();
    check(
      "official notes save reaches native PostgreSQL",
      (await db.query("SELECT internal_notes FROM orders WHERE id=$1", [O]))
        .rows[0].internal_notes === "Bozza conservata dopo cambio scheda",
    );
    await page.getByRole("combobox").click();
    await page
      .getByRole("option", { name: "Responsabile Sintetico", exact: true })
      .click();
    await page.waitForFunction(() =>
      document
        .querySelector('[role="combobox"]')
        ?.textContent?.includes("Responsabile Sintetico"),
    );
    await page.waitForFunction(
      () =>
        !document.querySelector('[role="combobox"]')?.hasAttribute("disabled"),
    );
    await page.waitForLoadState("networkidle");
    check(
      "official assignment saves through native row guard",
      (await db.query("SELECT assigned_to FROM orders WHERE id=$1", [O]))
        .rows[0].assigned_to === "10000000-0000-4000-8000-000000000001",
    );
    actions["can_view_orders.6"] = { decision: "deny", scope: "company" };
    await policy();
    await page.evaluate(() => window.qaRefresh());
    await page.waitForFunction(() =>
      document.querySelector('[role="combobox"]')?.hasAttribute("disabled"),
    );
    check(
      "assignment denial leaves notes editable",
      await page
        .getByRole("button", { name: "Modifica", exact: true })
        .isEnabled(),
    );
    actions["can_view_orders.2"] = { decision: "deny", scope: "company" };
    await policy();
    await page.evaluate(() => window.qaRefresh());
    await page.waitForFunction(
      () =>
        Array.from(document.querySelectorAll("button")).find(
          (b) => b.textContent === "Crea commessa",
        )?.disabled,
    );
    check(
      "creation denial leaves cancel available",
      await page
        .getByRole("button", { name: "Annulla", exact: true })
        .isEnabled(),
    );
    actions["can_view_orders.3"] = { decision: "deny", scope: "company" };
    await policy();
    await page.evaluate(() => window.qaRefresh());
    check(
      "direct browser REST cannot bypass saved denial",
      (await page.evaluate(() =>
        window.qaDirectWrite("Forbidden browser write"),
      )) === "42501",
    );
    check(
      "denied browser write leaves saved financial values",
      (
        await db.query(
          "SELECT internal_notes,total_amount FROM orders WHERE id=$1",
          [O],
        )
      ).rows[0].total_amount === "427000",
    );
    delete actions["can_view_orders.2"];
    delete actions["can_view_orders.3"];
    delete actions["can_view_orders.6"];
    await policy();
    await page.evaluate(() => window.qaRefresh());
    await page.waitForFunction(
      () =>
        !Array.from(document.querySelectorAll("button")).find(
          (b) => b.textContent === "Crea commessa",
        )?.disabled,
    );
    check(
      "return to inheritance restores the previous commands",
      await page.getByRole("combobox").isEnabled(),
    );
    await db.query(
      "UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id IN('can_view_orders.1','can_view_orders.2','can_view_orders.3','can_view_orders.4','can_view_orders.5','can_view_orders.6','can_delete_orders.1')",
    );
    actions["can_view_orders.3"] = { decision: "allow", scope: "company" };
    await db.query(
      "UPDATE staff_permissions SET can_edit_orders=false WHERE user_id=$1 AND company_id=$2",
      [U, A],
    );
    await db.query(
      "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
      [JSON.stringify({ version: 1, actions }), U, A],
    );
    await page.evaluate(() => window.qaRefresh());
    await page.waitForFunction(
      () => window.qaCoarseEdit === false && window.qaEditAllowed === true,
      undefined,
      { timeout: 5000 },
    );
    await page.getByRole("button", { name: "Modifica", exact: true }).click();
    stage("positive-editor-open");
    await page.getByRole("textbox").fill("Modifica indipendente dal browser");
    await page.getByRole("button", { name: "Salva", exact: true }).click();
    await page.getByRole("textbox").waitFor({ state: "hidden", timeout: 5000 });
    stage("positive-editor-saved");
    check(
      "independent header grant uses the verified native transaction",
      (await db.query("SELECT internal_notes FROM orders WHERE id=$1", [O]))
        .rows[0].internal_notes === "Modifica indipendente dal browser",
    );
    check(
      "independent save never promotes the coarse edit flag",
      (
        await db.query(
          "SELECT can_edit_orders FROM staff_permissions WHERE user_id=$1",
          [U],
        )
      ).rows[0].can_edit_orders === false,
    );
    await page
      .getByRole("button", { name: /Stato commessa:.*Cambia stato/ })
      .click();
    await page.getByRole("menuitem", { name: "In corso", exact: true }).click();
    await page
      .getByRole("button", {
        name: "Stato commessa: In corso. Cambia stato",
        exact: true,
      })
      .waitFor();
    check(
      "official workflow applies an independent status grant",
      (await db.query("SELECT current_status_id FROM orders WHERE id=$1", [O]))
        .rows[0].current_status_id === "ff230000-0000-4000-8000-000000000002",
    );
    check(
      "workflow retains native actor attribution",
      (
        await db.query(
          "SELECT changed_by FROM order_status_history WHERE order_id=$1",
          [O],
        )
      ).rows.at(-1)?.changed_by === U,
    );
    actions["can_view_orders.3"] = { decision: "deny", scope: "company" };
    actions["can_view_orders.4"] = { decision: "allow", scope: "company" };
    await db.query("UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
      [JSON.stringify({version:1,actions}),U,A]);
    await page.evaluate(()=>window.qaRefresh());
    await page.waitForFunction(()=>window.qaArchiveAllowed===true && window.qaEditAllowed===false);
    await page.getByRole("button",{name:/Stato commessa:.*Cambia stato/}).click();
    await page.getByRole("menuitem",{name:"Da avviare",exact:true}).click();
    await page.getByRole("button",{name:"Stato commessa: Da avviare. Cambia stato",exact:true}).waitFor();
    check("official workflow reopens with independent closure authority while notes stay read-only",
      (await db.query("SELECT current_status_id FROM orders WHERE id=$1",[O])).rows[0].current_status_id==="ff230000-0000-4000-8000-000000000001"
       && await page.getByText("Note in sola lettura",{exact:true}).isVisible());
    actions["can_view_orders.3"]={decision:"allow",scope:"company"};
    actions["can_view_orders.4"]={decision:"deny",scope:"company"};
    await db.query("UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
      [JSON.stringify({version:1,actions}),U,A]);
    await page.evaluate(()=>window.qaRefresh());
    await page.waitForFunction(()=>window.qaArchiveAllowed===false && window.qaEditAllowed===true);
    await page.getByRole("button",{name:/Stato commessa:.*Cambia stato/}).click();
    check("closure denial disables the final workflow destination without removing general editing",
      await page.getByRole("menuitem",{name:"In corso",exact:true}).isDisabled());
    await page.keyboard.press("Escape");
    delete actions["can_view_orders.4"];
    actions["can_view_orders.3"] = { decision: "deny", scope: "company" };
    actions["can_view_orders.5"] = { decision: "allow", scope: "company" };
    await db.query(
      "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
      [JSON.stringify({ version: 1, actions }), U, A],
    );
    await page.evaluate(() => window.qaRefresh());
    await page.waitForFunction(
      () => window.qaCustomerAllowed === true && window.qaEditAllowed === false,
    );
    await page
      .getByRole("button", { name: "Cliente: Modifica", exact: true })
      .click();
    await page
      .getByRole("dialog")
      .getByRole("combobox", { name: "Cliente", exact: true })
      .click();
    await page.getByRole("option", { name: /Cliente Sintetico/ }).click();
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Salva", exact: true })
      .click();
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    check(
      "official customer picker saves only the allowed job link while general editing remains denied",
      (await db.query("SELECT customer_id FROM orders WHERE id=$1", [O]))
        .rows[0].customer_id === "ff270000-0000-4000-8000-000000000001" &&
        (await page.evaluate(() => window.qaEditAllowed === false)),
    );
    delete actions["can_view_orders.5"];
    actions["can_view_orders.2"] = { decision: "allow", scope: "company" };
    await db.query(
      "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
      [JSON.stringify({ version: 1, actions }), U, A],
    );
    await page.evaluate(() => window.qaRefresh());
    await page.waitForFunction(
      () => window.qaCreateAllowed === true && window.qaEditAllowed === false,
    );
    await page
      .getByRole("button", { name: "Crea commessa", exact: true })
      .click();
    await page
      .getByRole("status")
      .filter({ hasText: "Commessa creata" })
      .waitFor();
    const createdId = (createdOrderId = await page.evaluate(
      () => window.qaCreatedOrder,
    ));
    const created = (
      await db.query(
        "SELECT company_id,created_by,sede_id,destination_warehouse_id,indirizzo_lavori,work_address FROM orders WHERE id=$1",
        [createdId],
      )
    ).rows[0];
    check(
      "official create button reaches one native transaction with initial references",
      created?.company_id === A &&
        created?.created_by === U &&
        created?.sede_id === "ff240000-0000-4000-8000-000000000001" &&
        created?.destination_warehouse_id ===
          "ff250000-0000-4000-8000-000000000001" &&
        created?.indirizzo_lavori === "Browser initial address" &&
        created?.work_address === "Browser initial address",
    );
    check(
      "creation grant leaves general editing disabled",
      (await page.evaluate(() => window.qaEditAllowed)) === false &&
        (
          await db.query(
            "SELECT can_edit_orders FROM staff_permissions WHERE user_id=$1 AND company_id=$2",
            [U, A],
          )
        ).rows[0].can_edit_orders === false,
    );
    actions["can_delete_orders.1"] = { decision: "allow", scope: "company" };
    await db.query(
      "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
      [JSON.stringify({ version: 1, actions }), U, A],
    );
    await page.evaluate(() => window.qaRefresh());
    await page.waitForFunction(() => window.qaTrashAllowed === true);
    await page.evaluate(() => window.qaTrashOrder());
    check(
      "independent trash command persists the actual actor",
      (
        await db.query(
          "SELECT deleted_at IS NOT NULL trashed,deleted_by FROM orders WHERE id=$1",
          [O],
        )
      ).rows[0].deleted_by === U,
    );
    await page
      .getByRole("button", { name: "Apri cestino", exact: true })
      .click();
    await page.getByRole("button", { name: "Ripristina", exact: true }).click();
    await page.getByText("Il cestino è vuoto.", { exact: true }).waitFor();
    check(
      "official trash dialog restores through the independent native command",
      (await db.query("SELECT deleted_at FROM orders WHERE id=$1", [O])).rows[0]
        .deleted_at === null,
    );
    check(
      "trash and restore never promote the deletion flag",
      (
        await db.query(
          "SELECT can_delete_orders FROM staff_permissions WHERE user_id=$1 AND company_id=$2",
          [U, A],
        )
      ).rows[0].can_delete_orders === false,
    );
    actions["can_view_orders.1"] = { decision: "allow", scope: "company" };
    await db.query(
      "UPDATE staff_permissions SET can_view_orders=false,can_view_order_amounts=false,can_view_costs=false,action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
      [JSON.stringify({ version: 1, actions }), U, A],
    );
    await page.evaluate(() => window.qaRefresh());
    await page.waitForFunction(() => window.qaReadAllowed === true);
    const positiveRead = await page.evaluate(() => window.qaReadOrder());
    check(
      "positive browser consultation retains native economic masking",
      !positiveRead.error &&
        positiveRead.data?.id === O &&
        positiveRead.data?.total_amount === null &&
        positiveRead.data?.financing_cost === null,
    );
    actions["can_view_orders.1"] = { decision: "deny", scope: "company" };
    let invalidPolicyRefused = false;
    try {
      await db.query(
        "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
        [JSON.stringify({ version: 1, actions }), U, A],
      );
    } catch (error) {
      if (error.code !== "22023") throw error;
      invalidPolicyRefused = true;
    }
    check("a new consultation denial cannot leave dependent positive commands unusable", invalidPolicyRefused);
    for (const id of ["can_view_orders.3", "can_view_orders.4", "can_view_orders.5", "can_view_orders.6", "can_delete_orders.1"])
      actions[id] = { decision: "deny", scope: "company" };
    await db.query(
      "UPDATE staff_permissions SET action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3",
      [JSON.stringify({ version: 1, actions }), U, A],
    );
    await page.evaluate(() => window.qaRefresh());
    await page.waitForFunction(() => window.qaReadAllowed === false);
    const deniedRead = await page.evaluate(() => window.qaReadOrder());
    check(
      "saved consultation denial blocks an actual browser REST read",
      !deniedRead.error && deniedRead.data === null,
    );
    check("no page exception", errors.length === 0);
    check("no external request", external.length === 0);
    if (process.env.EIC_AUTH_BROWSER_OUTPUT) {
      mkdirSync(process.env.EIC_AUTH_BROWSER_OUTPUT, { recursive: true });
      await page.screenshot({
        path: join(
          process.env.EIC_AUTH_BROWSER_OUTPUT,
          "commessa-controlli-browser.png",
        ),
        fullPage: true,
      });
    }
    return { checks: checks.length, names: checks, errors, external };
  } catch (error) {
    if (process.env.EIC_AUTH_BROWSER_TRACE === "1")
      console.error(
        JSON.stringify({
          orders_browser_failure: String(error),
          pending: [...pendingRequests],
        }),
      );
    throw error;
  } finally {
    stage("cleanup-start");
    await browser?.close();
    await vite?.close();
    if (rest && !rest.killed && rest.exitCode === null) {
      rest.kill("SIGTERM");
      await new Promise((resolve) => rest.once("exit", resolve));
    }
    if (originalPermissions)
      await db.query(
        "UPDATE staff_permissions SET can_view_orders=$1,can_edit_orders=$2,action_permissions=$3::jsonb,can_view_order_amounts=$6,can_view_costs=$7 WHERE user_id=$4 AND company_id=$5",
        [
          originalPermissions.can_view_orders,
          originalPermissions.can_edit_orders,
          originalPermissions.action_permissions === null
            ? null
            : JSON.stringify(originalPermissions.action_permissions),
          U,
          A,
          originalPermissions.can_view_order_amounts,
          originalPermissions.can_view_costs,
        ],
      );
    if (originalOrder)
      await db.query(
        "UPDATE orders SET internal_notes=$1,assigned_to=$2,version=$3,current_status_id=$5,deleted_at=$6,deleted_by=$7,customer_id=$8 WHERE id=$4",
        [
          originalOrder.internal_notes,
          originalOrder.assigned_to,
          originalOrder.version,
          O,
          originalOrder.current_status_id,
          originalOrder.deleted_at,
          originalOrder.deleted_by,
          originalOrder.customer_id,
        ],
      );
    if (createdOrderId) {
      await db.query("DELETE FROM order_status_history WHERE order_id=$1", [
        createdOrderId,
      ]);
      await db.query("DELETE FROM order_events WHERE order_id=$1", [
        createdOrderId,
      ]);
      await db.query("DELETE FROM orders WHERE id=$1 AND company_id=$2", [
        createdOrderId,
        A,
      ]);
    }
    await db.query("DELETE FROM order_status_history WHERE order_id=$1", [O]);
    await db.query("DELETE FROM order_events WHERE order_id=$1", [O]);
    for (const row of originalBindings)
      await db.query(
        "UPDATE private.authorization_actions SET binding_ready=$1,scope_options=$2 WHERE action_id=$3",
        [row.binding_ready, row.scope_options, row.action_id],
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
    port: databasePort,
    user: "postgres",
    database: "authorization_orders_fixture",
    connectionTimeoutMillis: 3000,
  });
  await client.connect();
  try {
    const result = {
      order_header_browser: await verifyOrderHeaderBrowser(client, root),
    };
    if (process.env.EIC_AUTH_BROWSER_OUTPUT)
      writeFileSync(
        join(
          process.env.EIC_AUTH_BROWSER_OUTPUT,
          "order-header-browser-result.json",
        ),
        JSON.stringify(result, null, 2) + "\n",
      );
    console.log(JSON.stringify(result));
  } finally {
    await client.end();
  }
}
