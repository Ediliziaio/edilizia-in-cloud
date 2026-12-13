import { describe, expect, it } from "vitest";
import { confrontaOriginaliFattura } from "../../../supabase/functions/_shared/confrontoOriginaliFattura";
const xml = `<?xml version="1.0" encoding="UTF-8"?><p:FatturaElettronica xmlns:p="http://ivaservizi.agenziaentrate.gov.it/docs/xsd/fatture/v1.2"><FatturaElettronicaHeader><CedentePrestatore><DatiAnagrafici><IdFiscaleIVA><IdPaese>IT</IdPaese><IdCodice>12345678901</IdCodice></IdFiscaleIVA><Anagrafica><Denominazione>Impresa</Denominazione></Anagrafica></DatiAnagrafici></CedentePrestatore><CessionarioCommittente><DatiAnagrafici><IdFiscaleIVA><IdPaese>IT</IdPaese><IdCodice>10987654321</IdCodice></IdFiscaleIVA><Anagrafica><Denominazione>Cliente</Denominazione></Anagrafica></DatiAnagrafici></CessionarioCommittente></FatturaElettronicaHeader><FatturaElettronicaBody><DatiGenerali><DatiGeneraliDocumento><TipoDocumento>TD01</TipoDocumento><Divisa>EUR</Divisa><Data>2026-03-18</Data><Numero>2026/114</Numero><ImportoTotaleDocumento>1220.00</ImportoTotaleDocumento></DatiGeneraliDocumento></DatiGenerali><DatiBeniServizi><DettaglioLinee><NumeroLinea>1</NumeroLinea><Descrizione>Materiali</Descrizione><PrezzoTotale>1000.00</PrezzoTotale><AliquotaIVA>22.00</AliquotaIVA></DettaglioLinee><DatiRiepilogo><AliquotaIVA>22.00</AliquotaIVA><ImponibileImporto>1000.00</ImponibileImporto><Imposta>220.00</Imposta></DatiRiepilogo></DatiBeniServizi></FatturaElettronicaBody></p:FatturaElettronica>`;
const dati = { numero: "2026/114", data: "2026-03-18", tipoSdi: "TD01", cedentePiva: "12345678901", clientePiva: "10987654321", imponibile: 1000, imposta: 220, totale: 1220 };
const bytes = (s: string) => new TextEncoder().encode(s);
describe("Confronto prudente degli originali", () => {
 it("calcola un digest solo per gli stessi byte e dati fiscali corrispondenti", async () => {
  expect((await confrontaOriginaliFattura(bytes(xml), bytes(xml), 0, dati, dati)).digestSha256).toMatch(/^[a-f0-9]{64}$/);
 });
 it("rifiuta file diversi, indice non verificato, dati discordanti e intestatario mancante", async () => {
  await expect(confrontaOriginaliFattura(bytes(xml), bytes(xml + " "), 0, dati, dati)).rejects.toThrow();
  await expect(confrontaOriginaliFattura(bytes(xml), bytes(xml), null, dati, dati)).rejects.toThrow();
  await expect(confrontaOriginaliFattura(bytes(xml), bytes(xml), 0, dati, { ...dati, totale: 1221 })).rejects.toThrow();
  await expect(confrontaOriginaliFattura(bytes(xml), bytes(xml), 0, dati, { ...dati, clientePiva: "" })).rejects.toThrow();
 });
 it("rifiuta multicorpo anche se i byte dei due originali coincidono", async () => {
  const body = xml.match(/<FatturaElettronicaBody>[\s\S]*?<\/FatturaElettronicaBody>/)![0];
  const multi = xml.replace(body, body + body);
  await expect(confrontaOriginaliFattura(bytes(multi), bytes(multi), 0, dati, dati)).rejects.toThrow(/multicorpo/);
 });
});
