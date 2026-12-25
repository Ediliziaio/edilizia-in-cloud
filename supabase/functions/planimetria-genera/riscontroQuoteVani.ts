import { origineMisura } from "../../../shared/planimetrie/modello.ts";
import type { QuotaOcrVano } from "../../../shared/planimetrie/quoteOcr.ts";
import type { VerificaLettura } from "../../../shared/planimetrie/letturaTipi.ts";
import type { PiantaGenerata } from "./generazione.ts";
import type { CatenaQuoteAI, RispostaAI, VerificaDocumentoAI } from "./rispostaAI.ts";

type Estremo = [number, number];

function distanzaDalVano(q: QuotaOcrVano, da: Estremo, a: Estremo, sx: number, sy: number) {
  const dx = (a[0] - da[0]) * sx, dy = (a[1] - da[1]) * sy;
  const x = (q.x - da[0]) * sx, y = (q.y - da[1]) * sy;
  const lunghezza2 = dx * dx + dy * dy;
  if (!lunghezza2) return Infinity;
  const t = Math.max(0, Math.min(1, (dx * x + dy * y) / lunghezza2));
  return Math.hypot(x - t * dx, y - t * dy);
}

/** Confronta le scritte con le aperture sopravvissute alla verifica visiva.
 * La vicinanza serve a indirizzare il controllo e non modifica la geometria. */
export function controlliQuoteVani(g: PiantaGenerata, quote: QuotaOcrVano[], larghezza?: number | null, altezza?: number | null): VerificaLettura[] {
  if (!quote.length) return [];
  const sorgenti = new Map((g.generazione.aperture_sorgente ?? [])
    .filter(s => s.sistema === "immagine").map(s => [s.id, s]));
  const vani = g.planimetria.livelli.flatMap(l => l.fatto.aperture.flatMap(apertura => {
    const s = sorgenti.get(apertura.id);
    return s ? [{ apertura, livelloId: l.id, da: s.da, a: s.a }] : [];
  }));
  const lato = Math.min(larghezza ?? 0, altezza ?? 0);
  // Coordinate 0–1000 sui due assi. Il 3,5% del lato corto è il raggio massimo
  // per proporre un collegamento; nei vani affollati lasciamo la scelta al tecnico.
  const sx = (larghezza ?? 0) / lato, sy = (altezza ?? 0) / lato;
  const candidati = quote.map(q => lato > 0 ? vani.filter(v => distanzaDalVano(q, v.da, v.a, sx, sy) <= 35) : []);
  const controlli: VerificaLettura[] = [];
  for (const [i, q] of quote.entries()) {
    const id = `ocr-vano-${i + 1}`;
    const [w, h] = q.cm.split("/").map(Number);
    // La foto archiviata è la stessa immagine preparata inviata al modello.
    const zoneFoto = [{ x: Math.max(0, Math.min(0.96, q.x / 1000 - 0.02)),
      y: Math.max(0, Math.min(0.96, q.y / 1000 - 0.02)), larghezza: 0.04, altezza: 0.04 }];
    const zona = `${Math.round(q.x / 10)}% da sinistra, ${Math.round(q.y / 10)}% dall’alto`;
    const scritta = `Quota ${w} × ${h} cm sulla tavola (${zona}).`;
    const [v] = candidati[i];
    if (candidati[i].length !== 1 || candidati.some((c, j) => j !== i && c.includes(v))) {
      controlli.push({ id, tipo: "quota", zoneFoto, descrizione: `${scritta} Verifica a quale porta o finestra appartiene confrontando il disegno con l’originale.` });
      continue;
    }
    for (const [campo, cm] of [["larghezza", w], ["altezza", h]] as const) {
      const disegnata = v.apertura[campo];
      const concorde = Math.abs(disegnata - cm) <= 0.5;
      if (concorde && origineMisura(v.apertura, campo) === "da_documento") continue;
      controlli.push({ id: `${id}-${campo}`, tipo: "quota", zoneFoto, descrizione: `${scritta} Controlla la ${campo} del vano vicino: sul disegno è ${Number(disegnata.toFixed(1))} cm.`,
        riferimento: { livelloId: v.livelloId, oggettoId: v.apertura.id, tipo: "apertura", campo },
        valoriLettiCm: [cm], esitoQuota: concorde ? "compatibile" : "discordante" });
    }
  }
  return controlli;
}

// ── Catene di quote lungo una parete (schizzi a mano) ───────────────────────
//
// Sugli schizzi di cantiere la porta si quota così: «70 / 8 / 83 / 8 / 23».
// Gli 8 sono gli stipiti e stanno DENTRO l'83 (il vano nel muro): 70 + 83 + 23
// = 176 ≈ 175 di parete. Chi somma tutto ottiene 192 e conclude che la catena è
// sbagliata. Il conto si fa qui, a codice: il modello trascrive i numeri
// nell'ordine, senza interpretarli.

export interface LetturaCatena {
  /** piana: tutti i tratti in fila. stipiti_nel_vano: le quote piccole accanto al vano gli stanno dentro. */
  lettura: "piana" | "stipiti_nel_vano";
  /** I tratti che in fila fanno la parete. */
  tratti: number[];
  somma: number;
  /** La somma di tutti i numeri scritti, stipiti compresi. */
  sommaPiana: number;
  /** Solo con gli stipiti nel vano: dove comincia il vano, quanto è largo nel muro e quanto resta di luce. */
  vano?: { inizio_cm: number; lordo_cm: number; netto_cm: number; stipiti_cm: number[] };
}

const STIPITE_MASSIMO_CM = 15;
const VANO_MINIMO_CM = 40;
const cent = (n: number) => Math.round(n * 10) / 10;

/** Quanto può scostarsi una catena misurata a mano dalla parete: 1,5 cm o l'1%. */
export const tolleranzaCatena = (lunghezzaParete: number) => Math.max(1.5, lunghezzaParete * 0.01);

export function riscontraCatena(valori: number[], lunghezzaParete: number): LetturaCatena | null {
  if (valori.length < 2 || !(lunghezzaParete > 0)) return null;
  const tol = tolleranzaCatena(lunghezzaParete);
  const sommaPiana = cent(valori.reduce((s, v) => s + v, 0));
  if (Math.abs(sommaPiana - lunghezzaParete) <= tol) return { lettura: "piana", tratti: [...valori], somma: sommaPiana, sommaPiana };
  let migliore: LetturaCatena | null = null;
  for (let k = 0; k < valori.length; k++) {
    if (valori[k] < VANO_MINIMO_CM) continue;
    const dentro = [k - 1, k + 1].filter((i) => i >= 0 && i < valori.length && valori[i] <= STIPITE_MASSIMO_CM && valori[i] * 3 < valori[k]);
    if (!dentro.length) continue;
    const stipiti = dentro.map((i) => valori[i]);
    const netto = cent(valori[k] - stipiti.reduce((s, v) => s + v, 0));
    const tratti = valori.filter((_, i) => !dentro.includes(i));
    const somma = cent(tratti.reduce((s, v) => s + v, 0));
    if (netto < 30 || Math.abs(somma - lunghezzaParete) > tol) continue;
    const inizio = cent(valori.slice(0, k).reduce((s, v, i) => s + (dentro.includes(i) ? 0 : v), 0));
    const candidata: LetturaCatena = { lettura: "stipiti_nel_vano", tratti, somma, sommaPiana, vano: { inizio_cm: inizio, lordo_cm: valori[k], netto_cm: netto, stipiti_cm: stipiti } };
    if (!migliore || stipiti.length > (migliore.vano?.stipiti_cm.length ?? 0)) migliore = candidata;
  }
  return migliore;
}

const scrivi = (n: number) => String(cent(n)).replace(".", ",");
const numeroNelTesto = (testo: string, n: number) => new RegExp(`(^|[^\\d,.])${String(cent(n)).replace(".", "[.,]")}(?![\\d]|[.,]\\d)`).test(testo);
const DISCORDANZA = /non\s+(?:è\s+)?concili|incoeren|non\s+(?:è\s+)?coeren|non\s+torn|discord|incompatibil|provvisori/i;

/** Gli spigoli di un lato del locale, in centimetri lungo la catena. */
function livelliDelLato(contorno: RispostaAI["locali"][number]["contorno"], parete: CatenaQuoteAI["parete"]): number[] {
  const n = contorno.length;
  const verso = Math.sign(contorno.reduce((s, p, i) => { const q = contorno[(i + 1) % n]; return s + p[0] * q[1] - q[0] * p[1]; }, 0));
  const k = parete === "alto" || parete === "basso" ? 0 : 1;
  const livelli = new Set<number>();
  contorno.forEach((p, i) => {
    const q = contorno[(i + 1) % n];
    const fuori = k === 0 ? -(q[0] - p[0]) * verso : (q[1] - p[1]) * verso;
    if (parete === "basso" || parete === "destra" ? fuori > 0.001 : fuori < -0.001) { livelli.add(cent(p[k] * 100)); livelli.add(cent(q[k] * 100)); }
  });
  return [...livelli];
}

/**
 * Una catena torna se la sua somma va da uno spigolo a un altro di QUEL lato del locale, anche passando
 * per più tratti rientrati. Gli spigoli del lato opposto non contano: in un bagno a L vero un rientro a
 * sinistra faceva tornare per caso una catena di destra sbagliata di 34,5 cm.
 */
function tornaSulLato(contorno: RispostaAI["locali"][number]["contorno"], parete: CatenaQuoteAI["parete"], valori: number[]): boolean {
  const livelli = livelliDelLato(contorno, parete);
  const somma = valori.reduce((t, v) => t + v, 0);
  return livelli.some((a) => livelli.some((b) => b > a && (Math.abs(b - a - somma) <= Math.max(5, tolleranzaCatena(b - a)) || !!riscontraCatena(valori, b - a))));
}

/**
 * La catena sembra tornare solo perché salta il pezzo in fondo, che però è proprio la sua ultima quota:
 * 103,5 + 60 + 185 + 35 = 383,5 contro 386,5 disegnati SENZA il rientro da 35. Quel 35 è già contato:
 * la catena copre tutto il lato, e il disegno è più lungo.
 */
function saltaUnTrattoGiaContato(contorno: RispostaAI["locali"][number]["contorno"], parete: CatenaQuoteAI["parete"], valori: number[]): boolean {
  const livelli = livelliDelLato(contorno, parete);
  if (livelli.length < 3) return false;
  const min = Math.min(...livelli), max = Math.max(...livelli);
  const somma = valori.reduce((t, v) => t + v, 0);
  if (Math.abs(max - min - somma) <= Math.max(5, tolleranzaCatena(max - min))) return false;
  const vicino = (a: number, b: number) => Math.abs(b - a - somma) <= Math.max(5, tolleranzaCatena(b - a));
  return livelli.some((l) => (vicino(min, l) && Math.abs(max - l - valori[valori.length - 1]) <= 1) || (vicino(l, max) && Math.abs(l - min - valori[0]) <= 1));
}

const SANITARI_CON_ASSE = ["wc", "bidet", "lavabo", "lavatrice"];
const PUNTI_CON_ASSE = ["scarico", "colonna_scarico", "punto_acqua", "attacco_lavatrice"];
const OPPOSTA = { alto: "basso", basso: "alto", sinistra: "destra", destra: "sinistra" } as const;

const PARLA_DEL_DISEGNO = /contorno|disegn|\busat[oa]\b|ricavat|dedott|calcolat/i;

/**
 * Tolta una quota, i lati che la contenevano sono più corti, ma le frasi del modello citano ancora la misura
 * di prima: «Tratto sinistro scritto 185; nel contorno è stato usato 223» quando il lato ormai è 188,5
 * (lettura vera del 23/12/2026). Il numero si aggiorna solo dove la frase parla del disegno: su quel foglio
 * 223 è anche l'altezza delle piastrelle.
 */
function aggiornaFrasi(contorno: RispostaAI["locali"][number]["contorno"], k: 0 | 1, sposta: (x: number) => number, tolta: number, scritte: number[]) {
  const lunghezze = contorno.map((p, i) => {
    const q = contorno[(i + 1) % contorno.length];
    return { prima: cent(Math.abs(q[k] - p[k]) * 100), dopo: cent(Math.abs(sposta(q[k]) - sposta(p[k])) * 100) };
  });
  const uguale = (a: number, b: number) => Math.abs(a - b) <= 0.5;
  // Un numero scritto sul foglio, o lungo come un lato rimasto com'era, può parlare d'altro: non si tocca.
  const lati = lunghezze.filter((x) => !uguale(x.prima, x.dopo) && !scritte.some((n) => uguale(n, x.prima)) && !lunghezze.some((y) => uguale(y.prima, y.dopo) && uguale(y.prima, x.prima)));
  const adesso = (n: number) => lati.find((x) => Math.abs(x.prima - n) < 0.05)?.dopo;
  /** null: la frase spiegava la somma sbagliata, e quella ora la racconta la nota della correzione. */
  const frase = (testo: string): string | null => {
    if (numeroNelTesto(testo, tolta) && lati.some((x) => numeroNelTesto(testo, x.prima))) return null;
    // Un passaggio solo: un lato accorciato può diventare lungo quanto un altro lo era prima.
    return testo.split(/([;.]\s+)/).map((pezzo) => (PARLA_DEL_DISEGNO.test(pezzo)
      ? pezzo.replace(/(^|[^\d,.])(\d+(?:[.,]\d+)?)(?!\d|[.,]\d)/g, (tutto, davanti: string, n: string) => {
        const nuova = adesso(Number(n.replace(",", ".")));
        return nuova === undefined ? tutto : davanti + scrivi(nuova);
      }) : pezzo)).join("");
  };
  const verifica = (v: VerificaDocumentoAI): VerificaDocumentoAI[] => {
    const descrizione = frase(v.descrizione);
    if (descrizione === null) return [];
    if (descrizione === v.descrizione) return [v];
    const valori = [...new Set(v.valori_cm.map((n) => adesso(n) ?? n))];
    // La misura scritta e quella disegnata ora coincidono: non c'è più niente da chiedere.
    return valori.length === 1 && v.valori_cm.length > 1 ? [] : [{ ...v, descrizione, valori_cm: valori }];
  };
  return { frase, verifica };
}

/**
 * L'asse di un sanitario sommato come un pezzo di muro. Caso vero (bagno a L, 22/12/2026, AI dell'app):
 * a destra 150 + 64 + 59 + 67 + 34,5 + 47 = 421,5, a sinistra 383,5. Il 34,5 è la distanza del WC, scritta
 * dentro il tratto da 67: senza, la destra fa 387 e i due lati tornano.
 * Il disegno si accorcia solo se tutto concorda: un locale solo, il disegno lungo quanto la catena sbagliata,
 * UNA sola quota interna che fa tornare i due lati, un sanitario lì accanto, nessuna porta o finestra di
 * mezzo. Resta comunque da confermare. In ogni altro caso non si tocca niente.
 */
export function togliAsseSommato(r: RispostaAI): { risposta: RispostaAI; note: string[] } {
  const invariata = { risposta: r, note: [] as string[] };
  const l = r.locali[0];
  if (r.sistema !== "metri" || r.locali.length !== 1 || l.contorno.length < 3) return invariata;
  const somma = (v: number[]) => cent(v.reduce((t, n) => t + n, 0));
  for (const k of [0, 1] as const) {
    const valoriAsse = l.contorno.map((p) => p[k] * 100);
    const min = Math.min(...valoriAsse), totale = cent(Math.max(...valoriAsse) - min);
    const catene = (r.catene_quote ?? []).filter((c) => (k === 0 ? ["alto", "basso"] : ["sinistra", "destra"]).includes(c.parete));
    for (const lunga of catene) {
      const corta = catene.find((c) => c.parete === OPPOSTA[lunga.parete] && somma(c.valori_cm) >= totale * 0.75);
      if (!corta || Math.abs(somma(lunga.valori_cm) - totale) > 2) continue;
      // Se il modello ha trascritto la catena dal fondo, gli spigoli del lato lo dicono.
      const livelli = livelliDelLato(l.contorno, lunga.parete).map((x) => x - min);
      const agganci = (v: number[]) => v.slice(0, -1).filter((_, i) => livelli.some((x) => Math.abs(x - somma(v.slice(0, i + 1))) <= 1)).length;
      const alContrario = [...lunga.valori_cm].reverse();
      const valori = agganci(alContrario) > agganci(lunga.valori_cm) ? alContrario : lunga.valori_cm;
      const candidati = valori.flatMap((v, i) => (i > 0 && i < valori.length - 1 && v >= 10
        && Math.abs(somma(valori) - v - somma(corta.valori_cm)) <= 5 && Math.max(valori[i - 1], valori[i + 1]) > v ? [i] : []));
      if (candidati.length !== 1) continue;
      const i = candidati[0], v = valori[i];
      const b0 = (min + somma(valori.slice(0, i))) / 100, b1 = b0 + v / 100;
      const muro = lunga.parete === "destra" || lunga.parete === "basso" ? Math.max(...l.contorno.map((p) => p[1 - k])) : Math.min(...l.contorno.map((p) => p[1 - k]));
      const vicino = (lungo: number, traverso: number) => lungo >= b0 - 0.8 && lungo <= b1 + 0.8 && Math.abs(traverso - muro) <= 0.6;
      const centro = (e: { riquadro: number[] }, asse: 0 | 1) => (e.riquadro[asse] + e.riquadro[asse + 2]) / 2;
      const sanitari = (r.elementi ?? []).filter((e) => SANITARI_CON_ASSE.includes(e.tipo) && vicino(centro(e, k), centro(e, k === 0 ? 1 : 0)));
      const punti = (r.punti_impianto ?? []).filter((p) => PUNTI_CON_ASSE.includes(p.tipo) && vicino(p.posizione[k], p.posizione[1 - k]));
      if (!sanitari.length && !punti.length) continue;
      if (r.aperture.some((a) => Math.min(a.da[k], a.a[k]) < b1 - 0.001 && Math.max(a.da[k], a.a[k]) > b0 + 0.001)) continue;

      const sposta = (x: number) => (x <= b0 ? x : x >= b1 ? Math.round((x - v / 100) * 10000) / 10000 : b0);
      const punto = (p: Estremo): Estremo => (k === 0 ? [sposta(p[0]), p[1]] : [p[0], sposta(p[1])]);
      const contorno = l.contorno.map((p) => punto(p)).filter((p, j, tutti) => { const q = tutti[(j + 1) % tutti.length]; return Math.abs(p[0] - q[0]) > 0.0005 || Math.abs(p[1] - q[1]) > 0.0005; });
      const senza = valori.filter((_, j) => j !== i);
      if (contorno.length < 4 || !tornaSulLato(contorno, lunga.parete, senza) || !tornaSulLato(contorno, corta.parete, corta.valori_cm) || saltaUnTrattoGiaContato(contorno, corta.parete, corta.valori_cm)) continue;

      // L'asse sta dentro il tratto accanto: quello dove il sanitario è disegnato, o il più lungo.
      const disegnato = sanitari.length ? centro(sanitari[0], k) : punti[0].posizione[k];
      const prima = valori[i - 1] > v && (valori[i + 1] <= v || disegnato <= (b0 + b1) / 2);
      const asse = prima ? b0 - v / 100 : b0 + v / 100;
      const elementi = r.elementi?.map((e) => {
        const c = centro(e, k);
        const di = e === sanitari[0] && sanitari.length === 1 ? asse - c : c >= b1 ? -v / 100 : c > b0 ? b0 - c : 0;
        const q = [...e.riquadro] as typeof e.riquadro;
        q[k] += di; q[k + 2] += di;
        const { verticiIngombro, ...resto } = e;
        return { ...resto, riquadro: q, ...(verticiIngombro ? { verticiIngombro: verticiIngombro.map((p): Estremo => (k === 0 ? [p[0] + di, p[1]] : [p[0], p[1] + di])) } : {}) };
      });
      const misura = k === 0 ? "larghezza" : "profondità";
      const nuova = somma(senza);
      const nota = `${l.nome}: la quota ${scrivi(v)} ${lunga.parete === "alto" ? "in alto" : lunga.parete === "basso" ? "in basso" : `a ${lunga.parete}`} è la distanza di un sanitario, non un pezzo di parete. L'ho tolta: la ${misura} passa da ${scrivi(totale)} a ${scrivi(nuova)} cm (lato opposto ${scrivi(somma(corta.valori_cm))}).`;
      const parlaDelVecchio = (x: string) => numeroNelTesto(x, somma(lunga.valori_cm)) && DISCORDANZA.test(x);
      const frasi = aggiornaFrasi(l.contorno, k, sposta, v, catene.flatMap((c) => c.valori_cm));
      return { note: [nota], risposta: { ...r,
        locali: [{ ...l, contorno, misure_lette: false }],
        aperture: r.aperture.map((a) => ({ ...a, da: punto(a.da), a: punto(a.a) })),
        quote: r.quote.map((q) => ({ ...q, da: punto(q.da), a: punto(q.a) })),
        ...(elementi ? { elementi } : {}),
        ...(r.aree ? { aree: r.aree.map((x) => ({ ...x, contorno: x.contorno.map((p) => punto(p)) })) } : {}),
        ...(r.muretti ? { muretti: r.muretti.map((m) => ({ ...m, da: punto(m.da), a: punto(m.a) })) } : {}),
        ...(r.punti_impianto ? { punti_impianto: r.punti_impianto.map((p) => ({ ...p, posizione: punto(p.posizione) })) } : {}),
        catene_quote: r.catene_quote!.map((c) => (c === lunga ? { ...c, valori_cm: senza } : c)),
        avvisi: (r.avvisi ?? []).filter((x) => !parlaDelVecchio(x)).map(frasi.frase).filter((x): x is string => x !== null),
        verifiche_documento: [
          ...(r.verifiche_documento ?? []).filter((x) => !(x.campo === (k === 0 ? "larghezza" : "profondita") && x.valori_cm.some((n) => Math.abs(n - totale) <= 0.5))).flatMap(frasi.verifica),
          { descrizione: nota, locale_nome: l.nome, piano: l.piano ?? null, apertura_indice: null, campo: k === 0 ? "larghezza" as const : "profondita" as const, ambito_misura: "totale_locale" as const,
            valori_cm: [...new Set([nuova, somma(corta.valori_cm), totale])] },
        ],
      } };
    }
  }
  return invariata;
}

/**
 * Riscontra le catene trascritte dal modello con la parete del locale. Dove gli stipiti
 * stanno nel vano, il vano prende posizione e larghezza dalla catena, la porta la sua luce
 * netta, e l'avviso di «catena incoerente» nato dalla somma di tutto viene tolto.
 * Dove una catena non torna in nessuno dei due modi, lo dice.
 */
export function applicaCateneQuote(r: RispostaAI): { risposta: RispostaAI; note: string[] } {
  const catene = r.catene_quote ?? [];
  if (r.sistema !== "metri" || !catene.length) return { risposta: r, note: [] };
  const aperture = r.aperture.map((a) => ({ ...a }));
  let avvisi = [...(r.avvisi ?? [])];
  let verifiche = [...(r.verifiche_documento ?? [])];
  const note: string[] = [];
  for (const c of catene) {
    const locale = r.locali.find((l) => c.locale_nome && l.nome.toLowerCase() === c.locale_nome.toLowerCase()) ?? (r.locali.length === 1 ? r.locali[0] : null);
    if (!locale || locale.contorno.length < 3) continue;
    const orizzontale = c.parete === "alto" || c.parete === "basso";
    // I lati del contorno paralleli alla catena, dal più esterno sul lato indicato.
    const lati = locale.contorno.map((p, i) => [p, locale.contorno[(i + 1) % locale.contorno.length]] as const)
      .filter(([p, q]) => (orizzontale ? Math.abs(q[1] - p[1]) <= 0.02 && Math.abs(q[0] - p[0]) > 0.2 : Math.abs(q[0] - p[0]) <= 0.02 && Math.abs(q[1] - p[1]) > 0.2))
      .map(([p, q]) => ({
        fisso: orizzontale ? (p[1] + q[1]) / 2 : (p[0] + q[0]) / 2,
        da: orizzontale ? Math.min(p[0], q[0]) : Math.min(p[1], q[1]),
        a: orizzontale ? Math.max(p[0], q[0]) : Math.max(p[1], q[1]),
      }))
      .sort((x, y) => (c.parete === "alto" || c.parete === "sinistra" ? x.fisso - y.fisso : y.fisso - x.fisso));
    if (!lati.length) continue;
    const riscontri = lati.map((lato) => ({ lato, lettura: riscontraCatena(c.valori_cm, cent((lato.a - lato.da) * 100)) }));
    const buono = riscontri.find((x) => x.lettura);
    if (!buono?.lettura) {
      // Corre lungo più tratti rientrati e torna: niente da rimisurare.
      if (tornaSulLato(locale.contorno, c.parete, c.valori_cm)) continue;
      const somma = cent(c.valori_cm.reduce((s, v) => s + v, 0));
      // il lato a cui la catena somiglia di più
      const parete = cent(lati.map((l) => (l.a - l.da) * 100).reduce((m, L) => (Math.abs(L - somma) < Math.abs(m - somma) ? L : m)));
      // Una catena lontanissima dalla lunghezza del lato non riguarda quel lato (in un bagno a L corre
      // lungo più tratti allineati): non è un errore di misura, e dirlo confonderebbe.
      const stipiti = c.valori_cm.filter((v, i) => v <= 15 && i > 0 && i < c.valori_cm.length - 1).reduce((s, v) => s + v, 0);
      if (Math.min(...lati.map((l) => { const L = (l.a - l.da) * 100; return Math.min(Math.abs(somma - L), Math.abs(somma - stipiti - L)) - Math.max(20, L * 0.15); })) > 0) continue;
      note.push(`La catena di quote ${c.valori_cm.map(scrivi).join(" / ")} non torna con la parete di ${scrivi(parete)} cm, né sommando tutto (${scrivi(somma)} cm) né contando gli stipiti dentro il vano: va rimisurata.`);
      continue;
    }
    const { lato, lettura } = buono;
    if (lettura.lettura !== "stipiti_nel_vano" || !lettura.vano) continue;
    const sulLato = (a: typeof aperture[number]) => {
      const mx = (a.da[0] + a.a[0]) / 2, my = (a.da[1] + a.a[1]) / 2;
      const lungo = orizzontale ? mx : my, traverso = orizzontale ? my : mx;
      return Math.abs(traverso - lato.fisso) <= 0.06 && lungo >= lato.da - 0.02 && lungo <= lato.a + 0.02;
    };
    const candidati = c.apertura_indice && aperture[c.apertura_indice - 1] ? [aperture[c.apertura_indice - 1]] : aperture.filter(sulLato);
    const dentroIlVano = candidati.filter((a) => {
      const m = orizzontale ? (a.da[0] + a.a[0]) / 2 : (a.da[1] + a.a[1]) / 2;
      const inizio = lato.da + lettura.vano!.inizio_cm / 100;
      return m >= inizio - 0.1 && m <= inizio + lettura.vano!.lordo_cm / 100 + 0.1;
    });
    const scelti = dentroIlVano.length ? dentroIlVano : candidati;
    const v = lettura.vano;
    const frase = `Catena ${c.valori_cm.map(scrivi).join(" / ")}: gli stipiti da ${v.stipiti_cm.map(scrivi).join(" e ")} cm stanno dentro il vano da ${scrivi(v.lordo_cm)} cm (${lettura.tratti.map(scrivi).join(" + ")} = ${scrivi(lettura.somma)} cm su una parete di ${scrivi((lato.a - lato.da) * 100)} cm). Vano nel muro ${scrivi(v.lordo_cm)} cm, luce netta ${scrivi(v.netto_cm)} cm.`;
    if (scelti.length === 1) {
      const ap = scelti[0];
      const p0 = Math.round((lato.da + v.inizio_cm / 100) * 10000) / 10000;
      const p1 = Math.round((lato.da + (v.inizio_cm + v.lordo_cm) / 100) * 10000) / 10000;
      const k = orizzontale ? 0 : 1;
      const invertita = ap.da[k] > ap.a[k];
      const estremo = (p: number): [number, number] => (orizzontale ? [p, lato.fisso] : [lato.fisso, p]);
      ap.da = estremo(invertita ? p1 : p0);
      ap.a = estremo(invertita ? p0 : p1);
      ap.larghezza_da_catena = true;
      if (ap.tipo === "porta") ap.luce_netta_cm = v.netto_cm;
      note.push(frase);
    } else {
      note.push(`${frase} Non ho capito a quale apertura si riferisce: controllane posizione e larghezza.`);
    }
    // L'incoerenza segnalata dal modello veniva dalla somma di tutti i numeri: non c'è più.
    avvisi = avvisi.filter((a) => !(numeroNelTesto(a, lettura.sommaPiana) && DISCORDANZA.test(a)));
    verifiche = verifiche.filter((x) => !x.valori_cm.some((n) => Math.abs(n - lettura.sommaPiana) < 0.05));
  }
  return { risposta: { ...r, aperture, avvisi, verifiche_documento: verifiche }, note };
}

/**
 * La somma di una catena contro il contorno disegnato, per tutta la larghezza o la profondità del locale.
 * Caso vero (bagno a L, 19/12/2026): a destra 150 + 64 + 59 + 67 + 47 = 387, disegnato 421,5 perché l'asse
 * del WC, scritto dentro il tratto da 67, era stato sommato come un altro pezzo di muro. Le due catene
 * erano sul foglio e nessuno le confrontava. Qui non si sceglie: il locale diventa da verificare.
 */
export function confrontaCateneTotali(r: RispostaAI): { risposta: RispostaAI; discordanze: string[] } {
  if (r.sistema !== "metri" || !r.catene_quote?.length) return { risposta: r, discordanze: [] };
  const discordanze: string[] = [];
  const verifiche = [...(r.verifiche_documento ?? [])];
  const locali = r.locali.map((l) => {
    if (l.contorno.length < 3) return l;
    let discorde = false;
    for (const asse of [0, 1] as const) {
      const livelli = [...new Set(l.contorno.map((p) => cent(p[asse] * 100)))];
      const totale = cent(Math.max(...livelli) - Math.min(...livelli));
      const catene = r.catene_quote!.filter((c) => (asse === 0 ? ["alto", "basso"] : ["sinistra", "destra"]).includes(c.parete)
        && (c.locale_nome ? c.locale_nome.toLowerCase() === l.nome.toLowerCase() : r.locali.length === 1));
      const fuori = catene.flatMap((c) => {
        const somma = cent(c.valori_cm.reduce((t, v) => t + v, 0));
        if (tornaSulLato(l.contorno, c.parete, c.valori_cm) && !saltaUnTrattoGiaContato(l.contorno, c.parete, c.valori_cm)) return [];
        return somma >= totale * 0.75 ? [{ parete: c.parete, somma, testo: `${c.valori_cm.map(scrivi).join(" + ")} = ${scrivi(somma)} cm` }] : [];
      });
      if (!fuori.length) continue;
      discorde = true;
      const misura = asse === 0 ? "larghezza" : "profondità";
      const descrizione = `${l.nome}: la ${misura} disegnata è ${scrivi(totale)} cm, ma sul foglio ${fuori.map((f) => `la catena ${f.parete === "alto" ? "in alto" : f.parete === "basso" ? "in basso" : `a ${f.parete}`} fa ${f.testo}`).join(" e ")}. Forse una quota è stata contata due volte: controlla prima di usare le misure.`;
      discordanze.push(descrizione);
      verifiche.push({ descrizione, locale_nome: l.nome, piano: l.piano ?? null, apertura_indice: null, campo: asse === 0 ? "larghezza" : "profondita", ambito_misura: "totale_locale", valori_cm: [...new Set([totale, ...fuori.map((f) => f.somma)])] });
    }
    return discorde ? { ...l, misure_lette: false } : l;
  });
  return { risposta: { ...r, locali, verifiche_documento: verifiche }, discordanze };
}
