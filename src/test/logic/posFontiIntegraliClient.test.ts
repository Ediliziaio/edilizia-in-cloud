import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { haDatiFontiIntegraliPos, richiedeFontiIntegraliPos, supportaFontiIntegraliPos, verificaClientFontiIntegraliPos } from "../../../supabase/functions/_shared/posFontiIntegrali";
import { lavorazioneVuota, normalizzaPos, posVuoto } from "../../../supabase/functions/_shared/posModello";
import { applicaRiusoPos, lavorazioniRiutilizzabili } from "../../../supabase/functions/_shared/posRiuso";
import { controlliApprovazione } from "../../../supabase/functions/_shared/posApprovazione";
const nuovo = { versione_client: 2, versione_fonti_integrali_client: 1 };
const formato = () => ({ ...posVuoto(), lavorazioni: [{ ...lavorazioneVuota("l1"), titolo: "TEST fonte", fonti_scheda: { computo: { id: "c1", titolo: "Computo", voci: [{ id: "v1", titolo: "Sintesi", descrizione_integrale: "TEST descrizione completa", codice: "A", capitolo: "Nord", quantita: 10, unita: "mq" }] } } }] });

describe("compatibilità del client per fonti integrali e accorpamenti POS", () => {
  it("riconosce campi reali prima della normalizzazione, anche senza marker", () => {
    expect(haDatiFontiIntegraliPos(formato())).toBe(true);
    expect(haDatiFontiIntegraliPos({ lavorazioni: [{ fonti_scheda: { accorpamento: null } }] })).toBe(true);
    for (const nome of ["descrizione_integrale", "descrizione_oltre_limite", "caratteri_descrizione"])
      expect(haDatiFontiIntegraliPos({ lavorazioni: [{ fonti_scheda: { computo: { voci: [{ [nome]: null }] } } }] })).toBe(true);
    expect(haDatiFontiIntegraliPos(posVuoto())).toBe(false);
    expect(haDatiFontiIntegraliPos({ lavorazioni: [{ fonti_scheda: "accorpamento" }, null] })).toBe(false);
  });
  it("normalizza e conserva il marker anche dopo rimozioni deliberate di tutte le fonti e schede", () => {
    const p = normalizzaPos(formato()); expect(p.versione_fonti_integrali).toBe(1);
    p.lavorazioni = [];
    expect(normalizzaPos(JSON.parse(JSON.stringify(p))).versione_fonti_integrali).toBe(1);
    expect(richiedeFontiIntegraliPos(p)).toBe(true);
    expect(normalizzaPos(posVuoto()).versione_fonti_integrali).toBeUndefined();
  });
  it("rifiuta un marker sconosciuto invece di eliminarlo", () => {
    for (const versione_fonti_integrali of [0, 2, "1", null])
      expect(() => normalizzaPos({ ...posVuoto(), versione_fonti_integrali })).toThrow(/Versione delle fonti integrali/);
  });
  it("richiede capacità esplicite prima del riuso, lasciando legacy e client aggiornato operativi", () => {
    for (const body of [{}, { versione_client: 2 }, { versione_client: 1, versione_fonti_integrali_client: 1 }, { versione_client: 2, versione_fonti_integrali_client: "1" }])
      expect(() => verificaClientFontiIntegraliPos(formato(), body)).toThrow(/editor aggiornato/);
    expect(supportaFontiIntegraliPos(nuovo)).toBe(true);
    expect(() => verificaClientFontiIntegraliPos(formato(), nuovo)).not.toThrow();
    expect(() => verificaClientFontiIntegraliPos(posVuoto(), {})).not.toThrow();
  });
  it("blocca l’approvazione dal vecchio editor prima dei controlli tecnici senza cambiare il contenuto", () => {
    const contenuto = formato(), originale = JSON.stringify(contenuto);
    expect(() => controlliApprovazione({ status: "bozza", updated_at: "u1", contenuto }, { versione_client: 2, attesa_updated_at: "u1" })).toThrow(/fonti integrali/);
    expect(JSON.stringify(contenuto)).toBe(originale);
    expect(() => controlliApprovazione({ status: "bozza", updated_at: "u1", contenuto }, { ...nuovo, attesa_updated_at: "u1" })).not.toThrow();
  });
  it("nel riuso autorizzato mantiene l’allowlist che rimuove fonti e contesto del vecchio cantiere", () => {
    const sorgente = normalizzaPos(formato()); verificaClientFontiIntegraliPos(sorgente, nuovo);
    const modello = lavorazioniRiutilizzabili(sorgente), bozza = applicaRiusoPos(posVuoto(), sorgente);
    expect(modello[0].fonti_scheda?.computo).toBeUndefined(); expect(modello[0].fonti_scheda?.accorpamento).toBeUndefined();
    expect(bozza.lavorazioni[0].verificata).toBe(false); expect(bozza.lavorazioni[0].fase_id).toBeUndefined();
  });
  it("collega le guardie ai percorsi server di creazione, modello ed emissione e al salvataggio del nuovo client", () => {
    const backend = readFileSync("supabase/functions/genera-pos/index.ts", "utf8");
    expect(backend).toContain("verificaClientFontiIntegraliPos(sorgente.contenuto, body)");
    expect(backend).toContain("verificaClientFontiIntegraliPos(modello.contenuto, body)");
    expect(backend).toContain("verificaClientFontiIntegraliPos(a.snapshot?.contenuto ?? a.snapshot, body)");
    const browser = readFileSync("supabase/functions/_shared/posAzioniBrowser.ts", "utf8");
    expect(browser).toContain("verificaClientFontiIntegraliPos(sorgente.dati.contenuto, body)");
    expect(browser).toContain("verificaClientFontiIntegraliPos(s.dati.contenuto, body)");
    const client = readFileSync("src/hooks/usePos.ts", "utf8");
    expect(client).toContain("versione_fonti_integrali_client: 1");
    expect(client).toContain("riga.contenuto = { ...c, versione_fonti_integrali: 1 }");
  });
});
