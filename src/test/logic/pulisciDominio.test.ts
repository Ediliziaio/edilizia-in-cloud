import { describe, expect, it } from "vitest";
import { dominioValido, pulisciDominio } from "@/lib/email/pulisciDominio";

describe("pulisciDominio", () => {
  it.each([
    ["azienda.it", "azienda.it"],
    ["  WWW.Azienda.IT ", "azienda.it"],
    ["https://www.azienda.it/contatti?x=1#y", "azienda.it"],
    ["http://azienda.it:8080/", "azienda.it"],
    ["info@azienda.it", "azienda.it"],
    ["mailto:info@azienda.it", "azienda.it"],
    ["Mario <info@azienda.it>", "azienda.it"],
    ["azienda.it,", "azienda.it"],
    ["azienda.it.", "azienda.it"],
    ["mail.azienda.it", "mail.azienda.it"],
    // «www.it» è un dominio vero: il www resta.
    ["www.it", "www.it"],
  ])("%s → %s", (scritto, atteso) => {
    expect(pulisciDominio(scritto)).toBe(atteso);
    expect(dominioValido(atteso)).toBe(true);
  });

  it("quello che non è un dominio resta non valido", () => {
    for (const x of ["", "azienda", "mia azienda.it", "-azienda.it", "https://", "www."]) {
      expect(dominioValido(pulisciDominio(x)), x).toBe(false);
    }
  });
});
