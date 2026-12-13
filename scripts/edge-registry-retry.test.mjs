import test from "node:test";
import assert from "node:assert/strict";
import { limiteRegistro } from "./edge-registry-retry.mjs";

test("ritenta solo la limitazione del registro Docker", () => {
  for (const stderr of ["toomanyrequests", "429 Too Many Requests", "Rate exceeded"]) {
    assert.equal(limiteRegistro({ status: 125, stderr }), true);
    assert.equal(limiteRegistro({ status: 1, stderr }), false);
    assert.equal(limiteRegistro({ status: 125, stderr, error: new Error("timeout") }), false);
  }
  assert.equal(limiteRegistro({ status: 125, stderr: "permission denied" }), false);
});
