// src/components/orders/generali/pdf/tavolozza.ts
// I colori dei PDF della commessa generale e dell'uscita di magazzino: blu e arancio di serie. Chi in «Marchio e
// colori» ha scelto due colori li ritrova qui (22/12/2026): il marchio al posto del blu, il secondario al posto
// dell'arancio. Senza un secondario restano blu e arancio, identici a prima.
import { createContext, useContext } from "react";
import {
  contrasto, fondoPerTestoBianco, normalizzaHex, schiarisci, testoSuChiaro, testoSuScuro,
} from "../../../../../supabase/functions/_shared/temaColori";

export interface ColoriAziendaPdf { colore?: string | null; coloreSecondario?: string | null }

export interface TavolozzaPdf {
  /** Fasce piene, titoli e prima serie dei grafici: ci si legge sopra il bianco. */
  navy: string;
  /** Lo sfondo tenue e il testo secondario sulle fasce. */
  navyChiaro: string;
  /** Evidenze e seconda serie dei grafici, su fondo bianco. */
  orange: string;
  /** Le evidenze scritte sopra una fascia piena. */
  orangeSuFascia: string;
  /** Sfondo e bordo tenui di un riquadro in evidenza. */
  orangeChiaro: string;
  orangeBordo: string;
}

export const TAVOLOZZA_DI_SERIE: TavolozzaPdf = Object.freeze({
  navy: "#1E3A5F", navyChiaro: "#dbe4ef", orange: "#F97316", orangeSuFascia: "#F97316",
  orangeChiaro: "#fff7ed", orangeBordo: "#fed7aa",
});

export function tavolozzaPdf(azienda?: ColoriAziendaPdf | null): TavolozzaPdf {
  const marchio = normalizzaHex(azienda?.colore);
  const secondario = normalizzaHex(azienda?.coloreSecondario);
  if (!marchio || !secondario) return TAVOLOZZA_DI_SERIE;
  const navy = fondoPerTestoBianco(marchio);
  let orange = testoSuChiaro(secondario);
  // Due colori quasi uguali: nei grafici le due serie non si distinguerebbero.
  if (contrasto(navy, orange) < 1.25) orange = schiarisci(orange, 0.45);
  return {
    navy, navyChiaro: schiarisci(navy, 0.85), orange, orangeSuFascia: testoSuScuro(secondario, navy),
    orangeChiaro: schiarisci(orange, 0.93), orangeBordo: schiarisci(orange, 0.65),
  };
}

/** I pezzi condivisi (grafici, tabelle) prendono i colori dal documento che li contiene. */
export const ColoriPdf = createContext<TavolozzaPdf>(TAVOLOZZA_DI_SERIE);
export const useColoriPdf = () => useContext(ColoriPdf);

/**
 * Gli stili di un documento, che dipendono dai due colori: creati una volta per coppia e non a ogni riga di tabella.
 * `stile(tinte)` nel documento, `useStile()` nei pezzi che ci stanno dentro.
 */
export function stiliPdf<B extends object, S>(base: B, crea: (C: B & TavolozzaPdf) => S) {
  const pronti = new Map<string, { C: B & TavolozzaPdf; s: S }>();
  const stile = (t: TavolozzaPdf) => {
    const chiave = `${t.navy}${t.orange}${t.orangeSuFascia}`;
    let v = pronti.get(chiave);
    if (!v) {
      const C = { ...base, ...t };
      v = { C, s: crea(C) };
      pronti.set(chiave, v);
    }
    return v;
  };
  return { stile, useStile: () => stile(useColoriPdf()) };
}
