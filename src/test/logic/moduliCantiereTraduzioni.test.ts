/**
 * Le etichette dei campi propri nelle lingue del cantiere (lotto 3 del piano 08/12/2026).
 *
 * Tre cose devono restare vere:
 *  1. senza traduzione si legge l'italiano — nessuna azienda cambia comportamento;
 *  2. un documento già scritto non cambia etichetta: la traduzione si applica al testo, e solo a quel testo;
 *  3. il modello con le traduzioni sta dentro i 65536 byte della colonna, e quando non ci sta lo dice.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  MAX_BYTE_SCHEMA, SCHEMA_COME_OGGI, applicaTraduzioni, campoInLingua, codiceLinguaValido, inLingua, leggiSchema,
  leggiTraduzioni, pesoSchema, testiDaTradurre, traduzioniPerTesto, validaSchema,
  type CampoModulo, type ModuloSchema,
} from "../../../supabase/functions/_shared/moduliCantiere";
import { LINGUE } from "@/lib/campo/lingua/lingue";

const campo = (p: Partial<CampoModulo> = {}): CampoModulo => ({
  chiave: "misure", etichetta: "Misure da ricontrollare", tipo: "text", obbligatorio: false,
  chi: "tutti", ditte: "tutti", quando: "sempre", livello: "rapportino", stampa: "interno", ...p,
});
const schema = (campi: CampoModulo[], resto: Partial<ModuloSchema> = {}): ModuloSchema => ({ ...SCHEMA_COME_OGGI, campi, ...resto });

describe("le lingue ammesse sono quelle dell'app operai", () => {
  it("ogni lingua dei dizionari è un codice valido, l'italiano no (è la chiave, non una traduzione)", () => {
    for (const l of LINGUE) expect(codiceLinguaValido(l.codice)).toBe(l.codice !== "it");
  });
  it("un codice inventato non entra nello schema", () => {
    expect(leggiTraduzioni({ ro: "Măsuri", klingon: "x", it: "Misure", de: 7 })).toEqual({ ro: "Măsuri" });
  });
  it("la edge function traduce esattamente quelle lingue, senza l'italiano", () => {
    const s = readFileSync("supabase/functions/_shared/moduliTraduzioniAI.ts", "utf8");
    const dentro = [...s.matchAll(/^\s*"([a-z]{2}(?:-[A-Z]{2})?)":/gm)].map(m => m[1]);
    expect(dentro.sort()).toEqual(LINGUE.filter(l => l.codice !== "it").map(l => l.codice).sort());
  });
});

describe("inLingua", () => {
  const t = { ro: "Măsuri de verificat", es: "Medidas a revisar" };
  it("senza traduzione, senza lingua o in italiano torna l'italiano", () => {
    expect(inLingua("Misure", undefined, "ro")).toBe("Misure");
    expect(inLingua("Misure", t, "it")).toBe("Misure");
    expect(inLingua("Misure", t, undefined)).toBe("Misure");
    expect(inLingua("Misure", t, "de")).toBe("Misure");
  });
  it("traduce la lingua che c'è, e la variante prende la radice", () => {
    expect(inLingua("Misure", t, "ro")).toBe("Măsuri de verificat");
    expect(inLingua("Misure", t, "es-AR")).toBe("Medidas a revisar");
  });
});

describe("campoInLingua", () => {
  const c = campo({
    tipo: "select", opzioni: ["Sì", "No"], aiuto: "Solo se il cliente c'era",
    etichette: { ro: "Măsuri de verificat" }, aiuti: { ro: "Doar dacă era clientul" },
    opzioni_lingue: { "Sì": { ro: "Da" } },
  });
  it("etichetta, aiuto e opzioni passano alla lingua; quello che manca resta italiano", () => {
    const l = campoInLingua(c, "ro");
    expect(l.etichetta).toBe("Măsuri de verificat");
    expect(l.aiuto).toBe("Doar dacă era clientul");
    expect(l.opzioni).toEqual(["Da", "No"]);
  });
  it("in italiano il campo è quello di prima, intatto", () => expect(campoInLingua(c, "it")).toBe(c));
});

describe("un documento già scritto non cambia etichetta", () => {
  it("la traduzione vale per il testo salvato, non per il campo: rinominato il campo, resta l'italiano di allora", () => {
    const s = schema([campo({ etichetta: "Misure definitive", etichette: { ro: "Măsuri finale" } })]);
    const perTesto = traduzioniPerTesto([s]);
    // Il rapportino di ottobre porta scritto il nome di allora.
    expect(inLingua("Misure da ricontrollare", perTesto["Misure da ricontrollare"], "ro")).toBe("Misure da ricontrollare");
    // Quello scritto col nome di adesso si legge in rumeno.
    expect(inLingua("Misure definitive", perTesto["Misure definitive"], "ro")).toBe("Măsuri finale");
  });
  it("raccoglie anche titolo, voci e opzioni dei modelli", () => {
    const s = schema([campo({ tipo: "select", opzioni: ["Sì"], opzioni_lingue: { "Sì": { ro: "Da" } } })], {
      titolo: "Verbale di collaudo", titoli: { ro: "Proces-verbal" }, voci: ["Pulizia"], voci_lingue: { Pulizia: { ro: "Curățenie" } },
    });
    const m = traduzioniPerTesto([s]);
    expect(m["Verbale di collaudo"].ro).toBe("Proces-verbal");
    expect(m["Pulizia"].ro).toBe("Curățenie");
    expect(m["Sì"].ro).toBe("Da");
  });
});

describe("testiDaTradurre", () => {
  it("prende titolo, voci, etichette, aiuti e opzioni una volta sola, senza gli archiviati", () => {
    const s = schema([
      campo({ chiave: "a", etichetta: "Pulizia", aiuto: "Pulizia" }),
      campo({ chiave: "b", etichetta: "Vecchio", archiviato: true }),
      campo({ chiave: "c", etichetta: "Esito", tipo: "select", opzioni: ["Sì", "No"] }),
    ], { titolo: "Collaudo", voci: ["Pulizia", "Serramenti"] });
    expect(testiDaTradurre(s)).toEqual(["Collaudo", "Pulizia", "Serramenti", "Esito", "Sì", "No"]);
  });
});

describe("applicaTraduzioni", () => {
  const base = schema([campo({ etichette: { ro: "Scritto a mano" } })]);
  it("la proposta dell'AI riempie i vuoti e non tocca quello che è già scritto", () => {
    const dopo = applicaTraduzioni(base, { "Misure da ricontrollare": { ro: "Proposta", sq: "Masat" } });
    expect(dopo.campi[0].etichette).toEqual({ ro: "Scritto a mano", sq: "Masat" });
  });
  it("la correzione a mano sovrascrive, e svuotando si toglie", () => {
    const corretto = applicaTraduzioni(base, { "Misure da ricontrollare": { ro: "Corretto" } }, true);
    expect(corretto.campi[0].etichette).toEqual({ ro: "Corretto" });
    const vuoto = applicaTraduzioni(base, { "Misure da ricontrollare": { ro: "  " } }, true);
    expect(vuoto.campi[0].etichette).toBeUndefined();
    expect(leggiSchema(JSON.parse(JSON.stringify(vuoto))).campi[0].etichette).toBeUndefined();
  });
  it("un testo che non è nel modello non aggiunge niente", () => {
    expect(applicaTraduzioni(base, { Altro: { ro: "x" } }).campi[0].etichette).toEqual({ ro: "Scritto a mano" });
  });
});

describe("il limite della colonna", () => {
  const traduzioni = (n: number) => Object.fromEntries(
    LINGUE.filter(l => l.codice !== "it").map(l => [l.codice, "x".repeat(n)]),
  );
  it("30 campi con etichetta e aiuto tradotti in dieci lingue ci stanno", () => {
    const s = schema(Array.from({ length: 30 }, (_, i) => campo({
      chiave: `c${i}`, etichetta: `Campo numero ${i}`, aiuto: `Aiuto del campo ${i}`,
      etichette: traduzioni(40), aiuti: traduzioni(60),
    })));
    // Misurato l'08/12/2026: circa 48 kB. Le sole etichette, anche da 80 caratteri, stanno sotto i 38 kB.
    expect(pesoSchema(s)).toBeLessThan(MAX_BYTE_SCHEMA);
    expect(validaSchema(s)).toEqual([]);
  });
  it("oltre il limite il salvataggio lo dice, invece di far cadere il CHECK del database", () => {
    // 30 campi a tendina con cinque opzioni tradotte: circa 76 kB, fuori. È il caso che la pagina deve fermare.
    const opzioni = ["Uno", "Due", "Tre", "Quattro", "Cinque"];
    const s = schema(Array.from({ length: 30 }, (_, i) => campo({
      chiave: `c${i}`, etichetta: `Campo numero ${i}`, tipo: "select", opzioni,
      etichette: traduzioni(40), opzioni_lingue: Object.fromEntries(opzioni.map(o => [o, traduzioni(20)])),
    })));
    expect(pesoSchema(s)).toBeGreaterThan(MAX_BYTE_SCHEMA);
    expect(validaSchema(s).join(" ")).toContain("troppo grande");
  });
  it("il tetto sta sotto quello della colonna, con margine", () => {
    const sql = readFileSync("supabase/migrations/20281113100000_moduli_cantiere.sql", "utf8");
    expect(sql).toContain("pg_column_size(schema) <= 65536");
    expect(MAX_BYTE_SCHEMA).toBeLessThan(65536);
  });
});

describe("l'editor", () => {
  const sorgente = readFileSync("src/components/settings/ModuliCantiereConfig.tsx", "utf8");
  it("cambiato il nome italiano del campo, le sue traduzioni si toglono", () => {
    expect(sorgente).toContain("cambia(i, { etichetta: e.target.value, etichette: undefined })");
  });
  it("il pannello delle traduzioni c'è sia per il rapportino sia per il verbale", () => {
    expect(sorgente.match(/<TraduzioniModuloConfig /g)?.length).toBe(2);
  });
});
