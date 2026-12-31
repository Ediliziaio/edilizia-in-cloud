const test = require("node:test");
const assert = require("node:assert/strict");
const { esegui, facsimile } = require("./visura.cjs");
const { zipSync } = require("fflate");
const job = { ambiente: "sandbox", esterno: "esempio" };
function simula(file, stato = "Dati disponibili") {
  return async (url, opt) => {
    const root =
      "https://test.visurecamerali.openapi.it/ordinaria-societa-capitale";
    assert.equal(opt.redirect, "error");
    assert.equal(opt.headers.Authorization, "Bearer TEST");
    if (opt.method === "POST") {
      assert.equal(url, root);
      assert.deepEqual(JSON.parse(opt.body), { cf_piva_id: "12485671007" });
      return Response.json({ success: true, data: { id: "esempio" } });
    }
    if (url === root + "/esempio")
      return Response.json({
        success: true,
        data: { id: "esempio", stato_richiesta: stato, allegati: [] },
      });
    assert.equal(url, root + "/esempio/allegati");
    return Response.json({
      success: true,
      data: { file: Buffer.from(zipSync(file)).toString("base64") },
    });
  };
}
test("richiesta e lettura PDF da ZIP sandbox simulato", async () => {
  const pdf = await facsimile("test");
  const mock = simula({ "dati.xml": Buffer.from("<xml/>"), "test.pdf": pdf });
  assert.deepEqual(
    await esegui({ ambiente: "sandbox" }, "test", "TEST", mock),
    ["inviata", { esterno: "esempio" }],
  );
  const [fase, dati] = await esegui(job, "test", "TEST", mock);
  assert.equal(fase, "pronta");
  assert.deepEqual(Buffer.from(dati.pdf, "base64"), pdf);
});
test("attesa senza nuovo ordine", async () =>
  assert.deepEqual(
    await esegui(job, "test", "TEST", simula({}, "In erogazione")),
    ["attendi", {}],
  ));
test("rifiuta allegati assenti o falsi", async () => {
  await assert.rejects(esegui(job, "test", "TEST", simula({})), /PDF assente/);
  await assert.rejects(
    esegui(job, "test", "TEST", simula({ "falso.pdf": Buffer.from("test") })),
    /non valido/,
  );
});
test("nessun fallback o invio senza token", async () => {
  await assert.rejects(
    esegui(job, "test", "", simula({})),
    /Sandbox non disponibile/,
  );
  await assert.rejects(
    esegui(
      job,
      "test",
      "TEST",
      async () => new Response(null, { status: 403 }),
    ),
    /403/,
  );
});
test("il controllo in background termina alla consegna e limita i tentativi", async () => {
  const { prosegui } = require("./visura.cjs");
  const pause = [];
  await prosegui(
    async () => ({ stato: pause.length === 2 ? "fine" : "attendi" }),
    async (ms) => pause.push(ms),
  );
  assert.deepEqual(pause, [2700, 6500]);
  let tentativi = 0;
  await prosegui(
    async () => ({ stato: "attendi" }),
    async () => {
      tentativi++;
    },
  );
  assert.equal(tentativi, 24);
});

test("lo stato non legge file né espone segreti o usa il token di produzione", async (t) => {
  const { handler } = require("./visura.cjs");
  const env = process.env;
  t.after(() => {
    process.env = env;
  });
  process.env = { OPENAPI_IT_TOKEN: "produzione" };
  const req = { method: "GET", headers: { origin: "http://127.0.0.1:58986" } };
  for (const sandbox of [false, true]) {
    if (sandbox) process.env.OPENAPI_IT_TOKEN_SANDBOX = "privato";
    let result;
    await handler(
      req,
      {
        writeHead(code) {
          assert.equal(code, 200);
        },
        end(body) {
          result = JSON.parse(body);
        },
      },
      () => assert.fail("lettura file"),
    );
    assert.deepEqual(result, { sandbox });
  }
});
test("IBAN sandbox: solo dati di esempio, attesa, risultato e PDF", async () => {
  const voce = "Verifica IBAN e intestatario";
  const verifica = async (state, vopResult) =>
    esegui({ ...job, voce }, "test", "TEST", async (url, opts) => {
      assert.equal(url, "https://test.trust.openapi.com/iban-vop/esempio");
      assert.equal(opts.redirect, "error");
      return Response.json({
        success: true,
        data: { id: "esempio", state, vopResult },
      });
    });
  assert.deepEqual(await verifica("WAIT"), ["attendi", {}]);
  const [fase, dati] = await verifica("DONE", "NO_MATCH");
  assert.equal(fase, "pronta");
  assert.equal(dati.esito, "Nessuna corrispondenza");
  assert.equal(
    Buffer.from(dati.pdf, "base64").subarray(0, 5).toString(),
    "%PDF-",
  );
  await assert.rejects(verifica("DONE", "ERROR"), /non disponibile/);
  await esegui(
    { ambiente: "sandbox", voce, iban: "valore arbitrario" },
    "test",
    "TEST",
    async (url, opts) => {
      assert.equal(url, "https://test.trust.openapi.com/iban-vop");
      assert.equal(JSON.parse(opts.body).iban, "IT60X0542811101000000123456");
      return Response.json({ success: true, data: { id: "abc" } });
    },
  );
});
test("Ispezione: stato ed allegato sul solo dominio di prova", async () => {
  const voce = "Ispezione ipotecaria",
    pdf = await facsimile("test", voce);
  const check = (file) =>
    esegui({ ...job, voce }, "test", "TEST", async (url) => {
      const path = "https://test.catasto.openapi.it/ipotecarie/esempio";
      if (url === path)
        return Response.json({
          success: true,
          data: { id: "esempio", stato: "evasa", documento: "doc.pdf" },
        });
      assert.equal(url, path + "/documento");
      return new Response(file);
    });
  assert.deepEqual(await check(pdf), [
    "pronta",
    { pdf: pdf.toString("base64") },
  ]);
  await assert.rejects(check("errore"), /non valido/);
});
