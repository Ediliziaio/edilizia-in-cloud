import { describe, expect, it } from "vitest";
import { adessoPerIlPrompt, formatoWhatsApp, prossimiGiorniPerIlPrompt } from "../../../supabase/functions/_shared/formatoWhatsApp";

describe("testo del bot scritto per WhatsApp", () => {
  it("il grassetto del web diventa quello di WhatsApp (caso vero del 27/09)", () => {
    expect(formatoWhatsApp("**📋 LAVORI**\n• **5 cantieri** in corso\n• Valore: **€ 101.500** circa")).toBe(
      "*📋 LAVORI*\n• *5 cantieri* in corso\n• Valore: *€ 101.500* circa",
    );
  });
  it("i titoli con # diventano una riga in grassetto", () => {
    expect(formatoWhatsApp("## Incassi\ntesto")).toBe("*Incassi*\ntesto");
    expect(formatoWhatsApp("# **Merce in arrivo**")).toBe("*Merce in arrivo*");
  });
  it("i link si scrivono per intero", () => {
    expect(formatoWhatsApp("Apri [la commessa](https://app.ediliziaincloud.com/azienda/commesse/1)")).toBe(
      "Apri la commessa: https://app.ediliziaincloud.com/azienda/commesse/1",
    );
  });
  it("asterischi doppi spaiati e righe vuote in eccesso spariscono", () => {
    expect(formatoWhatsApp("Totale **€ 3.000\n\n\n\nfine  ")).toBe("Totale € 3.000\n\nfine");
  });
  it("i link non restano in grassetto: l'asterisco finale romperebbe il link", () => {
    const url = "https://app.ediliziaincloud.com/azienda/ordini/abc?tab=cantiere";
    expect(formatoWhatsApp(`Cantiere: *${url}*`)).toBe(`Cantiere: ${url}`);
    expect(formatoWhatsApp(`Cantiere: **${url}**.`)).toBe(`Cantiere: ${url}.`);
    expect(formatoWhatsApp(`_${url}_`)).toBe(url);
    expect(formatoWhatsApp(`*Apri il cantiere: ${url}*`)).toBe(`*Apri il cantiere:* ${url}`);
    expect(formatoWhatsApp(`[*Cantiere*](${url})`)).toBe(`*Cantiere*: ${url}`);
    expect(formatoWhatsApp(`Vedi ${url} e *fatto*`)).toBe(`Vedi ${url} e *fatto*`);
  });
  it("il testo già giusto per WhatsApp resta uguale", () => {
    const giusto = "*Fatto* — rapportino di _oggi_ registrato.";
    expect(formatoWhatsApp(giusto)).toBe(giusto);
  });
});

describe("data e ora da dare al bot", () => {
  it("è in italiano e in ora italiana", () => {
    // 09:08 UTC = 11:08 in Italia (ora legale)
    expect(adessoPerIlPrompt(new Date("2026-09-27T09:08:00Z"))).toBe("OGGI: domenica 27 settembre 2026, ore 11:08 (ora italiana).");
  });
});

describe("calendario dei prossimi giorni (07/12/2026: «entro venerdì» era diventato sabato 12)", () => {
  const cal = prossimiGiorniPerIlPrompt(new Date("2026-12-07T11:14:00Z"));
  it("lunedì 7/12: venerdì è l'11, il 12 è sabato", () => {
    expect(cal).toMatch(/oggi lun 7\/12 = 2026-12-07/);
    expect(cal).toMatch(/domani mar 8\/12 = 2026-12-08/);
    expect(cal).toMatch(/ven 11\/12 = 2026-12-11/);
    expect(cal).toMatch(/sab 12\/12 = 2026-12-12/);
  });
  it("vale l'ora italiana anche a mezzanotte passata (23:30 UTC = domani in Italia)", () => {
    expect(prossimiGiorniPerIlPrompt(new Date("2026-12-07T23:30:00Z"))).toMatch(/oggi mar 8\/12 = 2026-12-08/);
  });
  it("copre due settimane, cambio d'anno compreso", () => {
    expect(prossimiGiorniPerIlPrompt(new Date("2026-12-28T09:00:00Z"))).toMatch(/ven 1\/1 = 2027-01-01/);
  });
});

describe("calendario col cambio d'ora", () => {
  it("la notte del 25/10/2026 (ora solare) non salta né ripete giorni", () => {
    const cal = prossimiGiorniPerIlPrompt(new Date("2026-10-24T22:30:00Z")); // 00:30 del 25 in Italia
    expect(cal).toMatch(/oggi dom 25\/10 = 2026-10-25; domani lun 26\/10 = 2026-10-26/);
  });
});

describe("tabelle Markdown (piano del cantiere, 07/12/2026)", () => {
  it("ogni riga diventa un punto leggibile, niente barre", () => {
    const t = formatoWhatsApp("*Piano ORD-2026-001*:\n\n| Fase | Dal | Al | Ore | Chi |\n|------|-----|----|----|-----|\n| Massetti | 7/12 | 7/12 | 2,3 | Marco Verdi ✓ |\n| Pavimenti | 9/12 | 11/12 | 5,7 | Marco Verdi ✓ |\n\nApplico il piano?");
    expect(t).toBe("*Piano ORD-2026-001*:\n\n• Massetti — Dal: 7/12 · Al: 7/12 · Ore: 2,3 · Chi: Marco Verdi ✓\n• Pavimenti — Dal: 9/12 · Al: 11/12 · Ore: 5,7 · Chi: Marco Verdi ✓\n\nApplico il piano?");
    expect(t).not.toMatch(/\|/);
  });
  it("una barra in una frase normale resta com'è", () => {
    expect(formatoWhatsApp("Scegli A | B")).toBe("Scegli A | B");
  });
});
