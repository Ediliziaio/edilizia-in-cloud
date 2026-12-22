import { describe, expect, it } from "vitest";
import { DATI_CONSIGLIATI, datiMancanti } from "@/lib/personale/datiMancanti";
import { mansioneDiversaDalCatalogo } from "@/lib/personale/schedaPersona";

const chiavi = (p: Parameters<typeof datiMancanti>[0], r: readonly string[] = DATI_CONSIGLIATI) => datiMancanti(p, r).map((d) => d.chiave);

describe("dati mancanti della scheda persona", () => {
  it("una scheda vuota manca di tutti i consigliati, gli spazi non contano come dato", () => {
    expect(chiavi({ attivo: true, iban: "  " })).toEqual(DATI_CONSIGLIATI);
  });
  it("vale anche il telefono privato", () => {
    expect(chiavi({ attivo: true, telefono_privato: "333" })).not.toContain("telefono");
  });
  it("a chi ha partita IVA non si chiedono IBAN dello stipendio e assunzione", () => {
    const m = chiavi({ attivo: true, tipo_contratto: "partita_iva" });
    expect(m).not.toContain("iban");
    expect(m).not.toContain("data_assunzione");
    expect(m).toContain("codice_fiscale");
  });
  it("chi ha cessato non è da completare", () => expect(chiavi({ attivo: false })).toEqual([]));
  it("decide l'azienda, anche niente", () => {
    expect(chiavi({ attivo: true }, ["sede"])).toEqual(["sede"]);
    expect(chiavi({ attivo: true }, [])).toEqual([]);
  });
});

it("mansione e catalogo: maiuscole e vuoti non sono una differenza", () => {
  expect(mansioneDiversaDalCatalogo("Amministrativo", "Amministratore Delegato")).toBe(true);
  expect(mansioneDiversaDalCatalogo("Posatore", " posatore ")).toBe(false);
  expect(mansioneDiversaDalCatalogo(undefined, "Posatore")).toBe(false);
});
