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

import { completabileDaBusta, incoerenzaBusta } from "@/lib/paghe/profiloBusta";
it("copia il codice della busta sul profilo solo se il prefisso è di una persona sola", () => {
  const p = profiloBusta([r], cf, null);
  expect(completabileDaBusta([r], p, cf)).toBe(true);
  // Codice già completo: si abbina, non si copia.
  const completo = { ...r, codice_fiscale: cf };
  expect(completabileDaBusta([completo], profiloBusta([completo], cf, null), cf)).toBe(false);
  // Omonimo con lo stesso prefisso: il nome letto sceglie la proposta, ma la copia no.
  const rosaria = { ...r, id: "b", nome: "Rosaria", employee_id: "f" };
  const conNome = profiloBusta([r, rosaria], cf, "Russo Rosario");
  expect(conNome?.persona.id).toBe("a");
  expect(completabileDaBusta([r, rosaria], conNome, cf)).toBe(false);
  // Il codice è già su un altro profilo.
  const altro = { ...r, id: "c", nome: "Ugo", cognome: "Verdi", codice_fiscale: cf };
  expect(completabileDaBusta([r, altro], p, cf)).toBe(false);
  expect(completabileDaBusta([r], null, cf)).toBe(false);
});
it("avvisa se una busta senza contributi del dipendente va su un contratto da dipendente", () => {
  const collaboratore = { lordo: 1726.03, netto: 1200, ritenute_irpef: 46.15, contributi_dipendente: null as number | null };
  expect(incoerenzaBusta(collaboratore, "indeterminato")).toMatch(/collaboratore/);
  expect(incoerenzaBusta({ ...collaboratore, contributi_dipendente: 0 }, "apprendistato")).not.toBeNull();
  expect(incoerenzaBusta(collaboratore, "collaborazione")).toBeNull();
  expect(incoerenzaBusta(collaboratore, null)).toBeNull();
  expect(incoerenzaBusta({ ...collaboratore, contributi_dipendente: 138.41 }, "indeterminato")).toBeNull();
  expect(incoerenzaBusta(null, "indeterminato")).toBeNull();
  expect(incoerenzaBusta({ lordo: 0 }, "indeterminato")).toBeNull();
});
