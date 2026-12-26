import { describe, expect, it } from "vitest";
import { CRUSCOTTO_ACTIONS, cruscottoAuthorization } from "@/lib/authorization/cruscottoAccess";

const base = { canViewCruscotto: true, isAdmin: false, isLoading: false, actionPolicyInvalid: false };
const decideWith = (denied: string[]) => (id: string, legacy: boolean) => ({ allowed: legacy && !denied.includes(id) }) as never;

describe("cruscotto economico: indicatori, filtri, approfondimenti", () => {
  it("senza regole tutto resta come prima", () => {
    expect(cruscottoAuthorization(base, decideWith([]))).toEqual({ view: true, filters: true, detail: true });
  });
  it("il no sui filtri toglie solo i filtri", () => {
    expect(cruscottoAuthorization(base, decideWith([CRUSCOTTO_ACTIONS.filters]))).toEqual({ view: true, filters: false, detail: true });
  });
  it("il no sugli approfondimenti toglie solo quelli", () => {
    expect(cruscottoAuthorization(base, decideWith([CRUSCOTTO_ACTIONS.detail]))).toEqual({ view: true, filters: true, detail: false });
  });
  it("il no sulla consultazione toglie tutto", () => {
    expect(cruscottoAuthorization(base, decideWith([CRUSCOTTO_ACTIONS.view]))).toEqual({ view: false, filters: false, detail: false });
  });
  it("senza permesso vecchio nessuna regola concede; in caricamento niente", () => {
    expect(cruscottoAuthorization({ ...base, canViewCruscotto: false }, decideWith([])).view).toBe(false);
    expect(cruscottoAuthorization({ ...base, isLoading: true }, decideWith([])).filters).toBe(false);
  });
});
