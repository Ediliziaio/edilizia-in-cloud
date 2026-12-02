import { describe, expect, it } from "vitest";
import { confrontoOreFase, type AssegnazioneOreFase } from "@/lib/personale/hrConfrontoOre";
const row = (planned: number | null, actual: number | null, person = "p1"): AssegnazioneOreFase => ({ id: person, source: "employee", employee_id: person, hours: actual, planned_hours: planned });
describe("ore previste ed effettive dalle fonti native", () => {
  it("confronta 20/18,40/48,30/25 e chiude 90/91 senza confondere euro e ore", () => {
    const values = [[20,18],[40,48],[30,25]].map(([planned,actual]) => confrontoOreFase([row(planned,actual)]));
    expect(values.map(v=>v.deltaHours)).toEqual([-2,8,-5]);
    const total = confrontoOreFase([row(20,18,"a"),row(40,48,"b"),row(30,25,"c")]);
    expect(total).toMatchObject({ plannedHours:90,actualHours:91,deltaHours:1,overBudget:true });
  });
  it("il dettaglio assorbe la stessa persona, senza sommare due volte il piano", () => {
    const result = confrontoOreFase([row(12,10), row(4,3,"p2")], {ore:10,orePerPersona:new Map([["p1",10]])});
    expect(result).toMatchObject({plannedHours:16,actualHours:13,deltaHours:-3});
    expect(confrontoOreFase([row(8,10)],{ore:10,orePerPersona:new Map([["p1",10]])}).plannedHours).toBe(10);
  });
  it("un piano dettagliato può coprire una vecchia assegnazione senza ore previste",()=>{
    expect(confrontoOreFase([row(null,8)],{ore:10,orePerPersona:new Map([["p1",10]])})).toMatchObject({plannedHours:10,missingBudgets:0});
  });
  it("budget mancante o parziale resta ignoto, zero esplicito è confrontabile",()=>{
    expect(confrontoOreFase([row(null,8)])).toMatchObject({plannedHours:null,deltaHours:null,overBudget:false});
    expect(confrontoOreFase([row(10,8),row(null,3,"p2")])).toMatchObject({knownPlannedHours:10,plannedHours:null});
    expect(confrontoOreFase([row(0,8)])).toMatchObject({plannedHours:0,deltaHours:8,overBudget:true});
  });
  it("le ditte sono a misura/SAL: non si trasformano le loro quantità in ore interne",()=>{
    expect(confrontoOreFase([row(10,8),{...row(100,50,"sub"),source:"team"}]).actualHours).toBe(8);
  });
  it("non duplica righe con stesso identificativo e conserva micro-ore",()=>{
    const part=row(0.333333,0.666667);
    expect(confrontoOreFase([part,part])).toMatchObject({plannedHours:0.333333,actualHours:0.666667,deltaHours:0.333334});
  });
  it("non inventa un consuntivo o un piano se i dati sono invalidi",()=>{
    expect(confrontoOreFase([row(10,null)])).toMatchObject({actualHours:null,deltaHours:null});
    expect(confrontoOreFase([row(10,8)],{ore:NaN,orePerPersona:new Map()})).toMatchObject({plannedHours:null,deltaHours:null});
    expect(confrontoOreFase([row(-1,8)]).plannedHours).toBeNull();
  });
});
