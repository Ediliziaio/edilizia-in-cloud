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
  await assert.rejects(esegui(job, "test", "", simula({})), /Token/);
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
