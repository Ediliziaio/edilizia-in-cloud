import { describe, expect, it } from "vitest";
import { COSTS_ACTIONS, MARGINS_ACTIONS, costsMarginsAuthorization } from "@/lib/authorization/costsMarginsAccess";

const base = { canViewCosts: true, canViewMargins: true, isLoading: false, actionPolicyInvalid: false };
const decideWith = (denied: string[]) => (id: string, legacy: boolean) => ({ allowed: legacy && !denied.includes(id) }) as never;

describe("costi e margini: tutte le attività o niente", () => {
  it("senza regole tutto resta come prima", () => {
    expect(costsMarginsAuthorization(base, decideWith([]))).toEqual({ costs: true, costsAggregate: true, personnel: true, margins: true });
  });
  it("il no sul dettaglio dei costi spegne costi e personale, non i margini", () => {
    const a = costsMarginsAuthorization(base, decideWith([COSTS_ACTIONS.detail]));
    expect(a).toMatchObject({ costs: false, personnel: false, margins: true, costsAggregate: true });
  });
  it("il no sul costo del personale spegne solo il personale", () => {
    expect(costsMarginsAuthorization(base, decideWith([COSTS_ACTIONS.personnel]))).toMatchObject({ costs: true, personnel: false });
  });
  it("un solo no sui margini li spegne tutti, i costi restano", () => {
    for (const id of Object.values(MARGINS_ACTIONS))
      expect(costsMarginsAuthorization(base, decideWith([id]))).toMatchObject({ margins: false, costs: true });
  });
  it("senza il permesso vecchio nessuna regola concede", () => {
    expect(costsMarginsAuthorization({ ...base, canViewCosts: false, canViewMargins: false }, decideWith([])))
      .toMatchObject({ costs: false, margins: false });
  });
  it("durante il caricamento o con regole non valide non mostra niente", () => {
    expect(costsMarginsAuthorization({ ...base, isLoading: true }, decideWith([])).margins).toBe(false);
    expect(costsMarginsAuthorization({ ...base, actionPolicyInvalid: true }, decideWith([])).costs).toBe(false);
  });
});
