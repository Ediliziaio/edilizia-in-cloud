import { expect, it } from "vitest";
import { righeEsportazione } from "@/lib/campo/esportaRapportini";
import { preparaConsulente, preparaTitolare } from "@/lib/personale/hrMensileExport";
import type { DailyHoursLine, DailyHoursUnassigned } from "@/lib/orders/dailyHours";
import { anomalieCella, type CellaMensile, type RigaMensile } from "@/lib/personale/hrMensile";

it("riporta 24 ore per tre persone dove ore personali dell’autore sono zero", () => {
  const exportCommessa = righeEsportazione([{
    data_lavoro: "2026-10-12", stato: "approvato", ore_lavorate: 0,
    presenze: [{ employee_id: "a", ore: 8 }, { employee_id: "b", ore: 8 }, { employee_id: "c", ore: 8 }],
  }]);
  expect(exportCommessa.righe[0][3]).toBe(24);
});

it("il titolare vede anche le quote anonime e il costo rimane incompleto", () => {
  const righe=[{orderId:"c",hours:8,pending:false,cost:200}] as DailyHoursLine[];
  const anonimi=[{orderId:"c",hours:8,pending:false}] as DailyHoursUnassigned[];
  expect(preparaTitolare(righe,new Map(),true,anonimi).dati[0])
    .toMatchObject({confermate:"16",costo:"",stato:"Da valorizzare"});
});

it("rettificare il flag non nasconde 23 ore di lavoro più 4 di permesso", () => {
  const cella={giornata:{data:"2026-10-10",stato:"permesso",ore_lavorate:23,ore_straordinario:0,ore_previste:8,anomalia:false},
    richieste:[{tipo:"permesso",stato:"approvata",data_inizio:"2026-10-10",data_fine:"2026-10-10",ore_richieste:4}],
    timbrature:[],oreCantiere:[]} as unknown as CellaMensile;
  expect(anomalieCella(cella,"2026-11-01")).toContain("Ore ordinarie e permessi superiori al previsto");
  const righe=[{persona:{nome:"Anna",cognome:"Rossi"},celle:new Map([["2026-10-10",cella]])}] as RigaMensile[];
  expect(preparaConsulente(righe,"2026-11-01").dati[0].verifica).toBe("Da verificare");
  cella.giornata!.ore_lavorate=4;
  expect(preparaConsulente(righe,"2026-11-01").dati[0].verifica).toBe("");
});

it("distingue costo incompleto da zero e non serializza costi senza autorizzazione", () => {
  const comune = { orderId: "c", hours: 8, pending: false } as DailyHoursLine;
  const righe = [{ ...comune, cost: 412 }, { ...comune, cost: null }];
  expect(preparaTitolare(righe, new Map(), true).dati[0]).toMatchObject({ confermate: "16", costo: "", stato: "Da valorizzare" });
  const senzaCosti = preparaTitolare(righe, new Map(), false);
  expect(senzaCosti.dati[0]).toEqual({ commessa: "c", confermate: "16", attesa: "0" });
  expect(senzaCosti.colonne.map(colonna => colonna.key)).not.toContain("costo");
});

it("il CSV distingue le ore approvate, in attesa e le sole timbrature", () => {
  const celle = new Map([
    ["2026-10-10", { richieste: [], timbrature: [], oreCantiere: [{ hours: 8, pending: true }] }],
    ["2026-10-11", { richieste: [], timbrature: [], oreCantiere: [{ hours: 8, pending: false }] }],
    ["2026-10-12", { richieste: [], timbrature: [{ data_evento: "2026-10-12" }], oreCantiere: [] }],
  ] as [string, Partial<CellaMensile>][]);
  const righe = [{ persona: { nome: "A", cognome: "B" }, celle }] as RigaMensile[];
  expect(preparaConsulente(righe, "2026-11-01").dati).toMatchObject([
    { totale: "", cantiere: "0", attesa: "8" },
    { totale: "", cantiere: "8", attesa: "0" },
    { totale: "", cantiere: "", attesa: "" },
  ]);
});
