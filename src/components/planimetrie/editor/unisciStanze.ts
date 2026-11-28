import { areaPoligono, puntoInterno, puntoNelPoligono } from "../../../../shared/planimetrie/geometria";
import { eAmbienteInterno, funzionePareteDaVerificare, type Locale, type StatoPianta } from "../../../../shared/planimetrie/modello";
import { aPlanimetria, capovolgi, type Muro, type Pianta, type Planimetria } from "./adattatore";
import { CATALOGO } from "./catalogo";
import { eliminaElemento } from "./comandi";
import { direzione, puntoSulMuro } from "./geometria";
import { apertureSulTratto, modificaTrattoEsistente, trattiAgliIncroci, type TrattoParete } from "./trattiParete";

export interface ConfineStanze { muro: Muro; tratto: TrattoParete }

export function confiniStanze(pianta: Pianta, prima: Locale, seconda: Locale): ConfineStanze[] {
  if (prima.id === seconda.id || ![prima, seconda].every(eAmbienteInterno) || (prima.unita ?? "") !== (seconda.unita ?? "")) return [];
  return pianta.muri.filter(m => m.stato === "esistente" && m.tipo === "tramezzo" && !m.bloccato && !funzionePareteDaVerificare(m)).flatMap(muro => {
    const u = direzione(muro);
    const appartiene = (cm: number, segno: number, locale: Locale) => {
      const p = puntoSulMuro(muro, cm), d = segno * (muro.spessore / 2 + .5);
      return puntoNelPoligono(capovolgi({ x: p.x - u.y * d, y: p.y + u.x * d }), locale.contorno);
    };
    return trattiAgliIncroci(pianta, muro).filter(t => [1, -1].some(verso => [.25, .5, .75].every(f => {
      const cm = t.da + f * (t.a - t.da);
      return appartiene(cm, verso, prima) && appartiene(cm, -verso, seconda);
    }))).map(tratto => ({ muro, tratto }));
  });
}

export function arrediMobili(pianta: Pianta, locale: Locale) {
  const mobili = new Set(CATALOGO.filter(v => ["Camere", "Soggiorno"].includes(v.gruppo) || ["sedia", "tavolo"].includes(v.tipo)).map(v => v.tipo));
  const collegati = new Set(pianta.tracciatiImpianti?.flatMap(t => [t.daId, t.aId]));
  return (pianta.elementi ?? []).filter(e => e.stato !== "da_demolire" && mobili.has(e.tipo) && !collegati.has(e.id) && puntoNelPoligono(capovolgi(e.centro), locale.contorno));
}

export function anteprimaUnione(pianta: Pianta, doc: Planimetria, pianoId: string, propostaId: string, prima: Locale, seconda: Locale, confine: ConfineStanze) {
  const piano = doc.livelli.find(l => l.id === pianoId);
  const attuale: StatoPianta | undefined = piano?.proposte.find(p => p.id === propostaId) ?? piano?.fatto;
  if (!attuale || apertureSulTratto(pianta, confine.muro.id, confine.tratto).some(a => a.posizione - a.larghezza / 2 < confine.tratto.da - .01 || a.posizione + a.larghezza / 2 > confine.tratto.a + .01)) return;
  const modificata = modificaTrattoEsistente(pianta, confine.muro, confine.tratto, "da_demolire");
  if (modificata === pianta) return;
  const dopo = aPlanimetria(modificata, doc, pianoId, propostaId, pianta).livelli.find(l => l.id === pianoId)?.proposte.find(p => p.id === propostaId);
  if (!dopo || dopo.locali.length !== attuale.locali.length - 1) return;
  const punti = [puntoInterno(prima.contorno), puntoInterno(seconda.contorno)];
  const unita = dopo.locali.filter(l => punti.every(p => p && puntoNelPoligono(p, l.contorno)));
  if (unita.length !== 1 || attuale.locali.some(l => l.id !== prima.id && l.id !== seconda.id && !dopo.locali.some(d => d.id === l.id))) return;
  const locale = unita[0];
  const zone = pianta.pavimentoRadiante?.progetto ?? attuale.pavimentoRadiante ?? [];
  const coinvolte = zone.filter(z => z.localeId === prima.id || z.localeId === seconda.id);
  if (new Set(coinvolte.map(z => z.passoCm)).size > 1) return;
  let nuova = modificata;
  if (coinvolte.length) {
    const servita = coinvolte.reduce((mq, z) => mq + Math.max(0, areaPoligono((z.localeId === prima.id ? prima : seconda).contorno) / 10000 - z.superficieEsclusaMq), 0);
    const unitaRadiante = { ...coinvolte[0], localeId: locale.id, superficieEsclusaMq: Math.max(0, areaPoligono(locale.contorno) / 10000 - servita) };
    nuova = { ...nuova, pavimentoRadiante: { ...nuova.pavimentoRadiante, progetto: [...zone.filter(z => !coinvolte.includes(z)), unitaRadiante] } };
  }
  return { nuova, locale };
}

export function confermaUnione(anteprima: NonNullable<ReturnType<typeof anteprimaUnione>>, nome: string, arredi: readonly string[], principale: Locale) {
  const p = arredi.reduce((p, id) => eliminaElemento(p, id, "progetto"), anteprima.nuova);
  return { ...p, nomiProgetto: { ...p.nomiProgetto, [anteprima.locale.id]: { nome: nome.trim(), destinazione: principale.destinazione,
    finiture: principale.finiture, unita: principale.unita } } };
}
