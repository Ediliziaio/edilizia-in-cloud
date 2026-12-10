import assert from "node:assert/strict";
import { before, after, beforeEach, test } from "node:test";
import { createServer } from "node:http";
import { once } from "node:events";
import { mkdtemp, writeFile, chmod, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { emettiBiglietto, firmaValida, testoEsito } from "../../shared/planimetrie/bigliettoMotore.ts";

const segreto = "fixture-solo-test-nessuna-credenziale-reale-00000";
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aF2kAAAAASUVORK5CYII=", "base64");
const parametri = { telecamera: { posizione: [3, 3, 3], guarda: [0, 0, 0], fov: 50 }, larghezza: 1200,
  altezza: 800, ambiente: "interni", qualita: "rapida", luce: "giorno" };
const callbacks = []; let statoCallback = 200, cartella, http, ingresso, indirizzo;
function glb(extra = "ordinario") {
  const testo = Buffer.from(JSON.stringify({ asset: { version: "2.0" }, meshes: [{}], extras: { fixture: extra } }));
  const body = Buffer.concat([testo, Buffer.alloc((4 - testo.length % 4) % 4, 32)]);
  const header = Buffer.alloc(20); header.writeUInt32LE(0x46546c67, 0); header.writeUInt32LE(2, 4);
  header.writeUInt32LE(header.length + body.length, 8); header.writeUInt32LE(body.length, 12); header.writeUInt32LE(0x4e4f534a, 16);
  return Buffer.concat([header, body]);
}
const ticket = (cambia = {}) => emettiBiglietto(segreto, { id: crypto.randomUUID(), azienda: "11111111-1111-4111-8111-111111111111",
  utente: "22222222-2222-4222-8222-222222222222", operazione: "render", scade: Date.now() + 600000, addebitato: true, ...cambia });
const invia = (t, cambia = {}) => fetch(indirizzo + "/render", { method: "POST", headers: { Authorization: `Bearer ${t}`,
  "Content-Type": "model/gltf-binary", "X-Planimetria-Render": JSON.stringify(parametri), Origin: "https://app.example.com", ...cambia.headers },
  body: cambia.body ?? glb(), signal: AbortSignal.timeout(10000) });

async function attendiMotoreLibero() {
  const limite = Date.now() + 3000;
  do {
    const health = await fetch(indirizzo + "/health", { signal: AbortSignal.timeout(1000) });
    assert.equal(health.status, 200);
    if ((await health.json()).occupato === false) return;
    await new Promise(resolve => setTimeout(resolve, 10));
  } while (Date.now() < limite);
  assert.fail("Il motore non ha terminato la pulizia del lavoro precedente entro 3 secondi.");
}

before(async () => {
  cartella = await mkdtemp(join(tmpdir(), "motore-protocollo-"));
  const blenderFinto = join(cartella, "blender-fixture.mjs");
  await writeFile(blenderFinto, `#!/usr/bin/env node\nimport{readFileSync,writeFileSync}from'node:fs';const i=process.argv.indexOf('--');const model=readFileSync(process.argv[i+1]);if(model.includes('fallimento')){process.stderr.write('TEST_DETTAGLIO_DA_NON_ESPORRE');process.exit(2)}const out=process.argv.at(-1);const done=()=>writeFileSync(out,Buffer.from('${png.toString("base64")}','base64'));if(model.includes('lento'))setTimeout(done,600);else done();\n`);
  await chmod(blenderFinto, 0o700);
  http = createServer(async (req, res) => {
    let corpo = ""; for await (const b of req) corpo += b;
    callbacks.push(JSON.parse(corpo)); res.writeHead(statoCallback, { "Content-Type": "application/json" });
    res.end(JSON.stringify(statoCallback === 200 ? { rimborso: "refunded" } : { error: "temporaneo" }));
  });
  http.listen(0, "127.0.0.1"); await once(http, "listening");
  process.env.PLANIMETRIE_MOTORE_SEGRETO = segreto;
  process.env.PLANIMETRIE_MOTORE_ESITO_URL = `http://127.0.0.1:${http.address().port}/esito`;
  process.env.PLANIMETRIE_APP_ORIGINS = "https://app.example.com";
  process.env.BLENDER_BIN = blenderFinto;
  ({ serverMotore: ingresso } = await import("./server.mts"));
  ingresso.listen(0, "127.0.0.1"); await once(ingresso, "listening"); indirizzo = `http://127.0.0.1:${ingresso.address().port}`;
});
beforeEach(async () => {
  // La risposta HTTP precede il finally che elimina i file e libera il motore.
  // Il test successivo parte solo quando quella pulizia è realmente finita.
  await attendiMotoreLibero();
  callbacks.length = 0; statoCallback = 200;
});
after(async () => { ingresso?.closeAllConnections(); http?.closeAllConnections(); await Promise.all([ingresso, http].filter(Boolean).map(s => new Promise(resolve => s.close(resolve)))); if (cartella) await rm(cartella, { recursive: true, force: true }); });

test("HTTP: nessun addebito regolato per ticket mancante o origine vietata", async () => {
  assert.equal((await invia("non-firmato")).status, 401);
  assert.equal((await invia(await ticket(), { headers: { Origin: "https://estranea.example" } })).status, 403);
  assert.equal(callbacks.length, 0);
});

for (const [nome, cambia, stato] of [
  ["formato diverso", { headers: { "Content-Type": "image/jpeg" } }, 415],
  ["inquadratura non valida", { headers: { "X-Planimetria-Render": "non-json" } }, 400],
  ["GLB non valido", { body: Buffer.from("non-glb") }, 400],
]) test("HTTP: " + nome + " rimborsa e consuma il ticket", async () => {
  const t = await ticket(), res = await invia(t, cambia), dati = await res.json();
  assert.equal(res.status, stato); assert.equal(dati.rimborso, "confermato"); assert.equal(res.headers.get("X-Planimetria-Rimborso"), "confermato");
  assert.equal(callbacks.length, 1); assert.equal(await firmaValida(segreto, testoEsito(t, "fallito"), callbacks[0].firma), true);
  assert.equal((await invia(t)).status, 409); assert.equal(callbacks.length, 1);
});

test("HTTP: render riuscito restituisce PNG, CORS e hash del file senza rimborso", async () => {
  const t = await ticket(), res = await invia(t), bytes = Buffer.from(await res.arrayBuffer());
  assert.equal(res.status, 200); assert.deepEqual(bytes, png); assert.equal(res.headers.get("Content-Type"), "image/png");
  assert.equal(res.headers.get("X-Render-Immagine"), createHash("sha256").update(png).digest("hex"));
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), "https://app.example.com"); assert.equal(callbacks.length, 0);
  assert.equal((await invia(t)).status, 409); assert.equal(callbacks.length, 0);
});

test("HTTP: errore Blender non espone stderr e attende la conferma del rimborso", async () => {
  const res = await invia(await ticket(), { body: glb("fallimento") }), dati = await res.json();
  assert.equal(res.status, 500); assert.equal(dati.rimborso, "confermato"); assert.equal(JSON.stringify(dati).includes("TEST_DETTAGLIO"), false); assert.equal(callbacks.length, 1);
});

test("HTTP: callback indisponibile non promette un rimborso già eseguito", async () => {
  statoCallback = 503; const res = await invia(await ticket(), { body: Buffer.from("non-glb") }), dati = await res.json();
  assert.equal(res.status, 400); assert.equal(dati.rimborso, "in_attesa"); assert.equal(dati.error.includes("restituito"), false); assert.equal(callbacks.length, 3);
});

test("HTTP: ticket rimborsato per motore occupato non è riutilizzabile dopo", async () => {
  const primo = invia(await ticket(), { body: glb("lento") });
  for (let i = 0; i < 50; i++) { if ((await (await fetch(indirizzo + "/health")).json()).occupato) break; await new Promise(resolve => setTimeout(resolve, 10)); }
  const t = await ticket(), busy = await invia(t); assert.equal(busy.status, 429); assert.equal((await busy.json()).rimborso, "confermato");
  assert.equal((await primo).status, 200); assert.equal((await invia(t)).status, 409); assert.equal(callbacks.length, 1);
});

test("HTTP: upload oltre24MB consegna davvero413 e rimborso, senza socket distrutto", async () => {
  const res = await invia(await ticket(), { body: Buffer.alloc(24 * 1024 * 1024 + 1) });
  assert.equal(res.status, 413); assert.equal((await res.json()).rimborso, "confermato"); assert.equal(callbacks.length, 1);
});
