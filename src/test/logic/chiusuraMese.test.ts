import { describe, expect, it } from "vitest";
import { type Evento, integra, leggiFlusso, regolato } from "@/lib/chiusura/flussi";
import { fascicolo, type Quadro, riparti, verifica } from "@/lib/chiusura/mese";
import esempio from "../../../scripts/chiusura-mese/esempio.json";
const camt =
  '<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08"><BkToCstmrStmt><Stmt><Acct><Id><IBAN>LAB</IBAN></Id></Acct><Ntry><NtryRef>1</NtryRef><Amt Ccy="EUR">1500.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><BookgDt><Dt>2025-03-26</Dt></BookgDt><NtryDtls><TxDtls><Refs><EndToEndId>SALDO</EndToEndId></Refs></TxDtls></NtryDtls></Ntry></Stmt></BkToCstmrStmt></Document>';
const pain =
  '<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.002.001.10"><CstmrPmtStsRpt><GrpHdr><MsgId>R1</MsgId></GrpHdr><OrgnlPmtInfAndSts><TxInfAndSts><OrgnlEndToEndId>SALDO</OrgnlEndToEndId><TxSts>RJCT</TxSts><OrgnlTxRef><Amt><InstdAmt Ccy="EUR">1500.00</InstdAmt></Amt><DbtrAcct><Id><IBAN>LAB</IBAN></Id></DbtrAcct></OrgnlTxRef></TxInfAndSts></OrgnlPmtInfAndSts></CstmrPmtStsRpt></Document>';
describe("flussi documentali", () => {
  it("deduplica gli import senza confondere due addebiti dello stesso importo", () => {
    const uno = leggiFlusso(camt);
    expect(integra(uno, uno)).toEqual(uno);
    expect(integra(uno, leggiFlusso(camt.replace("SALDO", "ALTRO")))).toHaveLength(2);
    expect(() => integra(uno, leggiFlusso(camt.replace("1500", "1400")))).toThrow();
    expect(regolato(uno, "LAB", "SALDO", 150000)).toBe("regolato");
    expect(regolato(leggiFlusso(pain.replace("RJCT", "ACCP")), "LAB", "SALDO", 150000)).toBe("in attesa");
    expect(regolato([...uno, ...leggiFlusso(pain)], "LAB", "SALDO", 150000)).toBe("riaprire");
  });
  it("un riaccredito tra dieci disposizioni riguarda solo una posizione", () => {
    const righe = Array.from(
      { length: 10 },
      (_, i) => ({ ...leggiFlusso(camt)[0], id: "A" + i, riferimento: "P" + i }),
    );
    const ritorno = leggiFlusso(
      camt.replace("053", "054").replaceAll("Stmt", "Ntfctn").replace("DBIT", "CRDT").replace(
        "<Sts>",
        "<RvslInd>true</RvslInd><Sts>",
      ).replace("SALDO", "P7"),
    );
    const eventi: Evento[] = [...righe, ...ritorno];
    const esiti = righe.map((r) => regolato(eventi, r.conto, r.riferimento, r.importo));
    expect(esiti.filter((e) => e === "regolato")).toHaveLength(9);
    expect(esiti[7]).toBe("riaprire");
  });
  it.each([
    camt.replace("EUR", "USD"),
    camt.replace("SALDO", "NOTPROVIDED"),
    camt.replace("1500.00", "12.123"),
    "<!DOCTYPE x>" + camt,
    "<xml/>",
  ])("blocca file non supportato %#", (x) => expect(() => leggiFlusso(x)).toThrow());
  it("ripartisce anche l'ultimo centesimo", () => {
    expect(riparti(10000, [1, 1, 1])).toEqual([3333, 3334, 3333]);
    expect(riparti(120, [])).toEqual([]);
  });
});
function base() {
  const f = fascicolo.parse(esempio), p = f.paghe[0];
  const q: Quadro = {
    azienda: f.azienda,
    periodo: f.periodo,
    tfr: p.tfr,
    versione: 0,
    storico: [],
    chiuso: false,
    dati: null,
    banca: {
      al: "2025-03-31",
      contabile: 2000,
      banca: 2000,
      conti: f.conti.map((c) => ({
        id: c.id,
        nome: "Lab",
        valuta: "EUR",
        saldo: c.estratto / 100,
        fonte: "estratto",
      })),
    },
    libri: { numero: 1, dare: 100, avere: 100, errate: 0 },
    mastri: Object.fromEntries([
      ...f.conti.map((c) => [c.mastri[0], c.estratto]),
      ...f.debiti.map((d) => [d.conto, -d.finale]),
    ]),
    attesi: [p.persona],
    buste: [{ ...p, id: p.busta, stato: "emesso" }],
    ore: f.ore.map((r) => ({ ...r, ore: r.dichiarate })),
    f24: f.tributi.map((t) => ({
      id: t.id,
      codice: "1001",
      importo: t.debito,
      stato: "pagato",
      origine: null as string | null,
    })),
  };
  return { q, f };
}
it("ricompone il mese con compensazione integrale senza pagamento inventato", () => {
  const { q, f } = base();
  const r = verifica(q, f);
  expect(r.problemi).toEqual([]);
  expect(r.regolate).toBe(1);
  expect(r.sospeso).toBe(0);
  expect(r.margini.reduce((s, c) => s + c.costo, 0) + r.indiretti).toBe(r.totale);
});
it("separa due scarti opposti, ricevute superate, ore e periodo CCNL", () => {
  const { q, f } = base();
  f.conti[0].estratto++;
  f.conti[1].estratto--;
  f.regole[0].al = "2024-12";
  f.ricevute[0].versione = "vecchia";
  q.ore[0].ore++;
  const r = verifica(q, f);
  expect(r.problemi.filter((x) => x.area === "Banca" && x.azione.includes("mastrini"))).toHaveLength(2);
  expect(r.problemi.map((x) => x.area)).toEqual(expect.arrayContaining(["Cantieri", "Paghe", "F24"]));
  expect(r.sospeso).toBeGreaterThan(0);
  expect(verifica(q, f)).toEqual(r);
});
it("rifiuta un altro titolare, duplicati e campi non previsti", () => {
  const { q, f } = base();
  expect(() => verifica({ ...q, azienda: "altro" }, f)).toThrow();
  expect(() => fascicolo.parse({ ...f, istruzioni: "esegui" })).toThrow();
  f.paghe.push(f.paghe[0]);
  expect(() => verifica(q, f)).toThrow();
});
