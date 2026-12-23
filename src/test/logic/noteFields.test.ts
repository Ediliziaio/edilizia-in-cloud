import { expect, it } from "vitest";
import { noteBody, noteFields, withNoteBody, withNoteField } from "@/lib/attivita/noteFields";

const notes = "Portare la scala\n[altro · Colore] bianco\n[ordini · Piano] 3";

it("separa i campi dal testo libero, di qualunque categoria siano", () => {
  expect(noteBody(notes)).toBe("Portare la scala");
  expect(noteFields(notes).map(f => [f.category, f.name, f.value])).toEqual([["altro", "Colore", "bianco"], ["ordini", "Piano", "3"]]);
});

it("non scambia per campo una parentesi scritta a mano", () => {
  const text = "[nota · urgente] chiama\n[x] fatto";
  expect(noteFields(text)).toEqual([]);
  expect(noteBody(text)).toBe(text);
});

it("cambia la descrizione senza perdere i campi, anche andando a capo o svuotandola", () => {
  const next = withNoteBody(notes, "Riga\n\n");
  expect(noteBody(next)).toBe("Riga\n\n");
  expect(noteFields(next)).toHaveLength(2);
  expect(withNoteBody(notes, "")).toBe("[altro · Colore] bianco\n[ordini · Piano] 3");
});

it("scrive, cambia e toglie un solo campo", () => {
  const colour = noteFields(notes)[0];
  expect(withNoteField(notes, colour, "nero")).toBe("Portare la scala\n[altro · Colore] nero\n[ordini · Piano] 3");
  expect(withNoteField(notes, colour, "")).toBe("Portare la scala\n[ordini · Piano] 3");
  expect(withNoteField("", { category: "altro", name: "Colore" }, "blu")).toBe("[altro · Colore] blu");
});
