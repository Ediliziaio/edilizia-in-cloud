import { describe, expect, it } from "vitest";
import { vociDaBozza } from "@/lib/orders/salBozzaModifica";
import { prepareSalLines } from "@/lib/orders/salDraft";
import { preparaSottofasi } from "@/lib/orders/salSottofasi";
import type { VoceBozza } from "@/lib/orders/salBozzaModifica";
import type { VoceSalDraft } from "@/lib/orders/salDaFasi";

/** Una bozza riaperta nel modulo deve risalvarsi identica se non si tocca niente (07/12/2026). */
const salvate: VoceBozza[] = [
  { descrizione: "Opere murarie", importo_contrattuale: 12_000, percentuale_avanzamento: 90, note: null, fase_id: "f1",
    sal_voci_sottofasi: [
      { sottofase_id: "s2", posizione: 1, descrizione: "Tramezzi", unita: "m²", quantita_contratto: 200, quantita_a_oggi: 180, importo_contrattuale: 8_000, percentuale_avanzamento: 90 },
      { sottofase_id: "s1", posizione: 0, descrizione: "Tracce", unita: null, quantita_contratto: null, quantita_a_oggi: null, importo_contrattuale: 4_000, percentuale_avanzamento: 90 },
    ] },
  { descrizione: "Voce libera", importo_contrattuale: "1500.5", percentuale_avanzamento: "33.33", note: "a misura" },
];

describe("riaprire una bozza di SAL", () => {
  it("riporta voci, importi, percentuali e note come salvate", () => {
    const v = vociDaBozza(salvate);
    expect(v[0]).toMatchObject({ descrizione: "Opere murarie", importo_contrattuale: "12000", percentuale_avanzamento: "90", note: "", fase_id: "f1" });
    expect(v[1]).toMatchObject({ descrizione: "Voce libera", importo_contrattuale: "1500,5", percentuale_avanzamento: "33,33", note: "a misura" });
    expect(v[1].fase_id).toBeUndefined();
  });

  it("le sottofasi tornano nell'ordine salvato, con la quantità solo dove c'è il contratto", () => {
    const s = vociDaBozza(salvate)[0].sottofasi!;
    expect(s.map((x) => x.descrizione)).toEqual(["Tracce", "Tramezzi"]);
    expect(s[1]).toMatchObject({ quantita_contratto: 200, quantita_a_oggi: "180", percentuale_avanzamento: "90" });
    expect(s[0].quantita_a_oggi).toBe("");
  });

  it("una quantità con i decimali torna uguale: 1,125 resta 1,125", () => {
    const [v] = vociDaBozza([{ descrizione: "Getto", importo_contrattuale: 900, percentuale_avanzamento: 50, note: null, fase_id: "f1",
      sal_voci_sottofasi: [{ sottofase_id: "s1", posizione: 0, descrizione: "Getto", unita: "m³", quantita_contratto: 2.25, quantita_a_oggi: 1.125, importo_contrattuale: 900, percentuale_avanzamento: 50 }] }]);
    expect(v.sottofasi![0].quantita_a_oggi).toBe("1,125");
    expect(preparaSottofasi(v.sottofasi!, "Voce 1")[0].quantita_a_oggi).toBe(1.125);
  });

  it("i pesi vengono dalle fasi della commessa, le percentuali no", () => {
    const daFasi: VoceSalDraft[] = [{ descrizione: "Opere murarie", importo_contrattuale: "12000", percentuale_avanzamento: "100", note: "", fase_id: "f1",
      sottofasi: [{ sottofase_id: "s1", descrizione: "Tracce", peso: 3, unita: null, quantita_contratto: null, quantita_a_oggi: "", importo_contrattuale: 4000, percentuale_avanzamento: "100" }] }];
    const s = vociDaBozza(salvate, daFasi)[0].sottofasi!;
    expect(s[0]).toMatchObject({ peso: 3, percentuale_avanzamento: "90" });
    expect(s[1].peso).toBe(1);
  });

  it("risalvata senza modifiche dà lo stesso totale e lo stesso dettaglio", () => {
    const v = vociDaBozza(salvate);
    expect(prepareSalLines(v).total).toBe(10_800 + 500.12);
    expect(preparaSottofasi(v[0].sottofasi!, "Voce 1").map((r) => [r.descrizione, r.quantita_a_oggi, r.percentuale_avanzamento]))
      .toEqual([["Tracce", null, 90], ["Tramezzi", 180, 90]]);
  });
});
