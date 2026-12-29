/**
 * Più schede aperte con la stessa sessione, in browser veri: Chromium, Firefox, WebKit (Safari) e formato telefono.
 *   node scripts/qa-accesso-schede-browser.mjs                → con la correzione, deve essere tutto a posto
 *   node scripts/qa-accesso-schede-browser.mjs --senza        → senza: mostra il blocco (la scheda sospesa ferma le altre)
 *   node scripts/qa-accesso-schede-browser.mjs --solo=webkit
 * Il client è quello dell'app (src/integrations/supabase/client.ts). Il server di accesso è finto e sta qui dentro: rinnova
 * i codici come quello vero e, se ne riceve uno superato, chiude l'accesso dappertutto. Nessun dato e nessuna rete vera.
 * La scheda «sospesa» è ferma su una finestra di avviso: il suo codice non gira, come quando la ferma il browser.
 */
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { chromium, firefox, webkit, devices } from "playwright";
import { build } from "esbuild";

const senza = process.argv.includes("--senza");
const solo = process.argv.find((a) => a.startsWith("--solo="))?.slice(7);

/* ── Server di accesso finto ── */
const accessi = new Map();
const conti = { rinnovi: 0, riusi: 0, chiusiPerRiuso: 0 };
let ritardo = 0;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
function sessione(id, utente, codice) {
  const ora = Math.floor(Date.now() / 1000);
  const access_token = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: utente, session_id: id, iat: ora, exp: ora + 3600, n: randomUUID() })}.x`;
  return { access_token, token_type: "bearer", expires_in: 3600, expires_at: ora + 3600, refresh_token: codice,
    user: { id: utente, email: `${utente.slice(0, 4)}@prova.test`, aud: "authenticated", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01" } };
}
const nonTrovato = [400, { code: 400, error_code: "refresh_token_not_found", msg: "Invalid Refresh Token: Refresh Token Not Found" }];
function rinnova(codice) {
  for (const [id, a] of accessi) {
    const i = a.codici.indexOf(codice);
    if (i < 0) continue;
    conti.rinnovi++;
    if (i === a.codici.length - 1) { a.codici.push(randomUUID()); return [200, sessione(id, a.utente, a.codici.at(-1))]; }
    // Il codice subito prima dell'ultimo ridà l'ultimo; uno più vecchio è un riuso: via l'accesso.
    if (i === a.codici.length - 2) { conti.riusi++; return [200, sessione(id, a.utente, a.codici.at(-1))]; }
    accessi.delete(id); conti.chiusiPerRiuso++;
    return [400, { code: 400, error_code: "refresh_token_already_used", msg: "Invalid Refresh Token: Already Used" }];
  }
  return nonTrovato;
}
let pacchetto = "";
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": req.headers["access-control-request-headers"] ?? "*", "access-control-allow-methods": "*" };
  if (req.method === "OPTIONS") { res.writeHead(204, cors).end(); return; }
  if (url.pathname === "/") { res.writeHead(200, { "content-type": "text/html" }).end('<!doctype html><title>prova</title><script type="module" src="/a.js"></script>'); return; }
  if (url.pathname === "/a.js") { res.writeHead(200, { "content-type": "text/javascript" }).end(pacchetto); return; }
  let corpo = ""; for await (const p of req) corpo += p;
  const dati = corpo ? JSON.parse(corpo) : {};
  const id = (() => { try { return JSON.parse(Buffer.from(req.headers.authorization.split(".")[1], "base64url")).session_id; } catch { return null; } })();
  let esito = [404, {}];
  if (url.pathname.endsWith("/token") && url.searchParams.get("grant_type") === "password") {
    const nuovo = randomUUID(); const utente = dati.email.startsWith("b") ? "b".repeat(8) + randomUUID().slice(8) : randomUUID();
    accessi.set(nuovo, { utente, codici: [randomUUID()] });
    esito = [200, sessione(nuovo, utente, accessi.get(nuovo).codici[0])];
  } else if (url.pathname.endsWith("/token")) esito = rinnova(dati.refresh_token);
  else if (url.pathname.endsWith("/logout")) { accessi.delete(id); esito = [204, null]; }
  else if (url.pathname.endsWith("/user")) esito = accessi.has(id) ? [200, sessione(id, accessi.get(id).utente, "").user] : [403, { code: 403, error_code: "session_not_found", msg: "no" }];
  else if (url.pathname.startsWith("/rest/")) esito = [200, []];
  if (ritardo && url.pathname.endsWith("/token")) await new Promise((ok) => setTimeout(ok, ritardo));
  if (esito[1] === null) { res.writeHead(esito[0], cors).end(); return; }
  res.writeHead(esito[0], { ...cors, "content-type": "application/json" }).end(JSON.stringify(esito[1]));
});
await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
const base = `http://localhost:${server.address().port}`;

const esbuildSenza = { name: "senza-correzione", setup(b) {
  b.onLoad({ filter: /integrations\/supabase\/client\.ts$/ }, async ({ path }) => {
    const { readFile } = await import("node:fs/promises");
    const prima = await readFile(path, "utf8");
    const t = prima.replace("lock: bloccoSessione,", "").replace("creaFetchRinnovoUnico(creaFetchAuthConRipresa(fetchWithTimeout), authStorage)", "creaFetchAuthConRipresa(fetchWithTimeout)");
    if (t === prima) throw new Error("client.ts è cambiato: aggiornare --senza");
    return { contents: t, loader: "ts" };
  });
} };
const fatto = await build({
  stdin: { contents: `import { supabase } from "@/integrations/supabase/client";
    window.supabase = supabase; window.eventi = [];
    supabase.auth.onAuthStateChange((e) => { window.eventi.push(e); });`, resolveDir: process.cwd(), loader: "ts" },
  bundle: true, write: false, format: "esm", target: "es2022", tsconfig: "tsconfig.app.json", logLevel: "error", jsx: "automatic",
  alias: { "@": `${process.cwd()}/src` }, loader: { ".png": "dataurl", ".svg": "dataurl", ".css": "empty" },
  define: { "import.meta.env": JSON.stringify({ DEV: false, PROD: true, MODE: "prova", VITE_SUPABASE_URL: base, VITE_SUPABASE_PUBLISHABLE_KEY: "chiave-di-prova" }) },
  plugins: senza ? [esbuildSenza] : [],
});
pacchetto = fatto.outputFiles[0].text;

/* ── Prove ── */
const CHIAVE = "sb-localhost-auth-token";
const pausa = (ms) => new Promise((ok) => setTimeout(ok, ms));
const LIMITE = 14_000;
/** La sessione vista dalla scheda, o «ferma» se non risponde in tempo. */
const leggi = async (p) => {
  const da = Date.now();
  const r = await Promise.race([
    p.evaluate(async () => { const { data, error } = await window.supabase.auth.getSession(); return data.session ? { utente: data.session.user.id, codice: data.session.refresh_token } : { errore: error?.code ?? "nessuna" }; }),
    pausa(LIMITE).then(() => "ferma"),
  ]);
  return { r, ms: Date.now() - da };
};
const scade = (p) => p.evaluate((k) => { const s = JSON.parse(localStorage.getItem(k)); s.expires_at = 1; localStorage.setItem(k, JSON.stringify(s)); }, CHIAVE);
const salvata = (p) => p.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? "null"), CHIAVE);
const entra = (p, email = "a@prova.test") => p.evaluate(async (e) => (await window.supabase.auth.signInWithPassword({ email: e, password: "prova" })).error?.message ?? "ok", email);
const occupato = (p) => p.evaluate(async (k) => (await navigator.locks.query()).held.some((l) => l.name === `lock:${k}`), CHIAVE);
const eventi = (p) => p.evaluate(() => window.eventi);

async function browserDiProva(nome, tipo, opzioni) {
  const esiti = [];
  const b = await tipo.launch();
  async function prova(titolo, quante, corpo) {
    ritardo = 0; Object.assign(conti, { rinnovi: 0, riusi: 0, chiusiPerRiuso: 0 }); accessi.clear();
    const c = await b.newContext(opzioni);
    const schede = [];
    const finestre = new Map();
    for (let i = 0; i < quante; i++) {
      const p = await c.newPage();
      p.on("dialog", (d) => finestre.get(p)?.(d));
      await p.goto(base); await p.waitForFunction(() => window.supabase);
      schede.push(p);
    }
    /** Si ferma a metà rinnovo, col lucchetto in mano. Restituisce come farla ripartire. */
    const sospendiAMeta = async (p) => {
      ritardo = 600;
      const aperta = new Promise((ok) => finestre.set(p, ok));
      await p.evaluate(() => { void window.supabase.auth.getSession(); setTimeout(() => alert("ferma"), 250); });
      const d = await aperta; ritardo = 0; await pausa(500);
      return () => d.accept();
    };
    try {
      if (await entra(schede[0]) !== "ok") throw new Error("accesso di prova non riuscito");
      const nota = await corpo(schede, sospendiAMeta);
      esiti.push([true, titolo, nota ?? ""]);
    } catch (e) { esiti.push([false, titolo, e.message.split("\n")[0]]); }
    finally { await c.close().catch(() => {}); }
  }
  const vero = (x, m) => { if (!x) throw new Error(m); };

  await prova("accesso: entrati in una scheda, le altre sono dentro", 3, async ([a, x, y]) => {
    const u = (await leggi(a)).r.utente;
    for (const p of [x, y]) vero((await leggi(p)).r.utente === u, "una scheda non vede l'accesso");
  });
  await prova("cinque schede con sessione scaduta: un rinnovo solo", 5, async (s) => {
    await scade(s[0]); ritardo = 300;
    const r = await Promise.all(s.map(leggi));
    vero(r.every((x) => x.r.utente), "una scheda è rimasta fuori"); vero(new Set(r.map((x) => x.r.codice)).size === 1, "sessioni diverse");
    // In WebKit la memoria fra schede arriva un attimo dopo il lucchetto (succede anche senza correzione): la seconda può
    // rispedire il codice appena usato, e il server le ridà lo stesso accesso. Conflitto vero è un secondo codice nuovo.
    vero(conti.rinnovi - conti.riusi === 1 && !conti.chiusiPerRiuso, `rinnovi: ${conti.rinnovi}`);
    return conti.riusi ? `${conti.riusi} richiesta ripetuta, stesso accesso` : "";
  });
  await prova("scheda sospesa a metà rinnovo: le altre proseguono", 3, async ([a, x, y], sospendi) => {
    await scade(a); const riparti = await sospendi(a);
    vero(await occupato(x), "prova non valida: la scheda ferma non tiene il lucchetto");
    const [r1, r2] = await Promise.all([leggi(x), leggi(y)]);
    vero(r1.r !== "ferma" && r2.r !== "ferma", `schede ferme oltre ${LIMITE / 1000} secondi`);
    vero(r1.r.utente && r2.r.utente, "una scheda è uscita"); vero(r1.r.codice === r2.r.codice, "due sessioni diverse");
    await riparti(); return `attesa ${(Math.max(r1.ms, r2.ms) / 1000).toFixed(1)} s`;
  });
  await prova("la scheda sospesa riparte dopo due rinnovi delle altre: nessuno esce", 2, async ([a, x], sospendi) => {
    await scade(a); const riparti = await sospendi(a);
    vero((await leggi(x)).r !== "ferma", "scheda ferma");
    for (let i = 0; i < 2; i++) { await scade(x); vero((await leggi(x)).r.utente, "uscita durante il rinnovo"); }
    const buono = (await salvata(x)).refresh_token;
    await riparti(); await pausa(1500);
    vero((await salvata(x))?.refresh_token === buono, "la sessione è tornata indietro");
    for (const p of [a, x]) { await scade(p); vero((await leggi(p)).r.utente, "uscita dopo la ripresa"); }
    vero(conti.chiusiPerRiuso === 0, "il server ha chiuso l'accesso"); vero(!(await eventi(x)).includes("SIGNED_OUT"), "evento di uscita");
  });
  await prova("rinnovo lento ma vivo (9 s): si aspetta, senza un secondo rinnovo", 2, async ([a, x]) => {
    await scade(a); ritardo = 9000;
    const primo = leggi(a); await pausa(300); const r = await leggi(x); await primo;
    vero(r.r.utente, `esito ${JSON.stringify(r.r)}`); vero(conti.rinnovi === 1, `rinnovi: ${conti.rinnovi}`);
  });
  await prova("uscita: escono tutte", 3, async ([a, x, y]) => {
    await a.evaluate(() => window.supabase.auth.signOut()); await pausa(500);
    for (const p of [a, x, y]) vero((await leggi(p)).r.errore, "una scheda è ancora dentro");
    vero((await eventi(x)).includes("SIGNED_OUT"), "l'altra scheda non è stata avvisata");
  });
  await prova("uscita con una scheda sospesa: quando riparte non rientra", 2, async ([a, x], sospendi) => {
    await scade(a); const riparti = await sospendi(a);
    const fuori = await Promise.race([x.evaluate(async () => { await window.supabase.auth.signOut(); return "ok"; }), pausa(LIMITE).then(() => "ferma")]);
    vero(fuori === "ok", "l'uscita resta ferma"); vero(!(await salvata(x)), "sessione ancora salvata");
    await riparti(); await pausa(1500);
    vero(!(await salvata(a)), "la scheda ferma ha rimesso la sessione"); vero((await leggi(a)).r.errore, "la scheda ferma è rientrata");
  });
  await prova("un'altra persona entra mentre una scheda è sospesa: la sua sessione resta", 2, async ([a, x], sospendi) => {
    await scade(a); const riparti = await sospendi(a);
    const e = await Promise.race([entra(x, "b@prova.test"), pausa(LIMITE).then(() => "ferma")]);
    vero(e === "ok", `accesso: ${e}`); const u = (await salvata(x)).user.id;
    await riparti(); await pausa(1500);
    vero((await salvata(x))?.user.id === u, "la sessione della seconda persona è stata sostituita");
  });
  await prova("accesso chiuso dal server: si esce davvero", 2, async ([a, x]) => {
    accessi.clear(); await scade(a);
    vero((await leggi(a)).r.errore, "ancora dentro"); vero((await leggi(x)).r.errore, "l'altra scheda è ancora dentro");
  });
  await b.close();
  return { nome, esiti };
}

const elenco = [
  ["chromium", chromium, {}], ["firefox", firefox, {}], ["webkit", webkit, {}],
  ["telefono-android", chromium, devices["Pixel 7"]], ["telefono-iphone", webkit, devices["iPhone 14"]],
].filter(([n]) => !solo || n === solo);
let rossi = 0;
// Il server conta i rinnovi di una prova alla volta: i browser vanno uno dopo l'altro.
for (const [n, t, o] of elenco) {
  const { nome, esiti } = await browserDiProva(n, t, o).catch((e) => ({ nome: n, esiti: [[false, "avvio", e.message.split("\n")[0]]] }));
  console.log(`\n${nome}`);
  for (const [ok, titolo, nota] of esiti) { if (!ok) rossi++; console.log(`  ${ok ? "ok " : "NO "} ${titolo}${nota ? ` — ${nota}` : ""}`); }
}
server.close();
console.log(rossi ? `\n${rossi} prove non riuscite` : "\nTutto a posto");
process.exit(rossi ? 1 : 0);
