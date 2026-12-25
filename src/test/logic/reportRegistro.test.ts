// @vitest-environment node
import { it, expect } from "vitest";
import { fileRegistro, interoRegistro, MASSIMO_RIGHE, RegistroTroppoLungo } from "@/lib/attivita/reportRegistro";
it("esporta più pagine della persona selezionata", async () => {
  const eventi = Array.from({ length: 87 }, (_, i) => ({
    id: String(i),
    user_id: "a",
  }));
  expect(
    await interoRegistro("a", async (offset) => ({
      totale: 87,
      eventi: eventi.slice(offset, offset + 40),
    })),
  ).toEqual(eventi);
});
it("esporta tutte le persone, ma non un registro troppo lungo", async () => {
  const eventi = [{ id: "1", user_id: "a" }, { id: "2", user_id: "b" }];
  expect(await interoRegistro("", async () => ({ totale: 2, eventi }))).toEqual(eventi);
  await expect(interoRegistro("", async () => ({ totale: MASSIMO_RIGHE + 1, eventi }))).rejects.toBeInstanceOf(RegistroTroppoLungo);
});
it("blocca pagine duplicate, incomplete o estranee", async () => {
  for (const eventi of [
    [],
    [{ id: "1", user_id: "a" }],
    [{ id: "1", user_id: "b" }],
  ])
    await expect(
      interoRegistro("a", async () => ({ totale: 2, eventi })),
    ).rejects.toThrow();
});
const cols = [
  "Data",
  "Ora",
  "Persona",
  "Modulo",
  "Operazione",
  "Oggetto",
  "Commessa",
  "Cosa è cambiato",
];
const row = [
  "2026-12-13",
  "12:00",
  "Giulia",
  "Attività",
  "Modifica",
  "=1+1",
  "C-12 · Rossi",
  "Stato",
];
it("genera Excel con testo letterale e filtri", async () => {
  const file = await fileRegistro("xlsx", "Giulia", "13 dicembre", cols, [row]);
  const book = new (await import("exceljs")).Workbook();
  await book.xlsx.load(await file.arrayBuffer());
  expect(book.worksheets[0].getCell("F4").value).toBe("=1+1");
  expect(book.worksheets[0].autoFilter).toBeTruthy();
});
it("genera un PDF multipagina", async () => {
  const file = await fileRegistro(
    "pdf",
    "Giulia",
    "13 dicembre",
    cols,
    Array(87).fill(row),
  );
  const text = Buffer.from(await file.arrayBuffer()).toString("latin1");
  expect(text.startsWith("%PDF-")).toBe(true);
  expect(text.match(/\/Type \/Page\b/g)!.length).toBeGreaterThan(1);
});
