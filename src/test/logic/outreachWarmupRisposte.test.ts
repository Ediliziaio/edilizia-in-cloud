import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  attesaPerScrivere, ordineRisposte, STACCO_MINIMO_MS, type WarmupPair,
} from "../../../supabase/functions/_shared/outreach-warmup";

/**
 * Le risposte del warm-up. Fino al 17/12/2026 una casella che aveva già scritto
 * nel giro non rispondeva: in un giro scrivono ~70 caselle su 87, e delle
 * risposte previste (40% delle email) ne partiva il 6%. Ora rispondono un minuto
 * dopo la loro email, mai prima, e al massimo una volta per giro.
 */
const coppia = (from: string, to: string): WarmupPair => ({ fromId: from, fromEmail: `${from}@x.it`, toId: to, toEmail: `${to}@x.it` });

describe("attesaPerScrivere", () => {
  it("chi non ha scritto nel giro risponde subito", () => {
    expect(attesaPerScrivere(undefined, 1_000)).toBe(0);
  });
  it("chi ha scritto aspetta che passi un minuto", () => {
    expect(attesaPerScrivere(10_000, 30_000)).toBe(STACCO_MINIMO_MS - 20_000);
  });
  it("passato il minuto, subito", () => {
    expect(attesaPerScrivere(10_000, 10_000 + STACCO_MINIMO_MS + 1)).toBe(0);
  });
});

describe("ordineRisposte", () => {
  const pairs = [coppia("a", "b"), coppia("c", "d"), coppia("e", "f"), coppia("g", "b")];
  it("prima chi non ha scritto, poi chi ha scritto prima", () => {
    const ultimo = new Map([["b", 500], ["d", 100]]);
    expect(ordineRisposte([0, 1, 2], pairs, ultimo)).toEqual([2, 1, 0]);
  });
  it("una casella risponde al massimo una volta per giro", () => {
    expect(ordineRisposte([0, 3, 1], pairs, new Map())).toEqual([0, 1]);
  });
});

describe("il giro di warm-up", () => {
  const src = readFileSync("supabase/functions/outreach-warmup/index.ts", "utf8");
  it("non salta più le risposte di chi ha già scritto", () => {
    expect(src).not.toMatch(/hannoScritto/);
    expect(src).toMatch(/attesaPerScrivere\(/);
  });
  it("si chiude prima che il runtime lo ritiri, e lo registra", () => {
    expect(src).toMatch(/TEMPO_MASSIMO_MS = 140_000/);
    expect(src).toMatch(/result\.interrotto = true/);
  });
});
