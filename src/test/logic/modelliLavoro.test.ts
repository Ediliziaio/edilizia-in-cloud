import { describe, expect, it } from "vitest";
import {
  modelli,
  base,
  raccolte,
  prepara,
  daPreventivo,
  simula,
  calcola,
} from "@/lib/preventivi/modelliLavoro";
import { provenienzaPrezzoSchema } from "@/lib/preventivi/provenienzaPrezzo";
const p = { struttura: 10, riserva: 5, obiettivo: 25, minimo: 15, sconto: 0 };
const bagno = modelli[0];
const pareti = bagno.righe.find((r) => r.regola === "rivestimento")!;
const m = { ...base, aperture: 2, vaniRivestiti: 2 };
describe("modelli di lavoro", () => {
  it("riusa tutti i capitoli e lascia le alternative da scegliere", () => {
    expect(new Set(modelli.map((t) => t.nome)).size).toBe(modelli.length);
    expect(raccolte.flatMap((t) => t.righe)).toHaveLength(242);
    expect(raccolte.every((t) => t.righe.every((r) => !r.inclusa))).toBe(true);
  });
  it("separa la posa dallo sfrido", () => {
    expect(calcola(pareti, m, p)).toMatchObject({
      q: 19,
      consumo: 20.9,
      costo: 54.2,
      valido: true,
    });
    expect(
      calcola(bagno.righe.find((r) => r.nome.includes("gres"))!, m, p),
    ).toMatchObject({ q: 6, consumo: 6.6 });
    expect(calcola({ ...pareti, modo: "cliente" }, m, p)).toMatchObject({
      consumo: 19,
      costo: 30,
    });
  });
  it("calcola obiettivo, pavimento di prezzo e sconto prudente", () => {
    expect(simula(6200, p)).toMatchObject({ pieno: 7130, target: 9506.67 });
    expect(
      simula(32000, { ...p, riserva: 0, struttura: 0, minimo: 25 }, 48500)
        .scontoMassimo,
    ).toBe(12.02);
  });
  it("blocca prezzi assenti, sconti e geometrie impossibili", () => {
    expect(calcola({ ...pareti, modo: "subappalto" }, m, p).valido).toBe(false);
    expect(
      calcola({ ...pareti, modo: "subappalto", costo: 25, extra: 2 }, m, p)
        .costo,
    ).toBe(27);
    expect(() => prepara(bagno, { ...m, aperture: 1 }, p, 22)).toThrow();
    expect(() => prepara(bagno, m, { ...p, sconto: 60 }, 22)).toThrow();
    expect(() => prepara(bagno, m, { ...p, obiettivo: 100 }, 22)).toThrow();
    expect(() => prepara(modelli[5], m, p, 22)).toThrow();
  });
  it("clona senza riscrivere il preventivo o riusare identità", () => {
    const a = prepara(bagno, m, p, 22),
      b = prepara(bagno, { ...m, lunghezza: 4 }, p, 22);
    expect(a.map((v) => v.quantity)).not.toEqual(b.map((v) => v.quantity));
    expect(
      a.every(
        (r) => provenienzaPrezzoSchema.safeParse(r.provenienza_prezzo).success,
      ),
    ).toBe(true);
    const copia = daPreventivo(a);
    copia.righe[0].inclusa = true;
    const c = prepara(copia, m, p, 22);
    expect(c[0].analisi_riga_id).not.toBe(a[0].analisi_riga_id);
    expect(c[0].unit_price).toBe(a[0].unit_price);
  });
});
it("conserva misure e regole nella copia, con la precisione del preventivo", () => {
  const a = prepara(bagno, { ...m, lunghezza: 3.333 }, p, 22);
  const replica = daPreventivo(a);
  expect(replica.misure?.lunghezza).toBe(3.333);
  expect(replica.righe.find((v) => v.regola === "piano")?.q).toBe(6.67);
  expect(replica.righe.some((v) => v.regola === "rivestimento")).toBe(true);
});
