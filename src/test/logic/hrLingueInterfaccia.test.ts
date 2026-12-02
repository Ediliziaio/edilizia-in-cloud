import { describe, expect, it } from "vitest";
import frasi from "../fixtures/hrFrasiInterfaccia.json";
import ro from "@/lib/campo/lingua/dizionari/ro?dizionario";
import sq from "@/lib/campo/lingua/dizionari/sq?dizionario";
import arMA from "@/lib/campo/lingua/dizionari/arMA?dizionario";
import arEG from "@/lib/campo/lingua/dizionari/arEG?dizionario";
import de from "@/lib/campo/lingua/dizionari/de?dizionario";
import fr from "@/lib/campo/lingua/dizionari/fr?dizionario";
import en from "@/lib/campo/lingua/dizionari/en?dizionario";
import es from "@/lib/campo/lingua/dizionari/es?dizionario";
import esAR from "@/lib/campo/lingua/dizionari/esAR?dizionario";
import esPE from "@/lib/campo/lingua/dizionari/esPE?dizionario";

const parametri = (testo: string) => [...testo.matchAll(/\{[^{}]+\}/g)].map(m => m[0]).sort();
describe("Frasi del registro, presenze e documenti HR", () => {
  for (const [lingua, dizionario] of Object.entries({ ro, sq, arMA, arEG, de, fr, en, es, esAR, esPE })) {
    it(`${lingua}: testi disponibili e variabili conservate`, () => {
      for (const frase of frasi) {
        const testo = dizionario[frase];
        expect(typeof testo, `${lingua}: ${frase}`).toBe("string");
        expect(testo.trim(), `${lingua}: ${frase}`).not.toBe("");
        expect(parametri(testo), `${lingua}: ${frase}`).toEqual(parametri(frase));
      }
    });
  }
});
