/**
 * Le tavole di un progetto esecutivo (abachi di pareti e controsoffitti) lette senza AI (23/12/2026).
 *
 * Una tavola tecnica porta tre cose utili a un preventivo: la tabella dei locali, la legenda dei tipi
 * («PAR 01 - parete divisoria…») e la pianta, dove ogni tipo ha il colore della legenda. Da qui si
 * ricavano le misure. Restano letture da confermare: quando scala, colore o numero non bastano a
 * decidere, la misura non si dà oppure resta «in comune» fra i tipi possibili. Mai un numero a caso.
 *
 * Coordinate in punti PDF, origine in alto a sinistra; per i testi `y` è la linea di base.
 */
export type TestoTavola = { t: string; x: number; y: number; w: number; h: number };
export type FormaTavola = { colore: string; x0: number; y0: number; x1: number; y1: number; area: number };
/** `passo`: punti PDF per pixel. */
export type RasterTavola = { larghezza: number; altezza: number; passo: number; dati: Uint8ClampedArray };
export type LocaleTavola = { codice: string; nome: string; area: number | null; altezza: number | null };
export type TipoTavola = { codice: string; descrizione: string; codiciPrezzo: string[]; spessoreCm: number | null; altezzaCm: number | null; sigla: string | null };
/** Più tipi = tratti in comune: il disegno non dice quale dei due sia. */
export type MisuraTavola = { tipi: string[]; metri: number | null; metriTratteggiati: number | null; mq: number | null; pezzi: number | null; approssimato: boolean };
export type TavolaTecnica = {
  version: 1; id: string; name: string; size: number; page: number; titolo: string;
  scala: number | null; scalaDa: "barra" | "scritta" | null;
  locali: LocaleTavola[]; tipi: TipoTavola[]; misure: MisuraTavola[]; avvisi: string[];
};
export const TAVOLE_MAX = 12;
const PUNTI_PER_METRO = 72 / 0.0254;
const SCALE = [10, 20, 25, 50, 75, 100, 125, 150, 200, 250, 500, 1000];

const numero = (s: string) => Number(s.replace(",", "."));
const centro = (t: TestoTavola) => t.x + t.w / 2;
const mediana = (v: number[]) => { const s = [...v].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const arrotonda = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const pulito = (s: string) => s.replace(/\s+/g, " ").trim();

// ── Locali ────────────────────────────────────────────────────────────────────
const CODICE_LOCALE = /^(?=.*\d)[A-Z0-9][A-Z0-9 .-]{0,11}$/;
type LocalePosto = LocaleTavola & { testo: TestoTavola };
function trovaLocali(testi: readonly TestoTavola[]): LocalePosto[] {
  const trovati = new Map<string, LocalePosto>();
  for (const t of testi) {
    const codice = pulito(t.t);
    if (!CODICE_LOCALE.test(codice) || !/[A-Z]/.test(codice) || trovati.has(codice)) continue;
    const sotto = testi.filter(u => u !== t && u.y > t.y + .5 * t.h && u.y < t.y + 3 * t.h && Math.abs(centro(u) - centro(t)) < 4 * t.h);
    const nome = sotto.find(u => u.y < t.y + 1.7 * t.h && Math.abs(centro(u) - centro(t)) < t.h && /\p{L}{2}/u.test(u.t) && !CODICE_LOCALE.test(pulito(u.t)));
    const numeri = sotto.filter(u => u.y >= t.y + 1.7 * t.h && /^\d{1,4}[.,]\d{1,2}$/.test(u.t.trim()));
    const area = numeri.find(u => centro(u) < centro(t)), altezza = numeri.find(u => centro(u) > centro(t));
    if (!nome || !area) continue;
    trovati.set(codice, { codice, nome: pulito(nome.t).slice(0, 80), area: numero(area.t), altezza: altezza ? numero(altezza.t) : null, testo: t });
  }
  return [...trovati.values()].sort((a, b) => a.codice.localeCompare(b.codice, "it", { numeric: true })).slice(0, 200);
}
export const leggiLocali = (testi: readonly TestoTavola[]): LocaleTavola[] => trovaLocali(testi).map(({ testo: _t, ...l }) => l);

// ── Legenda ───────────────────────────────────────────────────────────────────
const VOCE_LEGENDA = /^([A-Z]{2,5})\s?(\d{1,3})\s?(bis|ter|quater)?\s*[-–—]\s*(\S.*)$/;
const CODICE_PREZZO = /\b[A-Z]{2,5}\d{0,4}(?:[._][A-Za-z0-9]{1,8}){2,}/g;
type TipoPosto = TipoTavola & { testo: TestoTavola };
const voceLegenda = (t: string) => { const m = VOCE_LEGENDA.exec(pulito(t)); return m && !/^[IVX]+$/.test(m[1]) ? m : null; };
function rigaDa(testi: readonly TestoTavola[], primo: TestoTavola): string {
  const riga = testi.filter(u => u.x >= primo.x && Math.abs(u.y - primo.y) <= .35 * primo.h).sort((a, b) => a.x - b.x);
  let fine = primo.x + primo.w, testo = primo.t;
  for (const u of riga) { if (u === primo || u.x < fine - 1) continue; if (u.x - fine > 4 * primo.h) break; testo += ` ${u.t}`; fine = u.x + u.w; }
  return testo;
}
function trovaTipi(testi: readonly TestoTavola[]): TipoPosto[] {
  const trovati = new Map<string, TipoPosto>();
  for (const t of testi) {
    const m = voceLegenda(t.t); if (!m) continue;
    const codice = `${m[1]} ${m[2]}${m[3] ?? ""}`; if (trovati.has(codice)) continue;
    let intero = rigaDa(testi, t), ultima = t;
    for (let n = 0; n < 8; n++) {
      const sotto = testi.filter(u => Math.abs(u.x - t.x) <= .7 * t.h && u.y - ultima.y > .8 * t.h && u.y - ultima.y < 2.6 * t.h && u.h < 1.5 * t.h).sort((a, b) => a.y - b.y)[0];
      if (!sotto || VOCE_LEGENDA.test(pulito(sotto.t))) break;
      intero += ` ${rigaDa(testi, sotto)}`; ultima = sotto;
    }
    intero = pulito(intero).replace(/^.*?[-–—]\s*/, "");
    const taglio = intero.search(/\bCodic[ei]\s+(?:EPU|prezz|E\.?P)/i);
    const spessore = /spessore\s+complessivo\s+(\d+(?:[.,]\d+)?)\s*cm/i.exec(intero) ?? /\bsp\.?\s*(\d+(?:[.,]\d+)?)\s*cm/i.exec(intero);
    const altezza = /altezza\s+(\d{2,3})\s*cm/i.exec(intero);
    const sigla = testi.find(u => /^\d{1,2}$/.test(u.t.trim()) && centro(u) > t.x - 6 * t.h && centro(u) < t.x - .3 * t.h && u.y > t.y + .2 * t.h && u.y < t.y + 2.8 * t.h);
    trovati.set(codice, {
      codice, descrizione: pulito(taglio >= 0 ? intero.slice(0, taglio) : intero).slice(0, 600),
      codiciPrezzo: [...new Set((taglio >= 0 ? intero.slice(taglio) : intero).match(CODICE_PREZZO) ?? [])].slice(0, 6),
      spessoreCm: spessore ? numero(spessore[1]) : null, altezzaCm: altezza ? Number(altezza[1]) : null, sigla: sigla?.t.trim() ?? null, testo: t,
    });
  }
  return [...trovati.values()].sort((a, b) => a.codice.localeCompare(b.codice, "it", { numeric: true })).slice(0, 80);
}
export const leggiTipi = (testi: readonly TestoTavola[]): TipoTavola[] => trovaTipi(testi).map(({ testo: _t, ...tipo }) => tipo);
/** Una parete si misura a metri, un controsoffitto a superficie; del resto non si decide. */
export function naturaTipo(descrizione: string): "parete" | "superficie" | null {
  if (/controsoffitt|\bsoffitt|paviment|massett|rivestiment/i.test(descrizione)) return "superficie";
  return /paret|tramezz|partizion|divisori|muratur/i.test(descrizione) ? "parete" : null;
}
const modulare = (d: string) => /modular|\d{2,3}\s*[x×]\s*\d{2,3}/i.test(d);

// ── Scala ─────────────────────────────────────────────────────────────────────
const vicina = (n: number) => SCALE.map(s => ({ s, d: Math.abs(Math.log(n / s)) })).sort((a, b) => a.d - b.d)[0];
function barraGrafica(testi: readonly TestoTavola[]): number | null {
  for (const zero of testi.filter(t => t.t.trim() === "0")) {
    const riga = testi.filter(t => Math.abs(t.y - zero.y) <= .4 * zero.h && /^\d{1,3}(?:[.,]\d)?$/.test(t.t.trim()) && t.x >= zero.x && t.x - zero.x < 80 * zero.h)
      .sort((a, b) => a.x - b.x).map(t => ({ v: numero(t.t), x: centro(t) }));
    if (riga.length < 4 || riga.some((r, i) => i > 0 && r.v <= riga[i - 1].v)) continue;
    if (!testi.some(t => /^m(?:etri|t)?$/i.test(t.t.trim()) && Math.abs(t.y - zero.y) <= .5 * zero.h && Math.abs(t.x - zero.x) < 100 * zero.h)) continue;
    const pendenze = riga.flatMap((a, i) => riga.slice(i + 1).map(b => (b.x - a.x) / (b.v - a.v)));
    const { s, d } = vicina(PUNTI_PER_METRO / mediana(pendenze));
    if (d < .1) return s;
  }
  return null;
}
function scalaScritta(testi: readonly TestoTavola[]): number | null {
  const valida = (n: number) => SCALE.includes(n) ? n : null;
  for (const t of testi) { const m = /\b(?:pianta|planimetria)\b.*?\b1\s*[:.]\s*(\d{2,4})\b/i.exec(t.t); if (m && valida(Number(m[1]))) return Number(m[1]); }
  const etichetta = testi.find(t => /^scala:?$/i.test(t.t.trim()));
  const accanto = etichetta && testi.find(t => Math.abs(t.y - etichetta.y) <= .5 * etichetta.h && t.x > etichetta.x && t.x - etichetta.x < 20 * etichetta.h && /^1\s*[:.]\s*\d{2,4}$/.test(t.t.trim()));
  return accanto ? valida(Number(/(\d+)$/.exec(accanto.t.trim())![1])) : null;
}
/** `puntiPerMetroPareti`: spessore disegnato diviso spessore dichiarato, quando le pareti lo permettono. Decide solo i disaccordi. */
export function leggiScala(testi: readonly TestoTavola[], puntiPerMetroPareti: number | null): { scala: number | null; da: "barra" | "scritta" | null; avviso?: string } {
  const barra = barraGrafica(testi), scritta = scalaScritta(testi);
  const scarto = (s: number) => puntiPerMetroPareti ? Math.abs(Math.log(PUNTI_PER_METRO / s / puntiPerMetroPareti)) : Infinity;
  if (barra && scritta && barra !== scritta) {
    const scelta = scarto(barra) < scarto(scritta) ? barra : scritta;
    if (scarto(scelta) > .35) return { scala: null, da: null, avviso: `La scala grafica dà 1:${barra}, il titolo dice 1:${scritta}: non ho misurato finché non è chiaro qual è giusta.` };
    return { scala: scelta, da: scelta === barra ? "barra" : "scritta", avviso: `La scala grafica dà 1:${barra}, il titolo dice 1:${scritta}. Ho usato 1:${scelta} perché torna con lo spessore delle pareti: fallo correggere da chi ha fatto il progetto.` };
  }
  const unica = barra ?? scritta;
  if (unica && puntiPerMetroPareti && scarto(unica) > .5) return { scala: null, da: null, avviso: `La scala indicata è 1:${unica}, ma lo spessore delle pareti disegnate non torna: non ho misurato.` };
  return unica ? { scala: unica, da: barra ? "barra" : "scritta" } : { scala: null, da: null };
}

// ── Colori ────────────────────────────────────────────────────────────────────
type Rgb = [number, number, number];
const rgb = (c: string): Rgb => [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
/** La tinta conta più della luminosità: in pianta lo stesso colore è spesso più chiaro che in legenda. */
function distanza(a: Rgb, b: Rgb): number {
  const luce = (a[0] + a[1] + a[2] - b[0] - b[1] - b[2]) / 3, rv = a[0] - a[1] - b[0] + b[1], gb = (a[0] + a[1] - b[0] - b[1]) / 2 - a[2] + b[2];
  return Math.hypot(luce / 2, rv, gb);
}
const neutroEstremo = ([r, g, b]: Rgb) => Math.max(r, g, b) - Math.min(r, g, b) < 14 && ((r + g + b) / 3 > 232 || (r + g + b) / 3 < 22);
const UGUALE = 12, SIMILE = 60;
type Abbinamento = { colore: Rgb; approssimato: boolean };
/** Prima i colori identici; poi, per chi resta, il più simile fra quelli non presi, se non c'è dubbio con un'altra voce. */
function abbinaColori(legenda: string[], pianta: Array<{ colore: string; peso: number }>, pesoMassimoSimile: number): Map<string, Abbinamento> {
  const esito = new Map<string, Abbinamento>(), presi = new Set<string>();
  for (const l of legenda) {
    const uguali = pianta.filter(p => distanza(rgb(l), rgb(p.colore)) <= UGUALE);
    if (!uguali.length) continue;
    uguali.forEach(p => presi.add(p.colore)); esito.set(l, { colore: rgb(uguali.sort((a, b) => b.peso - a.peso)[0].colore), approssimato: false });
  }
  const liberi = legenda.filter(l => !esito.has(l));
  const coppie = pianta.filter(p => !presi.has(p.colore) && p.peso <= pesoMassimoSimile).flatMap(p => {
    const ordinati = legenda.map(l => ({ l, d: distanza(rgb(l), rgb(p.colore)) })).sort((a, b) => a.d - b.d);
    const [primo, secondo] = ordinati;
    return primo && liberi.includes(primo.l) && primo.d <= SIMILE && (!secondo || secondo.d >= primo.d * 1.4) ? [{ ...primo, p }] : [];
  }).sort((a, b) => a.d - b.d);
  for (const c of coppie) if (!esito.has(c.l)) esito.set(c.l, { colore: rgb(c.p.colore), approssimato: true });
  return esito;
}
function coloreCampione(tipo: TipoPosto, forme: readonly FormaTavola[], raster: RasterTavola | null): string | null {
  const { x, y, h } = tipo.testo, x0 = x - 6 * h, x1 = x - .2 * h, y0 = y - 1.8 * h, y1 = y + .8 * h;
  const pesi = new Map<string, number>();
  for (const f of forme) if (f.x0 >= x0 && f.x1 <= x1 + 1 && (f.y0 + f.y1) / 2 >= y0 && (f.y0 + f.y1) / 2 <= y1 && !neutroEstremo(rgb(f.colore))) pesi.set(f.colore, (pesi.get(f.colore) ?? 0) + f.area);
  if (!pesi.size && raster) for (let py = Math.max(0, Math.floor(y0 / raster.passo)); py < Math.min(raster.altezza, y1 / raster.passo); py++) for (let px = Math.max(0, Math.floor(x0 / raster.passo)); px < Math.min(raster.larghezza, x1 / raster.passo); px++) {
    const i = (py * raster.larghezza + px) * 4, c: Rgb = [raster.dati[i], raster.dati[i + 1], raster.dati[i + 2]];
    if (!neutroEstremo(c)) { const k = esa(c); pesi.set(k, (pesi.get(k) ?? 0) + raster.passo ** 2); }
  }
  const migliore = [...pesi].sort((a, b) => b[1] - a[1])[0];
  return migliore && migliore[1] >= h * h * .8 ? migliore[0] : null;
}
const esa = (c: Rgb) => `#${c.map(n => n.toString(16).padStart(2, "0")).join("")}`;

// ── Zona della pianta ─────────────────────────────────────────────────────────
type Zona = { x0: number; y0: number; x1: number; y1: number };
const sagoma = (codice: string) => codice.replace(/\d/g, "9").replace(/-[A-Z]$/, "");
/** Dove stanno le targhette dei locali, con un margine, senza toccare tabella e legenda. */
function zonaPianta(testi: readonly TestoTavola[], locali: readonly LocalePosto[], tipi: readonly TipoPosto[]): { zona: Zona; targhette: TestoTavola[] } | null {
  const forme = new Set(locali.map(l => sagoma(l.codice))), tabella = new Set(locali.map(l => l.testo));
  const targhette = testi.filter(t => !tabella.has(t) && forme.has(sagoma(pulito(t.t))));
  if (targhette.length < 2) return null;
  const z: Zona = { x0: Math.min(...targhette.map(t => t.x)), y0: Math.min(...targhette.map(t => t.y - t.h)), x1: Math.max(...targhette.map(t => t.x + t.w)), y1: Math.max(...targhette.map(t => t.y)) };
  const margine = Math.max(60, .22 * Math.max(z.x1 - z.x0, z.y1 - z.y0));
  const larga: Zona = { x0: z.x0 - margine, y0: z.y0 - margine, x1: z.x1 + margine, y1: z.y1 + margine };
  const ostacoli: Zona[] = [
    ...locali.map(({ testo: t }) => ({ x0: t.x - 2.5 * t.h, y0: t.y - 1.5 * t.h, x1: t.x + t.w + 2.5 * t.h, y1: t.y + 3 * t.h })),
    ...tipi.map(({ testo: t }) => ({ x0: t.x - 8 * t.h, y0: t.y - 2 * t.h, x1: t.x + t.w, y1: t.y + 3 * t.h }))];
  for (const o of ostacoli) {
    if (o.x1 <= larga.x0 || o.x0 >= larga.x1 || o.y1 <= larga.y0 || o.y0 >= larga.y1) continue;
    if (o.x0 >= z.x1) larga.x1 = Math.min(larga.x1, o.x0); else if (o.x1 <= z.x0) larga.x0 = Math.max(larga.x0, o.x1);
    else if (o.y0 >= z.y1) larga.y1 = Math.min(larga.y1, o.y0); else if (o.y1 <= z.y0) larga.y0 = Math.max(larga.y0, o.y1);
  }
  return { zona: larga, targhette };
}

// ── Pareti ────────────────────────────────────────────────────────────────────
type Tratto = { a: number; b: number; pieno: boolean };
type Corsa = { orizzontale: boolean; z: Zona; spessore: number; tratti: Tratto[] };
/** Mette in fila i rettangoli dello stesso colore: tanti pezzi corti sono il tratteggio sopra una porta, non parete. */
function corse(rettangoli: readonly FormaTavola[], pm: number): Corsa[] {
  const tol = .035 * pm, salto = .17 * pm, contatto = .02 * pm, minimo = .25 * pm;
  const catene = (oriz: boolean) => {
    const v = rettangoli.map((f, i) => oriz ? { i, a: f.x0, b: f.x1, c: f.y0, d: f.y1 } : { i, a: f.y0, b: f.y1, c: f.x0, d: f.x1 }).sort((p, q) => p.a - q.a);
    const aperte: Array<{ c: number; d: number; b: number; pezzi: typeof v }> = [], tutte: typeof aperte = [];
    for (const r of v) {
      const su = aperte.find(k => Math.abs(k.c - r.c) <= tol && Math.abs(k.d - r.d) <= tol && r.a - k.b <= salto);
      if (su) { su.pezzi.push(r); su.b = Math.max(su.b, r.b); } else { const k = { c: r.c, d: r.d, b: r.b, pezzi: [r] }; aperte.push(k); tutte.push(k); }
    }
    return tutte.map(k => ({ oriz, k, lunga: k.b - k.pezzi[0].a, spessa: k.d - k.c }));
  };
  const usati = new Set<number>(), esito: Corsa[] = [];
  // Un pezzo sta nella fila più lunga che lo contiene, una volta sola.
  for (const { oriz, k } of [...catene(true), ...catene(false)].sort((a, b) => b.lunga / Math.max(b.spessa, 1) - a.lunga / Math.max(a.spessa, 1) || b.lunga - a.lunga)) {
    const pezzi = k.pezzi.filter(p => !usati.has(p.i)); if (!pezzi.length) continue;
    const spessore = k.d - k.c; if (spessore > .6 * pm || spessore < .03 * pm) continue;
    pezzi.forEach(p => usati.add(p.i));
    const segmenti: Array<{ a: number; b: number }> = [];
    for (const p of pezzi) { const u = segmenti.at(-1); if (u && p.a - u.b <= contatto) u.b = Math.max(u.b, p.b); else segmenti.push({ a: p.a, b: p.b }); }
    const tratti: Tratto[] = [];
    segmenti.forEach((s, i) => {
      const pieno = segmenti.length === 1 || s.b - s.a >= minimo, prima = tratti.at(-1);
      // Il vuoto fra due pezzi appartiene al tratteggio; fra due pareti piene è un incrocio.
      if (i && prima) { if (prima.pieno && !pieno) s.a = prima.b; else prima.b = s.a; if (prima.pieno === pieno) { prima.b = s.b; return; } }
      tratti.push({ a: s.a, b: s.b, pieno });
    });
    const a = tratti[0].a, b = tratti.at(-1)!.b;
    esito.push({ orizzontale: oriz, spessore, tratti, z: oriz ? { x0: a, x1: b, y0: k.c, y1: k.d } : { x0: k.c, x1: k.d, y0: a, y1: b } });
  }
  return esito;
}
const lontano = (x: number, y: number, z: Zona) => Math.hypot(Math.max(z.x0 - x, 0, x - z.x1), Math.max(z.y0 - y, 0, y - z.y1));
type Gruppo = { tipi: TipoPosto[]; colore: Rgb; approssimato: boolean };
function misuraPareti(gruppi: readonly Gruppo[], forme: readonly FormaTavola[], testi: readonly TestoTavola[], zona: Zona, pm: number): MisuraTavola[] {
  const somme = new Map<string, MisuraTavola>();
  const numeri = testi.filter(t => /^\d{1,2}$/.test(t.t.trim()) && t.x > zona.x0 && t.x < zona.x1 && t.y > zona.y0 && t.y < zona.y1).map(t => {
    const alt = testi.map(u => ({ u, m: /^H\.?\s*=?\s*(\d)[.,](\d{2})$/i.exec(u.t.trim()) })).find(({ u, m }) => m && Math.abs(u.y - t.y) <= .8 * t.h && u.x - (t.x + t.w) > -1 && u.x - (t.x + t.w) < 2.5 * t.h);
    return { n: t.t.trim(), x: centro(t), y: t.y - t.h / 2, altezza: alt?.m ? Number(alt.m[1] + alt.m[2]) : null };
  });
  for (const g of gruppi) {
    const sigle = new Set(g.tipi.map(t => t.sigla).filter(Boolean));
    for (const corsa of corse(forme.filter(f => distanza(rgb(f.colore), g.colore) <= UGUALE), pm)) {
      const vicini = sigle.size ? numeri.filter(n => sigle.has(n.n) && lontano(n.x, n.y, corsa.z) <= .75 * pm) : [];
      for (const tratto of corsa.tratti) {
        const medio = (tratto.a + tratto.b) / 2;
        const numeroVicino = vicini.map(n => ({ n, d: Math.abs((corsa.orizzontale ? n.x : n.y) - medio) })).sort((a, b) => a.d - b.d)[0]?.n;
        let tipi = g.tipi;
        if (tipi.length > 1 && numeroVicino) {
          tipi = tipi.filter(t => t.sigla === numeroVicino.n);
          const perAltezza = tipi.filter(t => t.altezzaCm === numeroVicino.altezza); if (tipi.length > 1 && perAltezza.length) tipi = perAltezza;
        }
        const chiave = tipi.map(t => t.codice).join("|"), metri = (tratto.b - tratto.a) / pm;
        const m = somme.get(chiave) ?? { tipi: tipi.map(t => t.codice), metri: 0, metriTratteggiati: 0, mq: null, pezzi: null, approssimato: g.approssimato };
        if (tratto.pieno) m.metri! += metri; else m.metriTratteggiati! += metri;
        somme.set(chiave, m);
      }
    }
  }
  return [...somme.values()].map(m => ({ ...m, metri: arrotonda(m.metri!), metriTratteggiati: arrotonda(m.metriTratteggiati!) })).filter(m => m.metri! + m.metriTratteggiati! >= .1);
}

// ── Superfici ─────────────────────────────────────────────────────────────────
export type PannelliTavola = { pezzi: number; latoA: number; latoB: number; x: number; y: number };
export function leggiPannelli(testi: readonly TestoTavola[]): PannelliTavola[] {
  return testi.flatMap(t => {
    const m = /^(\d{1,3})\s*(?:lastr[ae]|pannell[oi])\b(.*)$/i.exec(pulito(t.t)); if (!m) return [];
    const misura = /(\d{2,3})\s*[x×]\s*(\d{2,3})/;
    const lati = misura.exec(m[2]) ?? misura.exec(testi.filter(u => u.y > t.y && u.y - t.y < 2 * t.h && Math.abs(centro(u) - centro(t)) < 2 * t.h).sort((a, b) => a.y - b.y)[0]?.t ?? "");
    return lati ? [{ pezzi: Number(m[1]), latoA: Number(lati[1]), latoB: Number(lati[2]), x: centro(t), y: t.y }] : [];
  });
}
/** Le macchie di uno stesso colore: a quale appartiene ogni pixel, quanto è grande e quanto è lungo il suo bordo. */
function macchie(mappa: Int16Array, w: number): { di: Int32Array; area: number[]; bordo: number[] } {
  const di = new Int32Array(mappa.length).fill(-1), area: number[] = [], bordo: number[] = [], coda: number[] = [];
  for (let s = 0; s < mappa.length; s++) {
    if (mappa[s] < 0 || di[s] >= 0) continue;
    const n = area.length, classe = mappa[s]; let a = 0, b = 0; di[s] = n; coda.push(s);
    while (coda.length) {
      const i = coda.pop()!, x = i % w; a++;
      for (let v = 0; v < 4; v++) {
        const k = v === 0 ? (x > 0 ? i - 1 : -1) : v === 1 ? (x < w - 1 ? i + 1 : -1) : v === 2 ? i - w : i + w;
        if (k < 0 || k >= mappa.length || mappa[k] !== classe) b++; else if (di[k] < 0) { di[k] = n; coda.push(k); }
      }
    }
    area.push(a); bordo.push(b);
  }
  return { di, area, bordo };
}
/** Conta i pixel di ogni tipo; le righe sottili e le scritte sopra il colore non bucano la superficie. */
function contaPixel(raster: RasterTavola, zona: Zona, classi: readonly Rgb[], targhette: readonly TestoTavola[], testi: readonly TestoTavola[], pm: number): { mappa: Int16Array; w: number; x0: number; y0: number; h: number } {
  const p = raster.passo, x0 = Math.max(0, Math.floor(zona.x0 / p)), y0 = Math.max(0, Math.floor(zona.y0 / p));
  const w = Math.max(0, Math.min(raster.larghezza, Math.ceil(zona.x1 / p)) - x0), h = Math.max(0, Math.min(raster.altezza, Math.ceil(zona.y1 / p)) - y0);
  const mappa = new Int16Array(w * h).fill(-1), noti = new Map<number, number>();
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = ((y + y0) * raster.larghezza + x + x0) * 4, k = raster.dati[i] << 16 | raster.dati[i + 1] << 8 | raster.dati[i + 2];
    let c = noti.get(k);
    if (c === undefined) { const q: Rgb = [k >> 16, k >> 8 & 255, k & 255]; c = neutroEstremo(q) && k > 0x808080 ? -2 : classi.findIndex(r => distanza(r, q) <= UGUALE + 2); noti.set(k, c); }
    mappa[y * w + x] = c;
  }
  // Il bordo sfumato di lettere e linee può avere per caso il colore di un altro tipo: puntini e fili non sono superficie.
  const { di, area, bordo } = macchie(mappa, w), minima = (.1 * pm / p) ** 2;
  for (let i = 0; i < mappa.length; i++) if (di[i] >= 0 && (area[di[i]] < minima || 2 * area[di[i]] < 2.5 * bordo[di[i]])) mappa[i] = -1;
  const coperto = new Uint8Array(w * h);
  const copri = (z: Zona) => { for (let y = Math.max(0, Math.floor(z.y0 / p) - y0); y < Math.min(h, z.y1 / p - y0); y++) for (let x = Math.max(0, Math.floor(z.x0 / p) - x0); x < Math.min(w, z.x1 / p - x0); x++) coperto[y * w + x] = 1; };
  for (const t of targhette) copri({ x0: t.x - .9 * t.h, y0: t.y - 1.6 * t.h, x1: t.x + t.w + .9 * t.h, y1: t.y + .9 * t.h });
  for (const t of testi) copri({ x0: t.x, y0: t.y - t.h, x1: t.x + t.w, y1: t.y + .3 * t.h });
  const sottile = Math.max(2, Math.round(3 / p));
  const chiudi = (righe: number, lunga: number, passoRiga: number, passo: number, max: number) => {
    for (let r = 0; r < righe; r++) for (let q = 1; q < lunga; q++) {
      const base = r * passoRiga; if (mappa[base + q * passo] >= 0 || mappa[base + (q - 1) * passo] < 0) continue;
      const classe = mappa[base + (q - 1) * passo]; let fine = q, soloTarga = true, bianco = false;
      while (fine < lunga && mappa[base + fine * passo] < 0) { const i = base + fine * passo; if (mappa[i] === -2 && !coperto[i]) { bianco = true; break; } soloTarga &&= !!coperto[i]; fine++; }
      if (!bianco && fine < lunga && mappa[base + fine * passo] === classe && (fine - q <= max || soloTarga)) for (let k = q; k < fine; k++) mappa[base + k * passo] = classe;
      q = Math.max(q, fine - 1);
    }
  };
  chiudi(h, w, w, 1, sottile); chiudi(w, h, 1, w, sottile);
  return { mappa, w, h, x0, y0 };
}
function misuraSuperfici(gruppi: readonly Gruppo[], raster: RasterTavola, testi: readonly TestoTavola[], zona: Zona, targhette: readonly TestoTavola[], pm: number, avvisi: string[]): MisuraTavola[] {
  const { mappa, w, h, x0, y0 } = contaPixel(raster, zona, gruppi.map(g => g.colore), targhette, testi, pm);
  const mqPixel = (raster.passo / pm) ** 2, aree = gruppi.map(() => 0);
  for (const c of mappa) if (c >= 0) aree[c] += mqPixel;
  const pannelli = gruppi.map(() => ({ pezzi: 0, mq: 0 })), { di, area } = macchie(mappa, w), viste = new Set<number>();
  const conModuli = gruppi.map(g => g.tipi.some(t => modulare(t.descrizione)));
  const passati = new Int32Array(mappa.length).fill(-1), fili = new Uint8Array(mappa.length);
  /** I pannelli della scritta: i più vicini senza attraversare un muro, perché spesso il numero sta accanto e non sopra. */
  const pannelliDi = (n: number, px: number, py: number, uno: number, raggio: number): number => {
    const r = Math.max(2, Math.round(raggio * pm / raster.passo)), lontani = Math.round(2 * pm / raster.passo); let fronte: number[] = [];
    for (let y = Math.max(0, py - r); y < Math.min(h, py + r); y++) for (let x = Math.max(0, px - r); x < Math.min(w, px + r); x++) { const i = y * w + x; if (mappa[i] >= 0) { passati[i] = n; fili[i] = 0; fronte.push(i); } }
    for (let passo = 0; fronte.length && passo <= lontani; passo++) {
      const poi: number[] = [];
      for (const i of fronte) if (mappa[i] >= 0 && conModuli[mappa[i]] && area[di[i]] * mqPixel >= .2 * uno) return di[i];
      for (const i of fronte) {
        const x = i % w;
        for (const k of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
          if (k < 0 || k >= mappa.length) continue;
          // Il contorno di un pannello è un filo; un muro è più spesso.
          const filo = mappa[k] >= 0 ? 0 : fili[i] + 1; if (filo > 2 || passati[k] === n && fili[k] <= filo) continue;
          passati[k] = n; fili[k] = filo; poi.push(k);
        }
      }
      fronte = poi;
    }
    return -1;
  };
  if (conModuli.some(Boolean)) leggiPannelli(testi).forEach((l, n) => {
    const px = Math.round(l.x / raster.passo) - x0, py = Math.round(l.y / raster.passo) - y0, uno = l.latoA * l.latoB / 10_000;
    if (px < 0 || py < 0 || px >= w || py >= h) return;
    const targa = targhette.map(t => ({ t, d: Math.hypot(centro(t) - l.x, t.y - l.y) })).sort((a, b) => a.d - b.d)[0]?.t, dove = targa ? `Locale ${pulito(targa.t)}: c’è` : "C’è";
    // Se la scritta cade su un muro, si riparte da un po' più largo.
    let trovata = pannelliDi(2 * n, px, py, uno, .15); if (trovata < 0) trovata = pannelliDi(2 * n + 1, px, py, uno, .4);
    if (trovata < 0) { avvisi.push(l.pezzi === 1 ? `${dove} scritto 1 pannello, ma non trovo dov’è disegnato. Non l’ho contato: aggiungilo tu.` : `${dove} scritto ${l.pezzi} pannelli, ma non trovo dove sono disegnati. Non li ho contati: aggiungili tu.`); return; }
    const c = mappa[di.indexOf(trovata)]; pannelli[c].pezzi += l.pezzi; pannelli[c].mq += l.pezzi * uno;
    if (!gruppi[c].tipi.every(t => modulare(t.descrizione))) return;
    // Un pilastro può dividere i pannelli dello stesso locale: contano tutte le macchie attorno alla scritta.
    const attorno = new Set([trovata]), r = Math.round(.35 * pm / raster.passo);
    for (let y = Math.max(0, py - r); y < Math.min(h, py + r); y++) for (let x = Math.max(0, px - r); x < Math.min(w, px + r); x++) { const i = y * w + x; if (mappa[i] === c) attorno.add(di[i]); }
    const disegnati = Math.round([...attorno].filter(m => !viste.has(m)).reduce((somma, m) => somma + area[m], 0) * mqPixel / uno); attorno.forEach(m => viste.add(m));
    if (disegnati && Math.abs(disegnati - l.pezzi) > Math.max(3, .25 * l.pezzi)) avvisi.push(`${dove} scritto ${l.pezzi} pannelli, il disegno ne mostra circa ${disegnati}. Ho tenuto il numero scritto: controllalo.`);
  });
  return gruppi.flatMap((g, i): MisuraTavola[] => {
    const moduli = g.tipi.filter(t => modulare(t.descrizione)), continui = g.tipi.filter(t => !modulare(t.descrizione)), esito: MisuraTavola[] = [];
    if (moduli.length && pannelli[i].pezzi) {
      esito.push({ tipi: moduli.map(t => t.codice), metri: null, metriTratteggiati: null, mq: arrotonda(pannelli[i].mq), pezzi: pannelli[i].pezzi, approssimato: g.approssimato });
    } else if (moduli.length && !continui.length && aree[i] >= .3) esito.push({ tipi: moduli.map(t => t.codice), metri: null, metriTratteggiati: null, mq: arrotonda(aree[i]), pezzi: null, approssimato: g.approssimato });
    const resto = aree[i] - (moduli.length ? pannelli[i].mq : 0);
    if (continui.length && resto >= .3) esito.push({ tipi: continui.map(t => t.codice), metri: null, metriTratteggiati: null, mq: arrotonda(resto), pezzi: null, approssimato: g.approssimato });
    return esito;
  });
}

// ── Lettura completa ──────────────────────────────────────────────────────────
/** Basta poco per riconoscerla: una legenda di tipi descritti oppure una tabella di locali. */
export function eTavolaTecnica(testi: readonly TestoTavola[]): boolean {
  return trovaTipi(testi).filter(t => t.descrizione.length >= 8).length >= 2 || trovaLocali(testi).length >= 3;
}
/** Ridisegnare la pagina serve ai controsoffitti e ai campioni di legenda che sono immagini: le pareti si misurano dalle forme. */
export const servePagina = (testi: readonly TestoTavola[], forme: readonly FormaTavola[]) => trovaLocali(testi).length >= 2
  && trovaTipi(testi).some(t => { const n = naturaTipo(t.descrizione); return n === "superficie" || n === "parete" && !coloreCampione(t, forme, null); });
function titoloTavola(testi: readonly TestoTavola[], nome: string): string {
  const peso = (u: TestoTavola) => /^ABACO/.test(u.t) ? 0 : /^(?:PIANTA|PLANIMETRIA|CONTROSOFFITTI)/.test(u.t) ? 1 : 2;
  const t = testi.filter(u => /^(?:ABACO|PIANTA|PLANIMETRIA|CONTROSOFFITTI|SEZIONE|PROSPETT[OI])\b/.test(u.t) && pulito(u.t).length > 8).sort((a, b) => peso(a) - peso(b) || b.h - a.h || a.y - b.y)[0];
  return (t ? pulito(t.t) : nome.replace(/\.pdf$/i, "")).slice(0, 160);
}
export type PaginaTavola = { id: string; name: string; size: number; page: number; larghezza: number; altezza: number; testi: readonly TestoTavola[]; forme: readonly FormaTavola[]; raster: RasterTavola | null };
export function leggiTavola(p: PaginaTavola): TavolaTecnica | null {
  if (!eTavolaTecnica(p.testi)) return null;
  const locali = trovaLocali(p.testi), tipi = trovaTipi(p.testi), avvisi: string[] = [];
  const pianta = zonaPianta(p.testi, locali, tipi);
  const colori = new Map(tipi.map(t => [t.codice, coloreCampione(t, p.forme, p.raster)]));
  const gruppiDi = (natura: "parete" | "superficie", inPianta: Array<{ colore: string; peso: number }>, massimo: number): Gruppo[] => {
    const perColore = new Map<string, TipoPosto[]>();
    for (const t of tipi) {
      const c = colori.get(t.codice); if (!c || naturaTipo(t.descrizione) !== natura) continue;
      const k = [...perColore.keys()].find(x => distanza(rgb(x), rgb(c)) <= UGUALE) ?? c; perColore.set(k, [...perColore.get(k) ?? [], t]);
    }
    return [...abbinaColori([...perColore.keys()], inPianta, massimo)].map(([l, a]) => ({ tipi: perColore.get(l)!, ...a }));
  };
  const dentro = pianta ? p.forme.filter(f => f.x0 >= pianta.zona.x0 && f.y0 >= pianta.zona.y0 && f.x1 <= pianta.zona.x1 && f.y1 <= pianta.zona.y1 && Math.min(f.x1 - f.x0, f.y1 - f.y0) >= .5) : [];
  const pesi = new Map<string, number>(); for (const f of dentro) pesi.set(f.colore, (pesi.get(f.colore) ?? 0) + f.area);
  const areaZona = pianta ? (pianta.zona.x1 - pianta.zona.x0) * (pianta.zona.y1 - pianta.zona.y0) : 0;
  // Lo sfondo delle targhette sta sotto quasi tutte; una parete ne sfiora una ogni tanto.
  const sfondi = new Map<string, number>();
  for (const t of pianta?.targhette ?? []) for (const c of new Set(dentro.filter(f => f.x0 > t.x - 1.5 * t.h && f.x1 < t.x + t.w + 1.5 * t.h && f.y0 > t.y - 2 * t.h && f.y1 < t.y + t.h).map(f => f.colore))) sfondi.set(c, (sfondi.get(c) ?? 0) + 1);
  const sfondoTarghette = new Set([...sfondi].filter(([, n]) => n > pianta!.targhette.length / 2).map(([c]) => c));
  const pareti = gruppiDi("parete", [...pesi].filter(([c]) => !sfondoTarghette.has(c)).map(([colore, peso]) => ({ colore, peso })), .03 * areaZona);
  // Spessore disegnato ÷ dichiarato: non misura, ma dice quale delle due scale è quella vera.
  const rapporti = pareti.filter(g => !g.approssimato).flatMap(g => {
    const spessori = g.tipi.flatMap((t): number[] => t.spessoreCm === null ? [] : [t.spessoreCm]); if (!spessori.length) return [];
    return dentro.filter(f => distanza(rgb(f.colore), g.colore) <= UGUALE).map(f => ({ corto: Math.min(f.x1 - f.x0, f.y1 - f.y0), lungo: Math.max(f.x1 - f.x0, f.y1 - f.y0) }))
      .filter(f => f.lungo > 4 * f.corto).map(f => f.corto / (mediana(spessori) / 100));
  });
  const scala = leggiScala(p.testi, rapporti.length ? mediana(rapporti) : null);
  if (scala.avviso) avvisi.push(scala.avviso);
  let misure: MisuraTavola[] = [];
  if (pianta && scala.scala) {
    const pm = PUNTI_PER_METRO / scala.scala;
    misure = misuraPareti(pareti, dentro, p.testi, pianta.zona, pm);
    if (p.raster && tipi.some(t => naturaTipo(t.descrizione) === "superficie")) {
      const { inPianta, targa } = coloriRaster(p.raster, pianta.zona, pianta.targhette);
      const superfici = gruppiDi("superficie", inPianta.filter(c => c.peso * (p.raster!.passo / pm) ** 2 >= .3 && !(targa && distanza(rgb(targa), rgb(c.colore)) <= UGUALE)), Infinity);
      misure.push(...misuraSuperfici(superfici, p.raster, p.testi, pianta.zona, pianta.targhette, pm, avvisi));
    }
    misure.sort((a, b) => a.tipi.join().localeCompare(b.tipi.join(), "it", { numeric: true }));
  } else if (tipi.some(t => naturaTipo(t.descrizione)) && !scala.avviso) avvisi.push(pianta ? "Non ho trovato una scala sicura: le quantità restano da misurare." : "Non ho riconosciuto la pianta: le quantità restano da misurare.");
  return readTavolaTecnica({ version: 1, id: p.id, name: p.name, size: p.size, page: p.page, titolo: titoloTavola(p.testi, p.name), scala: scala.scala, scalaDa: scala.da,
    locali: locali.map(({ testo: _t, ...l }) => l), tipi: tipi.map(({ testo: _t, ...t }) => t), misure, avvisi });
}
function coloriRaster(raster: RasterTavola, zona: Zona, targhette: readonly TestoTavola[]) {
  const riga = raster.larghezza * 8, colore = (i: number) => raster.dati[i] << 16 | raster.dati[i + 1] << 8 | raster.dati[i + 2];
  /** Con «pieno» conta solo i pixel in mezzo a un campo uniforme: i bordi sfumati delle scritte non sono un colore della pianta. */
  const conta = (z: Zona, pieno = false) => {
    const n = new Map<number, number>(), p = raster.passo;
    for (let y = Math.max(0, Math.floor(z.y0 / p)); y < Math.min(raster.altezza, z.y1 / p); y++) for (let x = Math.max(0, Math.floor(z.x0 / p)); x < Math.min(raster.larghezza, z.x1 / p); x++) {
      const i = (y * raster.larghezza + x) * 4, k = colore(i); if (!pieno || [i - 8, i + 8, i - riga, i + riga].every(v => v >= 0 && v < raster.dati.length && colore(v) === k)) n.set(k, (n.get(k) ?? 0) + 1);
    }
    return [...n].map(([k, peso]) => ({ rgb: [k >> 16, k >> 8 & 255, k & 255] as Rgb, peso })).filter(c => !neutroEstremo(c.rgb)).sort((a, b) => b.peso - a.peso);
  };
  const targhe = new Map<string, number>();
  for (const t of targhette) { const c = conta({ x0: t.x - .5 * t.h, y0: t.y - t.h, x1: t.x + t.w + .5 * t.h, y1: t.y + .3 * t.h })[0]; if (c) targhe.set(esa(c.rgb), (targhe.get(esa(c.rgb)) ?? 0) + 1); }
  return { inPianta: conta(zona, true).slice(0, 400).map(c => ({ colore: esa(c.rgb), peso: c.peso })), targa: [...targhe].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null };
}

// ── Memoria ───────────────────────────────────────────────────────────────────
const NON_VALIDA = "Lettura della tavola non valida.";
const ogg = (v: unknown) => { if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error(NON_VALIDA); return v as Record<string, unknown>; };
const testo = (v: unknown, max: number, vuoto = false) => { if (typeof v !== "string" || v.length > max || !vuoto && !v || [...v].some(c => c.charCodeAt(0) < 32)) throw new Error(NON_VALIDA); return v; };
const num = (v: unknown, max: number) => { if (v === null) return null; if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > max) throw new Error(NON_VALIDA); return v; };
const lista = (v: unknown, max: number) => { if (!Array.isArray(v) || v.length > max) throw new Error(NON_VALIDA); return v; };
const intero = (v: unknown, min: number, max: number) => { if (!Number.isSafeInteger(v) || Number(v) < min || Number(v) > max) throw new Error(NON_VALIDA); return Number(v); };
export function readTavolaTecnica(v: unknown): TavolaTecnica {
  const r = ogg(v);
  if (r.version !== 1 || typeof r.id !== "string" || !/^[a-f\d]{64}$/.test(r.id) || !(r.scala === null || SCALE.includes(r.scala as number)) || ![null, "barra", "scritta"].includes(r.scalaDa as null)) throw new Error(NON_VALIDA);
  return { version: 1, id: r.id, name: testo(r.name, 180), size: intero(r.size, 1, 1e9), page: intero(r.page, 1, 1000), titolo: testo(r.titolo, 160), scala: r.scala as number | null, scalaDa: r.scalaDa as TavolaTecnica["scalaDa"],
    locali: lista(r.locali, 200).map(x => { const l = ogg(x); return { codice: testo(l.codice, 12), nome: testo(l.nome, 80), area: num(l.area, 1e5), altezza: num(l.altezza, 100) }; }),
    tipi: lista(r.tipi, 80).map(x => { const t = ogg(x); return { codice: testo(t.codice, 16), descrizione: testo(t.descrizione, 600, true), codiciPrezzo: lista(t.codiciPrezzo, 6).map(c => testo(c, 60)), spessoreCm: num(t.spessoreCm, 1000), altezzaCm: num(t.altezzaCm, 1000), sigla: t.sigla === null ? null : testo(t.sigla, 4) }; }),
    misure: lista(r.misure, 120).map(x => { const m = ogg(x); if (typeof m.approssimato !== "boolean") throw new Error(NON_VALIDA); const tipi = lista(m.tipi, 80).map(c => testo(c, 16)); if (!tipi.length) throw new Error(NON_VALIDA); return { tipi, metri: num(m.metri, 1e5), metriTratteggiati: num(m.metriTratteggiati, 1e5), mq: num(m.mq, 1e6), pezzi: num(m.pezzi, 1e6), approssimato: m.approssimato }; }),
    avvisi: lista(r.avvisi, 20).map(a => testo(a, 400)) };
}
export const readTavoleTecniche = (v: unknown): TavolaTecnica[] => lista(v, TAVOLE_MAX).map(readTavolaTecnica);
