import { expect, it } from "vitest";
import { descrizioneVoce } from "@/lib/prezzario/descrizioneVoce";

it("mette davanti la parte che distingue la variante", () => {
  expect(descrizioneVoce("Solaio in lastre — con soletta — Spessore lastra 22 cm"))
    .toEqual({ variante: "Spessore lastra 22 cm", premessa: "Solaio in lastre — con soletta" });
  expect(descrizioneVoce("Superficie fino a 1500 mq._x000D_ — Di spessore 10 cm").premessa).toBe("Superficie fino a 1500 mq.");
});

it("riconosce anche una variante lunga, se la premessa è una descrizione vera", () => {
  const premessa = "Scavo di sbancamento in roccia ".repeat(5).trim();
  expect(descrizioneVoce(`${premessa} · ${"y".repeat(250)}`).premessa).toBe(premessa);
});

it("lascia intero un testo senza varianti o con la descrizione vera dopo il trattino", () => {
  expect(descrizioneVoce("Muratura in mattoni")).toEqual({ variante: null, premessa: "Muratura in mattoni" });
  expect(descrizioneVoce(`Murature — ${"x".repeat(250)}`).variante).toBeNull();
});
