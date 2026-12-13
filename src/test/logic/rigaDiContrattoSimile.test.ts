import { describe, expect, it } from "vitest";
import { rigaDiContrattoSimile, type RigaContratto } from "@/lib/orders/rigaDiContrattoSimile";

/**
 * Riconoscere il materiale che il contratto già prevedeva (09/12/2026). È il punto in cui si
 * evita di pagarlo due volte: l'unica chiave che il sistema usa è `order_item_id`, e il materiale
 * scritto a mano sul rapportino non ce l'ha.
 */
describe("la riga di contratto che somiglia", () => {
  const righe: RigaContratto[] = [
    { id: "a", name: "Collante per cappotto", description: null },
    { id: "b", name: "Pannelli in polistirene EPS 100", description: null },
    { id: "c", name: null, description: "Tubo multistrato DN 20" },
  ];

  it("riconosce lo stesso materiale scritto in un altro modo", () => {
    expect(rigaDiContrattoSimile("collante", righe)?.id).toBe("a");
    expect(rigaDiContrattoSimile("PANNELLI polistirene", righe)?.id).toBe("b");
    expect(rigaDiContrattoSimile("tubo multistrato", righe)?.id).toBe("c");
  });

  it("quello che il contratto non prevedeva resta senza riga", () => {
    expect(rigaDiContrattoSimile("sabbia", righe)).toBeNull();
    expect(rigaDiContrattoSimile("nastro adesivo", righe)).toBeNull();
  });

  // Con due righe che somigliano, sceglierne una a caso metterebbe il costo sulla lavorazione
  // sbagliata: meglio lasciarlo a parte e farlo decidere all'ufficio.
  it("con due candidate non ne sceglie nessuna", () => {
    const due: RigaContratto[] = [{ id: "x", name: "Collante A", description: null }, { id: "y", name: "Collante B", description: null }];
    expect(rigaDiContrattoSimile("collante", due)).toBeNull();
  });

  it("un nome vuoto o di sole sigle non aggancia niente", () => {
    expect(rigaDiContrattoSimile("", righe)).toBeNull();
    expect(rigaDiContrattoSimile("x y", righe)).toBeNull();
  });

  // Singolare e plurale sono la stessa cosa: senza questo «pannelli» non trovava «Pannello».
  it("non si ferma su singolare e plurale", () => {
    const magazzino: RigaContratto[] = [{ id: "p9", name: "Pannello polistirene EPS 100", description: null }];
    expect(rigaDiContrattoSimile("pannelli in polistirene", magazzino)?.id).toBe("p9");
    expect(rigaDiContrattoSimile("sacchi di collante", [{ id: "s1", name: "Sacco collante", description: null }])?.id).toBe("s1");
  });

  // La radice vale anche sul femminile plurale, e non avvicina parole che non c'entrano.
  it("funziona sul femminile e non confonde parole diverse", () => {
    expect(rigaDiContrattoSimile("reti elettrosaldate", [{ id: "r1", name: "Rete elettrosaldata", description: null }])?.id).toBe("r1");
    expect(rigaDiContrattoSimile("pannello", [{ id: "x", name: "Pannolino", description: null }])).toBeNull();
  });
});
