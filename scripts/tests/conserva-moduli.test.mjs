import { test } from "node:test";
import assert from "node:assert/strict";
import { precedente } from "../conserva-moduli.mjs";

test("solo una build riuscita dello stesso repository su main", () => {
  const r={head_repository:{full_name:"test/repo"},id:8,event:"push",head_branch:"main",conclusion:"success",head_sha:"a".repeat(40)};
  assert.equal(precedente([{...r,id:12},{...r,head_repository:{full_name:"altro/repo"}},{...r,event:"pull_request"},{...r,conclusion:"failure"},{...r,head_branch:"dev"},r],10,"test/repo"),r);
  assert.equal(precedente([{...r,conclusion:"failure"}],10,"test/repo",id=>id===8).id,8);
  assert.equal(precedente([{...r,event:"workflow_dispatch"}],10,"test/repo").id,8);
});

test("senza filtro nell'elenco, una corsa ancora in esecuzione non conta", () => {
  const riuscita = {id:8,conclusion:"success",event:"push",head_branch:"main",head_sha:"a".repeat(40),head_repository:{full_name:"test/repo"}};
  assert.equal(precedente([{...riuscita,id:9,conclusion:null},riuscita],10,"test/repo",()=>true).id,8);
});
