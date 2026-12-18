import { beforeEach, expect, it, vi } from "vitest";

const { db } = vi.hoisted(() => ({ db: { errore: null as { message: string } | null, scritture: 0 } }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => {
      const lettura = { eq: () => lettura, maybeSingle: async () => ({ data: null as null, error: db.errore }) };
      return { select: () => lettura, update: () => { db.scritture++; return { eq: () => ({ select: () => lettura }) }; } };
    },
  },
}));

import { updateSerramento } from "@/lib/serramenti/api";

beforeEach(() => { db.errore = null; db.scritture = 0; });

it("se non si riesce a sapere se il cliente ha già l'offerta, la posizione non si salva", async () => {
  db.errore = { message: "rete assente" };
  await expect(updateSerramento("r1", { quantita: 3 })).rejects.toThrow(/già il preventivo: riprova/);
  expect(db.scritture).toBe(0);
});

it("con la lettura riuscita il salvataggio prosegue", async () => {
  await updateSerramento("r1", { quantita: 3 });
  expect(db.scritture).toBe(1);
});
