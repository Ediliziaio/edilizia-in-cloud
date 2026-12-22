/**
 * Voce e venduto della fase oltre il contratto (22/12/2026).
 * Trovato dal vivo: annullando la conferma la voce restava a 12.000 € e la fase a 7.000 €; con le
 * sottofasi il rifiuto del database diventava «Operazione non riuscita» senza poter confermare.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { salvaVoceConVenduto, vendutoFaseConVoce } from "@/lib/orders/limiteVenduto";

describe("vendutoFaseConVoce", () => {
  it("segue la somma delle voci", () => {
    expect(vendutoFaseConVoce(7000, [7000], 7000, 12000)).toEqual({ prima: 7000, dopo: 12000 });
    expect(vendutoFaseConVoce("100.10", ["50.05", 50.05], 50.05, 0.1)).toEqual({ prima: 100.1, dopo: 50.15 });
    expect(vendutoFaseConVoce(null, [null], null, 300)).toEqual({ prima: null, dopo: 300 });
    expect(vendutoFaseConVoce(300, [300], 300, null)).toEqual({ prima: 300, dopo: null });
  });
  it("non tocca un importo di fase scritto a mano", () => {
    expect(vendutoFaseConVoce(9000, [7000], 7000, 12000)).toBeNull();
  });
});

describe("salvaVoceConVenduto", () => {
  const prova = (fase: boolean, voce: () => Promise<unknown>, cambio = { prima: 7000, dopo: 12000 }) => {
    const passi: string[] = [];
    const salvaFase = vi.fn(async (v: number | null) => { passi.push(`fase ${v}`); return fase; });
    const ripristinaFase = vi.fn(async (v: number | null) => { passi.push(`ripristina ${v}`); });
    const esito = salvaVoceConVenduto({ cambio, rifiuto: new Error("rifiutato"), salvaFase, ripristinaFase, salvaVoce: () => { passi.push("voce"); return voce(); } });
    return { esito, passi };
  };
  it("annullata la conferma, la voce non si scrive", async () => {
    const { esito, passi } = prova(false, async () => null);
    await expect(esito).rejects.toThrow("rifiutato");
    expect(passi).toEqual(["fase 12000"]);
  });
  it("confermata, scrive fase e poi voce", async () => {
    const { esito, passi } = prova(true, async () => null);
    await esito;
    expect(passi).toEqual(["fase 12000", "voce"]);
  });
  it("se la voce non si salva, la fase torna com'era", async () => {
    const { esito, passi } = prova(true, async () => { throw new Error("voce no"); });
    await expect(esito).rejects.toThrow("voce no");
    expect(passi).toEqual(["fase 12000", "voce", "ripristina 7000"]);
  });
  it("a venduto invariato non tocca la fase", async () => {
    const { esito, passi } = prova(false, async () => null, { prima: 7000, dopo: 7000 });
    await esito;
    expect(passi).toEqual(["voce"]);
  });
});

it("la pagina usa la stessa regola per voci con e senza sottofase", () => {
  const pagina = readFileSync("src/components/orders/OrderWorkPhases.tsx", "utf8");
  expect(pagina).toMatch(/oltreContratto\(e\) \? vendutoConVoce\(r,/);
  expect(pagina).toMatch(/if \(cambio\) await salvaConVenduto\(riga\.faseId/);
  expect(readFileSync("src/components/orders/SchedaVoce.tsx", "utf8")).toMatch(/oltreContratto\(err\)\?\(err as Error\)\.message/);
});
