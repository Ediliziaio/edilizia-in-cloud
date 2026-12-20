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

import { costiOreIndividuali, indicatoriEconomiciVisibili, conConsultazioniNegate, costiPersonale } from "@/lib/authorization/consultazioniAccess";
import type { Permissions } from "@/hooks/usePermissions";

it.each([...Object.values(COSTS_ACTIONS), ...Object.values(MARGINS_ACTIONS)])("proiezione delle schermate con %s negato", id => {
  const original = {...base,isAdmin:false,canManagePurchasing:true,
    actionPolicy:{version:1,actions:{[id]:{decision:"deny",scope:"company"}}}} as Permissions;
  const projected = conConsultazioniNegate(original);
  const margin = id.startsWith("can_view_margins");
  expect(projected.canViewCosts).toBe(margin || id===COSTS_ACTIONS.personnel);
  expect(projected.canViewMargins).toBe(!margin);
  expect(projected.canManagePurchasing).toBe(true);
  expect(costiPersonale(projected).canViewCosts).toBe(margin);
  expect(original.canViewCosts && original.canViewMargins).toBe(true);
  const admin={...original,isAdmin:true};
  expect(costiPersonale(conConsultazioniNegate(admin))).toBe(admin);
});

it.each(["can_view_employees.1", "can_view_employees.2", "can_view_employees.3",
  ...Object.values(COSTS_ACTIONS), ...Object.values(MARGINS_ACTIONS)])("cruscotto con %s negato", id => {
  const p = { ...base, isAdmin: false,
    actionPolicy: { version: 1, actions: { [id]: { decision: "deny", scope: "company" } } } } as Permissions;
  expect(indicatoriEconomiciVisibili(p)).toBe(false);
  expect(indicatoriEconomiciVisibili({ ...p, actionPolicy: undefined })).toBe(true);
  expect(indicatoriEconomiciVisibili({ ...p, isAdmin: true })).toBe(true);
  expect(indicatoriEconomiciVisibili({ ...p, isLoading: true })).toBe(false);
});

it.each(["can_view_employees.1", "can_view_employees.2", ...Object.values(COSTS_ACTIONS)])("registro ore senza importi con %s negato", id => {
  const p = { ...base, isAdmin: false, canViewOrders: true,
    actionPolicy: { version: 1, actions: { [id]: { decision: "deny", scope: "company" } } } } as Permissions;
  expect(costiOreIndividuali(p)).toMatchObject({ canViewCosts: false, canViewOrders: true });
  expect(costiOreIndividuali({ ...p, actionPolicy: undefined }).canViewCosts).toBe(true);
});
