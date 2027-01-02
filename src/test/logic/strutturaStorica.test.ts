import { expect, it } from "vitest";
import { strutturaStorica } from "@/lib/controlloGestione/strutturaStorica";

const ordine = (id: string, work_start_date: string, work_end_date?: string) => ({ id, work_start_date, work_end_date });
const stati = new Set<string>();
it("ripartisce anche i giorni parziali e i costi finiti", () => {
  const x = strutturaStorica([ordine("a","2024-02-01"),ordine("b","2024-02-20","2024-02-29")],
    [{ importo: 2900, al: "2024-02-29" }, { importo: 3100, dal: "2024-03-01" }], "2024-03-03", stati);
  expect(x.perOrdine.get("a")?.totale).toBe(2700);
  expect(x.perOrdine.get("b")?.totale).toBe(500);
});
it("assegna i centesimi una volta sola", () => {
  const x = strutturaStorica(["c","b","a"].map(id => ordine(id,"2026-04-01")), [{ importo: 100 }], "2026-04-30", stati);
  expect(x.perOrdine.get("a")?.totale).toBe(33.34);
  expect([...x.perOrdine.values()].reduce((v,p) => v + Math.round(p.totale! * 100), 0)).toBe(10000);
});
it("Bonarrigo, il secondo cantiere entra il 3 agosto", () => {
  const x = strutturaStorica([ordine("a","2025-05-26","2027-09-30"), ordine("b","2026-08-03","2027-01-06")],
    [{ importo: 9786.13 }], "2026-12-14", stati);
  const a = x.perOrdine.get("a")!;
  expect(a.righe.find(r => r.mese === "2026-07")?.quota).toBe(9786.13);
  expect(a.righe.find(r => r.mese === "2026-08")).toMatchObject({ min: 1, max: 2 });
  expect(a.righe.at(-1)?.giorni).toBe(14);
  expect(a.totale).toBeGreaterThan(150000);
});
it("Vulcano, senza costi non inventa un margine e segnala le date mancanti", () => {
  const ordini = [
    ...Array.from({ length: 87 }, (_, n) => ({ id: "x" + n })),
    ordine("a","2025-06-01","2027-06-30"), ordine("b","2026-07-13","2027-04-13"),
    { ...ordine("c","2026-10-05","2026-11-30"), current_status_id: "fine", percentuale_avanzamento: 25 },
    ordine("d","2026-12-01"), ordine("e","2026-12-01","2026-12-31"),
  ];
  const x = strutturaStorica(ordini, [], "2026-12-14", new Set(["fine"]));
  expect(x.esclusi).toBe(87);
  expect(x.perOrdine.get("c")?.righe.at(-1)?.mese).toBe("2026-11");
  const ipotesi = strutturaStorica(ordini, [{ importo: 3100 }], "2026-12-14", new Set(["fine"]));
  expect(ipotesi.perOrdine.get("d")?.totale).toBe(350);
  expect(x.perOrdine.get("a")?.totale).toBeNull();
});

it("quadra per categoria anche con mesi parziali, costi scaduti e cantieri sovrapposti", () => {
  const x = strutturaStorica([ordine("a","2026-03-01"),ordine("b","2026-03-15"),ordine("c","2026-03-19")],
    [{ importo: 100, categoria: "Affitto" }, { importo: 60, categoria: "Utenze", al: "2026-03-15" },
     { importo: 100, categoria: "Affitto" }], "2026-03-31", stati);
  for (const q of x.perOrdine.values()) {
    expect([...q.voci!.values()].reduce((s,v)=>s+Math.round(v*100),0)).toEqual(Math.round(q.totale!*100));
  }
  expect(x.perOrdine.get("c")!.voci!.has("Utenze")).toBe(false);
});

it("usa il periodo effettivo anche per un cantiere chiuso per data", () => {
  const x = strutturaStorica([ordine("a","2025-10-02","2025-12-03")],
    [{ importo: 900, dal:"2026-01-01" }], "2026-12-21", stati);
  expect(x.perOrdine.get("a")?.periodo).toEqual({dal:"2025-10-02",al:"2025-12-03"});
  expect(x.perOrdine.get("a")?.totale).toBeNull();
});

it("quadra aprile per conto e lascia in azienda i dieci giorni senza commesse",()=>{
 const spese=[{categoria:"Sede",importo:3000,dal:"2026-04-01"},{categoria:"Ufficio",importo:6000,dal:"2026-04-01"}];
 const lavori=[ordine("A","2026-04-01"),ordine("B","2026-04-11"),ordine("C","2026-04-21")];
 const leggi=(n:number)=>strutturaStorica(lavori.slice(n),spese,"2026-04-30",stati);
 const abc=leggi(0);
 expect([...abc.perOrdine.values()].map(q=>q.totale)).toEqual([5500,2500,1000]);
 for(const s of spese)expect([...abc.perOrdine.values()].reduce((v,q)=>v+Math.round(q.voci!.get(s.categoria)!*100),0)).toBe(s.importo*100);
 expect(leggi(1).quadrature.at(-1)).toMatchObject({origine:9000,attribuito:6000,azienda:3000,scarto:0,giorniScoperti:10});
 expect(leggi(3).quadrature.at(-1)).toMatchObject({origine:9000,attribuito:0,azienda:9000,scarto:0,giorniScoperti:30});
});

it("pondera le quote solo nei giorni condivisi e conserva i centesimi",()=>{
  const a = {...ordine("a","2026-04-01"),total_amount:100};
  const b = {...ordine("b","2026-04-16"),total_amount:300};
  const calcola = (valore:number|null)=>strutturaStorica([a,{...b,total_amount:valore}],
    [{importo:3000.01,id:"spesa"}],"2026-04-30",stati,[],undefined,"valore").perOrdine;
  expect(calcola(300).get("a")?.totale).toBe(1875.01);
  expect(calcola(300).get("b")?.totale).toBe(1125);
  expect(calcola(null).get("b")?.totale).toBe(750);
  expect(calcola(0).get("a")?.totale).toBe(2250.01);
});
