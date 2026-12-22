import { expect, it } from "vitest";
import { scenarioCantiere, type Vincolo, type Risorse } from "@/lib/orders/scenarioCantiere";
import type { FaseCrono } from "@/lib/orders/cronoprogramma";

const oggi = "2026-12-16";
const fasi = ["a","b"].map(id => ({
  id, previstoInizio: oggi, previstoFine:"2026-12-17", stato:"da_iniziare", avanzamento:0
} as FaseCrono));
const lav = (iso:string) => ![0,6].includes(new Date(iso).getUTCDay()) && iso !== "2026-12-25";
const team = { squadra:["1"], mancanti:0, ordinati:0 };
function sim(v:Record<string,Vincolo>, r:Record<string,Risorse>={}) {
  return scenarioCantiere(fasi, oggi, lav, v, r, new Set([oggi]));
}
it("sospende solo gli esterni e rispetta la precedenza",()=>{
  const plan=sim({a:{esterno:true},b:{dopo:"a"}});
  expect(plan.get("a")?.al).toBe("2026-12-18");
  expect(plan.get("b")?.dal).toBe("2026-12-21");
  expect(sim({}).get("a")?.dal).toBe(oggi);
});
it("evita la doppia assegnazione",()=>{
  expect(sim({},{a:team,b:team}).get("b")?.al).toBe("2026-12-21");
  expect(sim({a:{mezzo:"m"},b:{mezzo:"m"}}).get("b")?.dal).toBe("2026-12-18");
});
it("attende il mezzo e salta chiusure e weekend",()=>{
  const r={a:{...team,mezzoAltrove:true}};
  expect(sim({},r).get("a")?.al).toBe("");
  expect(sim({a:{mezzoDal:"2026-12-24"}},r).get("a")?.al).toBe("2026-12-28");
});
it("non inventa consegne né date dipendenti",()=>{
  const r={a:{...team,ordinati:1}};
  expect(sim({b:{dopo:"a"}},r).get("b")?.al).toBe("");
  expect(sim({a:{materialiDal:"2026-12-21",squadraDal:"2026-12-22"}},r).get("a")?.dal).toBe("2026-12-22");
});
it("segnala i cicli",()=>{
  expect(sim({a:{dopo:"b"},b:{dopo:"a"}}).get("a")?.note.join()).toContain("circolari");
});
