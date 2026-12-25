/**
 * Il prezzo di una voce del listino scritto a mano sul preventivo (23/12/2026: «Sì, rendilo modificabile»).
 *
 * Misure, colori, posa e quantità ricalcolano il prezzo dal listino: senza un segno, il prezzo concordato col cliente
 * spariva al primo ritocco. Il segno porta il prezzo scritto: se qualcun altro riscrive il prezzo, non vale più.
 */
import { describe, expect, it } from "vitest";
import { haPrezzoAMano, scelteDellaRiga, segnaPrezzoAMano, toccaLaFornitura } from "@/lib/serramenti/prezzoAManoRiga";

const riga = (prezzo_unitario: number | null, valori_assi: Record<string, string> | null) => ({ prezzo_unitario, valori_assi });

describe("prezzo a mano su una voce del listino", () => {
  it("il segno si mette e si toglie senza perdere le scelte", () => {
    const scelte = { colore: "bianco", __colore_interno: "x" };
    const segnate = segnaPrezzoAMano(scelte, 950.5);
    expect(segnate).toMatchObject(scelte);
    expect(haPrezzoAMano(riga(950.5, segnate))).toBe(true);
    expect(segnaPrezzoAMano(segnate, null)).toEqual(scelte);
    expect(scelte).toEqual({ colore: "bianco", __colore_interno: "x" });
    expect(segnaPrezzoAMano(null, null)).toEqual({});
  });

  it("vale solo finché il prezzo della riga è quello scritto: riscritto da Silvio o da un'importazione, torna il listino", () => {
    const segnate = segnaPrezzoAMano({ colore: "bianco" }, 950);
    expect(haPrezzoAMano(riga(1008, segnate))).toBe(false);
    expect(haPrezzoAMano(riga(null, segnate))).toBe(false);
    expect(haPrezzoAMano(riga(950, { colore: "bianco" }))).toBe(false);
    expect(haPrezzoAMano(riga(950, null))).toBe(false);
    // Zero è un prezzo scritto (una voce regalata), non un segno vuoto.
    expect(haPrezzoAMano(riga(0, segnaPrezzoAMano({}, 0)))).toBe(true);
  });

  it("il segno non è una scelta: chi conta le varianti non lo vede", () => {
    expect(scelteDellaRiga(segnaPrezzoAMano({}, 950))).toEqual({});
    expect(scelteDellaRiga(segnaPrezzoAMano({ colore: "bianco" }, 950))).toEqual({ colore: "bianco" });
    expect(scelteDellaRiga(null)).toEqual({});
  });

  it("una fornitura già configurata: il prezzo si può cambiare, misure e varianti no", () => {
    const orig = { larghezza_mm: 1200, altezza_mm: 1400, valori_assi: { colore: "bianco" } };
    expect(toccaLaFornitura(orig, { prezzo_unitario: 900, valori_assi: segnaPrezzoAMano(orig.valori_assi, 900) })).toBe(false);
    expect(toccaLaFornitura(orig, { quantita: 3, larghezza_mm: 1200 })).toBe(false);
    expect(toccaLaFornitura(orig, { larghezza_mm: 1300 })).toBe(true);
    expect(toccaLaFornitura(orig, { valori_assi: { colore: "grigio" } })).toBe(true);
    expect(toccaLaFornitura(orig, { valori_assi: {} })).toBe(true);
    expect(toccaLaFornitura(orig, { colore_esterno: "RAL 7016" })).toBe(true);
  });
});
