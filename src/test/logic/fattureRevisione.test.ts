// Difetti trovati dalla revisione del 09/11/2026.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { datiCopiaDocumento, siPuoDuplicare } from "@/lib/fatturazione/duplicaDocumento";
import { datiFatturaDaDdt } from "@/lib/fatturazione/fatturaDaDdt";
import { siPuoRipristinare } from "@/lib/fatturazione/cestino";
import { documentoDaConservare } from "@/lib/fatturazione/conservazione";
import { leggiEsitoOpenapi } from "../../../supabase/functions/_shared/sdiStatoOpenapi";
import type { DocumentoFiscale } from "@/types/fatturazione";

const sorgente = (p: string) => readFileSync(p, "utf8");
const migrazione = sorgente("supabase/migrations/20290117130000_fatture_revisione_iva_storni_permessi.sql");

describe("Duplica su note e integrazioni", () => {
  it("una nota copiata resta legata alla fattura che storna", () => {
    const c = datiCopiaDocumento({ tipo: "nota_credito", documento_correlato_id: "f1", righe: [] } as Partial<DocumentoFiscale>);
    expect(c.documento_correlato_id).toBe("f1");
  });
  it("le altre copie no", () => {
    expect(datiCopiaDocumento({ tipo: "fattura", documento_correlato_id: "p1", righe: [] } as Partial<DocumentoFiscale>)).not.toHaveProperty("documento_correlato_id");
  });
  it("un'integrazione non si duplica, da nessun punto", () => {
    expect(siPuoDuplicare("reverse_charge_interno")).toBe(false);
    expect(siPuoDuplicare("integrazione_beni_ue")).toBe(false);
    expect(siPuoDuplicare("fattura")).toBe(true);
    expect(sorgente("src/pages/azienda/fatturazione/DocumentiFiscaliList.tsx")).toContain("siPuoDuplicare(doc.tipo)");
    expect(sorgente("src/pages/azienda/fatturazione/DocumentoDetail.tsx")).toContain("siPuoDuplicare(doc.tipo)");
    expect(sorgente("src/pages/azienda/fatturazione/EditorDocumento.tsx")).toContain("siPuoDuplicare(state.tipo)");
  });
});

describe("fattura da DDT", () => {
  it("nasce coi totali: emessa dal dettaglio non esce a zero", () => {
    const f = datiFatturaDaDdt({
      numero: "DDT-1", data_emissione: "2026-11-01", cliente_snapshot: {},
      righe: [{ id: "a", numero_linea: 1, descrizione: "M", quantita: 2, unita_misura: "pz", prezzo_unitario: 50, imponibile: 0, aliquota_iva: "22", imposta: 0, totale_riga: 0 }],
    } as unknown as DocumentoFiscale);
    expect(f.imponibile_totale).toBe(100);
    expect(f.totale_documento).toBe(122);
    expect(f.totale_da_pagare).toBe(122);
  });
});

describe("tipi nuovi negli elenchi", () => {
  it("una TD16 annullata col numero non si ripristina, emessa si conserva", () => {
    expect(siPuoRipristinare({ tipo: "reverse_charge_interno", stato: "annullata", numero: "FT-2026-0001" })).toBe(false);
    expect(documentoDaConservare("integrazione_servizi_estero", "emessa")).toBe(true);
  });
});

describe("esiti SDI", () => {
  const rifiutata = { details: { sdi_status: "REJECTED" } };
  it("rifiutata dall'ente PA: esito del committente, non uno scarto", () => {
    expect(leggiEsitoOpenapi(rifiutata, true)?.sdi_stato).toBe("EC02");
  });
  it("tra privati resta scarto", () => {
    expect(leggiEsitoOpenapi(rifiutata)?.sdi_stato).toBe("NS");
  });
  it("il webhook riconosce NE", () => {
    expect(sorgente("supabase/functions/sdi-webhook/index.ts")).toContain('case "NE":');
  });
});

describe("email della fattura", () => {
  const email = sorgente("supabase/functions/send-documento-email/index.ts");
  it("non finge un errore dopo aver spedito", () => {
    expect(email).not.toMatch(/\.insert\(\{[\s\S]{0,700}\}\)\.catch\(/);
    expect(email).toContain("errRegistro");
  });
  it("saluta il cliente per nome, con i dati del documento", () => {
    // Il corpo dell'email si costruisce dagli stessi dati del PDF: una fonte sola.
    expect(email).toContain("emailDocumentoHtml(datiDocumento");
    expect(sorgente("supabase/functions/_shared/emailDocumentoHtml.ts")).toContain("Gentile <strong>${esc(d.destinatario.nome)}</strong>");
  });
  // 30/11/2026: la mail partiva col solo riepilogo e il cliente non trovava niente
  // in allegato. Il documento in PDF ora c'è, su tutte e due le strade d'invio
  // (quella dei documenti di EiC e quella delle fatture importate), anche quando
  // l'invio ripiega sul canale marketing.
  it("allega il documento in PDF, su ogni canale", () => {
    const importata = sorgente("supabase/functions/send-invoice-email/index.ts");
    expect(email).toContain("datiPdfDaDocumento(doc, companyData)");
    expect(email).toContain("allegatoFatturaPdf(datiDocumento, logo)");
    expect(email.match(/attachments:\s+allegati,/g) ?? []).toHaveLength(2);
    expect(importata).toContain("datiPdfDaFatturaImportata(");
    expect(importata).toContain("allegatoFatturaPdf(datiDocumento, logo)");
    expect(importata.match(/attachments:\s+allegati,/g) ?? []).toHaveLength(2);
  });
  it("un PDF che non si genera non ferma l'email", () => {
    expect(email).toContain("allegatoErrore");
    expect(email).toMatch(/catch \(e\) \{\s*allegatoErrore = String\(e\);/);
  });
  it("allega anche l'XML trasmesso allo SDI, quando c'è", () => {
    expect(email).toContain("await recuperaOriginaleSdi(supabase, doc,");
    expect(email).not.toContain('storage.from("fatture-xml")');
  });
  // Il titolare, vedendo la prima prova: «il pdf che viene allegato è quello con il logo?».
  // Sì: il logo aziendale va in testata, come nella copia che si stampa dall'app.
  it("il PDF porta il logo dell'azienda", () => {
    expect(email).toContain("leggiLogoDocumento(");
    expect(sorgente("supabase/functions/send-invoice-email/index.ts")).toContain("leggiLogoDocumento(");
    expect(sorgente("supabase/functions/_shared/fatturaPdfAllegato.ts")).toContain("pdf.embedPng(logo)");
  });
});

describe("permessi", () => {
  it("invio, spedizione e PDF controllano il permesso con il token di chi chiama", () => {
    expect(sorgente("supabase/functions/invia-sdi/index.ts")).toContain("puoGestireDocumento(token, doc.company_id, doc.tipo,");
    expect(sorgente("supabase/functions/send-documento-email/index.ts")).toContain("puoGestireDocumento(token, doc.company_id, doc.tipo,");
    expect(sorgente("supabase/functions/generate-native-pdf/index.ts")).toContain("puoLeggereDocumento(token, documento_id,");
  });
  it("fatture ricevute: dati fiscali solo con Fatturazione", () => {
    expect(migrazione).toContain("create trigger fatture_ricevute_solo_fatturazione");
    expect(migrazione).toContain("create trigger blocco_scrittura_sola_lettura");
  });
  it("note scartate fuori dagli storni, liquidazione senza doppio", () => {
    expect(migrazione).toContain("nc.stato not in ('bozza', 'annullata', 'rifiutata')");
    expect(migrazione).toContain("i.fattura_ricevuta_id = a.id");
  });
});

// 30/11/2026, dopo la prima prova mostrata al titolare: «la fattura con il logo grande
// come hanno scelto loro». La misura del logo non è fissa: è `scala_logo` e
// `allineamento_logo` dell'anagrafica, gli stessi che comandano la copia stampata.
describe("il logo del PDF allegato", () => {
  const pdf = sorgente("supabase/functions/_shared/fatturaPdfAllegato.ts");
  it("rispetta la scala e l'allineamento scelti dall'azienda", () => {
    expect(pdf).toContain("normalizzaScalaLogo(azienda.scala_logo)");
    expect(pdf).toContain("normalizzaAllineamentoLogo(azienda.allineamento_logo)");
    expect(pdf).toContain("const scala = Math.max(10, d.logoScala) / 100;");
    expect(pdf).toContain('d.logoAllineamento === "center"');
  });
  it("scarica il logo solo da casa nostra", () => {
    expect(pdf).toContain("DOMINI_LOGO");
    expect(pdf).toContain("storage/v1/object/public/");
  });
});
