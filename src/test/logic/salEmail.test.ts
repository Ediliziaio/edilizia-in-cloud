/**
 * L'email col link di approvazione del SAL: stessa logica di quella degli ordini d'acquisto.
 * Il link e il pulsante ci sono sempre; i numeri solo se esistono; il testo libero è escapato.
 */
import { describe, expect, it } from "vitest";
import { buildSalEmailBody, buildSalEmailSubject } from "@/lib/orders/salEmail";

const LINK = "https://app.esempio.it/firma-sal/abc";

describe("email del link di firma del SAL", () => {
  it("oggetto con numero, commessa e impresa", () => {
    expect(buildSalEmailSubject({ numeroSal: 4, commessa: "C-1 — Facciata", aziendaNome: "Impresa Prova" })).toBe("SAL n. 4 da firmare — C-1 — Facciata | Impresa Prova");
    expect(buildSalEmailSubject({ numeroSal: 1 })).toBe("SAL n. 1 da firmare");
  });

  it("il corpo ha il pulsante, il link in chiaro e il riepilogo degli importi", () => {
    const html = buildSalEmailBody({
      numeroSal: 3, link: LINK, committenteNome: "Comune di Prova", aziendaNome: "Impresa Prova", commessa: "C-1 — Facciata",
      periodo: "dal 01/12/2026 al 07/12/2026", aTuttoIlSal: 910000, lavoriDelSal: 288840, ritenuta: 1444.2, ritenutaPct: 0.5, anticipazione: 56768, netto: 230627.8,
    });
    expect(html).toContain("Gentile <strong>Comune di Prova</strong>");
    expect(html).toContain(`<a href="${LINK}"`);
    expect(html).toContain("Leggi e firma il SAL n. 3");
    expect(html).toContain("Il link vale 14 giorni");
    expect(html).toContain("230.627,80");
    expect(html).toContain("Ritenuta di garanzia 0,5%");
    expect(html).toContain("Recupero dell&#39;anticipazione".replace("&#39;", "'"));
    expect(html.trim().endsWith("Impresa Prova</p>")).toBe(true);
  });

  it("senza numeri niente riquadro, ma il link c'è sempre", () => {
    const html = buildSalEmailBody({ numeroSal: 2, link: LINK });
    expect(html).not.toContain("<table");
    expect(html).toContain("Buongiorno,");
    expect(html).toContain(`href="${LINK}"`);
  });

  it("nomi e descrizioni sono testo libero: diventano HTML innocuo", () => {
    const html = buildSalEmailBody({ numeroSal: 1, link: LINK, committenteNome: "<script>x</script>", commessa: "A & B" });
    expect(html).not.toContain("<script>");
    expect(html).toContain("A &amp; B");
  });
});
