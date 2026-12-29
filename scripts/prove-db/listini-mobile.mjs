import { build } from "esbuild";

import assert from "node:assert/strict";
import { chromium } from "playwright";
import { globSync } from "node:fs";

export async function verificaMobile({
  socketSql: sql,
  request,
  companyId,
  anagraficaId,
  leggiPrezzo,
}) {
  const adapters = {
    // L’editor completo usa il router e i provider delle impostazioni, testati nella suite React.
    "@/pages/azienda/settings/SettingsTariffe": "export const ModificaVoceDitta=()=>null;",
    "@/integrations/supabase/client": request
      ? `
    import {createClient} from '@supabase/supabase-js';
    export const supabase=createClient("http://localhost","locale",{auth:{persistSession:false,autoRefreshToken:false}});`
      : `
    export const supabase = {
      from(table) {
        const q = { select:()=>q, eq:()=>q, order:()=>q, range:()=>q,
          then:(ok,fail)=>window.leggi(table).then(data=>ok({data}),fail) };
        return q;
      },
      rpc: (name,args)=>window.salva(name,args).then(data=>({data})),
    };`,
    "@/hooks/usePermissions":
      "export const usePermissions=()=>({canViewCosts:true,canViewMargins:true,canEditSettingsPricing:true});",
    "@/contexts/AuthContext":
      "export const useAuth=()=>({user:{id:'locale'}});",
    "@/lib/campo/lingua/LinguaCampo":
      "export const intlCampo=()=> 'it-IT';export const useT=()=> (s,p)=>s.replace(/[{](\\w+)[}]/g,(_,k)=>p[k]);",
    "@/lib/computo/leggiVoci":
      "export const leggiVociDaFile=()=>{throw Error('PDF non previsto')};",
    "@/lib/computo/estrazioneServer":
      "export const estraiSulServer=()=>{throw Error('PDF non previsto')};",
  };
  const js = await build({
    stdin: {
      contents: `
    import {createRoot} from "react-dom/client";
    import {QueryClient,QueryClientProvider} from "@tanstack/react-query";
    import {ListinoDitta} from "./src/components/subappaltatori/ListinoDitta";
    createRoot(document.querySelector("main")).render(<QueryClientProvider client={new QueryClient()}>
      <ListinoDitta companyId="${companyId}" anagraficaId="${anagraficaId}" nomeDitta="Beta"/>
    </QueryClientProvider>);`,
      loader: "tsx",
      resolveDir: process.cwd(),
    },
    alias: { "@": process.cwd() + "/src" },
    bundle: true,
    write: false,
    jsx: "automatic",
    loader: { ".css": "empty" },
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [
      {
        name: "locale",
        setup(b) {
          b.onResolve({ filter: /^@\// }, (a) =>
            adapters[a.path]
              ? { path: a.path, namespace: "locale" }
              : undefined,
          );
          b.onLoad({ filter: /.*/, namespace: "locale" }, (a) => ({
            contents: adapters[a.path],
            resolveDir: process.cwd(),
          }));
        },
      },
    ],
  });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 375, height: 812 },
    });
    page.setDefaultTimeout(30000);
    page.on("pageerror", (e) => console.error(e.message));
    await page.route("**/*", async (route) => {
      const req = route.request(),
        url = new URL(req.url());
      if (url.origin !== "http://localhost") return route.abort();
      if (request && url.pathname.startsWith("/rest/v1/")) {
        const headers = Object.fromEntries(
          Object.entries(req.headers()).filter(([k]) =>
            ["prefer", "accept", "range", "range-unit"].includes(k),
          ),
        );
        const r = await request(
          url.pathname.slice(8) + url.search,
          req.method(),
          req.postData() ?? undefined,
          0,
          headers,
        );
        if (r.status >= 400)
          console.error(url.pathname, r.status, JSON.parse(r.body).code);
        return route.fulfill(r);
      }
      if (url.pathname !== "/") return route.abort();
      return route.fulfill({
        contentType: "text/html",
        body: '<meta name="viewport" content="width=device-width"><main style="padding:16px"></main>',
      });
    });
    await page.goto("http://localhost/");
    if (sql) {
      await page.exposeFunction("leggi", (table) => {
        assert.ok(
          [
            "tariffe_aziendali",
            "tariffa_costi_varianti",
            "external_teams",
          ].includes(table),
        );
        return JSON.parse(
          sql(`select coalesce(json_agg(t),'[]') from ${table} t;`),
        );
      });
      await page.exposeFunction("salva", (name, args) => {
        assert.equal(name, "listino_ditta_salva");
        return JSON.parse(
          sql("select listino_ditta_salva(:'x0',:'x1',:'x2');", [
            args.p_subappaltatore,
            args.p_valido_dal,
            JSON.stringify(args.p_righe),
          ]),
        );
      });
    }
    const css = globSync("dist/assets*/index-*.css")[0];
    if (css) await page.addStyleTag({ path: css });
    await page.addScriptTag({ content: js.outputFiles[0].text });
    const click = (name) =>
      page.getByRole("button", { name, exact: true }).click();
    await click("Aggiungi lavorazione");
    await page.getByLabel("Nome", { exact: true }).fill("Demolizione");
    await page.getByRole("dialog").getByRole("combobox", { name: "Unità di misura" }).click();
    await page.getByRole("option", { name: "giornata", exact: true }).click();
    await page.getByLabel("Prezzo della ditta", { exact: true }).fill("12,50");
    await page.getByLabel("Vendita cliente", { exact: true }).fill("30");
    await page.getByRole("dialog").getByLabel("Costo aziendale", { exact: true }).fill("20");
    await click("Aggiungi");
    const campo = page.getByLabel("Prezzo di Beta per Demolizione", { exact: true });
    await campo.waitFor();
    if (sql)
      assert.equal(
        sql(
          "select unita_fatturazione from tariffe_aziendali where nome='Demolizione';",
        ),
        "gg",
      );
    if (sql) assert.equal(sql("select prezzo_vendita=30 and costo_interno=20 and custom_field_values->>'_gruppo_lavorazione'='demolizioni' from tariffe_aziendali where nome='Demolizione'"), "t");
    assert.equal(await campo.inputValue(), "12,50");
    if (sql) {
      await page.getByText("58,3%", { exact: true }).waitFor();
      if (css) assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.equal(await campo.locator("xpath=ancestor::tr").locator("td, th").count(), 12);
      if (css) {
        const panel = page.getByRole("region", {name:"Confronto prezzi per lavorazione"});
        assert.ok(await panel.evaluate(el => el.scrollWidth > el.clientWidth));
        await panel.evaluate(el => {el.scrollLeft=0;});
      }
      if (process.env.LISTINO_PREVIEW) {
        await page.screenshot({path: process.env.LISTINO_PREVIEW + "-mobile.png", fullPage:true});
        await page.setViewportSize({width:1440,height:650});
        await page.screenshot({path: process.env.LISTINO_PREVIEW + "-desktop.png"});
        await page.setViewportSize({width:375,height:812});
      }
    }
    await campo.fill("15,25");
    await click("Salva il listino");
    await page
      .getByRole("button", { name: "Salva il listino" })
      .waitFor({ state: "detached" });
    if (sql)
      assert.equal(
        sql(
          "select costo from tariffa_costi_varianti v join tariffe_aziendali t on t.id=v.tariffa_id where t.nome='Demolizione';",
        ),
        "15.25",
      );
    if (request)
      assert.deepEqual(await leggiPrezzo("Demolizione"), ["gg", 15.25]);
    await click("Carica listino");
    await page
      .getByLabel("File del listino")
      .setInputFiles({
        name: "prezzi.csv",
        mimeType: "text/csv",
        buffer: Buffer.from("Descrizione;Unità;Prezzo\nTinteggiatura;mq;8,50"),
      });
    await click("Carica 1 prezzo");
    await page.getByLabel("Prezzo di Beta per Tinteggiatura").waitFor();
    if (sql)
      assert.equal(
        sql(
          "select costo from tariffa_costi_varianti v join tariffe_aziendali t on t.id=v.tariffa_id where t.nome='Tinteggiatura';",
        ),
        "8.5",
      );
    if (request)
      assert.deepEqual(await leggiPrezzo("Tinteggiatura"), ["mq", 8.5]);
    console.log(
      "OK Chromium 375, creazione, modifica e CSV con PostgreSQL",
      css,
    );
  } finally {
    await browser.close();
  }
}
