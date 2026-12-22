import { describe, expect, it } from "vitest";
import { distintaCheCopre, metodoPagamento, pagabileInsieme, scelta } from "@/lib/scadenzario/pagaInsieme";
import { giaCollegato, impedimento, rateDaMostrare, sceltePredefinite, type PropostaDistinta } from "@/lib/finance/distintaRiba";
import type { RigaRegistro } from "@/lib/finance/distinteRegistro";

const s = (x: object) => ({ auto_source: "fonte_costo", cost_id: "c", payment_method: "riba", amount: 100, paid_amount: 0, ...x }) as Parameters<typeof pagabileInsieme>[0];
const d = (data: string, x: object = {}) => ({ movimento_id: data, data, strumento: "riba", stato: "da_abbinare", ...x }) as unknown as RigaRegistro;

describe("pagare insieme", () => {
  it("solo costi registrati, con un residuo, e non in contanti o con assegno", () => {
    expect(pagabileInsieme(s({}))).toBe(true);
    expect(pagabileInsieme(s({ payment_method: null }))).toBe(true);
    for (const no of [{ auto_source: "fonte_fattura" }, { cost_id: null as string | null }, { payment_method: "contanti" }, { payment_method: "MP02" }, { paid_amount: 100 }])
      expect(pagabileInsieme(s(no))).toBe(false);
  });
  it("scrive il metodo come il pagamento singolo", () => {
    expect(["MP12", "sdd", "MP05", null, "carta"].map(metodoPagamento)).toEqual(["ri.ba", "rid", "bonifico", "bonifico", "carta"]);
  });
  it("propone le scadute alla data, ma la scelta a mano vince", () => {
    expect(scelta({ id: "a", data: "2026-12-31" }, "2026-12-22", new Map())).toBe(false);
    expect(scelta({ id: "a", data: "2026-12-22" }, "2026-12-22", new Map())).toBe(true);
    expect(scelta({ id: "a", data: "" }, "2026-12-22", new Map())).toBe(false);
    expect(scelta({ id: "a", data: "2026-12-01" }, "2026-12-22", new Map([["a", false]]))).toBe(false);
  });
  it("la distinta è la prima ancora aperta entro sette giorni", () => {
    const r = [d("2026-11-07"), d("2026-11-02"), d("2026-10-31", { stato: "abbinata" }), d("2026-11-01", { strumento: "rid" })];
    expect(distintaCheCopre("2026-10-31", "riba", r)?.data).toBe("2026-11-02");
    expect(distintaCheCopre("2026-10-20", "riba", r)).toBeNull();
    expect(distintaCheCopre("2026-10-31", "bonifico", r)).toBeNull();
  });
});

describe("distinta collegata in parte", () => {
  const rata = (id: string, x: object = {}) => ({ rata_id: id, importo: 40, importo_proposto: 40, via: "pagamento", collegata: false, ...x });
  const p = { strumento: "riba", importo_banca: 100, residuo: 40, rate: [rata("libera"), rata("gia", { via: null, collegata: true, importo: 60, importo_proposto: 60 })] } as unknown as PropostaDistinta;
  it("le rate già collegate non si riscelgono e la parte che resta si chiude", () => {
    expect(giaCollegato(p)).toBe(60);
    expect(rateDaMostrare(p).map((r) => r.rata_id)).toEqual(["libera"]);
    expect(impedimento(p, new Set(sceltePredefinite(p)))).toBeNull();
  });
  it("a distinta chiusa si vedono tutte", () => {
    expect(rateDaMostrare({ ...p, residuo: 0 })).toHaveLength(2);
  });
});
