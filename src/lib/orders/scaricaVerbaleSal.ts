/**
 * Il verbale SAL come PDF da scaricare, con testo selezionabile e intestazioni ripetute.
 *
 * Rilegge l'HTML di `generate-sal-pdf/render.ts`, quindi lo segue per nome delle classi: il 09/12/2026 il verbale è
 * stato ridisegnato, qui si cercava ancora la testata vecchia e «Scarica PDF» si fermava sempre. Ora
 * `scaricaVerbaleSal.test.ts` parte dal verbale vero e controlla che ogni parola arrivi nel PDF.
 */
import type { FormatoVerbaleSal } from "./formatiVerbaleSal";

type Blocco = Record<string, unknown>;
type FormatoScaricabile = Exclude<FormatoVerbaleSal, "sintetico">;

const MARGINE = 40;
const LARGHEZZA = 595.28 - 2 * MARGINE;
const testo = (n: Node | null | undefined) => n?.textContent?.replace(/\s+/g, " ").trim() ?? "";
const ha = (e: Element, classe: string) => e.classList.contains(classe);
/** Il segno di spunta non c'è nel carattere del PDF: il colore verde basta. */
const senzaSpunta = (t: string) => t.replace(/^[✓✔]\s*/u, "");

/** Come color-mix: `quota` parti di `a`, il resto di `b`. */
function mescola(a: string, b: string, quota: number) {
  const canali = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const altro = canali(b);
  return `#${canali(a).map((v, i) => Math.round(v * quota + altro[i] * (1 - quota)).toString(16).padStart(2, "0")).join("")}`;
}

function coloriDelVerbale(css: string) {
  const leggi = (nome: string, difetto: string) => css.match(new RegExp(`--${nome}:\\s*(#[\\dA-Fa-f]{6})(?=\\s*[;}])`))?.[1] ?? difetto;
  const accento = leggi("accent", "#243C63");
  const inchiostro = leggi("ink", "#182437");
  return {
    accento, inchiostro, evidenza: leggi("evidenza", accento), tenue: leggi("muted", "#526174"), linea: leggi("line", "#DCE3ED"),
    ok: leggi("ok", "#197149"), avviso: leggi("warn", "#B45309"), secondario: "#4B5563", filo: "#C9D0DA", filoLeggero: "#EEF0F4", prima: "#9AA3B0",
    colonna: mescola(accento, "#FFFFFF", 0.06), totale: mescola(accento, "#FFFFFF", 0.1), scuro: mescola(accento, inchiostro, 0.6),
  };
}
type Colori = ReturnType<typeof coloriDelVerbale>;

/** Una barra di avanzamento: il già fatto in grigio, questo SAL a colore. */
function barra(prima: Element | null, ora: Element | null, larghezza: number, altezza: number, c: Colori): Blocco {
  const quota = (e: Element | null) => Math.min(100, Math.max(0, parseFloat((e as HTMLElement | null)?.style.width ?? "") || 0)) / 100;
  const pezzo = (x: number, w: number, color: string) => ({ type: "rect", x, y: 0, w, h: altezza, r: altezza / 2, color });
  const [p, o] = [quota(prima) * larghezza, quota(ora) * larghezza];
  // Il grigio va sopra al colore: affiancati, i due bordi tondi lasciavano uno stacco.
  return { canvas: [pezzo(0, larghezza, c.linea), ...(o > 0 ? [pezzo(0, p + o, c.evidenza)] : []), ...(p > 0 ? [pezzo(0, p, c.prima)] : [])] };
}

function tabellaLavorazioni(tabella: HTMLTableElement, c: Colori): Blocco {
  const righe = Array.from(tabella.rows);
  const colonne = tabella.tHead?.rows[0]?.cells.length ?? 2;
  const confronto = ha(tabella, "con-confronto");
  // La colonna segue il numero più lungo: con importi a sette cifre le cifre non si toccano.
  const larghezze = Array.from({ length: colonne }, (_, i) => {
    if (i === 0) return 14;
    if (i === 1) return "*";
    const cifre = Math.max(...righe.filter((r) => r.cells.length === colonne).map((r) => testo(r.cells[i]).length).slice(1), 0);
    const barretta = righe.some((r) => r.cells[i]?.querySelector(".traccia"));
    return barretta ? (confronto ? 44 : 62) : Math.max(cifre <= 5 ? 26 : 42, cifre * 4.7);
  });
  const tipo = righe.map((r) => r.parentElement?.tagName === "THEAD" ? "testa" : ha(r, "totale") ? "totale" : ha(r, "riga-sottofase") ? "sotto" : "fase");
  const body = righe.map((riga, n) => Array.from(riga.cells).flatMap((cella, i) => {
    const ultima = i === riga.cells.length - 1;
    const quota = confronto && (ha(cella, "quota") || (tipo[n] === "totale" && ultima));
    const testa = tipo[n] === "testa";
    const base: Blocco = {
      colSpan: cella.colSpan,
      alignment: i === 0 ? "center" : i === 1 || cella.colSpan > 1 ? "left" : "right",
      bold: testa || (tipo[n] === "fase" && i > 0) || tipo[n] === "totale" || (quota && ha(riga, "muove")),
      color: quota ? c.scuro : testa || i === 0 ? c.tenue : tipo[n] === "sotto" ? c.secondario : c.inchiostro,
      fontSize: testa ? 6.6 : tipo[n] === "sotto" ? 8 : 8.7,
      ...(quota ? { fillColor: c.colonna } : {}),
    };
    const vuote = Array.from({ length: cella.colSpan - 1 }, () => ({}));
    const traccia = cella.querySelector(".traccia");
    if (traccia) {
      const larga = confronto ? 16 : 30;
      return [{ columns: [
        { ...barra(traccia.querySelector(".prima"), traccia.querySelector(".ora"), larga, 3.4, c), width: larga, margin: [0, 3.6, 0, 0] },
        { text: testo(cella.querySelector(".sal-pct > span")), width: "*", alignment: "right", bold: true },
      ], columnGap: 2, fontSize: 8.7, color: c.inchiostro }, ...vuote];
    }
    const unita = cella.querySelector(".unita");
    if (testa) return [{ ...base, text: [testo(cella).replace(testo(unita), "").trim().toUpperCase(), ...(unita ? [{ text: ` ${testo(unita)}`, bold: false }] : [])], margin: [0, 1, 0, 1], verticalAlignment: "bottom" }, ...vuote];
    const dettaglio = cella.querySelector(".voce-dettaglio");
    if (dettaglio) {
      // «510 su 850 m» va a capo tutta insieme, mai con l'unità da sola.
      const misura = testo(dettaglio.querySelector(".qta")).replace(/ /g, "\u00a0");
      return [{ ...base, text: [testo(dettaglio.querySelector("span")), ...(misura ? [{ text: `   ${misura}`, color: c.tenue }] : [])], margin: [8, 0, 0, 0] }, ...vuote];
    }
    const nota = cella.querySelector(":scope > .nota");
    if (nota) {
      const nome = Array.from(cella.childNodes).filter((x) => x !== nota).map((x) => testo(x)).filter(Boolean).join(" ");
      return [{ ...base, stack: [nome, { text: testo(nota), bold: false, fontSize: 7.8, color: c.tenue, margin: [0, 1, 0, 0] }] }, ...vuote];
    }
    return [{ ...base, text: testo(cella) }, ...vuote];
  }));
  const forte = (i: number) => i <= 1 || i === righe.length || tipo[i] === "totale";
  return {
    table: { widths: larghezze, body, headerRows: tabella.tHead?.rows.length ?? 0, keepWithHeaderRows: 1, dontBreakRows: true },
    layout: {
      vLineWidth: () => 0,
      hLineWidth: (i: number) => forte(i) ? 0.75 : tipo[i] === "sotto" && tipo[i - 1] !== "sotto" ? 0 : 0.5,
      hLineColor: (i: number) => forte(i) ? c.inchiostro : tipo[i] === "sotto" ? c.filoLeggero : c.filo,
      paddingLeft: () => 3, paddingRight: () => 3,
      paddingTop: (i: number) => tipo[i] === "sotto" ? 2.2 : 4, paddingBottom: (i: number) => tipo[i] === "sotto" ? 2.6 : 4,
    },
    margin: [0, 0, 0, 4],
  };
}

/** Il conto (certificato, quota o contratto): voce a sinistra, importo a destra, l'ultima riga in evidenza. */
function tabellaConto(tabella: HTMLTableElement, c: Colori): Blocco {
  const righe = Array.from(tabella.rows);
  const e = (i: number, classe: string) => !!righe[i] && ha(righe[i], classe);
  const body = righe.map((riga, i) => {
    const totale = e(i, "totale");
    const stile: Blocco = {
      bold: totale || e(i, "forte"), fontSize: totale ? 10 : e(i, "capoverso") ? 7.8 : 9,
      color: totale ? c.scuro : e(i, "sotto") ? c.secondario : e(i, "capoverso") ? c.tenue : c.inchiostro,
      ...(totale ? { fillColor: c.totale } : {}),
    };
    const [voce, importo] = Array.from(riga.cells);
    const piccolo = voce.querySelector("small");
    const nome = { ...stile, text: [testo(voce).replace(testo(piccolo), "").trim(), ...(piccolo ? [{ text: testo(piccolo), fontSize: 7.8, bold: false }] : [])], margin: [e(i, "sotto") ? 9 : 0, 0, 0, 0] };
    return importo ? [nome, { ...stile, text: testo(importo), alignment: "right", noWrap: true }] : [{ ...nome, colSpan: 2 }, {}];
  });
  const filo = (i: number) => i > 0 && i < righe.length && (e(i, "totale") ? 1.5 : e(i, "filo") || (e(i - 1, "sotto") && e(i, "forte")) ? 0.5 : 0);
  return {
    table: { widths: ["*", "auto"], body, dontBreakRows: !insieme(tabella) },
    layout: {
      vLineWidth: () => 0, hLineWidth: (i: number) => filo(i) || 0, hLineColor: (i: number) => e(i, "totale") ? c.evidenza : c.filo,
      paddingLeft: () => 4, paddingRight: () => 4,
      paddingTop: (i: number) => e(i, "totale") ? 5 : e(i, "sotto") ? 1.6 : 3.2, paddingBottom: (i: number) => e(i, "totale") ? 5 : e(i, "sotto") ? 1.6 : 3.2,
    },
  };
}

function titolo(e: Element | null, c: Colori, larghezza = LARGHEZZA): Blocco {
  return { stack: [
    { text: testo(e).toUpperCase(), fontSize: 8, bold: true, color: c.accento, characterSpacing: 0.8 },
    { canvas: [{ type: "line", x1: 0, x2: larghezza, y1: 3, y2: 3, lineWidth: 0.75, lineColor: c.linea }] },
  ], margin: [0, 8, 0, 4] };
}

function avanzamento(e: Element, c: Colori, larghezza: number): Blocco {
  const numero = e.querySelector(".p");
  const spiega = numero?.querySelector("small");
  const righe = Array.from(e.querySelectorAll(".sal-legenda > div"), (riga) => {
    const segno = riga.querySelector("i");
    const nome = Array.from(riga.childNodes).filter((n) => n.nodeType === 3).map((n) => testo(n)).filter(Boolean).join(" ");
    const colore = segno && ha(segno, "ora") ? c.evidenza : segno && ha(segno, "prima") ? c.prima : c.linea;
    return [
      { canvas: [{ type: "rect", x: 0, y: 2.2, w: 5.5, h: 5.5, r: 1.2, color: colore }] },
      { text: nome, color: c.tenue }, { text: testo(riga.querySelector("b")), bold: true, alignment: "right", noWrap: true }, { text: testo(riga.querySelector("em")), color: c.tenue, alignment: "right", noWrap: true },
    ];
  });
  const striscia = e.querySelector(".sal-barra");
  return { stack: [
    titolo(e.querySelector(".doc-sezione"), c, larghezza),
    { text: [{ text: testo(numero).replace(testo(spiega), "").trim(), fontSize: 17, bold: true, color: c.evidenza }, ...(spiega ? [{ text: `  ${testo(spiega)}`, fontSize: 7.8, color: c.tenue }] : [])] },
    ...(striscia ? [{ ...barra(striscia.querySelector(".prima"), striscia.querySelector(".ora"), larghezza, 5.5, c), margin: [0, 5, 0, 4] }] : []),
    ...(righe.length ? [{ table: { widths: [6, "*", "auto", 30], body: righe }, fontSize: 8, layout: { hLineWidth: () => 0, vLineWidth: () => 0, paddingLeft: () => 0, paddingRight: () => 3, paddingTop: () => 1, paddingBottom: () => 1 } }] : []),
    { text: testo(e.querySelector(":scope > .nota")), fontSize: 7.8, color: c.tenue, margin: [0, 2, 0, 0] },
  ] };
}

/**
 * Dentro `sal-fine` (conto e firme sullo stesso foglio) niente blocchi «unbreakable»: di quelli pdfmake non sa su che
 * foglio cadono, e la regola che porta tutto al foglio dopo (`pageBreakBefore`) non li vedrebbe.
 */
const insieme = (e: Element) => e.closest(".sal-fine") !== null;

function firme(e: Element, c: Colori): Blocco {
  const riquadri = Array.from(e.querySelectorAll(".sal-firma"));
  // 9 punti di margine per lato e i bordi: la riga della firma non deve allargare il riquadro oltre il foglio.
  const spazio = 11, larga = (LARGHEZZA - spazio * (riquadri.length - 1) - 0.75 * riquadri.length * 2) / Math.max(1, riquadri.length) - 18.5;
  const riga = (y: number, lineColor: string) => ({ canvas: [{ type: "line", x1: 0, x2: larga, y1: y, y2: y, lineWidth: 0.5, lineColor }] });
  const cella = (r: Element): Blocco => ({ border: [true, true, true, true], stack: Array.from(r.children).flatMap((x): Blocco[] => {
    if (ha(x, "ruolo")) return [{ text: testo(x).toUpperCase(), fontSize: 6.6, bold: true, color: c.tenue, characterSpacing: 0.6 }];
    if (ha(x, "spazio")) return [riga(28, c.inchiostro)];
    if (ha(x, "luogo")) return [riga(12, c.linea)];
    const verde = /var\(--ok\)/.test(x.getAttribute("style") ?? "");
    const parti = x.children.length && !x.querySelector("a") ? Array.from(x.children) : [x];
    return parti.map((p, i) => ({ text: senzaSpunta(testo(p)), fontSize: ha(p, "nota") ? 7.8 : 9, bold: !ha(p, "nota"), color: verde ? c.ok : ha(p, "nota") ? c.tenue : c.inchiostro, margin: [0, i === 0 && !ha(x, "nota") ? 6 : 2, 0, 0], ...(p.querySelector("a") ? { link: p.querySelector("a")!.getAttribute("href") } : {}) }));
  }) });
  const colonne = riquadri.flatMap((r, i) => i ? [{ text: "", border: [false, false, false, false] }, cella(r)] : [cella(r)]);
  return { stack: [
    titolo(e.querySelector(".doc-sezione"), c),
    { text: testo(e.querySelector(":scope > p")), margin: [0, 0, 0, 7] },
    { table: { widths: riquadri.flatMap((_, i) => i ? [spazio, "*"] : ["*"]), body: [colonne] }, layout: { hLineWidth: () => 0.75, vLineWidth: () => 0.75, hLineColor: () => c.linea, vLineColor: () => c.linea, paddingLeft: (i: number) => i % 2 ? 0 : 9, paddingRight: (i: number) => i % 2 ? 0 : 9, paddingTop: () => 7, paddingBottom: () => 7 } },
  ] };
}

/** Un pezzo del verbale. Quello che non riconosce lo scrive come testo: meglio meno bello che mancante. */
function blocco(e: Element, c: Colori, larghezza = LARGHEZZA): Blocco | null {
  if (ha(e, "riferimenti") || ha(e, "sal-foto") || !testo(e)) return null;
  if (e.tagName === "TABLE") return ha(e, "sal-lavorazioni") ? tabellaLavorazioni(e as HTMLTableElement, c) : tabellaConto(e as HTMLTableElement, c);
  const dentro = (l = larghezza) => Array.from(e.children, (f) => blocco(f, c, l)).filter((x): x is Blocco => x !== null);
  if (ha(e, "doc-sezione")) return titolo(e, c, larghezza);
  if (ha(e, "sal-parti")) {
    const campi = Array.from(e.querySelectorAll(".campo"), (campo): Blocco => {
      const valore = campo.querySelector(".valore");
      const nota = valore?.querySelector(".nota");
      return { border: [false, false, false, true], stack: [
        { text: testo(campo.querySelector(".etichetta")).toUpperCase(), fontSize: 6.6, bold: true, color: c.tenue, characterSpacing: 0.6 },
        { text: testo(valore).replace(testo(nota), "").trim(), margin: [0, 2, 0, 0] },
        ...(nota ? [{ text: testo(nota), fontSize: 7.8, color: c.tenue, margin: [0, 1, 0, 0] }] : []),
      ] };
    });
    const vuota = { text: "", border: [false, false, false, false] };
    const tre = ha(e, "tre"), perRiga = tre ? 3 : 2;
    const righe = Array.from({ length: Math.ceil(campi.length / perRiga) }, (_, i) => Array.from({ length: perRiga }, (_v, j) => campi[i * perRiga + j] ?? vuota).flatMap((x, j) => j ? [vuota, x] : [x]));
    return { table: { widths: tre ? ["31%", 16, "*", 16, "31%"] : ["*", 24, "*"], body: righe }, layout: { hLineWidth: () => 0.5, vLineWidth: () => 0, hLineColor: () => c.linea, paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 4, paddingBottom: () => 5 }, margin: [0, 0, 0, 11] };
  }
  if (ha(e, "sal-riepilogo")) {
    const [accanto, conto, avanz] = [".sal-accanto", ".sal-col-conto", ".sal-avanz"].map((s) => e.querySelector(`:scope > ${s}`));
    const vuoto = 22, largaConto = (LARGHEZZA - vuoto) * 0.6, altra = LARGHEZZA - vuoto - largaConto;
    // Il conto può stare in un contenitore senza nome (il verbale di prima del 23/12/2026): si scrive lo stesso.
    const pezziConto = [...Array.from(conto?.children ?? []), ...Array.from(e.children).filter((x) => x !== accanto && x !== conto && x !== avanz)];
    const colonnaConto = { width: largaConto, stack: pezziConto.map((f) => blocco(f, c, largaConto)).filter(Boolean) };
    const fianco = avanz ? { width: altra, ...avanzamento(avanz, c, altra) } : { width: altra, stack: accanto ? Array.from(accanto.children, (f) => blocco(f, c, altra)).filter(Boolean) : [] };
    return { unbreakable: !insieme(e), columns: avanz ? [colonnaConto, fianco] : [fianco, colonnaConto], columnGap: vuoto, margin: [0, 0, 0, 4] };
  }
  if (ha(e, "sal-firme")) return firme(e, c);
  if (ha(e, "sal-note")) return { text: e.textContent?.trim() ?? "" };
  if (ha(e, "sal-allegati")) return { stack: [titolo(e.querySelector(".doc-sezione"), c, larghezza), { ol: Array.from(e.querySelectorAll("li"), (li) => testo(li)) }] };
  if (ha(e, "sal-chiusura")) return { unbreakable: !insieme(e), stack: dentro() };
  if (ha(e, "sal-nota-verbale")) return { stack: dentro() };
  // Il conto con le firme (`sal-fine`: tutto sullo stesso foglio) e ogni altro contenitore: mai appiattiti in un testo unico.
  if (e.querySelector("table, .doc-sezione, .sal-firme")) return { ...(ha(e, "sal-fine") ? { id: "sal-fine" } : {}), stack: dentro() };
  if (ha(e, "nota")) return { text: testo(e), fontSize: 7.8, color: c.tenue, margin: [0, 2, 0, 2] };
  if (testo(e).startsWith("BOZZA -")) return { text: testo(e), bold: true, color: c.avviso, margin: [0, 4, 0, 2] };
  return { text: testo(e), margin: [0, 0, 0, 4] };
}

function righePiede(doc: Document, css: string) {
  const proprio = Array.from(doc.querySelectorAll(".piede-proprio > div"), testo).filter(Boolean);
  if (proprio.length) return proprio;
  const fonti = css.match(/@bottom-center\s*\{\s*content:\s*([^;]+);/)?.[1] ?? "";
  return Array.from(fonti.matchAll(/"((?:\\.|[^"\\])*)"/g), ([, riga]) => riga)
    .filter(riga => riga !== "\\A " && riga !== "Pag. " && riga !== " / ")
    .map(riga => riga.replace(/\\(3C |["\\])/g, (_, carattere: string) => carattere === "3C " ? "<" : carattere));
}

async function caricaLogo(src: string | null) {
  if (!src) return null;
  const compatibile = /^data:image\/(png|jpeg);base64,/i;
  if (compatibile.test(src)) return src;
  if (!/^https?:\/\//i.test(src)) return null;
  try {
    const response = await fetch(src, { credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(2500) });
    if (!response.ok || !/^image\/(png|jpeg)(?:;|$)/i.test(response.headers.get("content-type") ?? "")) return null;
    const blob = await response.blob();
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === "string" && compatibile.test(reader.result) ? reader.result : null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

function leggiVerbale(html: string) {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const pagina = doc.querySelector(".page");
  const testata = pagina?.querySelector(".sal-testa");
  if (!pagina || !testata || !pagina.querySelector<HTMLTableElement>("table.sal-lavorazioni")?.tBodies[0]?.rows.length) throw new Error("Il verbale non contiene una tabella SAL valida.");
  return { doc, pagina, testata, css: doc.querySelector("style")?.textContent ?? "" };
}

/** Ogni testo che il PDF scrive. */
function scritto(n: unknown): string[] {
  if (typeof n === "string") return [n];
  if (Array.isArray(n)) return n.flatMap(scritto);
  return n && typeof n === "object" ? ["text", "stack", "columns", "table", "body", "ol"].flatMap((k) => scritto((n as Blocco)[k])) : [];
}

/**
 * Gli importi del verbale che il PDF non riporterebbe. Il verbale nasce nella funzione e il PDF nel sito, che si
 * pubblicano in momenti diversi: un pezzo non riconosciuto non deve sparire da un documento da firmare senza dirlo.
 */
function importiPersi(pagina: Element, content: Blocco[]) {
  const conta = (testi: string[]) => {
    const quante = new Map<string, number>();
    for (const x of testi.join(" ").match(/\d[\d.]*,\d{2}(?!\d)/g) ?? []) quante.set(x, (quante.get(x) ?? 0) + 1);
    return quante;
  };
  const giro = pagina.ownerDocument.createTreeWalker(pagina, 4 /* solo i testi */);
  const testi: string[] = [];
  while (giro.nextNode()) if (!giro.currentNode.parentElement?.closest(".riferimenti, .sal-foto")) testi.push(giro.currentNode.textContent ?? "");
  const nelPdf = conta(scritto(content));
  return Array.from(conta(testi)).filter(([importo, volte]) => (nelPdf.get(importo) ?? 0) < volte).map(([importo]) => importo);
}

/** La definizione per pdfmake, senza disegnarla: è quello che la prova confronta col verbale. */
export function definizioneVerbaleSal(html: string, formato: FormatoScaricabile, logo: string | null = null) {
  const { doc, pagina, testata, css } = leggiVerbale(html);
  const c = coloriDelVerbale(css);
  const piede = righePiede(doc, css);
  const data = testo(testata.querySelector(".sal-data")) + (formato === "completo" ? " · Cumulativo" : "");
  const etichetta = testata.querySelector(".doc-etichetta");
  const content: Blocco[] = [{
    columns: [
      logo ? { image: logo, fit: [190, 44], width: "*", margin: [0, 14, 0, 0] } : { text: testo(testata.querySelector(".ragione")) || piede[0]?.split(" — ")[0] || "", fontSize: 14, bold: true, width: "*", margin: [0, 34, 0, 0] },
      { width: "auto", alignment: "right", stack: [
        { text: testo(testata.querySelector(".sal-kicker")).toUpperCase(), fontSize: 7, bold: true, color: c.tenue, characterSpacing: 0.9 },
        { text: testo(testata.querySelector(".sal-numero")), fontSize: 21, bold: true, color: c.evidenza, margin: [0, 1, 0, 0] },
        { text: data, fontSize: 8.5, color: c.tenue },
        ...(etichetta ? [{ text: testo(etichetta).toUpperCase(), fontSize: 7, bold: true, color: ha(etichetta, "ok") ? c.ok : c.accento, margin: [0, 4, 0, 0] }] : []),
      ] },
    ],
    columnGap: 14, margin: [0, 0, 0, 7],
  }, { canvas: [{ type: "line", x1: 0, x2: LARGHEZZA, y1: 0, y2: 0, lineWidth: 1.5, lineColor: c.evidenza }], margin: [0, 0, 0, 7] }];
  for (const e of Array.from(pagina.children)) {
    const pezzo = e === testata ? null : blocco(e, c);
    if (pezzo) content.push(pezzo);
  }
  if (importiPersi(pagina, content).length) throw new Error("Il PDF non riporterebbe tutti gli importi del verbale. Apri «Verbale PDF» e usa «Stampa o salva PDF».");
  return {
    pageSize: "A4" as const, pageMargins: [MARGINE, 34, MARGINE, Math.max(38, 24 + 9 * piede.length)],
    info: { title: doc.title, subject: data }, defaultStyle: { font: "Roboto", fontSize: 9.2, color: c.inchiostro, lineHeight: 1.12 },
    content,
    // Conto e firme sullo stesso foglio, come nel verbale. Non «unbreakable»: quello che supera un foglio andrebbe perso.
    pageBreakBefore: (n: { id?: string; pageNumbers: number[] }) => n.id === "sal-fine" && n.pageNumbers.length > 1,
    footer: (foglio: number, fogli: number) => ({
      text: [...piede, `Pag. ${foglio} / ${fogli}`].join("\n"), color: c.tenue, fontSize: 7, alignment: "center", margin: [MARGINE, 6, MARGINE, 0],
    }),
  };
}

/** Impagina il verbale validato dall'app come PDF. */
export async function generaVerbaleSalScaricabile(html: string, formato: FormatoScaricabile): Promise<Uint8Array> {
  const { testata } = leggiVerbale(html);
  const [modulo, font, logo] = await Promise.all([
    import("pdfmake/build/pdfmake.min.js"), import("pdfmake/build/vfs_fonts.js"),
    caricaLogo(testata.querySelector(".logo img")?.getAttribute("src") ?? null),
  ]);
  modulo.default.addVirtualFileSystem(font.default);
  return modulo.default.createPdf(definizioneVerbaleSal(html, formato, logo) as never).getBuffer();
}
