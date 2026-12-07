import { describe, expect, it } from "vitest";
import { eMerce, tipoRigaFattura } from "../../../supabase/functions/_shared/tipoRigaFattura";
import { leggiFatturaRicevuta } from "../../../supabase/functions/_shared/fatturaRicevutaXml";
import type { LettoreXml } from "../../../supabase/functions/_shared/fatturapaReader";

const tipo = (r: Parameters<typeof tipoRigaFattura>[0], citaDdt = false) => tipoRigaFattura(r, citaDdt).tipo;
const base = { prezzo_unitario: 10, imponibile: 10 };

describe("tipoRigaFattura", () => {
  it("riga di sole parole (importo zero) è descrittiva", () => {
    expect(tipo({ descrizione: "DDT n. 123 del 02/12", prezzo_unitario: 0, imponibile: 0 })).toBe("descrittiva");
  });

  it("sconti: tipo SC/PR/AB, importo negativo o parole di storno", () => {
    expect(tipo({ ...base, descrizione: "Cemento", tipo_cessione: "SC" })).toBe("sconto");
    expect(tipo({ descrizione: "Reso merce", prezzo_unitario: -5, imponibile: -5 })).toBe("sconto");
    expect(tipo({ ...base, descrizione: "Abbuono di fine anno" })).toBe("sconto");
    expect(tipo({ ...base, descrizione: "Sconto merce", quantita: 1, unita_misura: "NR" })).toBe("sconto");
    expect(tipo({ ...base, descrizione: "Sale 20gr *SCONTO PARTICOLARE DEL 50%*", quantita: 1, unita_misura: "NR", codice_articolo: "S1" })).toBe("merce");
  });

  it("spese: AC, spese d'incasso, bolli, bollette", () => {
    expect(tipo({ ...base, descrizione: "Varie", tipo_cessione: "AC" })).toBe("spesa");
    expect(tipo({ ...base, descrizione: "Spese incasso RIBA" })).toBe("spesa");
    expect(tipo({ ...base, descrizione: "Imposta di bollo" })).toBe("spesa");
    expect(tipo({ ...base, descrizione: "Energia fascia F1", quantita: 320, unita_misura: "kWh" })).toBe("spesa");
    expect(tipo({ ...base, descrizione: "Corr. uplift F3", quantita: 3, unita_misura: "euro/kWh" })).toBe("spesa");
    expect(tipo({ ...base, descrizione: "SUPER Unlimited dal 01/09/2026 al 30/09/2026", quantita: 4 })).toBe("spesa");
    expect(tipo({ ...base, descrizione: "Gasolio; AB123CD", quantita: 50, unita_misura: "LT" })).toBe("spesa");
    expect(tipo({ ...base, descrizione: "ADDEBITO SPESE DI INCASSO", quantita: 1, unita_misura: "NR" })).toBe("spesa");
    expect(tipo({ ...base, descrizione: "DISTANZIATORE INCASSO DA 78", quantita: 28, unita_misura: "ML", codice_articolo: "30DIS" })).toBe("merce");
    expect(tipo({ ...base, descrizione: "KIT di SERVIZIO LAVAZZA", quantita: 1, unita_misura: "NR", codice_articolo: "SC0700" })).toBe("merce");
    expect(tipo({ ...base, descrizione: "Kit pulizia e manutenzione", quantita: 1, unita_misura: "PZ", codice_articolo: "K1" })).toBe("merce");
    expect(tipo({ ...base, descrizione: "FILTRO GASOLIO", quantita: 1, unita_misura: "NR", codice_articolo: "F1" })).toBe("merce");
  });

  it("bancali e vuoti a rendere sono cauzione, ma un sacco da 25 kg no", () => {
    expect(tipo({ ...base, descrizione: "Bancale EPAL", quantita: 2, unita_misura: "pz" })).toBe("cauzione");
    expect(tipo({ ...base, descrizione: "Pallet 25 sacchi kg 25 malta", quantita: 1, unita_misura: "pz" })).not.toBe("cauzione");
  });

  it("servizi: dalle parole o dall'unità di misura", () => {
    expect(tipo({ ...base, descrizione: "Trasporto in cantiere", quantita: 1, unita_misura: "nr" })).toBe("servizio");
    expect(tipo({ ...base, descrizione: "Pompaggio calcestruzzo", quantita: 3, unita_misura: "pz" })).toBe("servizio");
    expect(tipo({ ...base, descrizione: "Operaio specializzato", quantita: 8, unita_misura: "ore" })).toBe("servizio");
    expect(tipo({ ...base, descrizione: "Escavatore 3,5 t", quantita: 2, unita_misura: "gg" })).toBe("servizio");
    expect(tipo({ ...base, descrizione: "Impermeabilizzazione terrazzo", quantita: 1, unita_misura: "a corpo" })).toBe("servizio");
    // «Documento di trasporto n. 12» è un riferimento, non un trasporto.
    expect(tipo({ ...base, descrizione: "Documento di trasporto nr.173 - 06/07/26", quantita: null })).toBe("da_decidere");
  });

  it("merce: quantità e unità, con bolla citata o con codice", () => {
    expect(tipo({ ...base, descrizione: "Cemento 32,5 R", quantita: 40, unita_misura: "sc" }, true)).toBe("merce");
    expect(tipo({ ...base, descrizione: "Tondino B450C d.12", quantita: 300, unita_misura: "kg", codice_articolo: "TON12" })).toBe("merce");
    expect(tipo({ ...base, descrizione: "Tondino B450C d.12", quantita: 300, unita_misura: "kg" })).toBe("merce_probabile");
  });

  it("senza quantità o senza unità decide la persona", () => {
    expect(tipo({ ...base, descrizione: "Materiale vario", quantita: null })).toBe("da_decidere");
    expect(tipo({ ...base, descrizione: "Materiale vario", quantita: 3 })).toBe("da_decidere");
    expect(tipo({ ...base, descrizione: "Angolare alluminio 20x10", quantita: 3 }, true)).toBe("merce_probabile");
  });

  it("eMerce: solo merce e merce probabile", () => {
    expect(eMerce("merce")).toBe(true);
    expect(eMerce("merce_probabile")).toBe(true);
    for (const t of ["servizio", "spesa", "sconto", "cauzione", "descrittiva", "da_decidere", undefined] as const) expect(eMerce(t)).toBe(false);
  });
});

describe("il parser segna tipo e quantità mancante", () => {
  const xml = `<?xml version="1.0"?><FatturaElettronica><FatturaElettronicaHeader>
    <CedentePrestatore><DatiAnagrafici><IdFiscaleIVA><IdPaese>IT</IdPaese><IdCodice>01234567890</IdCodice></IdFiscaleIVA>
    <Anagrafica><Denominazione>Fornitore</Denominazione></Anagrafica></DatiAnagrafici></CedentePrestatore>
    <CessionarioCommittente><DatiAnagrafici><IdFiscaleIVA><IdCodice>09876543210</IdCodice></IdFiscaleIVA></DatiAnagrafici></CessionarioCommittente>
    </FatturaElettronicaHeader><FatturaElettronicaBody>
    <DatiGenerali><DatiGeneraliDocumento><TipoDocumento>TD01</TipoDocumento><Data>2026-12-01</Data><Numero>7</Numero></DatiGeneraliDocumento>
    <DatiDDT><NumeroDDT>55</NumeroDDT><DataDDT>2026-11-30</DataDDT></DatiDDT></DatiGenerali>
    <DatiBeniServizi>
      <DettaglioLinee><NumeroLinea>1</NumeroLinea><Descrizione>Cemento 32,5</Descrizione><Quantita>40.00</Quantita><UnitaMisura>SC</UnitaMisura><PrezzoUnitario>5</PrezzoUnitario><PrezzoTotale>200</PrezzoTotale><AliquotaIVA>22</AliquotaIVA></DettaglioLinee>
      <DettaglioLinee><NumeroLinea>2</NumeroLinea><Descrizione>Trasporto</Descrizione><PrezzoUnitario>50</PrezzoUnitario><PrezzoTotale>50</PrezzoTotale><AliquotaIVA>22</AliquotaIVA></DettaglioLinee>
      <DettaglioLinee><NumeroLinea>3</NumeroLinea><TipoCessionePrestazione>SC</TipoCessionePrestazione><Descrizione>Sconto</Descrizione><PrezzoUnitario>-10</PrezzoUnitario><PrezzoTotale>-10</PrezzoTotale><AliquotaIVA>22</AliquotaIVA></DettaglioLinee>
      <DatiRiepilogo><AliquotaIVA>22</AliquotaIVA><ImponibileImporto>240</ImponibileImporto><Imposta>52.8</Imposta></DatiRiepilogo>
    </DatiBeniServizi></FatturaElettronicaBody></FatturaElettronica>`;

  it("merce con bolla, servizio senza quantità (resta 1 ma segnato), sconto", () => {
    const f = leggiFatturaRicevuta(xml, new DOMParser() as unknown as LettoreXml);
    expect(f).not.toBeNull();
    const [a, b, c] = f!.righe;
    expect(a).toMatchObject({ tipo_riga: "merce", quantita: 40, unita_misura: "SC" });
    expect(a.quantita_assente).toBeUndefined();
    expect(b).toMatchObject({ tipo_riga: "servizio", quantita: 1, quantita_assente: true });
    expect(c).toMatchObject({ tipo_riga: "sconto", tipo_cessione: "SC" });
  });
});
