/** Numeri scritti all'italiana dall'offerta al magazzino: «1.250» è milleduecentocinquanta (23/12/2026). */
import { describe, expect, it, vi } from "vitest";
import { aumentoAcquisto, daConfezioni, leggiQuantitaMovimento, quantitaScritta, quantitaScrittaOZero } from "@/lib/magazzino/quantitaMovimento";
import { proponiQuantitaEstratte } from "@/lib/orders/proposteArrivoOda";
import { prezzoNelCampo } from "@/lib/orders/prezzoNelCampo";
import { salvaPrezzoRdo } from "@/lib/orders/salvaPrezzoRdo";
import { conSigla, senzaSiglaDoppia } from "@/lib/orders/conSigla";
import { numeroScritto } from "@/lib/parseDecimalIT";
import { erroreVerificaDDT } from "@/lib/ddt/verificaNuovoDDT";

describe("prezzo di un'offerta", () => {
  it.each([["1.250", 1250], ["1.250,50", 1250.5], ["1250,5", 1250.5], ["12.5", 12.5], ["0,1234", 0.1234]])("«%s» si salva come %d", async (raw, atteso) => {
    const salva = vi.fn().mockResolvedValue(undefined);
    await salvaPrezzoRdo({ raw, precedente: null, salva });
    expect(salva).toHaveBeenCalledWith(atteso);
  });
  it("un testo che non si legge non cancella il prezzo salvato", async () => {
    const salva = vi.fn();
    await expect(salvaPrezzoRdo({ raw: "12a", precedente: 80, salva })).rejects.toThrow();
    expect(salva).not.toHaveBeenCalled();
  });
  it("il prezzo rimesso nel campo si rilegge uguale", () => {
    expect(prezzoNelCampo(1250)).toBe("1.250,00");
    expect(prezzoNelCampo(null)).toBe("");
    for (const n of [0, 0.1234, 23.5, 1250, 1250.5, 1234567.89]) expect(numeroScritto(prezzoNelCampo(n))).toBe(n);
  });
});

describe("quantità di magazzino", () => {
  it("le migliaia col punto non diventano decimali", () => {
    expect(quantitaScritta("1.250")).toBe(1250);
    expect(quantitaScritta("62,5")).toBe(62.5);
    expect(quantitaScritta("0,125")).toBe(0.125);
    for (const testo of ["", "0", "-2", "12a", "1,2,3"]) expect(quantitaScritta(testo)).toBeNull();
    expect(quantitaScrittaOZero("0")).toBe(0);
    for (const testo of ["", "-2", "12a"]) expect(quantitaScrittaOZero(testo)).toBeNull();
  });
  it("i numeri che arrivano dal server col punto restano decimali", () => {
    expect(leggiQuantitaMovimento("12.125")).toBe(12.125);
  });
  it("le confezioni accettano un prezzo con le migliaia e rifiutano i millesimi", () => {
    expect(daConfezioni("1", "100", "1.250")).toEqual({ quantita: 100, prezzo: "12,5" });
    expect(daConfezioni("2", "1.000", "")).toEqual({ quantita: 2000, prezzo: "" });
    expect(daConfezioni("1", "100", "12,345")).toBeNull();
    expect(aumentoAcquisto(1000, "1.250")).toBe(25);
  });
  it("la quantità letta dalla bolla torna uguale nel campo", () => {
    const righe = [{ id: "a", sku: "CEM", description: "Cemento" }];
    const { quantita } = proponiQuantitaEstratte(righe, { a: 2000 }, [{ code: "CEM", quantity: 12.125 }]);
    expect(numeroScritto(quantita.a)).toBe(12.125);
  });
  it("la quantità di una bolla senza righe si controlla come è scritta", () => {
    const base = { data: "2026-12-23", stato: "ricevuto", righe: [] as Parameters<typeof erroreVerificaDDT>[0]["righe"], haDocumento: false };
    expect(erroreVerificaDDT({ ...base, quantita: "1.250,5" })).toBeNull();
    expect(erroreVerificaDDT({ ...base, quantita: "12a" })).toBe("La quantità ricevuta non può essere negativa o non valida.");
    expect(erroreVerificaDDT({ ...base, quantita: "-1" })).toBe("La quantità ricevuta non può essere negativa o non valida.");
  });
});

describe("sigla davanti al numero di un documento", () => {
  it("non si ripete se il numero la contiene già", () => {
    expect(conSigla("ODA", "ODA-2026-0061")).toBe("ODA-2026-0061");
    expect(conSigla("DDT", "DDT 45")).toBe("DDT 45");
    expect(conSigla("DDT", "ddt-45")).toBe("ddt-45");
  });
  it("si aggiunge quando manca, anche se il numero comincia con lettere simili", () => {
    expect(conSigla("DDT", "45")).toBe("DDT 45");
    expect(conSigla("DDT", "DDTX1")).toBe("DDT DDTX1");
  });
  it("si toglie dalle note che la dicono due volte, e solo da quelle", () => {
    expect(senzaSiglaDoppia("Uscita U-2026-0002 · DDT DDT-2026-0001")).toBe("Uscita U-2026-0002 · DDT-2026-0001");
    expect(senzaSiglaDoppia("DDT 1234/A · ODA ODA-2026-0061")).toBe("DDT 1234/A · ODA-2026-0061");
    expect(senzaSiglaDoppia("Reso al fornitore, DDT da rifare")).toBe("Reso al fornitore, DDT da rifare");
  });
});

describe("«Bolla» al posto di «DDT»", () => {
  it("non scrive due volte la sigla e lascia intero il numero delle bolle nostre", () => {
    expect(conSigla("Bolla", "845")).toBe("Bolla 845");
    expect(conSigla("Bolla", "DDT 845")).toBe("Bolla 845");
    expect(conSigla("Bolla", "DDT n. 12/B")).toBe("Bolla 12/B");
    expect(conSigla("Bolla", "DDT-2026-0001")).toBe("Bolla DDT-2026-0001");
    expect(conSigla("Bolla", null)).toBe("Bolla");
  });
});
