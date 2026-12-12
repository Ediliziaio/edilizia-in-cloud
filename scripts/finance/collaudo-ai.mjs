import { strict as assert } from "node:assert";
import { valuta } from "./valuta-classificazione.mjs";

const campione=Array.from({length:200},(_,i)=>({
  id:String(i),gruppo:["XML","PDF","scansione","nota","SAL"][i%5],
  attesa:"A",proposta:i%4===0 ? null : i%4===1 ? "B" : "A",
  accettata:i%4>=2,costoMicroEuro:i%2 ? 2000 : 0,cache:i%2===0,
  retry:i%10===0?1:0,secondiRevisione:10,sovrascrittura:false,
}));
const r=valuta(campione);
assert.equal(r.SAL.documenti,40);
assert.equal(r.complessivo.precisione,2/3);
assert.equal(r.complessivo.tassoAstensione,0.25);
assert.equal(r.complessivo.euroPerAccettata,0.002);
assert.equal(r.complessivo.retry,20);
assert.equal(r.complessivo.cache,100);
assert.equal(r.complessivo.erroriAccettati,0);
assert.equal(valuta([{...campione[1],accettata:true}]).complessivo.erroriAccettati,1);
assert.equal(valuta([campione[0]]).complessivo.precisione,null);
assert.throws(()=>valuta([campione[0],campione[0]]));
assert.throws(()=>valuta([{...campione[0],costoMicroEuro:-1}]));
console.log("Verificata aritmetica su 200 esiti simulati");
