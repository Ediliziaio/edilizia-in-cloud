import { it, expect } from "vitest";
import {
  modelli,
  base,
  raccolte,
  prepara,
  calcola,
} from "@/lib/preventivi/modelliLavoro";
import {
  contenutoModello,
  ripristinaModello,
  daRegionale,
} from "@/lib/preventivi/libreriaModelli";
import { vociDaModello } from "@/lib/computo/modelliLavoro";
import type { PrezzarioFonte, PrezzarioVoce } from "@/lib/prezzario/tipi";
const politica = {
  struttura: 8,
  riserva: 0,
  minimo: 18,
  obiettivo: 30,
  sconto: 0,
};
const standard = modelli.slice(6, modelli.length - raccolte.length - 2);
it("52 interventi ulteriori con ricette distinte", () => {
  expect(standard.length).toBe(52);
  expect(new Set(standard.map((m) => JSON.stringify(m.righe))).size).toBe(52);
});
it.each(standard)("salva, replica e ricalcola $nome", (m) => {
  const copia = ripristinaModello(m.nome, { ...m, misure: base });
  const voci = prepara(copia, base, politica, 0);
  expect(vociDaModello(voci)).toHaveLength(m.righe.length);
  expect(copia.righe).not.toBe(m.righe);
  for (const r of copia.righe.filter((v) => v.regola === "piano"))
    expect(
      calcola(r, { ...base, lunghezza: 17, larghezza: 5 }, politica).q,
    ).toBe(85);
});
it("evita dati personali di testata e importi non validi", () => {
  const m = { ...standard[0], misure: base, cliente: "Non salvare" };
  expect(contenutoModello.parse(m)).not.toHaveProperty("cliente");
  expect(() =>
    ripristinaModello("A", { ...m, righe: [{ ...m.righe[0], costo: -1 }] }),
  ).toThrow();
});
it("il riferimento regionale non genera un costo implicito", () => {
  const f = {
    stato: "pubblicato",
    regione: "Prova",
    anno: 2026,
    nome: "Prova",
    id: "a",
  } as PrezzarioFonte;
  const v = {
    fonte_id: "a",
    codice: "A1",
    id: "x",
    descrizione: "Pavimento",
    unita_misura: "mq",
    prezzo: 42,
  } as PrezzarioVoce;
  const r = daRegionale(f, v)!;
  expect(daRegionale(f, { ...v, fonte_id: "b" })).toBeNull();
  expect(daRegionale(f, { ...v, prezzo: 0 })).toBeNull();
  expect(calcola(r, base, politica).valido).toBe(false);
  const offerta = prepara(
    { nome: "A", righe: [{ ...r, costo: 25, vendita: 42, q: 400 }] },
    base,
    politica,
    0,
  );
  expect(offerta[0].provenienza_prezzo).toMatchObject({
    origin: "catalogue",
    manualOverride: false,
    reference: { code: "A1" },
  });
});

it("distingue il subappalto dai materiali e impedisce costi mancanti sul cappotto", () => {
  const posa = modelli.find((m) => m.nome.startsWith("Subappalto ·"))!;
  const m = { ...base, lunghezza: 20, larghezza: 20 };
  expect(
    calcola({ ...posa.righe[0], costo: 25, extra: 7, vendita: 42 }, m, {
      ...politica,
      struttura: 0,
    }),
  ).toMatchObject({ q: 400, costo: 32, importo: 16800, valido: true });
  const facciata = modelli.find((m) => m.nome.startsWith("Cappotto termico"))!;
  expect(
    calcola(
      facciata.righe[0],
      { ...base, lunghezza: 35, larghezza: 10 },
      politica,
    ),
  ).toMatchObject({ q: 350, valido: false });
});
