/**
 * A2 della revisione del 18/12: chi non ha «Venduto e importi» sul cliente riceve valore_ordini
 * nullo da agenzia_percorso. Nullo non è zero: si scrive «dato non condiviso», il ritorno non si
 * calcola, e un totale con una riga riservata resta riservato.
 */
import { describe, expect, it } from "vitest";
import { comeSiArriva } from "@/lib/agenzia/comeSiArriva";
import { indiciPercorso, perCanale, percorsoDaRiga, sommaNota, testoPercentuale, volte, type RigaPercorso } from "@/lib/agenzia/kpi";

const riga = (p: Partial<RigaPercorso> = {}): RigaPercorso => ({ chiave: "c1", campagna: "Infissi", canale: "meta", spesa: 1000, lead: 50, contattati: 40, fissati: 10, svolti: 8,
  senza_esito: 0, preventivi: 5, ordini: 2, clienti: 2, valore_ordini: 20000, vinte: 0, valore_vinte: 0, ...p });

describe("importi degli ordini non condivisi", () => {
  it("il ritorno e lo scontrino medio dicono «dato non condiviso», non zero", () => {
    const ix = indiciPercorso(percorsoDaRiga(riga({ valore_ordini: null })));
    expect(volte(ix.ritorno)).toBe("n.d. · dato non condiviso");
    expect(testoPercentuale(ix.ticketMedio)).toBe("n.d. · dato non condiviso");
    expect(volte(indiciPercorso(percorsoDaRiga(riga())).ritorno)).toBe("20×");
  });

  it("«Come si arriva» non mostra 0 € né un ritorno", () => {
    const passi = comeSiArriva(riga({ valore_ordini: null }), { modo: "coorte", finestra: 90 });
    expect(passi.find((p) => p.nome === "Valore ordini")?.numero).toBe("n.d. · dato non condiviso");
    expect(passi.find((p) => p.nome === "Ritorno sulla spesa")?.numero).toBe("n.d. · dato non condiviso");
    expect(passi.find((p) => p.nome === "Ordini")?.numero).toBe("2");
  });

  it("un totale con una riga riservata resta riservato", () => {
    expect(sommaNota(100, null)).toBeNull();
    expect(sommaNota(100, 50)).toBe(150);
    const [g] = perCanale([riga(), riga({ chiave: "c2", valore_ordini: null })]);
    expect(g.valore_ordini).toBeNull();
    expect(g.ordini).toBe(4);
  });
});
