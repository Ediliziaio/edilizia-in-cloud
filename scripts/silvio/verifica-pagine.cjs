// node scripts/silvio/verifica-pagine.cjs [prefisso di percorso]
// Componenti reali isolati dai layout, con identità fittizie e archivi vuoti.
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
  const pagine = paths.map((p) =>
    p.mod
      ? "()=>import(" +
        JSON.stringify(p.mod[0]) +
        ").then(m=>m[" +
        JSON.stringify(p.mod[1]) +
        "])"
      : "null",
  );
  const entry = `
import {createRoot} from "react-dom/client";
import {MemoryRouter,Routes,Route} from "react-router-dom";
import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
import {BillingModeProvider} from "@/contexts/BillingModeContext";
import {TooltipProvider} from "@/components/ui/tooltip";
import {AssistenteVisivo} from "@/components/silvio/AssistenteVisivo";
const pagine=[${pagine.join(",")}];
const percorsi=${JSON.stringify(paths.map((p) => p.path))};
const n=Number(location.search.slice(1)), path=percorsi[n];
const url=path.replace(/:[a-z0-9_]+[?]?/gi,"11111111-1111-4111-8111-111111111111");
const q=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:Infinity}}});
q.setQueryData(["order-statuses","az","creazione"],[{id:"s1",name:"Contratto Firmato",color:"#174069",position:1,is_default:true}]);
window.ruoloDemo=({admin:"super_admin",cliente:"customer",partner:"referrer",produttore:"produttore_admin",campo:"employee",dipendente:"employee"})[path.split("/")[1]]??"company_admin";
pagine[n]().then(Page=>{
if(!Page)throw Error("Pagina non esportata");
createRoot(document.getElementById("root")).render(<MemoryRouter initialEntries={[url]}><QueryClientProvider client={q}><TooltipProvider>
<BillingModeProvider><main className="p-4"><Routes><Route path={path+"/*"} element={<Page {... (path.startsWith("/azienda/render/") ? {moduleId:path.split("/")[3]} : {})}/>}/></Routes></main><AssistenteVisivo pagina={url} disponibile/>
</BillingModeProvider></TooltipProvider></QueryClientProvider></MemoryRouter>)});
`;
  const mock = {
    client: `
  const catena = () => {
    const q: Record<string, unknown> = {};
    const p = new Proxy(q, { get: (_, k) => {
      if (k === "then") return (f: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null, count: 0 }).then(f);
      if (k === "maybeSingle" || k === "single") return () => Promise.resolve({ data: null, error: null });
      return () => p;
    } });
    return p;
  };
  // Risposte vuote con la forma prevista dalle schermate. Nessun dato aziendale.
  const elenchi = new Set(["agenzia_schede","agenzia_report_elenco","agenzia_campagne_clienti","materiali_riconciliazione_azienda"]);
  const vuoto = nome => nome === "agenzia_lead"
    ? {totale:0,per_stato:{},per_azienda:[],senza_permesso:[],righe:[]}
    : elenchi.has(nome) ? [] : null;
  export const supabase = { from: catena, rpc: async nome => ({ data: vuoto(nome), error: null }), channel: () => ({ on() { return this; }, subscribe() { return this; } }), removeChannel: (): void => {},
    auth: { getSession: async () => ({ data: { session: null as null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    functions: { invoke: async (nome,opzioni) => ({ data: nome === "gdpr-compliance" && ["get_consents","get_requests"].includes(opzioni?.body?.action) ? [] : null, error: null }) }, storage: { from: () => ({}) } };`,
    AuthContext:
      'export const getCachedTokens=()=>null;export const useAuth=()=>({role:window.ruoloDemo,user:{id:"u",email:"demo@example.invalid"},profile:{id:"u",first_name:"Mario",last_name:"Rossi",email:"demo@example.invalid"},effectiveCompany:{id:"az",name:"Demo"}});',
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
    const error = (e) => (fail = String(e.message).slice(0, 135));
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
            document.querySelector("main")?.innerText.length > 3,
          null,
          { timeout: 2300 },
        )
        .catch(() => {});
      await p.waitForTimeout(120);
      const test = await p.evaluate(async () => {
        const r = { steps: 0, types: [] },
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
        )
          return { ...r, why: "contenuto indisponibile" };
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
      p.mod && (!process.argv[2] || p.path.startsWith(process.argv[2]))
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
          if (r.why === "timeout" || p.isClosed()) {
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
