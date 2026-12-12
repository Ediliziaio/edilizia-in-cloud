import { describe, expect, it, vi } from "vitest";
import { classificaLotti, esclusioniValide, stessaVersione } from "../../../shared/finance/classificazioneLotti";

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
