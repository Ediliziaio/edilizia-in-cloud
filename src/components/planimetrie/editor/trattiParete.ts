import { intersezioneAssi } from "../../../../shared/planimetrie/geometria";
import { funzionePareteDaVerificare, type RiferimentoQuota } from "../../../../shared/planimetrie/modello";
import { risolviRiferimentoQuota, seguiQuota } from "../../../../shared/planimetrie/quote";
import type { Muro, Pianta } from "./adattatore";
import { nuovoId } from "./comandi";
import { dist, lunghezzaMuro, proiettaSuMuro, puntoSulMuro } from "./geometria";

export interface TrattoParete { da: number; a: number }

export function trattiAgliIncroci(pianta: Pianta, muro: Muro): TrattoParete[] {
  const lunghezza = lunghezzaMuro(muro);
  const tagli = [0, lunghezza];
  for (const altro of pianta.muri) {
    if (altro.id === muro.id || altro.stato === "da_demolire") continue;
    const incrocio = intersezioneAssi(muro, altro);
    if (!incrocio) continue;
    const posizione = Math.round(incrocio.tA * lunghezza * 1000) / 1000;
    const margine = (muro.spessore / 2 + 0.5) / lunghezzaMuro(altro);
    if (incrocio.tB >= -margine && incrocio.tB <= 1 + margine && posizione >= 1 && posizione <= lunghezza - 1) tagli.push(posizione);
  }
  const ordinati = tagli.sort((a, b) => a - b).filter((t, i, ts) => !i || t - ts[i - 1] > .5);
  return ordinati.slice(1).map((a, i) => ({ da: ordinati[i], a }));
}

export function apertureSulTratto(pianta: Pianta, muroId: string, tratto: TrattoParete) {
  return pianta.aperture.filter(a => a.muroId === muroId && a.posizione + a.larghezza / 2 > tratto.da + .01 &&
    a.posizione - a.larghezza / 2 < tratto.a - .01);
}

export function modificaTrattoEsistente(pianta: Pianta, muro: Muro, tratto: TrattoParete, stato: "da_demolire" | "esistente"): Pianta {
  return suddividi(pianta, muro, tratto, stato);
}

/** Taglia separa i due segmenti all’incrocio e conserva lo stato di ciascun vano. */
export function spezzaAllIncrocio(pianta: Pianta, muro: Muro, cm: number): Pianta {
  if (muro.stato !== "esistente" || !trattiAgliIncroci(pianta, muro).slice(1).some(t => Math.abs(t.da - cm) <= .02)) return pianta;
  return suddividi(pianta, muro, { da: 0, a: cm });
}

function suddividi(pianta: Pianta, muro: Muro, tratto: TrattoParete, stato?: "da_demolire" | "esistente"): Pianta {
  const fine = lunghezzaMuro(muro);
  if (muro.stato === stato || muro.stato === "nuovo" || muro.bloccato || funzionePareteDaVerificare(muro) ||
      !Number.isFinite(tratto.da) || !Number.isFinite(tratto.a) || tratto.da < 0 || tratto.a > fine + .01 || tratto.a - tratto.da < 1) return pianta;
  const limiti = [0, tratto.da, tratto.a, fine].filter((t, i, ts) => !i || t - ts[i - 1] > .01);
  const aperture = pianta.aperture.filter(a => a.muroId === muro.id);
  if (aperture.some(a => limiti.slice(1, -1).some(t => Math.abs(t - a.posizione) < a.larghezza / 2 - .01))) return pianta;
  const parti = limiti.slice(1).map((a, i) => {
    const da = limiti[i], selezionato = da >= tratto.da - .01 && a <= tratto.a + .01;
    return { da, a, selezionato, muro: { ...muro, id: limiti.length > 2 ? nuovoId("tratto") : muro.id,
      ...(limiti.length > 2 ? { muroDiFattoId: muro.muroDiFattoId ?? muro.id } : {}),
      p1: puntoSulMuro(muro, da), p2: puntoSulMuro(muro, a), stato: selezionato && stato ? stato : muro.stato } };
  });
  const muri = pianta.muri.flatMap(m => m.id === muro.id ? parti.map(p => p.muro) : [m]);
  const prima = new Map(pianta.muri.map(m => [m.id, m]));
  const dopo = new Map(muri.filter(m => m.stato !== "da_demolire").map(m => [m.id, m]));
  const rimappa = (r?: RiferimentoQuota): RiferimentoQuota | undefined => {
    if (!r || (r.muroId !== muro.id && (r.tipo !== "intersezione" || r.altroMuroId !== muro.id))) return r;
    const punto = risolviRiferimentoQuota(r, prima);
    if (!punto) return r;
    for (const parte of parti) {
      if (parte.muro.stato === "da_demolire") continue;
      const candidato = r.tipo === "intersezione"
        ? { ...r, muroId: r.muroId === muro.id ? parte.muro.id : r.muroId, altroMuroId: r.altroMuroId === muro.id ? parte.muro.id : r.altroMuroId }
        : { ...r, muroId: parte.muro.id };
      const nuovoPunto = risolviRiferimentoQuota(candidato, dopo);
      if (nuovoPunto && dist(nuovoPunto, punto) <= .02) return candidato;
    }
    // Senza un aggancio equivalente la quota resta ferma e viene segnalata da rivedere.
    return r;
  };
  const quote = parti.length > 1 && pianta.quote ? pianta.quote.map(q => {
    const r = q.riferimenti;
    if (!r) return q;
    const p1 = rimappa(r.p1), p2 = rimappa(r.p2);
    if (p1 === r.p1 && p2 === r.p2) return q;
    const aggiornata = seguiQuota(q, prima).quota;
    return { ...aggiornata, riferimenti: { p1, p2 },
      ...(!q.soloProgetto && { riferimentiFatto: q.riferimentiFatto ?? r }) };
  }) : pianta.quote;
  return { ...pianta, muri, ...(quote ? { quote } : {}),
    aperture: pianta.aperture.flatMap(a => {
      if (a.muroId !== muro.id) return [a];
      const parte = parti.find(p => a.posizione <= p.a + .01) ?? parti[parti.length - 1];
      if (parte.selezionato && a.stato === "nuovo" && stato === "da_demolire") return [];
      return [{ ...a, muroId: parte.muro.id, posizione: a.posizione - parte.da, stato: parte.selezionato && stato ? stato : a.stato }];
    }) };
}

/** La correzione è disponibile solo quando il tratto nuovo è interamente contenuto in un unico muro demolito. */
export function muroDaConservare(pianta: Pianta, nuovo: Muro) {
  if (nuovo.stato !== "nuovo") return;
  const candidati = pianta.muri.filter(m => m.stato === "da_demolire" && m.tipo === nuovo.tipo && Math.abs(m.spessore - nuovo.spessore) <= .5);
  const coincidenti = candidati.flatMap(muro => {
    const p = proiettaSuMuro(nuovo.p1, muro), q = proiettaSuMuro(nuovo.p2, muro);
    return p.distanza <= .5 && q.distanza <= .5 && Math.abs(p.t - q.t) >= 1
      ? [{ muro, tratto: { da: Math.min(p.t, q.t), a: Math.max(p.t, q.t) } }] : [];
  });
  return coincidenti.length === 1 ? coincidenti[0] : undefined;
}

export function conservaPareteRicalcata(pianta: Pianta, nuovo: Muro): Pianta {
  const origine = muroDaConservare(pianta, nuovo);
  if (!origine) return pianta;
  const corretto = modificaTrattoEsistente(pianta, origine.muro, origine.tratto, "esistente");
  if (corretto === pianta) return pianta;
  const originali = apertureSulTratto(pianta, origine.muro.id, origine.tratto);
  const duplicati = pianta.aperture.filter(a => a.muroId === nuovo.id);
  const abbinate = new Set<string>();
  for (const a of duplicati) {
    const centro = puntoSulMuro(nuovo, a.posizione);
    const originale = originali.find(o => !abbinate.has(o.id) && o.tipo === a.tipo && Math.abs(o.larghezza - a.larghezza) <= .5 &&
      Math.abs(o.altezza - a.altezza) <= .5 && Math.abs(o.davanzale - a.davanzale) <= .5 && dist(centro, puntoSulMuro(origine.muro, o.posizione)) <= 1);
    if (!originale) return pianta;
    abbinate.add(originale.id);
  }
  return { ...corretto, muri: corretto.muri.filter(m => m.id !== nuovo.id), aperture: corretto.aperture.filter(a => a.muroId !== nuovo.id) };
}
