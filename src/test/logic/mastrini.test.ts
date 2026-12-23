import { describe, expect, it } from "vitest";
import { chiaveSoggetto, conSoggetti, contoAPartite, htmlMastrino, mastrino, partitario, type EsitoPartite } from "@/lib/contabilita/mastrini";
import type { ContoContabile, Scrittura } from "@/lib/contabilita/libroGiornale";

const clienti: ContoContabile = {
  id: "clienti", codice: "05.01", descrizione: "Crediti verso clienti", natura: "attivo", sezione_cee: "SPA",
  voce_cee: "C.II.1", mastro_id: null, movimentabile: true, attivo: true,
};

const s = (numero: number, data: string, righe: Array<[string, number, number, string | null]>): Scrittura => ({
  id: `s${numero}`, esercizio: 2026, numero, data_registrazione: data, causale: "Prova", descrizione: null,
  documento_numero: null, documento_data: null, origine: "manuale", storno_di: null,
  contabilita_righe: righe.map(([c, d, a, descr], i) => ({ riga: i + 1, conto_id: c, dare: d, avere: a, descrizione: descr })),
});

const scritture = [
  s(2, "2026-02-10", [["banca", 100, 0, null], ["clienti", 0, 100, "Pagamento Rossi Srl"]]),
  s(1, "2026-01-05", [["clienti", 122, 0, "ROSSI SRL"], ["ricavi", 0, 100, null], ["iva", 0, 22, null]]),
  s(3, "2026-01-20", [["clienti", 50, 0, "Bianchi  spa"], ["ricavi", 0, 50, null]]),
].map(r => ({ ...r, soggetto_id: r.numero === 3 ? "bianchi" : "rossi" }));

describe("mastrino", () => {
  it("mette i movimenti in ordine di data col saldo progressivo", () => {
    const m = mastrino(scritture, "clienti");
    expect(m.movimenti.map((x) => [x.data, x.saldo])).toEqual([["2026-01-05", 122], ["2026-01-20", 172], ["2026-02-10", 72]]);
    expect(m.saldo).toBe(72);
  });
  it("filtra un soggetto solo", () => {
    expect(mastrino(scritture, "clienti", "id:rossi").saldo).toBe(22);
  });
});

describe("partitario", () => {
  it("riconosce lo stesso soggetto scritto in modi diversi", () => {
    expect(chiaveSoggetto("Pagamento Rossi Srl")).toBe("ROSSI SRL");
    expect(chiaveSoggetto("Bianchi  spa")).toBe("BIANCHI SPA");
    expect(chiaveSoggetto(null)).toBe("SENZA NOME");
  });
  it("divide il conto per soggetto, dal saldo più grande", () => {
    expect(partitario(scritture, "clienti").map((p) => [p.soggetto, p.saldo, p.movimenti])).toEqual([
      ["BIANCHI SPA", 50, 1],
      ["ROSSI SRL", 22, 2],
    ]);
  });
  it("sa quali conti hanno le partite", () => {
    expect(contoAPartite(clienti)).toBe(true);
    expect(contoAPartite({ codice: "2010000000", descrizione: "FORNITORI (DA FATTURE RICEVUTE)", codice_standard: "13.04" })).toBe(true);
    expect(contoAPartite({ codice: "30.01", descrizione: "Acquisto materiali", codice_standard: null })).toBe(false);
  });
  it("stampa il mastrino con il saldo", () => {
    const html = htmlMastrino({ azienda: { ragione_sociale: "Prova srl" }, scritture, conto: clienti, dal: "2026-01-01", al: "2026-12-31" });
    expect(html).toContain("Mastrino 05.01");
    expect(html).toContain("72,00");
  });
});

it("separa gli omonimi e raggruppa pagamenti e fatture con la stessa identità",()=>{
 const docs=[
  {...s(1,"2026-01-01",[["clienti",100,0,"EDIL SRL"]]),soggetto_id:"cliente-1"},
  {...s(2,"2026-01-02",[["clienti",0,100,"Edil S.R.L."]]),soggetto_id:"cliente-2"},
  {...s(3,"2026-01-03",[["clienti",0,30,"Incasso altra ragione sociale"]]),soggetto_id:"cliente-1"},
 ];
 const partite=partitario(docs,"clienti");
 expect(new Set(partite.map(p=>p.soggetto)).size).toBe(2);
 expect(partite.map(p=>p.saldo)).toEqual([-100,70]);
 for(const p of partite) expect(mastrino(docs,"clienti",p.chiave).saldo).toBe(p.saldo);
});

it("due scritture manuali senza identità non si compensano per somiglianza del nome", () => {
  const manuali = [
    s(1,"2026-01-01",[["clienti",100,0,"EDIL SRL"]]),
    s(2,"2026-01-02",[["clienti",0,100,"Edil S.R.L."]]),
  ];
  const righe = partitario(manuali, "clienti");
  expect(righe.map(r => r.saldo).sort((a,b) => a-b)).toEqual([-100,100]);
  expect(righe.every(r => !r.identificata)).toBe(true);
  for (const r of righe) expect(mastrino(manuali,"clienti",r.chiave).saldo).toBe(r.saldo);
});

// 22/12/2026: di chi è una riga lo dice il database, dalla partita IVA o dalla scheda del documento.
describe("i partitari con l'identità letta dal database", () => {
  const vuoto: EsitoPartite = { scritture: {}, soggetti: {}, riporto: [] };
  const documento = (numero: number, data: string, dare: number, avere: number, descrizione: string, extra: Partial<Scrittura> = {}): Scrittura =>
    ({ ...s(numero, data, [["clienti", dare, avere, descrizione]]), origine: "fattura_emessa", origine_id: `doc-${numero}`, ...extra });

  it("fattura e incasso con due diciture diverse finiscono nella stessa partita, col nome dell'anagrafica", () => {
    const righe = conSoggetti([documento(1, "2026-01-01", 100, 0, "EDIL. ALFA"), documento(2, "2026-02-01", 0, 60, "bonifico alfa costr.", { origine: "incasso" })],
      { ...vuoto, scritture: { s1: "id:alfa", s2: "id:alfa" }, soggetti: { "id:alfa": "Edil Alfa S.r.l." } });
    expect(partitario(righe, "clienti")).toMatchObject([{ chiave: "id:alfa", soggetto: "EDIL ALFA SRL", identificata: true, movimenti: 2, saldo: 40 }]);
  });

  it("chi si conosce solo per nome resta una partita a sé, non identificata", () => {
    const righe = conSoggetti([documento(1, "2026-01-01", 100, 0, "Rossi"), documento(2, "2026-02-01", 50, 0, "Rossi")],
      { ...vuoto, scritture: { s1: "id:rossi", s2: "nome:rossi" }, soggetti: { "id:rossi": "Rossi", "nome:rossi": "Rossi" } });
    expect(partitario(righe, "clienti").map((p) => [p.chiave, p.identificata, p.saldo])).toEqual([["id:rossi", true, 100], ["nome:rossi", false, 50]]);
  });

  it("uno storno chiude la partita di quello che storna, con e senza identità", () => {
    const noto = [documento(1, "2026-01-01", 100, 0, "Alfa"), documento(2, "2026-02-01", 0, 100, "Storno", { origine: "storno", origine_id: null, storno_di: "s1" })];
    expect(partitario(conSoggetti(noto, { ...vuoto, scritture: { s1: "id:alfa" } }), "clienti")).toMatchObject([{ chiave: "id:alfa", saldo: 0, movimenti: 2 }]);
    expect(partitario(conSoggetti(noto, vuoto), "clienti")).toMatchObject([{ saldo: 0, movimenti: 2, identificata: false }]);
  });

  it("l'apertura dell'anno dopo si divide per soggetto senza cambiare il totale del conto", () => {
    const apertura = { ...s(1, "2026-01-01", [["clienti", 300, 0, "Apertura conti"], ["banca", 50, 0, null]]), origine: "apertura" };
    const riporto = [{ conto_id: "clienti", chiave: "id:alfa", nome: "Alfa Srl", saldo: 320 }, { conto_id: "clienti", chiave: "id:beta", nome: "Beta Spa", saldo: -20 }];
    const righe = conSoggetti([apertura, documento(2, "2026-01-10", 0, 320, "Incasso", { origine: "incasso" })], { ...vuoto, scritture: { s2: "id:alfa" }, riporto });
    expect(partitario(righe, "clienti").map((p) => [p.soggetto, p.saldo])).toEqual([["BETA SPA", -20], ["ALFA SRL", 0]]);
    expect(mastrino(righe, "clienti").saldo).toBe(-20);
    expect(mastrino(righe, "banca").saldo).toBe(50);
  });

  it("se il riporto non torna col conto, la differenza resta in una riga sua", () => {
    const apertura = { ...s(1, "2026-01-01", [["clienti", 300, 0, "Apertura conti"]]), origine: "apertura" };
    const righe = conSoggetti([apertura], { ...vuoto, riporto: [{ conto_id: "clienti", chiave: "id:alfa", nome: "Alfa Srl", saldo: 280 }] });
    expect(partitario(righe, "clienti").map((p) => p.saldo)).toEqual([280, 20]);
    expect(mastrino(righe, "clienti").saldo).toBe(300);
  });

  it("un'apertura stornata non si divide, e senza risposta del database resta tutto com'è", () => {
    const apertura = { ...s(1, "2026-01-01", [["clienti", 300, 0, "Apertura conti"]]), origine: "apertura", stornata: true };
    expect(conSoggetti([apertura], { ...vuoto, riporto: [{ conto_id: "clienti", chiave: "id:alfa", nome: "Alfa", saldo: 300 }] })[0].contabilita_righe).toHaveLength(1);
    expect(conSoggetti(scritture, null)).toEqual(scritture);
  });
});
