import test from "node:test";
import assert from "node:assert/strict";
import {
  parseAction,
  termRequest,
  validTerms,
} from "../../supabase/functions/gare-pilot-tools/tools.ts";
import { searchTed } from "../../supabase/functions/gare-pilot-tools/ted.mjs";

test("autorizza solo operazioni predefinite, ignora payload estranei", () => {
  const query = "CY=ITA";
  const ted = { query, action: "ted-search", scope: "ACTIVE", page: 1 };
  assert.deepEqual(
    parseAction({ ...ted, company_id: "altra", url: "altro" }),
    ted,
  );
  for (
    const arg of [{ scope: "all" }, { page: 101 }, { page: 0 }, { page: 1.5 }, {
      query: "X",
    }, { action: "delete" }]
  ) {
    assert.equal(parseAction({ ...ted, ...arg }), null);
  }
  assert.equal(parseAction({ action: "terms", query: "a".repeat(201) }), null);
});
test("nessuna scrittura o chiamata TED senza fonte abilitata della stessa azienda", async () => {
  for (
    const source of [{ enabled: false, key: "TED", company_id: "a" }, {
      enabled: true,
      key: "TED",
      company_id: "b",
    }, { enabled: true, key: "ALTRO", company_id: "a" }]
  ) {
    await assert.rejects(
      searchTed(null, { companyId: "a" }, source, {}),
      /Fonte TED non abilitata/,
    );
  }
});
test("il modello riceve solo la domanda e restituisce termini, mai istruzioni o codice", () => {
  const input = parseAction({
    query: "Quale cauzione?",
    action: "terms",
    document: "testo riservato",
  });
  const request = termRequest(input.query, "openrouter/free");
  assert.equal(JSON.stringify(request).includes("testo riservato"), false);
  assert.deepEqual(validTerms('{"terms":["Cauzione","garanzia","cauzione"]}'), [
    "cauzione",
    "garanzia",
  ]);
  for (
    const terms of [[], ["<html>"], ["https://sito"], Array(7).fill("test"), [
      1,
    ]]
  ) assert.throws(() => validTerms(JSON.stringify({ terms })));
});
