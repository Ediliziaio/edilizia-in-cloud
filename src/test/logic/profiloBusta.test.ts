import { it, expect } from "vitest";
import { profiloBusta } from "@/lib/paghe/profiloBusta";
const r = {
  nome: "Rosario",
  cognome: "Russo",
  id: "a",
  employee_id: "e",
  codice_fiscale: "",
};
const cf = "RSSRSR80A01H501X";
it("senza nome letto propone soltanto, richiede il codice completo per la conferma", () => {
  expect(profiloBusta([r], cf, null)).toEqual({ persona: r, esatto: false });
  const completo = { ...r, codice_fiscale: cf.toLowerCase() };
  expect(profiloBusta([completo], cf, null)?.esatto).toBe(true);
  expect(profiloBusta([completo, completo], cf, null)).toBeNull();
});
it("esclude omonimi, conflitti, documenti incompleti e profili non collegati", () => {
  expect(profiloBusta([r, r], cf, null)).toBeNull();
  expect(profiloBusta([r], cf, "Rossi Mario")).toBeNull();
  expect(
    profiloBusta([{ ...r, codice_fiscale: cf.slice(0, -1) + "Y" }], cf, null),
  ).toBeNull();
  expect(profiloBusta([r], "RSSRSR", null)).toBeNull();
  expect(profiloBusta([{ ...r, employee_id: null }], cf, null)).toBeNull();
  expect(
    profiloBusta(
      [{ ...r, nome: "Cristina" }],
      cf.replace("RSR", "CST"),
      "Russo Cristina",
    )?.esatto,
  ).toBe(false);
});
