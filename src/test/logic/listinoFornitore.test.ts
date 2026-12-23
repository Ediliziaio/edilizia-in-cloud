import { describe, it, expect } from "vitest";
import {
  normalizza, prezzoNetto, trovaVoce, parseImporto, parseVociIncollate,
  type VoceListinoFornitore,
  preferisciVociInVigore,
} from "@/lib/listino/listinoFornitore";

const V = (id: string, codice: string | null, descrizione: string, prezzo = 10, sconto = 0): VoceListinoFornitore =>
  ({ id, codice, descrizione, unita: null, prezzo, sconto_pct: sconto });

describe("prezzoNetto", () => {
  it("applica lo sconto della voce e arrotonda", () => {
    expect(prezzoNetto(100, 12.5)).toBe(87.5);
    expect(prezzoNetto(9.99, 33)).toBe(6.69);
  });
  it("sconto zero = prezzo pieno", () => {
    expect(prezzoNetto(42, 0)).toBe(42);
  });
});

describe("trovaVoce — solo match esatti, mai somiglianze", () => {
  const voci = [
    V("a", "TU-100", "Tubo rame 22mm"),
    V("b", "TU-200", "Tubo rame 28mm"),
    V("c", null, "Curva 90 gradi"),
  ];

  it("preferisce il codice quando c'e'", () => {
    expect(trovaVoce(voci, { codice: "tu-100", descrizione: "qualsiasi" })?.id).toBe("a");
  });

  it("senza codice abbina per descrizione esatta, ignorando maiuscole e spazi doppi", () => {
    expect(trovaVoce(voci, { descrizione: "  curva  90 GRADI " })?.id).toBe("c");
  });

  it("una descrizione simile ma non identica NON suggerisce niente", () => {
    expect(trovaVoce(voci, { descrizione: "Tubo rame" })).toBeNull();
  });

  it("descrizioni duplicate nel listino = ambiguita' = nessun suggerimento", () => {
    const doppie = [...voci, V("d", null, "Curva 90 gradi", 99)];
    expect(trovaVoce(doppie, { descrizione: "Curva 90 gradi" })).toBeNull();
  });

  it("codice duplicato = ambiguita', anche se le descrizioni differiscono", () => {
    const doppie = [...voci, V("e", "TU-100", "Altro tubo")];
    expect(trovaVoce(doppie, { codice: "TU-100", descrizione: "x" })).toBeNull();
  });
});

describe("parseImporto — i decimali all'italiana", () => {
  it("legge i formati veri", () => {
    expect(parseImporto("1.234,56")).toBe(1234.56);
    expect(parseImporto("12,5")).toBe(12.5);
    expect(parseImporto("12.5")).toBe(12.5);
    expect(parseImporto("€ 1.200,00")).toBe(1200);
    expect(parseImporto("1,234.56")).toBe(1234.56);
  });
  it("il punto delle migliaia senza virgola: «1.250» è milleduecentocinquanta", () => {
    expect(parseImporto("1.250")).toBe(1250);
    expect(parseImporto("1.234.567")).toBe(1234567);
    // Un gruppo che non è di tre cifre non è un importo: si scarta la riga, non si indovina.
    expect(parseImporto("1.25,50")).toBeNaN();
  });
  it("la robaccia diventa NaN, non zero", () => {
    expect(Number.isNaN(parseImporto("n.d."))).toBe(true);
    expect(Number.isNaN(parseImporto(""))).toBe(true);
  });
});

describe("parseVociIncollate — l'incolla da Excel", () => {
  it("un prezzo con il punto delle migliaia entra intero", () => {
    const { voci, scartate } = parseVociIncollate("CA-24\tCaldaia 24 kW\tpz\t1.250\t10\nCA-28\tCaldaia 28 kW\tpz\t1.390,50");
    expect(scartate).toEqual([]);
    expect(voci.map((v) => v.prezzo)).toEqual([1250, 1390.5]);
  });
  it("legge il tab di Excel con tutte e cinque le colonne", () => {
    const { voci, scartate } = parseVociIncollate(
      "TU-100\tTubo rame 22mm\tm\t8,40\t10\nTU-200\tTubo rame 28mm\tm\t11,20\t10",
    );
    expect(scartate).toHaveLength(0);
    expect(voci).toHaveLength(2);
    expect(voci[0]).toMatchObject({ codice: "TU-100", unita: "m", prezzo: 8.4, sconto_pct: 10 });
  });

  it("legge due sole colonne: descrizione e prezzo", () => {
    const { voci } = parseVociIncollate("Curva 90 gradi;3,20");
    expect(voci[0]).toMatchObject({ codice: null, descrizione: "Curva 90 gradi", prezzo: 3.2 });
  });

  it("salta l'intestazione senza segnalarla come errore", () => {
    const { voci, scartate } = parseVociIncollate("Codice\tDescrizione\tPrezzo\nA1\tSabbia\t5,00");
    expect(voci).toHaveLength(1);
    expect(scartate).toHaveLength(0);
  });

  it("una tab iniziale e' un codice vuoto: le colonne non slittano", () => {
    const { voci, scartate } = parseVociIncollate("\tGuanti da lavoro taglia L\tpaio\t3,20");
    expect(scartate).toHaveLength(0);
    expect(voci[0]).toMatchObject({
      codice: null, descrizione: "Guanti da lavoro taglia L", unita: "paio", prezzo: 3.2,
    });
  });

  it("le tab di troppo in coda non creano colonne fantasma", () => {
    const { voci, scartate } = parseVociIncollate("Silicone neutro\t4,80\t\t");
    expect(scartate).toHaveLength(0);
    expect(voci[0]).toMatchObject({ codice: null, descrizione: "Silicone neutro", prezzo: 4.8 });
  });

  it("la virgola non spezza mai le colonne: e' il decimale", () => {
    const { voci } = parseVociIncollate("Sabbia fine, lavata\t7,50".replace("\\t", "\t"));
    expect(voci[0].descrizione).toBe("Sabbia fine, lavata");
    expect(voci[0].prezzo).toBe(7.5);
  });

  it("le righe illeggibili finiscono tra le scartate col motivo, mai perse in silenzio", () => {
    const { voci, scartate } = parseVociIncollate("Voce buona\t10\nVoce senza prezzo\tboh\nsolo-una-cella");
    expect(voci).toHaveLength(1);
    expect(scartate).toHaveLength(2);
    expect(scartate[0].motivo).toMatch(/prezzo/i);
    expect(scartate[1].motivo).toMatch(/colonne/i);
  });

  it("normalizza regge il nulla", () => {
    expect(normalizza(null)).toBe("");
    expect(normalizza("  A  B ")).toBe("a b");
  });
});

describe("preferisciVociInVigore", () => {
  const v = (id: string, descrizione: string, scaduto: string | null, codice: string | null = null): VoceListinoFornitore =>
    ({ id, codice, descrizione, unita: null, prezzo: 1, sconto_pct: 0, listinoScadutoIl: scaduto });

  it("lo stesso articolo nel listino buono e in uno scaduto: resta solo quello buono", () => {
    // Senza questo, trovaVoce ne vedrebbe due, le chiamerebbe ambigue e non
    // suggerirebbe piu' niente proprio dove un prezzo valido c'era.
    const fuse = preferisciVociInVigore([v("a", "Sabbia lavata", null), v("b", "Sabbia lavata", "2025-12-31")]);
    expect(fuse.map((x) => x.id)).toEqual(["a"]);
    expect(trovaVoce(fuse, { descrizione: "Sabbia lavata" })?.id).toBe("a");
  });

  it("l'articolo che sta solo nel listino scaduto resta, con la sua data", () => {
    const fuse = preferisciVociInVigore([v("a", "Sabbia lavata", null), v("b", "Ghiaia 15-30", "2025-12-31")]);
    expect(fuse.map((x) => x.id).sort()).toEqual(["a", "b"]);
    expect(trovaVoce(fuse, { descrizione: "Ghiaia 15-30" })?.listinoScadutoIl).toBe("2025-12-31");
  });

  it("vale anche per il codice, non solo per la descrizione", () => {
    const fuse = preferisciVociInVigore([
      v("a", "Cemento 32.5", null, "CEM-325"),
      v("b", "Cemento 32,5 R sfuso", "2025-12-31", "CEM-325"),
    ]);
    expect(fuse.map((x) => x.id)).toEqual(["a"]);
  });

  it("due voci ugualmente valide restano due: l'ambiguita' vera non si risolve inventando", () => {
    const fuse = preferisciVociInVigore([v("a", "Sabbia lavata", null), v("b", "Sabbia lavata", null)]);
    expect(fuse).toHaveLength(2);
    expect(trovaVoce(fuse, { descrizione: "Sabbia lavata" })).toBeNull();
  });

  it("tutte scadute: si tengono tutte, il prezzo vecchio e' meglio di nessun prezzo", () => {
    const fuse = preferisciVociInVigore([v("a", "Sabbia lavata", "2025-12-31"), v("b", "Ghiaia 15-30", "2024-06-30")]);
    expect(fuse).toHaveLength(2);
  });

  it("fra due voci entrambe scadute non sceglie la meno vecchia: restano ambigue", () => {
    // Nessuna delle due e' un prezzo pattuito, e indovinare quale sia «meno
    // sbagliata» e' peggio che non suggerire: chi compra chiede al fornitore.
    const fuse = preferisciVociInVigore([v("a", "Sabbia lavata", "2025-12-31"), v("b", "Sabbia lavata", "2024-06-30")]);
    expect(fuse).toHaveLength(2);
    expect(trovaVoce(fuse, { descrizione: "Sabbia lavata" })).toBeNull();
  });
});

it("non applica il prezzo del bancale a un pezzo con lo stesso codice", () => {
  const articolo = { ...V("a", "C", "Tavola"), unita: "bancale" };
  expect(trovaVoce([articolo], { codice: "C", descrizione: "Tavola", unita: "pz" })).toBeNull();
  expect(trovaVoce([{ ...articolo, unita: "mq" }], { codice: "C", descrizione: "Tavola", unita: "m²" })).toBeTruthy();
});
it("segnala gli sconti fuori scala e i prezzi malformati senza trasformarli in prezzi validi", () => {
  const esito = parseVociIncollate("A;Posa;mq;10;12,5%\nB;Posa;mq;10;110\nC;Posa;mq;10;abc\nD;Posa;mq;1.2.3,4;10");
  expect(esito.voci).toHaveLength(1);
  expect(esito.voci[0].sconto_pct).toBe(12.5);
  expect(esito.scartate).toHaveLength(3);
});
