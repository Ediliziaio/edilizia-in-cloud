import { ricalibraIngombro } from "../../../shared/planimetrie/ricalibraIngombro.ts";
import { distanza } from "../../../shared/planimetrie/geometria.ts";
import { validaPlanimetria, type Planimetria, type Punto, type Ricalco, type RiscontroScalaModello, type StatoPianta } from "../../../shared/planimetrie/modello.ts";

/** Primo estremo fisso, in coordinate documento (y verso l'alto). */
export function calibraRicalco(ricalco: Ricalco, primo: Punto, secondo: Punto, distanzaCm: number, confermata: boolean): Ricalco {
  const misurata = distanza(primo, secondo);
  const larghezzaCm = ricalco.larghezzaCm * distanzaCm / misurata;
  if (!Number.isFinite(larghezzaCm) || larghezzaCm < 1) throw new Error("Scegli due punti distinti e una distanza valida.");
  const k = larghezzaCm / ricalco.larghezzaCm;
  return {
    ...ricalco, larghezzaCm, calibrata: confermata,
    x: primo.x + (ricalco.x - primo.x) * k,
    y: primo.y + (ricalco.y - primo.y) * k,
  };
}

/** Porta il disegno sulla stessa trasformazione orizzontale della sua immagine. */
export function riallineaPianoAllaTavola(documento: Planimetria, livelloId: string, prima: Ricalco, dopo: Ricalco): Planimetria {
  const livello = documento.livelli.find(l => l.id === livelloId);
  if (!livello || livello.tavolaDwg || prima.bloccata || prima.percorso !== dopo.percorso || prima.proporzione !== dopo.proporzione) {
    throw new Error("Il disegno si può ridimensionare insieme alla sua tavola sbloccata.");
  }
  const k = dopo.larghezzaCm / prima.larghezzaCm;
  return scalaLivello(documento, livelloId, prima, dopo, k, dopo);
}

function scalaLivello(documento: Planimetria, livelloId: string, origine: Punto, destinazione: Punto, k: number, ricalco?: Ricalco, riscontroScala: RiscontroScalaModello = { stato: "da_verificare" }): Planimetria {
  const punto = ({ x, y }: Punto): Punto => ({ x: destinazione.x + (x - origine.x) * k, y: destinazione.y + (y - origine.y) * k });
  const scala = (s: StatoPianta): StatoPianta => ({
    ...s,
    muri: s.muri.map(m => ({
      ...m, p1: punto(m.p1), p2: punto(m.p2), spessore: m.spessore * k,
      origineMisure: { ...m.origineMisure, lunghezza: "stimata", spessore: "stimata" },
    })),
    aperture: s.aperture.map(a => ({
      ...a, offset: a.offset * k, larghezza: a.larghezza * k,
      origineMisure: { ...a.origineMisure, offset: "stimata", larghezza: "stimata" },
    })),
    locali: s.locali.map(l => ({ ...l, contorno: l.contorno.map(punto), origineMisure: { ...l.origineMisure, contorno: "stimata" } })),
    elementi: s.elementi.map(e => ricalibraIngombro({ ...e, posizione: punto(e.posizione) }, k,
      e.fonteIngombro && (ricalco?.calibrata || riscontroScala.stato === "confermata_su_locale") ? "da_documento" : "stimata")),
    quote: s.quote.map(q => ({ ...q, p1: punto(q.p1), p2: punto(q.p2), scostamento: q.scostamento * k, origine: "stimata" })),
    testi: s.testi.map(t => ({ ...t, posizione: punto(t.posizione) })),
    aree: s.aree?.map(a => ({ ...a, contorno: a.contorno.map(punto) })),
    tracciatiImpianti: s.tracciatiImpianti?.map(t => ({ ...t, vertici: t.vertici.map(punto) })),
    collettoreRadiante: s.collettoreRadiante && { ...s.collettoreRadiante, posizione: punto(s.collettoreRadiante.posizione) },
  });
  const lettura = documento.letturaDocumento;
  const nuovo: Planimetria = {
    ...documento,
    // I riquadri che aspettano una risposta non sono ancora oggetti, ma stanno sullo stesso foglio.
    ...(lettura?.verifiche?.some(v => v.sigla) ? { letturaDocumento: { ...lettura, verifiche: lettura.verifiche.map(v => v.sigla?.livelloId !== livelloId ? v
      : { ...v, sigla: { ...v.sigla, posizione: punto(v.sigla.posizione), larghezza: v.sigla.larghezza * k, profondita: v.sigla.profondita * k } }) } } : {}),
    livelli: documento.livelli.map(l => l.id !== livelloId ? l : {
      ...l, ...(ricalco ? { ricalco } : {}), riscontroScala,
      fatto: scala(l.fatto), proposte: l.proposte.map(p => ({ ...p, ...scala(p) })),
    }),
  };
  const esito = validaPlanimetria(nuovo);
  if (esito.ok === false) throw new Error(esito.errori[0]);
  return nuovo;
}

/** Misura interna, da faccia a faccia, lungo l'asse scelto. L'angolo minimo resta fisso. */
export function calibraDaMisuraLocale(doc: Planimetria, livelloId: string, localeId: string, asse: "x" | "y", cm: number) {
  const livello = doc.livelli.find(l => l.id === livelloId);
  const locale = livello?.fatto.locali.find(l => l.id === localeId);
  if (!livello || !locale?.contorno.length) throw new Error("Seleziona un locale del piano.");
  if (livello.tavolaDwg || livello.ricalco?.bloccata) throw new Error("Il riferimento del piano è bloccato. Verifica la scala sulla tavola originale.");
  const xs = locale.contorno.map(p => p.x), ys = locale.contorno.map(p => p.y);
  const origine = { x: Math.min(...xs), y: Math.min(...ys) };
  const primaCm = asse === "x" ? Math.max(...xs) - origine.x : Math.max(...ys) - origine.y;
  if (!Number.isFinite(cm) || cm <= 0 || primaCm <= 0) throw new Error("Inserisci una misura interna valida in centimetri.");
  const k = cm / primaCm;
  const foto = livello.ricalco && { ...livello.ricalco, larghezzaCm: livello.ricalco.larghezzaCm * k,
    x: origine.x + (livello.ricalco.x - origine.x) * k, y: origine.y + (livello.ricalco.y - origine.y) * k, calibrata: true };
  return { documento: scalaLivello(doc, livelloId, origine, origine, k, foto, { stato: "confermata_su_locale", localeId, asse, distanzaCm: cm, verificataIl: new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Rome" }) }), primaCm, fattore: k };
}

export interface MisuraRilievoScala { muroId: string; distanzaCm: number }

/** La prima misura fissa la scala. Le altre verificano la coerenza prima di applicarla. */
export function calibraDaRilievo(doc: Planimetria, livelloId: string, misure: MisuraRilievoScala[]) {
  const livello = doc.livelli.find(l => l.id === livelloId);
  if (!livello) throw new Error("Seleziona il piano da verificare.");
  if (misure.length < 2 || misure.length > 3 || new Set(misure.map(m => m.muroId)).size !== misure.length)
    throw new Error("Indica due o tre pareti distinte misurate sul posto.");
  const pareti = misure.map(misura => {
    const muro = livello.fatto.muri.find(m => m.id === misura.muroId && m.stato !== "da_demolire");
    if (!muro || !Number.isFinite(misura.distanzaCm) || misura.distanzaCm <= 0 || distanza(muro.p1, muro.p2) < 1)
      throw new Error("Scegli una parete presente e una distanza positiva in centimetri.");
    return { muro, misura, disegnataCm: distanza(muro.p1, muro.p2) };
  });
  const prima = pareti[0], fattore = prima.misura.distanzaCm / prima.disegnataCm;
  const confronti = pareti.map(p => {
    const previstaCm = p.disegnataCm * fattore;
    const scartoCm = previstaCm - p.misura.distanzaCm;
    return { muroId: p.muro.id, disegnataCm: p.disegnataCm, rilevataCm: p.misura.distanzaCm,
      previstaCm, scartoCm, coerente: Math.abs(scartoCm) <= Math.max(1, p.misura.distanzaCm * .02) };
  });
  const discordanti = confronti.filter(c => !c.coerente);
  if (discordanti.length) return { documento: null, fattore, confronti };
  if ((livello.tavolaDwg || livello.ricalco?.bloccata) && Math.abs(fattore - 1) > .000001)
    throw new Error("La tavola è bloccata. Correggi l’unità del file originale per modificarne la scala.");
  const origine = prima.muro.p1;
  const ricalco = livello.ricalco && {
    ...livello.ricalco, x: origine.x + (livello.ricalco.x - origine.x) * fattore,
    y: origine.y + (livello.ricalco.y - origine.y) * fattore,
    larghezzaCm: livello.ricalco.larghezzaCm * fattore, calibrata: true,
  };
  const verificataIl = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Rome" });
  const riscontroScala: RiscontroScalaModello = { stato: "confermata", muroId: prima.muro.id, distanzaCm: prima.misura.distanzaCm, verificataIl };
  // Confermare una scala già corretta non deve alterare coordinate o provenienza delle misure.
  const documento = Math.abs(fattore - 1) < 1e-12
    ? { ...doc, livelli: doc.livelli.map(l => l.id === livelloId ? { ...l, ...(ricalco ? { ricalco: { ...l.ricalco!, calibrata: true } } : {}), riscontroScala } : l) }
    : scalaLivello(doc, livelloId, origine, origine, fattore, ricalco, riscontroScala);
  return { documento, fattore, confronti };
}
