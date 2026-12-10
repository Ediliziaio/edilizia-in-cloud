import { describe, expect, it } from "vitest";
import { richiestaPaginaComputo, verificaPaginaComputo } from "../../../supabase/functions/_shared/computoOcrPagina";
describe("OCR: pagina originale e allegato a pagina singola", () => {
  it("mantiene la provenienza senza richiedere la pagina n dentro un PDF a pagina singola", () => {
    expect(richiestaPaginaComputo(14)).toContain("UNA SOLA PAGINA");
    expect(richiestaPaginaComputo(14)).toContain("pagina fisica 14");
    expect(richiestaPaginaComputo(14)).toContain("NON cercare una pagina 14 dentro questo allegato");
    expect(() => richiestaPaginaComputo(0)).toThrow();
  });
  it.each([
    "Il documento contiene una sola pagina, quindi non posso trascrivere la pagina 2 perché non è presente.",
    "Non è disponibile una pagina 3. Inviami il file corretto.",
    "Non riesco a leggere la pagina allegata.",
    "Per procedere puoi caricare il file con la pagina richiesta.",
    "",
  ])("un rifiuto non diventa una pagina OCR completa: %s", text => {
    expect(() => verificaPaginaComputo(text, 2)).toThrow(/trascrizione non disponibile/);
  });
  it("conserva il testo anche quando la numerazione stampata differisce da quella fisica", () => {
    const text = "COMPUTO METRICO ESTIMATIVO pag.1\n1 A.03.004.a Demolizione strada mc 1.750,00 4,19 7.332,50";
    expect(verificaPaginaComputo(text, 2)).toBe(text);
  });
});
