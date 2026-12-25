import { describe, expect, it } from "vitest";
import { misuraImprobabile, misureImprobabili } from "@/lib/surveys/misureImprobabili";
import type { ElementTypeDefinition } from "@/types/surveys";

const cm = (key: string) => ({ key, label: key, unit: "cm" as const });

describe("misure improbabili: avvisano, non bloccano", () => {
  it("riconosce i millimetri scritti dove si lavora in centimetri", () => {
    expect(misuraImprobabile(cm("larghezza"), 1200)).toMatchObject({ dati: { metri: "12", giusta: "120", unita: "cm" } });
  });
  it("riconosce i metri scritti al posto dei centimetri", () => {
    expect(misuraImprobabile(cm("altezza"), 1.4)?.dati.giusta).toBe("140");
  });
  it("non disturba sulle misure vere, comprese le grandi vetrate", () => {
    for (const v of [40, 120, 240, 600]) expect(misuraImprobabile(cm("larghezza"), v)).toBeNull();
    expect(misuraImprobabile({ key: "altezza_foro", label: "", unit: "mm" }, 2200)).toBeNull();
  });
  it("zero e negativi sono sempre sbagliati; vuoto no", () => {
    expect(misuraImprobabile(cm("larghezza"), -3)?.frase).toMatch(/maggiore di zero/);
    expect(misuraImprobabile(cm("larghezza"), null)).toBeNull();
  });
  it("lascia stare spessori, note e tutto ciò che non è una luce", () => {
    expect(misuraImprobabile(cm("larghezza_telaio"), 7)).toBeNull();
    expect(misuraImprobabile({ key: "larghezza", label: "" }, 9000)).toBeNull();
  });
  it("vale solo per finestre e porte, non per facciate e tetti", () => {
    const tipo = (key: string) => ({ key, label: key, required_photos: [], sections: [{ key: "misure", label: "Misure", fields: [{ ...cm("larghezza"), type: "dimension" }] }] }) as unknown as ElementTypeDefinition;
    expect(misureImprobabili(tipo("infisso"), { larghezza: 1200 })).toHaveLength(1);
    expect(misureImprobabili(tipo("facciata"), { larghezza: 1200 })).toHaveLength(0);
  });
});
