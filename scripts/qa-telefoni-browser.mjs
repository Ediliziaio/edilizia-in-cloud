/**
 * Ogni pagina dell'app su ogni larghezza di telefono, pieghevole e tablet (01/01/2027).
 *
 *   node scripts/qa-telefoni-browser.mjs <cartella compilata> <cartella esiti> [--motore=chromium|webkit|firefox]
 *        [--parte=1/3] [--pagine=/azienda,/campo] [--foto] [--elenco]
 *
 * Le pagine si ricavano dai file delle rotte: una pagina nuova entra da sola. Il server dei dati è finto
 * (un'azienda vuota, inventata qui sotto) e nessuna richiesta esce dalla macchina: si prova la FORMA delle
 * pagine, non i calcoli. I dati lunghi e i permessi veri si provano nel laboratorio, non qui.
 *
 * Si ferma il rilascio se, a una larghezza qualunque:
 *  - la pagina scorre di lato o un comando resta fuori dallo schermo senza poterlo raggiungere;
 *  - la pagina va in errore o resta bianca;
 *  - un comando non ha un nome per chi usa il lettore di schermo.
 * È un browser emulato: un telefono vero resta da provare a mano (docs/telefoni-supportati.md).
 */
import { createReadStream, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as playwright from "@playwright/test";

const radice = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [dist = "dist", uscita = "work/telefoni-browser"] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const opzione = (n, base) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? base;
const motore = opzione("motore", "chromium");
const [parte, parti] = opzione("parte", "1/1").split("/").map(Number);
const CONTEMPORANEE = Number(opzione("insieme", "4"));

/** Dal pieghevole chiuso al computer piccolo, in piedi e di lato. Non sono modelli: sono i punti dove la pagina cambia. */
export const MISURE = [[280, 653], [320, 568], [344, 882], [360, 740], [390, 844], [412, 915], [440, 956], [480, 900], [540, 720], [600, 960], [640, 900], [700, 900], [768, 1024], [820, 1180], [912, 1368], [1024, 768], [1280, 800], [667, 375], [844, 390]];

// ── Pagine ────────────────────────────────────────────────────────────────
const ID = "00000000-0000-4000-8000-0000000000ff";
// L'identificativo dell'azienda dimostrativa: l'app le apre ogni sezione, così si vedono le pagine e non il cartello del piano.
const AZIENDA = /DEMO_COMPANY_2_ID = "([^"]+)"/.exec(readFileSync(path.join(radice, "src/lib/constants/demoCompany.ts"), "utf8"))[1];
const percorsi = (file) => readFileSync(path.join(radice, "src", file), "utf8").split("\n")
  .filter((r) => !/Navigate|Redirect/.test(r)).flatMap((r) => [...r.matchAll(/path="([^"]*)"/g)].map((m) => m[1]))
  .filter((p) => p && p !== "*" && !p.startsWith("/azienda") && !p.endsWith("callback"));
const completa = (base, elenco) => elenco.map((p) => (p.startsWith("/") ? p : base + p).replace(/\/\*$/, "").replace(/\/:\w+\?$/, "").replace(/:\w+/g, ID));
export function pagine() {
  const azienda = percorsi("routes/companyRoutes.tsx");
  const i = azienda.indexOf("permessi-team/:userId?");
  const gruppi = {
    titolare: ["/azienda", ...completa("/azienda/", azienda.slice(0, i - 1)), "/azienda/impostazioni", ...completa("/azienda/impostazioni/", azienda.slice(i))],
    operaio: ["/campo", ...completa("/campo/", percorsi("routes/campoRoutes.tsx"))],
    superadmin: ["/admin", ...completa("/admin/", percorsi("routes/adminRoutes.tsx").filter((p) => !p.startsWith("/")))],
    nessuno: percorsi("App.tsx").filter((p) => p.startsWith("/") && !/[:*]|^\/dev|^\/(commercialista|agenzia)$/.test(p)),
  };
  return Object.entries(gruppi).flatMap(([ruolo, l]) => [...new Set(l)].map((via) => ({ ruolo, via })));
}

// ── Dati finti ────────────────────────────────────────────────────────────
const PERSONE = {
  titolare: { id: "00000000-0000-4000-8000-000000000001", ruolo: "company_admin", email: "titolare@esempio.invalid" },
  operaio: { id: "00000000-0000-4000-8000-000000000002", ruolo: "employee", email: "operaio@esempio.invalid" },
  // L'area di piattaforma accetta solo gli indirizzi scritti nel codice: si usa il primo, qui dentro e basta.
  superadmin: { id: "00000000-0000-4000-8000-000000000003", ruolo: "super_admin", email: /^\s*"([^"]+@[^"]+)"/m.exec(readFileSync(path.join(radice, "src/config/superAdmin.ts"), "utf8"))?.[1] },
};
const IERI = "2026-12-31T08:00:00Z";
const impresa = { id: AZIENDA, name: "Costruzioni e Ristrutturazioni Generali Bianchi & Figli S.r.l.", slug: "esempio", status: "active", is_active: true, email: "ufficio@esempio.invalid", business_name: "Costruzioni Bianchi & Figli S.r.l.", vat_number: "00000000000", legal_address: "Via di Prova 1", legal_city: "Bergamo", legal_province: "BG", legal_postal_code: "24100", payment_method: "bank_transfer", stripe_subscription_status: "active", billing_mode: "native", subscription_plan_id: ID, created_at: IERI, onboarding_completed: true, onboarding_completed_at: IERI, trial_ends_at: null, settings: {}, enabled_modules: null, country: "IT", account_type: "standard" };
const piano = { id: ID, name: "Completo", slug: "completo", included_modules: null, max_orders: null, max_users: null, price_monthly: 0, price_yearly: 0, is_full_plan: true };
const b64 = (x) => Buffer.from(JSON.stringify(x)).toString("base64url");
function sessione(p) {
  const fine = Math.floor(Date.now() / 1000) + 86400;
  const user = { id: p.id, aud: "authenticated", role: "authenticated", email: p.email, email_confirmed_at: IERI, app_metadata: { provider: "email" }, user_metadata: {}, identities: [], factors: [], created_at: IERI, updated_at: IERI };
  return { access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: p.id, email: p.email, role: "authenticated", aud: "authenticated", aal: "aal1", session_id: ID, exp: fine, iat: fine - 86400 })}.prova`, token_type: "bearer", expires_in: 86400, expires_at: fine, refresh_token: "prova", user };
}
function risposta(url, richiesta, p) {
  const via = url.pathname;
  if (via.startsWith("/auth/v1/token")) return sessione(p);
  if (via.startsWith("/auth/v1/user")) return sessione(p).user;
  if (!via.startsWith("/rest/v1/")) return via.startsWith("/storage/") ? [] : {};
  const tabella = via.slice(9);
  const una = /pgrst\.object/.test(richiesta.headers().accept ?? "");
  const righe = {
    profiles: [{ id: p.id, company_id: p.ruolo === "super_admin" ? null : AZIENDA, email: p.email, first_name: "Massimiliano", last_name: "Bartolomei Castelvecchio", is_blocked: false, portal_disabled: false, require_2fa: false, lingua: "it", version: 1, area: p.ruolo === "employee" ? "cantiere" : "amministrazione", company: p.ruolo === "super_admin" ? null : impresa, status: "active", is_active: true, created_at: IERI }],
    user_roles: [{ user_id: p.id, role: p.ruolo, company_id: AZIENDA }],
    companies: [impresa],
    subscription_plans: [piano],
  }[tabella] ?? [];
  if (una) return righe[0] ?? null;
  return tabella.startsWith("rpc/") ? null : righe;
}

// ── Misure dentro la pagina ───────────────────────────────────────────────
// W è la larghezza chiesta, non `innerWidth`: in Chrome, da telefono, `innerWidth` si allarga insieme a una pagina
// troppo larga e lo scorrimento di lato risulterebbe sempre zero.
function misura(W) {
  const nome = (e) => (e.getAttribute("aria-label") || e.innerText || e.placeholder || e.name || e.tagName).trim().replace(/\s+/g, " ").slice(0, 40);
  const dove = (e) => `${nome(e)} (${e.tagName.toLowerCase()}.${String(e.getAttribute("class") || "").split(/\s+/).slice(0, 4).join(".")})`;
  const vede = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && (!e.checkVisibility || e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) && !e.closest('[aria-hidden="true"],[inert],.sr-only,.react-flow'); };
  // Chi sta in un riquadro che scorre si raggiunge col dito; chi è tagliato da un contenitore è una decorazione.
  const raggiungibile = (e) => { const r = e.getBoundingClientRect(); for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { const s = getComputedStyle(a); if (/auto|scroll/.test(s.overflowX) && a.scrollWidth > a.clientWidth + 1) return true; if (/hidden|clip/.test(s.overflowX) && a.getBoundingClientRect().right < r.left + 3) return true; } return false; };
  const tagliato = (e) => { const r = e.getBoundingClientRect(); for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) if (/hidden|clip/.test(getComputedStyle(a).overflowX) && a.getBoundingClientRect().right < r.right - 1) return true; return false; };
  const comandi = [...document.querySelectorAll("button,a[href],input:not([type=hidden]),select,textarea,[role=tab],[role=combobox]")].filter(vede);
  // Il centro oltre il bordo: la linguetta di Silvio sporge apposta e si tocca lo stesso.
  const fuori = comandi.filter((e) => { const r = e.getBoundingClientRect(); return r.left + r.width / 2 > W && r.left < W + 400 && !raggiungibile(e); }).map(dove);
  const largo = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - W;
  let colpevole = "";
  if (largo > 1) { const e = [...document.querySelectorAll("body *")].filter((x) => vede(x) && x.getBoundingClientRect().right > W + 1 && !raggiungibile(x) && !tagliato(x) && getComputedStyle(x).pointerEvents !== "none").sort((a, b) => b.getBoundingClientRect().right - a.getBoundingClientRect().right || b.querySelectorAll("*").length * -1 + a.querySelectorAll("*").length)[0]; colpevole = e ? dove(e) : "?"; }
  const senzaNome = comandi.filter((e) => e.matches("button,a[href]") && !e.innerText.trim() && !e.getAttribute("aria-label") && !e.getAttribute("aria-labelledby") && !e.labels?.length && !e.title && !e.querySelector("img[alt]:not([alt=''])")).map((e) => e.outerHTML.slice(0, 160));
  return { largo, colpevole, fuori: [...new Set(fuori)].slice(0, 5), senzaNome: [...new Set(senzaNome)].slice(0, 5) };
}
const ROTTA = /Qualcosa è andato storto(?!\. Chiudi questa finestra)|Errore nell'area|Modulo non caricato|Errore in [A-Z]\w+/;

async function esegui() {
  const tutte = pagine().filter((_, i) => i % parti === parte - 1);
  const scelte = opzione("pagine")?.split(",");
  const elenco = scelte ? pagine().filter((p) => scelte.includes(p.via)) : tutte;
  if (process.argv.includes("--elenco")) { console.log(elenco.map((p) => `${p.ruolo} ${p.via}`).join("\n")); return 0; }
  mkdirSync(uscita, { recursive: true });
  const TIPI = { ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".html": "text/html; charset=utf-8", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".jpg": "image/jpeg", ".woff2": "font/woff2" };
  const cartella = path.resolve(dist);
  const server = http.createServer((q, s) => {
    const via = decodeURIComponent(new URL(q.url, "http://x").pathname);
    let f = path.join(cartella, via);
    if (f.startsWith(cartella) && existsSync(f) && statSync(f).isDirectory()) f = path.join(f, "index.html");
    if (!f.startsWith(cartella) || !existsSync(f)) { if (path.extname(via)) { s.statusCode = 404; return s.end(); } f = path.join(cartella, existsSync(path.join(cartella, "app.html")) ? "app.html" : "index.html"); }
    s.setHeader("content-type", TIPI[path.extname(f)] ?? "application/octet-stream");
    createReadStream(f).pipe(s);
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const origine = `http://127.0.0.1:${server.address().port}`;
  const chiave = `sb-${new URL(process.env.VITE_SUPABASE_URL || "https://rsbrguhkodgnqfomrevo.supabase.co").hostname.split(".")[0]}-auth-token`;
  const browser = await playwright[motore].launch();
  const esiti = [], coda = [...elenco];

  async function operatore() {
    const contesti = {};
    for (let voce; (voce = coda.shift());) {
      const { ruolo, via } = voce;
      const persona = PERSONE[ruolo] ?? PERSONE.titolare;
      contesti[ruolo] ??= await (async () => {
        const c = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, ...(motore === "firefox" ? {} : { isMobile: true }), locale: "it-IT", timezoneId: "Europe/Rome", serviceWorkers: "block", reducedMotion: "reduce" });
        await c.addInitScript(({ k, s }) => { window.close = () => {}; /* le pagine di ritorno OAuth si chiudono da sole */ try { localStorage.length; } catch { return; } localStorage.setItem("campo-lingua-scelta", "it"); localStorage.setItem("cookie_consent", JSON.stringify({ necessary: true })); if (s) localStorage.setItem(k, s); }, { k: chiave, s: ruolo === "nessuno" ? null : JSON.stringify(sessione(persona)) });
        await c.route((u) => u.origin !== origine && !/^(data|blob):/.test(u.protocol), (r) => {
          const u = new URL(r.request().url());
          if (!/\/(rest|auth|functions|storage)\/v1\//.test(u.pathname)) return r.abort();
          const testa = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "*" };
          if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: testa });
          return r.fulfill({ status: 200, headers: { ...testa, "content-range": "*/0" }, contentType: "application/json", body: JSON.stringify(risposta(u, r.request(), persona)) });
        });
        return c;
      })();
      const pagina = await contesti[ruolo].newPage();
      const guasti = [], difetti = [];
      pagina.on("pageerror", (e) => guasti.push(String(e).slice(0, 200)));
      try {
        await pagina.goto(origine + via, { waitUntil: "commit", timeout: 30_000 });
        let prima = "", ferme = 0;
        for (const fine = Date.now() + 15_000; Date.now() < fine && ferme < 2;) {
          await pagina.waitForTimeout(150);
          const s = await pagina.evaluate(() => `${document.body?.innerText.length ?? 0}|${document.querySelectorAll(".animate-pulse,.animate-spin").length}`).catch(() => "");
          ferme = s === prima && !s.startsWith("0|") && s.endsWith("|0") ? ferme + 1 : 0; prima = s;
        }
        voce.pronta = ferme >= 2;
        voce.arrivo = new URL(pagina.url()).pathname;
        // Dopo un rimando c'è un istante vuoto: bianca è solo la pagina che resta tale.
        // Si giudica la stessa lettura che ha chiuso l'attesa, e solo se due di fila sono piene: fra il testo del
        // caricamento e quello della pagina d'arrivo Firefox ne dà una vuota.
        const leggi = () => pagina.evaluate(() => document.body.innerText).catch(() => "");
        const daVuota = Date.now();
        let testo = await leggi();
        for (let piene = 0; piene < 2 && Date.now() - daVuota < 10_000;) {
          await pagina.waitForTimeout(150);
          testo = await leggi();
          piene = testo.trim().length >= 20 ? piene + 1 : 0;
        }
        voce.vuotaPer = Date.now() - daVuota;
        voce.arrivo = new URL(pagina.url()).pathname;
        voce.lettere = testo.length;
        if (testo.trim().length < 20) difetti.push("pagina bianca");
        if (ROTTA.test(testo)) difetti.push(`schermata di errore: ${ROTTA.exec(testo)[0]}`);
        for (const [width, height] of MISURE) {
          await pagina.setViewportSize({ width, height });
          await pagina.waitForTimeout(60);
          let m = await pagina.evaluate(misura, width);
          // Una barra può essere a metà del suo movimento: il difetto deve esserci anche dopo.
          if (m.largo > 1 || m.fuori.length) { await pagina.waitForTimeout(400); m = await pagina.evaluate(misura, width); }
          if (m.largo > 1) difetti.push(`${width}x${height}: la pagina scorre di lato di ${m.largo}px → ${m.colpevole}`);
          if (m.fuori.length) difetti.push(`${width}x${height}: fuori dallo schermo → ${m.fuori.join(" · ")}`);
          if (m.senzaNome.length && width === 390) difetti.push(`comando senza nome → ${m.senzaNome.join(" · ")}`);
          if (process.argv.includes("--foto") && [280, 390, 820].includes(width)) await pagina.screenshot({ path: path.join(uscita, `${ruolo}${via.replace(/[^\w]+/g, "_").slice(0, 90)}-${width}.jpg`), type: "jpeg", quality: 50 });
        }
        // Caratteri del telefono al massimo: il testo raddoppia, la pagina non deve allargarsi né perdere comandi.
        await pagina.setViewportSize({ width: 390, height: 844 });
        await pagina.evaluate(() => { document.documentElement.style.fontSize = "200%"; });
        await pagina.waitForTimeout(400);
        let doppio = await pagina.evaluate(misura, 390);
        // La regola del testo grande arriva da un osservatore: il difetto deve esserci anche dopo, come per le larghezze.
        if (doppio.largo > 1 || doppio.fuori.length) { await pagina.waitForTimeout(800); doppio = await pagina.evaluate(misura, 390); }
        if (doppio.largo > 1) difetti.push(`testo al 200%: la pagina scorre di lato di ${doppio.largo}px → ${doppio.colpevole}`);
        if (doppio.fuori.length) difetti.push(`testo al 200%: fuori dallo schermo → ${doppio.fuori.join(" · ")}`);
        if (process.argv.includes("--foto")) await pagina.screenshot({ path: path.join(uscita, `${ruolo}${via.replace(/[^\w]+/g, "_").slice(0, 90)}-doppio.jpg`), type: "jpeg", quality: 50 });
        await pagina.evaluate(() => { document.documentElement.style.fontSize = ""; });
        // Facoltativo: le regole di accessibilità di axe-core (`--axe=<percorso di axe.min.js>`), raccolte e non bloccanti.
        if (opzione("axe")) {
          await pagina.evaluate(readFileSync(opzione("axe"), "utf8"));
          voce.axe = await pagina.evaluate(async () => (await window.axe.run(document, { runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"], resultTypes: ["violations"] })).violations.map((v) => ({ id: v.id, grave: v.impact, quanti: v.nodes.length, esempi: v.nodes.slice(0, 3).map((q) => `${q.html.slice(0, 200)}${v.id === "color-contrast" ? ` :: ${q.any[0]?.data?.contrastRatio} ${q.any[0]?.data?.fgColor} su ${q.any[0]?.data?.bgColor}` : ""}`) })));
        }
        if (difetti.length) await pagina.screenshot({ path: path.join(uscita, `difetto-${ruolo}${via.replace(/[^\w]+/g, "_").slice(0, 90)}.jpg`), type: "jpeg", quality: 60 }).catch(() => {});
      } catch (e) { difetti.push(`prova interrotta: ${String(e).slice(0, 160)}`); }
      if (guasti.length) difetti.push(`errore nella pagina: ${[...new Set(guasti)].slice(0, 2).join(" · ")}`);
      esiti.push({ ...voce, difetti });
      await pagina.close();
    }
  }
  await Promise.all(Array.from({ length: CONTEMPORANEE }, operatore));
  await browser.close(); server.close();
  const rotte = esiti.filter((e) => e.difetti.length);
  writeFileSync(path.join(uscita, `esiti-${motore}-${parte}.json`), JSON.stringify({ motore, misure: MISURE, esiti }, null, 1));
  for (const e of rotte) console.log(`\n✗ ${e.ruolo} ${e.via}\n   ${e.difetti.slice(0, 6).join("\n   ")}`);
  console.log(`\n${motore}: ${esiti.length} pagine per ${MISURE.length} misure, ${rotte.length} con difetti, ${esiti.filter((e) => !e.pronta).length} non ferme entro 15 secondi.`);
  return rotte.length ? 1 : 0;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(await esegui());
