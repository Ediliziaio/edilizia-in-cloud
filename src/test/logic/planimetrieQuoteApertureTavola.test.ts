import { MASSIMO_QUOTE_OCR, validaQuoteOcrVani } from "../../../shared/planimetrie/quoteOcr";
import { messaggiIniziali } from "../../../supabase/functions/planimetria-genera/genera";
import { describe, expect, it } from "vitest";
import { posizionaQuoteOcr, quoteApertureOrtogonali, quoteApertureTavola, unificaQuoteTavola } from "@/lib/planimetrie/quoteApertureTavola";
import type { PlanText } from "@/lib/preventivi/planReading";

function riga(text: string, x: number, y: number, w = 0.02, h = 0.01, confidence = 1): PlanText {
  return { text, bbox: [x, y, w, h], confidence };
}

describe("quote OCR delle aperture", () => {
  it("accoppia due cifre centrate e conserva il riquadro di entrambe", () => {
    const [quota] = quoteApertureTavola([
      riga("90", 0.203, 0.5), riga("230", 0.2, 0.513, 0.027), riga("500", 0.3, 0.513),
    ]);
    expect(quota.testo).toBe("90/230");
    expect(quota.zona).toMatchObject({ x: 0.2, y: 0.5 });
    expect(quota.zona.larghezza).toBeCloseTo(0.027);
    expect(quota.zona.altezza).toBeCloseTo(0.023);
  });

  it("rifiuta cifre lontane, disallineate, ambigue o incerte", () => {
    const a = riga("80", 0.2, 0.3);
    expect(quoteApertureTavola([a, riga("210", 0.22, 0.314)])).toEqual([]);
    expect(quoteApertureTavola([a, riga("210", 0.2, 0.325)])).toEqual([]);
    expect(quoteApertureTavola([a, riga("210", 0.2, 0.314, 0.02, 0.01, 0.5)])).toEqual([]);
    expect(quoteApertureTavola([a, riga("210", 0.198, 0.313), riga("230", 0.204, 0.315)])).toEqual([]);
  });

  it("rifiuta numeri restituiti dal basso verso l’alto in una vista capovolta", () => {
    expect(quoteApertureTavola([riga("80", 0.2, 0.313), riga("210", 0.2, 0.3)])).toEqual([]);
  });

  it("recupera quote ortogonali già riconosciute nello stesso ritaglio", () => {
    const r = [riga("240", 0.2, 0.3, 0.013, 0.031), riga("230", 0.219, 0.3, 0.013, 0.031)];
    const [quota] = quoteApertureOrtogonali(r, 1000, 1000);
    expect(quota.testo).toBe("240/230");
    expect(quota.zona.x).toBeCloseTo(0.2);
    expect(quota.zona.y).toBeCloseTo(0.3);
    expect(quota.zona.larghezza).toBeCloseTo(0.032);
    expect(quota.zona.altezza).toBeCloseTo(0.031);
  });

  it("unisce letture concordi entro tolleranza e conserva vani distinti della stessa misura", () => {
    const quote = quoteApertureTavola([
      riga("80/210", 0.2, 0.3), riga("80×210", 0.206, 0.304), riga("80 x 210", 0.232, 0.3),
    ]);
    expect(unificaQuoteTavola(quote)).toEqual([quote[0], quote[2]]);
  });

  it("usa le letture ortogonali nelle zone senza una lettura frontale", () => {
    const [frontale, inversa, distinta] = quoteApertureTavola([
      riga("400/230", 0.2, 0.3), riga("230/400", 0.206, 0.302), riga("240/230", 0.232, 0.3),
    ]);
    expect(unificaQuoteTavola([frontale], [inversa, distinta])).toEqual([frontale, distinta]);
  });

  it("scarta OCR discordanti nella stessa zona", () => {
    const quote = quoteApertureTavola([
      riga("210/80", 0.2, 0.3), riga("80/210", 0.206, 0.302), riga("90/230", 0.232, 0.3),
    ]);
    expect(unificaQuoteTavola(quote)).toEqual([quote[2]]);
  });
});

describe("quote OCR inviate con il documento", () => {
  it("limita e valida il campo separato", () => {
    const quota = { cm: "90/230", x: 510, y: 0 };
    expect(validaQuoteOcrVani([
      quota, { cm: "80/210", x: -1, y: 0 }, { cm: "80/210", x: 0, y: 1.5 },
      { cm: "90/230 altro testo", x: 0, y: 0 }, { cm: "90/230", x: "500", y: 0 },
    ])).toEqual([quota]);
    expect(validaQuoteOcrVani(Array.from({ length: MASSIMO_QUOTE_OCR + 1 }, () => quota))).toHaveLength(MASSIMO_QUOTE_OCR);
  });

  it("invia le 100 posizioni valide dopo il ritaglio senza consumare il limite per le quote esterne", () => {
    const quote = Array.from({ length: 100 }, (_, i) => ({ testo: "90/230", zona: { x: i / 200 + 0.25, y: 0.5, larghezza: 0.002, altezza: 0.002 } }));
    const scartate = Array.from({ length: 100 }, () => ({ ...quote[0], zona: { ...quote[0].zona, x: 0.01 } }));
    const anteprima = { larghezza: 1000, altezza: 1000, foglio: { x: 250, y: 0, larghezza: 500, altezza: 1000 } };
    const inviata = { larghezza: 500, altezza: 1000, foglio: { ...anteprima.foglio, x: 0 } };
    const valide = posizionaQuoteOcr([...scartate, ...quote], anteprima, inviata);
    expect(valide).toHaveLength(100);
    const messaggio = messaggiIniziali({ ingresso: "documento", file: { mime: "image/png", dataUrl: "data:image/png;base64,AA==" }, quoteOcrVani: valide })[1];
    expect(JSON.stringify(messaggio.content)).toContain("90/230 @ 992,501");
    expect(JSON.stringify(messaggio.content).match(/90\/230 @ /g)).toHaveLength(100);
  });

  it("passa al modello le posizioni distinte mantenendo la nota dell’utente", () => {
    const messaggi = messaggiIniziali({
      ingresso: "documento", nota: "Controlla il piano primo.",
      file: { mime: "image/png", dataUrl: "data:image/png;base64,AAAA" },
      quoteOcrVani: [{ cm: "80/210", x: 500, y: 200 }, { cm: "80/210", x: 500, y: 700 }],
    });
    const content = messaggi[1].content;
    expect(content).toEqual(expect.arrayContaining([expect.objectContaining({
      type: "text",
      text: expect.stringMatching(/Controlla il piano primo\.[\s\S]*80\/210 @ 500,200; 80\/210 @ 500,700/),
    })]));
  });
});
