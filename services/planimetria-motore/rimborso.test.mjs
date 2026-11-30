import assert from "node:assert/strict";
import { test } from "node:test";
import { segnalaRenderFallito } from "./rimborso.mts";
import { firmaValida, testoEsito } from "../../shared/planimetrie/bigliettoMotore.ts";

const segreto = "solo-fixture-di-test-non-una-credenziale-reale";
const base = { segreto, url: "https://fixture.example/esito", biglietto: "ticket-di-prova", pausa: async () => {} };

test("la callback firma l'esito e attende la conferma del registro", async () => {
  let ricevuto;
  assert.equal(await segnalaRenderFallito({ ...base, invia: async (url, opzioni) => {
    assert.equal(url, base.url); ricevuto = JSON.parse(opzioni.body);
    assert.equal(opzioni.redirect, "error");
    return Response.json({ rimborso: "refunded" });
  } }), true);
  assert.equal(ricevuto.biglietto, base.biglietto); assert.equal(ricevuto.azione, "esito");
  assert.equal(await firmaValida(segreto, testoEsito(base.biglietto, "fallito"), ricevuto.firma), true);
});

test("il retry di un errore temporaneo mantiene il medesimo esito idempotente", async () => {
  const corpi = []; let chiamate = 0;
  assert.equal(await segnalaRenderFallito({ ...base, invia: async (_url, opzioni) => {
    corpi.push(opzioni.body);
    return ++chiamate === 1 ? new Response("temporaneo", { status: 503 }) : Response.json({ rimborso: "already_refunded" });
  } }), true);
  assert.equal(chiamate, 2); assert.equal(corpi[0], corpi[1]);
});

for (const [nome, risposta] of [
  ["HTTP fallito", () => new Response("non confermato", { status: 500 })],
  ["JSON non valido", () => new Response("non JSON")],
  ["esito skipped", () => Response.json({ rimborso: "skipped" })],
  ["assenza esito", () => Response.json({ ok: true })],
]) test(nome + ": non dichiara rimborso, al massimo tre chiamate", async () => {
  let chiamate = 0;
  assert.equal(await segnalaRenderFallito({ ...base, invia: async () => { chiamate++; return risposta(); } }), false);
  assert.equal(chiamate, 3);
});

test("eccezioni di trasporto non espongono credenziali o corpo e sono limitate", async () => {
  let chiamate = 0;
  assert.equal(await segnalaRenderFallito({ ...base, invia: async () => { chiamate++; throw new Error("dettaglio-da-non-propagare"); } }), false);
  assert.equal(chiamate, 3);
});

test("configurazione mancante: non invia richieste", async () => {
  let chiamate = 0; const invia = async () => { chiamate++; return Response.json({ rimborso: "refunded" }); };
  assert.equal(await segnalaRenderFallito({ ...base, url: "", invia }), false);
  assert.equal(await segnalaRenderFallito({ ...base, segreto: "corto", invia }), false);
  assert.equal(chiamate, 0);
});
