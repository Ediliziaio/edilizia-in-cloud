import { describe, expect, it } from "vitest";
import { confrontaRiparto, controllaRiparto, esitoRichiesta } from "@/lib/commercialista/ripartoProposta";

describe("riparto proposto dallo studio", () => {
  it("10.000 € su A e B: 6.000 + 4.000 quadra, nulla resta fuori", () => {
    const c = controllaRiparto(10000, [{ order_id: "A", importo: 6000 }, { order_id: "B", importo: 4000 }]);
    expect(c).toEqual({ totale: 10000, residuo: 0, errori: [], pronto: true });
  });

  it("una parte può restare senza commessa, ma le quote non superano l'imponibile", () => {
    expect(controllaRiparto(10000, [{ order_id: "A", importo: 6000 }]).residuo).toBe(4000);
    const troppo = controllaRiparto(10000, [{ order_id: "A", importo: 6000 }, { order_id: "B", importo: 4000.5 }]);
    expect(troppo.pronto).toBe(false);
    expect(troppo.errori[0]).toContain("0,50 €");
  });

  it("rifiuta doppioni, importi vuoti e la proposta senza commesse", () => {
    expect(controllaRiparto(100, [{ order_id: "A", importo: 50 }, { order_id: "A", importo: 50 }]).errori).toContain("Una commessa compare due volte.");
    expect(controllaRiparto(100, [{ order_id: "A", importo: 0 }]).errori).toContain("Ogni commessa ha bisogno di un importo.");
    expect(controllaRiparto(100, [{ order_id: "", importo: 10 }]).errori).toContain("Scegli almeno una commessa.");
  });

  it("il confronto mostra il prima e il dopo di ogni commessa, anche di quella tolta", () => {
    const righe = confrontaRiparto(
      [{ order_id: "C", commessa: "C-03", importo: 10000 }],
      [{ order_id: "A", commessa: "A-01", importo: 6000 }, { order_id: "B", commessa: "B-02", importo: 4000 }],
    );
    expect(righe).toEqual([
      { order_id: "A", commessa: "A-01", prima: 0, dopo: 6000, differenza: 6000 },
      { order_id: "B", commessa: "B-02", prima: 0, dopo: 4000, differenza: 4000 },
      { order_id: "C", commessa: "C-03", prima: 10000, dopo: 0, differenza: -10000 },
    ]);
    // Il totale dei costi delle commesse non cambia: si sposta, non si moltiplica.
    expect(righe.reduce((s, r) => s + r.differenza, 0)).toBe(0);
  });

  it("distingue la proposta approvata e applicata da quella approvata ma ancora da eseguire", () => {
    expect(esitoRichiesta({ status: "approved", resource_type: "fattura_riparto", payload: { applicata: { il: "x" } } })).toBe("Approvata e applicata");
    expect(esitoRichiesta({ status: "approved", resource_type: "fattura_riparto", payload: {} })).toBe("Approvata, da eseguire");
    expect(esitoRichiesta({ status: "approved", resource_type: "proposta", payload: {} })).toBe("Approvata, da eseguire");
    expect(esitoRichiesta({ status: "approved", resource_type: "commessa_descrizione", payload: {} })).toBe("Approvata e applicata");
    expect(esitoRichiesta({ status: "pending", resource_type: "proposta", payload: {} })).toBe("In attesa");
  });
});
