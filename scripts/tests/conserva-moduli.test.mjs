import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, symlinkSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { conservaModuli, precedente } from "../conserva-moduli.mjs";

test("solo una build riuscita dello stesso repository su main", () => {
  const r={head_repository:{full_name:"test/repo"},id:8,event:"push",head_branch:"main",conclusion:"success",head_sha:"a".repeat(40)};
  assert.equal(precedente([{...r,id:12},{...r,head_repository:{full_name:"altro/repo"}},{...r,event:"pull_request"},{...r,conclusion:"failure"},{...r,head_branch:"dev"},r],10,"test/repo"),r);
});
test("aggiunge il modulo della scheda già aperta senza sostituire i file nuovi", t => {
  const tmp=mkdtempSync(join(tmpdir(),"moduli-eic-"));
  t.after(()=>rmSync(tmp,{recursive:true,force:true}));
  const [a,b]=["old","new"].map(d=>join(tmp,d));
  for (const d of [a,b]) mkdirSync(join(d,"assets-cb3"),{recursive:true});
  for (const name of ["companyRoutes-DAjSbHdj.js","old-00000000.css","index.html","_worker.js","main-11111111.js.map","entry-abcdefgh.js"])
    writeFileSync(join(a,"assets-cb3",name),"vecchio");
  symlinkSync("index.html",join(a,"assets-cb3","link-12345678.js"));
  writeFileSync(join(b,"assets-cb3","entry-abcdefgh.js"),"nuovo");
  assert.throws(()=>conservaModuli(a,b,2),/budget/);
  assert.equal(conservaModuli(a,b),2);
  assert.equal(readFileSync(join(b,"assets-cb3","entry-abcdefgh.js"),"utf8"),"nuovo");
  assert.equal(readdirSync(join(b,"assets-cb3")).length,3);
  assert.equal(conservaModuli(a,b),0);
});
