import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ambitoUscita } from "@/lib/auth/uscita";

const dito = (si: boolean) => vi.stubGlobal("matchMedia", (q: string) => ({ matches: si && q === "(pointer: coarse)" }));
afterEach(() => { vi.unstubAllGlobals(); window.history.pushState({}, "", "/"); });

describe("«Esci» dal telefono", () => {
  it("sul telefono chiude solo quel telefono", () => {
    dito(true);
    expect(ambitoUscita()).toBe("local");
  });
  it("nell'area di cantiere anche se il puntatore non si riconosce", () => {
    dito(false);
    window.history.pushState({}, "", "/campo/profilo");
    expect(ambitoUscita()).toBe("local");
  });
  it("dal computer resta l'uscita da tutte le parti", () => {
    dito(false);
    window.history.pushState({}, "", "/azienda/cruscotto");
    expect(ambitoUscita()).toBe("global");
  });
  it("i pulsanti «Esci» delle aree da telefono usano questa regola", () => {
    for (const f of ["src/contexts/AuthContext.tsx", "src/pages/tecnico/TecnicoProfilo.tsx"]) {
      expect(readFileSync(f, "utf8")).toContain("signOut({ scope: ambitoUscita() })");
    }
  });
});
