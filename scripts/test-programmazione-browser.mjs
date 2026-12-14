// node scripts/test-programmazione-browser.mjs [percorso CSS compilato]
// Editor reale, trasporto locale verso SQL su PGlite. Niente rete, JWT o provider.
import { build } from "esbuild";
import { chromium } from "@playwright/test";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
const sql = (path) => readFileSync(path, "utf8");
const id = (n) => "00000000-0000-4000-a000-" + String(n).padStart(12, "0");
const c = id(10);
const bundle = await build({
  bundle: true,
  write: false,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"' },
  alias: { "@": process.cwd() + "/src" },
  stdin: {
    loader: "tsx",
    resolveDir: process.cwd(),
    contents: `
import {useState} from 'react'
import {createRoot} from 'react-dom/client'
import {QueryClient,QueryClientProvider} from '@tanstack/react-query'
import Editor from '@/components/programmazione/BloccoNote'
function App(){
 const [g,set]=useState({giorno:'2026-12-14',interventi:[]})
 const [v,versione]=useState(0)
 async function cambia(f,o){
 const nuova=f(g)
 versione(await window.rpc('conferma',{...o.conferma,righe:nuova.interventi}))
 set(nuova)
 }
 const ops={base:g,verifica:giorni=>window.rpc('verifica',{giorni}),salva:(giorni,o)=>window.rpc('batch',{giorni,...o})}
 return <Editor company="${c}" utente="a" ai abilitata giornata={g} modificabile cambia={cambia} versioneGiornata={v} ripetizione={v?ops:undefined} persone={[{id:'${id(20)}',nome:'Marco',cognome:'Bianchi'}]} mezzi={[{id:'${id(40)}',nome:'Daily'}]} squadre={[]} commesse={[{id:'${id(30)}',cliente:'Rossi'}]}/>
}
createRoot(document.querySelector('main')).render(<QueryClientProvider client={new QueryClient()}><App/></QueryClientProvider>)
`,
  },
  plugins: [
    {
      name: "fixture",
      setup(ctx) {
        ctx.onResolve(
          {
            filter:
              /AudioNota$|^@\/(hooks\/use(ModalitaProgrammazione|ProgrammazioneGiornata)|integrations\/supabase\/client)$/,
          },
          (a) => ({ path: a.path, namespace: "mock" }),
        );
        ctx.onLoad({ filter: /.*/, namespace: "mock" }, () => ({
          contents:
            "export default ()=>null;export const useCercaCommesse=()=>({});export const supabase={functions:{invoke:async()=>({error:'offline'})}};export const useModalita=()=>({});export const operativa=window.rpc",
        }));
      },
    },
  ],
});
const browser = await chromium.launch();
try {
  for (const width of [375, 768, 1280, 1920]) {
    const db = new PGlite();
    const page = await browser.newPage({ viewport: { width, height: 844 } });
    try {
      await db.exec(sql("src/test/fixtures/programmazioneGiorniAtomici.sql"));
      await db.exec(`create table public.companies(id uuid primary key);
 insert into public.companies values('${c}');
 alter table public.mezzi add column stato text default 'in_servizio';
 grant usage on schema private,auth to authenticated; grant select on public.mezzi to authenticated;
 set test."user"='${id(99)}';
 insert into public.orders(id,company_id,status) values('${id(30)}','${c}','in_corso');
 insert into public.hr_profili values('${id(20)}','${c}','${id(50)}',true,'Marco','Bianchi');
 insert into public.mezzi(id,company_id,nome) values('${id(40)}','${c}','Daily');`);
      for (const f of [
        "20290724103600_programmazione_fasi_assistenza",
        "20290804110000_programmazione_giorni_atomici",
      ])
        await db.exec(sql("supabase/migrations/" + f + ".sql"));
      await db.exec(sql("supabase/migrations/20291213235801_programmazione_operativa.sql"));
      await db.exec(`insert into private.programmazione_opzioni(company_id,disponibile,attiva,origine,vista) values('${c}',true,true,'manuale','note'); set role authenticated;
select public.programmazione_salva('${c}','2026-12-16','[]',0,true);`);
      const query = async (expr, args) =>
        (await db.query("select public." + expr + " r", [c, ...args])).rows[0]
          .r;
      await page.exposeFunction("rpc", async (n, p) => {
        switch (n) {
          case "programmazione_nota":
            return query("programmazione_nota($1,$2,$3,$4)", [
              p.p_giorno,
              p.p_testo ?? null,
              p.p_versione ?? null,
            ]);
          case "programmazione_modelli":
            // L'utente deve poter digitare mentre arriva la lista precedente.
            if (!p.p_nome && !p.p_elimina)
              await new Promise((resolve) => setTimeout(resolve, 700));
            return query("programmazione_modelli($1,$2,$3,$4,$5)", [
              p.p_nome ?? null,
              p.p_giorno ?? null,
              p.p_versione ?? null,
              p.p_elimina ?? null,
            ]);
          case "conferma":
            return query(
              "programmazione_conferma_nota($1,'2026-12-14',$2,$3,$4,$5)",
              [p.nota, p.versione, JSON.stringify(p.righe), p.comando],
            );
          case "verifica":
            return query("programmazione_verifica_giorni($1,$2)", [
              JSON.stringify(p.giorni),
            ]);
          case "batch":
            const batch = (versione, nota) =>
              query("programmazione_ripeti_nota($1,$2,$3,$4,$5,$6,$7)", [
                JSON.stringify(p.giorni),
                JSON.stringify(p.versioni),
                p.richiesta,
                p.origineNota.giorno,
                versione,
                nota,
              ]);
            const { revisione, nota } = p.origineNota;
            await assert.rejects(batch(revisione - 1, nota), { code: "PT409" });
            await assert.rejects(batch(revisione, nota - 1), { code: "PT409" });
            await db.exec(
              "reset role; update public.mezzi set stato='in_officina';set role authenticated",
            );
            await assert.rejects(batch(revisione, nota), { code: "22023" });
            await db.exec(
              "reset role;update public.mezzi set stato='in_servizio';set role authenticated",
            );
            return batch(revisione, nota);
          default:
            throw Error(n);
        }
      });
      page.on("pageerror", console.error);
      page.setDefaultTimeout(15000);
      await page.route("**/*", (route) =>
        route.fulfill({ contentType: "text/html", body: "<main></main>" }),
      );
      await page.goto("http://localhost/");
      if (process.argv[2])
        await page.addStyleTag({ content: sql(process.argv[2]) });
      await page.addScriptTag({ content: bundle.outputFiles[0].text });
      const campo = page.getByLabel("Nota della giornata");
      const click = (label) => page.getByText(label, { exact: true }).click();
      const salva = async (t) => {
        await campo.fill(t);
        await click("Salva nota");
        await page.getByText("Salvata", { exact: true }).waitFor();
      };
      const testo = "Rossi Marco Daily 08:00-10:00";
      await salva(testo);
      await click("Modelli personali");
      await page.getByLabel("Nome del modello").fill("Squadra posa");
      assert.equal(await page.getByLabel("Nome del modello").inputValue(), "Squadra posa");
      await click("Salva nota come modello");
      await page.getByText("Squadra posa", { exact: true }).waitFor();
      await click("Analizza programmazione");
      await click("Conferma nella bozza");
      await page.locator("pre").filter({ hasText: "Marco Bianchi" }).waitFor();
      await salva("Ripeti giornata per 3 giorni");
      await click("Controlla date e disponibilità");
      await page.getByText(/Già preparate · 2026-12-16/).waitFor();
      if (process.argv[2])
        assert.equal(
          await page.evaluate(() => document.body.scrollWidth - innerWidth),
          0,
        );
      await click("Conferma nuove bozze");
      await page.getByText(/Bozze salvate: 2/).waitFor();
      await salva("");
      await click("Usa modello");
      await page.waitForFunction(
        (t) => document.querySelector("textarea").value === t,
        testo,
      );
      await click("Elimina modello");
      await click("Conferma eliminazione");
      await page
        .getByText("Squadra posa", { exact: true })
        .waitFor({ state: "hidden" });
      await db.exec("reset role");
      for (const [tab, n] of [
        ["programmazione_giornate", 4],
        ["programmazione_interventi", 3],
        ["programmazione_persone", 3],
        ["programmazione_mezzi", 3],
        ["hr_giornate", 0],
      ])
        assert.equal(
          (await db.query("select count(*)::int n from public." + tab)).rows[0]
            .n,
          n,
        );
      console.log(
        width,
        "modello, conferma, copia, esclusione, riuso, eliminazione, conteggi OK",
      );
    } finally {
      await page.close();
      await db.close();
    }
  }
} finally {
  await browser.close();
}
