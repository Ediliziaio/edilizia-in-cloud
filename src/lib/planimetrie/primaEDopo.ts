import { nomiAmbienti } from "@/lib/planimetrie/nomiAmbienti";
/**
 * Prima e dopo: i lavori che la pianta dice, stanza per stanza, con un costo di massima.
 *
 * Si confronta lo stato di fatto con una proposta dello stesso piano:
 * - pareti da demolire e nuove (mq = lunghezza × altezza), con prezzi diversi per tramezzi e
 *   pareti portanti o esterne;
 * - porte e finestre nuove, vani chiusi;
 * - sanitari, impianti, energia ed esterni nuovi o tolti, ai prezzi del listino della pianta;
 * - arredi nuovi (elencati, senza prezzo: sono forniture a parte);
 * - stanze che cambiano destinazione;
 * - linee impianti in più (metri stimati), per tutta la casa.
 * Ogni cosa va nella stanza del progetto dove cade (le pareti: la stanza da un lato o dall'altro).
 *
 * Quantità e prezzi sono quelli dello studio della variante, le stesse righe dell'editor e del
 * computo: qui cambia solo il modo di leggerle, stanza per stanza. Fino al 22/12/2026 questo foglio
 * aveva prezzi fissi suoi, e per la stessa pianta dava un totale diverso da quello dell'editor.
 */
import type { Apertura, Elemento, Livello, Locale, Muro, Origine, Planimetria, Proposta, Punto, StatoPianta } from "../../../shared/planimetrie/modello.ts";
import { NOMI_AREA, origineMisura, originePeggiore, type TipoArea } from "../../../shared/planimetrie/modello.ts";
import { areaPoligono, puntoNelPoligono } from "../../../shared/planimetrie/geometria.ts";
import { calcolaQuantita } from "../../../shared/planimetrie/quantita.ts";
import { LISTINO_IMPIANTI } from "./listinoImpianti";
import { eDaRimuovere, sanitariDaSpostare, studioVariante, type RigaStudio } from "./studioImmobiliare";
import { conPrezziProposti, type FontiPrezzi } from "./prezziProposti";
import { eNuovaCostruzione } from "./nuovaCostruzione";

export type GenereLavoro = "demolizione" | "costruzione" | "serramenti" | "impianti" | "arredi" | "esterni" | "uso" | "fornitura" | "posa";

export interface Lavoro {
  origineStudio?: string;
  genere: GenereLavoro;
  descrizione: string;
  quantita: number;
  unita: "mq" | "ml" | "n" | "mc" | "kg" | "l" | "a corpo";
  /** € per unità; null se non ha un prezzo (arredi, cambi d'uso). */
  prezzo: number | null;
  importo: number;
  /** Da dove viene il prezzo, come nello studio: «Listino aziendale», «Prezzo indicativo 2026, da confermare»… */
  fonte?: string;
  /** Manca una misura certa (scala, struttura o funzione da riscontrare): fuori dal totale, come nello studio. */
  daQuantificare?: boolean;
}

export interface LavoriStanza {
  stanza: string;
  lavori: Lavoro[];
  totale: number;
}

export type OggettoLavoro = {
  tipo: "muro" | "apertura" | "elemento" | "locale" | "area";
  id: string;
  vista?: "fatto" | "progetto";
};

interface DettaglioLavoro {
  oggetto: OggettoLavoro;
  operazione: string;
  origine: Origine;
  calcolo?: string;
}

export interface RiepilogoLavori {
  stanze: LavoriStanza[];
  totale: number;
  /** Quanti lavori in tutto (righe). */
  righe: number;
  /** Lavori dello studio ancora senza prezzo o senza misura: il totale non li comprende. */
  daCompletare: number;
}

const NOMI_GENERE: Record<GenereLavoro, string> = {
  demolizione: "Demolizioni", costruzione: "Murature", serramenti: "Porte e finestre", impianti: "Impianti",
  fornitura: "Fornitura pavimenti", posa: "Posa pavimenti", arredi: "Arredi", esterni: "Esterni", uso: "Destinazione",
};
export const nomeGenere = (g: GenereLavoro) => NOMI_GENERE[g];

/** Le linee di impianto, che non sono di una stanza sola. */
const TUTTA_LA_CASA = "Impianti, tutta la casa (stima)";
/** Quello che una parete si porta dietro: codice della riga di studio, genere, nome di questo foglio e unità. */
const INDOTTE_DEMOLIZIONE = [
  ["macerie", "demolizione", "Carico, trasporto e smaltimento delle macerie", "n"],
  ["ripristino", "costruzione", "Ripristino del pavimento nella traccia della parete demolita", "mq"],
] as const;
const INDOTTE_COSTRUZIONE = [
  ["intonaco", "costruzione", "Intonaco sulle due facce della nuova parete", "mq"],
  ["tinteggiatura", "costruzione", "Tinteggiatura delle due facce della nuova parete", "mq"],
  ["battiscopa", "costruzione", "Battiscopa ai piedi della nuova parete", "ml"],
] as const;

const arrot = (v: number) => Math.round(v * 100) / 100;
const lunghezza = (m: Muro) => Math.hypot(m.p2.x - m.p1.x, m.p2.y - m.p1.y);
const prezzoElemento = (tipo: string) => LISTINO_IMPIANTI.find((v) => v.id === `elementi:${tipo}.numero`) ?? null;
const metri = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 3 });

/** Il nome dell'elemento per l'elenco: dal listino se c'è, altrimenti il tipo leggibile. */
function nomeElemento(tipo: string): string {
  const v = prezzoElemento(tipo);
  if (v) return v.descrizione.split(",")[0];
  return tipo.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
}

/** La stanza dove cade un punto: prima quelle del progetto, poi quelle di oggi. */
function stanzaDi(p: Punto, progetto: Locale[], oggi: Locale[]): string | null {
  for (const l of progetto) if (l.contorno.length >= 3 && puntoNelPoligono(p, l.contorno)) return l.nome;
  for (const l of oggi) if (l.contorno.length >= 3 && puntoNelPoligono(p, l.contorno)) return l.nome;
  return null;
}

/** La stanza di una parete: si guarda appena di qua e appena di là dalla metà. */
export function stanzaDelMuro(m: Muro, progetto: Locale[], oggi: Locale[]): string | null {
  const l = lunghezza(m) || 1;
  const nx = -(m.p2.y - m.p1.y) / l, ny = (m.p2.x - m.p1.x) / l;
  const c = { x: (m.p1.x + m.p2.x) / 2, y: (m.p1.y + m.p2.y) / 2 };
  const d = Math.max(m.spessore, 10);
  return stanzaDi({ x: c.x + nx * d, y: c.y + ny * d }, progetto, oggi) ?? stanzaDi({ x: c.x - nx * d, y: c.y - ny * d }, progetto, oggi);
}

function puntoApertura(a: Apertura, muri: Muro[]): Punto | null {
  const m = muri.find((x) => x.id === a.muroId);
  if (!m) return null;
  const l = lunghezza(m) || 1;
  const t = (a.offset + a.larghezza / 2) / l;
  return { x: m.p1.x + (m.p2.x - m.p1.x) * t, y: m.p1.y + (m.p2.y - m.p1.y) * t };
}

/**
 * Le righe dello studio che contano un oggetto disegnato, nell'ordine in cui provarle. Con `misuraPropria`
 * la riga ha una misura sua (m² di piscina, moduli del campo fotovoltaico) e non un pezzo per ogni oggetto.
 */
export function righeDiOggetto(doc: Planimetria, livello: Livello, proposta: Proposta, oggetto: OggettoLavoro): { ids: string[]; misuraPropria: boolean } {
  const solo = (...ids: string[]) => ({ ids, misuraPropria: false });
  if (oggetto.tipo === "muro" || oggetto.tipo === "apertura") return solo(oggetto.id);
  const costruzione = eNuovaCostruzione(doc);
  if (oggetto.tipo === "area") {
    const area = (proposta.aree ?? livello.fatto.aree)?.find(a => a.id === oggetto.id);
    return { ids: area ? [`impianto-${livello.id}-esterni:${area.tipo}.superficie_mq`] : [], misuraPropria: costruzione };
  }
  if (oggetto.tipo !== "elemento") return solo();
  if (oggetto.vista === "fatto") {
    const e = livello.fatto.elementi.find(x => x.id === oggetto.id);
    if (!e) return solo();
    const origine = (id: string) => livello.fatto.locali.find(l => l.id === id)?.contorno;
    const dentro = (id: string) => { const c = origine(id); return !!c && puntoNelPoligono(e.posizione, c); };
    return solo(
      ...(proposta.spostamentiBagno ?? []).filter(s => sanitariDaSpostare(livello, s.origineId).some(x => x.id === e.id)).map(s => `bagno-${s.id}-rimozione`),
      ...(proposta.spostamentiCucina ?? []).filter(s => e.tipo === "cucina" && dentro(s.origineId)).map(s => `cucina-${s.id}-smontaggio`),
      `rimozione-${livello.id}-${e.tipo}`,
    );
  }
  const e = proposta.elementi.find(x => x.id === oggetto.id);
  if (!e) return solo();
  if (e.tipo === "campo_fotovoltaico") return { ids: [`impianto-${livello.id}-moduli-fotovoltaici`], misuraPropria: true };
  if (costruzione && /^(scala|scala_u|scala_chiocciola|pilastro|trave|solaio|piscina|idromassaggio|pergola)$/.test(e.tipo)) return { ids: [], misuraPropria: true };
  const locale = proposta.locali.find(l => l.id === e.localeId) ?? proposta.locali.find(l => puntoNelPoligono(e.posizione, l.contorno));
  return solo(
    ...(proposta.spostamentiBagno ?? []).filter(s => s.destinazioneId === locale?.id).map(s => `bagno-${s.id}-${e.tipo}`),
    `impianto-${livello.id}-elementi:nuovo:${e.tipo}.numero`,
    `accessorio:${e.tipo}:${locale?.id ?? livello.id}`,
  );
}

const UNITA_STUDIO: Record<RigaStudio["unita"], Lavoro["unita"]> = { "m²": "mq", "m³": "mc", m: "ml", cad: "n", "a corpo": "a corpo", kg: "kg", l: "l" };
const genereRiga = (r: RigaStudio): GenereLavoro => r.pavimento?.tipo ?? (r.id.startsWith("pacchetto-") && r.id.endsWith("-fornitura") ? "fornitura"
  : /^Demoliz/.test(r.fase) ? "demolizione" : r.fase === "Aperture" ? "serramenti" : r.fase === "Esterni" || /Sistemazioni esterne/.test(r.gruppo) ? "esterni"
    : /impiant|sanitar|ventilaz|climatizz|accessori/i.test(r.fase) ? "impianti" : "costruzione");

type RiceviMisura = (stanza: string, lavoro: Lavoro, dettaglio: DettaglioLavoro) => void;

/**
 * I lavori di un piano, stanza per stanza. Con `riceviMisura` (il computo) si raccolgono solo gli oggetti
 * del disegno con la loro geometria; senza, ogni lavoro prende quantità e prezzo dalla riga di studio che
 * lo conta e in fondo entrano le righe che nessun oggetto copre: il totale è quello dello studio.
 */
export function lavoriDaPianta(doc: Planimetria, livelloId: string, propostaId?: string, riceviMisura?: RiceviMisura, fonti?: FontiPrezzi): RiepilogoLavori {
  const livello: Livello | undefined = doc.livelli.find((l) => l.id === livelloId);
  const proposta = propostaId === undefined ? livello?.proposte[0] : livello?.proposte.find((p) => p.id === propostaId);
  if (!livello || !proposta) return { stanze: [], totale: 0, righe: 0, daCompletare: 0 };
  const distinti = (stato: StatoPianta) => {
    const nomi = nomiAmbienti(stato.locali);
    return { ...stato, locali: stato.locali.map(l => ({ ...l, nome: nomi.get(l.id)! })) };
  };
  const progetto = distinti(proposta);
  const studio = riceviMisura ? null : conPrezziProposti(studioVariante(doc, proposta.id).righe.filter(r => r.livelloId === livello.id && !r.aParte), fonti);
  return confronta(doc, livello, proposta, distinti(livello.fatto), progetto, studio, riceviMisura);
}

function confronta(doc: Planimetria, livello: Livello, proposta: Proposta, fatto: StatoPianta, progetto: StatoPianta, studio: RigaStudio[] | null, riceviMisura?: RiceviMisura): RiepilogoLavori {
  const perStanza = new Map<string, Lavoro[]>();
  const perId = new Map((studio ?? []).map(r => [r.id, r]));
  /** Quanto di ogni riga dello studio è già finito in un lavoro. */
  const usate = new Map<string, number>();
  const aggiungi = (stanza: string | null, lavoro: Lavoro, rigaId?: string) => {
    const nome = stanza ?? "Generale";
    const lista = perStanza.get(nome) ?? [];
    const omonimi = lavoro.origineStudio ? [] : lista.filter((x) => x.descrizione === lavoro.descrizione && x.unita === lavoro.unita && !x.origineStudio);
    // stessa cosa nella stessa stanza: si somma
    const uguale = omonimi.find((x) => x.prezzo === lavoro.prezzo && !x.daQuantificare === !lavoro.daQuantificare);
    if (uguale) { uguale.quantita = arrot(uguale.quantita + lavoro.quantita); uguale.importo = arrot(uguale.importo + lavoro.importo); }
    // stesso nome ma un altro prezzo (due vani chiusi di misura diversa): una riga sua, con la sua spunta «fatto»
    else lista.push(omonimi.length && rigaId ? { ...lavoro, origineStudio: rigaId } : lavoro);
    perStanza.set(nome, lista);
  };
  /** Il prezzo di una riga di studio; una quantità sospesa resta fuori dal totale, come nello studio. */
  const quotata = (r: RigaStudio, quantita: number) => {
    const sospesa = r.quantita === null || !!r.quantificazioneSospesa;
    const prezzo = !sospesa && r.prezzo?.unita === r.unita ? r.prezzo.importo : null;
    return { prezzo, importo: prezzo === null ? 0 : arrot(quantita * prezzo), ...(prezzo !== null ? { fonte: r.prezzo!.fonte } : {}), ...(sospesa ? { daQuantificare: true } : {}) };
  };
  const metti = (stanza: string | null, l: Pick<Lavoro, "genere" | "descrizione" | "quantita" | "unita">, dettaglio?: DettaglioLavoro, indotta?: string) => {
    const lavoro: Lavoro = { ...l, quantita: arrot(l.quantita), prezzo: null, importo: 0 };
    if (riceviMisura) {
      // Una copia: `aggiungi` somma i lavori uguali dentro il primo, e il computo si troverebbe il primo punto luce con quantità 2.
      if (dettaglio) riceviMisura(stanza ?? "Generale", { ...lavoro }, dettaglio);
      aggiungi(stanza, lavoro);
      return;
    }
    if (!dettaglio) { aggiungi(stanza, lavoro); return; }
    const { ids, misuraPropria } = indotta ? { ids: [indotta], misuraPropria: false } : righeDiOggetto(doc, livello, proposta, dettaglio.oggetto);
    if (misuraPropria) return; // la riga di studio entra in fondo, con la sua misura
    const candidate = ids.map(id => perId.get(id)).filter(r => !!r);
    const unica = !!indotta || dettaglio.oggetto.tipo === "muro" || dettaglio.oggetto.tipo === "apertura";
    if (unica) {
      const r = candidate[0];
      if (!r) { if (!indotta) aggiungi(stanza, lavoro); return; }
      usate.set(r.id, Infinity);
      const quantita = r.quantita ?? (indotta ? r.quantitaIndicativa ?? 0 : lavoro.quantita);
      if (r.quantita !== null && quantita <= 0) return;
      // Il vano chiuso si misura in m² nello studio e qui si legge «1»: stesso importo, chiave di sempre.
      const pezzi = lavoro.unita === "n" && r.unita === "m²";
      const q = quotata(r, quantita);
      aggiungi(stanza, { ...lavoro, ...q, quantita: pezzi || q.daQuantificare ? lavoro.quantita : arrot(quantita), prezzo: pezzi && q.prezzo !== null ? q.importo : q.prezzo }, r.id);
      return;
    }
    const r = candidate.find(x => UNITA_STUDIO[x.unita] === lavoro.unita && (x.quantita ?? 0) - (usate.get(x.id) ?? 0) >= lavoro.quantita - 0.011);
    if (!r) { if (!candidate.length) aggiungi(stanza, lavoro); return; }
    usate.set(r.id, (usate.get(r.id) ?? 0) + lavoro.quantita);
    aggiungi(stanza, { ...lavoro, ...quotata(r, lavoro.quantita) }, r.id);
  };
  const locProg = progetto.locali, locOggi = fatto.locali;

  // ─── pareti ───
  for (const m of progetto.muri) {
    if (m.stato !== "da_demolire" && m.stato !== "nuovo") continue;
    const mq = (lunghezza(m) * m.altezza) / 10_000;
    const portante = m.tipo !== "tramezzo";
    const stanza = stanzaDelMuro(m, locProg, locOggi);
    const dettaglio: DettaglioLavoro = {
      oggetto: { tipo: "muro", id: m.id }, operazione: `${m.stato}:${m.tipo}`,
      origine: originePeggiore(origineMisura(m, "lunghezza"), origineMisura(m, "altezza")),
      calcolo: `${metri.format(lunghezza(m) / 100)} m × ${metri.format(m.altezza / 100)} m`,
    };
    metti(stanza, m.stato === "da_demolire"
      ? { genere: "demolizione", descrizione: portante ? "Demolizione di muratura portante (con opere di sostegno)" : "Demolizione di tramezzo", quantita: mq, unita: "mq" }
      : { genere: "costruzione", descrizione: portante ? "Nuova muratura portante" : "Nuovo tramezzo (laterizio o cartongesso)", quantita: mq, unita: "mq" }, dettaglio);
    // Quello che la parete si porta dietro: il computo lo prende da sé dallo studio.
    if (riceviMisura) continue;
    for (const [codice, genere, descrizione, unita] of m.stato === "da_demolire" ? INDOTTE_DEMOLIZIONE : INDOTTE_COSTRUZIONE) {
      metti(stanza, { genere, descrizione, quantita: 0, unita }, dettaglio, `${m.id}-${codice}`);
    }
  }

  // ─── porte e finestre ───
  for (const a of progetto.aperture) {
    if (a.stato !== "nuovo" && a.stato !== "da_demolire") continue;
    const p = puntoApertura(a, progetto.muri);
    const m = progetto.muri.find((x) => x.id === a.muroId);
    const stanza = m ? stanzaDelMuro(m, locProg, locOggi) : p ? stanzaDi(p, locProg, locOggi) : null;
    const dettaglio: DettaglioLavoro = { oggetto: { tipo: "apertura", id: a.id }, operazione: `${a.stato}:${a.tipo}`, origine: a.origine };
    if (a.stato === "da_demolire" && m?.stato === "da_demolire") {
      // la parete va giù intera: il serramento si toglie, il vano non si chiude
      metti(stanza, { genere: "demolizione", descrizione: "Rimozione di un serramento (con la parete demolita)", quantita: 1, unita: "n" }, dettaglio);
    } else if (a.stato === "da_demolire") {
      metti(stanza, { genere: "serramenti", descrizione: "Chiusura di un vano (porta o finestra tolta)", quantita: 1, unita: "n" }, dettaglio);
    } else {
      const descr = { porta: "Nuova porta interna, con apertura del vano", finestra: "Nuova finestra, con apertura del vano", portafinestra: "Nuova portafinestra, con apertura del vano", varco: "Nuovo varco (apertura senza serramento)" }[a.tipo];
      metti(stanza, { genere: "serramenti", descrizione: descr, quantita: 1, unita: "n" }, dettaglio);
    }
  }

  // ─── sanitari, impianti, arredi ───
  const idOggi = new Set(fatto.elementi.map((e) => e.id));
  const idProg = new Set(progetto.elementi.filter((e) => e.stato !== "da_demolire").map((e) => e.id));
  const genereDi = (e: Elemento): GenereLavoro => {
    const v = prezzoElemento(e.tipo);
    if (v?.capitolo === "Esterni") return "esterni";
    return v ? "impianti" : "arredi";
  };
  for (const e of progetto.elementi) {
    if (e.stato === "da_demolire" || idOggi.has(e.id) && e.stato !== "nuovo") continue;
    const v = prezzoElemento(e.tipo);
    metti(stanzaDi(e.posizione, locProg, locOggi), { genere: genereDi(e), descrizione: v ? v.descrizione : `${nomeElemento(e.tipo)} (fornitura a parte)`, quantita: 1, unita: "n" },
      { oggetto: { tipo: "elemento", id: e.id }, operazione: `nuovo:${e.tipo}`, origine: e.origine });
  }
  for (const e of fatto.elementi) {
    // si toglie: conta come lavoro solo se è un impianto o un sanitario (gli arredi si spostano)
    if (idProg.has(e.id) || !eDaRimuovere(e.tipo)) continue;
    metti(stanzaDi(e.posizione, locOggi, locProg), { genere: "demolizione", descrizione: `Rimozione: ${nomeElemento(e.tipo).toLowerCase()}`, quantita: 1, unita: "n" },
      { oggetto: { tipo: "elemento", id: e.id, vista: "fatto" }, operazione: `rimozione:${e.tipo}`, origine: e.origine });
  }

  // ─── cambi d'uso ───
  for (const l of progetto.locali) {
    const prima = fatto.locali.find((x) => x.id === l.id);
    if (prima && prima.destinazione !== l.destinazione) {
      metti(l.nome, { genere: "uso", descrizione: `Da ${prima.destinazione} a ${l.destinazione}`, quantita: 1, unita: "n" });
    }
  }

  // ─── esterni ───
  const areeOggi = new Set((fatto.aree ?? []).map((a) => a.id));
  for (const a of progetto.aree ?? fatto.aree ?? []) {
    if (a.stato === "da_demolire" || a.tipo === "lotto" || areeOggi.has(a.id) && a.stato !== "nuovo") continue;
    const v = LISTINO_IMPIANTI.find((x) => x.id === `esterni:${a.tipo}.superficie_mq`);
    metti("Esterni", { genere: "esterni", descrizione: v?.descrizione ?? NOMI_AREA[a.tipo as TipoArea], quantita: areaPoligono(a.contorno) / 10_000, unita: "mq" },
      { oggetto: { tipo: "area", id: a.id }, operazione: `nuova:${a.tipo}`, origine: "stimata" });
  }

  if (riceviMisura) {
    // ─── linee impianti: i metri in più del progetto rispetto a oggi, solo per ricollegare le bozze di allora ───
    const q = calcolaQuantita(doc);
    for (const v of LISTINO_IMPIANTI) {
      if (!v.id.startsWith("impianti:")) continue;
      const oggi = q[`fatto:${v.id}`]?.valore ?? 0;
      const dopo = q[`progetto:${proposta.id}:${v.id}`]?.valore ?? 0;
      if (dopo - oggi > 0.5) metti(TUTTA_LA_CASA, { genere: "impianti", descrizione: v.descrizione, quantita: dopo - oggi, unita: v.unita });
    }
  } else {
    // ─── tutto il resto dello studio: linee, pavimento radiante, finiture, opere e dotazioni ───
    const nomi = new Map(progetto.locali.map(l => [l.id, l.nome]));
    for (const r of studio ?? []) {
      const usata = usate.get(r.id) ?? 0;
      if (usata === Infinity) continue;
      const sospesa = r.quantita === null || !!r.quantificazioneSospesa;
      const resto = sospesa ? r.quantitaIndicativa ?? 0 : arrot(r.quantita! - usata);
      if (!sospesa && resto < 0.011) continue;
      const linea = /^impianto-.+?-(impianti:.+)$/.exec(r.id)?.[1];
      const voce = linea ? LISTINO_IMPIANTI.find(v => v.id === linea) : undefined;
      const unita = UNITA_STUDIO[r.unita];
      // Le linee tengono nome e gruppo di sempre: le spunte «fatto» già salvate le riconoscono così.
      const base = voce ? { genere: "impianti" as const, descrizione: voce.descrizione, unita } : { genere: genereRiga(r), descrizione: r.descrizione, unita, origineStudio: r.id };
      const locale = r.riferimento?.tipo === "locale" ? nomi.get(r.riferimento.id) : undefined;
      aggiungi(voce ? TUTTA_LA_CASA : locale ?? (base.genere === "esterni" ? "Esterni" : null), { ...base, quantita: arrot(resto), ...quotata(sospesa ? { ...r, quantita: null } : r, resto) });
    }
  }

  const stanze = [...perStanza.entries()].map(([stanza, lavori]) => ({ stanza, lavori, totale: arrot(lavori.reduce((t, l) => t + l.importo, 0)) }));
  // prima le stanze vere, nell'ordine del progetto; in fondo esterni, impianti generali e il resto
  const ordine = (s: string) => { const i = progetto.locali.findIndex((l) => l.nome === s); return i >= 0 ? i : s === "Esterni" ? 1000 : s.startsWith("Impianti") ? 1001 : 1002; };
  stanze.sort((a, b) => ordine(a.stanza) - ordine(b.stanza));
  return { stanze, totale: arrot(stanze.reduce((t, s) => t + s.totale, 0)), righe: stanze.reduce((t, s) => t + s.lavori.length, 0),
    daCompletare: (studio ?? []).filter(r => r.quantita === null || r.prezzo?.unita !== r.unita).length };
}

/** La chiave di un lavoro, stabile fra un salvataggio e l'altro: stanza, descrizione, unità. */
export const chiaveLavoro = (stanza: string, l: Pick<Lavoro, "descrizione" | "unita" | "origineStudio">) => l.origineStudio ? "studio:" + l.origineStudio : `${stanza}|${l.descrizione}|${l.unita}`;

/**
 * Il lavoro come si legge sotto il titolo della sua stanza: «Posa pavimento · Soggiorno» diventa «Posa pavimento».
 * Solo a schermo e in stampa: la chiave delle spunte resta la descrizione intera.
 */
export const nomeNellaStanza = (descrizione: string, stanza: string) =>
  descrizione.split(" · ").filter((parte, i) => i === 0 || parte !== stanza).join(" · ");

/** Quanto è fatto: per stanza e in tutto, in euro e in percentuale dell'importo (i lavori senza prezzo contano 0). */
export function avanzamento(r: RiepilogoLavori, fatti: ReadonlySet<string>) {
  const stanze = r.stanze.map((s) => {
    const eseguito = s.lavori.filter((l) => fatti.has(chiaveLavoro(s.stanza, l))).reduce((t, l) => t + l.importo, 0);
    const fattiN = s.lavori.filter((l) => fatti.has(chiaveLavoro(s.stanza, l))).length;
    return { stanza: s.stanza, eseguito, percento: s.totale > 0 ? Math.round((eseguito / s.totale) * 100) : fattiN === s.lavori.length ? 100 : 0, fatti: fattiN, totali: s.lavori.length };
  });
  const eseguito = stanze.reduce((t, s) => t + s.eseguito, 0);
  const completati = stanze.reduce((n, s) => n + s.fatti, 0);
  const totali = stanze.reduce((n, s) => n + s.totali, 0);
  // Il 100% operativo è riservato all'ultima spunta, anche con più di 200 voci.
  const percentoLavori = totali ? (completati === totali ? 100 : Math.min(99, Math.round(100 * completati / totali))) : 0;
  return { stanze, eseguito, completati, totali, percentoLavori,
    percento: r.totale > 0 ? Math.round((eseguito / r.totale) * 100) : percentoLavori };

}

// Migliaia sempre separate («1.589 €»): in italiano i numeri di quattro cifre altrimenti restano attaccati.
export const euro = (v: number) => {
  const [intero, decimali] = v.toFixed(2).split(".");
  return intero.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + (decimali === "00" ? "" : "," + decimali) + " €";
};
const SIGLE: Record<Lavoro["unita"], string> = { mq: "m²", ml: "m", mc: "m³", n: "n.", kg: "kg", l: "l", "a corpo": "a corpo" };
export const scriviQuantita = (l: Lavoro) => `${l.quantita.toLocaleString("it-IT", { maximumFractionDigits: 2 })} ${SIGLE[l.unita]}`;

/**
 * Le due piante sullo stesso riquadro: il viewBox dell'una e dell'altra unito, così nel
 * confronto a cursore le pareti di oggi e quelle del progetto stanno una sopra l'altra.
 */
export function stessoRiquadro(a: string, b: string): [string, string] {
  const leggi = (s: string) => {
    const m = s.match(/viewBox="([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+)"/);
    return m ? m.slice(1).map(Number) : null;
  };
  const va = leggi(a), vb = leggi(b);
  if (!va || !vb) return [a, b];
  const x0 = Math.min(va[0], vb[0]), y0 = Math.min(va[1], vb[1]);
  const x1 = Math.max(va[0] + va[2], vb[0] + vb[2]), y1 = Math.max(va[1] + va[3], vb[1] + vb[3]);
  const vb2 = `viewBox="${x0} ${y0} ${x1 - x0} ${y1 - y0}"`;
  // misure in pixel proporzionali (1000 di larghezza): le immagini si sovrappongono identiche
  const dim = `width="1000" height="${Math.round((1000 * (y1 - y0)) / (x1 - x0))}"`;
  const rifai = (s: string) => s.replace(/width="[\d.]+mm" height="[\d.]+mm"/, dim).replace(/viewBox="[^"]+"/, vb2);
  return [rifai(a), rifai(b)];
}
