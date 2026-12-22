/**
 * Il testo del contratto (22/12/2026): titoli «#», elenchi «- », grassetto «**», corsivo «*»,
 * sottolineato «++» e campi «{{gruppo.campo}}». Lo leggono allo stesso modo l'editor e i due PDF:
 * prima i PDF buttavano via i grassetti, o stampavano i segni così com'erano.
 */
export interface Tratto { t: string; b?: boolean; i?: boolean; u?: boolean }
export type BloccoContratto =
  | { tipo: "vuota" }
  | { tipo: "titolo"; livello: 1 | 2 | 3; testo: string }
  | { tipo: "punto"; tratti: Tratto[] }
  | { tipo: "numero"; numero: number; tratti: Tratto[] }
  | { tipo: "testo"; tratti: Tratto[] };

export const CAMPO_CONTRATTO = /\{\{\s*([a-zA-Z]\w*(?:\.[a-zA-Z]\w*)?)\s*\}\}/g;
const stesso = (a: Tratto, b: Tratto) => !!a.b === !!b.b && !!a.i === !!b.i && !!a.u === !!b.u;
const unisci = (tratti: Tratto[]) => tratti.reduce<Tratto[]>((r, x) => {
  const ultimo = r[r.length - 1];
  if (!x.t) return r;
  if (ultimo && stesso(ultimo, x)) ultimo.t += x.t; else r.push({ ...x });
  return r;
}, []);

/** I segni di stile che contano davvero: un asterisco in «5*3» o in «(*)» resta un asterisco. */
export function trattiDiRiga(riga: string): Tratto[] {
  const segni = [...riga.matchAll(/\\\*|\\\+|\*+|\++/g)].map(m => ({ s: m[0], da: m.index!, prima: riga[m.index! - 1] ?? " ", dopo: riga[m.index! + m[0].length] ?? " " }));
  const stile = { b: false, i: false, u: false };
  const chiude = (dal: number, quale: "b" | "i" | "u") => segni.slice(dal + 1).some(x => /\S/.test(x.prima)
    && (quale === "u" ? x.s === "++" : quale === "b" ? x.s === "**" || x.s === "***" : x.s === "*" || x.s === "***"));
  const tratti: Tratto[] = [];
  let da = 0;
  const testo = (fino: number) => { tratti.push({ t: riga.slice(da, fino), ...stile }); };
  segni.forEach((x, n) => {
    const fine = x.da + x.s.length;
    if (x.s[0] === "\\") { testo(x.da); tratti.push({ t: x.s[1], ...stile }); da = fine; return; }
    const quali: ("b" | "i" | "u")[] = x.s === "++" ? ["u"] : x.s === "**" ? ["b"] : x.s === "*" ? ["i"] : x.s === "***" ? ["b", "i"] : [];
    if (!quali.length) return;
    const valido = quali.every(q => stile[q] ? /\S/.test(x.prima)
      : /\S/.test(x.dopo) && chiude(n, q) && !(x.s === "*" && (/[).,;:]/.test(x.dopo) || /\d/.test(x.prima) && /\d/.test(x.dopo))));
    if (valido) { testo(x.da); for (const q of quali) stile[q] = !stile[q]; da = fine; }
    // Un «**» rimasto spaiato (un campo su più righe dentro un grassetto) non si stampa mai.
    else if (x.s === "**" && (!riga.slice(0, x.da).trim() || !riga.slice(fine).trim())) { testo(x.da); da = fine; }
  });
  testo(riga.length);
  return unisci(tratti);
}

/** Il contrario di `trattiDiRiga`: i segni stanno attaccati alle parole, gli spazi restano fuori. */
export function rigaDaTratti(tratti: Tratto[]): string {
  const pezzi = unisci(tratti).flatMap(x => (x.t.match(/^\s+|\s+$|\S(?:[\s\S]*\S)?/g) ?? []).map(t => ({ ...x, t })));
  const vero = (x?: Tratto) => x && /\S/.test(x.t) ? x : undefined;
  const puliti = pezzi.map((x, n) => {
    if (/\S/.test(x.t)) return { ...x, t: x.t.replace(/([*+])/g, (c, _s, k: number, tutto: string) => c === "+" && tutto[k + 1] !== "+" && tutto[k - 1] !== "+" ? c : `\\${c}`) };
    const a = vero(pezzi[n - 1]), b = vero(pezzi[n + 1]);
    return { t: x.t, b: !!(a?.b && b?.b), i: !!(a?.i && b?.i), u: !!(a?.u && b?.u) };
  });
  let ora: Tratto = { t: "" }, r = "";
  for (const x of [...puliti, { t: "" } as Tratto]) {
    r += `${!!ora.b !== !!x.b ? "**" : ""}${!!ora.i !== !!x.i ? "*" : ""}${!!ora.u !== !!x.u ? "++" : ""}${x.t}`;
    ora = x;
  }
  return r;
}

export function blocchiContratto(testo: string): BloccoContratto[] {
  return testo.replace(/\r\n?/g, "\n").split("\n").map((grezza): BloccoContratto => {
    const riga = grezza.trim();
    if (!riga) return { tipo: "vuota" };
    const titolo = /^(#{1,6})\s+(.+)$/.exec(riga);
    if (titolo) return { tipo: "titolo", livello: Math.min(3, titolo[1].length) as 1 | 2 | 3, testo: trattiDiRiga(titolo[2]).map(x => x.t).join("") };
    const punto = /^[-*•]\s+(.+)$/.exec(riga);
    if (punto) return { tipo: "punto", tratti: trattiDiRiga(punto[1]) };
    const numero = /^(\d{1,3})\.\s+(.+)$/.exec(riga);
    if (numero) return { tipo: "numero", numero: Number(numero[1]), tratti: trattiDiRiga(numero[2]) };
    return { tipo: "testo", tratti: trattiDiRiga(riga) };
  });
}

/** Come si legge un blocco sulla carta: pallino e numero fanno parte della riga. */
export const trattiStampati = (b: BloccoContratto): Tratto[] => b.tipo === "vuota" ? [] : b.tipo === "titolo" ? [{ t: b.testo }]
  : b.tipo === "punto" ? unisci([{ t: "• " }, ...b.tratti]) : b.tipo === "numero" ? unisci([{ t: `${b.numero}. ` }, ...b.tratti]) : b.tratti;
export const haStile = (tratti: Tratto[]) => tratti.some(x => x.b || x.i || x.u);

/** Va a capo per parole, con parole di stile diverso sulla stessa riga. */
export function impaginaTratti(tratti: Tratto[], larghezza: number, misura: (x: Tratto) => number): Tratto[][] {
  const righe: Tratto[][] = [[]];
  let usata = 0;
  // Una parola può cambiare stile a metà: i suoi pezzi vanno a capo insieme.
  const parole: Tratto[][] = [];
  for (const x of tratti) for (const t of x.t.match(/\s+|\S+/g) ?? []) {
    const ultima = parole[parole.length - 1];
    if (/\S/.test(t) && ultima && /\S/.test(ultima[ultima.length - 1].t)) ultima.push({ ...x, t }); else parole.push([{ ...x, t }]);
  }
  for (const parola of parole) {
    const w = parola.reduce((s, x) => s + misura(x), 0);
    const spazio = !/\S/.test(parola[0].t);
    if (usata + w > larghezza && usata > 0) { righe.push([]); usata = 0; if (spazio) continue; }
    if (w > larghezza && !spazio) {
      // Più lunga della riga (una fila di trattini, un indirizzo web): si spezza dove finisce lo spazio.
      for (const x of parola) for (const c of x.t) {
        const largo = misura({ ...x, t: c });
        if (usata + largo > larghezza && usata > 0) { righe.push([]); usata = 0; }
        righe[righe.length - 1].push({ ...x, t: c }); usata += largo;
      }
      continue;
    }
    righe[righe.length - 1].push(...parola); usata += w;
  }
  return righe.map(unisci).filter((r, n) => r.length || n === 0);
}

/** Una clausola dell'archivio (HTML dell'editor dei contratti) coi suoi grassetti ed elenchi. */
export function stiliInTesto(html: string): string {
  if (!/<[a-z]/i.test(html)) return html;
  const segno = (s: string, nomi: string, m: string) => s.replace(new RegExp(`<(${nomi})(?:\\s[^>]*)?>(\\s*)([\\s\\S]*?)(\\s*)</\\1>`, "gi"), (_t, _n, a: string, x: string, z: string) => x ? `${a}${m}${x}${m}${z}` : a + z);
  let r = html.replace(/<h([1-6])\b[^>]*>[\s\S]*?<\/h\1>/gi, t => t.replace(/<\/?(?:strong|b|em|i|u)(?:\s[^>]*)?>/gi, ""))
    .replace(/<ol\b([^>]*)>([\s\S]*?)<\/ol>/gi, (_t, attributi: string, dentro: string) => { let n = Number(/start="(\d+)"/.exec(attributi)?.[1] ?? 1); return `\n${dentro.replace(/<li\b[^>]*>\s*(?:<p\b[^>]*>)?/gi, () => `${n++}. `)}`; })
    .replace(/<li\b[^>]*>\s*(?:<p\b[^>]*>)?/gi, "- ").replace(/<\/p>\s*<\/li>/gi, "</li>");
  r = segno(r, "strong|b", "**"); r = segno(r, "em|i", "*");
  return segno(r, "u", "++");
}
