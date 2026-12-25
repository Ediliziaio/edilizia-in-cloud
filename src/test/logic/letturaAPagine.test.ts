import { PDFDocument } from "pdf-lib";
import { describe, expect, it, vi } from "vitest";
import { importoBanca, movimentiLetti, quadraturaEstratto } from "../../../supabase/functions/_shared/controlliEstrattoConto.ts";
import { base64ToBytes } from "../../../supabase/functions/_shared/base64.ts";
import { erroreAiPerUtente } from "../../../supabase/functions/_shared/erroriAi.ts";
import {
  jsonOErrore, leggiAPagine, preparaPdfAPagine, righeComplete, righeLette, type BloccoPagine,
} from "../../../supabase/functions/_shared/letturaAPagine.ts";

const ok = (rows: unknown[], altro = {}) => ({ content: JSON.stringify({ rows, ...altro }), rawResponse: { choices: [{ finish_reason: "stop" }] } });
const tagliata = (content = '{"rows":[{"n":1},{"n":') => ({ content, rawResponse: { choices: [{ finish_reason: "length" }] } });
const errore = (nome: string, messaggio = "x") => Object.assign(new Error(messaggio), { name: nome });
const router = (error: string) => Object.assign(errore("AiRouterError"), { attempts: [{ model: "m", error }] });
const pagine = (b: BloccoPagine) => Array.from({ length: b.al! - b.dal! + 1 }, (_, i) => ({ n: b.dal! + i }));
const n = (e: Awaited<ReturnType<typeof leggiAPagine>>) => righeLette(e, "rows").map((r) => r.n);

describe("lettura a blocchi di pagine", () => {
  it("un documento corto resta una lettura sola, con la chiave di addebito di prima", async () => {
    const leggi = vi.fn(async (_: BloccoPagine) => ok([{ n: 1 }]));
    const e = await leggiAPagine({ pagine: 2, pagineBlocco: 3, elenco: "rows", leggi });
    expect(leggi).toHaveBeenCalledTimes(1);
    expect(leggi.mock.calls[0][0]).toMatchObject({ dal: null, al: null, suffisso: "" });
    expect(n(e)).toEqual([1]);
  });

  it("le righe tornano nell'ordine del documento anche se i blocchi finiscono al contrario", async () => {
    const leggi = vi.fn(async (b: BloccoPagine) => { await new Promise((r) => setTimeout(r, 30 - b.dal! * 3)); return ok(pagine(b)); });
    const e = await leggiAPagine({ pagine: 8, pagineBlocco: 3, elenco: "rows", leggi });
    expect(n(e)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(leggi.mock.calls.map(([b]) => b.suffisso)).toEqual([":p1-3", ":p4-6", ":p7-8"]);
    expect(e.pagineMancanti).toEqual([]);
  });

  it("un blocco interrotto si divide; sulla pagina sola tiene le righe complete e la dichiara parziale", async () => {
    const leggi = vi.fn(async (b: BloccoPagine) => (b.dal ?? 1) === 1 ? tagliata() : ok(pagine(b)));
    const e = await leggiAPagine({ pagine: 2, pagineBlocco: 2, elenco: "rows", leggi });
    expect(leggi).toHaveBeenCalledTimes(3);
    expect(n(e)).toEqual([1, 2]);
    expect(e).toMatchObject({ pagineParziali: [1], pagineMancanti: [], parziale: true });
  });

  it("un intoppo del provider si ritenta una volta, poi le pagine sono dichiarate mancanti", async () => {
    let cadute = 0;
    const passa = await leggiAPagine({ pagine: 4, pagineBlocco: 2, elenco: "rows",
      leggi: async (b) => { if (b.dal === 3 && cadute++ === 0) throw router("OpenRouter 503: overloaded"); return ok(pagine(b)); } });
    expect(n(passa)).toEqual([1, 2, 3, 4]);
    const manca = await leggiAPagine({ pagine: 4, pagineBlocco: 2, elenco: "rows",
      leggi: async (b) => { if (b.dal === 3) throw router("OpenRouter 429: rate"); return ok(pagine(b)); } });
    expect(manca.pagineMancanti).toEqual([3, 4]);
  });

  it("anche un documento corto ha il suo secondo tentativo, uno solo", async () => {
    const leggi = vi.fn(async (_: BloccoPagine) => { throw router("OpenRouter network error: reset"); });
    await expect(leggiAPagine({ pagine: null, pagineBlocco: 3, elenco: "rows", leggi })).rejects.toMatchObject({ name: "AiRouterError" });
    expect(leggi.mock.calls.map(([b]) => b.suffisso)).toEqual(["", ":r1"]);
  });

  it.each(["OpenRouter timeout (>100s) — modello m non risponde", "OpenRouter 504: gateway", "OpenRouter 400: bad request", "Empty content from model"])(
    "non si ripete, e non si paga due volte, dopo: %s", async (motivo) => {
      const leggi = vi.fn(async (b: BloccoPagine) => { if (b.dal === 3) throw router(motivo); return ok(pagine(b)); });
      const e = await leggiAPagine({ pagine: 4, pagineBlocco: 2, elenco: "rows", leggi });
      expect(leggi).toHaveBeenCalledTimes(2);
      expect(e.pagineMancanti).toEqual([3, 4]);
    });

  it("un JSON senza elenco è una pagina non letta; il nome alternativo dell'elenco vale", async () => {
    const e = await leggiAPagine({ pagine: 3, pagineBlocco: 1, elenco: "rows", alternativa: "movimenti",
      leggi: async (b) => b.dal === 2 ? { content: '{"error":"illeggibile"}' } : b.dal === 3 ? { content: '{"movimenti":[{"n":3}]}' } : ok(pagine(b)) });
    expect(n(e)).toEqual([1, 3]);
    expect(e.pagineMancanti).toEqual([2]);
  });

  it("un esito incerto non si ripete: potrebbe essere già stato pagato", async () => {
    const leggi = vi.fn(async (b: BloccoPagine) => { if (b.dal === 3) throw errore("AiRequestGuardError"); return ok(pagine(b)); });
    const e = await leggiAPagine({ pagine: 4, pagineBlocco: 2, elenco: "rows", leggi });
    expect(leggi).toHaveBeenCalledTimes(2);
    expect(e.pagineMancanti).toEqual([3, 4]);
  });

  it("se non si legge niente esce un errore, mai un elenco vuoto", async () => {
    await expect(leggiAPagine({ pagine: 1, pagineBlocco: 3, elenco: "rows", leggi: async () => ({ content: "non saprei" }) }))
      .rejects.toMatchObject({ name: "LetturaNonLeggibile", troncata: false });
    const vuoto = await leggiAPagine({ pagine: 1, pagineBlocco: 3, elenco: "rows", leggi: async () => ok([]) });
    expect(n(vuoto)).toEqual([]);
  });

  it("finito il tempo dichiara le pagine rimaste invece di farsi chiudere dal gateway", async () => {
    let ora = 0;
    const e = await leggiAPagine({ pagine: 3, pagineBlocco: 1, elenco: "rows", parallelo: 1, durataMs: 60_000, ora: () => ora,
      leggi: async (b) => { ora += 45_000; return ok(pagine(b)); } });
    expect(e.pagineMancanti).toEqual([2, 3]);
  });

  it("il contesto del primo blocco arriva a tutti gli altri", async () => {
    const visti: Array<string | null> = [];
    await leggiAPagine({ pagine: 3, pagineBlocco: 1, elenco: "rows", contesto: (d) => String(d.periodo),
      leggi: async (b) => { visti.push(b.contesto); return ok(pagine(b), { periodo: "2026" }); } });
    expect(visti).toEqual([null, "2026", "2026"]);
  });

  it("righe complete: oggetti e liste di celle, con parentesi dentro le stringhe", () => {
    expect(righeComplete('{"rows":[{"d":"a } ] \\" b"},{"d":"c"},{"d":', "rows")).toEqual([{ d: 'a } ] " b' }, { d: "c" }]);
    expect(righeComplete('{"rows":[["A",10,[1]],["B",20', "rows")).toEqual([["A", 10, [1]]]);
    expect(righeComplete("niente", "rows")).toEqual([]);
  });

  it("gli errori diventano frasi con un codice", () => {
    const di = (r: { content: string }) => { try { jsonOErrore(r); } catch (e) { return erroreAiPerUtente(e); } };
    expect(di(tagliata())).toMatchObject({ status: 422, body: { code: "documento_troppo_lungo" } });
    expect(di({ content: "boh" })).toMatchObject({ status: 502, body: { code: "lettura_non_riuscita" } });
  });

  it("taglia davvero le pagine giuste di un PDF, e uno rovinato si legge intero", async () => {
    const pdf = await PDFDocument.create();
    for (let i = 1; i <= 5; i++) pdf.addPage([100 * i, 100]);
    const p = await preparaPdfAPagine(await pdf.save(), 2);
    expect(p.pagine).toBe(5);
    expect(p.insieme).toBeGreaterThan(6);
    const parte = await PDFDocument.load(base64ToBytes(await p.parte(3, 4)));
    expect(parte.getPages().map((x) => x.getWidth())).toEqual([300, 400]);
    expect((await preparaPdfAPagine(new Uint8Array([1, 2, 3]), 2)).pagine).toBeNull();
  });
});

describe("estratto conto: movimenti e saldi", () => {
  it("legge i segni e le date delle banche, e conta ciò che scarta", () => {
    expect(["1.234,56-", "-12,50", "+3,00", "€ 5,00", -7].map(importoBanca)).toEqual([-1234.56, -12.5, 3, 5, -7]);
    const r = movimentiLetti([
      { date: "2026-11-30", amount: "10,00-", description: "a" }, { date: "3/12/26", amount: 5 },
      { date: "31/02/2026", amount: 1 }, { date: "2026-12-01", amount: null }, { date: "2026-12-01", amount: 0 },
    ]);
    expect(r.movimenti).toEqual([{ date: "2026-11-30", amount: -10, description: "a" }, { date: "2026-12-03", amount: 5, description: "Movimento" }]);
    expect(r.scartate).toBe(2);
  });

  it("quadra al centesimo, e indica il movimento col segno sbagliato", () => {
    const m = (amount: number) => ({ date: "2026-12-01", description: "x", amount });
    expect(quadraturaEstratto([{ saldo_iniziale: 0.1 }, { saldo_finale: 0.3 }], [m(0.2)])).toMatchObject({ quadra: true, differenza: 0 });
    expect(quadraturaEstratto([{ saldo_iniziale: 100, saldo_finale: 70 }], [m(50), m(20)]))
      .toMatchObject({ quadra: false, differenza: -100, segno_da_controllare: { amount: 50 } });
    expect(quadraturaEstratto([{ saldo_iniziale: 100 }], [m(1)])).toBeNull();
  });
});
