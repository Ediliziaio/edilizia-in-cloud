import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import arEG from "@/lib/campo/lingua/dizionari/arEG?dizionario";
import arMA from "@/lib/campo/lingua/dizionari/arMA?dizionario";
import de from "@/lib/campo/lingua/dizionari/de?dizionario";
import en from "@/lib/campo/lingua/dizionari/en?dizionario";
import es from "@/lib/campo/lingua/dizionari/es?dizionario";
import esAR from "@/lib/campo/lingua/dizionari/esAR?dizionario";
import esPE from "@/lib/campo/lingua/dizionari/esPE?dizionario";
import fr from "@/lib/campo/lingua/dizionari/fr?dizionario";
import ro from "@/lib/campo/lingua/dizionari/ro?dizionario";
import sq from "@/lib/campo/lingua/dizionari/sq?dizionario";
const lingue = { arEG, arMA, de, en, es, esAR, esPE, fr, ro, sq };
const sorgente = readFileSync("src/components/fatturazione/VerificaCollisioniFatture.tsx", "utf8");
const frasi = [...sorgente.matchAll(/\bt\("([^"\n]+)"/g)].map((m) => m[1]);
frasi.push("I dati sono in aggiornamento. Attendi qualche istante e riprova.");
const parametri = (s: string) => [...s.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]).sort();
describe("Traduzioni della verifica fatture", () => {
 it.each(Object.entries(lingue))("%s copre i testi e conserva i parametri", (_lingua, dizionario) => {
  expect(frasi.length).toBeGreaterThan(20);
  for (const frase of frasi) {
   const tradotta = dizionario[frase];
   expect(tradotta, frase).toBeTruthy();
   expect(parametri(tradotta), frase).toEqual(parametri(frase));
  }
 });
});
