import { describe, expect, it } from "vitest";
import type { Permissions } from "@/hooks/usePermissions";
import { contoCommessaCompleto, costiSchedaPersona } from "@/lib/authorization/consultazioniAccess";

const base = {
  canViewCosts: true, canViewMargins: true, canViewOrderAmounts: true,
  canViewEmployees: true, isAdmin: false, isLoading: false, loadError: null,
} as Permissions;

function revoca(id: string): Permissions {
  return { ...base, actionPolicy: { version: 1, actions: {
    [id]: { decision: "deny", scope: "company" },
  } } };
}

describe("Conto completo della commessa", () => {
  it("mantiene l'accesso ereditato con tutti i prerequisiti", () => {
    expect(contoCommessaCompleto(base)).toBe(true);
  });
  it.each(["canViewCosts", "canViewMargins", "canViewOrderAmounts"])(
    "chiude il conto misto senza %s", key => {
      expect(contoCommessaCompleto({ ...base, [key]: false })).toBe(false);
    },
  );
  it.each(["can_view_costs.1", "can_view_costs.2", "can_view_costs.3",
    "can_view_margins.1", "can_view_margins.2", "can_view_margins.3"])(
    "il diniego %s prevale sui flag precedenti", id => {
      expect(contoCommessaCompleto(revoca(id))).toBe(false);
    },
  );
  it.each(["can_view_employees.1", "can_view_employees.2", "can_view_employees.3"])(
    "con %s negato mantiene il conto aggregato e nasconde i dati nominativi", id => {
      const p = revoca(id);
      expect(contoCommessaCompleto(p)).toBe(true);
      expect(costiSchedaPersona(p).canViewCosts).toBe(false);
    },
  );
  it("sospende il conto durante il caricamento o se i permessi sono incompleti", () => {
    expect(contoCommessaCompleto({ ...base, isLoading: true })).toBe(false);
    expect(contoCommessaCompleto({ ...base, loadError: "offline" })).toBe(false);
    expect(contoCommessaCompleto({ ...base, actionPolicyInvalid: true })).toBe(false);
  });
});
