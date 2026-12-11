import { describe, expect, it } from "vitest";
import { CG_ACTIONS, controlloGestioneAuthorization } from "@/lib/authorization/controlloGestioneAccess";

const base = { canViewControlloGestione: true, isLoading: false, actionPolicyInvalid: false };
const decideWith = (denied: string[]) => (id: string, legacy: boolean) => ({ allowed: legacy && !denied.includes(id) }) as never;

describe("controllo di gestione: schede per attività", () => {
  it("senza regole tutte le schede restano visibili", () => {
    const a = controlloGestioneAuthorization(base, decideWith([]));
    for (const t of ["dash", "ce", "sp", "cashflow", "pfn", "commesse", "budget", "indici", "health", "piano", "rating", "pdf", "prodotti", "config"] as const)
      expect(a.tab(t), t).toBe(true);
  });
  it("il no sui KPI toglie solo le schede dei KPI e il pacchetto banca", () => {
    const a = controlloGestioneAuthorization(base, decideWith([CG_ACTIONS.kpi]));
    for (const t of ["cashflow", "pfn", "budget", "indici", "health", "piano", "rating", "pdf"] as const) expect(a.tab(t), t).toBe(false);
    for (const t of ["dash", "ce", "sp", "commesse", "prodotti", "config"] as const) expect(a.tab(t), t).toBe(true);
  });
  it("il no sul conto economico e sul dettaglio", () => {
    expect(controlloGestioneAuthorization(base, decideWith([CG_ACTIONS.incomeStatement])).tab("ce")).toBe(false);
    expect(controlloGestioneAuthorization(base, decideWith([CG_ACTIONS.detail])).tab("commesse")).toBe(false);
  });
  it("con tre no non entra nel modulo", () => {
    const a = controlloGestioneAuthorization(base, decideWith(Object.values(CG_ACTIONS)));
    expect(a.any).toBe(false);
    expect(a.tab("dash")).toBe(false);
  });
  it("in caricamento o con policy non valida nega", () => {
    expect(controlloGestioneAuthorization({ ...base, isLoading: true }, decideWith([])).any).toBe(false);
    expect(controlloGestioneAuthorization({ ...base, actionPolicyInvalid: true }, decideWith([])).any).toBe(false);
  });
});
