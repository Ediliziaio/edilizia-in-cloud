import { distanzaPuntoSegmento, puntoNelPoligono, segmentiSiIncrociano } from "../../../../shared/planimetrie/geometria.ts";
import { funzionePareteDaVerificare } from "../../../../shared/planimetrie/modello.ts";
import type { LocaleVista, Muro, Pianta, Punto } from "./adattatore";
import { direzione, dist, puntoSulMuro } from "./geometria";
import { apertureSulTratto, modificaTrattoEsistente, trattiAgliIncroci, type TrattoParete } from "./trattiParete";

export interface Segno extends TrattoParete { muroId: string }
export interface SegniDemolizioni { daSegnare: Segno[]; protetti: Segno[] }

const selezionabile = (m: Muro) => m.tipo === "tramezzo" && m.spessore < 20 && m.origine !== "stimata"
  && m.stato === "esistente" && !m.bloccato && !funzionePareteDaVerificare(m);

export function unisciSegni(prima: Segno[], dopo: Segno[]) {
  return [...new Map([...prima, ...dopo].map(s => [JSON.stringify([s.muroId, s.da, s.a]), s])).values()];
}

export function muriSottoPennello(pianta: Pianta, da: Punto, a: Punto, tolleranza: number): SegniDemolizioni {
  const segni: SegniDemolizioni = { daSegnare: [], protetti: [] };
  const tocca = (p: Punto, q: Punto, raggio: number) =>
    segmentiSiIncrociano(da, a, p, q) || Math.min(distanzaPuntoSegmento(da, p, q), distanzaPuntoSegmento(a, p, q),
      distanzaPuntoSegmento(p, da, a), distanzaPuntoSegmento(q, da, a)) <= raggio;
  for (const m of pianta.muri) {
    const raggio = tolleranza + m.spessore / 2;
    if (m.stato !== "esistente" || !tocca(m.p1, m.p2, raggio)) continue;
    for (const tratto of trattiAgliIncroci(pianta, m)) {
      if (tocca(puntoSulMuro(m, tratto.da), puntoSulMuro(m, tratto.a), raggio))
        (selezionabile(m) ? segni.daSegnare : segni.protetti).push({ muroId: m.id, ...tratto });
    }
  }
  return segni;
}

export function apertureACavallo(pianta: Pianta, s: Segno) {
  return apertureSulTratto(pianta, s.muroId, s).some(a => a.posizione - a.larghezza / 2 < s.da - .01 || a.posizione + a.larghezza / 2 > s.a + .01);
}

export function localiImpiantistici(pianta: Pianta, segni: Segno[], locali: LocaleVista[]) {
  return locali.filter(l => /bagno|cucina/i.test(l.destinazione + " " + l.nome) && segni.some(s => {
    const muro = pianta.muri.find(m => m.id === s.muroId);
    if (!muro) return false;
    const u = direzione(muro);
    return [.1, .5, .9].some(f => {
      const p = puntoSulMuro(muro, s.da + f * (s.a - s.da));
      return [-1, 1].some(verso => {
        const d = verso * (muro.spessore / 2 + 1);
        return puntoNelPoligono({ x: p.x - u.y * d, y: p.y + u.x * d }, l.contorno);
      });
    });
  }));
}

export function segnaDemolizioniDalPennello(pianta: Pianta, segni: readonly Segno[]): Pianta {
  let risultato = pianta;
  for (const muro of pianta.muri.filter(selezionabile)) {
    const richiesti = segni.filter(s => s.muroId === muro.id);
    if (!richiesti.length) continue;
    const validi = trattiAgliIncroci(pianta, muro);
    const ordinati = unisciSegni([], richiesti).sort((x, y) => y.da - x.da);
    let residuo: Muro | undefined = muro;
    for (const s of ordinati) {
      if (!residuo || !validi.some(t => t.da === s.da && t.a === s.a) || apertureACavallo(pianta, s)) return pianta;
      const dopo = modificaTrattoEsistente(risultato, residuo, s, "da_demolire");
      if (dopo === risultato) return pianta;
      risultato = dopo;
      if (s.da > 0) residuo = dopo.muri.find(m => m.muroDiFattoId === (muro.muroDiFattoId ?? muro.id) && m.stato === "esistente" &&
        dist(m.p1, muro.p1) < .01 && dist(m.p2, puntoSulMuro(muro, s.da)) < .01);
    }
  }
  return risultato;
}
