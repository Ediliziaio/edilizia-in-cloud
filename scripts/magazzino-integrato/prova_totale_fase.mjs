import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { acquistiPerFase } from "../../src/lib/orders/costiFaseDdt.ts";
import { economiaFasi } from "../../src/lib/orders/economiaFasi.ts";

const [prima,dopo]=JSON.parse(readFileSync(0,"utf8"));
assert.deepEqual(prima.acquisti,dopo.acquisti);
assert.equal(prima.acquisti[0].line_total,200);
assert.deepEqual(prima.valori,[]);
assert.equal(dopo.valori.length,1);
for (const [dati,atteso] of [[prima,200],[dopo,220]]) {
  assert.equal(dati.usati,20);
  assert.deepEqual(dati.movimenti,[]);
  const acquisti=acquistiPerFase(dati.acquisti,dati.valori);
  const righe=dati.righe.map(r=>({...r,phase_id:"iniziale"}));
  const posaPerFase=new Map([[righe[0].id,new Map([["posa",dati.usati]])]]);
  const e=economiaFasi({righe,acquisti,posaPerFase,movimenti:dati.movimenti,assegnazioni:[],fasi:[{id:"iniziale"},{id:"posa"}]});
  assert.equal(e.perFase.get("iniziale").consuntivo.materiali,0);
  assert.equal(e.perFase.get("posa").consuntivo.materiali,atteso);
  assert.equal(e.totaleFasi.consuntivo.materiali,atteso);
  assert.equal(e.senzaFase.consuntivo.materiali,0);
}
console.log("PASS 15/65/67 prezzo ordine invariato, 20 consumati, totale fasi 200 poi 220 dopo XML ripetuto");
