import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  righe: new Map<string, Record<string, unknown>>(),
  errore: null as null | { code: string },
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select: () => ({ eq: () => ({ eq: async () => ({ data: [...m.righe.values()], error: m.errore }) }) }),
      upsert: async (riga: Record<string, unknown>) => {
        if (!m.errore) m.righe.set(String(riga.course_id), riga);
        return { error: m.errore };
      },
    }),
  },
}));

import { leggiModuliSpuntati, salvaModuliSpuntati } from "@/lib/formazione/avanzamentoCorsi";
import { salvaSpunteAccount, sincronizzaSpunte } from "@/lib/formazione/spunteAccount";

const spunte = () => leggiModuliSpuntati("az", "ut", "corso").sort();

describe("D09: le spunte dei corsi stanno anche nell'account", () => {
  beforeEach(() => { localStorage.clear(); m.righe.clear(); m.errore = null; });

  it("le spunte già nel browser salgono nell'account e si uniscono a quelle che c'erano", async () => {
    salvaModuliSpuntati("az", "ut", "corso", ["m1"]);
    m.righe.set("corso", { course_id: "corso", moduli: ["m2"], materiali: ["a1"], prese_visione: {} });
    await sincronizzaSpunte("az", "ut");
    expect(spunte()).toEqual(["m1", "m2"]);
    expect((m.righe.get("corso")!.moduli as string[]).sort()).toEqual(["m1", "m2"]);
  });

  it("su un telefono nuovo arrivano dall'account, e una spunta tolta altrove resta tolta", async () => {
    m.righe.set("corso", { course_id: "corso", moduli: ["m1", "m2"], materiali: [], prese_visione: {} });
    await sincronizzaSpunte("az", "ut");
    expect(spunte()).toEqual(["m1", "m2"]);
    m.righe.set("corso", { course_id: "corso", moduli: ["m1"], materiali: [], prese_visione: {} });
    await sincronizzaSpunte("az", "ut");
    expect(spunte()).toEqual(["m1"]);
  });

  it("senza tabella (migrazione non applicata) non si perde niente; poi salgono", async () => {
    m.errore = { code: "42P01" };
    salvaModuliSpuntati("az", "ut", "corso", ["m1"]);
    expect(await salvaSpunteAccount("az", "ut", "corso")).toBe(false);
    await sincronizzaSpunte("az", "ut");
    expect(spunte()).toEqual(["m1"]);
    m.errore = null;
    await sincronizzaSpunte("az", "ut");
    expect(m.righe.get("corso")!.moduli).toEqual(["m1"]);
  });
});
