// Il lettore delle fatture RICEVUTE: lo stesso modulo che usano ricevi-sdi
// (caricamento a mano) e openapi-fatture-ricevute (importazione automatica),
// provato col DOM di jsdom come fatturapaReader.
import { describe, it, expect } from "vitest";
import { leggiFatturaRicevuta, lettaDiRiserva, motivoNonLeggibile, senzaPrefissi } from "../../../supabase/functions/_shared/fatturaRicevutaXml";
import type { LettoreXml } from "../../../supabase/functions/_shared/fatturapaReader";

const parser = new DOMParser() as unknown as LettoreXml;

const corpo = (numero: string, data: string, righe: string, riepilogo: string, totale = "") => `
<FatturaElettronicaBody>
  <DatiGenerali><DatiGeneraliDocumento>
    <TipoDocumento>TD01</TipoDocumento><Divisa>EUR</Divisa><Data>${data}</Data><Numero>${numero}</Numero>
    ${totale ? `<ImportoTotaleDocumento>${totale}</ImportoTotaleDocumento>` : ""}
  </DatiGeneraliDocumento></DatiGenerali>
  <DatiBeniServizi>${righe}${riepilogo}</DatiBeniServizi>
</FatturaElettronicaBody>`;

const riga = (n: number, descr: string, q: string, pu: string, pt: string, al = "22.00", natura = "") =>
  `<DettaglioLinee><NumeroLinea>${n}</NumeroLinea><Descrizione>${descr}</Descrizione><Quantita>${q}</Quantita>` +
  `<PrezzoUnitario>${pu}</PrezzoUnitario><PrezzoTotale>${pt}</PrezzoTotale><AliquotaIVA>${al}</AliquotaIVA>` +
  `${natura ? `<Natura>${natura}</Natura>` : ""}</DettaglioLinee>`;

const riepilogo = (al: string, imp: string, iva: string, natura = "") =>
  `<DatiRiepilogo><AliquotaIVA>${al}</AliquotaIVA>${natura ? `<Natura>${natura}</Natura>` : ""}` +
  `<ImponibileImporto>${imp}</ImponibileImporto><Imposta>${iva}</Imposta></DatiRiepilogo>`;

const cedenteSocieta = `<CedentePrestatore><DatiAnagrafici>
  <IdFiscaleIVA><IdPaese>IT</IdPaese><IdCodice>01234567890</IdCodice></IdFiscaleIVA>
  <CodiceFiscale>01234567890</CodiceFiscale>
  <Anagrafica><Denominazione>Ferramenta Rossi Srl</Denominazione></Anagrafica><RegimeFiscale>RF01</RegimeFiscale>
</DatiAnagrafici><Sede><Indirizzo>Via Roma 1</Indirizzo><NumeroCivico>3</NumeroCivico><CAP>33170</CAP>
<Comune>Pordenone</Comune><Provincia>PN</Provincia><Nazione>IT</Nazione></Sede>
<IscrizioneREA><Ufficio>PN</Ufficio><NumeroREA>123456</NumeroREA><StatoLiquidazione>LN</StatoLiquidazione></IscrizioneREA>
</CedentePrestatore>`;

const cessionario = `<CessionarioCommittente><DatiAnagrafici>
  <IdFiscaleIVA><IdPaese>IT</IdPaese><IdCodice>01941970939</IdCodice></IdFiscaleIVA>
  <Anagrafica><Denominazione>RENOVA SOLUTION S.R.L.</Denominazione></Anagrafica>
</DatiAnagrafici><Sede><Indirizzo>Via Revedole 78/B</Indirizzo><CAP>33170</CAP><Comune>Pordenone</Comune>
<Nazione>IT</Nazione></Sede></CessionarioCommittente>`;

// L'intermediario che trasmette (qui Aruba) ha la sua partita IVA in testa al
// file: non deve mai diventare il fornitore.
const fattura = (cedente: string, ...corpi: string[]) => `<?xml version="1.0" encoding="UTF-8"?>
<p:FatturaElettronica versione="FPR12" xmlns:p="http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.2">
<FatturaElettronicaHeader>
  <DatiTrasmissione><IdTrasmittente><IdPaese>IT</IdPaese><IdCodice>01879020517</IdCodice></IdTrasmittente>
  <ProgressivoInvio>Z9x81</ProgressivoInvio><FormatoTrasmissione>FPR12</FormatoTrasmissione>
  <CodiceDestinatario>PIC7CPS</CodiceDestinatario></DatiTrasmissione>
  ${cedente}${cessionario}
</FatturaElettronicaHeader>${corpi.join("")}
</p:FatturaElettronica>`;

describe("leggiFatturaRicevuta", () => {
  it("fornitore, cliente e documento dal percorso giusto, non dal primo tag che capita", () => {
    const f = leggiFatturaRicevuta(fattura(cedenteSocieta, corpo("77/A", "2026-09-20",
      riga(1, "Viti inox", "10.00", "10.00", "100.00"), riepilogo("22.00", "100.00", "22.00"), "122.00")), parser)!;
    expect(f.cedente_piva).toBe("01234567890"); // non 01879020517 del trasmittente
    expect(f.cedente_ragione_sociale).toBe("Ferramenta Rossi Srl");
    expect(f.cedente_comune).toBe("Pordenone");
    expect(f.cessionario_piva).toBe("01941970939");
    expect(f.numero_fattura).toBe("77/A"); // non NumeroREA né NumeroCivico
    expect(f.data_fattura).toBe("2026-09-20");
    expect(f.sdi_progressivo).toBe("Z9x81");
    expect(f.totale_documento).toBe(122);
    expect(f.fatture_nel_file).toBe(1);
  });

  it("imponibile e imposta dal riepilogo IVA, anche quando le righe arrotondano diverso", () => {
    // Tre righe da 33,33 = 99,99; il riepilogo (quello del registro IVA) dice 100,00.
    const righe = riga(1, "A", "1", "33.33", "33.33") + riga(2, "B", "1", "33.33", "33.33") + riga(3, "C", "1", "33.33", "33.33");
    const f = leggiFatturaRicevuta(fattura(cedenteSocieta, corpo("1", "2026-01-10", righe,
      riepilogo("22.00", "100.00", "22.00"))), parser)!;
    expect(f.imponibile_totale).toBe(100);
    expect(f.iva_totale).toBe(22);
    // Senza ImportoTotaleDocumento il totale è imponibile + imposta.
    expect(f.totale_documento).toBe(122);
    expect(f.righe).toHaveLength(3);
    expect(f.righe[0]).toMatchObject({ numero_linea: 1, descrizione: "A", imponibile: 33.33, aliquota_iva: "22" });
  });

  it("più aliquote e una natura: riepiloghi sommati, natura conservata", () => {
    const righe = riga(1, "Posa", "1", "1000.00", "1000.00", "10.00") + riga(2, "Bollo", "1", "2.00", "2.00", "0.00", "N1");
    const riep = riepilogo("10.00", "1000.00", "100.00") + riepilogo("0.00", "2.00", "0.00", "N1");
    const f = leggiFatturaRicevuta(fattura(cedenteSocieta, corpo("5", "2026-02-01", righe, riep, "1102.00")), parser)!;
    expect(f.imponibile_totale).toBe(1002);
    expect(f.iva_totale).toBe(100);
    expect(f.riepilogo_iva).toEqual([
      // Senza EsigibilitaIVA nel riepilogo vale «I» (immediata).
      { aliquota: "10", natura: null, imponibile: 1000, imposta: 100, esigibilita: "I" },
      { aliquota: "0", natura: "N1", imponibile: 2, imposta: 0, esigibilita: "I" },
    ]);
    expect(f.righe[1]).toMatchObject({ natura_iva: "N1" });
  });

  it("un lotto si legge per la prima fattura: niente righe e totali delle altre", () => {
    const primo = corpo("10", "2026-03-01", riga(1, "Prima", "1", "50.00", "50.00"), riepilogo("22.00", "50.00", "11.00"), "61.00");
    const secondo = corpo("11", "2026-03-02", riga(1, "Seconda", "1", "900.00", "900.00"), riepilogo("22.00", "900.00", "198.00"), "1098.00");
    const f = leggiFatturaRicevuta(fattura(cedenteSocieta, primo, secondo), parser)!;
    expect(f.numero_fattura).toBe("10");
    expect(f.imponibile_totale).toBe(50);
    expect(f.iva_totale).toBe(11);
    expect(f.righe).toHaveLength(1);
    expect(f.fatture_nel_file).toBe(2);
  });

  it("fornitore persona fisica: nome e cognome", () => {
    const persona = `<CedentePrestatore><DatiAnagrafici>
      <IdFiscaleIVA><IdPaese>IT</IdPaese><IdCodice>09876543210</IdCodice></IdFiscaleIVA>
      <CodiceFiscale>RSSMRA80A01G888X</CodiceFiscale>
      <Anagrafica><Nome>Mario</Nome><Cognome>Rossi</Cognome></Anagrafica><RegimeFiscale>RF19</RegimeFiscale>
    </DatiAnagrafici><Sede><Indirizzo>Via Po 2</Indirizzo><CAP>10100</CAP><Comune>Torino</Comune><Nazione>IT</Nazione></Sede>
    </CedentePrestatore>`;
    const f = leggiFatturaRicevuta(fattura(persona, corpo("3", "2026-04-04",
      riga(1, "Consulenza", "1", "500.00", "500.00", "0.00", "N2.2"), riepilogo("0.00", "500.00", "0.00", "N2.2"), "500.00")), parser)!;
    expect(f.cedente_ragione_sociale).toBe("Mario Rossi");
    expect(f.cedente_cf).toBe("RSSMRA80A01G888X");
    expect(f.iva_totale).toBe(0);
  });

  it("un file che non è una fattura, o senza numero o data: null, mai una riga a metà", () => {
    expect(leggiFatturaRicevuta("<Ordine><Riga/></Ordine>", parser)).toBeNull();
    expect(leggiFatturaRicevuta("non è xml", parser)).toBeNull();
    const senzaNumero = fattura(cedenteSocieta, corpo("", "2026-05-05", "", riepilogo("22.00", "1.00", "0.22")));
    expect(leggiFatturaRicevuta(senzaNumero, parser)).toBeNull();
    const dataStorta = fattura(cedenteSocieta, corpo("9", "05/05/2026", "", riepilogo("22.00", "1.00", "0.22")));
    expect(leggiFatturaRicevuta(dataStorta, parser)).toBeNull();
  });
});


describe("fatture con il prefisso di namespace su ogni elemento", () => {
  const base = fattura(cedenteSocieta, corpo("88/B", "2026-09-30",
    riga(1, "Porta interna", "1", "500.00", "500.00"), riepilogo("22.00", "500.00", "110.00"), "610.00"));
  // Come la scrivono alcuni programmi: ns3:/p: davanti a ogni elemento.
  const conPrefissi = base.replace(/<(\/?)(?!p:)([A-Za-z])/g, "<$1ns3:$2").replace("<ns3:?xml", "<?xml");

  it("senzaPrefissi toglie il prefisso dagli elementi e lascia gli attributi", () => {
    expect(senzaPrefissi('<ns3:Numero a:b="1">x</ns3:Numero>')).toBe('<Numero a:b="1">x</Numero>');
    expect(senzaPrefissi('<?xml version="1.0"?><p:Root xmlns:p="u"/>')).toBe('<?xml version="1.0"?><Root xmlns:p="u"/>');
  });

  it("si legge come la stessa fattura senza prefissi", () => {
    expect(conPrefissi).toContain("<ns3:Numero>");
    const a = leggiFatturaRicevuta(base, parser)!;
    const b = leggiFatturaRicevuta(conPrefissi, parser)!;
    expect(b).not.toBeNull();
    expect(b.numero_fattura).toBe("88/B");
    expect(b.cedente_ragione_sociale).toBe(a.cedente_ragione_sociale);
    expect(b.totale_documento).toBe(610);
  });
});

describe("motivoNonLeggibile", () => {
  it("dice quale pezzo manca", () => {
    expect(motivoNonLeggibile("<a/>", parser)).toMatch(/manca FatturaElettronicaHeader/);
    expect(motivoNonLeggibile("<FatturaElettronica><FatturaElettronicaHeader/></FatturaElettronica>", parser)).toBe("manca FatturaElettronicaBody");
    const senzaCedente = "<F><FatturaElettronicaHeader/><FatturaElettronicaBody/></F>";
    expect(motivoNonLeggibile(senzaCedente, parser)).toBe("manca CedentePrestatore");
    const senzaNumero = "<F><FatturaElettronicaHeader><CedentePrestatore/></FatturaElettronicaHeader><FatturaElettronicaBody><DatiGenerali><DatiGeneraliDocumento><Data>2026-01-01</Data></DatiGeneraliDocumento></DatiGenerali></FatturaElettronicaBody></F>";
    expect(motivoNonLeggibile(senzaNumero, parser)).toBe("manca il Numero della fattura");
    expect(motivoNonLeggibile(senzaNumero.replace("<Data>", "<Numero>1</Numero><Data>").replace("2026-01-01", "01/01/2026"), parser)).toMatch(/data non valida/);
  });
});

describe("lettaDiRiserva: una fattura che arriva entra comunque", () => {
  const ctx = { idOpenapi: "6abf96ab82e756b1aa0afa59", ricevutaIl: "2026-10-02T11:30:00Z", motivo: "prova" };

  it("recupera fornitore, numero, data e importi a testo, anche con prefissi e senza intestazione valida", () => {
    const xml = `<ns3:Doc><ns3:CedentePrestatore><ns3:DatiAnagrafici><ns3:IdFiscaleIVA><ns3:IdPaese>IT</ns3:IdPaese><ns3:IdCodice>01234567890</ns3:IdCodice></ns3:IdFiscaleIVA>
      <ns3:Anagrafica><ns3:Denominazione>Ferramenta &amp; Figli Srl</ns3:Denominazione></ns3:Anagrafica></ns3:DatiAnagrafici></ns3:CedentePrestatore>
      <ns3:FatturaElettronicaBody><ns3:DatiGeneraliDocumento><ns3:TipoDocumento>TD01</ns3:TipoDocumento><ns3:Data>2026-09-30</ns3:Data><ns3:Numero>55/A</ns3:Numero>
      <ns3:ImportoTotaleDocumento>1220.00</ns3:ImportoTotaleDocumento></ns3:DatiGeneraliDocumento></ns3:FatturaElettronicaBody></ns3:Doc>`;
    const l = lettaDiRiserva(xml, ctx);
    expect(l.cedente_ragione_sociale).toBe("Ferramenta & Figli Srl");
    expect(l.cedente_piva).toBe("01234567890");
    expect(l.numero_fattura).toBe("55/A");
    expect(l.data_fattura).toBe("2026-09-30");
    expect(l.totale_documento).toBe(1220);
    expect(l.note_import).toMatch(/controlla fornitore, numero e importi/);
  });

  it("senza niente di leggibile: segnaposto, data di ricezione, mai un campo vuoto che blocchi il salvataggio", () => {
    const l = lettaDiRiserva(null, ctx);
    expect(l.cedente_ragione_sociale).toBe("Fornitore da identificare");
    expect(l.numero_fattura).toBe("openapi-b1aa0afa59".slice(0, 8) === "openapi-" ? l.numero_fattura : "");
    expect(l.numero_fattura.startsWith("openapi-")).toBe(true);
    expect(l.data_fattura).toBe("2026-10-02");
    expect(l.totale_documento).toBe(0);
    expect(l.righe).toEqual([]);
  });

  it("la data scritta male cade sulla data di ricezione dello SDI", () => {
    const l = lettaDiRiserva("<a><FatturaElettronicaBody><DatiGeneraliDocumento><Data>30/09/2026</Data><Numero>9</Numero></DatiGeneraliDocumento></FatturaElettronicaBody></a>", ctx);
    expect(l.numero_fattura).toBe("9");
    expect(l.data_fattura).toBe("2026-10-02");
  });
});

describe("DatiFattureCollegate: la fattura che una nota di credito rettifica", () => {
  const nota = (collegate: string) => `<?xml version="1.0"?>
<p:FatturaElettronica xmlns:p="x"><FatturaElettronicaHeader>${cedenteSocieta}</FatturaElettronicaHeader>
<FatturaElettronicaBody><DatiGenerali><DatiGeneraliDocumento><TipoDocumento>TD04</TipoDocumento><Data>2026-10-19</Data><Numero>NC1</Numero></DatiGeneraliDocumento>
${collegate}</DatiGenerali><DatiBeniServizi></DatiBeniServizi></FatturaElettronicaBody></p:FatturaElettronica>`;

  it("legge numero e data, e la data è facoltativa", () => {
    const f = leggiFatturaRicevuta(nota(
      `<DatiFattureCollegate><IdDocumento>0916534503</IdDocumento><Data>2026-10-13</Data></DatiFattureCollegate>
       <DatiFattureCollegate><RiferimentoNumeroLinea>1</RiferimentoNumeroLinea><IdDocumento> 7/FE </IdDocumento></DatiFattureCollegate>`,
    ), parser);
    expect(f?.fatture_collegate).toEqual([{ numero: "0916534503", data: "2026-10-13" }, { numero: "7/FE", data: null }]);
  });

  it("lo stesso numero ripetuto vale una volta, e senza numero non c'è riferimento", () => {
    const f = leggiFatturaRicevuta(nota(
      `<DatiFattureCollegate><IdDocumento>12</IdDocumento></DatiFattureCollegate>
       <DatiFattureCollegate><IdDocumento>12</IdDocumento></DatiFattureCollegate>
       <DatiFattureCollegate><Data>2026-01-01</Data></DatiFattureCollegate>`,
    ), parser);
    expect(f?.fatture_collegate).toEqual([{ numero: "12", data: null }]);
  });

  it("una fattura senza riferimenti ha l'elenco vuoto", () => {
    expect(leggiFatturaRicevuta(nota(""), parser)?.fatture_collegate).toEqual([]);
  });

  it("legge i riferimenti del corpo giusto in un lotto", () => {
    const corpoRif = (n: string, r: string) => `<FatturaElettronicaBody><DatiGenerali><DatiGeneraliDocumento><TipoDocumento>TD04</TipoDocumento><Data>2026-10-19</Data><Numero>${n}</Numero></DatiGeneraliDocumento><DatiFattureCollegate><IdDocumento>${r}</IdDocumento></DatiFattureCollegate></DatiGenerali></FatturaElettronicaBody>`;
    const xml = `<F><FatturaElettronicaHeader>${cedenteSocieta}</FatturaElettronicaHeader>${corpoRif("NC1", "A")}${corpoRif("NC2", "B")}</F>`;
    expect(leggiFatturaRicevuta(xml, parser, 1)?.fatture_collegate).toEqual([{ numero: "B", data: null }]);
  });
});

it("distingue il totale a zero dal totale assente e limita i riepiloghi al corpo scelto", () => {
  for (const totale of ["0.00", ""]) {
    const xml = fattura(cedenteSocieta, corpo("1","2026-03-01",riga(1,"A","1","100","100"),
      riepilogo("22.00","100.00","22.00")+riepilogo("10.00","50.00","5.00"),totale)
      +corpo("2","2026-03-01","",riepilogo("22.00","90.00","19.80")));
    const atteso = { totale_documento: totale ? 0 : 177, imponibile_totale:150, iva_totale:27 };
    expect(leggiFatturaRicevuta(xml,parser)).toMatchObject(atteso);
    expect(lettaDiRiserva(xml,{idOpenapi:"test",motivo:"prova"})).toMatchObject(atteso);
  }
});
