// @vitest-environment node
// Lotto 2 del piano di correzione paghe: un solo motore per i conti del catalogo.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { nomeConto } from "@/lib/contabilita/nomeConto";
import { contoPaghe } from "@/lib/contabilita/standardPaghe";
import { rigaCatalogo, type VoceCatalogo } from "@/lib/contabilita/catalogoStato";
import type { ContoContabile } from "@/lib/contabilita/libroGiornale";

const sql = readFileSync(
  "supabase/migrations/20291227110000_conti_catalogo_motore_unico.sql",
  "utf8",
);
const nomi = [
  "Compensi amministratori",
  "Compenso Amministratore",
  "Compensi CdA",
  "Debiti v/Cassa Edile",
  "Debiti verso Cassa Edile",
  "Arrotondamenti attivi",
  "Arrotondamento attivo",
  "Erario c/ritenute",
  "Contributi Cassa Edile",
  "Oneri diversi di gestione",
  "Più   spazi,  e. punteggiatura!",
  "Città e qualità",
  "",
];

describe("Nome di conto normalizzato", () => {
  it("riconosce come uguali i nomi equivalenti e distingue gli altri", () => {
    expect(nomeConto("Compenso amministratore")).toBe(nomeConto("Compensi amministratori"));
    expect(nomeConto("Compensi CdA")).toBe(nomeConto("Compensi amministratori"));
    expect(nomeConto("Debiti v/Cassa Edile")).toBe(nomeConto("Debiti verso Cassa Edile"));
    expect(nomeConto("Contributi Cassa Edile")).not.toBe(nomeConto("Debiti verso Cassa Edile"));
    expect(nomeConto("Arrotondamenti attivi")).not.toBe(nomeConto("Arrotondamenti passivi"));
  });

  it("dà lo stesso risultato della funzione del database", async () => {
    const db = new PGlite();
    try {
      const corpo = sql
        .split("create or replace function private.conto_nome_normale")[1]
        .split("revoke all on function private.conto_nome_normale")[0];
      await db.exec("create schema private; create or replace function private.conto_nome_normale" + corpo);
      for (const n of nomi) {
        const r = await db.query<{ v: string }>("select private.conto_nome_normale($1) v", [n]);
        expect(r.rows[0].v, n).toBe(nomeConto(n));
      }
    } finally {
      await db.close();
    }
  });
});

const conto = (p: Partial<ContoContabile>): ContoContabile =>
  ({
    id: p.codice ?? "x",
    codice: "",
    descrizione: "",
    natura: "costo",
    attivo: true,
    movimentabile: true,
    codice_standard: null,
    voce_cee: null,
    ...p,
  }) as ContoContabile;

describe("Conti proposti per le voci paghe", () => {
  const piano = [
    conto({ id: "att", codice: "20.06", descrizione: "Arrotondamenti attivi", natura: "ricavo", voce_cee: "A.5" }),
    conto({ id: "pas", codice: "30.41", descrizione: "Arrotondamenti passivi", natura: "costo", voce_cee: "B.14" }),
    conto({ id: "cda", codice: "30.120", descrizione: "Compenso Amministratore", natura: "costo", voce_cee: "B.7" }),
  ];

  it("l'arrotondamento che cambia segno non resta senza conto", () => {
    // Il mese scorso era un ricavo (ricordato «att»), questo mese è un costo.
    expect(contoPaghe({ key: "arrNetto", natura: "costo" }, piano, "att")).toBe("pas");
    expect(contoPaghe({ key: "arrInps", natura: "ricavo" }, piano, "pas")).toBe("att");
  });

  it("le altre voci tengono la scelta fatta, anche se non vale più", () => {
    expect(contoPaghe({ key: "salari", natura: "costo", codice: "30.10" }, piano, "att")).toBe("");
  });

  it("un conto con nome equivalente e stessa voce CEE vale come quello del modello", () => {
    expect(contoPaghe({ key: "compensi", natura: "costo" }, piano)).toBe("cda");
    const altraVoce = piano.map((c) => (c.id === "cda" ? { ...c, voce_cee: "B.14" } : c));
    expect(contoPaghe({ key: "compensi", natura: "costo" }, altraVoce)).toBe("");
  });
});

describe("Righe del catalogo dei costi", () => {
  const base: VoceCatalogo = {
    codice: "30.15",
    descrizione: "Compensi amministratori",
    natura: "costo",
    sezione: "CE",
    voce: "B.7",
    mastro: "30",
    stato: "aggiungibile",
  };
  it("propone riattivazione e codice libero, mai un doppione", () => {
    expect(rigaCatalogo(base)).toMatchObject({ selezionabile: true });
    expect(
      rigaCatalogo({ ...base, stato: "equivalente", codice_conto: "30.120", descrizione_conto: "Compenso" }),
    ).toMatchObject({ selezionabile: false });
    expect(
      rigaCatalogo({ ...base, stato: "disattivato", codice_conto: "30.121", descrizione_conto: "X" }),
    ).toMatchObject({ selezionabile: true, scelta: "riattiva" });
    expect(
      rigaCatalogo({ ...base, stato: "codice_occupato", descrizione_conto: "Altro", codice_libero: "30.100" }),
    ).toMatchObject({ selezionabile: true, scelta: "30.100" });
    expect(rigaCatalogo({ ...base, stato: "codice_occupato", codice_libero: null })).toMatchObject({
      selezionabile: false,
    });
  });
});

describe("Un solo motore", () => {
  it("le due funzioni di prima passano dal motore del catalogo", () => {
    const corpo = (nome: string) => sql.split(`create or replace function public.${nome}(`)[1].split("$$;")[0];
    expect(corpo("contabilita_integra_costi")).toContain("public.contabilita_conti_da_catalogo(");
    expect(corpo("paghe_crea_conti_standard")).toContain("public.contabilita_conti_da_catalogo(");
    expect(corpo("paghe_crea_conti_standard")).not.toMatch(/values\s*\(/i);
  });
});
