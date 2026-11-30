import assert from "node:assert/strict";
import { beforeEach, afterEach, mock, test } from "node:test";
import { emettiBiglietto, firmaValida, testoEsito } from "../../../shared/planimetrie/bigliettoMotore.ts";
const avvii = [], inoltri = [];
class ContainerFinto {
  constructor(ctx, env, options) { this.ctx = ctx; this.env = env; avvii.push({ ctx, env, options }); this.envVars = options.envVars; }
  async fetch(request) { inoltri.push({ request, envVars: this.envVars }); return new Response("container pronto"); }
}
const getRandom = mock.fn(), getContainer = mock.fn();
mock.module("@cloudflare/containers", { namedExports: { Container: ContainerFinto, getRandom, getContainer } });
const { default: worker, MotorePlanimetrie } = await import("./worker.ts");
const segretoFinto = "solo-test-non-e-un-segreto-reale-0000000000";
const base = { MOTORE: {}, PLANIMETRIE_MOTORE_SEGRETO: segretoFinto,
  PLANIMETRIE_MOTORE_ESITO_URL: "https://progetto-test.supabase.co/functions/v1/planimetria-motore",
  PLANIMETRIE_APP_ORIGINS: "https://app.example.com, https://seconda.example.com" };
function archivio() {
  const dati = new Map(); let seriale = Promise.resolve();
  const tx = { get: async k => dati.get(k), put: async (k, v) => { dati.set(k, v); } };
  return { dati, ...tx,
    list: async ({ prefix, end, limit }) => new Map([...dati].filter(([k]) => k.startsWith(prefix) && k < end).sort().slice(0, limit)),
    delete: async keys => { for (const k of keys) dati.delete(k); },
    transaction: fn => { const risultato = seriale.then(() => fn(tx)); seriale = risultato.catch(() => {}); return risultato; } };
}
let storage; const fetchOriginale = globalThis.fetch;
beforeEach(() => {
  avvii.length = 0; inoltri.length = 0; storage = archivio(); getRandom.mock.resetCalls(); getContainer.mock.resetCalls();
  getContainer.mock.mockImplementation(() => new MotorePlanimetrie({ storage }, base));
  getRandom.mock.mockImplementation(async () => ({ fetch: async () => new Response("container pronto") }));
});
afterEach(() => { globalThis.fetch = fetchOriginale; });
const token = (cambia = {}) => emettiBiglietto(segretoFinto, { id: crypto.randomUUID(), azienda: "11111111-1111-4111-8111-111111111111",
  utente: "22222222-2222-4222-8222-222222222222", operazione: "render", scade: Date.now() + 600000, addebitato: true, ...cambia });
const richiesta = (t, cambia = {}) => new Request("https://motore.example/render", { method: "POST",
  headers: { Authorization: `Bearer ${t}`, Origin: "https://app.example.com" }, body: "glb-test", ...cambia });

test("bootstrap: passa i soli tre binding e inoltra una richiesta firmata valida", async () => {
  const env = { ...base, CHIAVE_DA_NON_PROPAGARE: "test-altro-binding" }, motore = new MotorePlanimetrie({ storage }, env);
  assert.deepEqual(avvii[0].options.envVars, { PLANIMETRIE_MOTORE_SEGRETO: segretoFinto,
    PLANIMETRIE_MOTORE_ESITO_URL: base.PLANIMETRIE_MOTORE_ESITO_URL,
    PLANIMETRIE_APP_ORIGINS: "https://app.example.com,https://seconda.example.com" });
  assert.equal(motore.defaultPort, 8080); assert.equal(motore.sleepAfter, "4m"); assert.equal(motore.enableInternet, true);
  const req = richiesta(await token()); assert.equal(await (await motore.fetch(req)).text(), "container pronto"); assert.equal(inoltri[0].request, req);
});
const nonValide = [
  ["segreto assente", { PLANIMETRIE_MOTORE_SEGRETO: undefined }], ["segreto corto", { PLANIMETRIE_MOTORE_SEGRETO: "breve" }],
  ["callback assente", { PLANIMETRIE_MOTORE_ESITO_URL: undefined }],
  ["callback http", { PLANIMETRIE_MOTORE_ESITO_URL: "http://progetto-test.supabase.co/functions/v1/planimetria-motore" }],
  ["callback errata", { PLANIMETRIE_MOTORE_ESITO_URL: "https://progetto-test.supabase.co/altra-funzione" }],
  ["callback con credenziali", { PLANIMETRIE_MOTORE_ESITO_URL: "https://utente:password@progetto-test.supabase.co/functions/v1/planimetria-motore" }],
  ["origini assenti", { PLANIMETRIE_APP_ORIGINS: undefined }], ["origini con percorso", { PLANIMETRIE_APP_ORIGINS: "https://app.example.com/pagina" }],
  ["origini wildcard", { PLANIMETRIE_APP_ORIGINS: "*" }],
];
for (const [nome, cambia] of nonValide) test("configurazione incompleta: " + nome, async () => {
  const res = await worker.fetch(new Request("https://motore.example/health"), { ...base, ...cambia });
  assert.equal(res.status, 503); assert.equal(res.headers.get("Cache-Control"), "no-store");
  assert.equal(getRandom.mock.callCount(), 0); assert.equal(getContainer.mock.callCount(), 0); assert.equal(avvii.length, 0);
});
test("health e preflight rispondono senza allocare istanze o consumare ticket", async () => {
  const health = await worker.fetch(new Request("https://motore.example/health"), base);
  assert.deepEqual(await health.json(), { ok: true, configurato: true, componente: "ingresso" });
  const req = new Request("https://motore.example/render", { method: "OPTIONS", headers: { Origin: "https://app.example.com" } });
  const res = await worker.fetch(req, base); assert.equal(res.status, 204); assert.equal(res.headers.get("Access-Control-Allow-Origin"), "https://app.example.com");
  assert.equal(getRandom.mock.callCount(), 0); assert.equal(getContainer.mock.callCount(), 0); assert.equal(avvii.length, 0);
});
test("nessuna istanza per firme mancanti, scadute, operazioni diverse, metodi e origini vietate", async () => {
  const valid = await token();
  for (const [req, stato] of [ [richiesta("non-firmato"), 401], [richiesta(await token({ scade: Date.now() - 1 })), 401],
    [richiesta(await token({ operazione: "dwg", addebitato: false })), 401],
    [richiesta(valid, { headers: { Authorization: `Bearer ${valid}`, Origin: "https://non-ammessa.example" } }), 403],
    [new Request("https://motore.example/render"), 405], [new Request("https://motore.example/sconosciuto"), 404] ]) {
    assert.equal((await worker.fetch(req, base)).status, stato);
  }
  assert.equal(getRandom.mock.callCount(), 0); assert.equal(getContainer.mock.callCount(), 0); assert.equal(avvii.length, 0);
});
test("ticket valido: usa il registro durevole e conserva intestazioni e CORS del PNG", async () => {
  const t = await token(), req = richiesta(t); const fetch = mock.fn(async () => new Response("png-test", { headers: { "Content-Type": "image/png", "X-Render-Immagine": "impronta" } }));
  getRandom.mock.mockImplementation(async () => ({ fetch }));
  const res = await worker.fetch(req, { ...base, ISTANZE: "99" });
  assert.equal(res.status, 200); assert.equal(await res.text(), "png-test"); assert.equal(res.headers.get("X-Render-Immagine"), "impronta");
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), "https://app.example.com");
  assert.deepEqual(getContainer.mock.calls[0].arguments, [base.MOTORE, "biglietti"]); assert.deepEqual(getRandom.mock.calls[0].arguments, [base.MOTORE, 10]);
  assert.equal(fetch.mock.calls[0].arguments[0], req); assert.equal(req.headers.get("Authorization"), `Bearer ${t}`);
});
test("lo stesso ticket resta consumato cambiando oggetto in RAM o istanza del pool", async () => {
  const t = await token(); assert.equal((await worker.fetch(richiesta(t), base)).status, 200);
  assert.equal((await worker.fetch(richiesta(t), base)).status, 409);
  assert.equal(getRandom.mock.callCount(), 1); assert.equal(getContainer.mock.callCount(), 2);
  assert.notEqual(avvii[0], avvii[1]); assert.equal(inoltri.length, 0);
});
test("due richieste contemporanee con lo stesso ticket producono un solo lavoro", async () => {
  const t = await token(); const esiti = await Promise.all([worker.fetch(richiesta(t), base), worker.fetch(richiesta(t), base)]);
  assert.deepEqual(esiti.map(r => r.status).sort(), [200, 409]); assert.equal(getRandom.mock.callCount(), 1);
});
test("il registro elimina solo i ticket scaduti, conservando lo stato dell'SDK", async () => {
  storage.dati.set("biglietto:0000000000000001:scaduto", true); storage.dati.set("sdk:stato", "da-conservare");
  assert.equal((await worker.fetch(richiesta(await token()), base)).status, 200);
  assert.equal(storage.dati.has("biglietto:0000000000000001:scaduto"), false); assert.equal(storage.dati.get("sdk:stato"), "da-conservare"); assert.equal(storage.dati.size, 2);
});
test("avvio piattaforma fallito: callback firmata e risposta leggibile, senza dettagli interni", async () => {
  const t = await token(); const callbacks = []; globalThis.fetch = async (_url, init) => { callbacks.push(JSON.parse(init.body)); return Response.json({ rimborso: "refunded" }); };
  getRandom.mock.mockImplementation(async () => { throw new Error("dettaglio-interno-da-non-esporre"); });
  const res = await worker.fetch(richiesta(t), base), body = await res.json();
  assert.equal(res.status, 503); assert.equal(body.rimborso, "confermato"); assert.equal(JSON.stringify(body).includes("dettaglio-interno"), false);
  assert.equal(callbacks.length, 1); assert.equal(callbacks[0].biglietto, t); assert.equal(await firmaValida(segretoFinto, testoEsito(t, "fallito"), callbacks[0].firma), true);
  assert.equal((await worker.fetch(richiesta(t), base)).status, 409);
});
test("un rifiuto già regolato dal server non invia una seconda callback", async () => {
  globalThis.fetch = async () => { throw new Error("callback duplicata"); };
  getRandom.mock.mockImplementation(async () => ({ fetch: async () => Response.json({ error: "occupato", rimborso: "confermato" }, { status: 429, headers: { "X-Planimetria-Rimborso": "confermato" } }) }));
  const t = await token(), res = await worker.fetch(richiesta(t), base); assert.equal(res.status, 429); assert.equal((await res.json()).rimborso, "confermato"); assert.equal((await worker.fetch(richiesta(t), base)).status, 409);
});
test("registro non disponibile: nessun lavoro o falso rimborso confermato", async () => {
  let callbacks = 0; globalThis.fetch = async () => { callbacks++; return Response.json({ rimborso: "refunded" }); };
  getContainer.mock.mockImplementation(() => { throw new Error("registro non disponibile"); });
  const res = await worker.fetch(richiesta(await token()), base); assert.equal(res.status, 503); assert.equal((await res.json()).rimborso, "in_attesa"); assert.equal(callbacks, 0); assert.equal(getRandom.mock.callCount(), 0);
});
