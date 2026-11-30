import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  MESSAGGIO_DI_SERIE,
  OGGETTO_DI_SERIE,
  SEGNAPOSTO_EMAIL,
  componiTestoEmail,
} from "@/lib/fatturazione/emailDocumentoTesto";

/**
 * L'oggetto e il messaggio dell'email del documento vivono in due copie: quella del
 * browser (Impostazioni → Fatturazione e la finestra d'invio) e quella delle edge, che
 * compone l'email vera. Se le due si allontanano, l'azienda vede in anteprima un testo
 * e il cliente ne riceve un altro: qui si pretende che restino identiche.
 */
const edge = readFileSync("supabase/functions/_shared/emailDocumentoTesto.ts", "utf8");

const costante = (sorgente: string, nome: string): string => {
  const inizio = sorgente.indexOf(`export const ${nome} =`);
  if (inizio === -1) throw new Error(`${nome} non trovata`);
  const fine = sorgente.indexOf(";", inizio);
  return sorgente.slice(inizio, fine).replace(/\s+/g, " ").trim();
};

const browser = readFileSync("src/lib/fatturazione/emailDocumentoTesto.ts", "utf8");

describe("i due testi di serie dell'email", () => {
  it("sono scritti uguali nelle due copie", () => {
    expect(costante(edge, "OGGETTO_DI_SERIE")).toBe(costante(browser, "OGGETTO_DI_SERIE"));
    expect(costante(edge, "MESSAGGIO_DI_SERIE")).toBe(costante(browser, "MESSAGGIO_DI_SERIE"));
  });

  it("hanno gli stessi segnaposto", () => {
    expect(costante(edge, "SEGNAPOSTO_EMAIL")).toBe(costante(browser, "SEGNAPOSTO_EMAIL"));
  });
});

const esempio = {
  documento: "Fattura",
  numero: "1/128",
  data: "30/11/2026",
  scadenza: "31/12/2026",
  totale: "6.193,45 €",
  cliente: "Marco Gatti",
  azienda: "Impresa Vulcano S.r.l.",
};

describe("i segnaposto", () => {
  it("si sostituiscono tutti, anche quello della frase («la fattura»)", () => {
    const testo = componiTestoEmail(MESSAGGIO_DI_SERIE, esempio);
    expect(testo).toContain("la fattura N° 1/128");
    expect(testo).toContain("6.193,45 €");
    expect(testo).not.toMatch(/\{[a-z_]+\}/);
  });

  it("l'oggetto porta documento, numero e azienda", () => {
    expect(componiTestoEmail(OGGETTO_DI_SERIE, esempio)).toBe("Fattura N° 1/128 — Impresa Vulcano S.r.l.");
  });

  it("quelli che non si riconoscono restano scritti, invece di sparire di nascosto", () => {
    expect(componiTestoEmail("Ciao {pippo}, ecco {numero}", esempio)).toBe("Ciao {pippo}, ecco 1/128");
  });

  it("una scadenza che non c'è non lascia la frase monca", () => {
    const testo = componiTestoEmail("Pagamento con scadenza {scadenza}.", { ...esempio, scadenza: "" });
    expect(testo).toBe("Pagamento.");
  });

  it("l'elenco mostrato in Impostazioni copre i segnaposto dei testi di serie", () => {
    const usati = new Set([...`${OGGETTO_DI_SERIE} ${MESSAGGIO_DI_SERIE}`.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]));
    usati.delete("documento_minuscolo"); // variante interna, non si mostra
    for (const chiave of usati) {
      expect(SEGNAPOSTO_EMAIL.map((s) => s.chiave)).toContain(`{${chiave}}`);
    }
  });
});
