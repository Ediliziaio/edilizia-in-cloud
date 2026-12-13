// node --test scripts/test-programmazione-ai.mjs
// Esegue l'handler Edge compilato, senza connessioni, chiavi o addebiti.
import { build } from "esbuild";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import assert from "node:assert/strict";
const { outputFiles } = await build({
  entryPoints: ["supabase/functions/programmazione-interpreta/index.ts"],
  bundle: true,
  write: false,
  platform: "neutral",
  format: "iife",
  plugins: [
    {
      name: "servizi-simulati",
      setup(ctx) {
        ctx.onResolve(
          { filter: /^https:|\/auth\.ts$|\/openrouterAddebitato\.ts$/ },
          (a) => ({ path: a.path, namespace: "servizi" }),
        );
        ctx.onLoad({ filter: /.*/, namespace: "servizi" }, () => ({
          contents:
            "export const {createClient,requireAuth,requireCompanyAccess,callOpenRouterAddebitato}=servizi;",
        }));
      },
    },
  ],
});
function simulazione({
  quota = true,
  profilo = "A",
  risposta,
  guasto = false,
  stato = 200,
} = {}) {
  let handler;
  const chiamate = [];
  const errore = () => {
    throw new DOMException("timeout", "TimeoutError");
  };
  const servizi = {
    requireAuth: async (req) => {
      if (req.headers.get("authorization") !== "Bearer prova")
        throw new Response(null, { status: 401 });
      return { userId: "u", supabaseAdmin: {} };
    },
    requireCompanyAccess: async (_db, _u, c) => {
      if (c !== "A") throw new Response(null, { status: 403 });
      return { profileCompanyId: profilo };
    },
    createClient: () => ({
      rpc: async (nome, p) => {
        chiamate.push([nome, p.p_company_id]);
        return { data: quota };
      },
    }),
    callOpenRouterAddebitato: async (p, meta) => {
      chiamate.push([
        "testo",
        p.messages.at(-1).content,
        meta.company_id,
        p.maxRetries,
      ]);
      if (guasto) errore();
      return { content: risposta };
    },
  };
  runInNewContext(outputFiles[0].text, {
    servizi,
    Response,
    Request,
    Headers,
    URL,
    Blob,
    FormData,
    AbortSignal,
    console,
    Deno: {
      serve: (fn) => {
        handler = fn;
      },
      env: { get: (k) => (k === "SUPABASE_URL" ? "http://localhost" : "") },
    },
    fetch: async (url, op) => {
      chiamate.push([
        "audio",
        url,
        op.body.get("language"),
        op.body.get("duration_seconds"),
      ]);
      if (guasto) errore();
      return Response.json(risposta ?? { testo: "Porta teli" }, {
        status: stato,
      });
    },
  });
  const post = (body, token = "Bearer prova") =>
    handler(
      new Request("http://localhost", {
        method: "POST",
        headers: { authorization: token, origin: "http://localhost:5173" },
        body: body instanceof FormData ? body : JSON.stringify(body),
      }),
    );
  return { post, chiamate };
}
const nota = { company: "A", testo: "Milano, Porta teli" };
function audio(sec = 6, size = 10, type = "audio/webm", language = "it") {
  const f = new FormData();
  f.append("company", "A");
  f.append("language", language);
  f.append("duration_seconds", String(sec));
  f.append("audio", new Blob([new Uint8Array(size)], { type }), "nota");
  return f;
}
for (const [nome, payload, token, stato] of [
  ["sessione assente", nota, "", 401],
  ["altra azienda", { ...nota, company: "B" }, undefined, 403],
  ["testo vuoto", { ...nota, testo: " " }, undefined, 400],
  ["blocco eccessivo", { ...nota, testo: "a".repeat(1501) }, undefined, 400],
  ["audio troppo breve", audio(2), undefined, 400],
  ["audio troppo lungo", audio(181), undefined, 400],
  ["audio vuoto", audio(3, 0), undefined, 400],
  ["audio oltre 4 MB", audio(6, 4000001), undefined, 400],
  ["formato", audio(6, 10, "text/plain"), undefined, 400],
  ["lingua", audio(6, 10, "audio/webm", "xx"), undefined, 400],
])
  test(nome + " senza prenotare quota", async () => {
    const s = simulazione();
    assert.equal((await s.post(payload, token)).status, stato);
    assert.deepEqual(s.chiamate, []);
  });
test("trascrizione su profilo aziendale diverso", async () => {
  const s = simulazione({ profilo: "B" });
  assert.equal((await s.post(audio())).status, 403);
  assert.deepEqual(s.chiamate, []);
});
for (const payload of [nota, audio()])
  test(
    "quota esaurita prima di invocare " +
      (payload === nota ? "testo" : "audio"),
    async () => {
      const s = simulazione({ quota: false });
      assert.equal((await s.post(payload)).status, 403);
      assert.deepEqual(s.chiamate, [["programmazione_quota", "A"]]);
    },
  );
for (const [nome, op, stato] of [
  ["timeout", { guasto: true }, 503],
  ["JSON non valido", { risposta: "{" }, 503],
  ["nessuna istruzione", { risposta: '{"istruzioni":[]}' }, 422],
  [
    "contenuto inventato",
    { risposta: '{"istruzioni":["Sposta squadra"]}' },
    422,
  ],
  ["testo fedele", { risposta: '{"istruzioni":["Porta teli"]}' }, 200],
])
  test("interpretazione " + nome, async () => {
    const s = simulazione(op),
      r = await s.post(nota);
    assert.equal(r.status, stato);
    assert.deepEqual(s.chiamate, [
      ["programmazione_quota", "A"],
      ["testo", nota.testo, "A", 0],
    ]);
    if (stato === 200)
      assert.deepEqual(await r.json(), { istruzioni: ["Porta teli"] });
  });
for (const [nome, op, stato] of [
  ["timeout", { guasto: true }, 503],
  ["errore provider", { stato: 502 }, 503],
  ["testo vuoto", { risposta: { testo: " " } }, 422],
  ["testo troppo lungo", { risposta: { testo: "x".repeat(16001) } }, 422],
  ["riuscita", {}, 200],
])
  test("trascrizione " + nome, async () => {
    const s = simulazione(op),
      r = await s.post(audio(180, 12, "audio/mp4", "ro"));
    assert.equal(r.status, stato);
    assert.deepEqual(s.chiamate, [
      ["programmazione_quota", "A"],
      [
        "audio",
        "http://localhost/functions/v1/trascrizione-audio",
        "ro",
        "180",
      ],
    ]);
    if (stato === 200)
      assert.deepEqual(await r.json(), { testo: "Porta teli" });
  });
