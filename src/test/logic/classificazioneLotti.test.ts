import { describe, expect, it, vi } from "vitest";
import { limiteConferma, classificaConfermate, fattureDaClassificare, lottoValido, lottoInvariato, classificaLotti, esclusioniValide, stessaVersione } from "../../../shared/finance/classificazioneLotti";

const riga = (i: number) => ({ fattura_id: "00000000-0000-0000-0000-" + String(i).padStart(12, "0") });
const errore = { ...riga(1), error: "timeout" };

describe("Classificazione di un archivio", () => {
  it("esclude gli errori una volta sola e distingue i costi da verificare", async () => {
    const leggi = vi.fn().mockResolvedValueOnce([errore, riga(2)])
      .mockResolvedValueOnce([{ ...riga(3), costo_da_verificare: true }]).mockResolvedValueOnce([]);
    const avanzamento = vi.fn();
    expect(await classificaLotti(leggi, avanzamento)).toEqual({ fatte: 2, fallite: 1, daVerificare: 1, interrotto: false });
    expect(leggi.mock.calls).toEqual([[[]], [[errore.fattura_id]], [[errore.fattura_id]]]);
    expect(avanzamento.mock.calls).toEqual([[1], [2]]);
  });
  it("si ferma al primo lotto interamente fallito", async () => {
    const leggi = vi.fn().mockResolvedValue([errore]);
    expect(await classificaLotti(leggi, vi.fn())).toMatchObject({ interrotto: true, fallite: 1, fatte: 0 });
    expect(leggi).toHaveBeenCalledTimes(1);
  });
  it("non ripete la chiamata dopo una risposta persa", async () => {
    const leggi = vi.fn().mockRejectedValue(new Error("timeout"));
    await expect(classificaLotti(leggi, vi.fn())).rejects.toThrow("timeout");
    expect(leggi).toHaveBeenCalledTimes(1);
  });
  it("rileva una coda ferma e rifiuta riferimenti ambigui", async () => {
    await expect(classificaLotti(async () => [riga(1)], vi.fn())).rejects.toThrow("duplicata");
    expect(esclusioniValide([riga(1).fattura_id + ",altro"])).toBe(false);
    expect(esclusioniValide(Array(101).fill(riga(1).fattura_id))).toBe(false);
  });
  it("rispetta il limite operativo e segnala che resta lavoro", async () => {
    let n = 0;
    expect(await classificaLotti(async () => [riga(++n)], vi.fn())).toMatchObject({ fatte: 40, interrotto: true });
    expect(n).toBe(40);
  });
  it("una modifica durante l'attesa blocca la scrittura anche a parità di data", () => {
    const prima: Record<string, unknown> = { updated_at: "2026-03-01", categoria_ai: null,
      conto_costo_origine: null, company_cost_id: "c", order_id_suggerito: null, ai_classificata_at: null };
    class Filtro {
      valido = true;
      constructor(readonly ora: Record<string, unknown>) {}
      eq(k: string, v: unknown) { this.valido &&= this.ora[k] === v; return this; }
      is(k: string, v: null) { return this.eq(k,v); }
    }
    expect(stessaVersione(new Filtro(prima),prima).valido).toBe(true);
    for (const k of Object.keys(prima))
      expect(stessaVersione(new Filtro({ ...prima, [k]: "modificato" }),prima).valido).toBe(false);
    expect(() => stessaVersione(new Filtro(prima),{})).toThrow("incompleta");
  });
});

describe("Classificazione delle sole fatture confermate", () => {
  const documento = (n: number): { id: string; categoria_ai: null } => ({ id: riga(n).fattura_id, categoria_ai: null });
  it("blocca gli ID mostrati, senza richiedere la coda aziendale né nuovi documenti", async () => {
    const elenco = [...Array.from({ length: 26 }, (_, i) => documento(i)), documento(1),
      { ...documento(27), categoria_ai: "altro" }];
    const ids = fattureDaClassificare(elenco);
    expect(ids).toHaveLength(26);
    elenco.push(documento(28));
    const invia = vi.fn(async (body: { fatture_confermate: string[] }) =>
      body.fatture_confermate.map(fattura_id => ({ fattura_id })).reverse());
    const progresso = vi.fn();
    const esito = await classificaConfermate("azienda", ids, invia, progresso);
    expect(invia.mock.calls).toEqual([
      [{ company_id: "azienda", fatture_confermate: ids.slice(0, 25) }],
      [{ company_id: "azienda", fatture_confermate: [documento(25).id] }],
    ]);
    expect(progresso.mock.calls).toEqual([[25], [26]]);
    expect(esito).toMatchObject({ fatte: 26, interrotto: false });
  });
  it("considera conclusi 40 lotti confermati senza chiedere altre fatture", async () => {
    const ids = Array.from({ length: limiteConferma }, (_, i) => documento(i).id);
    const risultato = await classificaConfermate("azienda", ids, async body =>
      body.fatture_confermate.map(fattura_id => ({ fattura_id })), vi.fn());
    expect(risultato).toMatchObject({ fatte: 1000, interrotto: false });
  });
  it("non invia nulla con un elenco vuoto e rifiuta risposte incomplete o estranee", async () => {
    const invia = vi.fn();
    await classificaConfermate("azienda", [], invia, vi.fn());
    expect(invia).not.toHaveBeenCalled();
    for (const risposta of [[], [riga(3)], [riga(1), riga(1)]]) {
      await expect(classificaConfermate("azienda", [documento(1).id], async () => risposta, vi.fn())).rejects.toThrow();
    }
  });
  it("il server rifiuta lotti ambigui e fatture cambiate dopo la conferma", () => {
    const ids = [documento(1).id];
    for (const valori of [null, [], ["x"], [...ids, ...ids], Array.from({ length: 26 }, (_, i) => documento(i).id)])
      expect(lottoValido(valori)).toBe(false);
    expect(lottoValido(ids)).toBe(true);
    expect(lottoInvariato(ids, [documento(1)])).toBe(true);
    expect(lottoInvariato(ids, [])).toBe(false);
    expect(lottoInvariato(ids, [documento(3)])).toBe(false);
    expect(lottoInvariato(ids, [{ ...documento(1), categoria_ai: "altro" }])).toBe(false);
  });
});
