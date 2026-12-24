/**
 * Le domande sulla pianta letta da un foglio: titolo e risposta si devono vedere, senza niente sopra, a ogni larghezza.
 * E la chat del disegno, che sul telefono sta sotto la pianta, aprendola deve comparire.
 * jsdom non impagina, quindi questo le prove normali non lo vedono: nel dicembre 2026 sul telefono il pannello dell'oggetto
 * copriva la risposta in 7 domande su 15 e ogni prova era verde. Pagina vera, dati inventati, nessuna rete.
 * Uso: node scripts/qa-planimetrie-verifiche-browser.mjs [cartella] [chromium|webkit]
 */
import assert from "node:assert/strict";
import { constants } from "node:fs";
import { access, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import react from "@vitejs/plugin-react-swc";
import * as motori from "@playwright/test";

const { expect } = motori, nomeMotore = process.argv[3] || "chromium", motore = motori[nomeMotore];
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const output = path.resolve(process.argv[2] || path.join(root, ".tmp/planimetrie-verifiche-browser"));
const temporanea = await mkdtemp(path.join(tmpdir(), "eic-planimetrie-verifiche-"));
const PEZZO = "/scripts/planimetrie-verifiche-browser-harness.tsx", INDIRIZZO = "/verifiche-qa", FINTI = "\0verifiche-qa";
// nuova = nella pagina; salvata = da 768 px in su si apre a tutto schermo; computo = sotto le voci del preventivo; silvio = nella finestra della chat.
const CASI = [
  ["telefono", 375, 812, "nuova"], ["telefono con la barra del browser", 390, 664, "salvata"], ["telefono piccolo", 320, 568, "nuova"],
  ["tablet", 768, 1024, "nuova"], ["tablet a tutto schermo", 768, 1024, "salvata"], ["mezza finestra", 960, 900, "nuova"], ["mezza finestra bassa a tutto schermo", 900, 700, "salvata"],
  ["portatile", 1280, 720, "nuova"], ["portatile a tutto schermo", 1280, 720, "salvata"],
  ["computo sul telefono", 390, 664, "computo"], ["computo sul portatile", 1280, 800, "computo"],
  ["Silvio sul telefono", 390, 664, "silvio"], ["Silvio sul portatile", 1280, 800, "silvio"],
];
const finti = `
const catena = new Proxy(() => {}, { get: (_, k) => k === "then" ? ok => Promise.resolve({ data: [], error: null, count: 0 }).then(ok) : () => catena, apply: () => catena });
export const supabase = new Proxy({}, { get: () => catena });
const auth = { user: { id: "utente-qa" }, profile: null, effectiveCompany: { id: "azienda-qa" }, loading: false }, permessi = { canViewPreventivi: true, canEditPreventivi: true, solaLettura: false };
export const useAuth = () => auth;
export const usePermissions = () => permessi;`;

/** Cosa non si vede della domanda aperta, o del campo della chat. Gira nella pagina. */
const coperti = chat => {
  const risposta = document.querySelector(chat ? "aside:has(textarea)" : "[data-risposta]");
  if (!risposta) return [chat ? "manca la chat" : "manca la risposta"];
  return (chat ? [risposta.querySelector("textarea")] : [risposta.closest("section").querySelector("p"), ...risposta.querySelectorAll("button, input")]).flatMap(e => {
    const r = e.getBoundingClientRect(), spento = getComputedStyle(e).pointerEvents === "none";
    const siVede = [0.05, 0.5, 0.95].every(x => { const sopra = document.elementFromPoint(r.left + r.width * x, r.top + r.height / 2); return sopra && (e.contains(sopra) || (spento && sopra.contains(e))); });
    return siVede ? [] : [(e.textContent || e.placeholder).trim().slice(0, 50)];
  });
};
/** Il disegno ha almeno 280 px e non esce dalla sua riga (se no finisce sopra il pannello, coi comandi dello zoom fuori dalla scheda). */
const disegno = () => {
  const svg = document.querySelector("svg[data-tipo=sfondo]"), riga = [...svg.closest(".rounded-xl.shadow-sm").children].find(r => r.contains(svg));
  const d = svg.getBoundingClientRect();
  return { alto: d.height >= 279, sporge: Math.max(0, Math.round(d.bottom - riga.getBoundingClientRect().bottom)) };
};

let server, browser;
const esiti = { motore: nomeMotore, casi: {}, errori: [], fuori: [] };
try {
  await mkdir(output, { recursive: true });
  server = await createServer({
    configFile: false, root, envDir: temporanea, cacheDir: path.join(temporanea, "cache"), appType: "custom", logLevel: "error",
    optimizeDeps: { entries: [PEZZO.slice(1)] }, server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
    resolve: { alias: [...["@/integrations/supabase/client", "@/contexts/AuthContext", "@/hooks/usePermissions"].map(find => ({ find, replacement: FINTI })), { find: "@", replacement: path.join(root, "src") }] },
    plugins: [react(), {
      name: "verifiche-qa", resolveId: s => s === FINTI ? FINTI : undefined, load: s => s === FINTI ? finti : undefined,
      configureServer: vite => { vite.middlewares.use((req, res, next) => {
        if (req.url?.split("?")[0] !== INDIRIZZO) return next();
        vite.transformIndexHtml(INDIRIZZO, `<!doctype html><html lang="it"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"></head><body><div id="root"></div><script type="module" src="${PEZZO}"></script></body></html>`)
          .then(html => { res.setHeader("Content-Type", "text/html"); res.end(html); }).catch(next);
      }); },
    }],
  });
  await server.listen();
  const origine = `http://127.0.0.1:${server.httpServer.address().port}`;
  let executablePath = motore.executablePath();
  if (nomeMotore === "chromium") try { await access(executablePath, constants.X_OK); } catch { executablePath = undefined; }
  browser = await motore.launch({ executablePath, headless: true });

  const contesto = await browser.newContext(), pagina = await contesto.newPage();
  await contesto.route("**/*", r => { const u = r.request().url(); if (u.startsWith(origine) || /^(data|blob):/.test(u)) return r.continue(); esiti.fuori.push(u); return r.abort(); });
  let nome = "apertura";
  pagina.on("pageerror", e => esiti.errori.push(`${nome}: ${e}`));
  // Il click di Playwright sposta la pagina se il tasto non si vede, e nasconderebbe proprio il difetto che si cerca.
  const tasto = scritta => pagina.getByRole("button", { name: scritta, exact: true }).first(), premi = scritta => tasto(scritta).evaluate(b => b.click());
  // La prima apertura prepara tutti i moduli dell'editor: su una macchina carica può durare minuti, i casi dopo meno di un secondo l'uno.
  const avvio = Date.now();
  await pagina.goto(origine + INDIRIZZO, { waitUntil: "commit", timeout: 60_000 });
  await pagina.waitForFunction(() => "monta" in window, undefined, { timeout: 240_000 });
  esiti.avvio = `${Math.round((Date.now() - avvio) / 1000)} s`;
  for (const [caso, width, height, modo] of CASI) {
    nome = caso; const inizio = Date.now(), schermata = path.join(output, `${caso.replace(/\W+/g, "-")}.png`); let domanda = 0;
    try {
      await pagina.setViewportSize({ width, height });
      await pagina.evaluate(m => window.monta(m), modo);
      await expect(pagina.locator("svg[data-tipo=sfondo]")).toBeVisible({ timeout: 30_000 });
      const foto = pagina.getByRole("img", { name: "Foto originale da confrontare con la pianta" });
      if (!await foto.count()) await premi("Foto e verifiche");
      await expect(foto).toBeVisible();
      do {
        if (domanda++) await premi("Voce successiva");
        await expect(pagina.getByText(new RegExp(`^${domanda} di \\d+$`))).toBeAttached();
        await expect.poll(() => pagina.evaluate(coperti, false), { message: `domanda ${domanda}, coperto`, timeout: 4000 }).toEqual([]);
        await expect.poll(() => pagina.evaluate(disegno), { message: `domanda ${domanda}, disegno`, timeout: 4000 }).toEqual({ alto: true, sporge: 0 });
        if (domanda === 2) await pagina.screenshot({ path: schermata }); // la domanda più lunga, come riscontro
      } while (await tasto("Voce successiva").isEnabled());
      assert.ok(domanda >= 6, `domande trovate: ${domanda}`);
      await premi(modo === "silvio" ? "Chiedi a Silvio" : "Chat del disegno");
      await expect.poll(() => pagina.evaluate(coperti, true), { message: "chat, coperto", timeout: 4000 }).toEqual([]);
      esiti.casi[caso] = `${width}x${height}: ${domanda} domande in ${Date.now() - inizio} ms`;
    } catch (e) {
      await pagina.screenshot({ path: schermata }).catch(() => {});
      esiti.casi[caso] = `${width}x${height}: ERRORE ${String(e.message).replace(/\u001b\[\d+m/g, "").slice(0, 400)}`; process.exitCode = 1;
    }
  }
  assert.deepEqual(esiti.fuori, []); assert.deepEqual(esiti.errori, []);
} catch (e) { esiti.errore = String(e.stack || e); process.exitCode = 1; } finally {
  await browser?.close(); server?.httpServer?.closeAllConnections(); await server?.close();
  await writeFile(path.join(output, "report.json"), JSON.stringify(esiti, null, 2)); await rm(temporanea, { recursive: true, force: true });
}
console.log(JSON.stringify(esiti, null, 2));
