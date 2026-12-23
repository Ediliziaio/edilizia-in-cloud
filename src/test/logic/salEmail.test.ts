/**
 * L'email col link di approvazione del SAL: stessa logica di quella degli ordini d'acquisto.
 * Il link e il pulsante ci sono sempre; i numeri solo se esistono; il testo libero è escapato.
 */
import { describe, expect, it } from "vitest";
import { buildSalEmailBody, buildSalEmailSubject, riepilogoSalPerFirma } from "@/lib/orders/salEmail";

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

describe("i numeri del SAL di commessa mandati a chi firma (23/12/2026)", () => {
  // SAL 1: 28.480 di lavori, netto 18.944,61. SAL 2: 44.600 a tutto oggi, cioè 16.120 nuovi, netto 10.722,86.
  const prima = { lavori_contrattuali: 28480, varianti: 0, ritenuta_pct: 5, ritenuta: 1424, recupero_anticipazione: 8111.39, altre_detrazioni: 0, acconti_precedenti: 0, rinviato: 0, netto: 18944.61 };
  const questo = { lavori_contrattuali: 41400, varianti: 3200, ritenuta_pct: 5, ritenuta: 2230, recupero_anticipazione: 12702.53, altre_detrazioni: 0, acconti_precedenti: 18944.61, rinviato: 0, netto: 10722.86 };
  const conta = (r: ReturnType<typeof riepilogoSalPerFirma>) => Math.round(((r.lavoriDelSal ?? 0) - (r.ritenuta ?? 0) - (r.anticipazione ?? 0) - (r.altreDetrazioni ?? 0)) * 100) / 100;

  it("lavori, ritenuta e recupero sono di questo SAL, e il conto arriva al netto", () => {
    const r = riepilogoSalPerFirma({ totale: 44600, precedente: 28480, certificato: questo, certificatoPrima: prima, haPrima: true });
    expect(r).toEqual({ aTuttoIlSal: 44600, lavoriDelSal: 16120, ritenuta: 806, ritenutaPct: 5, anticipazione: 4591.14, altreDetrazioni: 0, netto: 10722.86 });
    const html = buildSalEmailBody({ numeroSal: 2, link: LINK, ...r }).replace(/\u00a0/g, " ");
    expect(html).toMatch(/Avanzamento a tutto il presente SAL<\/td><td[^>]*>44\.600,00/);
    expect(html).toMatch(/Lavori del SAL n\. 2<\/td><td[^>]*>16\.120,00/);
    expect(html).toMatch(/Ritenuta di garanzia 5%<\/td><td[^>]*>− 806,00/);
    expect(html).not.toContain("Altre detrazioni e conguagli");
  });

  it("quello che non è ritenuta né recupero si dice, in più o in meno: il netto torna sempre", () => {
    const casi = [
      // Il SAL prima non ha certificato: tutta la differenza è un conguaglio.
      { totale: 44600, precedente: 28480, certificato: questo, certificatoPrima: null, haPrima: true },
      // Netto arrotondato: 22,86 passano al SAL dopo.
      { totale: 44600, precedente: 28480, certificato: { ...questo, rinviato: 22.86, netto: 10700 }, certificatoPrima: prima, haPrima: true },
      // Una detrazione del SAL prima restituita adesso: il netto supera i lavori meno le trattenute.
      { totale: 44600, precedente: 28480, certificato: { ...questo, acconti_precedenti: 18444.61, netto: 11222.86 }, certificatoPrima: { ...prima, altre_detrazioni: 500, netto: 18444.61 }, haPrima: true },
      // Il primo SAL.
      { totale: 28480, precedente: 0, certificato: prima, certificatoPrima: null, haPrima: false },
    ];
    for (const c of casi) expect(conta(riepilogoSalPerFirma(c))).toBe(c.certificato.netto);
    expect(riepilogoSalPerFirma(casi[1]).altreDetrazioni).toBe(22.86);
    expect(riepilogoSalPerFirma(casi[2]).altreDetrazioni).toBe(-500);
    expect(buildSalEmailBody({ numeroSal: 2, link: LINK, ...riepilogoSalPerFirma(casi[2]) }).replace(/\u00a0/g, " ")).toMatch(/Altre detrazioni e conguagli<\/td><td[^>]*>\+ 500,00/);
  });

  it("senza certificato restano i lavori: niente ritenuta né netto inventati", () => {
    expect(riepilogoSalPerFirma({ totale: 44600, precedente: 28480, certificato: null, certificatoPrima: prima, haPrima: true })).toEqual({ aTuttoIlSal: 44600, lavoriDelSal: 16120 });
  });
});
