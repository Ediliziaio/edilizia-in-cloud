const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os");
const { Readable } = require("node:stream");
const { handler, endpoint } = require("./openapi-sandbox.cjs");
function banco(t) {
  const cartella = fs.mkdtempSync(path.join(os.tmpdir(), "eic-sandbox-"));
  t.after(() => fs.rmSync(cartella, { recursive: true, force: true }));
  const file = path.join(cartella, "openapi-sandbox");
  const read = (k) => fs.readFileSync(path.join(cartella, k), "utf8");
  let admin = true,
    codice = 200,
    richieste = 0;
  async function request(url, opts) {
    if (url === "http://127.0.0.1:58982/rpc/is_super_admin") {
      assert.equal(opts.body, "{}");
      return Response.json(admin);
    }
    assert.equal(url, endpoint);
    assert.equal(opts.method, "GET");
    assert.equal(opts.redirect, "error");
    richieste++;
    return Response.json(
      { success: true, data: [{ privato: "dato-riservato" }] },
      { status: codice },
    );
  }
  async function invia(azione, token, origin = "http://127.0.0.1:58985") {
    const req = Readable.from([JSON.stringify({ azione, token })]);
    req.method = "POST";
    req.headers = {
      host: "127.0.0.1:58985",
      origin,
      authorization: "Bearer demo",
    };
    let status, output;
    await handler(
      req,
      {
        writeHead(s, h) {
          status = s;
          assert.equal(h["Cache-Control"], "no-store");
        },
        end(v) {
          output = v;
        },
      },
      read,
      cartella,
      request,
    );
    assert.doesNotMatch(output, /token-prova|dato-riservato/);
    return { status, ...JSON.parse(output) };
  }
  return {
    invia,
    file,
    nega() {
      admin = false;
    },
    rifiuta() {
      codice = 401;
    },
    conteggio: () => richieste,
  };
}
test("salva solo dopo il GET, verifica, protegge il vecchio valore e rimuove", async (t) => {
  const b = banco(t);
  assert.equal((await b.invia("stato")).presente, false);
  assert.equal((await b.invia("salva", "token-prova-1")).esito, "salvato");
  assert.equal(fs.statSync(b.file).mode & 0o777, 0o600);
  assert.equal((await b.invia("verifica")).esito, "verificato");
  b.rifiuta();
  assert.equal((await b.invia("salva", "token-prova-2")).esito, "rifiutato");
  assert.equal(fs.readFileSync(b.file, "utf8"), "token-prova-1");
  assert.equal((await b.invia("rimuovi")).esito, "rimosso");
  assert.equal(fs.existsSync(b.file), false);
  assert.equal(b.conteggio(), 3);
});
test("rifiuta richieste aziendali, origini esterne e input errato prima di usare Openapi", async (t) => {
  const b = banco(t);
  assert.equal((await b.invia("salva", "Bearer token-prova-1")).status, 400);
  assert.equal(
    (await b.invia("salva", "token-prova-1", "http://127.0.0.1:58986")).status,
    403,
  );
  b.nega();
  for (const a of ["stato", "verifica", "salva", "rimuovi"])
    assert.equal((await b.invia(a, "token-prova-2")).status, 403);
  assert.equal(b.conteggio(), 0);
  assert.equal(fs.existsSync(b.file), false);
});
