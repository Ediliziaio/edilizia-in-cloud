import { it, expect } from "vitest";
import { importoDecimale, calcolaIva } from "@/lib/rendiconti/decimali";
import { leggiPagine } from "@/lib/campo/pagineGiornale";
import { collegaAutori, personeDelGiorno } from "@/lib/campo/presenzeGiornale";
import { componiBozzaGiornale } from "../../../supabase/functions/_shared/bozzaGiornale";
it("ore e mezzi restano anche senza descrizione", () => {
  const b = componiBozzaGiornale({
    rapportini: [{ id: "1", stato: "inviato", mezzi_usati: [{ nome: "Gru", ore: 3 }] }],
  });
  expect(b.vuota).toBe(false);
  expect(b.campi.note).toContain("Gru: 3 h");
});
it("unisce per anagrafica, preserva i manuali e distingue le ditte", () => {
  const righe = collegaAutori(
    [
      { id: "a", stato: "approvato", user_id: "u", ore_lavorate: 3 },
      {
        id: "b",
        stato: "inviato",
        presenze: [
          { nome: "Mario", employee_id: "m", ore: 5 },
          { nome: "Mario", ore: 8 },
          { nome: "Ditta", subappaltatore_id: "d", ore: 7 },
        ],
      },
      { id: "c", stato: "bozza", user_id: "c", ore_lavorate: 2 },
    ],
    [{ id: "m", user_id: "u" }],
  );
  expect(personeDelGiorno(righe).map((p) => p.ore)).toEqual([8, 8]);
  expect(componiBozzaGiornale({ rapportini: righe }).campi.personale_presente).toBe(2);
});
it("non deduce la percentuale complessiva da dichiarazioni discordanti", () => {
  const b = componiBozzaGiornale({
    rapportini: [20, 90].map((n) => ({ id: String(n), stato: "inviato", percentuale_avanzamento: n })),
  });
  expect(b.campi.avanzamento_percentuale).toBeNull();
  expect(b.campi.note).toContain("20% · 90%");
});
it("arrotonda i decimali come numeric, compresi sconti e IVA", () => {
  expect(importoDecimale(0.5, 20.15)).toBe(10.08);
  expect(importoDecimale(1, 20.15, -50)).toBe(10.08);
  expect(importoDecimale(1, 1.005)).toBe(1.01);
  expect(calcolaIva(20.15, 10, false)).toBe(2.02);
  expect(calcolaIva(122, 22, true)).toBe(100);
});
it.each([201, 500, 501, 1001])("legge %i righe ordinate", async (n) => {
  const dati = Array.from({ length: n }, (_, i) => i);
  expect(await leggiPagine(async (da, a) => ({ data: dati.slice(da, a + 1), error: null }))).toEqual(dati);
});

import { conImpieghi } from "../../../supabase/functions/_shared/mezziGiornale";
import { PROFILI_OPERATIVI } from "@/lib/campo/moduliPreset";
import { validaSchema } from "../../../supabase/functions/_shared/moduliCantiere";
it("l'uso della gru non si somma alla stessa gru nel registro", () => {
  const rapporto = { id: "r", stato: "inviato", mezzi_usati: [{ mezzo_id: "g", nome: "Gru", ore: 3 }] };
  const usi = [{ rapportino_id: "r", mezzo_id: "g", ore_lavorate: 4, mezzi: { nome: "Gru" } }];
  expect(componiBozzaGiornale({ rapportini: conImpieghi([rapporto], usi) }).campi.note).toBe(
    "Mezzi usati: Gru: 4 h",
  );
});
it("i sei modelli sono modificabili e validi", () => {
  expect(PROFILI_OPERATIVI).toHaveLength(6);
  for (const p of PROFILI_OPERATIVI) expect(validaSchema(p.schema), p.id).toEqual([]);
});

it("conserva la versione della fonte e separa quantità posate e consumate",()=>{
  const b=componiBozzaGiornale({rapportini:[{id:"r",stato:"inviato",updated_at:"2026-12-30T12:00:00Z",
    fasi_lavorate:[{nome:"Pavimenti",sottofasi_avanzate:[{nome:"Posa",quantita:40,unita:"m²"}]}],
    materiali_usati:[{nome:"Colla",quantita:6,unita:"sacchi"}]}]});
  expect(b.versioni).toEqual({r:"2026-12-30T12:00:00Z"});
  expect(b.campi.lavorazioni_eseguite).toContain("40 m²");
  expect(b.campi.materiali_utilizzati).toContain("6 sacchi");
});
