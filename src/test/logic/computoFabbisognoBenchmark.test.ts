import { expect, it } from "vitest";
import { stdout } from "node:process";
import { generaDistinta, type VoceComputo } from "@/lib/distinta/generaDistinta";

it("benchmark locale: 2.000 righe sintetiche, aggregazione e tracce verificabili", () => {
  const voci: VoceComputo[] = Array.from({ length: 2000 }, (_, i) => ({ id: `voce-${i}`, descrizione_breve: `Fornitura di cemento CEM II gruppo ${i % 20}`, unita_misura: "kg", quantita: 0.125 }));
  const tempi: number[] = [];
  for (let i = 0; i < 5; i++) {
    const inizio = performance.now();
    const r = generaDistinta({ voci, scomposizioni: [] });
    tempi.push(performance.now() - inizio);
    expect(r.righe).toHaveLength(20);
    expect(r.righe.reduce((s, m) => s + m.quantita_netta, 0)).toBe(250);
    expect(r.righe.reduce((s, m) => s + m.origini.length, 0)).toBe(2000);
    expect(r.avvisi).toEqual([]);
  }
  const ordinati = [...tempi].sort((a, b) => a - b);
  stdout.write(`${JSON.stringify({ benchmark: "computo-fabbisogno", voci: 2000, esecuzioni: 5, ms: tempi.map(n => Number(n.toFixed(2))), mediana_ms: Number(ordinati[2].toFixed(2)), ai_chiamate: 0 })}\n`);
});
