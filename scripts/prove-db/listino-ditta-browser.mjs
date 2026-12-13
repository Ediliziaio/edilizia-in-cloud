// Avvio esclusivamente da listino-ditta-isolato.sh. Adattatore locale al posto di Auth/PostgREST.
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { globSync } from "node:fs";

const socket = process.argv[2];
assert.match(socket, /^\/tmp\/eic-listini\.[a-zA-Z0-9]+$/);
const sql = (query, values = []) => execFileSync("psql", [
  "-XqAt", "-h", socket, "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1",
  ...values.flatMap((v, i) => ["-v", "x" + i + "=" + v]),
], { input: "set role authenticated; " + query, encoding: "utf8" }).trim();

const adapters = {
  "@/integrations/supabase/client": `
    export const supabase = {
      from(table) {
        const q = { select:()=>q, eq:()=>q, order:()=>q, range:()=>q,
          then:(ok,fail)=>window.leggi(table).then(data=>ok({data}),fail) };
        return q;
      },
      rpc: (name,args)=>window.salva(name,args).then(data=>({data})),
    };`,
  "@/hooks/usePermissions": "export const usePermissions=()=>({canViewCosts:true,canEditSettingsPricing:true});",
  "@/contexts/AuthContext": "export const useAuth=()=>({user:{id:'locale'}});",
  "@/lib/campo/lingua/LinguaCampo": "export const intlCampo=()=> 'it-IT';export const useT=()=> (s,p)=>s.replace(/[{](\\w+)[}]/g,(_,k)=>p[k]);",
  "@/lib/computo/leggiVoci": "export const leggiVociDaFile=()=>{throw Error('PDF non previsto')};",
  "@/lib/computo/estrazioneServer": "export const estraiSulServer=()=>{throw Error('PDF non previsto')};",
};
const js = await build({
  stdin: { contents: `
    import {createRoot} from "react-dom/client";
    import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
    import {ListinoDitta} from "./src/components/subappaltatori/ListinoDitta";
    createRoot(document.querySelector("main")).render(<QueryClientProvider client={new QueryClient()}>
      <ListinoDitta companyId="00000000-0000-0000-0000-000000000001" anagraficaId="00000000-0000-0000-0000-000000000002" nomeDitta="Beta"/>
    </QueryClientProvider>);`, loader: "tsx", resolveDir: process.cwd() },
  alias: { "@": process.cwd() + "/src" }, bundle: true, write: false, jsx: "automatic",
  loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' },
  plugins: [{ name: "locale", setup(b) {
    b.onResolve({filter: /^@\//}, a => adapters[a.path] ? { path:a.path, namespace:"locale" } : undefined);
    b.onLoad({filter: /.*/, namespace:"locale"}, a => ({ contents:adapters[a.path] }));
  }}],
});
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport:{width:375,height:812} });
  page.setDefaultTimeout(8000);
  page.on("pageerror", e => console.error(e.message));
  await page.route("**/*", route => route.fulfill({ contentType:"text/html", body:'<meta name="viewport" content="width=device-width"><main></main>' }));
  await page.goto("http://localhost/");
  await page.exposeFunction("leggi", table => {
    assert.ok(["tariffe_aziendali","tariffa_costi_varianti","external_teams"].includes(table));
    return JSON.parse(sql(`select coalesce(json_agg(t),'[]') from ${table} t;`));
  });
  await page.exposeFunction("salva", (name, args) => {
    assert.equal(name,"listino_ditta_salva");
    return JSON.parse(sql("select listino_ditta_salva(:'x0',:'x1',:'x2');",
      [args.p_subappaltatore,args.p_valido_dal,JSON.stringify(args.p_righe)]));
  });
  const css = globSync("dist/assets*/index-*.css")[0];
  if (css) await page.addStyleTag({path:css});
  await page.addScriptTag({ content:js.outputFiles[0].text });
  const click = name => page.getByRole("button",{name,exact:true}).click();
  await click("Voce sua");
  await page.getByLabel("Nome",{exact:true}).fill("Demolizione");
  await page.getByRole("dialog").getByRole("combobox").click();
  await page.getByRole("option", {name:"giornata",exact:true}).click();
  await page.getByLabel("Prezzo della ditta",{exact:true}).fill("12,50");
  await click("Aggiungi");
  const campo = page.getByLabel("Prezzo di Beta per Demolizione");
  await campo.waitFor();
  assert.equal(sql("select unita_fatturazione from tariffe_aziendali where nome='Demolizione';"),"gg");
  assert.equal(await campo.inputValue(),"12,50");
  await campo.fill("15,25");
  await click("Salva il listino");
  await page.getByRole("button",{name:"Salva il listino"}).waitFor({state:"detached"});
  assert.equal(sql("select costo from tariffa_costi_varianti v join tariffe_aziendali t on t.id=v.tariffa_id where t.nome='Demolizione';"),"15.25");
  await click("Carica listino");
  await page.getByLabel("File del listino").setInputFiles({name:"prezzi.csv",mimeType:"text/csv",buffer:Buffer.from("Descrizione;Unità;Prezzo\nTinteggiatura;mq;8,50")});
  await click("Carica 1 prezzo");
  await page.getByLabel("Prezzo di Beta per Tinteggiatura").waitFor();
  assert.equal(sql("select costo from tariffa_costi_varianti v join tariffe_aziendali t on t.id=v.tariffa_id where t.nome='Tinteggiatura';"),"8.5");
  console.log("OK Chromium 375, creazione, modifica e CSV con PostgreSQL",css);
} finally { await browser.close(); }
