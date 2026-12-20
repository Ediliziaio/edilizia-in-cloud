import { describe, expect, it } from "vitest";
import { capacitaPool, inviateOggi, ordinaSequenze, punteggioDns, type CasellaCapacita } from "@/components/admin/outreach/capacitaOutreach";
import { risposteCalde, type RispostaCalda } from "@/components/admin/outreach/risposteCalde";

const casella = (x: Partial<CasellaCapacita> = {}): CasellaCapacita => ({
  status: "warming", connection_status: "ok", daily_cap_target: 50, warmup_day: 80, warmup_base: 2, warmup_step: 1,
  sending_domain_id: "d1", brand_id: "b1", ...x,
});

describe("capacità del pool", () => {
  it("tre caselle da 50 non superano il tetto del dominio", () => {
    expect(capacitaPool([casella(), casella(), casella()], [{ id: "d1", daily_cap: 120 }])).toBe(120);
  });
  it("in pausa, in errore e brand fermo non contano", () => {
    const pool = [casella({ status: "paused" }), casella({ connection_status: "error" }), casella({ brand_id: "fermo" }), casella({ warmup_day: 3 })];
    expect(capacitaPool(pool, [{ id: "d1", daily_cap: 120 }], new Set(["fermo"]))).toBe(5);
  });
  it("il contatore di un altro giorno vale zero", () => {
    expect(inviateOggi({ daily_sent: 15, daily_sent_date: "2026-09-29" }, "2026-12-16")).toBe(0);
    expect(inviateOggi({ daily_sent: 3, daily_sent_date: "2026-12-16" }, "2026-12-16")).toBe(3);
  });
});

describe("punteggio DNS", () => {
  const ok = { spf_verified: true, dkim_verified: true, dmarc_verified: true };
  it("pieno solo se tutti i domini sono a posto", () => {
    expect(punteggioDns([ok, ok])).toBe(45);
    expect(punteggioDns([...Array(30).fill(ok), { ...ok, dmarc_verified: false }])).toBe(44);
    expect(punteggioDns([])).toBe(0);
  });
});

it("bozze vuote in testa, poi le più popolate, riprese in fondo", () => {
  const s = ["ripresa", "piccola", "grande", "bozza"].map((id) => ({ id }));
  expect(ordinaSequenze(s, new Map([["piccola", 5], ["grande", 900], ["ripresa", 28]]), new Set(["ripresa"])).map((x) => x.id))
    .toEqual(["bozza", "grande", "piccola", "ripresa"]);
});

it("risposte calde: la più recente per contatto, senza dati di contatti cestinati", () => {
  const r = (id: string, x: Partial<RispostaCalda>): RispostaCalda => ({
    id, brand_id: "b", contact_id: "c1", from_email: "a@b.it", subject: "Re", snippet: " mi  interessa ", received_at: "2026-11-01", contatto: null, ...x,
  });
  const out = risposteCalde([
    r("vecchia", {}), r("nuova", { received_at: "2026-11-20" }),
    r("cestinato", { contact_id: "c2", received_at: "2026-10-01", contatto: { first_name: "X", last_name: null, company_name: null, phone: "333", assigned_to: null, deleted_at: "2026-11-01" } }),
  ]);
  expect(out.map((x) => x.id)).toEqual(["nuova", "cestinato"]);
  expect(out[0].descrizione).toBe("mi interessa");
  expect(out[1]).toMatchObject({ titolo: "a@b.it", telefono: null });
});
