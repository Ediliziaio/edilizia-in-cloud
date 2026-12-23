import { describe, expect, it } from "vitest";
import { blocchiContratto, impaginaTratti, rigaDaTratti, stiliInTesto, trattiDiRiga } from "@/lib/computo/testoContratto";
import { contrattoDaDoc, contrattoUniforme, docDaContratto } from "@/lib/computo/contrattoEditor";
import { condizioniStandard } from "@/lib/condizioniStandard";

describe("testo del contratto", () => {
  it.each([
    ["Prezzo **fisso** e *indicativo*", [{ t: "Prezzo " }, { t: "fisso", b: true }, { t: " e " }, { t: "indicativo", i: true }]],
    ["***tutto*** ++sotto++", [{ t: "tutto", b: true, i: true }, { t: " " }, { t: "sotto", u: true }]],
    ["**a***b*", [{ t: "a", b: true }, { t: "b", i: true }]],
  ])("legge %s", (riga, attesi) => {
    const t = trattiDiRiga(riga).map(x => ({ t: x.t, ...(x.b ? { b: true } : {}), ...(x.i ? { i: true } : {}), ...(x.u ? { u: true } : {}) }));
    expect(t).toEqual(attesi);
    expect(rigaDaTratti(trattiDiRiga(riga))).toBe(riga);
  });
  it.each(["5*3*2 = 30", "Prezzi (*) esclusi (*)", "C++ e basta", "2 * 3 * 4", "Un * solo"])("lascia stare gli asterischi veri: %s", riga => {
    expect(trattiDiRiga(riga).map(x => x.t).join("")).toBe(riga);
    expect(trattiDiRiga(riga).some(x => x.b || x.i || x.u)).toBe(false);
    expect(trattiDiRiga(rigaDaTratti([{ t: riga }])).map(x => x.t).join("")).toBe(riga);
  });
  it("tiene gli spazi fuori dai segni e non stampa mai un «**» spaiato", () => {
    expect(rigaDaTratti([{ t: "Importo " }, { t: " netto ", b: true }, { t: "di" }])).toBe("Importo  **netto** di");
    expect(trattiDiRiga("**Piano: 30% alla firma").map(x => x.t).join("")).toBe("Piano: 30% alla firma");
  });
  it.each(["generico", "serramenti"] as const)("il contratto standard %s torna uguale dopo l'editor", settore => {
    const testo = condizioniStandard(settore), dopo = contrattoUniforme(testo);
    const righe = (s: string) => blocchiContratto(s).filter(b => b.tipo !== "vuota");
    expect(righe(dopo)).toEqual(righe(testo));
    expect(contrattoUniforme(dopo)).toBe(dopo);
  });
  it("tiene campi, elenchi e grassetti attorno ai campi", () => {
    const testo = "# Patti\n\n## 1. Oggetto\n**{{cliente.nome_completo}}** paga {{preventivo.totale}}.\n- uno\n- due\n3. terzo\n4. quarto\n\nFine";
    const doc = docDaContratto(testo);
    expect(JSON.stringify(doc)).toContain('"type":"campo","attrs":{"chiave":"cliente.nome_completo"},"marks":[{"type":"bold"}]');
    expect(contrattoDaDoc(doc)).toBe(testo);
  });
  it("va a capo senza perdere parole e senza uscire dalla riga", () => {
    const righe = impaginaTratti(trattiDiRiga(`Testo **in grassetto** lungo ${"x".repeat(30)} fine`), 12, x => x.t.length);
    expect(righe.every(r => r.map(x => x.t).join("").trimEnd().length <= 12)).toBe(true);
    expect(righe.map(r => r.map(x => x.t).join("")).join("").replace(/\s/g, "")).toBe(`Testoingrassettolungo${"x".repeat(30)}fine`);
  });
  it("porta grassetti ed elenchi dai contratti caricati dall'azienda", () => {
    expect(stiliInTesto("<p>Il <strong>Cliente </strong>paga</p><ul><li><p>uno</p></li></ul><ol><li><p>a</p></li><li><p>b</p></li></ol>").replace(/<[^>]+>/g, "|"))
      .toMatch(/Il \*\*Cliente\*\* paga.*- uno.*1\. a.*2\. b/s);
  });
});
