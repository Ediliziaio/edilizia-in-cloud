import { beforeEach, expect, it, vi } from "vitest";
import { arruolaPagine, chiaveArruolamento, cursoreArruolamento, motiviEsclusi } from "@/components/admin/outreach/enrollPages";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));

beforeEach(() => {
  localStorage.clear();
  invoke.mockReset();
});

it("continua dopo una pagina di soli esclusi e usa il protocollo di arruolamento con conferma", async () => {
  const criteri = { sequence_id: "sequenza", tag: "lista" };
  const chiave = chiaveArruolamento("azienda", criteri);
  invoke.mockResolvedValueOnce({
    data: { enrolled: 0, valutati: 500, skipped_optout: 500, altri: true, next_cursor: "posizione-500" },
    error: null,
  });
  await arruolaPagine(criteri, { chiave, quanti: 20, maxGiri: 1 });
  expect(cursoreArruolamento(chiave)).toBe("posizione-500");
  expect(invoke.mock.calls[0][1].body).not.toHaveProperty("sequence_id");
  expect(invoke).toHaveBeenNthCalledWith(1, "outreach-enroll", {
    body: { sequence_ref: "sequenza", tag: "lista", quanti: 20, after: null },
  });

  invoke.mockResolvedValueOnce({
    data: { enrolled: 20, valutati: 21, altri: false, skipped_already: 1, next_cursor: null },
    error: null,
  });
  expect(await arruolaPagine(criteri, { chiave, quanti: 20 })).toMatchObject({
    enrolled: 20, valutati: 21, altri: false, skipped_already: 1,
  });
  expect(invoke).toHaveBeenNthCalledWith(2, "outreach-enroll", {
    body: { sequence_ref: "sequenza", tag: "lista", quanti: 20, after: "posizione-500" },
  });
  expect(cursoreArruolamento(chiave)).toBeNull();
});

it("dice il motivo scritto dalla funzione, non «non-2xx», e quanti erano già entrati", async () => {
  const errore = (testo: string) => Object.assign(new Error("Edge Function returned a non-2xx status code"), { context: { json: async () => ({ error: testo }) } });
  invoke.mockResolvedValueOnce({ data: null, error: errore("Assegna un brand alla sequenza") });
  await expect(arruolaPagine({ sequence_id: "s", tag: "t" }, { quanti: 10 })).rejects.toThrow("Assegna un brand alla sequenza");
  invoke.mockResolvedValueOnce({ data: { enrolled: 4, valutati: 500, altri: true, next_cursor: "p" }, error: null })
    .mockResolvedValueOnce({ data: null, error: errore("Errore") });
  await expect(arruolaPagine({ sequence_id: "s", tag: "t" }, { quanti: 10 })).rejects.toThrow("4 già iscritti");
});

it("elenca i motivi di esclusione dal più frequente", () => {
  expect(motiviEsclusi({
    enrolled: 1, valutati: 20, altri: false, skipped_pec: 2, skipped_role: 9, skipped_lock: 8, lock_negato_per_motivo: { brand_gia_utilizzato: 5, boh: 3 },
  })).toEqual([
    { testo: "indirizzi generici (info@…)", n: 9 }, { testo: "già contattati da questo brand in passato", n: 5 },
    { testo: "bloccati (boh)", n: 3 }, { testo: "PEC", n: 2 },
  ]);
});
