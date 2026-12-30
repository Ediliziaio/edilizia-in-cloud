import { beforeEach, expect, it, vi } from "vitest";
import { misureProve, oreAlPrimoPasso } from "@/lib/customer-os/proveAvvio";
import { leggiAvvio } from "@/components/onboarding/leggiAvvio";

const db = vi.hoisted(() => ({ from: vi.fn(), eq: vi.fn(), single: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: db.from } }));
vi.mock("@/hooks/usePermissions", () => ({}));
vi.mock("@/hooks/useSubscriptionLimits", () => ({}));
beforeEach(() => {
  vi.resetAllMocks();
  const chain = { eq: db.eq, in: () => chain, is: () => chain, gt: () => chain, select: () => chain,
    limit: () => chain, order: () => chain, single: db.single, maybeSingle: db.single };
  db.eq.mockReturnValue(chain);
  db.from.mockReturnValue(chain);
});
const ambito = { azienda: "a", utente: "u" };
it("conta solo le prove, distingue requisiti e tempi mancanti", () => {
  const r = { company_id: "a", prova: true, stalled: true, total: 1, remaining: 1, primoPassoOre: 2, mancanti: ["Costo", "Costo"] };
  expect(misureProve([r, { ...r, prova: false }, { ...r, company_id: "b", stalled: false, remaining: 0, primoPassoOre: 4 }]))
    .toMatchObject({ totale: 2, mediana: 3, ferme: 1, requisiti: 1, ostacoli: [{ titolo: "Costo", numero: 1 }] });
  expect(oreAlPrimoPasso("2026-01-03", [{ completed_at: null }, { completed_at: "2026-01-01" }])).toBeNull();
});
it("senza commesse propone la creazione senza eseguirla", async () => {
  db.single.mockResolvedValueOnce({ data: { name: "Demo", vat_number: "1" } }).mockResolvedValueOnce({ data: null });
  expect((await leggiAvvio(ambito)).url).toBe("/azienda/ordini/nuovo");
  expect(db.from).toHaveBeenCalledTimes(2);
});
it("verifica il costo sulla stessa commessa e azienda", async () => {
  db.single.mockResolvedValueOnce({ data: { name: "Demo", vat_number: "1" } }).mockResolvedValueOnce({ data: { id: "c" } }).mockResolvedValueOnce({ data: { id: "x" } });
  expect((await leggiAvvio(ambito)).testo).toContain("collegato");
  expect(db.eq).toHaveBeenCalledWith("company_id", "a");
  expect(db.eq).toHaveBeenCalledWith("order_id", "c");
});
it("non mostra un esito se l'accesso viene revocato", async () => {
  db.single.mockResolvedValueOnce({ data: { order_id: "c" } }).mockResolvedValueOnce({ error: Error("revocato") });
  await expect(leggiAvvio({ ...ambito, campo: true })).rejects.toThrow("revocato");
  expect(db.eq).toHaveBeenCalledWith("user_id", "u");
});
it("senza assegnazioni non interroga rapportini", async () => {
  db.single.mockResolvedValueOnce({ data: null });
  expect((await leggiAvvio({ ...ambito, campo: true })).url).toBe("/campo/calendario");
  expect(db.from).toHaveBeenCalledTimes(1);
});
