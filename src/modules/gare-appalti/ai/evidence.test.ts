import { expect, it } from "vitest";
import { findEvidence } from "./evidence";
import { readingUnits } from "../reader/text-model.js";

it("classifica le pagine e mantiene l’estratto originale", () => {
  const units = readingUnits([{ page: 1, text: "Sopralluogo" }, {
    page: 2,
    text: "Obbligo di sopralluogo. Non inviare offerte.",
  }]);
  const found = findEvidence(units, ["sopralluogo", "OBBLIGO", "obbligo"]);
  expect(found.map((r) => r.score)).toEqual([2, 1]);
  expect(found[0].label).toBe("Pagina 2");
  expect(found[0].snippet).toBe(units[1].text);
});
it("non produce affermazioni su pagine illeggibili o termini assenti", () => {
  expect(
    findEvidence(
      readingUnits([{ page: 1, text: "" }, { page: 2, text: "Indice" }]),
      ["", "SOA"],
    ),
  ).toEqual([]);
});
