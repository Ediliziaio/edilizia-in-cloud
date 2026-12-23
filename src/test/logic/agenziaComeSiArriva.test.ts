import { describe, expect, it } from "vitest";
import { comeSiArriva } from "@/lib/agenzia/comeSiArriva";
import type { RigaPercorso } from "@/lib/agenzia/kpi";

const riga = (x: Partial<RigaPercorso> = {}): RigaPercorso => ({
  chiave: "c1", campagna: "Ristrutturazioni", canale: "meta", spesa: 3000, lead: 150, contattati: 120, fissati: 30, svolti: 24, senza_esito: 2,
  preventivi: 15, ordini: 5, clienti: 4, valore_ordini: 66000, vinte: 0, valore_vinte: 0, ...x,
});
const passo = (r: RigaPercorso, nome: string, ctx = { modo: "coorte" as const, finestra: 90 }) => comeSiArriva(r, ctx).find((p) => p.nome === nome)!;

describe("come si arriva a questo numero", () => {
  it("scrive i conti coi numeri veri", () => {
    expect(passo(riga(), "Costo per lead")).toMatchObject({ numero: "20,00 €", regola: "3.000 € ÷ 150 = 20,00 €" });
    expect(passo(riga(), "Costo per ordine").regola).toBe("3.000 € ÷ 5 = 600 €");
    expect(passo(riga(), "Lead diventati clienti")).toMatchObject({ numero: "3%", regola: "4 lead con almeno un ordine ÷ 150 lead" });
    expect(passo(riga(), "Ritorno sulla spesa").numero).toBe("22×");
  });

  it("dice chi resta fuori a ogni passo", () => {
    expect(passo(riga(), "Contattati").fuori).toBe("30 lead senza nessun tentativo registrato");
    expect(passo(riga(), "Appuntamento svolto").fuori).toContain("6 fissati non svolti; 2 appuntamenti passati senza esito");
    expect(passo(riga(), "Ordini", { modo: "coorte", finestra: 90 }).fuori).toBeNull();
    expect(comeSiArriva(riga(), { modo: "coorte", finestra: 90, ordiniScollegati: 12 }).find((p) => p.nome === "Ordini")?.fuori).toContain("12 ordini del cliente");
  });

  it("la finestra e il modo cambiano la regola, non i numeri", () => {
    expect(passo(riga(), "Contattati").regola).toContain("entro 90 giorni");
    expect(passo(riga(), "Contattati", { modo: "periodo", finestra: 90 } as never).regola).toContain("nel periodo");
    // Nell'attività del periodo i contattati possono essere lead arrivati prima: niente «senza tentativo».
    expect(passo(riga(), "Contattati", { modo: "periodo", finestra: 90 } as never).fuori).toBeNull();
  });

  it("senza spesa il costo non è zero e non è infinito", () => {
    const r = riga({ spesa: null });
    expect(passo(r, "Costo per lead")).toMatchObject({ numero: "—", regola: "Nessuna spesa registrata: il costo non si calcola (non è zero)" });
    expect(passo(r, "Spesa").fuori).toBe("Nessuna spesa registrata per questa campagna");
    expect(passo(riga({ ordini: 0 }), "Costo per ordine").regola).toBe("3.000 € spesi e nessun ordine: il costo non si calcola");
  });

  it("le opportunità vinte restano a parte", () => {
    expect(passo(riga({ vinte: 2, valore_vinte: 18000 }), "Valore ordini").fuori).toContain("2 opportunità vinte");
  });
});
