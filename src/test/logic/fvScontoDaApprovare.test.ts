import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { scontoDaApprovareFv } from "../../../supabase/functions/_shared/fvSconto";

const regola = { scope: "globale", tipo_lavoro: null as string | null, importo_min: null as number | null, importo_max: null as number | null, approva_oltre_pct: 5 as number | null, sconto_max_pct: 10, is_active: true };

describe("sconto fotovoltaico da approvare", () => {
  it("sopra la soglia sì, sulla soglia o sotto no", () => {
    expect(scontoDaApprovareFv(11000, 10120, [regola])).toEqual({ pct: 8, soglia: 5 });
    expect(scontoDaApprovareFv(11000, 10450, [regola])).toBeNull();
    expect(scontoDaApprovareFv(10999.99, 10449.99, [regola])).toBeNull(); // l'arrotondamento al centesimo non blocca
    expect(scontoDaApprovareFv(11000, 11000, [regola])).toBeNull();
  });
  it("vale anche il prezzo a corpo: sotto il listino si approva, sopra o senza listino no", () => {
    expect(scontoDaApprovareFv(11000, 8250, [regola])).toEqual({ pct: 25, soglia: 5 });
    expect(scontoDaApprovareFv(11000, 12000, [regola])).toBeNull();
    expect(scontoDaApprovareFv(0, 8000, [regola])).toBeNull();
    expect(scontoDaApprovareFv(11000, null, [regola])).toBeNull(); // prezzo non ancora calcolato
  });
  it("se l'azienda non ha messo una soglia vale lo sconto massimo: 10% senza regole", () => {
    expect(scontoDaApprovareFv(11000, 8250, [])).toEqual({ pct: 25, soglia: 10 });
    expect(scontoDaApprovareFv(11000, 9900, [])).toBeNull(); // lo sconto al massimo passa come prima
    expect(scontoDaApprovareFv(11000, 8250, [{ ...regola, approva_oltre_pct: null, sconto_max_pct: 15 }])?.soglia).toBe(15);
  });
  it("contano solo le regole globali, attive, del fotovoltaico e di quell'importo; fra più soglie la più bassa", () => {
    expect(scontoDaApprovareFv(11000, 10120, [])).toBeNull();
    expect(scontoDaApprovareFv(11000, 10120, [{ ...regola, approva_oltre_pct: null }])).toBeNull();
    expect(scontoDaApprovareFv(11000, 10120, [{ ...regola, scope: "per_commerciale" }])).toBeNull();
    expect(scontoDaApprovareFv(11000, 10120, [{ ...regola, tipo_lavoro: "serramenti" }])).toBeNull();
    expect(scontoDaApprovareFv(11000, 10120, [{ ...regola, is_active: false }])).toBeNull();
    expect(scontoDaApprovareFv(11000, 10120, [{ ...regola, importo_min: 20000 }])).toBeNull();
    expect(scontoDaApprovareFv(11000, 10120, [regola, { ...regola, tipo_lavoro: "Fotovoltaico", approva_oltre_pct: 3 }])?.soglia).toBe(3);
  });
  it("il server ricontrolla solo le bozze, e non l'anteprima", () => {
    const src = readFileSync("supabase/functions/fv-genera-pdf/index.ts", "utf8");
    expect(src).toContain('if (!soloAnteprima && prog.stato === "bozza" && (aCorpo || Number(prog.sconto_eur_applicato) > 0))');
    expect(src).toContain('["can_approve_discounts"]');
  });
});
