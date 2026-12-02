import { describe, expect, it, vi } from "vitest";
import { chiaveIncasso } from "@/lib/fatturazione/richiestaIncasso";

describe("chiave di un incasso", () => {
  it("conserva la chiave dopo una risposta persa e la rinnova dopo la conferma", () => {
    const dati = { azienda: "qa-idem", fattura: "f-qa-idem", importo: 30 };
    const prima = chiaveIncasso(dati);
    expect(chiaveIncasso(dati).id).toBe(prima.id);
    prima.completa();
    const successiva = chiaveIncasso(dati);
    expect(successiva.id).not.toBe(prima.id);
    successiva.completa();
  });
  it("separa richieste con importi diversi", () => {
    const prima = chiaveIncasso({ fattura: "f-qa", importo: 30 });
    const seconda = chiaveIncasso({ fattura: "f-qa", importo: 40 });
    expect(prima.id).not.toBe(seconda.id);
    prima.completa(); seconda.completa();
  });
});

describe("recupero di un incasso pendente", () => {
  it("recupera l'esito prima di accettare un importo diverso", async () => {
    const { preparaChiaveIncasso } = await import("@/lib/fatturazione/richiestaIncasso");
    const recupera = vi.fn().mockResolvedValue({ data: "registrato", error: null });
    const prima = await preparaChiaveIncasso("qa", "doc-recupero", { importo: 30 }, recupera);
    expect((await preparaChiaveIncasso("qa", "doc-recupero", { importo: 30 }, recupera)).id).toBe(prima.id);
    await expect(preparaChiaveIncasso("qa", "doc-recupero", { importo: 40 }, recupera)).rejects.toThrow("è stato registrato");
    expect(recupera).toHaveBeenCalledWith({ p_company: "qa", p_doc: "doc-recupero", p_key: prima.id }, JSON.stringify({ importo: 30 }));
  });
  it("non procede se non riesce a recuperare l'esito", async () => {
    const { preparaChiaveIncasso } = await import("@/lib/fatturazione/richiestaIncasso");
    const recupera = vi.fn().mockResolvedValue({ data: null, error: { message: "Non disponibile" } });
    const prima = await preparaChiaveIncasso("qa", "doc-errore", { importo: 30 }, recupera);
    await expect(preparaChiaveIncasso("qa", "doc-errore", { importo: 40 }, recupera)).rejects.toThrow("Non disponibile");
    expect((await preparaChiaveIncasso("qa", "doc-errore", { importo: 30 }, recupera)).id).toBe(prima.id);
    prima.completa();
  });
  it("usa una nuova chiave dopo aver sigillato un invio mai registrato", async () => {
    const { preparaChiaveIncasso } = await import("@/lib/fatturazione/richiestaIncasso");
    const recupera = vi.fn().mockResolvedValue({ data: "non_registrato", error: null });
    const prima = await preparaChiaveIncasso("qa", "doc-sigillato", { importo: 30 }, recupera);
    const seconda = await preparaChiaveIncasso("qa", "doc-sigillato", { importo: 40 }, recupera);
    expect(seconda.id).not.toBe(prima.id);
    seconda.completa();
  });
});

it("dopo il ricaricamento recupera la richiesta precedente prima di cambiare i dati", async () => {
  const first = await import("@/lib/fatturazione/richiestaIncasso");
  const recupera = vi.fn().mockResolvedValue({ data: "non_registrato", error: null });
  const precedente = await first.preparaChiaveIncasso("qa", "doc-ricarica", { importo: 30 }, recupera);
  vi.resetModules();
  const ricaricato = await import("@/lib/fatturazione/richiestaIncasso");
  const successivo = await ricaricato.preparaChiaveIncasso("qa", "doc-ricarica", { importo: 40 }, recupera);
  expect(recupera).toHaveBeenCalledWith({ p_company: "qa", p_doc: "doc-ricarica", p_key: precedente.id }, JSON.stringify({ importo: 30 }));
  expect(successivo.id).not.toBe(precedente.id);
  successivo.completa();
});

it("dopo una risposta persa non registra un importo cambiato senza recuperare l’esito", async () => {
  const { registraIncassi } = await import("@/lib/fatturazione/incassi");
  const rpc = vi.fn()
    .mockRejectedValueOnce(new Error("Risposta persa"))
    .mockResolvedValueOnce({ data: "registrato", error: null });
  const prima = await registraIncassi({ rpc }, "qa", [{ id: "doc-risposta-persa", numero: "QA", residuo: 30 }], { metodo: "bonifico", data: "2026-01-01" });
  expect(prima.falliti).toHaveLength(1);
  vi.resetModules();
  const ricaricato = await import("@/lib/fatturazione/incassi");
  const dopo = await ricaricato.registraIncassi({ rpc }, "qa", [{ id: "doc-risposta-persa", numero: "QA", residuo: 40 }], { metodo: "bonifico", data: "2026-01-01" });
  expect(dopo.falliti[0].motivo).toContain("è stato registrato");
  expect(rpc.mock.calls.map(call => call[0])).toEqual(["registra_incasso_singolo_idempotente", "recupera_incasso_pendente"]);
});
