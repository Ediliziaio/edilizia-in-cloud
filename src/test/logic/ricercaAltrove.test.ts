import { describe, expect, it } from "vitest";
import { trovateAltrove } from "@/lib/finance/ricercaAltrove";

describe("trovate fuori dal periodo (difetto 73)", () => {
  const riga = (id: string, due_date: string | null, status = "da_pagare") => ({ id, due_date, status, amount: 100, direction: "uscita" }) as never;
  const dicembre = { dateFrom: "2026-12-01", dateTo: "2026-12-31" };

  it("dice il mese quando stanno tutte lì", () => {
    expect(trovateAltrove([riga("a", "2027-01-31")], dicembre)).toEqual({ n: 1, mese: { anno: 2027, mese: 1 }, suTutte: false });
  });
  it("senza un mese solo, o senza data, non ne sceglie uno", () => {
    expect(trovateAltrove([riga("a", "2027-01-31"), riga("b", "2027-02-28")], dicembre)).toMatchObject({ n: 2, mese: null });
    expect(trovateAltrove([riga("a", null)], dicembre)).toMatchObject({ n: 1, mese: null });
  });
  it("se la linguetta le nasconde porta su «Tutte», e le annullate restano fuori", () => {
    expect(trovateAltrove([riga("a", "2027-01-31", "pagata")], { ...dicembre, soloAperte: true })).toMatchObject({ n: 1, suTutte: true });
    expect(trovateAltrove([riga("a", "2027-01-31", "annullata")], dicembre)).toBeNull();
  });
});
