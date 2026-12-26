/** Lotto 4, A16: chi legge un elenco capisce se il margine è sul contratto intero o sul lavoro fatto. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { maturatoMenoCosti, TITOLO_CONTRATTO_MENO_COSTI } from "@/lib/orders/baseMargine";
import { CATALOGO_RIQUADRI } from "@/lib/orders/riepilogoCommesse";
import en from "@/lib/campo/lingua/dizionari/en?dizionario";
import fr from "@/lib/campo/lingua/dizionari/fr?dizionario";
import es from "@/lib/campo/lingua/dizionari/es?dizionario";
import de from "@/lib/campo/lingua/dizionari/de?dizionario";
import ro from "@/lib/campo/lingua/dizionari/ro?dizionario";
import sq from "@/lib/campo/lingua/dizionari/sq?dizionario";
import arEG from "@/lib/campo/lingua/dizionari/arEG?dizionario";
import arMA from "@/lib/campo/lingua/dizionari/arMA?dizionario";

const LINGUE_UFFICIO: Record<string, Record<string, string>> = { en, fr, es, de, ro, sq, arEG, arMA };
const NUOVE_FRASI: string[] = [
  "Contratto − costi",
  "Contratto − costi €",
  "Contratto − costi %",
  "Contratto − costi ora",
  "Contratto − costi registrati",
  "Contratto − costi, cantieri avviati",
  "Contratto − costi {periodo}",
  "Contratto − costi: {avgPerc}%",
  "Contratto − costi: {margin}",
  "Contratto (imponibile) meno i costi registrati finora. A lavori in corso non è il guadagno: mancano i costi ancora da sostenere.",
  "Contratto meno costi registrati finora, sulle commesse con contratto e costi.",
  "{percentuale} su {conCosti} valutabili · {senzaCosti} escluse",
  "maturato − costi {importo}",
  "Stima: contratto × avanzamento ({n}%) meno i costi registrati. Con i SAL vale la scheda della commessa.",
  "{n} senza contratto",
  "Fatture e costi diretti",
];
/** File e le etichette ambigue di prima. */
const ELENCHI: [string, string[]][] = [
  ["src/components/orders/OrdersTable.tsx", ['label={t("Margine")}']],
  ["src/pages/azienda/OrdersList.tsx", ['etichetta: "Margine"', 'label: "Margine Diretto']],
  ["src/components/orders/OrdersMarginSummary.tsx", ['t("Margine medio")']],
  ["src/pages/azienda/MarginalitaCantieri.tsx", ['t("Margine diretto")', 't("Margine diretto €")', 't("Margine diretto %")', '"Margine diretto",']],
  ["src/components/marginalita/MargineVociDetail.tsx", ['{t("Margine diretto")}']],
  ["src/components/cruscotto/MarginalitaWidget.tsx", ['t("Margine diretto")', "Margine sul totale"]],
  ["src/components/cruscotto/DrilldownDrawer.tsx", ['"Margine: {margin}"']],
  ["src/pages/azienda/ComeStiamoAndando.tsx", ['t("Margine cantieri avviati")']],
  ["src/components/sedi/SedeMargineCard.tsx", ['t("Margine €")']],
  ["src/components/controllo-gestione/tabs/TabCommesse.tsx", ["Margine diretto ora"]],
];

const leggi = (f: string) => readFileSync(resolve(f), "utf8");

describe("maturato meno costi", () => {
  it("a metà lavori un cantiere che sembra guadagnare può essere in perdita", () => {
    // Contratto meno costi: +40.000. Sul lavoro fatto: 50.000 − 60.000.
    expect(maturatoMenoCosti({ contratto: 100000, costi: 60000, avanzamentoPct: 50 })).toBe(-10000);
  });
  it("non si inventa senza avanzamento, a lavori fermi, finiti o con dati vuoti", () => {
    for (const avanzamentoPct of [null, undefined, 0, 100, NaN]) expect(maturatoMenoCosti({ contratto: 1000, costi: 10, avanzamentoPct })).toBeNull();
    expect(maturatoMenoCosti({ contratto: 0, costi: 10, avanzamentoPct: 50 })).toBeNull();
    expect(maturatoMenoCosti({ contratto: 1000, costi: 0, avanzamentoPct: 50 })).toBeNull();
  });
});

describe("la base del margine è scritta in ogni elenco e riepilogo", () => {
  it.each(ELENCHI)("%s", (file, vecchie) => {
    const testo = leggi(file);
    expect(testo).toContain("Contratto − costi");
    for (const v of vecchie) expect(testo).not.toContain(v);
  });
  it("riquadro dell'elenco e metrica della dashboard dicono la base", () => {
    expect(CATALOGO_RIQUADRI.find((r) => r.id === "margine")?.spiegazione).toMatch(/^Contratto meno costi registrati finora/);
    expect(leggi("src/components/orders/OrdinePDF.tsx")).toContain(">Contratto meno costi registrati</Text>");
    expect(leggi("src/lib/dashboardBuilder/metricRegistry.ts")).toContain("contratto e lavori extra meno i costi registrati finora");
  });
  it("le frasi nuove esistono in tutte le lingue, coi loro parametri", () => {
    expect(NUOVE_FRASI).toContain(TITOLO_CONTRATTO_MENO_COSTI);
    for (const [lingua, d] of Object.entries(LINGUE_UFFICIO)) for (const frase of NUOVE_FRASI) {
      expect(d[frase], `${lingua}: ${frase}`).toBeTruthy();
      expect((d[frase].match(/\{\w+\}/g) ?? []).sort(), `${lingua}: ${frase}`).toEqual((frase.match(/\{\w+\}/g) ?? []).sort());
    }
  });
});
