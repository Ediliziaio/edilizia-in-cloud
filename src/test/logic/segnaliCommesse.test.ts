import { expect, it, vi } from "vitest";
import { segnaliCommesse } from "@/lib/attivita/datiSquadra";

const letture = vi.hoisted(() => [] as string[]);
vi.mock("@/integrations/supabase/client", () => {
  const dati: Record<string, unknown[]> = {
    orders: [{ id: "bagno", order_code: "C-1", current_status_id: "s1" }, { id: "tetto", order_code: "C-2", current_status_id: "s1" }],
    order_statuses: [{ id: "s1", name: "In lavorazione" }],
    magazzino_righe: [{ id: "a1", order_id: "tetto" }],
  };
  const leggi = (tabella: string) => {
    letture.push(tabella);
    const q: Record<string, unknown> = { then: (ok: (r: unknown) => unknown) => Promise.resolve({ data: dati[tabella] ?? [], error: null as unknown }).then(ok) };
    for (const m of ["select", "eq", "is", "in", "order", "range"]) q[m] = () => q;
    return q;
  };
  return { supabase: { from: leggi, rpc: leggi } };
});

it("«materiali arrivati» segue ordini e bolle, con una lettura sola", async () => {
  const segnali = await segnaliCommesse("azienda", false, true);
  expect(segnali.map((s) => [s.id, s.ready])).toEqual([["bagno", false], ["tetto", true]]);
  expect(letture.filter((t) => t === "magazzino_righe")).toHaveLength(1);
  expect(letture).not.toContain("order_items");
});

it("senza il magazzino non si legge la merce", async () => {
  letture.length = 0;
  await segnaliCommesse("azienda", false, false);
  expect(letture).not.toContain("magazzino_righe");
});
