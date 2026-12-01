import { describe, expect, it, vi } from "vitest";
import { leggiRettificheFabbisogno, salvaRettificheFabbisogno } from "@/lib/distinta/salvaRettificheFabbisogno";
import type { CorrezioneFabbisogno } from "@/lib/distinta/rettificheFabbisogno";

const ambito = { companyId: "azienda-A", orderId: "ordine-A", computoId: "computo-A", userId: "utente-A" };
const correzioni: Record<string, CorrezioneFabbisogno> = { cemento: { chiave: "cemento", impronta_origini: "calcolo-originale", fornitura: "committente", motivazione: "Fornisce il cliente", utente: "utente-A", data: "2026-12-01T10:00:00Z" } };
const archivio = () => {
  let raw: unknown = { altro: "preservato", file: ["originale.pdf"] }, versione = 0;
  return { leggi: vi.fn(async () => ({ raw: structuredClone(raw), updated_at: String(versione) })),
    scrivi: vi.fn(async (nuovo: Record<string, unknown>, attesa: string | null) => {
      if (attesa !== String(versione)) return false;
      raw = structuredClone(nuovo); versione++; return true;
    }) };
};

describe("Rettifiche durevoli senza righe di acquisto fittizie", () => {
  it("conserva esclusione del committente, fonte e altri dati del computo", async () => {
    const a = archivio();
    const p = await salvaRettificheFabbisogno(a, ambito, 0, correzioni);
    const letta = await a.leggi();
    expect(p?.revisione).toBe(1); expect(letta.raw).toMatchObject({ altro: "preservato", file: ["originale.pdf"] });
    expect(leggiRettificheFabbisogno(letta.raw, ambito)?.correzioni).toEqual(correzioni);
  });
  it("retry della stessa scelta recupera revisione esistente dopo risposta persa", async () => {
    const a = archivio(); const prima = await salvaRettificheFabbisogno(a, ambito, 0, correzioni);
    expect(await salvaRettificheFabbisogno(a, ambito, 0, correzioni)).toEqual(prima);
    expect(a.scrivi).toHaveBeenCalledTimes(1);
  });
  it("un altro utente non sovrascrive una scelta concorrente", async () => {
    const a = archivio(); await salvaRettificheFabbisogno(a, ambito, 0, correzioni);
    await expect(salvaRettificheFabbisogno(a, { ...ambito, userId: "utente-B" }, 0, correzioni)).rejects.toThrow(/altra sessione/);
    expect(a.scrivi).toHaveBeenCalledTimes(1);
  });
  it("reset esplicito mantiene una nuova revisione vuota", async () => {
    const a = archivio(); await salvaRettificheFabbisogno(a, ambito, 0, correzioni);
    expect(await salvaRettificheFabbisogno(a, ambito, 1, {})).toMatchObject({ revisione: 2, correzioni: {} });
  });
  it("CAS perso per altri metadati: rilegge senza cancellarli", async () => {
    const a = archivio(); a.scrivi.mockResolvedValueOnce(false);
    expect(await salvaRettificheFabbisogno(a, ambito, 0, correzioni)).toMatchObject({ revisione: 1 });
    expect(a.leggi).toHaveBeenCalledTimes(2);
  });
  it("un piano di altra azienda viene rifiutato, non interpretato come vuoto", async () => {
    const a = archivio(); await salvaRettificheFabbisogno(a, ambito, 0, correzioni);
    const r = await a.leggi();
    expect(() => leggiRettificheFabbisogno(r.raw, { ...ambito, companyId: "azienda-B" })).toThrow(/non appartengono/);
  });
  it("nessuna scelta nuova: non aggiorna inutilmente il computo", async () => {
    const a = archivio(); expect(await salvaRettificheFabbisogno(a, ambito, 0, {})).toBeNull(); expect(a.scrivi).not.toHaveBeenCalled();
  });
});
