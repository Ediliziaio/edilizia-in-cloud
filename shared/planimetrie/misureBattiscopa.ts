import { battiscopaEffettivo, segmentiBattiscopa, type SegmentoBattiscopa } from "./battiscopa.ts";
import { apertureDelLocale, assiDelMuro, lunghezzaMuro, perimetroPoligono } from "./geometria.ts";
import type { Apertura, Locale, Muro, Punto, StatoPianta } from "./modello.ts";

const lunghezzaTratto = (s: SegmentoBattiscopa) => Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);

/** Le stanze dei vecchi progetti possono avere soltanto un contorno, senza muri abbinati. */
export function misuraPosaBattiscopa(locale: Locale, stato: StatoPianta) {
  if (!battiscopaEffettivo(locale)) return { metri: 0, daContorno: false };
  const tratti = segmentiBattiscopa(locale, stato.muri, stato.aperture);
  if (tratti.length || locale.aperto || segmentiBattiscopa(locale, stato.muri, []).length) {
    return { metri: tratti.reduce((tot, s) => tot + lunghezzaTratto(s), 0) / 100, daContorno: false };
  }
  const vani = apertureDelLocale(locale, stato).filter(a => a.davanzale <= 0);
  const cm = perimetroPoligono(locale.contorno) - vani.reduce((somma, a) => somma + a.larghezza, 0);
  return { metri: Math.max(0, cm) / 100, daContorno: true };
}

type Intervallo = { da: number; a: number };
function lunghezzaUnita(tratti: Intervallo[], lunghezza: number) {
  let fine = 0, totale = 0;
  for (const tratto of tratti.sort((a,b) => a.da - b.da)) {
    const da = Math.max(0, tratto.da, fine), a = Math.min(lunghezza, tratto.a);
    if (a > da) { totale += a - da; fine = a; }
  }
  return totale;
}

/** Maschere lungo le facce. Comprendono i locali già computati e i lati senza posa (rivestiti, esterni o disattivati). */
export function facceBattiscopa(stato: StatoPianta, perStanza: ReadonlySet<string>) {
  const facce = new Map<string, { tratto: SegmentoBattiscopa; esclusa: boolean }[]>();
  const nuovi = stato.muri.filter(m => m.stato === "nuovo");
  if (!nuovi.length) return facce;
  for (const l of stato.locali) {
    const esclusa = perStanza.has(l.id) || !battiscopaEffettivo(l);
    // Qui serve il supporto fisico anche dove il profilo non verrà posato.
    for (const tratto of segmentiBattiscopa({ destinazione: "altro", contorno: l.contorno }, nuovi, [])) {
      const lista = facce.get(tratto.muroId) ?? [];
      lista.push({ tratto, esclusa });
      facce.set(tratto.muroId, lista);
    }
  }
  return facce;
}

export function posaResiduaParete(muro: Muro, aperture: Apertura[], facce: ReturnType<typeof facceBattiscopa>, posaPerStanza: boolean) {
  const cm = lunghezzaMuro(muro);
  const vani = aperture.filter(a => a.muroId === muro.id && a.stato !== "da_demolire" && a.davanzale <= 0)
    .map(a => ({ da: a.offset, a: a.offset + a.larghezza }));
  const { dir, normale } = assiDelMuro(muro);
  const proietta = (p: Punto) => (p.x - muro.p1.x) * dir.x + (p.y - muro.p1.y) * dir.y;
  const contatti = facce.get(muro.id) ?? [];
  const esterno = muro.tipo === "esterno";
  const lati = [1, -1].map(segno => contatti.filter(({ tratto }) =>
    (tratto.normale.x * normale.x + tratto.normale.y * normale.y) * segno > 0));
  // In una parete esterna si misura solo il lato interno documentato.
  if (esterno && !contatti.length) return { metri: 0, vaniM: 0, dueLati: false };
  let cmPosa = 0;
  for (const lato of lati) {
    // In un computo stanza per stanza una faccia senza un locale potrebbe essere
    // l’interno di un cavedio, un taglio di sezione oppure una facciata esterna.
    if ((esterno || posaPerStanza) && !lato.some(t => !t.esclusa)) continue;
    if (!posaPerStanza && !esterno && !lato.some(t => t.esclusa)) {
      cmPosa += cm - lunghezzaUnita([...vani], cm);
      continue;
    }
    // Sono noti i confini di queste stanze: non posare sopra gli spessori
    // dei muri perpendicolari che separano due locali sullo stesso lato.
    const ammessi = lato.filter(t => !t.esclusa).map(({ tratto }) => {
      const a = proietta(tratto.a), b = proietta(tratto.b);
      return { da: Math.min(a,b), a: Math.max(a,b) };
    });
    cmPosa += lunghezzaUnita([...ammessi, ...vani], cm) - lunghezzaUnita([...vani], cm);
  }
  return { metri: cmPosa / 100, vaniM: lunghezzaUnita(vani, cm) / 100, dueLati: !posaPerStanza && !esterno && !contatti.some(t => t.esclusa) };
}
