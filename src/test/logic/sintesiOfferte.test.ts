import { expect, it } from "vitest";
import { esitoOfferta, ordinaOfferte } from "@/lib/acquisti/sintesiOfferte";
import { confrontoOfferta, coperturaOfferta } from "@/lib/acquisti/confronto";

const t = ((frase: string, valori?: Record<string, unknown>) =>
  frase.replace(/\{(\w+)\}/g, (_, k: string) => String(valori?.[k] ?? ""))) as Parameters<typeof esitoOfferta>[4];

const fornitori = [
  ["Attesa", 0, 1], ["Gres", 90, 8], ["Rovere", 120, 2], ["Pietra", 90, null], ["Scaduta", 55, 1], ["Incompleta", 10, 2], ["Incerta", 5, 0],
].map(([nome, costo, tempo]: [string, number, number | null]) => ({
  id: nome, status: nome === "Attesa" ? "inviata" : "risposta", giorni_consegna: tempo, aggancio_da_confermare: nome === "Incerta",
  totale_offerto: costo, validita_offerta: nome === "Scaduta" ? "2026-01-01" : "2027-01-01", trasporto_tipo: "incluso" as const,
}));
const coperture = Object.fromEntries(fornitori.map(f => [f.id, coperturaOfferta(f.totale_offerto,
  { somma: f.totale_offerto, quotate: f.id === "Incompleta" ? 1 : 2, indisponibili: 0 }, 2)]));
const confronti = Object.fromEntries(fornitori.map(f => [f.id, confrontoOfferta(f, coperture[f.id], 2, "2026-12-13")]));
const esito = (id: string) => esitoOfferta(fornitori.find(f => f.id === id)!, confronti, coperture[id], 2, t);

it("mette prima le offerte confrontabili, per prezzo o per consegna, e in fondo chi non ha risposto", () => {
  const perPrezzo = ordinaOfferte(fornitori, confronti, false).map(f => f.id);
  expect(perPrezzo.slice(0, 3)).toEqual(["Gres", "Pietra", "Rovere"]);
  expect(perPrezzo.at(-1)).toBe("Attesa");
  expect(ordinaOfferte(fornitori, confronti, true).map(f => f.id).slice(0, 3)).toEqual(["Rovere", "Gres", "Pietra"]);
});

it("dice il minimo anche agli ex aequo, la differenza agli altri e perché un'offerta non si confronta", () => {
  expect(esito("Gres").testo).toBe("Prezzo minimo");
  expect(esito("Pietra").testo).toBe("Prezzo minimo");
  expect(esito("Rovere").testo).toMatch(/^\+.*30/);
  expect(esito("Scaduta")).toMatchObject({ testo: "Da verificare", note: ["Offerta scaduta"] });
  expect(esito("Incompleta").note).toContain("1 di 2 voci quotate");
  expect(esito("Incerta").note).toContain("Verifica abbinamento");
});
