// @vitest-environment node
// Correzioni urgenti del motore paghe (docs/piano-correzione-paghe.md).
// La fixture è il testo di una prima nota STPRIM reale (settembre 2026), anonimizzato: ditta, CF,
// indirizzo e utente sostituiti, importi intatti. Le 17 voci attese sono quelle del prospetto della
// consulente, controllate a mano riga per riga.
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { leggiPrimaNota } from "@/lib/paghe/primaNotaConsulente";

// Ogni prova avvia un Postgres in memoria: su una macchina carica 5 secondi non bastano.
vi.setConfig({ testTimeout: 30_000 });

const MIGRAZIONE = "supabase/migrations/20291227100000_paghe_p0_motore.sql";
const sql = readFileSync(MIGRAZIONE, "utf8");
const pagine: string[][] = JSON.parse(
  readFileSync("src/test/fixtures/paghe/stprim-settembre-anonimo.json", "utf8"),
);
const nota = () => leggiPrimaNota(pagine, "00000000000", 2026, 9);

// Le voci della prima nota della consulente, in centesimi (Dare positivo, Avere negativo).
const attese: Record<string, number> = {
  salari: 1228777,
  inps: 394636,
  compensi: 102100,
  cxx: 23844,
  altre: 247333,
  edile: 93810,
  solidarieta: 1198,
  incentivi: -70818,
  "1704": 36069,
  "1701": 9863,
  erario: -144355,
  dm10: -437100,
  collab: -36019,
  debitoEdile: -283565,
  netto: -1165900,
  arrInps: -83,
  arrNetto: 210,
};

async function voci(n: unknown) {
  const db = new PGlite();
  try {
    const corpo = sql
      .split("create or replace function private.paghe_voci")[1]
      .split("revoke all on function private.paghe_voci")[0];
    await db.exec(
      "create schema private; create or replace function private.paghe_voci" +
        corpo,
    );
    const r = await db.query<{ v: { key: string; cent: number; natura: string }[] }>(
      "select private.paghe_voci($1) v",
      [n],
    );
    return r.rows[0].v;
  } finally {
    await db.close();
  }
}

describe("Prima nota del consulente: lettura e voci", () => {
  it("il lettore estrae dalla stampa anonimizzata gli importi del prospetto", () => {
    const n = nota();
    expect(n.netto).toBe(1165900);
    expect(n.attesi).toMatchObject({ CXX: 35800, DM10: 437100, "1701": -9863, "1704": -36069 });
    expect(n.contabilita).toMatchObject({ quotaInail: 253, quotaCxx: 11922, trattenute: 170629 });
    expect(n.accantonamento).toBe(170839);
  });

  it("produce le 17 voci della consulente, quadrate a 21.378,40", async () => {
    const v = await voci(nota());
    expect(Object.fromEntries(v.map((x) => [x.key, Number(x.cent)]))).toEqual(attese);
    expect(v.reduce((s, x) => s + Math.max(0, Number(x.cent)), 0)).toBe(2137840);
  });

  it("una cessione del quinto è un debito da classificare, mai un ricavo", async () => {
    const n = nota();
    const x = {
      ...n,
      netto: n.netto - 20000,
      contabilita: { ...n.contabilita, trattenute: n.contabilita.trattenute + 20000 },
    };
    const v = await voci(x);
    const altre = v.find((r) => r.key === "altreTrattenute");
    // Senza il dettaglio nel PDF l'arrotondamento del mese (2,10) resta dentro la voce.
    expect(altre).toMatchObject({ natura: "passivo", cent: -19790 });
    expect(v.some((r) => r.key === "arrNetto")).toBe(false);
    expect(v.some((r) => r.natura === "ricavo" && Math.abs(Number(r.cent)) > 500)).toBe(false);
    expect(v.reduce((s, r) => s + Number(r.cent), 0)).toBe(0);
  });

  it("trattenute più basse dell'accantonamento di oltre 5 € fermano la lettura", async () => {
    const n = nota();
    const x = {
      ...n,
      netto: n.netto + 1000,
      contabilita: { ...n.contabilita, trattenute: n.contabilita.trattenute - 1000 },
    };
    await expect(voci(x)).rejects.toThrow("Altre trattenute");
  });
});

describe("Correzioni che non devono tornare indietro", () => {
  it("il residuo CXX è spiegato da quota INAIL e arrotondamento, non bloccato a zero", () => {
    expect(sql).toContain(
      "Debito collaboratori non spiegato da CXX dell''F24, quota INAIL e arrotondamento",
    );
    expect(sql).toContain(
      "if residuo<>0 then blocchi:=array_append(blocchi,'Separare quota INAIL",
    );
  });

  it("i crediti 1655/1701/1704 chiudono il credito 05.12 aperto dalla prima nota paghe", () => {
    expect(sql).toContain("WHEN p_cedolini AND p_tributo IN ('1655', '1701', '1704') THEN '05.12'");
  });

  it("l'esercizio non si chiude con mesi di cedolini senza prima nota", () => {
    expect(sql).toMatch(/create trigger paghe_esercizio_senza_scoperti before insert or update of chiuso_il/);
    expect(sql).toMatch(/revoke all on function private\.paghe_mesi_scoperti\(uuid,int\) from public, anon, authenticated/);
  });
});
