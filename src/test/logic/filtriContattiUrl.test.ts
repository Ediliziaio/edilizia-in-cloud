/**
 * I filtri del pannello dei Contatti vanno e tornano dall'indirizzo (01/12/2026).
 */
import { describe, expect, it } from "vitest";
import { leggiFiltriContatti, scriviFiltriContatti } from "@/lib/marketing/filtriContattiUrl";
import { EMPTY_CONTACT_FILTERS } from "@/components/marketing/ContactFiltersSheet";
import type { ContactFilters } from "@/components/marketing/ContactFiltersSheet";

const filtri = (...gruppi: Array<Array<[string, string, string]>>): ContactFilters => ({
  groups: gruppi.map((regole, i) => ({
    id: `g${i}`,
    rules: regole.map(([field, operator, value], j) => ({
      id: `r${i}${j}`, field, operator: operator as never, value,
    })),
  })),
});

describe("i filtri dei contatti nell'indirizzo", () => {
  it("niente filtri, niente parametro", () => {
    expect(scriviFiltriContatti(EMPTY_CONTACT_FILTERS)).toBe("");
    expect(leggiFiltriContatti("")).toEqual(EMPTY_CONTACT_FILTERS);
  });

  it("vanno e tornano identici, valori con virgole e due punti compresi", () => {
    const partenza = filtri(
      [["city", "equals", "Reggio Emilia, RE"], ["created_at", "after", "2026-11-30"]],
      [["tags", "contains", "cliente: top"]],
    );
    const tornati = leggiFiltriContatti(scriviFiltriContatti(partenza));
    expect(tornati.groups.map((g) => g.rules.map((r) => [r.field, r.operator, r.value])))
      .toEqual(partenza.groups.map((g) => g.rules.map((r) => [r.field, r.operator, r.value])));
  });

  it("le regole a metà non si scrivono: un campo senza operatore non filtra niente", () => {
    expect(scriviFiltriContatti(filtri([["city", "", "Reggio"]]))).toBe("");
    expect(scriviFiltriContatti(filtri([["", "equals", "Reggio"]]))).toBe("");
  });

  it("un gruppo senza regole sparisce, non resta un gruppo vuoto nell'indirizzo", () => {
    const scritto = scriviFiltriContatti(filtri([], [["city", "equals", "Parma"]]));
    expect(leggiFiltriContatti(scritto).groups).toHaveLength(1);
  });

  it("un valore vuoto resta: «senza email» è un filtro vero", () => {
    const tornati = leggiFiltriContatti(scriviFiltriContatti(filtri([["email", "is_empty", ""]])));
    expect(tornati.groups[0].rules[0]).toMatchObject({ field: "email", operator: "is_empty", value: "" });
  });

  it("un indirizzo storto non fa esplodere la pagina: si legge il leggibile", () => {
    expect(leggiFiltriContatti("{{{non è json")).toEqual(EMPTY_CONTACT_FILTERS);
    expect(leggiFiltriContatti('"una stringa"')).toEqual(EMPTY_CONTACT_FILTERS);
    expect(leggiFiltriContatti('[{"c":"city"}]')).toEqual(EMPTY_CONTACT_FILTERS);
    expect(leggiFiltriContatti('[[{"c":"city","o":"equals","v":{"sql":"drop"}}]]')).toEqual(EMPTY_CONTACT_FILTERS);
    // Fra una regola buona e una storta si tiene la buona.
    const misto = leggiFiltriContatti('[[{"c":"city","o":"equals","v":"Parma"},{"o":"equals"}]]');
    expect(misto.groups[0].rules).toHaveLength(1);
  });

  it("oltre quaranta regole si taglia: un indirizzo lunghissimo non è un filtro", () => {
    const tante = Array.from({ length: 60 }, (): [string, string, string] => ["city", "equals", "Parma"]);
    const tornate = leggiFiltriContatti(scriviFiltriContatti(filtri(tante)));
    expect(tornate.groups.reduce((n, g) => n + g.rules.length, 0)).toBe(40);
  });

  it("ogni riga ha una chiave sua, per React", () => {
    const tornati = leggiFiltriContatti(scriviFiltriContatti(filtri([["city", "equals", "a"], ["email", "contains", "b"]])));
    const chiavi = tornati.groups.flatMap((g) => g.rules.map((r) => r.id));
    expect(new Set(chiavi).size).toBe(chiavi.length);
  });
});
