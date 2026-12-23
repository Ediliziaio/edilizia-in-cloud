import { beforeEach, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ passi: [] as unknown[][], esito: { data: [{ id: "x" }] as unknown, error: null as unknown } }));
vi.mock("@/integrations/supabase/client", () => {
  const catena: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => ok(db.esito) };
  for (const nome of ["update", "insert", "delete", "eq", "in", "select", "single"]) {
    catena[nome] = (...a: unknown[]) => { db.passi.push([nome, ...a]); return catena; };
  }
  return { supabase: { from: () => catena, auth: { getUser: async () => ({ data: { user: { id: "io" } } }) } } };
});
import { annullaSentita, segnaSentita } from "@/lib/chiamatePerseAttivita";

beforeEach(() => { db.passi = []; db.esito = { data: [{ id: "x" }], error: null }; });

it("«Annulla» riporta ogni attività allo stato che aveva, dentro la sua azienda", async () => {
  const fatta = await segnaSentita("a", "+39333", [{ id: "x", stato: "in_corso" }]);
  db.passi = [];
  await annullaSentita(fatta);
  expect(db.passi).toContainEqual(["update", { status: "in_corso", completed_at: null }]);
  expect(db.passi).toContainEqual(["eq", "company_id", "a"]);
  expect(db.passi.some(([n]) => n === "delete")).toBe(false);
});
it("toglie solo l'attività creata da «Già sentito», e se non riesce lo dice", async () => {
  await annullaSentita({ company: "a", riaprire: [], creata: "nuova" });
  expect(db.passi).toContainEqual(["eq", "id", "nuova"]);
  db.esito = { data: [], error: null };
  await expect(annullaSentita({ company: "a", riaprire: [], creata: "nuova" })).rejects.toThrow(/annullare/);
});
