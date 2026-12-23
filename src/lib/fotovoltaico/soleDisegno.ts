/**
 * Quello che il disegno del tetto dice ai conti del preventivo: ore di sole secondo la
 * direzione delle falde e perdita per ombra. Puro: lo usano il wizard e l'editor.
 */
import type { DisegnoCommercialeFv } from "../../../supabase/functions/_shared/fvDisegnoCommerciale";
import { leggiDisegnoCommerciale } from "../../../supabase/functions/_shared/fvDisegnoCommerciale";
import { posaFaldaFv, resaMappaFv } from "../../../supabase/functions/_shared/fvMappa";
import { cambiaModalitaProgettazione, preventivoSenzaMappa, type LayoutPosaFv } from "../../../supabase/functions/_shared/fvModalitaProgettazione";
import { resaRelativaFalda } from "../../../supabase/functions/_shared/fvSoleTetto";
import { haOmbreDisegnate, ombreDelDisegno } from "../../../supabase/functions/_shared/fvOmbreTetto";

/** `opposta`: coppie est–ovest, metà dei pannelli guarda dalla parte contraria. */
export type FaldaDaStimare = { id: string; azimut: number; inclinazione: number; opposta?: true };

/** Il disegno del preventivo, anche quando è stato escluso dal PDF: la casa resta quella. */
export const disegnoDiPartenza = (layout: unknown) => leggiDisegnoCommerciale(cambiaModalitaProgettazione(layout, false));

/** Cambia il disegno dove sta, anche se è escluso dal PDF: resta escluso, ma con i dati giusti per quando si riprende. */
export function ritoccaDisegno<T extends LayoutPosaFv | null>(layout: T, cambia: (p: DisegnoCommercialeFv) => DisegnoCommercialeFv): T | LayoutPosaFv | null {
  const piano = disegnoDiPartenza(layout);
  if (!piano) return layout;
  const nuovo = cambia(piano);
  return nuovo === piano ? layout : preventivoSenzaMappa(layout) ? cambiaModalitaProgettazione(nuovo, true) : nuovo;
}

/** Rifatto il tetto (mappa, rilievo, capannone) restano gli edifici attorno, i dati delle schede e le pagine scelte. */
export function conservaDatiCasa(nuovo: DisegnoCommercialeFv, prima: DisegnoCommercialeFv | null | undefined): DisegnoCommercialeFv {
  if (!prima) return nuovo;
  const { vicini, ombre, elettrico, vistePdf, nomiRighe } = prima;
  return { ...nuovo, ...(vicini ? { vicini } : {}), ...(ombre ? { ombre } : {}), ...(elettrico ? { elettrico } : {}), ...(nomiRighe ? { nomiRighe } : {}),
    ...(vistePdf ? { vistePdf: { ...vistePdf, satellite: !!nuovo.mappa && (!prima.mappa || vistePdf.satellite) } } : {}) };
}

/** Falde per cui chiedere le ore di sole: quelle della mappa, o quelle dello schema quando si sa dove guardano. */
export function faldeDaStimare(piano: DisegnoCommercialeFv | null): FaldaDaStimare[] {
  if (!piano) return [];
  if (piano.mappa) return piano.mappa.falde.map((f) => ({ id: f.id, azimut: f.azimut, inclinazione: f.inclinazione }));
  const pose = piano.falde.map((f) => ({ id: f.id, posa: posaFaldaFv(piano, f) }));
  // Un preventivo di prima, senza direzione, tiene i suoi numeri. Su un tetto piano la direzione non serve.
  if (pose.some(({ posa }) => posa.inclinazione > 0 && posa.azimut === undefined)) return [];
  return pose.map(({ id, posa }) => ({ id, azimut: posa.azimut ?? 180, inclinazione: posa.inclinazione, ...(posa.coppie ? { opposta: true as const } : {}) }));
}

/** Cambia solo quando cambia il sole che prende il tetto: contorni sulla mappa, direzione o pendenza dello schema. */
export function chiaveSole(piano: DisegnoCommercialeFv | null) {
  if (piano?.mappa) return JSON.stringify(piano.mappa.falde);
  const falde = faldeDaStimare(piano);
  return falde.length ? JSON.stringify(falde) : "";
}

/** Le ore scritte a mano valgono più di quelle calcolate per falda. */
export function senzaSoleCalcolato(piano: DisegnoCommercialeFv): DisegnoCommercialeFv {
  const { soleFalde, mappa, ...resto } = piano;
  if (!soleFalde && !mappa?.solare) return piano;
  if (!mappa) return resto;
  const { solare: _solare, ...geometria } = mappa;
  return { ...resto, mappa: geometria };
}

/** Le stime per falda, rimesse nel disegno di adesso: la posa può essere cambiata nel frattempo. */
export function conSoleCalcolato(piano: DisegnoCommercialeFv, stimato: DisegnoCommercialeFv | null): DisegnoCommercialeFv {
  if (!stimato || chiaveSole(piano) !== chiaveSole(stimato)) return piano;
  if (piano.mappa) {
    const s = stimato.mappa!;
    return s.solare?.length && s.origine.lat === piano.mappa.origine.lat && s.origine.lng === piano.mappa.origine.lng
      ? { ...piano, mappa: { ...piano.mappa, solare: s.solare } } : piano;
  }
  return stimato.soleFalde ? { ...piano, soleFalde: stimato.soleFalde } : piano;
}

/** Resa media del disegno rispetto a sud 30°, pesata sui pannelli (o sulle falde, se non ci sono ancora). */
export function resaRelativaDisegno(piano: DisegnoCommercialeFv | null, latitudine?: number | null): number | null {
  const falde = faldeDaStimare(piano);
  if (!piano || !falde.length) return null;
  const pesi = falde.map((f) => piano.pannelli.length ? piano.pannelli.filter((p) => p.faldaId === f.id).length : 1);
  const totale = pesi.reduce((a, b) => a + b, 0);
  if (!totale) return null;
  const lat = latitudine ?? 42;
  const resa = (f: FaldaDaStimare) => f.opposta
    ? (resaRelativaFalda(f.azimut, f.inclinazione, lat) + resaRelativaFalda(f.azimut + 180, f.inclinazione, lat)) / 2
    : resaRelativaFalda(f.azimut, f.inclinazione, lat);
  return falde.reduce((s, f, i) => s + pesi[i] * resa(f), 0) / totale;
}

/**
 * Ore di sole mentre si disegna, prima di chiederle davvero: quelle del preventivo
 * riportate alla nuova direzione del tetto.
 */
export function oreProvvisorie(piano: DisegnoCommercialeFv, attuale: { layout_overlay?: unknown; ore_sole_annue: number | null; fonte_dati_tetto?: string | null }, latitudine?: number | null) {
  // Le ore scritte a mano le ha decise chi fa il preventivo: il disegno non le cambia.
  if (attuale.fonte_dati_tetto === "manuale") return attuale.ore_sole_annue ?? null;
  const vere = resaMappaFv(piano)?.ore;
  if (vere) return vere;
  const prima = disegnoDiPartenza(attuale.layout_overlay), base = resaMappaFv(prima);
  // Senza indirizzo nessuno rifarà la stima: applicando la posa le ore dello stesso tetto non cambiano.
  if (!base && prima && !piano.mappa && latitudine == null && chiaveSole(prima) === chiaveSole(piano)) return attuale.ore_sole_annue ?? null;
  const ore = base?.ore ?? attuale.ore_sole_annue;
  const nuova = resaRelativaDisegno(piano, latitudine);
  if (!ore || nuova === null) return ore ?? null;
  const vecchia = base ? resaRelativaDisegno(prima, latitudine) ?? 1 : 1;
  return ore / vecchia * nuova;
}

const cacheOmbre = new WeakMap<DisegnoCommercialeFv, { lat: number | null | undefined; esito: ReturnType<typeof ombreDelDisegno> }>();
/** Lo stesso disegno si calcola una volta sola, anche se lo schermo si ridisegna. */
export function ombreCalcolate(piano: DisegnoCommercialeFv, latitudine?: number | null) {
  const presente = cacheOmbre.get(piano);
  if (presente && presente.lat === latitudine) return presente.esito;
  const esito = ombreDelDisegno(piano, latitudine);
  cacheOmbre.set(piano, { lat: latitudine, esito });
  return esito;
}

/** Una perdita già scritta senza ostacoli disegnati è di chi fa il preventivo: aggiungerne uno non la cancella. */
export const ombraScrittaAMano = (piano: DisegnoCommercialeFv, perditaAttuale: number) =>
  haOmbreDisegnate(piano) && (piano.ombre === "manuale" || (!piano.ombre && perditaAttuale > 0));

/**
 * La perdita per ombra dopo una modifica del disegno. Un valore scritto a mano resta;
 * tolto l'ultimo ostacolo, o se il tetto nuovo non permette il conto, quello calcolato torna a zero.
 */
export function applicaOmbre(nuovo: DisegnoCommercialeFv, perditaAttuale: number, latitudine?: number | null, prima?: DisegnoCommercialeFv | null): { piano: DisegnoCommercialeFv; perdita: number } {
  const piano = !nuovo.ombre && prima?.ombre === "calcolata" ? { ...nuovo, ombre: "calcolata" as const } : nuovo;
  if (haOmbreDisegnate(piano)) {
    if (ombraScrittaAMano(piano, perditaAttuale)) return { piano: { ...piano, ombre: "manuale" }, perdita: perditaAttuale };
    const esito = ombreCalcolate(piano, latitudine);
    if (esito) return { piano: { ...piano, ombre: "calcolata" }, perdita: esito.perdita };
    // Senza pannelli il conto aspetta; su un tetto che non lo permette il numero di prima non vale più.
    if (!piano.pannelli.length || !piano.ombre) return { piano, perdita: perditaAttuale };
  }
  if (!piano.ombre) return { piano, perdita: perditaAttuale };
  const { ombre, ...senza } = piano;
  return { piano: senza, perdita: ombre === "calcolata" ? 0 : perditaAttuale };
}
