import { describe, expect, it } from "vitest";
import { csvRegistroF24, htmlRegistroF24, totaliRegistroF24, type RigaRegistroF24 } from "@/lib/contabilita/registroF24";
import { htmlRitenuteBonifici, totaliRitenuteBonifici } from "@/lib/contabilita/stampaRitenuteBonifici";

const azienda = { ragione_sociale: "EDILIZIA SCAVOLO & C. SRL", partita_iva: "01234567890" };

const righe: RigaRegistroF24[] = [
  { tributo_code: "6002", tributo_descrizione: "IVA mensile febbraio", importo: 5026, mese: 2, data_scadenza: "2026-03-16", data_pagamento: null, stato: "da_pagare", note: "Prospetto studio 12/03" },
  { tributo_code: "1001", tributo_descrizione: "Ritenute su retribuzioni", importo: 1200.5, mese: 2, data_scadenza: "2026-03-16", data_pagamento: "2026-03-16", stato: "pagato", note: null },
  { tributo_code: "6099", tributo_descrizione: "IVA annuale", importo: 900, mese: null, data_scadenza: null, data_pagamento: null, stato: "annullato", note: null },
];

describe("registro F24: stampa ed esportazione", () => {
  it("somma per stato, non tutto insieme", () => {
    const t = totaliRegistroF24(righe);
    expect(t.registrazioni).toBe(3);
    expect(t.daPagare).toBe(5026);
    expect(t.pagato).toBe(1200.5);
    expect(t.annullato).toBe(900);
  });

  it("stampa testata, periodo, date all'italiana e stati in parole", () => {
    const html = htmlRegistroF24({ azienda, periodo: "Febbraio 2026", righe });
    expect(html).toContain("Registro F24");
    expect(html).toContain("Febbraio 2026");
    expect(html).toContain("16/03/2026");
    expect(html).toContain("Pagamento dichiarato");
    expect(html).toContain("Annullata");
    // Mese e scadenza mancanti: un trattino, non una cella vuota.
    expect(html).toContain("—");
    expect(html).not.toContain("Elenco filtrato");
  });

  it("dice sul foglio quando l'elenco è filtrato", () => {
    expect(htmlRegistroF24({ azienda, periodo: "Anno 2026", righe, filtrato: true })).toContain("Elenco filtrato");
  });

  it("esporta un CSV all'italiana con una riga di intestazione", () => {
    const csv = csvRegistroF24(righe).split("\r\n");
    expect(csv[0]).toBe("Codice tributo;Tributo;Mese;Scadenza;Importo;Stato;Pagato il;Riferimento");
    expect(csv[1]).toContain("5026,00");
    expect(csv[1]).toContain("Da pagare");
    expect(csv).toHaveLength(4);
  });

  it("senza registrazioni lo dice", () => {
    expect(htmlRegistroF24({ azienda, periodo: "Marzo 2026", righe: [] })).toContain("Nessun F24 registrato");
  });
});

describe("ritenute bancarie: stampa", () => {
  const ritenute = [
    { data_accredito: "2026-03-10", numero_fattura: "12", banca: "Intesa", riferimento: "TRN1", lordo: 1000, ritenuta: 80, commissioni: 2, netto: 918, stato: "verificata" },
    { data_accredito: "2026-03-20", numero_fattura: "13", banca: "Intesa", riferimento: "TRN2", lordo: 500, ritenuta: 40, commissioni: 2, netto: 458, stato: "certificata" },
    { data_accredito: "2026-03-25", numero_fattura: "14", banca: "Intesa", riferimento: "TRN3", lordo: 300, ritenuta: 24, commissioni: 0, netto: 276, stato: "stornata" },
  ];

  it("non conta le stornate e distingue le certificate", () => {
    const t = totaliRitenuteBonifici(ritenute);
    expect(t.ritenuta).toBe(120);
    expect(t.certificata).toBe(40);
    expect(t.lordo).toBe(1500);
  });

  it("stampa il foglio col periodo e gli stati in parole", () => {
    const html = htmlRitenuteBonifici({ azienda, periodo: "Marzo 2026", righe: ritenute });
    expect(html).toContain("Ritenute bancarie sui bonifici parlanti");
    expect(html).toContain("Marzo 2026");
    expect(html).toContain("10/03/2026");
    expect(html).toContain("Da certificare");
    expect(html).toContain("Totale ritenute del periodo");
  });
});
