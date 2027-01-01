import { validateXML } from "@/lib/fatturazione/generateXML";
import { sezioniFatturaXml } from "@/lib/fatturazione/xmlLeggibile";
import { xmlDaFile } from "../../../supabase/functions/_shared/ricevuteOpenapi";
import { splitPredefinito } from "@/lib/fatturazione/fatturaPa";
import { createEmptyRiga } from "@/pages/azienda/fatturazione/editor/useEditorState";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { controlliFatturaSdi } from "../../../supabase/functions/_shared/controlliFatturaSdi";
import { leggiFatturaPA, type LettoreXml } from "../../../supabase/functions/_shared/fatturapaReader";
import { leggiFatturaRicevuta } from "../../../supabase/functions/_shared/fatturaRicevutaXml";
import { leggiFattureXmlStampabili } from "@/lib/fatturazione/fatturaXmlTabellare";
import { erroriXsd } from "../helpers/validaXsdFatturaPa";

const fsm = `<p:FatturaElettronicaSemplificata versione="FSM10" xmlns:p="http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.0">
<FatturaElettronicaHeader>
<DatiTrasmissione><IdTrasmittente><IdPaese>IT</IdPaese><IdCodice>01234567897</IdCodice></IdTrasmittente>
<ProgressivoInvio>12345</ProgressivoInvio><FormatoTrasmissione>FSM10</FormatoTrasmissione><CodiceDestinatario>0000000</CodiceDestinatario></DatiTrasmissione>
<CedentePrestatore><IdFiscaleIVA><IdPaese>IT</IdPaese><IdCodice>01234567897</IdCodice></IdFiscaleIVA>
<Denominazione>APS di prova</Denominazione><Sede><Indirizzo>Via Roma 1</Indirizzo><CAP>00100</CAP><Comune>Roma</Comune><Provincia>RM</Provincia><Nazione>IT</Nazione></Sede>
<RegimeFiscale>RF21</RegimeFiscale></CedentePrestatore>
<CessionarioCommittente><IdentificativiFiscali><CodiceFiscale>RSSMRA80A01H501U</CodiceFiscale></IdentificativiFiscali></CessionarioCommittente>
</FatturaElettronicaHeader>
<FatturaElettronicaBody><DatiGenerali><DatiGeneraliDocumento><TipoDocumento>TD07</TipoDocumento><Divisa>EUR</Divisa>
<Data>2027-01-11</Data><Numero>1</Numero></DatiGeneraliDocumento></DatiGenerali>
<DatiBeniServizi><Descrizione>Servizio A</Descrizione><Importo>40.25</Importo><DatiIVA/><Natura>N2.2</Natura></DatiBeniServizi>
<DatiBeniServizi><Descrizione>Servizio B</Descrizione><Importo>9.75</Importo><DatiIVA/><Natura>N2.2</Natura></DatiBeniServizi>
</FatturaElettronicaBody></p:FatturaElettronicaSemplificata>`;
const parser = new DOMParser() as unknown as LettoreXml;
it("valida il tracciato FSM10 1.0.3 e conserva regime, righe e importi nei lettori", () => {
  expect(xmlDaFile(new TextEncoder().encode(fsm))).toContain("RF21");
  expect(sezioniFatturaXml(fsm).length).toBeGreaterThan(0);
  expect(erroriXsd(fsm, "semplificata")).toEqual([]);
  expect(erroriXsd(fsm.replace("RF21", "RF22"), "semplificata").length).toBeGreaterThan(0);
  expect(leggiFatturaRicevuta(fsm, parser)).toMatchObject({
    cedente_regime_fiscale: "RF21", imponibile_totale: 50, iva_totale: 0, totale_documento: 50,
  });
  expect(leggiFatturaPA(fsm, parser, 0, { convalidaDatiFiscali: true })).toMatchObject({
    cedenteRegimeFiscale: "RF21", cedenteNome: "APS di prova", totale: 50, imposta: 0,
  });
  const [stampabile] = leggiFattureXmlStampabili(fsm);
  expect(stampabile.cedente.join(" ")).toContain("RF21");
  expect(stampabile.righeXml.map(r => r.iva)).toEqual(["N2.2", "N2.2"]);
  expect(leggiFatturaRicevuta(fsm.replace("40.25", "xxx"), parser)).toBeNull();
});

describe("Controlli RF21 condivisi da editor e invio", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-01-11T00:00:00+01:00"));
  });
  afterEach(() => { vi.useRealTimers(); });
  const azienda = { regime_fiscale: "RF21" };
  const doc = { tipo: "fattura", righe: [{ aliquota_iva: "0", natura_iva: "N2_2" }],
    riepilogo_iva: [{ aliquota: 0, natura: "N2.2", imponibile: 50, imposta: 0 }] };
  const errori = (extra = {}) => controlliFatturaSdi({ ...doc, ...extra }, azienda)
    .filter(p => p.severity === "error" && p.field === "regime_fiscale");
  it("propone le righe RF21 senza attivare lo split PA", () => {
    expect(splitPredefinito({ ...azienda, split_payment_pa: true }, { split_payment: true })).toBe(false);
    expect(createEmptyRiga(1, true)).toMatchObject({ aliquota_iva: "0", natura_iva: "N2_2" });
    expect(createEmptyRiga(1).aliquota_iva).toBe("22");
    expect(errori({ causale: ["Regime forfettario L. 190/2014"] })).toHaveLength(1);
    expect(controlliFatturaSdi({ ...doc, causale: ["Regime forfetario art. 86 CTS"] }, { regime_fiscale: "RF19" })
      .some(p => p.field === "regime_fiscale")).toBe(true);
  });
  it("non estende RF19 alle APS e ODV", () => {
    expect(errori()).toEqual([]);
    expect(controlliFatturaSdi({ ...doc, ritenuta_acconto: true }, azienda)
      .some(p => p.field === "ritenuta_acconto")).toBe(false);
    expect(errori({ esigibilita_iva: "S" })).toHaveLength(1);
    expect(errori({ riepilogo_iva: [{ aliquota: 22, imposta: 11 }] })).toHaveLength(1);
    expect(errori({ righe: [{ aliquota_iva: 0, natura_iva: "N6_3" }] })).toHaveLength(1);
    expect(errori({ cassa_previdenziale: true, cassa_aliquota_iva: "22" })).toHaveLength(1);
  });
  it("non anticipa la decorrenza, neanche per il fornitore di TD20", () => {
    vi.setSystemTime(new Date("2027-01-10T22:59:59Z"));
    expect(errori()).toHaveLength(1);
    expect(errori({ tipo: "autofattura", cliente_snapshot: azienda })).toHaveLength(1);
    expect(errori({ tipo: "integrazione_servizi_estero" })).toEqual([]);
  });
});

it("00460 applica il limite di 400 euro a RF21, con le sole deroghe previste", () => {
  expect(validateXML(fsm.replace("40.25", "390.25"))).toEqual([]);
  const oltre = fsm.replace("40.25", "390.26");
  expect(validateXML(oltre)[0].message).toContain("00460");
  for (const regime of ["RF19", "RF20"]) expect(validateXML(oltre.replace("RF21", regime))).toEqual([]);
  const rettifica = oltre.replace("TD07", "TD08").replace("</DatiGenerali>",
    "<DatiFatturaRettificata><NumeroFR>123</NumeroFR><DataFR>2027-01-10</DataFR><ElementiRettificati>Totale</ElementiRettificati></DatiFatturaRettificata></DatiGenerali>");
  expect(erroriXsd(rettifica, "semplificata")).toEqual([]);
  expect(validateXML(rettifica)).toEqual([]);
  expect(leggiFatturaPA(rettifica, parser)?.fattureCollegate).toEqual([{ numero: "123", data: "2027-01-10" }]);
});
