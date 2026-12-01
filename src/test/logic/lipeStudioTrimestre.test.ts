// La comunicazione LIPE del I trimestre 2026 di Edilizia Scavolo (azienda mensile: tre
// moduli, credito che si riporta da un mese all'altro), confrontata col file che lo
// studio ha davvero trasmesso, `IT01827210707_LI_E2610.xml`.
//
// Il file dello studio è riportato qui sotto com'è, tranne il codice fiscale
// dell'intermediario: è quello di una persona e non entra nel repository, al suo posto
// c'è un codice di prova (lo stesso nel nostro file e nel loro).
//
// Differenze note, NON corrette (relazione dell'incarico L7):
// - noi chiediamo il dichiarante quando il contribuente è una società, e lo scriviamo
//   in Intestazione (CodiceFiscaleDichiarante, CodiceCarica) e nel frontespizio
//   (CFDichiarante, CodiceCaricaDichiarante); lo studio non lo scrive, e il file è
//   passato. Il confronto qui sotto toglie quei quattro elementi e un test a parte
//   dice che ci sono;
// - dichiarazioni di namespace (loro anche cm, tm, sc, non usate), «utf-8» minuscolo
//   con BOM, a capo e rientri: forma, non contenuto.
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { validaCodiceFiscale } from "@/lib/fatturazione/validazioniAnagrafiche";
import { xmlLipe, type ComunicazioneLipe, type RighiLipe } from "@/lib/contabilita/lipeXml";

const INTERMEDIARIO = "50000020581";

const STUDIO = `\ufeff<?xml version="1.0" encoding="utf-8"?>
<iv:Fornitura xmlns:cm="urn:www.agenziaentrate.gov.it:specificheTecniche:common" xmlns:tm="urn:www.agenziaentrate.gov.it:specificheTecniche:telent:v1" xmlns:sc="urn:www.agenziaentrate.gov.it:specificheTecniche:sco:common" xmlns:iv="urn:www.agenziaentrate.gov.it:specificheTecniche:sco:ivp">
  <iv:Intestazione>
    <iv:CodiceFornitura>IVP18</iv:CodiceFornitura>
  </iv:Intestazione>
  <iv:Comunicazione identificativo="00001">
    <iv:Frontespizio>
      <iv:CodiceFiscale>01827210707</iv:CodiceFiscale>
      <iv:AnnoImposta>2026</iv:AnnoImposta>
      <iv:PartitaIVA>01827210707</iv:PartitaIVA>
      <iv:FirmaDichiarazione>1</iv:FirmaDichiarazione>
      <iv:CFIntermediario>${INTERMEDIARIO}</iv:CFIntermediario>
      <iv:ImpegnoPresentazione>2</iv:ImpegnoPresentazione>
      <iv:DataImpegno>08052026</iv:DataImpegno>
      <iv:FirmaIntermediario>1</iv:FirmaIntermediario>
      <iv:IdentificativoProdSoftware>04228480408</iv:IdentificativoProdSoftware>
    </iv:Frontespizio>
    <iv:DatiContabili>
      <iv:Modulo>
        <iv:NumeroModulo>1</iv:NumeroModulo>
        <iv:Mese>1</iv:Mese>
        <iv:TotaleOperazioniAttive>353704,03</iv:TotaleOperazioniAttive>
        <iv:TotaleOperazioniPassive>232685,20</iv:TotaleOperazioniPassive>
        <iv:IvaEsigibile>44376,29</iv:IvaEsigibile>
        <iv:IvaDetratta>50572,52</iv:IvaDetratta>
        <iv:IvaCredito>6196,23</iv:IvaCredito>
        <iv:ImportoACredito>6196,23</iv:ImportoACredito>
      </iv:Modulo>
      <iv:Modulo>
        <iv:NumeroModulo>2</iv:NumeroModulo>
        <iv:Mese>2</iv:Mese>
        <iv:TotaleOperazioniAttive>237316,86</iv:TotaleOperazioniAttive>
        <iv:TotaleOperazioniPassive>233727,01</iv:TotaleOperazioniPassive>
        <iv:IvaEsigibile>40345,71</iv:IvaEsigibile>
        <iv:IvaDetratta>48664,94</iv:IvaDetratta>
        <iv:IvaCredito>8319,23</iv:IvaCredito>
        <iv:CreditoPeriodoPrecedente>6196,23</iv:CreditoPeriodoPrecedente>
        <iv:ImportoACredito>14515,46</iv:ImportoACredito>
      </iv:Modulo>
      <iv:Modulo>
        <iv:NumeroModulo>3</iv:NumeroModulo>
        <iv:Mese>3</iv:Mese>
        <iv:TotaleOperazioniAttive>254290,48</iv:TotaleOperazioniAttive>
        <iv:TotaleOperazioniPassive>188335,86</iv:TotaleOperazioniPassive>
        <iv:IvaEsigibile>40863,51</iv:IvaEsigibile>
        <iv:IvaDetratta>40282,38</iv:IvaDetratta>
        <iv:IvaDovuta>581,13</iv:IvaDovuta>
        <iv:CreditoPeriodoPrecedente>14515,46</iv:CreditoPeriodoPrecedente>
        <iv:ImportoACredito>13934,33</iv:ImportoACredito>
      </iv:Modulo>
    </iv:DatiContabili>
  </iv:Comunicazione>
</iv:Fornitura>`;

/** Righi VP di un mese: VP6 e VP14 si ricavano come li ricava la liquidazione. */
function mese(vp2: number, vp3: number, vp4: number, vp5: number, vp8: number): RighiLipe {
  const cent = (n: number) => Math.round(n * 100);
  const vp6 = cent(vp4) - cent(vp5);
  const vp14 = vp6 - cent(vp8);
  return {
    vp2, vp3, vp4, vp5,
    vp6_debito: Math.max(vp6, 0) / 100, vp6_credito: Math.max(-vp6, 0) / 100,
    vp7: 0, vp8, vp9: 0, vp10: 0, vp11: 0, vp12: 0, vp13: 0, vp13_metodo: null,
    vp14_debito: Math.max(vp14, 0) / 100, vp14_credito: Math.max(-vp14, 0) / 100,
  };
}

const gennaio = mese(353704.03, 232685.2, 44376.29, 50572.52, 0);
const febbraio = mese(237316.86, 233727.01, 40345.71, 48664.94, gennaio.vp14_credito);
const marzo = mese(254290.48, 188335.86, 40863.51, 40282.38, febbraio.vp14_credito);

const comunicazione: ComunicazioneLipe = {
  anno: 2026,
  codiceFiscale: "01827210707",
  partitaIva: "01827210707",
  // Lo chiede il nostro controllo per una società; lo studio non lo scrive (vedi in testa).
  cfDichiarante: "RSSMRA80A01H501U",
  codiceCarica: "1",
  cfIntermediario: INTERMEDIARIO,
  impegnoPresentazione: 2,
  dataImpegno: "2026-05-08",
  identificativoProdSoftware: "04228480408",
  moduli: [{ mese: 1, righi: gennaio }, { mese: 2, righi: febbraio }, { mese: 3, righi: marzo }],
};

const NOSTRO = () => xmlLipe(comunicazione, new Date("2026-05-10T10:00:00Z"));
const DICHIARANTE = new Set(["CodiceFiscaleDichiarante", "CodiceCarica", "CFDichiarante", "CodiceCaricaDichiarante"]);

/** Ogni elemento iv:, in ordine, col suo valore (vuoto per i contenitori) e gli attributi. */
const elementi = (xml: string) =>
  [...xml.matchAll(/<iv:(\w+)((?:\s+[\w:]+="[^"]*")*)\s*>([^<]*)/g)].map(([, nome, attr, testo]) => ({
    nome,
    // Le dichiarazioni di namespace sono forma: si tolgono, l'identificativo resta.
    attributi: [...attr.matchAll(/([\w:]+)="([^"]*)"/g)].filter(([, k]) => !k.startsWith("xmlns")).map(([, k, v]) => `${k}=${v}`).join(" "),
    valore: testo.trim(),
  }));

describe("I trimestre 2026, Edilizia Scavolo: il nostro file e quello dello studio", () => {
  it("i codici di prova sono validi (altrimenti il confronto proverebbe poco)", () => {
    expect(validaCodiceFiscale(comunicazione.cfDichiarante!).valida).toBe(true);
    expect(validaCodiceFiscale("04228480408").valida).toBe(true);
  });

  it("la catena del credito dà i numeri trasmessi", () => {
    expect([gennaio.vp6_credito, gennaio.vp14_credito]).toEqual([6196.23, 6196.23]);
    expect([febbraio.vp6_credito, febbraio.vp8, febbraio.vp14_credito]).toEqual([8319.23, 6196.23, 14515.46]);
    expect([marzo.vp6_debito, marzo.vp8, marzo.vp14_credito]).toEqual([581.13, 14515.46, 13934.33]);
  });

  it("stessi elementi, stessi valori, stesso ordine (tolto il dichiarante)", () => {
    const nostro = elementi(NOSTRO()).filter((e) => !DICHIARANTE.has(e.nome));
    expect(nostro).toEqual(elementi(STUDIO));
  });

  it("tre moduli, mesi 1-2-3, numerati in ordine", () => {
    const x = NOSTRO();
    expect([...x.matchAll(/<iv:NumeroModulo>(\d)<\/iv:NumeroModulo><iv:Mese>(\d+)<\/iv:Mese>/g)].map((m) => [m[1], m[2]]))
      .toEqual([["1", "1"], ["2", "2"], ["3", "3"]]);
  });

  it("differenza nota: noi scriviamo il dichiarante, lo studio no", () => {
    const presenti = elementi(NOSTRO()).filter((e) => DICHIARANTE.has(e.nome)).map((e) => e.nome);
    expect(presenti).toEqual(["CodiceFiscaleDichiarante", "CodiceCarica", "CFDichiarante", "CodiceCaricaDichiarante"]);
    expect(elementi(STUDIO).some((e) => DICHIARANTE.has(e.nome))).toBe(false);
  });

  it("senza identificativo del software l'elemento non c'è", () => {
    const x = xmlLipe({ ...comunicazione, identificativoProdSoftware: null }, new Date("2026-05-10T10:00:00Z"));
    expect(x).not.toContain("IdentificativoProdSoftware");
    expect(x).toContain("<iv:FirmaIntermediario>1</iv:FirmaIntermediario></iv:Frontespizio>");
  });

  it("un identificativo che non è un codice fiscale ferma il file", () => {
    expect(() => xmlLipe({ ...comunicazione, identificativoProdSoftware: "ABC" }, new Date("2026-05-10T10:00:00Z")))
      .toThrow(/produttore del software/);
  });
});

const SCHEMA = join(__dirname, "../fixtures/lipe-xsd/fornituraIvp_2018_v1.xsd");
const haXmllint = spawnSync("xmllint", ["--version"]).status === 0;

describe.skipIf(!haXmllint)("I trimestre 2026: tutti e due i file rispettano lo schema", () => {
  const cartella = mkdtempSync(join(tmpdir(), "lipe-studio-"));
  const valido = (xml: string, nome: string) => {
    const f = join(cartella, `${nome}.xml`);
    writeFileSync(f, xml);
    return spawnSync("xmllint", ["--noout", "--schema", SCHEMA, f], { stdio: "pipe" }).status === 0;
  };

  it("il file dello studio (lo schema di prova è quello giusto)", () => {
    expect(valido(STUDIO, "studio")).toBe(true);
  });

  it("il nostro, con e senza identificativo del software", () => {
    expect(valido(NOSTRO(), "nostro")).toBe(true);
    expect(valido(xmlLipe({ ...comunicazione, identificativoProdSoftware: null }, new Date("2026-05-10T10:00:00Z")), "senza")).toBe(true);
  });

  it("l'identificativo fuori posto lo schema lo scarta", () => {
    const x = NOSTRO().replace("<iv:IdentificativoProdSoftware>04228480408</iv:IdentificativoProdSoftware>", "")
      .replace("<iv:FirmaDichiarazione>", "<iv:IdentificativoProdSoftware>04228480408</iv:IdentificativoProdSoftware><iv:FirmaDichiarazione>");
    expect(valido(x, "fuori_posto")).toBe(false);
  });
});

/**
 * Il dichiarante non è obbligatorio, nemmeno per una società (30/11/2026).
 * Lo schema ufficiale lo dà con `minOccurs="0"`, e il file che lo studio ha trasmesso per
 * Edilizia Scavolo — una SRL — non lo contiene. Prima di oggi il nostro codice lo pretendeva e
 * rifiutava di generare il file: un'azienda non poteva produrre da noi quello che il suo studio
 * produceva.
 */
it("una società genera il file anche senza dichiarante", () => {
  const righi = {
    vp2: 353704.03, vp3: 232685.20, vp4: 44376.29, vp5: 50572.52,
    vp6_debito: 0, vp6_credito: 6196.23, vp7: 0, vp8: 0, vp9: 0, vp10: 0,
    vp11: 0, vp12: 0, vp13: 0, vp14_debito: 0, vp14_credito: 6196.23,
  };
  const xml = xmlLipe({
    anno: 2026, codiceFiscale: "01827210707", partitaIva: "01827210707",
    cfIntermediario: "MTSNNG61B14B550E", impegnoPresentazione: 2, dataImpegno: "2026-05-08",
    moduli: [{ mese: 1, righi }],
  } as never);
  expect(xml).not.toContain("CFDichiarante");
  expect(xml).toContain("<iv:FirmaDichiarazione>1</iv:FirmaDichiarazione>");
});
