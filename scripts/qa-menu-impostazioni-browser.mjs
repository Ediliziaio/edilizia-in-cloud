/**
 * La barra delle impostazioni in un browser vero (29/12/2026): chiusa, le icone stanno in fila col passo del menu principale,
 * senza il vuoto del titolo e delle sottovoci; aperta, si rivede tutto. Le prove in jsdom non misurano le altezze.
 * Componenti veri, dati finti, nessuna rete esterna.
 */
import assert from "node:assert/strict";
import { access, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { constants } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import react from "@vitejs/plugin-react-swc";
import tailwindcss from "tailwindcss";
import loadConfig from "tailwindcss/loadConfig.js";
import { chromium } from "@playwright/test";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.resolve(process.argv[2] || path.join(root, ".tmp/menu-impostazioni-browser"));
const temporary = await mkdtemp(path.join(tmpdir(), "eic-menu-impostazioni-"));
const id = "\0menu-impostazioni-confini", urlPath = "/menu-impostazioni-qa";
const stubs = `
 const AUTH={effectiveCompany:{id:'azienda'},user:{id:'prova'},profile:null,signOut(){}},PERMESSI={isAdmin:true,isLoading:false},PIANO={stato:{tuttoVisibile:true}},SEZIONI={urlSpento:()=>false},FATTURE={isNative:true};
 export const useAuth=()=>AUTH;export const usePermissions=()=>PERMESSI;export const useStatoPiano=()=>PIANO;export const useSezioniSpente=()=>SEZIONI;export const useBillingMode=()=>FATTURE;
 const RISPOSTA={data:null,count:null,error:{message:'finto'}};
 export const supabase={from(){const c={then:(ok)=>Promise.resolve(RISPOSTA).then(ok)};for(const m of ['select','eq','maybeSingle'])c[m]=()=>c;return c;}};`;
const confini = ["@/integrations/supabase/client", "@/contexts/AuthContext", "@/hooks/usePermissions", "@/hooks/useStatoPiano", "@/hooks/useSezioni", "@/contexts/BillingModeContext"];

let server, browser;
const report = { checks: [], misure: {}, externalRequests: [], errors: [] };
try {
  await mkdir(output, { recursive: true });
  server = await createServer({
    configFile: false, root, envDir: temporary, cacheDir: path.join(temporary, "cache"), appType: "custom", logLevel: "error",
    // Solo le classi del menu: leggere tutta l'app costerebbe un minuto a ogni prova.
    css: { postcss: { plugins: [tailwindcss({ ...loadConfig(path.join(root, "tailwind.config.ts")), content: ["scripts/menu-impostazioni-browser-harness.tsx", "src/components/{impostazioni,layouts,ui}/**/*.{ts,tsx}"].map((f) => path.join(root, f)) })] } },
    optimizeDeps: { entries: ["scripts/menu-impostazioni-browser-harness.tsx"] },
    resolve: { alias: [...confini.map((find) => ({ find, replacement: id })), { find: "@", replacement: path.join(root, "src") }] },
    plugins: [react(), {
      name: "menu-impostazioni-qa",
      resolveId: (source) => (source === id ? id : undefined),
      load: (source) => (source === id ? stubs : undefined),
      configureServer(vite) {
        vite.middlewares.use((req, res, next) => {
          if (req.url?.split("?")[0] !== urlPath) return next();
          vite.transformIndexHtml(urlPath, '<!doctype html><html lang="it"><head><meta charset="utf-8"><link rel="icon" href="data:,"><title>Menu impostazioni QA</title></head><body><div id="root"></div><script type="module" src="/scripts/menu-impostazioni-browser-harness.tsx"></script></body></html>')
            .then((html) => { res.setHeader("content-type", "text/html"); res.end(html); }).catch(next);
        });
      },
    }],
    server: { host: "127.0.0.1", port: 0, hmr: false },
  });
  await server.listen();
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  let executablePath = chromium.executablePath();
  try { await access(executablePath, constants.X_OK); } catch { executablePath = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"; }
  browser = await chromium.launch({ executablePath, headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 });
  await context.route("**/*", (route) => {
    const url = route.request().url();
    if (url.startsWith(origin) || url.startsWith("data:")) return route.continue();
    report.externalRequests.push(url);
    return route.abort();
  });
  const page = await context.newPage();
  page.on("pageerror", (e) => report.errors.push(String(e)));

  const apri = async (query) => {
    await page.mouse.move(900, 500);
    await page.goto(`${origin}${urlPath}?${query}`, { waitUntil: "networkidle", timeout: 180_000 });
    await page.locator(".menu-passaggio [data-sidebar=content] svg").first().waitFor();
  };
  const barra = page.locator(".menu-passaggio");
  const stretta = async (si) => {
    await page.waitForFunction((s) => (document.querySelector(".menu-passaggio").dataset.stretto !== undefined) === s, si);
    await page.waitForTimeout(450); // fine dei passaggi graduali
  };
  /** I centri delle icone in vista, dall'alto in basso (le frecce dei gruppi, sfumate, non contano). */
  const icone = () => page.locator(".menu-passaggio [data-sidebar=content] :is(a, button) > svg:first-child, .menu-passaggio .menu-area-titolo > :first-child > svg").evaluateAll((svg) => svg.map((s) => {
    const r = s.getBoundingClientRect(); return r.top + r.height / 2;
  }));
  const passi = (y) => y.slice(1).map((v, i) => Math.round((v - y[i]) * 10) / 10);
  const foto = (nome) => page.screenshot({ path: path.join(output, `${nome}.png`), clip: { x: 0, y: 0, width: 420, height: 800 } });
  const sottovoce = (nome) => page.getByRole("link", { name: nome, exact: true });

  await apri("principale");
  const passo = passi(await icone())[0];
  report.misure.principale = passo;

  for (const [via, gruppo, voce] of [
    ["/azienda/impostazioni/mio-profilo", "Azienda e persone", "Il mio profilo"],
    ["/azienda/impostazioni/banca", "Soldi", "Banca"],
    ["/azienda/impostazioni", null, null],
  ]) {
    await apri(`via=${via}`);
    await foto(`chiusa-${via.split("/").pop()}`);
    const chiuse = passi(await icone());
    report.misure[via] = chiuse;
    assert.equal(chiuse.length, 6, "freccia, Panoramica e cinque gruppi");
    assert.ok(chiuse.every((p) => p === passo), `${via}: passi ${chiuse.join(", ")} invece di ${passo}`);
    if (!gruppo) continue;

    const bottone = page.getByRole("button", { name: gruppo });
    assert.notEqual(await bottone.evaluate((b) => getComputedStyle(b).backgroundColor), "rgba(0, 0, 0, 0)", "l'icona del gruppo attivo resta accesa");
    assert.equal(await sottovoce(voce).count(), 0, "da chiusa le sottovoci non ci sono, nemmeno per il lettore di schermo");

    // Col mouse: titolo e sottovoci tornano, col gruppo giusto aperto; uscendo si richiude in fila.
    await page.mouse.move(32, 700);
    await stretta(false);
    await foto(`aperta-${via.split("/").pop()}`);
    assert.ok(await page.getByRole("heading", { name: "Impostazioni" }).isVisible());
    assert.equal(await sottovoce(voce).getAttribute("aria-current"), "page");
    // L'ultima sottovoce è tutta in vista: niente tagliato dalla piega.
    assert.ok(await bottone.evaluate((b) => { const r = b.parentElement.querySelector("li:last-child > a").getBoundingClientRect(); return document.elementFromPoint(r.left + 20, r.bottom - 3)?.closest("li:last-child") !== null; }));
    await page.mouse.move(900, 500);
    await stretta(true);
    assert.deepEqual(passi(await icone()), chiuse);

    // Con Tab: il primo passo apre il menu, e da lì si arriva alle sottovoci.
    await page.evaluate(() => document.activeElement?.blur());
    let trovata = false;
    for (let i = 0; i < 30 && !trovata; i++) {
      await page.keyboard.press("Tab");
      trovata = await page.evaluate((nome) => document.activeElement?.textContent === nome, voce);
    }
    assert.ok(trovata, "da aperta le sottovoci si raggiungono col Tab");
    assert.equal(await barra.getAttribute("data-stretto"), null);

    // Con lo spillo resta aperta anche senza mouse.
    await page.getByRole("button", { name: "Tieni aperto" }).click();
    await page.mouse.move(900, 500);
    await page.waitForTimeout(700);
    assert.ok(await sottovoce(voce).isVisible());
    await page.evaluate(() => localStorage.clear());
  }
  report.checks.push("passo uguale al menu principale", "icona attiva accesa", "mouse", "tastiera", "spillo");

  // Appena aperta col mouse le righe scendono: un clic partito prima non finisce sulla pagina arrivata sotto il puntatore.
  // La protezione dura 350 ms: qui si allunga, per non dipendere dalla velocità della macchina.
  await apri("via=/azienda/impostazioni/mio-profilo");
  await page.addStyleTag({ content: ".menu-piega > div { animation-duration: 60s !important; }" });
  const ultima = (await icone()).at(-1);
  await page.mouse.move(100, ultima);
  await page.mouse.move(40, ultima);
  await stretta(false);
  assert.ok(await page.locator("li > a").evaluateAll((voci, y) => voci.some((v) => { const r = v.getBoundingClientRect(); return r.top < y && y < r.bottom && v.getAttribute("aria-current") === null; }), ultima), "sotto il puntatore è arrivata un'altra pagina");
  await page.mouse.click(60, ultima);
  assert.equal(await page.locator("output").textContent(), "/azienda/impostazioni/mio-profilo");
  report.checks.push("clic durante l'apertura");

  assert.deepEqual(report.externalRequests, []);
  assert.deepEqual(report.errors, []);
  report.pass = true;
} catch (e) {
  const page = browser?.contexts()[0]?.pages()[0];
  if (page) await page.screenshot({ path: path.join(output, "failure.png") });
  report.pass = false; report.failure = String(e.stack || e); process.exitCode = 1;
} finally {
  await browser?.close();
  server?.httpServer?.closeAllConnections();
  await server?.close();
  await writeFile(path.join(output, "report.json"), JSON.stringify(report, null, 2));
  await rm(temporary, { recursive: true, force: true });
}
console.log(JSON.stringify({ output, ...report }, null, 1));
