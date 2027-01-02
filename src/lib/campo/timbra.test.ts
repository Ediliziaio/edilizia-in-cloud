import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  insert: vi.fn(),
  rpc: vi.fn(),
  enqueueBatch: vi.fn(async (voci: Array<{ payload: { id: string } }>) => voci.map(v => `coda-${v.payload.id}`)),
  remove: vi.fn(async () => {}), libera: vi.fn(async () => {}), avvisa: vi.fn(), getAll: vi.fn(async () => [] as unknown[]),
}));
type Voce = { type: string; nonPrima?: number; payload: { id: string; tipo: string; order_id: string; timestamp_evento: string } };
const salvate = () => mocks.enqueueBatch.mock.calls.flatMap(c => c[0] as unknown as Voce[]);
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ insert: mocks.insert }), rpc: mocks.rpc },
}));
vi.mock("./sync-queue", () => ({ syncQueue: { enqueueBatch: mocks.enqueueBatch, remove: mocks.remove, libera: mocks.libera, avvisa: mocks.avvisa, getAll: mocks.getAll } }));

import { inInvioDiretto } from "./invioDiretto";
import { ATTESA_MASSIMA_MS, cambiaLuogoTimbratura, erroreDiRete, scriviTimbratura } from "./timbra";

const base = { companyId: "c", userId: "u", tipo: "entrata" as const, orderId: "o", quando: "2026-11-02T08:00:00.000Z" };
const online = (v: boolean) => Object.defineProperty(navigator, "onLine", { value: v, configurable: true });

beforeEach(() => { vi.clearAllMocks(); online(true); mocks.getAll.mockResolvedValue([]); mocks.insert.mockResolvedValue({ error: null }); mocks.rpc.mockResolvedValue({ error: null }); });
afterEach(() => online(true));

describe("timbrare senza campo", () => {
  it("con la rete la salva prima sul telefono, la spedisce e la toglie dalla coda", async () => {
    let salvataPrima = false;
    mocks.insert.mockImplementation(async () => { salvataPrima = salvate().length === 1; return { error: null }; });
    expect(await scriviTimbratura(base)).toEqual({ inCoda: false });
    expect(salvataPrima).toBe(true);
    const [voce] = salvate();
    expect(voce.payload.id).toBe(mocks.insert.mock.calls[0][0].id);
    expect(voce.nonPrima! - Date.now()).toBeGreaterThan(25_000);
    expect(mocks.remove).toHaveBeenCalledWith([`coda-${voce.payload.id}`]);
    expect(inInvioDiretto(voce.payload.id)).toBe(false);
  });
  it("se un'altra è ancora sul telefono si mette dietro, senza superarla", async () => {
    mocks.getAll.mockResolvedValue([{ status: "pending", nonPrima: 123, payload: { user_id: "u" } }]);
    expect(await scriviTimbratura(base)).toEqual({ inCoda: true });
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(salvate()[0].nonPrima).toBe(123);
  });
  it.each([{ status: "failed", payload: { user_id: "u" } }, { status: "pending", payload: { user_id: "altra persona" } }])("una rifiutata o di un'altra persona non la trattiene", async voce => {
    mocks.getAll.mockResolvedValue([voce]);
    expect(await scriviTimbratura(base)).toEqual({ inCoda: false });
  });
  it("quando avvisa le schermate della rete caduta conta già come in coda", async () => {
    mocks.insert.mockResolvedValue({ error: { message: "Failed to fetch" } });
    let inVolo: boolean | undefined;
    mocks.libera.mockImplementationOnce(async () => { inVolo = inInvioDiretto(salvate()[0].payload.id); });
    await scriviTimbratura(base);
    expect(inVolo).toBe(false);
  });
  it("senza memoria sul telefono spedisce lo stesso", async () => {
    mocks.enqueueBatch.mockRejectedValueOnce(new Error("IndexedDB non disponibile"));
    expect(await scriviTimbratura(base)).toEqual({ inCoda: false });
    expect(mocks.insert).toHaveBeenCalledOnce();
  });
  describe("quando il server non risponde", () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });
    const lenta = async () => {
      let rispondi!: (v: { error: unknown }) => void;
      mocks.insert.mockReturnValue(new Promise(r => { rispondi = r; }));
      const esito = scriviTimbratura(base);
      await vi.advanceTimersByTimeAsync(ATTESA_MASSIMA_MS);
      expect(await esito).toEqual({ inCoda: true });
      return rispondi;
    };
    it("dopo 8 secondi libera la persona e la timbratura resta sul telefono", async () => {
      await lenta();
      expect(mocks.remove).not.toHaveBeenCalled();
      expect(mocks.avvisa).toHaveBeenCalledOnce();
      expect(inInvioDiretto(salvate()[0].payload.id)).toBe(false);
    });
    it("se poi arriva il sì la toglie dalla coda", async () => {
      (await lenta())({ error: null });
      await vi.advanceTimersByTimeAsync(0);
      expect(mocks.remove).toHaveBeenCalledOnce();
    });
    it("se poi arriva un rifiuto non la fa sparire: torna alla coda, che lo mostra", async () => {
      (await lenta())({ error: { code: "42501", message: "permesso negato" } });
      await vi.advanceTimersByTimeAsync(0);
      expect(mocks.remove).not.toHaveBeenCalled();
      expect(mocks.libera).toHaveBeenCalledOnce();
    });
  });
  it("senza rete mette in coda con l'ora vera, senza provare", async () => {
    online(false);
    expect(await scriviTimbratura(base)).toEqual({ inCoda: true });
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(salvate()).toEqual([{ type: "timbratura", payload: expect.objectContaining({ timestamp_evento: base.quando, user_id: "u", company_id: "c", tipo: "entrata" }) }]);
  });
  it.each(["TypeError: Failed to fetch", "TimeoutError: Supabase request timeout after 25000ms"])("se la rete cade (%s) resta in coda con lo stesso id", async message => {
    mocks.insert.mockResolvedValue({ error: { code: "", message } });
    expect(await scriviTimbratura(base)).toEqual({ inCoda: true });
    expect(salvate().map(v => v.payload.id)).toEqual([mocks.insert.mock.calls[0][0].id]);
    expect(mocks.libera).toHaveBeenCalledOnce();
    expect(mocks.remove).not.toHaveBeenCalled();
  });
  it.each(["Failed to fetch", "TimeoutError: Supabase request timeout after 25000ms"])("cambio di posto senza risposta (%s): uscita ed entrata restano con gli stessi id della richiesta", async message => {
    mocks.rpc.mockResolvedValue({ error: { code: "", message } });
    expect(await cambiaLuogoTimbratura({ companyId: "c", userId: "u", da: { orderId: "a", sedeId: null }, a: { orderId: "b", sedeId: null }, quando: base.quando }))
      .toEqual({ inCoda: true });
    const [, args] = mocks.rpc.mock.calls[0];
    expect(args.p_id_uscita).not.toBe(args.p_id_entrata);
    expect(salvate().map(v => [v.payload.tipo, v.payload.id])).toEqual([["uscita", args.p_id_uscita], ["entrata", args.p_id_entrata]]);
    expect(mocks.enqueueBatch).toHaveBeenCalledOnce();
  });
  it("un rifiuto del database non resta in coda: lo deve sapere subito", async () => {
    const rifiuto = { code: "42501", message: "permesso negato" };
    mocks.insert.mockResolvedValue({ error: rifiuto });
    await expect(scriviTimbratura(base)).rejects.toBe(rifiuto);
    expect(mocks.remove).toHaveBeenCalledOnce();
    expect(mocks.libera).not.toHaveBeenCalled();
  });
  it("il cambio di posto senza rete diventa uscita ed entrata, nell'ordine", async () => {
    online(false);
    await cambiaLuogoTimbratura({ companyId: "c", userId: "u", da: { orderId: "a", sedeId: null }, a: { orderId: "b", sedeId: null }, quando: base.quando });
    const righe = salvate().map(v => v.payload);
    expect(righe.map(r => [r.tipo, r.order_id])).toEqual([["uscita", "a"], ["entrata", "b"]]);
    expect(righe[0].timestamp_evento < righe[1].timestamp_evento).toBe(true);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("riconosce l'errore di rete dai messaggi dei browser", () => {
    expect(erroreDiRete({ message: "Load failed" })).toBe(true);
    expect(erroreDiRete({ message: "Failed to fetch" })).toBe(true);
    expect(erroreDiRete({ code: "23505", message: "network" })).toBe(false);
    expect(erroreDiRete({ code: "57014", message: "canceling statement due to statement timeout" })).toBe(false);
    expect(erroreDiRete(null)).toBe(false);
  });
});
