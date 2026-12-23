import { describe, expect, it } from "vitest";
import { derivaSpecModuloDaPotenza } from "@/lib/fotovoltaico/catalogoProdotti";
import { inverterTipico, progettaStringhe } from "@/lib/fotovoltaico/stringhe";
import { filePannelli, materialiFissaggio } from "@/lib/fotovoltaico/fissaggiTetto";
import { creaDisegnoTetto, type DisegnoCommercialeFv } from "../../../supabase/functions/_shared/fvDisegnoCommerciale";

const modulo = derivaSpecModuloDaPotenza(450); // Voc 41,4 V: col gelo 45 V circa
describe("collegamenti dal disegno", () => {
  it("una falda, un inverter da casa: due stringhe quasi uguali sui due ingressi", () => {
    const r = progettaStringhe([{ nome: "Falda 1", pannelli: 14 }], modulo, inverterTipico(6), { kwInverter: 6, kwp: 6.3 });
    expect(r.massimo).toBe(13);
    expect(r.stringhe.map((s) => s.pannelli)).toEqual([7, 7]);
    expect(r.ingressiUsati).toBe(2);
    expect(r.rapportoPotenza).toBe(1.05);
    expect(r.problemi).toEqual([]);
  });
  it("numeri che non si dividono non lasciano pannelli scollegati", () => {
    const r = progettaStringhe([{ nome: "A", pannelli: 23 }], modulo, inverterTipico(10));
    expect(r.stringhe.reduce((s, x) => s + x.pannelli, 0)).toBe(23);
    expect(r.stringhe.every((s) => s.vocFreddo <= 1000)).toBe(true);
    expect(r.problemi).toEqual([]);
  });
  it("falde diverse stanno su ingressi diversi", () => {
    const r = progettaStringhe([{ nome: "Est", pannelli: 6 }, { nome: "Ovest", pannelli: 6 }], modulo, inverterTipico(6));
    expect(r.stringhe.map((s) => s.falda)).toEqual(["Est", "Ovest"]);
    expect(r.ingressiUsati).toBe(2);
    const tre = progettaStringhe([{ nome: "Est", pannelli: 6 }, { nome: "Sud", pannelli: 6 }, { nome: "Ovest", pannelli: 6 }], modulo, inverterTipico(6));
    expect(tre.problemi).toEqual([{ tipo: "ingressi", servono: 3, disponibili: 2 }]);
    expect(progettaStringhe([{ nome: "Est", pannelli: 6 }, { nome: "Sud", pannelli: 6 }, { nome: "Ovest", pannelli: 6 }], modulo, inverterTipico(6), { numeroInverter: 2 }).problemi).toEqual([]);
  });
  it("dice quando i pannelli di una falda sono troppo pochi e quando l'inverter è fuori misura", () => {
    expect(progettaStringhe([{ nome: "Nord", pannelli: 2 }], modulo, inverterTipico(6)).problemi).toEqual([{ tipo: "pochi", falda: "Nord", pannelli: 2, minimo: 3 }]);
    expect(progettaStringhe([{ nome: "A", pannelli: 20 }], modulo, inverterTipico(4), { kwInverter: 4, kwp: 9 }).problemi).toEqual([{ tipo: "piccolo", rapporto: 2.25 }]);
    expect(progettaStringhe([], modulo, inverterTipico(6)).stringhe).toEqual([]);
  });
});

const fila = (n: number, y = .3, da = 0): DisegnoCommercialeFv["pannelli"] =>
  Array.from({ length: n }, (_, i) => ({ id: `p${y}-${da}-${i}`, faldaId: "falda-1", x: .3 + (da + i) * 1.19, y, orizzontale: false }));
describe("materiali di fissaggio dal disegno", () => {
  const casa = creaDisegnoTetto("singola", 14, 8);
  it("conta binari, appoggi e morsetti di una fila", () => {
    const p = { ...casa, pannelli: fila(6) };
    expect(filePannelli(p)).toHaveLength(1);
    expect(filePannelli(p)[0].pannelli).toBe(6);
    // Fila lunga 7,08 m: due binari da 7,28 m, uno giunto ciascuno, sette appoggi ciascuno.
    expect(materialiFissaggio(p)).toEqual([
      { id: "binari", quantita: 15, unita: "m" }, { id: "giunti", quantita: 2, unita: "pz" }, { id: "appoggi", quantita: 14, unita: "pz" },
      { id: "terminali", quantita: 4, unita: "pz" }, { id: "centrali", quantita: 10, unita: "pz" },
    ]);
  });
  it("un vuoto nella fila o una fila sotto fanno file separate", () => {
    expect(filePannelli({ ...casa, pannelli: [...fila(2), ...fila(3, .3, 4)] }).map((f) => f.pannelli)).toEqual([2, 3]);
    expect(filePannelli({ ...casa, pannelli: [...fila(2), ...fila(3, 2.1)] }).map((f) => f.pannelli)).toEqual([2, 3]);
  });
  it("vale anche per una posa ruotata; senza pannelli non c'è niente da ordinare", () => {
    const a = 30 * Math.PI / 180, dritti = fila(4);
    const ruotati = dritti.map((p) => { const cx = p.x + .567, cy = p.y + .861; return { ...p, rotazione: 30, x: cx * Math.cos(a) - cy * Math.sin(a) - .567, y: cx * Math.sin(a) + cy * Math.cos(a) - .861 }; });
    expect(filePannelli({ ...casa, pannelli: ruotati }).map((f) => f.pannelli)).toEqual([4]);
    expect(materialiFissaggio(casa)).toEqual([]);
  });
});
