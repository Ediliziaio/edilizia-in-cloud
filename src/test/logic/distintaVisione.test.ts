import { expect, it } from "vitest";
import { leggiVisione } from "../../../supabase/functions/_shared/distintaVisione";
const r = { numero: "0012/A", fornitore: "Impresa Alfa", importo: 399.99 };
it.each([null, 0, true, "100", "1e2", 123.456, {}, [1]])(
  "blocca tutta la distinta con importo %j",
  (importo) => {
    expect(() =>
      leggiVisione(JSON.stringify({ effetti: [r, { ...r, importo }] }))
    ).toThrow();
  },
);
it("conserva gli zeri e il segno", () => {
  expect(leggiVisione(JSON.stringify({ effetti: [r, { ...r, importo: -10 }] })))
    .toEqual([{ ...r, riga: 1 }, { ...r, importo: -10, riga: 2 }]);
});
