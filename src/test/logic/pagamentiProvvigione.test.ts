import { describe, expect, it } from "vitest";
import { dividiPerPagamento, siSegnaPagata, situazioneProvvigione } from "@/lib/orders/pagamentiProvvigione";
import { cassaProvvigioni } from "@/lib/orders/cashExposureTimeline";

const riga = { id: "p", commission_amount: 550, deduction_amount: 50, is_paid: false, paid_date: null as string | null };
const quote = [{ id: "a", importo: 200, data: "2026-12-01" }, { id: "b", importo: 100, data: "2026-12-10" }];

describe("quanto è maturato e quanto resta", () => {
  it("senza pagamenti e maturata tutta è quella di prima", () => {
    expect(situazioneProvvigione(riga, 1)).toEqual({ netto: 500, pagato: 0, resta: 500, maturato: 500, pagabile: 500 });
  });
  it("si paga il maturato meno quanto già versato, mai sotto zero", () => {
    expect(situazioneProvvigione({ ...riga, pagamenti: quote }, 0.7)).toMatchObject({ pagato: 300, resta: 200, maturato: 350, pagabile: 50 });
    expect(situazioneProvvigione({ ...riga, pagamenti: quote }, 0.2).pagabile).toBe(0);
  });
  it("quota non letta: niente è dato per maturato", () => expect(situazioneProvvigione(riga, undefined).pagabile).toBe(0));
  it("pagata prima che esistessero i pagamenti vale tutta", () => {
    expect(situazioneProvvigione({ ...riga, is_paid: true }, 1)).toMatchObject({ pagato: 500, resta: 0 });
  });
  it("una parte, o una percentuale sull'incassato, è un pagamento a sé", () => {
    expect([siSegnaPagata("fixed", 500, 500), siSegnaPagata("fixed", 200, 500), siSegnaPagata("percentage_collected", 500, 500)]).toEqual([true, false, false]);
  });
});

describe("in cassa", () => {
  it("ogni quota esce alla sua data e il resto è da pagare", () => {
    const { eventi, daPagare } = cassaProvvigioni([{ ...riga, pagamenti: quote }]);
    expect(eventi.map((e) => [e.date, e.out])).toEqual([["2026-12-01", 200], ["2026-12-10", 100]]);
    expect(daPagare).toBe(200);
  });
  it("il totale non cambia dividendo, e chi non ha quote resta la riga di prima", () => {
    const divise = dividiPerPagamento([{ ...riga, pagamenti: quote }]);
    expect(divise.reduce((s, r) => s + Number(r.commission_amount) - Number(r.deduction_amount), 0)).toBe(500);
    expect(divise.map((r) => r.id)).toEqual(["p:a", "p:b", "p"]);
    const pagata = { ...riga, is_paid: true, pagamenti: [{ id: "a", importo: 500, data: "2026-12-01" }] };
    expect(dividiPerPagamento([riga, pagata])).toEqual([riga, pagata]);
  });
});
