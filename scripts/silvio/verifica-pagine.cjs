// node scripts/silvio/verifica-pagine.cjs [prefisso di percorso]
// Componenti reali isolati dai layout, con identità e schede dimostrative.
// TOUR_LIST indica un file JSON con i percorsi da ripassare. TOUR_SCREEN
// contiene gli indici in paths.json di cui salvare ogni passaggio, separati da virgola.
// Verifica navigazione e geometria, senza azionare comandi del gestionale.
const fs = require("fs"),
  req = require,
  { chromium } = req("playwright"),
  http = require("http");
const dir =
  fs.mkdtempSync(require("path").join(require("os").tmpdir(), "eic-pagine-")) +
  "/";
console.log(dir);
async function run() {
  const scan = req("esbuild").buildSync({
    entryPoints: ["scripts/silvio/pagine-tour.ts"],
    bundle: true,
    platform: "node",
    external: ["typescript"],
    format: "cjs",
    write: false,
  }).outputFiles[0].text;
  fs.writeFileSync(
    dir + "scan.cjs",
    "const requireTS = require(" +
      JSON.stringify(require.resolve("typescript")) +
      ");\n" +
      scan.replace('require("typescript")', "requireTS"),
  );
  const paths = require(dir + "scan.cjs").default;
  fs.writeFileSync(dir + "paths.json", JSON.stringify(paths));
  console.log(paths.length, paths.filter((p) => p.mod).length);
  if (process.env.TOUR_CSS)
    fs.copyFileSync(process.env.TOUR_CSS, dir + "style.css");
  else
    require("child_process").execFileSync("node_modules/.bin/tailwindcss", [
      "-i",
      "src/index.css",
      "-o",
      dir + "style.css",
      "--minify",
    ]);
  const filtro =
    process.env.TOUR_LIST &&
    new Set(JSON.parse(fs.readFileSync(process.env.TOUR_LIST, "utf8")));
  const inclusa = (p) =>
    (!filtro || filtro.has(p.path)) &&
    (!process.argv[2] || p.path.startsWith(process.argv[2]));
  // Segui i rimandi interni con il router reale. Non montare una destinazione
  // se il componente di origine non ha effettivamente cambiato indirizzo.
  const destinazioni = {
    "/admin/menu": "/admin",
    "/azienda/cruscotto": "/azienda/cruscotto/aziendale",
    "/azienda/marketing/fotovoltaico/:id":
      "/azienda/marketing/fotovoltaico/:id/modifica",
    "/azienda/documenti/nuovo": "/azienda/documenti/:id",
    "/campo/lavoro/:orderId/rapportino-vocale":
      "/campo/lavoro/:orderId/rapportino",
    "/commercialista/aziende/:companyId": "/azienda/controllo-gestione",
    "/admin/marketing/preventivi/:id": "/admin/marketing/preventivi",
    "/campo/chat/:channelId": "/campo/chat",
    "/commercialista/aziende": "/commercialista/clienti",
    "/azienda/documenti/registro-iva": "/azienda/documenti",
    "/azienda/archivio-sostitutivo": "/azienda/documenti",
    "/azienda/contabilita-fiscale": "/azienda/documenti",
    "/azienda/ritenute-garanzia": "/azienda/documenti",
  };
  const necessari = new Set(
    paths.filter(inclusa).map((p) => destinazioni[p.path]),
  );
  const pagine = paths.map((p) =>
    p.mod && (inclusa(p) || necessari.has(p.path))
      ? "()=>import(" +
        JSON.stringify(p.mod[0]) +
        ").then(m=>m[" +
        JSON.stringify(p.mod[1]) +
        "])"
      : "null",
  );
  const entry = `
import { DEMO_COMPANY_ID, DEMO_USER_EMAIL } from "@/lib/ai/models.config";
import { DEMO_COMPANY_2_ID } from "@/lib/constants/demoCompany";
import {createRoot} from "react-dom/client";
import {lazy,Suspense} from "react";
import {MemoryRouter,Routes,Route,useLocation} from "react-router-dom";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {BillingModeProvider} from "@/contexts/BillingModeContext";
import {TooltipProvider} from "@/components/ui/tooltip";
import {AssistenteVisivo} from "@/components/silvio/AssistenteVisivo";
const pagine=[${pagine.join(",")}];
const percorsi=${JSON.stringify(paths.map((p) => p.path))};
const n=Number(location.search.slice(1)), path=percorsi[n];
const radice=${JSON.stringify(paths.map((p) => p.base ?? p.path))}[n];
const url=path.replace(/:[a-z0-9_]+[?]?/gi,"11111111-1111-4111-8111-111111111111");
const q=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity}}});
q.setQueryData(["order-statuses","az","creazione"],[{id:"s1",name:"Contratto Firmato",color:"#174069",position:1,is_default:true}]);
const arrivo=${JSON.stringify(destinazioni)}[path];
const Destinazione=arrivo && lazy(async()=>({default:await pagine[percorsi.indexOf(arrivo)]()}));
function Guida(){
 const posizione=useLocation();
 window.arrivoDemo=posizione.pathname;
 return <AssistenteVisivo pagina={posizione.pathname} ricerca={posizione.search} disponibile/>;
}
window.moduliDemo=arrivo==="/azienda/documenti"?["documenti","ritenute_garanzia","archivio_sostitutivo","contabilita_fiscale"]:path==="/azienda/ordini/nuovo-lavoro-appaltatore"?["appaltatore_module"]:path.includes("sopralluoghi")?["surveys_module"]:[];
window.committenteDemo=path.startsWith("/azienda/committenti/");
window.schedaDemo=path.includes("/:") || path==="/azienda/documenti/nuovo";
window.aziendaDemo=path.startsWith("/azienda/gare") || path==="/azienda/impostazioni/silvio-commesse" ? DEMO_COMPANY_2_ID : "az";
if (path==="/azienda/impostazioni/ai-test-lab") {
  window.aziendaDemo=DEMO_COMPANY_ID;
  window.emailDemo=DEMO_USER_EMAIL;
}
window.ruoloDemo=({admin:"super_admin",cliente:"customer",partner:"referrer",produttore:"produttore_admin",campo:"employee",dipendente:"employee"})[path.split("/")[1]]??"company_admin";
pagine[n]().then(Page=>{
if(!Page)throw Error("Pagina non esportata");
createRoot(document.getElementById("root")).render(<MemoryRouter initialEntries={[url]}><QueryClientProvider client={q}><TooltipProvider>
<BillingModeProvider><main className="p-4"><Routes><Route path={radice+"/*"} element={<Page {... (path.startsWith("/azienda/render/") ? {moduleId:path.split("/")[3]} : {})}/>}/>
{arrivo && <Route path={arrivo} element={<Suspense fallback={null}><Destinazione/></Suspense>}/>}
</Routes></main><Guida/>
</BillingModeProvider></TooltipProvider></QueryClientProvider></MemoryRouter>)});
`;
  const mock = {
    client: `
  // Schede dimostrative solo per le letture puntuali. Non simulare le autorizzazioni del server.
  const schede = ${JSON.stringify(require("./schede-demo.cjs"))};
  const scheda = (tabella) => {
    const id = "11111111-1111-4111-8111-111111111111";
    const base = {id,company_id:window.aziendaDemo,created_at:"2026-12-01T10:00:00Z",updated_at:"2026-12-01T10:00:00Z"};
    if (!window.schedaDemo && !["referrers","gare_companies","companies","company_branding"].includes(tabella)) return null;
    if (tabella==="profiles" && window.committenteDemo) return {...base,...schede.profiles,customer_type:"appaltatore"};
    if (Object.hasOwn(schede,tabella)) return {...base,...schede[tabella]};
    if (tabella==="referrers") return {...base,user_id:"u",name:"Partner demo",has_accepted_terms:true,referral_code:"DEMO",status:"active",total_clicks:0,total_conversions:0};
    if (tabella==="gare_companies") return {id:window.aziendaDemo,name:"Demo",profile:{}};
    if (tabella.startsWith("render_") && tabella.endsWith("_sessions")) {
      return {...base,status:"pending",stato:"pending",config:{},configurazione:{},title:"Bozza dimostrativa",result_urls:[]};
    }
    if (["bgn","clm","ele","idr","pav","pis","rst","tet"].some(sigla=>tabella===sigla+"_progetti")) {
      return {...base,stato:"bozza",titolo:"Progetto dimostrativo",nome:"Progetto dimostrativo",dati:{},configurazione:{}};
    }
    return null;
  };
  const catena = (tabella) => {
    const q: Record<string, unknown> = {};
    const p = new Proxy(q, { get: (_, k) => {
      if (k === "then") return (f: (v: unknown) => unknown) => Promise.resolve({ data: tabella==="accountant_firms" ? [{id:"studio",name:"Studio demo",owner_user_id:"u",status:"active"}] : [], error: null, count: 0 }).then(f);
      if (k === "maybeSingle" || k === "single") return () => Promise.resolve({ data: scheda(tabella), error: null });
      return () => p;
    } });
    return p;
  };
  // Risposte vuote con la forma prevista dalle schermate. Nessun dato aziendale.
  const elenchi = new Set(["cruscotto_rate_da_incassare","cruscotto_rate_pagate_senza_data","magazzino_righe_da_abbinare","wh_get_lotti_in_scadenza","campo_miei_interventi","programmazione_miei_cantieri","operazioni_eccezioni_elenco","agenzia_schede","agenzia_report_elenco","agenzia_campagne_clienti","materiali_riconciliazione_azienda"]);
  const cliente = "11111111-1111-4111-8111-111111111111";
  const incarico = {id:cliente,order_id:cliente,is_capocantiere:false,sources:[{kind:"direct",id:"demo"}],
    order:{id:cliente,company_id:window.aziendaDemo,order_code:"DEMO-01",description:"Manutenzione ufficio",
      deleted_at:null,status:null,indirizzo_lavori:null,work_start_date:null,work_end_date:null,
      work_start_time:null,work_end_time:null,work_address:null,percentuale_avanzamento:0,work_lat:null,work_lng:null}};
  const vuoto = nome => nome==="documento_crea" ? {id:cliente,riutilizzata:false} : nome==="cliente_rate_con_verifica" ? {rate:[],piani:[]}
    : nome==="programmazione_modalita" ? {disponibile:true,ai:false,attiva:true,origine:"manuale",vista:"lavagna",versione:1,admin:true}
    : nome==="servizi_v2" ? {schede:[],partner:[],richieste:[],preferiti:[],categorie:[],aziende:[],piani:[],revisione:1}
    : nome==="admin_consumi_riepilogo" ? {dal:"2026-12-01",al:"2026-12-30",giorni:30,righe:[],interni:{richieste:0,errori:0,costo:0,costo_prima:0,ultima:null},crediti:[],posta:[]}
    : nome==="arrivo_elenco"
    ? {ordine:{id:cliente,numero:"ODA-01",stato:"inviato",order_id:cliente,fornitore:"Fornitore demo",commessa:"DEMO-01"},puo_riordinare:false,articoli_normali:0,posizioni:[],righe_bolla:[]}
    : nome==="pedaggi_elenco" ? {movimenti:[],prove:[],commesse:{},caricamenti:[],mezzi:[]} : nome==="authorization_field_sites"
    ? {actor:"u",company:window.aziendaDemo,mode:"assigned",rows:window.schedaDemo?[incarico]:[],next:null}
    : nome==="studio_elenco_clienti" ? [{company_id:cliente}] :
    nome==="studio_elenca_deleghe" ? [{company_id:cliente,company:{name:"Impresa demo"},status:"active"}] :
    nome.startsWith("studio_") ? [] : nome==="gare_pilot_role" ? "editor" : nome==="silvio_autonomia_leggi" ? {azioni:[],festivita:[]} : nome === "resolve_company_features"
    ? ["controllo_gestione_v1","listini_serramenti_avanzati",...(window.moduliDemo??[])].map(feature_key=>({feature_key,is_enabled:true,access_level:"enabled"}))
    : nome === "agenzia_lead"
    ? {totale:0,per_stato:{},per_azienda:[],senza_permesso:[],righe:[]}
    : elenchi.has(nome) ? [] : null;
  export const supabase = { from: catena, rpc: nome => {
    const risposta = Promise.resolve({ data: vuoto(nome), error: null });
    return Object.assign(risposta, { abortSignal: () => risposta });
  }, channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel: (): void => {},
    auth: { getSession: async () => ({ data: { session: null as null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    functions: { invoke: async (nome,opzioni) => ({ data: nome==="check-api-health" ? {googlemaps:false,email_marketing:false} : nome === "gdpr-compliance" && ["get_consents","get_requests"].includes(opzioni?.body?.action) ? [] : null, error: null }) }, storage: { from: () => ({}) } };`,
    AuthContext:
      'export const getCachedTokens=()=>null;export const useAuth=()=>({role:window.ruoloDemo,userRoles:[window.ruoloDemo],user:{id:"u",email:window.emailDemo??"demo@example.invalid"},profile:{id:"u",company_id:window.aziendaDemo,first_name:"Mario",last_name:"Rossi",email:"demo@example.invalid"},effectiveCompany:{id:window.aziendaDemo,name:"Demo"}});',
    useCompanyCustomers:
      'export const companyCustomersKeys={};const data=[{id:"cl1",full_name:"Franco Neri",first_name:"Franco",last_name:"Neri",email:null}];export const useCompanyCustomers=()=>({data,isFetched:true});',
  };
  await req("esbuild").build({
    stdin: { resolveDir: process.cwd(), loader: "tsx", contents: entry },
    bundle: true,
    jsx: "automatic",
    outdir: dir + "app",
    external: ["/fonts/*"],
    nodePaths:
      process.env.NODE_PATH?.split(require("path").delimiter).map((p) =>
        require("path").resolve(p),
      ) ?? [],
    alias: { react: require("path").resolve("node_modules/react") },
    format: "esm",
    splitting: true,
    logLevel: "error",
    entryNames: "app",
    define: {
      "process.env.NODE_ENV": '"production"',
      "import.meta.env":
        '{"DEV":false,"PROD":true,"VITE_SUPABASE_URL":"https://demo.invalid"}',
    },
    loader: {
      ".woff": "empty",
      ".gif": "empty",
      ".ttf": "empty",
      ".pdf": "empty",
      ".woff2": "empty",
      ".png": "empty",
      ".svg": "empty",
      ".webp": "empty",
      ".jpg": "empty",
    },
    plugins: [
      {
        name: "isolato",
        setup(b) {
          mock.AuthContext +=
            ";export const AuthContext=require('react').createContext(useAuth()),useAuthUser=useAuth,useAuthCompany=useAuth,useAuthSelector=fn=>fn(useAuth());";
          b.onResolve({ filter: /\?url$/ }, () => ({
            namespace: "mock",
            path: "url",
          }));
          mock.url = 'export default "/static.pdf"';
          b.onResolve({ filter: /\?dizionario$/ }, () => ({
            namespace: "mock",
            path: "diz",
          }));
          mock.diz = "export default {}";
          b.onResolve(
            {
              filter:
                /\/(integrations\/supabase\/client|contexts\/AuthContext|hooks\/useCompanyCustomers)$/,
            },
            (a) => ({ namespace: "mock", path: a.path.split("/").pop() }),
          );
          b.onLoad({ filter: /.*/, namespace: "mock" }, (a) => ({
            contents: mock[a.path],
            loader: "tsx",
            resolveDir: process.cwd(),
          }));
        },
      },
    ],
  });
  const file = dir + "esiti.jsonl",
    log = (r) => fs.appendFileSync(file, JSON.stringify(r) + "\n");
  const server = http.createServer((request, res) => {
    const path = request.url.split("?")[0];
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; connect-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-src 'none'; form-action 'none'; worker-src 'none'",
    );
    if (path === "/") {
      res.setHeader("Content-Type", "text/html");
      return res.end(
        '<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/app.css"><div id="root"></div><script type=module src="/app.js"></script>',
      );
    }
    const f =
      path === "/style.css"
        ? dir + "style.css"
        : path === "/silvio-tondo.webp"
          ? "public/silvio-tondo.webp"
          : /^\/[\w.-]+\.(js|css)$/.test(path)
            ? dir + "app" + path
            : null;
    if (!f || !fs.existsSync(f)) {
      res.writeHead(404);
      return res.end();
    }
    res.setHeader(
      "content-type",
      f.endsWith("js")
        ? "text/javascript"
        : f.endsWith(".css")
          ? "text/css"
          : "image/webp",
    );
    res.setHeader("Cache-Control", "public,max-age=3600");
    fs.createReadStream(f).pipe(res);
  });
  async function check(p, n, w) {
    const result = { n, w, path: paths[n].path, steps: 0 };
    let fail;
    const error = (e) => (fail = String(e.stack || e.message).slice(0, 420));
    p.on("pageerror", error);
    try {
      await p.goto("http://127.0.0.1:" + server.address().port + "/?" + n, {
        waitUntil: "domcontentloaded",
        timeout: 14000,
      });
      await p
        .waitForFunction(
          () =>
            document.querySelector("[data-silvio-avvio]") &&
            document.querySelector("main")?.innerText.length > 3 &&
            !/^(caricamento|carico|verifico |apertura )/i.test(
              document.querySelector("main").innerText.trim(),
            ) &&
            !document.querySelector("main .animate-spin"),
          null,
          { timeout: 2300 },
        )
        .catch(() => {});
      if (destinazioni[paths[n].path]) {
        await p
          .waitForFunction(
            () =>
              window.arrivoDemo &&
              document.querySelector("main")?.innerText.trim().length > 5 &&
              !/^(apertura|caricamento|carico|verifica accesso|verifico)/i.test(
                document.querySelector("main").innerText.trim(),
              ),
            null,
            { timeout: 3500 },
          )
          .catch(() => {});
      }
      await p.waitForTimeout(destinazioni[paths[n].path] ? 900 : 120);
      const scatti = process.env.TOUR_SCREEN?.split(",").includes(String(n));
      if (scatti)
        await p.exposeFunction("salvaPasso", async (i) => {
          await p.screenshot({
            path: dir + n + "-" + w + "-" + i + ".png",
            timeout: 6000,
          });
        });
      const test = await p.evaluate(async () => {
        const r = { steps: 0, types: [], destinazione: window.arrivoDemo },
          main = document.querySelector("main"),
          btn = document.querySelector("[data-silvio-avvio]");
        const attesa = () =>
          new Promise((res) =>
            requestAnimationFrame(() => requestAnimationFrame(res)),
          );
        if (!main || !btn) return { ...r, why: "non montata" };
        const text = main.innerText.trim();
        if (
          !text ||
          /errore (?:di |nel )?caricamento|impossibile caricare|non è attiv|non è abilit|non hai (?:accesso|i permessi)/i.test(
            text,
          ) ||
          /non c[’']è più|non (?:sono riuscito|riesco|si è caric|trovat|disponibil)|accesso (?:negato|riservato)|^Da computer|^Si imposta da computer|^Apro il contratto|^Modulo .+ non/i.test(
            text.slice(0, 140),
          ) ||
          /^(404|verifico |.{0,42}non trova[toaie]+\b|.{0,30}non (?:è |sono )?disponibil|.{0,30}non esiste|accesso limitato|permess[oi] insufficient)/i.test(
            text,
          ) ||
          /^(caricamento|carico|errore|accesso negato|non hai|nessun permesso|impossibile|pagina non trovata|si è verificato|non autorizzato)/i.test(
            text,
          )
        ) {
          // Esamina anche gli stati parziali, senza contarli come pagina funzionante.
          r.motivo = text.slice(0, 120);
          if (
            !text ||
            /^(caricamento|carico|verifico |apro il contratto)/i.test(text)
          )
            return { ...r, why: "contenuto indisponibile" };
        }
        const hit = (el) => {
          const b = el.getBoundingClientRect();
          return el.contains(
            document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2),
          );
        };
        if (!hit(btn)) return { ...r, why: "avvio coperto" };
        btn.click();
        await attesa();
        const tour = Array.from(
          document.querySelectorAll("[data-silvio-ui] button"),
        ).find((e) => e.innerText.startsWith("Esplora la pagina"));
        if (!tour) return { ...r, why: "nessun tour" };
        if (!hit(tour)) return { ...r, why: "scelta coperta" };
        tour.click();
        await attesa();
        for (let i = 1; i <= 18; i++) {
          if (!document.querySelector("[data-silvio-luce]"))
            await new Promise((r) => setTimeout(r, 350));
          const card = document.querySelector("aside[data-silvio-ui]"),
            light = document.querySelector("[data-silvio-luce]");
          if (!card || !light) return { ...r, why: "manca evidenza " + i };
          if (i === 1 && r.motivo !== undefined)
            r.istruzione = card.querySelector('[role=status]')?.innerText;
          const a = card.getBoundingClientRect(),
            b = light.getBoundingClientRect();
          if (
            b.right <= 0 ||
            b.left >= innerWidth ||
            b.bottom < 0 ||
            b.top >= innerHeight ||
            a.bottom > innerHeight + 2 ||
            a.top < -2 ||
            a.right > innerWidth + 2 ||
            a.left < -2
          )
            return { ...r, why: "fuori schermo " + i };
          if (
            Math.min(b.right, a.right) - Math.max(b.left, a.left) > 6 &&
            Math.min(b.bottom, a.bottom) - Math.max(b.top, a.top) > 6
          )
            return { ...r, why: "sovrapposizione " + i };
          const target = document.elementFromPoint(
            (Math.min(innerWidth, b.right) + Math.max(0, b.left)) / 2,
            (Math.min(innerHeight, b.bottom) + Math.max(0, b.top)) / 2,
          );
          r.types.push(target?.tagName);
          const go = Array.from(card.querySelectorAll("button")).find((el) =>
            ["Avanti", "Fine"].includes(el.innerText.trim()),
          );
          if (!go) return { ...r, why: "manca comando" };
          const end = go.innerText.trim() === "Fine";
          go.scrollIntoView({ block: "nearest" });
          const pos = go.getBoundingClientRect();
          if (
            !go.contains(
              document.elementFromPoint(
                pos.x + pos.width / 2,
                pos.y + pos.height / 2,
              ),
            )
          )
            return { ...r, why: "comando coperto " + i };
          if (window.salvaPasso) await window.salvaPasso(i);
          go.click();
          r.steps++;
          await attesa();
          if (end)
            return {
              ...r,
              why: document.querySelector("[data-silvio-luce]")
                ? "non chiuso"
                : null,
            };
        }
        return { ...r, why: "troppi passi" };
      });
      Object.assign(result, test);
      if (test.motivo !== undefined) {
        result.esitoParziale = test.why;
        result.why = "contenuto indisponibile";
      }
      if (fail) {
        result.error = fail;
        result.why ||= "errore pagina";
      }
    } catch (e) {
      result.why = e.message.slice(0, 65);
      result.error = fail;
    } finally {
      p.off("pageerror", error);
    }
    return result;
  }
  const browser = await chromium.launch({
    args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"],
  });
  try {
    await new Promise((r) => server.listen(0, "127.0.0.1", r));

    const work = paths.flatMap((p, n) =>
      p.mod && inclusa(p)
        ? [
            [n, 1240],
            [n, 390],
          ]
        : [],
    );
    if (!work.length) throw Error("Nessuna pagina per il prefisso richiesto");
    let count = 0;
    const ctx = await browser.newContext({
      serviceWorkers: "block",
      reducedMotion: "reduce",
    });
    // Il CSP blocca i servizi esterni e il browser esclude le destinazioni non locali.
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        let p;
        while (work.length) {
          const [n, w] = work.shift();
          if (!p) {
            p = await ctx.newPage();
            p.on("dialog", (d) => d.dismiss());
          }
          await p.setViewportSize({ width: w, height: w === 390 ? 844 : 930 });
          const r = await Promise.race([
            check(p, n, w),
            new Promise((res) =>
              setTimeout(
                () =>
                  res({ n, w, path: paths[n].path, why: "timeout", steps: 0 }),
                18000,
              ).unref(),
            ),
          ]);
          log(r);
          if (
            r.why === "timeout" ||
            p.isClosed() ||
            process.env.TOUR_SCREEN?.split(",").includes(String(n))
          ) {
            await p.close().catch(() => {});
            p = null;
          }
          if (++count % 50 === 0) console.log(count);
        }
      }),
    );
  } finally {
    await browser.close();
    server.close();
  }

  const rows = fs
    .readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  console.log(
    "Prove",
    rows.length,
    "più passi",
    rows.filter((r) => !r.why && r.steps > 1).length,
    "un passo",
    rows.filter((r) => !r.why && r.steps === 1).length,
  );
  if (rows.some((r) => r.why)) process.exitCode = 1;
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
