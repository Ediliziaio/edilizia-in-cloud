/**
 * «Domani Luca e Ion da Mariani, dalle 8 alle 12, col furgone»: da una frase detta a un lavoro già compilato (25/12/2026).
 * Si riconosce solo quello che c'è: un nome somigliante non basta, e quando i possibili sono due si chiede. Niente si salva
 * da qui: la persona rivede e conferma.
 */
import { giorniLavorativiDopo, spostaGiorno, type CommessaGiorno, type MezzoGiorno, type PersonaGiorno, type SquadraGiorno } from "./giornata";

export interface Capito {
  testo: string;
  giorni: string[];
  inizio: string | null;
  fine: string | null;
  /** Un cantiere = trovato. Più di uno = da scegliere. */
  cantieri: CommessaGiorno[];
  /** Le parole con cui cercarlo tra tutti i cantieri, se tra quelli pronti non c'è. */
  cerca: string;
  persone: string[];
  mezzi: string[];
  nota: string | null;
  /** Nomi detti che corrispondono a più persone o a più mezzi. */
  incerti: string[];
}

const pulisci = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/['’]/g, " ").replace(/[^a-z0-9:./]+/g, " ").replace(/[.:/](?!\d)/g, " ").replace(/\s+/g, " ").trim();
const parole = (s: string | null | undefined) => pulisci(s ?? "").split(" ").filter(Boolean);

const NUMERI: Record<string, number> = { un: 1, uno: 1, una: 1, due: 2, tre: 3, quattro: 4, cinque: 5, sei: 6, sette: 7, otto: 8, nove: 9, dieci: 10, undici: 11, dodici: 12, tredici: 13, quattordici: 14, quindici: 15, sedici: 16, diciassette: 17, diciotto: 18, diciannove: 19, venti: 20 };
const SETTIMANA = ["domenica", "lunedi", "martedi", "mercoledi", "giovedi", "venerdi", "sabato"];
const MESI = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
/** Dopo queste parole viene il cantiere, non chi ci va. */
const LUOGO = new Set(["da", "dal", "dai", "dalla", "dallo", "dalle", "di", "del", "della", "dei", "presso", "cantiere", "cliente", "signor", "signora", "famiglia", "casa", "condominio", "via", "viale", "piazza", "corso", "a", "in", "al", "alla", "ditta"]);
const VUOTE = new Set([...LUOGO, "e", "ed", "con", "col", "il", "lo", "la", "i", "gli", "le", "un", "uno", "una", "per", "poi", "va", "vanno", "vai", "andare", "manda", "mandare", "metti", "mettere", "programma", "programmare", "programmami", "lavoro", "lavori", "lavorare", "squadra", "su", "sul", "sulla", "ci", "che", "anche", "solo", "ore", "tutto", "tutta", "giorno", "giorni", "giornata", "mattina", "mattino", "pomeriggio", "settimana", "prossimo", "prossima", "fino", "servono", "serve", "devono", "deve", "allora", "dunque", "senza", "tranne", "srl", "spa", "snc", "sas"]);

const ora = (h: number, m = 0) => `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;

/** «8», «8:30», «8 e mezza», «2 del pomeriggio», «mezzogiorno». */
const ORA = String.raw`(?:mezzogiorno|(?:[01]?\d|2[0-3])(?:[:.][0-5]\d| e mezza| e mezzo| e un quarto| e 15| e 30| e 45)?)`;
function leggiOra(s: string, sera: boolean): string | null {
  if (s === "mezzogiorno") return "12:00";
  const m = /^(\d{1,2})(?:[:.](\d{2})| e (mezza|mezzo|un quarto|15|30|45))?$/.exec(s);
  if (!m) return null;
  const coda = m[3] === "un quarto" ? 15 : m[3]?.startsWith("mezz") ? 30 : Number(m[3] ?? 0), h = Number(m[1]);
  // In cantiere «dalle 2 alle 5» sono le 14 e le 17.
  return ora(h < 6 || (sera && h < 12) ? h + 12 : h, Number(m[2] ?? coda));
}

function leggiOrario(s: string): { inizio: string | null; fine: string | null; resto: string } | null {
  const sera = /\bpomeriggio\b/.test(s);
  const tra = new RegExp(String.raw`\b(?:dalle|dall|tra le|ore)? ?(${ORA}) (?:alle|fino alle|a) (${ORA})\b`).exec(s);
  if (tra && (/\b(dalle|tra le|ore)\b/.test(tra[0]) || / alle /.test(tra[0]))) {
    const inizio = leggiOra(tra[1], false), prima = leggiOra(tra[2], false);
    const fine = prima && inizio && prima <= inizio ? leggiOra(tra[2], true) : prima;
    return { inizio, fine: fine && inizio && fine > inizio ? fine : null, resto: s.replace(tra[0], " ") };
  }
  const da = new RegExp(String.raw`\b(?:alle|dalle|ore|per le) (${ORA})\b`).exec(s);
  if (da && !/\bfino alle\b/.test(s)) {
    const inizio = leggiOra(da[1], sera);
    return { inizio, fine: inizio && inizio < "12:00" && /\bmattin[ao]\b/.test(s) ? "12:00" : inizio && inizio < "17:00" ? "17:00" : null, resto: s.replace(da[0], " ") };
  }
  const fino = new RegExp(String.raw`\bfino (?:alle|a) (${ORA})\b`).exec(s);
  if (fino) { const fine = leggiOra(fino[1], sera); return { inizio: "08:00", fine: fine && fine > "08:00" ? fine : null, resto: s.replace(fino[0], " ") }; }
  const mattina = /\bmattin[ao]\b/.test(s);
  if (mattina !== sera) return mattina ? { inizio: "08:00", fine: "12:00", resto: s } : { inizio: "13:00", fine: "17:00", resto: s };
  return null;
}

function leggiGiorni(s: string, oggi: string, lavorativo: (g: string) => boolean): { giorni: string[]; resto: string } {
  let resto = s;
  const via = (r: RegExp) => { const m = r.exec(resto); if (m) resto = resto.replace(m[0], " "); return m; };
  const nomi = SETTIMANA.join("|"), mesi = MESI.join("|");
  const settimanaDopo = /\b(?:settimana prossima|prossima settimana)\b/.test(resto);
  const lunediDopo = () => { const d = (1 - new Date(`${oggi}T12:00:00Z`).getUTCDay() + 7) % 7 || 7; return spostaGiorno(oggi, d); };
  const daNome = (n: string, dopo = false) => {
    if (settimanaDopo) return spostaGiorno(lunediDopo(), (SETTIMANA.indexOf(n) + 6) % 7);
    const d = (SETTIMANA.indexOf(n) - new Date(`${oggi}T12:00:00Z`).getUTCDay() + 7) % 7;
    return spostaGiorno(oggi, dopo && d === 0 ? 7 : d);
  };
  const daData = (g: number, mese?: string) => {
    const [a, m] = oggi.split("-").map(Number);
    for (let k = 0; k < 13; k++) {
      const mm = mese ? MESI.indexOf(mese) + 1 : ((m - 1 + k) % 12) + 1, aa = mese ? a + k : a + Math.floor((m - 1 + k) / 12);
      const d = `${aa}-${String(mm).padStart(2, "0")}-${String(g).padStart(2, "0")}`;
      if (new Date(`${d}T12:00:00Z`).toISOString().slice(0, 10) === d && d >= oggi) return d;
      if (mese && k > 1) break;
    }
    return null;
  };
  /** Da un giorno all'altro, senza i giorni in cui non si lavora in mezzo. */
  const tratto = (da: string | null, a: string | null) => {
    if (!da || !a) return [];
    const fine = a < da ? spostaGiorno(a, 7) : a, out: string[] = [];
    for (let g = da; g <= fine && out.length < 31; g = spostaGiorno(g, 1)) if (g === da || g === fine || lavorativo(g)) out.push(g);
    return out;
  };
  const giorni = new Set<string>();
  const aggiungi = (g: string | null) => { if (g && g >= oggi) giorni.add(g); };
  let m = via(new RegExp(String.raw`\bda(?:l)? (${nomi}) (?:prossimo |prossima )?(?:a|al|fino a|fino al) (${nomi})\b`));
  if (m) tratto(daNome(m[1]), spostaGiorno(daNome(m[1]), (SETTIMANA.indexOf(m[2]) - SETTIMANA.indexOf(m[1]) + 7) % 7)).forEach(aggiungi);
  m = via(new RegExp(String.raw`\bdal (\d{1,2})(?: (${mesi}))? al (\d{1,2})(?: (${mesi}))?\b`));
  if (m) { const da = daData(Number(m[1]), m[2] ?? m[4]); const a = daData(Number(m[3]), m[4]); if (da && a && a >= da) tratto(da, a).forEach(aggiungi); }
  if (via(/\bdopodomani\b/)) aggiungi(spostaGiorno(oggi, 2));
  if (via(/\bdomani\b/)) aggiungi(spostaGiorno(oggi, 1));
  if (via(/\boggi\b/)) aggiungi(oggi);
  while ((m = via(new RegExp(String.raw`\b(?:(${nomi}) )?(?:il )?(\d{1,2}) (${mesi})\b`)))) aggiungi(daData(Number(m[2]), m[3]));
  while ((m = via(/\b(\d{1,2})\/(\d{1,2})(?:\/\d{2,4})?\b/))) aggiungi(Number(m[2]) >= 1 && Number(m[2]) <= 12 ? daData(Number(m[1]), MESI[Number(m[2]) - 1]) : null);
  while ((m = via(new RegExp(String.raw`\b(prossimo |prossima )?(${nomi})( prossimo| prossima)?(?: (\d{1,2})\b(?!:))?`)))) aggiungi(m[4] ? daData(Number(m[4])) : daNome(m[2], !!(m[1] || m[3])));
  if (settimanaDopo && !giorni.size) tratto(lunediDopo(), spostaGiorno(lunediDopo(), 4)).forEach(aggiungi);
  if ((m = via(/\bil (\d{1,2})\b(?!:)/)) && !giorni.size) aggiungi(daData(Number(m[1])));
  const durata = via(/\bper (\d{1,2}) giorni\b/);
  if (durata) {
    const primo = [...giorni].sort()[0] ?? spostaGiorno(oggi, 1), n = Math.min(31, Number(durata[1]));
    giorni.clear(); [primo, ...giorniLavorativiDopo(primo, Math.max(0, n - 1), lavorativo)].forEach(aggiungi);
  }
  return { giorni: [...giorni].sort(), resto };
}

export function capisci(testo: string, c: { persone: readonly PersonaGiorno[]; squadre: readonly SquadraGiorno[]; mezzi: readonly MezzoGiorno[]; commesse: readonly CommessaGiorno[] }, oggi: string, lavorativo: (g: string) => boolean): Capito {
  // La nota resta com'è stata detta, e i nomi che contiene non mandano nessuno in cantiere.
  const nota = /(?:^|[\s,.;])(?:(?:nota|ricorda(?:rsi|ti|tevi|re)?|avvisa(?:li|lo)?)[\s:,]+(?:di\s+|che\s+)?(.+)|((?:portar[ei]|portate|passar[ei]|passate|prendere|prendete)\s.+))$/is.exec(testo);
  const detto = nota ? testo.slice(0, nota.index) : testo;
  let s = pulisci(detto).split(" ").map((p, n, tutte) => NUMERI[p] && !["un", "uno", "una"].includes(p) ? String(NUMERI[p]) : p === "uno" && !tutte[n + 1] ? "1" : p).join(" ");
  const g = leggiGiorni(s, oggi, lavorativo); s = g.resto;
  const o = leggiOrario(s); s = o?.resto ?? s;

  const w = s.split(" ").filter(Boolean), usata = w.map(() => false), incerti: string[] = [];
  const trova = (k: string[]) => { if (!k.length) return -1; for (let i = 0; i + k.length <= w.length; i++) if (k.every((x, j) => w[i + j] === x && !usata[i + j])) return i; return -1; };
  const usa = (i: number, n: number) => { for (let j = i; j < i + n; j++) usata[j] = true; };
  const persone = new Set<string>(), mezzi = new Set<string>(), fuori = new Set<string>();
  const esclusa = (i: number) => ["senza", "tranne", "eccetto", "escluso"].includes(w[i - 1]) || (w[i - 1] === "e" && w.slice(0, i).includes("senza") && usata[i - 2] && ["senza", "tranne"].includes(w[i - 3]));

  // Squadre: col nome intero, o «la squadra di Colombo».
  const nomeSquadra = (x: string) => parole(x).filter((p) => p !== "squadra" && !LUOGO.has(p));
  for (let i = w.indexOf("squadra"); i >= 0; i = w.indexOf("squadra", i + 1)) {
    const da = LUOGO.has(w[i + 1]) ? i + 2 : i + 1;
    const simili = c.squadre.filter((q) => { const k = nomeSquadra(q.nome); return k.length && k.every((x, j) => w[da + j] === x); });
    if (simili.length === 1) { simili[0].componenti.forEach((id) => persone.add(id)); usa(i, da - i + nomeSquadra(simili[0].nome).length); }
    else if (simili.length > 1) incerti.push(`squadra ${w[da] ?? ""}`.trim());
  }
  // Mezzi: nome intero o targa; «il furgone» da solo vale se ce n'è uno.
  for (const m of c.mezzi) for (const k of [parole(m.nome), parole(m.targa)]) { const i = trova(k); if (i >= 0) { mezzi.add(m.id); usa(i, k.length); } }
  w.forEach((p, i) => {
    if (usata[i] || p.length < 4 || VUOTE.has(p) || !["con", "col", "il", "un", "e", "lo", "la"].includes(w[i - 1])) return;
    const simili = c.mezzi.filter((m) => parole(m.nome)[0] === p);
    if (!simili.length) return;
    usata[i] = true;
    if (simili.length === 1) mezzi.add(simili[0].id); else incerti.push(p);
  });
  // Persone: prima nome e cognome, poi il solo nome, se non è dopo una parola che indica il posto.
  const metti = (id: string, i: number) => (esclusa(i) ? fuori : persone).add(id);
  const dopoLuogo = (i: number) => LUOGO.has(w[i - 1]);
  for (const p of c.persone) for (const k of [[...parole(p.nome), ...parole(p.cognome)], [...parole(p.cognome), ...parole(p.nome)]]) {
    const i = parole(p.cognome).length ? trova(k) : -1;
    if (i >= 0 && !dopoLuogo(i)) { metti(p.id, i); usa(i, k.length); }
  }
  const singolo = (i: number, dove: "nome" | "cognome") => {
    if (usata[i] || w[i].length < 2 || VUOTE.has(w[i])) return;
    const simili = c.persone.filter((p) => parole(p[dove]).join(" ") === w[i] || (dove === "nome" && parole(p.nome)[0] === w[i]));
    if (!simili.length) return;
    usata[i] = true;
    if (simili.length === 1) metti(simili[0].id, i); else incerti.push(w[i][0].toUpperCase() + w[i].slice(1));
  };
  w.forEach((_, i) => { if (!dopoLuogo(i)) singolo(i, "nome"); });

  // Il cantiere: vincono le parole più rare. «Rossi» detto dopo «da» è il cliente, non l'operaio Rossi.
  const libere = w.map((p, i) => ({ p, i })).filter(({ p, i }) => !usata[i] && p.length >= 3 && !VUOTE.has(p) && !/^\d+$/.test(p));
  const aperte = c.commesse.filter((x) => !x.chiusa).map((x) => ({ x, k: new Set([x.cliente, x.descrizione, x.indirizzo, x.codice].flatMap(parole)), cliente: new Set(parole(x.cliente)) }));
  const quante = new Map(libere.map(({ p }) => [p, aperte.filter((a) => a.k.has(p)).length]));
  const punti = aperte.map((a) => ({ x: a.x, n: libere.reduce((t, { p, i }) => t + (a.k.has(p) ? (1 + (a.cliente.has(p) ? .5 : 0) + (dopoLuogo(i) ? .5 : 0)) / Math.sqrt(quante.get(p)!) : 0), 0) })).filter((a) => a.n > 0);
  const massimo = Math.max(0, ...punti.map((a) => a.n));
  const cantieri = punti.filter((a) => a.n > massimo - 1e-9).map((a) => a.x);
  const delCantiere = new Set(cantieri.length ? [...aperte.find((a) => a.x === cantieri[0])!.k] : []);
  // Quel che resta può essere un cognome: «Mariani va da Verdi».
  libere.forEach(({ p, i }) => { if (!delCantiere.has(p) && !dopoLuogo(i)) singolo(i, "cognome"); });
  fuori.forEach((id) => persone.delete(id));
  const cerca = libere.filter(({ p, i }) => !usata[i] && (delCantiere.size ? delCantiere.has(p) : dopoLuogo(i) || (i > 0 && dopoLuogo(i - 1)))).map(({ p }) => p).join(" ");
  return { testo: testo.trim(), giorni: g.giorni, inizio: o?.inizio ?? null, fine: o?.fine ?? null, cantieri: cantieri.length > 6 ? [] : cantieri, cerca, persone: [...persone], mezzi: [...mezzi], nota: (nota?.[1] ?? nota?.[2])?.trim().replace(/[.\s]+$/, "") || null, incerti: [...new Set(incerti)] };
}
