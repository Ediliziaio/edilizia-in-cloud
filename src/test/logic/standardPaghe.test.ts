// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  contoPaghe,
  propostePaghe,
  modelloPaghe,
  standardPaghe,
  codiceDisponibile,
} from "@/lib/contabilita/standardPaghe";
import type { ContoContabile } from "@/lib/contabilita/libroGiornale";

it("distingue il verso degli arrotondamenti e non riusa codici già assegnati", () => {
  for (const key of ["arrInps", "arrNetto"]) {
    expect(modelloPaghe(key, "ricavo")?.codice).toBe("20.06");
    expect(modelloPaghe(key, "costo")?.codice).toBe("30.41");
  }
  expect(modelloPaghe("debitoEdile", "costo")).toBeUndefined();
  expect(
    codiceDisponibile("30.15", [
      { codice: "X", codice_standard: "30.15" } as ContoContabile,
    ]),
  ).toBe(false);
});

it("inizializza solo piani vuoti, con mastri e modelli paghe distinti dai trasporti", async () => {
  const db = new PGlite();
  const a = "'10000000-0000-4000-8000-000000000001'",
    b = "'10000000-0000-4000-8000-000000000002'";
  try {
    await db.exec(`create schema auth;
 create function auth.role() returns text language sql as $$select 'authenticated'$$;
 create function contabilita_puo_scrivere(uuid) returns boolean language sql as $$select true$$;
 create table contabilita_conti(id uuid default gen_random_uuid(), company_id uuid, codice text, descrizione text, natura text, sezione_cee text, voce_cee text, movimentabile boolean, mastro_id uuid, unique(company_id,codice));
 insert into contabilita_conti(company_id,codice,descrizione) values (${b},'30.15','Personalizzato');`);
    await db.exec(
      readFileSync(
        "supabase/migrations/20291225190000_piano_standard_edilizia_paghe.sql",
        "utf8",
      ),
    );
    const carica = async (id: string) =>
      (
        await db.query<{ n: number }>(
          `select contabilita_piano_standard(${id}) n`,
        )
      ).rows[0].n;
    expect(await carica(b)).toBe(0);
    expect(await carica(a)).toBeGreaterThan(0);
    expect(await carica(a)).toBe(0);
    const { rows } = await db.query<ContoContabile>(
      `select * from contabilita_conti where company_id=${a} and movimentabile`,
    );
    expect(rows.every((c) => !!c.mastro_id)).toBe(true);
    expect(rows.find((c) => c.codice === "30.13")?.descrizione).toMatch(
      /Trasporti/,
    );
    for (const m of Object.values(standardPaghe))
      expect(rows).toContainEqual(
        expect.objectContaining({
          codice: m.codice,
          descrizione: m.nome,
          natura: m.natura,
          voce_cee: m.voce,
        }),
      );
  } finally {
    await db.close();
  }
});

it("rispetta ruoli personalizzati, disattivazioni, omonimie e arrotondamenti sullo stesso conto", () => {
  const voce = { key: "edile", natura: "costo" };
  const mastro = {
    codice: "30",
    id: "m",
    attivo: true,
    natura: "costo",
    movimentabile: false,
    sezione_cee: "CE",
  } as ContoContabile;
  const personalizzato = {
    ...mastro,
    id: "x",
    movimentabile: true,
    codice: "30.14",
    descrizione: "Altro",
    voce_cee: "B.9.b",
  };
  expect(contoPaghe(voce, [personalizzato])).toBe("");
  expect(propostePaghe([voce], [mastro, personalizzato], {})).toHaveLength(0);
  const ruolo = { ...personalizzato, codice: "X", codice_standard: "30.14" };
  expect(contoPaghe(voce, [ruolo])).toBe("x");
  expect(contoPaghe(voce, [ruolo, { ...ruolo, id: "y" }])).toBe("");
  expect(contoPaghe(voce, [{ ...ruolo, attivo: false }], "x")).toBe("");
  expect(
    propostePaghe(
      [
        { ...voce, key: "arrNetto" },
        { ...voce, key: "arrInps" },
      ],
      [mastro],
      {},
    ),
  ).toHaveLength(1);
});
