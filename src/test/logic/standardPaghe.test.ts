// @vitest-environment node
import { bilancioCee } from "@/lib/contabilita/bilancioCee";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  contoPaghe,
  propostePaghe,
  modelloPaghe,
  standardPaghe,
  codiceDisponibile,
  contoInsolito,
} from "@/lib/contabilita/standardPaghe";
import type { ContoContabile } from "@/lib/contabilita/libroGiornale";

// Ogni prova avvia un Postgres in memoria: su una macchina carica 5 secondi non bastano.
vi.setConfig({ testTimeout: 30_000 });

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

it("catalogo di 101 costi, integrazione atomica e piani aziendali isolati", async () => {
  const db = new PGlite();
  const a = "'10000000-0000-4000-8000-000000000001'";
  const b = "'10000000-0000-4000-8000-000000000002'";
  const leggi = async (sql: string) => (await db.query("select " + sql)).rows;
  try {
    await db.exec(`create schema auth;
      create role authenticated; create role anon; create role service_role;
      create function auth.uid() returns uuid language sql as $$select ${a}::uuid$$;
      create function auth.role() returns text language sql as $$select 'authenticated'$$;
      create function utente_bloccato() returns boolean language sql as $$select false$$;
      create function e_amministratore_di(uuid) returns boolean language sql as $$select $1=auth.uid()$$;
      create function contabilita_puo_scrivere(uuid) returns boolean language sql as $$select true$$;
      create table contabilita_conti(id uuid default gen_random_uuid(), company_id uuid, codice text, codice_standard text, descrizione text, natura text, sezione_cee text, voce_cee text, movimentabile boolean default true, attivo boolean default true, mastro_id uuid, unique(company_id,codice));`);
    const base = readFileSync(
      "supabase/migrations/20290210100000_contabilita_partita_doppia.sql",
      "utf8",
    );
    await db.exec(
      base.slice(
        base.indexOf(
          "CREATE OR REPLACE FUNCTION public.contabilita_crea_conto(",
        ),
        base.indexOf(
          "CREATE OR REPLACE FUNCTION public.contabilita_inserisci_scrittura(",
        ),
      ),
    );
    await db.exec(
      readFileSync(
        "supabase/migrations/20291225190000_piano_standard_edilizia_paghe.sql",
        "utf8",
      ),
    );
    await leggi(`contabilita_piano_standard(${a})`);
    await db.exec(
      readFileSync(
        "supabase/migrations/20291226120000_catalogo_costi.sql",
        "utf8",
      ),
    );
    const count = (id: string) =>
      leggi(
        `count(*)::int n from contabilita_conti where company_id=${id} and natura='costo' and movimentabile and mastro_id is not null`,
      );
    expect(await count(a)).toEqual([{ n: 26 }]);
    await leggi(`contabilita_piano_standard(${b})`);
    expect(await count(b)).toEqual([{ n: 101 }]);
    const costi = await db.query<ContoContabile>(
      `select * from contabilita_conti where company_id=${b} and movimentabile and natura='costo'`,
    );
    const bilancio = bilancioCee(costi.rows.map(conto => ({ conto, dare: 1, avere: 0, saldo: 1 })));
    expect(bilancio.vociNonIndicate).toEqual([]);
    expect(bilancio.contoEconomico.find(r => r.codice === "B")?.valore).toBe(99);
    expect(bilancio.utile).toBe(-101);
    await expect(
      leggi(`contabilita_integra_costi(${b},array['30.70'])`),
    ).rejects.toThrow(/negato/);
    await expect(
      leggi(`contabilita_integra_costi(${a},array['30.70','06.01'])`),
    ).rejects.toThrow(/fuori modello/);
    expect(await count(a)).toEqual([{ n: 26 }]);
    const integra = () =>
      leggi(
        `contabilita_integra_costi(${a},array(select codice from contabilita_catalogo_standard() where natura='costo' and mastro is not null))`,
      );
    await integra();
    await integra();
    expect(await count(a)).toEqual([{ n: 101 }]);
    await db.exec(
      `update contabilita_conti set descrizione='Personalizzato' where company_id=${a} and codice='30.70'`,
    );
    await expect(integra()).rejects.toThrow(/occupato/);
  } finally {
    await db.close();
  }
}, 30000);

describe("conto insolito per una voce delle paghe", () => {
  const conto = (id: string, codice: string, descrizione: string, codice_standard: string | null = null) =>
    ({ id, codice, descrizione, codice_standard, natura: "costo", attivo: true, movimentabile: true }) as ContoContabile;
  const piano = [
    conto("s", "30.10", "Salari e stipendi"),
    conto("m", "30.08", "Materiali di consumo"),
    conto("x", "61.01", "Salari e stipendi"),
    conto("y", "61.02", "Retribuzioni operai", "30.10"),
    conto("c", "30.22", "Compensi collaboratori"),
  ];
  const salari = { key: "salari", natura: "costo", codice: "30.10" };
  it("salari su materiali di consumo: insolito, di solito 30.10", () => {
    expect(contoInsolito(salari, piano[1], piano)).toBe("30.10");
  });
  it("il conto previsto, un conto collegato al previsto o con lo stesso nome: niente avviso", () => {
    expect(contoInsolito(salari, piano[0], piano)).toBeNull();
    expect(contoInsolito(salari, piano[2], piano)).toBeNull();
    expect(contoInsolito(salari, piano[3], piano)).toBeNull();
    expect(contoInsolito(salari, conto("z", "30.10.01", "Salari operai"), piano)).toBeNull();
  });
  it("compenso su un conto di compensi collaboratori: niente avviso", () => {
    expect(contoInsolito({ key: "compensi", natura: "costo" }, piano[4], piano)).toBeNull();
    expect(contoInsolito({ key: "compensi", natura: "costo" }, piano[1], piano)).toBe("30.15");
  });
  it("voce senza conto previsto o senza scelta: niente avviso", () => {
    expect(contoInsolito({ key: "altreTrattenute", natura: "passivo" }, piano[1], piano)).toBeNull();
    expect(contoInsolito(salari, undefined, piano)).toBeNull();
  });
});
