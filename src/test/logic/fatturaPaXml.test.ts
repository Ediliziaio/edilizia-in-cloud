/**
 * L'XML FatturaPA che parte allo SDI (24/09/2026, prima fattura vera con
 * openapi per Renova Solution).
 *
 * Diciotto fatture di prova validate contro lo schema ufficiale 1.2.2
 * dell'Agenzia e contro i controlli di calcolo dello SDI: prima delle
 * correzioni sette erano da scarto (apostrofo dell'iPhone, ritenuta del
 * condominio, sconto in euro, sconto sul totale, cliente estero, autofattura
 * TD17, nomi lunghi) e molte partivano senza dati che la legge chiede
 * (causale, riferimento normativo, DDT, fattura rettificata). Qui ogni caso
 * resta scritto; i due conti che lo SDI rifà (00423 sulle righe, 00422 sul
 * riepilogo) si rifanno anche qui.
 */
import { describe, expect, it, vi } from "vitest";
import { generateXML, testoSdi, fmtNum8 } from "../../../supabase/functions/_shared/generateXML";
import { calcolaRiga, calcolaTotaliDocumento } from "@/lib/fatturazione/calcoli";

// Ogni XML generato in questo file passa dallo schema XSD ufficiale FatturaPA 1.2.4.
vi.mock("../../../supabase/functions/_shared/generateXML", async (originale) =>
  (await import("../helpers/xsdSuOgniXml")).conRegistro(await originale()));
import { ogniXmlNelloSchema } from "../helpers/xsdSuOgniXml";
ogniXmlNelloSchema();

const renova = {
  ragione_sociale: "RENOVA SOLUTION S.R.L.", partita_iva: "01941970939", codice_fiscale: "01941970939",
  indirizzo_via: "Via Revedole", indirizzo_numero_civico: "78/B", indirizzo_cap: "33170", indirizzo_comune: "Pordenone",
  indirizzo_provincia: "PN", indirizzo_nazione: "IT", regime_fiscale: "RF01", codice_sdi: "KRRH6B9",
};
const b2b = {
  tipo_cliente: "B2B", ragione_sociale: "Edil Rossi S.r.l.", partita_iva: "01234567897", codice_sdi: "M5UXCR1",
  indirizzo_via: "Via Roma 1", indirizzo_cap: "33080", indirizzo_comune: "Prata di Pordenone", indirizzo_provincia: "PN", indirizzo_nazione: "IT",
};

type Riga = Record<string, unknown>;
const riga = (descrizione: string, quantita: number, prezzo: number, aliquota: string, extra: Riga = {}) =>
  calcolaRiga({
    id: "r", numero_linea: 1, descrizione, quantita, unita_misura: "PZ", prezzo_unitario: prezzo,
    aliquota_iva: aliquota, imponibile: 0, imposta: 0, totale_riga: 0, ...extra,
  } as never);

function fattura(righe: ReturnType<typeof riga>[], opz: Record<string, unknown> = {}, extra: Record<string, unknown> = {}, cliente: Record<string, unknown> = b2b, azienda: Record<string, unknown> = renova) {
  const t = calcolaTotaliDocumento(righe, opz as never);
  const doc = {
    tipo: "fattura", numero: "FT-2026-0001", data_emissione: "2026-09-24", cliente_snapshot: cliente,
    righe, riepilogo_iva: t.riepilogo_iva, imponibile_totale: t.imponibile_totale, totale_documento: t.totale_documento,
    totale_da_pagare: t.totale_da_pagare, metodo_pagamento_codice: "MP05", scadenze_pagamento: [] as unknown[],
    ritenuta_acconto: opz.ritenutaAcconto, ritenuta_aliquota: opz.ritenutaAliquota, ritenuta_importo: t.ritenuta_importo,
    ritenuta_tipo: opz.ritenutaTipo, sconto_globale_valore: t.scontoGlobaleValore, ...extra,
  };
  return new DOMParser().parseFromString(generateXML(doc, azienda, "00001"), "application/xml");
}

const testi = (d: Document, tag: string) => Array.from(d.getElementsByTagName(tag)).map((e) => e.textContent ?? "");
const n = (v: string | null | undefined) => Number(v ?? 0);

/** I due conti dello SDI: 00423 (righe) e 00422 (riepilogo contro righe, un euro di tolleranza). */
function contiSdi(d: Document): string[] {
  const errori: string[] = [];
  const linee = Array.from(d.getElementsByTagName("DettaglioLinee"));
  for (const l of linee) {
    const q = n(l.getElementsByTagName("Quantita")[0]?.textContent ?? "1");
    let prezzo = n(l.getElementsByTagName("PrezzoUnitario")[0]?.textContent);
    for (const sc of Array.from(l.getElementsByTagName("ScontoMaggiorazione"))) {
      const perc = sc.getElementsByTagName("Percentuale")[0]?.textContent;
      const imp = sc.getElementsByTagName("Importo")[0]?.textContent;
      prezzo -= perc ? prezzo * n(perc) / 100 : n(imp);
    }
    const totale = n(l.getElementsByTagName("PrezzoTotale")[0]?.textContent);
    if (Math.abs(prezzo * q - totale) > 0.01) errori.push(`00423 ${totale} ≠ ${(prezzo * q).toFixed(2)}`);
  }
  for (const r of Array.from(d.getElementsByTagName("DatiRiepilogo"))) {
    const al = n(r.getElementsByTagName("AliquotaIVA")[0]?.textContent);
    const natura = r.getElementsByTagName("Natura")[0]?.textContent ?? "";
    // Lo SDI raggruppa per aliquota E natura: due righe al 0% con natura diversa sono due riepiloghi.
    const somma = linee
      .filter((l) => n(l.getElementsByTagName("AliquotaIVA")[0]?.textContent) === al
        && (l.getElementsByTagName("Natura")[0]?.textContent ?? "") === natura)
      .reduce((s, l) => s + n(l.getElementsByTagName("PrezzoTotale")[0]?.textContent), 0);
    const imponibile = n(r.getElementsByTagName("ImponibileImporto")[0]?.textContent);
    if (Math.abs(somma - imponibile) > 1) errori.push(`00422 ${imponibile} ≠ ${somma}`);
  }
  return errori;
}

describe("testo ammesso dallo schema (solo caratteri latini)", () => {
  it("apostrofo curvo, trattini, euro e puntini diventano caratteri ammessi; le accentate restano", () => {
    expect(testoSdi("Sostituzione dell’infisso – valore € 1.200… “plissé”", 1000))
      .toBe("Sostituzione dell'infisso - valore EUR 1.200... \"plissé\"");
  });
  it("niente a capo, e al massimo la lunghezza del campo", () => {
    expect(testoSdi("riga uno\nriga due", 100)).toBe("riga uno riga due");
    expect(testoSdi("x".repeat(90), 80)).toHaveLength(80);
  });
  it("prezzi con più decimali senza troncarli a quattro", () => {
    expect(fmtNum8(180.333333)).toBe("180.333333");
    expect(fmtNum8(12)).toBe("12.00");
  });
});

describe("i casi che lo SDI scartava", () => {
  it("ritenuta del condominio: le righe dicono Ritenuta SI (00411)", () => {
    const d = fattura([riga("Rifacimento facciata", 1, 10000, "10")], { ritenutaAcconto: true, ritenutaAliquota: 4, ritenutaTipo: "RT02" });
    expect(testi(d, "Ritenuta")).toEqual(["SI"]);
    expect(testi(d, "AliquotaRitenuta")).toEqual(["4.00"]);
  });
  it("sconto in euro su una riga: scritto per unità, i conti tornano (00423)", () => {
    const d = fattura([riga("Porta blindata", 2, 750, "22", { sconto_valore: 100 })]);
    expect(testi(d, "Importo")).toEqual(["50.00"]);
    expect(contiSdi(d)).toEqual([]);
  });
  it("sconto sul totale: una riga in meno, il riepilogo torna con le righe (00422)", () => {
    const d = fattura([riga("Infissi", 1, 5000, "22"), riga("Posa", 1, 1000, "22")], { scontoGlobaleValore: 300 });
    expect(testi(d, "PrezzoTotale")).toContain("-300.00");
    expect(testi(d, "ImponibileImporto")).toEqual(["5700.00"]);
    expect(contiSdi(d)).toEqual([]);
  });
  it("cliente estero: CAP 00000, codice XXXXXXX, partita IVA senza prefisso del paese", () => {
    const d = fattura([riga("Serramenti", 2, 900, "0", { natura_iva: "N3_2" })], {}, {},
      { tipo_cliente: "Estero", ragione_sociale: "Bau GmbH", partita_iva: "ATU12345678", indirizzo_via: "Hauptstrasse 10", indirizzo_cap: "1010", indirizzo_comune: "Wien", indirizzo_nazione: "AT" });
    expect(testi(d, "CodiceDestinatario")).toEqual(["XXXXXXX"]);
    expect(testi(d, "CAP")).toEqual(["33170", "00000"]);
    expect(testi(d, "IdCodice")).toContain("U12345678");
  });
  it("autofattura servizi dall'estero (TD17): il fornitore ha RegimeFiscale RF18 e un IdFiscaleIVA", () => {
    const d = fattura([riga("Servizi pubblicitari", 1, 300, "22")], {}, { tipo: "integrazione_servizi_estero" },
      { tipo_cliente: "Estero", ragione_sociale: "Fornitore Ltd", indirizzo_via: "Main St 1", indirizzo_comune: "London", indirizzo_nazione: "GB" });
    expect(testi(d, "RegimeFiscale")).toEqual(["RF18"]);
    expect(testi(d, "IdCodice")).toContain("99999999999");
  });
  it("i nomi rispettano il limite dello schema", () => {
    const d = fattura([riga("Fornitura", 1, 100, "22")], {}, {},
      { ...b2b, ragione_sociale: "Impresa Edile Costruzioni Generali e Ristrutturazioni del Friuli Venezia Giulia S.r.l." });
    expect(testi(d, "Denominazione")[1].length).toBeLessThanOrEqual(80);
    expect(testi(d, "Descrizione")[0].length).toBeLessThanOrEqual(1000);
  });
});

describe("quello che la legge chiede nell'XML", () => {
  it("descrizioni troppo lunghe: ferma la perdita silenziosa del testo", () => {
    expect(()=>fattura([riga("Fornitura ".repeat(120),1,100,"22")])).toThrow(/1000 caratteri/);
  });

  it("reverse charge del subappalto (N6.3): la norma sta nel riepilogo", () => {
    const d = fattura([riga("Subappalto opere murarie", 1, 5000, "0", { natura_iva: "N6_3" })]);
    expect(testi(d, "Natura")).toEqual(["N6.3", "N6.3"]);
    expect(testi(d, "RiferimentoNormativo")).toEqual(["Inversione contabile art. 17 c.6 lett. a DPR 633/72"]);
  });
  it("dal 1° gennaio 2027 la norma è quella del Testo unico IVA, per data della fattura (L10)", () => {
    const rc = [riga("Subappalto opere murarie", 1, 5000, "0", { natura_iva: "N6_3" })];
    expect(testi(fattura(rc, {}, { data_emissione: "2026-12-31" }), "RiferimentoNormativo")).toEqual(["Inversione contabile art. 17 c.6 lett. a DPR 633/72"]);
    expect(testi(fattura(rc, {}, { data_emissione: "2027-01-01" }), "RiferimentoNormativo")).toEqual(["Inversione contabile art. 64 c.6 lett. a D.Lgs. 10/2026"]);
    // La proroga prevista dalla legge di bilancio copre il 2027.
    const cell = [riga("Telefoni", 1, 1000, "0", { natura_iva: "N6_5" })];
    expect(testi(fattura(cell, {}, { data_emissione: "2027-01-01" }), "RiferimentoNormativo")).toEqual(["Inversione contabile art. 64 c.6 lett. e D.Lgs. 10/2026"]);
  });
  it("la causale del documento arriva nell'XML, spezzata a 200 caratteri", () => {
    const lunga = `IVA 10% art. 7 c.1 lett. b L. 488/1999. ${"Beni significativi: serramenti. ".repeat(10)}`;
    const d = fattura([riga("Sostituzione infissi", 1, 1000, "10")], {}, { causale: [lunga] });
    const causali = testi(d, "Causale");
    expect(causali.length).toBeGreaterThan(1);
    expect(causali.every((c) => c.length <= 200)).toBe(true);
    expect(causali[0]).toMatch(/^IVA 10% art. 7/);
  });
  it("FPR 79/26: la nota per rendicontazione del PDF arriva nelle causali XML", () => {
    const nota="spese per rendicontazione PVA bando F decreto N. 59702 del 11/11/2025";
    const d=fattura([riga("Lavorazioni",1,15560,"10")],{},{numero:"FPR 79/26",causale:[],note_documento:"\n "+nota,note_interne:"RISERVATO NON TRASMETTERE"});
    expect(testi(d,"Causale")).toEqual([nota]);expect(d.documentElement.textContent).not.toContain("RISERVATO NON TRASMETTERE");
    expect(testi(d,"ImportoTotaleDocumento")).toEqual(["17116.00"]);expect(contiSdi(d)).toEqual([]);
  });
  it("note lunghe: nessuna perdita del testo e massimo 200 caratteri per elemento", () => {
    const nota=("Spese bando F & rendicontazione <dettaglio> ".repeat(14)).trim();
    const d=fattura([riga("Lavorazioni",1,100,"22")],{},{note_documento:nota});
    const c=testi(d,"Causale");expect(c.every(x=>x.length<=200)).toBe(true);expect(c.join(" ")).toBe(nota);
    expect(d.getElementsByTagName("parsererror").length).toBe(0);
  });
  it("note già in causale non duplicate, note interne sempre riservate", () => {
    const d=fattura([riga("Lavorazioni",1,100,"22")],{},{causale:["Riferimento   bando F"],note_documento:"Riferimento bando F",note_interne:"SOLO INTERNO"});
    expect(testi(d,"Causale")).toEqual(["Riferimento bando F"]);expect(d.documentElement.textContent).not.toContain("SOLO INTERNO");
  });
  it("legge una causale legacy testuale senza perdere note o interrompere l'emissione", () => {
    const d=fattura([riga("Lavorazioni",1,100,"22")],{},{causale:"Causale precedente",note_documento:"Nota pubblica"});
    expect(testi(d,"Causale")).toEqual(["Causale precedente","Nota pubblica"]);
  });
  it("fattura differita: numero e data dei DDT", () => {
    const d = fattura([riga("Materiale", 10, 40, "22")], {}, {
      tipo: "fattura_riepilogativa", riferimenti_ddt: [{ NumeroDDT: "45", DataDDT: "2026-09-02" }, { NumeroDDT: "46", DataDDT: "2026-09-09" }],
    });
    expect(testi(d, "NumeroDDT")).toEqual(["45", "46"]);
    expect(testi(d, "DataDDT")).toEqual(["2026-09-02", "2026-09-09"]);
  });
  it("nota di credito: la fattura rettificata in DatiFattureCollegate", () => {
    const d = fattura([riga("Storno parziale", 1, 200, "22")], {}, {
      tipo: "nota_credito", fattura_collegata: { numero: "FT-2026-0010", data: "2026-09-10" },
    });
    const collegate = d.getElementsByTagName("DatiFattureCollegate")[0];
    expect(collegate?.getElementsByTagName("IdDocumento")[0]?.textContent).toBe("FT-2026-0010");
    expect(collegate?.getElementsByTagName("Data")[0]?.textContent).toBe("2026-09-10");
  });
  it("integrazione di una fattura in reverse charge ricevuta (TD16): cedente il fornitore, committente noi", () => {
    const d = fattura([riga("Integrazione IVA", 1, 4000, "22")], {}, { tipo: "reverse_charge_interno" },
      { ...b2b, ragione_sociale: "Muratori Uniti S.n.c.", codice_sdi: "" });
    const cedente = d.getElementsByTagName("CedentePrestatore")[0];
    const committente = d.getElementsByTagName("CessionarioCommittente")[0];
    expect(cedente.getElementsByTagName("Denominazione")[0].textContent).toBe("Muratori Uniti S.n.c.");
    expect(committente.getElementsByTagName("IdCodice")[0].textContent).toBe("01941970939");
    expect(testi(d, "CodiceDestinatario")).toEqual(["KRRH6B9"]);
  });
  it("condizioni di pagamento: TP02 per un pagamento solo, TP01 a rate; IBAN senza spazi, banca prima", () => {
    const una = fattura([riga("Fornitura", 1, 100, "22")], {}, { iban_pagamento: "IT60 X054 2811 1010 0000 0123 456", nome_banca: "Banca di Prova" });
    expect(testi(una, "CondizioniPagamento")).toEqual(["TP02"]);
    expect(testi(una, "IBAN")).toEqual(["IT60X0542811101000000123456"]);
    const pagamento = una.getElementsByTagName("DettaglioPagamento")[0];
    const figli = Array.from(pagamento.children).map((e) => e.tagName);
    expect(figli.indexOf("IstitutoFinanziario")).toBeLessThan(figli.indexOf("IBAN"));
    const rate = fattura([riga("Impianto", 1, 9000, "10")], {}, {
      scadenze_pagamento: [
        { data_scadenza: "2026-10-24", importo: 4950, metodo_pagamento: "MP05" },
        { data_scadenza: "2026-11-24", importo: 4950, metodo_pagamento: "MP05" },
      ],
    });
    expect(testi(rate, "CondizioniPagamento")).toEqual(["TP01"]);
  });
  it("CUP e CIG: l'ordine dello schema è CodiceCUP prima di CodiceCIG (al contrario lo SDI scarta)", () => {
    const d = fattura([riga("Manutenzione scuola", 1, 2400, "22")], {}, { cig: "ZA12345678", cup: "B12H20000070001" });
    const ordine = Array.from(d.getElementsByTagName("DatiOrdineAcquisto")[0].children).map((e) => e.tagName);
    expect(ordine.indexOf("CodiceCUP")).toBeGreaterThan(-1);
    expect(ordine.indexOf("CodiceCUP")).toBeLessThan(ordine.indexOf("CodiceCIG"));
  });
  it("sconto in euro non esprimibile in centesimi: assorbito nel prezzo unitario, mai più di 2 decimali nell'Importo dello sconto", () => {
    // 12 euro di sconto su 7 pezzi = 1,714285… a pezzo: nello schema Importo ha 2 decimali.
    const r = riga("Maniglie", 7, 50, "22", { sconto_valore: 12 });
    const d = fattura([r]);
    expect(d.getElementsByTagName("ScontoMaggiorazione").length).toBe(0);
    const pu = Number(testi(d, "PrezzoUnitario")[0]);
    expect(Math.abs(pu * 7 - Number(testi(d, "PrezzoTotale")[0]))).toBeLessThan(0.01);
    // Sconto esprimibile in centesimi (100 euro su 1 pezzo): resta uno sconto, con due decimali.
    const d2 = fattura([riga("Porta blindata", 1, 1500, "22", { sconto_valore: 100 })]);
    expect(testi(d2, "Importo")).toEqual(["100.00"]);
  });
  it("RF19 dal 2027 mantiene natura e non ripete le diciture già presenti", () => {
    const righe = [riga("Consulenza", 1, 500, "0", { natura_iva: "N2_2" })];
    const az = { ...renova, regime_fiscale: "RF19" };
    const data_emissione = "2027-01-01";
    const d = fattura(righe, {}, { data_emissione }, b2b, az);
    expect(testi(d, "Natura")).toContain("N2.2");
    const causale = testi(d, "Causale");
    expect(causale).toHaveLength(2);
    expect(testi(fattura(righe, {}, { data_emissione, causale }, b2b, az), "Causale")).toEqual(causale);
  });
  it("regime forfettario: la causale di legge senza caratteri fuori schema", () => {
    const d = fattura([riga("Consulenza", 1, 500, "0", { natura_iva: "N2_2" })], {}, {}, b2b, { ...renova, regime_fiscale: "RF19" });
    expect(testi(d, "Causale")[0]).toMatch(/legge 23 dicembre 2014, n\. 190 - Regime forfettario$/);
  });
});

describe("IVA mista e tutti i codici natura (come nella tabella aliquote di Fatture in Cloud)", () => {
  it("22%, 10%, 5%, 4%, esente e reverse charge insieme: un riepilogo per ciascuno, conti che tornano", () => {
    const d = fattura([
      riga("Fornitura", 1, 1000, "22"),
      riga("Manutenzione", 1, 500, "10"),
      riga("Libri", 1, 200, "5"),
      riga("Prima casa", 1, 300, "4"),
      riga("Visita medica", 1, 100, "0", { natura_iva: "N4" }),
      riga("Subappalto", 1, 400, "0", { natura_iva: "N6_3" }),
    ]);
    const riepiloghi = Array.from(d.getElementsByTagName("DatiRiepilogo")).map((r) => [
      r.getElementsByTagName("AliquotaIVA")[0]?.textContent, r.getElementsByTagName("Natura")[0]?.textContent ?? "-",
    ].join("/"));
    expect(riepiloghi.sort()).toEqual(["0.00/N4", "0.00/N6.3", "10.00/-", "22.00/-", "4.00/-", "5.00/-"]);
    expect(testi(d, "Imposta").map(Number).reduce((s, v) => s + v, 0)).toBeCloseTo(220 + 50 + 10 + 12, 2);
    expect(contiSdi(d)).toEqual([]);
  });

  it("ogni natura (N1…N7) esce nell'XML col suo codice e con il riferimento normativo", () => {
    const codici = ["N1", "N2_1", "N2_2", "N3_1", "N3_2", "N3_3", "N3_4", "N3_5", "N3_6", "N4", "N5",
      "N6_1", "N6_2", "N6_3", "N6_4", "N6_5", "N6_6", "N6_7", "N6_8", "N6_9", "N7"];
    for (const natura of codici) {
      const d = fattura([riga("Prova", 1, 100, "0", { natura_iva: natura })]);
      expect(testi(d, "Natura")[0], natura).toBe(natura.replace("_", "."));
      expect(testi(d, "RiferimentoNormativo")[0] ?? "", natura).not.toBe("");
    }
  });
});

describe("beni significativi (DM 29/12/1999): IVA mista 10% e 22% nello stesso documento", () => {
  it("caldaia 2.000 + manodopera 800: 1.600 al 10% (manodopera + beni fino al suo valore), 1.200 al 22%, conti SDI tornano", async () => {
    const { righeBeniSignificativi } = await import("@/lib/fatturazione/beniSignificativi");
    const nuove = righeBeniSignificativi({ intervento: "Sostituzione caldaia", beni: "Caldaia 25 kW", valoreBeni: 2000, valoreAltro: 800 }, 1);
    const d = fattura(nuove.map((r) => calcolaRiga(r)));
    const per = Object.fromEntries(Array.from(d.getElementsByTagName("DatiRiepilogo")).map((r) => [
      r.getElementsByTagName("AliquotaIVA")[0]?.textContent, Number(r.getElementsByTagName("ImponibileImporto")[0]?.textContent),
    ]));
    expect(per).toEqual({ "10.00": 1600, "22.00": 1200 });
    expect(contiSdi(d)).toEqual([]);
  });
});

describe("ritenuta solo su alcune righe", () => {
  it("la base della ritenuta sono le sole righe segnate, e l'XML dice Ritenuta SI solo su quelle", () => {
    const righe = [riga("Prestazione", 1, 1000, "22", { ritenuta: true }), riga("Materiali", 1, 500, "22", { ritenuta: false })];
    const t = calcolaTotaliDocumento(righe, { ritenutaAcconto: true, ritenutaAliquota: 20 } as never);
    expect(t.ritenuta_importo).toBe(200);
    const d = fattura(righe, { ritenutaAcconto: true, ritenutaAliquota: 20, ritenutaTipo: "RT01" });
    expect(testi(d, "Ritenuta")).toEqual(["SI"]);
  });
  it("senza righe segnate la ritenuta è su tutto", () => {
    const t = calcolaTotaliDocumento([riga("A", 1, 1000, "22"), riga("B", 1, 500, "22")], { ritenutaAcconto: true, ritenutaAliquota: 20 } as never);
    expect(t.ritenuta_importo).toBe(300);
  });
});

describe("voce senza importo", () => {
  it("una riga descrittiva (quantità 0, prezzo 0) non blocca il documento e l'XML esce con prezzo 0", async () => {
    const { validateDocumento } = await import("@/lib/fatturazione/calcoli");
    const righe = [riga("Fornitura", 1, 100, "22"), riga("Come da accordi", 0, 0, "22")];
    const errori = validateDocumento({ tipo: "fattura", righe, cliente_snapshot: b2b, data_emissione: "2026-10-01" } as never)
      .filter((e) => e.severity === "error" && /quantit/i.test(e.message));
    expect(errori).toEqual([]);
    const d = fattura(righe);
    expect(testi(d, "PrezzoUnitario")).toEqual(["100.00", "0.00"]);
  });
});

it("ricava ABI e CAB solo dal conto italiano valido della rata", () => {
  const conto = (iban: string) => fattura([riga("Servizio", 1, 100, "22")], {}, {
    scadenze_pagamento: [{ importo: 122, iban }],
  });
  const xml = conto("IT60 X05428 11101 000000123456");
  expect(xml.querySelector("ABI")?.textContent).toBe("05428");
  expect(xml.querySelector("CAB")?.textContent).toBe("11101");
  expect(conto("IT00X0542811101000000123456").querySelector("ABI")).toBeNull();
  expect(conto("DE89370400440532013000").querySelector("CAB")).toBeNull();
});

describe("Metodi e condizioni del pagamento", () => {
  const iban = "IT60X0542811101000000123456";
  const crea = (extra: Record<string, unknown>) => fattura([riga("Test", 1, 100, "22")], {}, { iban_pagamento: iban, ...extra });
  it("mantiene tutti i 23 codici e limita le coordinate al bonifico", () => {
    for (let i = 1; i <= 23; i++) {
      const codice = "MP" + String(i).padStart(2, "0");
      const d = crea({ metodo_pagamento_codice: codice });
      expect(testi(d, "ModalitaPagamento")).toEqual([codice]);
      expect(testi(d, "IBAN")).toEqual(i === 5 ? [iban] : []);
      expect(testi(d, "ABI")).toEqual(i === 5 ? ["05428"] : []);
      expect(testi(d, "CAB")).toEqual(i === 5 ? ["11101"] : []);
    }
  });
  it("rifiuta un codice sconosciuto o una rata senza metodo risolvibile", () => {
    expect(() => crea({ metodo_pagamento_codice: "MP99" })).toThrow(/pagamento/);
    expect(() => crea({ metodo_pagamento_codice: null, scadenze_pagamento: [{ importo: 122 }] })).toThrow(/pagamento/);
  });
  it("rilegge anticipo e rate miste con data, metodo e conto separati", async () => {
    const d = crea({ scadenze_pagamento: [
      { anticipo_xml: true, importo: 22, metodo_pagamento: "MP01" },
      { importo: 40, metodo_pagamento: "MP12", iban },
      { importo: 60, metodo_pagamento: "MP05", data_scadenza: "2027-01-31" },
    ] });
    expect(testi(d, "CondizioniPagamento")).toEqual(["TP03", "TP01"]);
    const { leggiFatturaPA } = await import("../../../supabase/functions/_shared/fatturapaReader");
    const f = leggiFatturaPA(new XMLSerializer().serializeToString(d), new DOMParser());
    expect(f?.rate.map(r => [r.condizionePagamento, r.modalita, r.importo, r.iban, r.scadenza])).toEqual([
      ["TP03", "MP01", 22, null, null], ["TP01", "MP12", 40, null, null], ["TP01", "MP05", 60, iban, "2027-01-31"],
    ]);
  });
  it("blocca date impossibili e checksum errato prima di inviare", async () => {
    const { verificaPianoXml } = await import("../../../supabase/functions/_shared/pagamentiXml");
    expect(verificaPianoXml({ metodo_pagamento_codice: "MP05", iban_pagamento: iban, data_scadenza: "2028-02-29" })).toEqual([]);
    expect(verificaPianoXml({ metodo_pagamento_codice: "MP05", iban_pagamento: iban.slice(0,-1)+"7", data_scadenza: "2027-02-29" })).toHaveLength(2);
    expect(verificaPianoXml({ scadenze_pagamento: [{ importo: 100 }] })).toHaveLength(1);
  });
});

it("rifiuta differenze introdotte nel file definitivo prima del provider", async () => {
  const { riscontroInvioXml } = await import("../../../supabase/functions/_shared/riscontroInvioXml");
  const xml = new XMLSerializer().serializeToString(fattura([riga("Test", 1, 100, "22")]));
  const doc = { numero:"FT-2026-0001", data_emissione:"2026-09-24", totale_documento:122, totale_da_pagare:122,
    metodo_pagamento_codice:"MP05", riepilogo_iva:[{ aliquota:22, imponibile:100, imposta:22 }] };
  riscontroInvioXml(xml,doc);
  for (const tag of ["Numero","Data","ImportoTotaleDocumento","AliquotaIVA","Imposta","ImponibileImporto","ImportoPagamento","ModalitaPagamento","CondizioniPagamento"]) {
    const alterato = xml.replace(new RegExp("<"+tag+">[^<]*</"+tag+">","g"),"<"+tag+">99</"+tag+">");
    expect(() => riscontroInvioXml(alterato,doc)).toThrow(/Invio sospeso/);
  }
});

it("scrive la sigla sia per la sede aziendale sia per il cliente salvato con nome esteso o provincia assente", () => {
  const sede = { indirizzo_comune: "Varese", indirizzo_cap: "21100" };
  const xml = fattura([riga("Prova",1,100,"22")], {}, {},
    { ...b2b, ...sede, indirizzo_provincia:"Varese" },
    { ...renova, ...sede, indirizzo_provincia:"" });
  expect(testi(xml,"Provincia")).toEqual(["VA","VA"]);
});

describe("SdI 1.10 — regime art. 86 CTS", () => {
  const aps = { ...renova, regime_fiscale: "RF21" };
  const righe = [riga("Servizio", 1, 500, "0", { natura_iva: "N2_2" })];
  const emetti = (extra = {}, cliente = b2b) => fattura(righe, {}, extra, cliente, aps);

  it("verifica l'istante di trasmissione a Roma, anche con una data documento diversa", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2027-01-10T22:59:59Z"));
      expect(() => emetti({ data_emissione: "2027-01-11" })).toThrow(/RF21/);
      vi.setSystemTime(new Date("2027-01-10T23:00:00Z"));
      for (const cliente of [b2b, { ...b2b, tipo_cliente: "PA", codice_sdi: "ABC123" }]) {
        const d = emetti({ data_emissione: "2027-01-10" }, cliente);
        expect(testi(d, "FormatoTrasmissione")).toEqual([cliente.tipo_cliente === "PA" ? "FPA12" : "FPR12"]);
        expect(testi(d, "RegimeFiscale")).toEqual(["RF21"]);
        expect(testi(d, "RiferimentoNormativo").join(" ")).toContain("Art. 86");
        expect(testi(d, "Causale").join(" ")).toMatch(/86 del Codice del Terzo settore/);
        expect(testi(d, "Causale").join(" ")).not.toMatch(/ritenuta|190\/2014|117\/2026/i);
        expect(testi(d, "Natura")).toEqual(["N2.2", "N2.2"]);
      }
      const nota = "Regime forfetario art. 86 CTS";
      expect(testi(emetti({ causale: [nota] }), "Causale")).toEqual([nota]);
      expect(() => fattura([riga("Servizio", 1, 500, "22")], {}, {}, b2b, aps)).toThrow(/IVA a zero/);
      const integrazione = fattura([riga("Estero", 1, 50, "22")], {}, { tipo: "integrazione_servizi_estero" }, { ...b2b, indirizzo_nazione: "FR" }, aps);
      expect(testi(integrazione, "RegimeFiscale")).toEqual(["RF18"]);
      expect(testi(integrazione, "Causale").join(" ")).not.toMatch(/Terzo settore/);
    } finally { vi.useRealTimers(); }
  });
});
