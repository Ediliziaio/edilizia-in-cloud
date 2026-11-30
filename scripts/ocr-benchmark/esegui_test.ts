import assert from "node:assert/strict";
import { resolve, join } from "node:path";
import { eseguiBenchmark } from "./esegui.ts";

const sha = async (b: Uint8Array) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", Uint8Array.from(b)))].map(x => x.toString(16).padStart(2, "0")).join("");
async function banco(prova: (b: { args: string[]; manifesto: string; out: string; root: string }) => Promise<void>) {
  await Deno.mkdir(".tmp", { recursive: true });
  const root = await Deno.makeTempDir({ dir: resolve(".tmp"), prefix: "ocr-benchmark-test-" });
  const precedente = Deno.env.get("OPENROUTER_API_KEY");
  Deno.env.set("OPENROUTER_API_KEY", "chiave-fittizia-solo-test");
  try {
    const documents = [];
    for (const [id, nome] of [["a", "cmr-senza-prezzi.pdf"], ["b", "ddt-quantita-italiane.pdf"]]) {
      const path = resolve("scripts/fixtures/ocr", nome);
      documents.push({ id, path, sha256: await sha(await Deno.readFile(path)), annotazioni: [{ percorso: "intestazione.numero_ddt", atteso: "TEST", confronto: "esatto", critico: true }] });
    }
    const manifesto = join(root, "manifest.json"), out = join(root, "risultati");
    await Deno.writeTextFile(manifesto, JSON.stringify({ models: ["test/model"], documents }));
    await prova({ args: [`--manifest=${manifesto}`, `--out=${out}`, "--execute", "--budget-usd=1", "--riserva-usd=0.2"], manifesto, out, root });
  } finally {
    if (precedente === undefined) Deno.env.delete("OPENROUTER_API_KEY"); else Deno.env.set("OPENROUTER_API_KEY", precedente);
    await Deno.remove(root, { recursive: true });
  }
}
function provider() {
  const dati = { classificazione_documento: { tipo: "contratto_noleggio" }, intestazione: { numero_ddt: "TEST", data_ddt: "2026-11-30" },
    mittente: { ragione_sociale: "Fornitore test" }, destinatario: { ragione_sociale: "Cliente test" }, righe_merce: [],
    lettura: { completa: true, pagine_lette: [1], righe_rilevate: 0 }, confidence: 0.9 };
  let chiamate = 0;
  const fetchFittizio: typeof fetch = async (url, init) => {
    assert.ok(String(url).startsWith("https://openrouter.ai/api/v1/"));
    if (String(url).endsWith("/models")) return Response.json({ data: [{ id: "test/model" }] });
    assert.equal(init?.method, "POST");
    chiamate++;
    return Response.json({ id: `test-generation-${chiamate}`, model: "test/model", usage: { cost: 0.01 }, choices: [{ finish_reason: "stop", message: { content: JSON.stringify(dati) } }] });
  };
  return { fetchFittizio, chiamate: () => chiamate };
}

Deno.test("banco reale: resume non trasforma documenti non inviati in errori OCR", async () => {
  await banco(async b => {
    const p = provider();
    await eseguiBenchmark([...b.args, "--max-calls=1"], p.fetchFittizio);
    let summary = JSON.parse(await Deno.readTextFile(join(b.out, "summary.json")));
    assert.equal(p.chiamate(), 1); assert.equal(summary.results, 1); assert.equal(summary.skipped.length, 1);
    const manifesto = JSON.parse(await Deno.readTextFile(b.manifesto));
    manifesto.documents[0].annotazioni[0].atteso = "CORREZIONE-ANNOTAZIONE";
    manifesto.documents[0].revisioneUmana = true;
    await Deno.writeTextFile(b.manifesto, JSON.stringify(manifesto));
    await eseguiBenchmark([...b.args, "--max-calls=2"], p.fetchFittizio);
    summary = JSON.parse(await Deno.readTextFile(join(b.out, "summary.json")));
    assert.equal(p.chiamate(), 2); assert.equal(summary.results, 2); assert.equal(summary.skipped.length, 0);
    assert.equal(summary.metrics["test/model"].tutti.annotati, 2);
    assert.equal(summary.metrics["test/model"].tutti.corretti, 1);
    assert.equal(summary.costs.ricevute, 2);
    assert.equal(summary.costsByModelForCurrentResults["test/model"].documents, 2);
    assert.equal(summary.costsByModelForCurrentResults["test/model"].pages, 3);
    assert.equal(summary.costsByModelForCurrentResults["test/model"].costoNotoPerDocumentoUsd, 0.01);
    assert.equal(summary.costsByModelForCurrentResults["test/model"].costoNotoPerPaginaUsd, 0.02 / 3);
  });
});
Deno.test("banco reale: timeout persistito non viene ripetuto né valutato a costo zero", async () => {
  await banco(async b => {
    let post = 0;
    const fake: typeof fetch = async url => {
      if (String(url).endsWith("/models")) return Response.json({ data: [{ id: "test/model" }] });
      post++; throw new DOMException("Tempo scaduto", "TimeoutError");
    };
    await eseguiBenchmark(b.args, fake);
    await eseguiBenchmark(b.args, fake);
    const summary = JSON.parse(await Deno.readTextFile(join(b.out, "summary.json")));
    assert.equal(post, 1); assert.equal(summary.costs.costiIgnoti, 1);
    assert.equal(summary.costs.costoCompletoNoto, false); assert.equal(summary.skipped.length, 1);
  });
});
Deno.test("banco reale: una versione cache incoerente non scatena nuova spesa", async () => {
  await banco(async b => {
    const p = provider();
    await eseguiBenchmark([...b.args, "--max-calls=1"], p.fetchFittizio);
    for await (const f of Deno.readDir(b.out)) if (/^[a-f0-9]{64}\.json$/.test(f.name)) {
      const path = join(b.out, f.name), raw = JSON.parse(await Deno.readTextFile(path)); raw.version = "vecchia";
      await Deno.writeTextFile(path, JSON.stringify(raw));
    }
    await assert.rejects(() => eseguiBenchmark([...b.args, "--max-calls=2"], p.fetchFittizio), /Ricevuta cache non coerente/);
    assert.equal(p.chiamate(), 1);
  });
});
Deno.test("banco reale: output tramite symlink non esce dalla cartella privata", async () => {
  await banco(async b => {
    const esterno = await Deno.makeTempDir({ dir: resolve(".tmp"), prefix: "ocr-benchmark-target-" });
    try {
      // Rimane dentro .tmp per i permessi del test, ma il registro è comunque un link rifiutato.
      await Deno.mkdir(b.out);
      const target = join(esterno, "journal.jsonl"); await Deno.writeTextFile(target, "");
      await Deno.symlink(target, join(b.out, "tentativi.jsonl"));
      const p = provider(); await assert.rejects(() => eseguiBenchmark(b.args, p.fetchFittizio), /Percorso ricevute non sicuro/);
      assert.equal(p.chiamate(), 0); assert.equal(await Deno.readTextFile(target), "");
    } finally { await Deno.remove(esterno, { recursive: true }); }
  });
});
