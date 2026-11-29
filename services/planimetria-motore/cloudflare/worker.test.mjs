import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";

const avvii = [];
const inoltri = [];
class ContainerFinto {
  constructor(ctx, env, options) {
    avvii.push({ ctx, env, options });
    this.envVars = options.envVars;
  }
  async fetch(request) {
    inoltri.push({ request, envVars: this.envVars });
    return new Response("container pronto");
  }
}
const getRandom = mock.fn();
mock.module("@cloudflare/containers", { namedExports: { Container: ContainerFinto, getRandom } });
const { default: worker, MotorePlanimetrie } = await import("./worker.ts");
const segretoFinto = "solo-test-non-e-un-segreto-reale-0000000000";
const base = {
  MOTORE: {},
  PLANIMETRIE_MOTORE_SEGRETO: segretoFinto,
  PLANIMETRIE_MOTORE_ESITO_URL: "https://progetto-test.supabase.co/functions/v1/planimetria-motore",
  PLANIMETRIE_APP_ORIGINS: "https://app.example.com, https://seconda.example.com",
};
beforeEach(() => { avvii.length = 0; inoltri.length = 0; getRandom.mock.resetCalls(); });

test("il bootstrap passa esplicitamente i soli tre binding al container", async () => {
  const env = { ...base, CHIAVE_DA_NON_PROPAGARE: "test-altro-binding" };
  const motore = new MotorePlanimetrie({}, env);
  assert.deepEqual(avvii[0].options.envVars, {
    PLANIMETRIE_MOTORE_SEGRETO: segretoFinto,
    PLANIMETRIE_MOTORE_ESITO_URL: base.PLANIMETRIE_MOTORE_ESITO_URL,
    PLANIMETRIE_APP_ORIGINS: "https://app.example.com,https://seconda.example.com",
  });
  assert.equal(motore.defaultPort, 8080);
  assert.equal(motore.sleepAfter, "4m");
  assert.equal(motore.enableInternet, true);
  const req = new Request("https://motore.example/render", { method: "POST", body: "glb-test" });
  assert.equal(await (await motore.fetch(req)).text(), "container pronto");
  assert.equal(inoltri[0].request, req);
  assert.equal(inoltri[0].envVars.PLANIMETRIE_MOTORE_SEGRETO, segretoFinto);
});

const nonValide = [
  ["segreto assente", { PLANIMETRIE_MOTORE_SEGRETO: undefined }],
  ["segreto corto", { PLANIMETRIE_MOTORE_SEGRETO: "breve" }],
  ["callback assente", { PLANIMETRIE_MOTORE_ESITO_URL: undefined }],
  ["callback http", { PLANIMETRIE_MOTORE_ESITO_URL: "http://progetto-test.supabase.co/functions/v1/planimetria-motore" }],
  ["callback errata", { PLANIMETRIE_MOTORE_ESITO_URL: "https://progetto-test.supabase.co/altra-funzione" }],
  ["callback con credenziali", { PLANIMETRIE_MOTORE_ESITO_URL: "https://utente:password@progetto-test.supabase.co/functions/v1/planimetria-motore" }],
  ["origini assenti", { PLANIMETRIE_APP_ORIGINS: undefined }],
  ["origini non valide", { PLANIMETRIE_APP_ORIGINS: "https://app.example.com/pagina" }],
  ["origini wildcard", { PLANIMETRIE_APP_ORIGINS: "*" }],
];
for (const [nome, cambia] of nonValide) {
  test("configurazione incompleta: " + nome + " restituisce 503 senza allocare", async () => {
    const res = await worker.fetch(new Request("https://motore.example/health"), { ...base, ...cambia });
    assert.equal(res.status, 503);
    assert.equal(res.headers.get("Cache-Control"), "no-store");
    assert.deepEqual(await res.json(), { error: "Il motore planimetrie non è ancora configurato." });
    assert.equal(getRandom.mock.callCount(), 0);
    assert.equal(avvii.length, 0);
    assert.equal(inoltri.length, 0);
  });
}

test("anche una chiamata diretta all'oggetto non avvia un processo senza configurazione", async () => {
  const motore = new MotorePlanimetrie({}, { ...base, PLANIMETRIE_MOTORE_SEGRETO: undefined });
  assert.equal((await motore.fetch(new Request("https://motore.example/render"))).status, 503);
  assert.equal(inoltri.length, 0);
});

test("configurazione pronta: sceglie un'istanza e inoltra la richiesta originale", async () => {
  const fetch = mock.fn(async () => new Response("inoltrata", { status: 202 }));
  getRandom.mock.mockImplementation(async () => ({ fetch }));
  const req = new Request("https://motore.example/render", {
    method: "POST", headers: { Authorization: "Bearer biglietto-test" }, body: "glb-test",
  });
  const res = await worker.fetch(req, { ...base, ISTANZE: "99" });
  assert.equal(res.status, 202);
  assert.deepEqual(getRandom.mock.calls[0].arguments, [base.MOTORE, 10]);
  assert.equal(fetch.mock.calls[0].arguments[0], req);
  assert.equal(req.headers.get("Authorization"), "Bearer biglietto-test");
});
