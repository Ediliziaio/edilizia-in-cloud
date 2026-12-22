/**
 * Formule dei KPI calcolati: «{opportunities_won} / {leads_new} * 100».
 *
 * Un linguaggio piccolo e chiuso — numeri, metriche fra graffe, + − × ÷,
 * parentesi e quattro funzioni — letto da un parser scritto qui. Niente
 * `eval`, niente `Function`, niente SQL: una formula non può fare altro che
 * aritmetica sulle metriche che chi guarda ha già il permesso di leggere
 * (ogni operando passa da `get_metric`, coi suoi controlli).
 *
 * Un risultato che non si può calcolare è `null`, mai 0: divisione per zero,
 * operando assente o non autorizzato diventano «n.d.» a schermo.
 */

export type NodoFormula =
  | { tipo: "numero"; valore: number }
  | { tipo: "metrica"; id: string }
  | { tipo: "unario"; arg: NodoFormula }
  | { tipo: "binario"; op: "+" | "-" | "*" | "/"; sx: NodoFormula; dx: NodoFormula }
  | { tipo: "funzione"; nome: FunzioneFormula; args: NodoFormula[] };

export type FunzioneFormula = "min" | "max" | "abs" | "round";

const FUNZIONI: Record<FunzioneFormula, { min: number; max: number }> = {
  min: { min: 2, max: 8 },
  max: { min: 2, max: 8 },
  abs: { min: 1, max: 1 },
  round: { min: 1, max: 2 },
};

export const LUNGHEZZA_MASSIMA_FORMULA = 300;
export const OPERANDI_MASSIMI = 6;

/** Errore da mostrare a chi scrive la formula. `modello` e `parametri` servono a tradurlo:
 *  il messaggio pronto (`message`) è in italiano. */
export class ErroreFormula extends Error {
  readonly modello: string;
  readonly parametri: Record<string, string | number>;
  constructor(modello: string, parametri: Record<string, string | number> = {}) {
    super(modello.replace(/\{(\w+)\}/g, (_, k: string) => String(parametri[k] ?? `{${k}}`)));
    this.modello = modello;
    this.parametri = parametri;
  }
}

type Gettone =
  | { t: "num"; v: number }
  | { t: "met"; v: string }
  | { t: "nome"; v: string }
  | { t: "op"; v: "+" | "-" | "*" | "/" | "(" | ")" | "," };

function gettoni(testo: string): Gettone[] {
  const out: Gettone[] = [];
  let i = 0;
  while (i < testo.length) {
    const c = testo[i];
    if (/\s/.test(c)) { i++; continue; }
    if ("+-*/(),".includes(c)) { out.push({ t: "op", v: c as never }); i++; continue; }
    if (c === "×") { out.push({ t: "op", v: "*" }); i++; continue; }
    if (c === "÷") { out.push({ t: "op", v: "/" }); i++; continue; }
    // Il punto e virgola separa gli argomenti come nei fogli di calcolo italiani, dove la
    // virgola è il decimale: «round(1,5; 1)». La virgola resta ammessa quando non è ambigua.
    if (c === ";") { out.push({ t: "op", v: "," }); i++; continue; }
    if (c === "{") {
      const fine = testo.indexOf("}", i);
      if (fine < 0) throw new ErroreFormula("Manca la graffa di chiusura di una metrica.");
      const id = testo.slice(i + 1, fine).trim();
      if (!/^[a-z][a-z0-9_]{1,60}$/.test(id)) throw new ErroreFormula("«{nome}» non è il nome di una metrica.", { nome: id });
      out.push({ t: "met", v: id });
      i = fine + 1;
      continue;
    }
    const numero = /^\d+(?:[.,]\d+)?/.exec(testo.slice(i));
    if (numero) {
      out.push({ t: "num", v: Number(numero[0].replace(",", ".")) });
      i += numero[0].length;
      continue;
    }
    const nome = /^[a-z]+/i.exec(testo.slice(i));
    if (nome) { out.push({ t: "nome", v: nome[0].toLowerCase() }); i += nome[0].length; continue; }
    throw new ErroreFormula("Carattere non ammesso: «{nome}».", { nome: c });
  }
  return out;
}

/** Legge una formula. Lancia `ErroreFormula` con un messaggio da mostrare a chi la scrive. */
export function leggiFormula(testo: string): NodoFormula {
  const sorgente = (testo ?? "").trim();
  if (!sorgente) throw new ErroreFormula("La formula è vuota.");
  if (sorgente.length > LUNGHEZZA_MASSIMA_FORMULA) throw new ErroreFormula("La formula è troppo lunga.");
  const g = gettoni(sorgente);
  let p = 0;
  let profondita = 0;

  const guarda = () => g[p];
  const eOp = (v: string) => guarda()?.t === "op" && guarda()!.v === v;

  function espressione(): NodoFormula {
    let sx = termine();
    while (eOp("+") || eOp("-")) {
      const op = (g[p++] as { v: "+" | "-" }).v;
      sx = { tipo: "binario", op, sx, dx: termine() };
    }
    return sx;
  }
  function termine(): NodoFormula {
    let sx = fattore();
    while (eOp("*") || eOp("/")) {
      const op = (g[p++] as { v: "*" | "/" }).v;
      sx = { tipo: "binario", op, sx, dx: fattore() };
    }
    return sx;
  }
  function fattore(): NodoFormula {
    if (++profondita > 40) throw new ErroreFormula("La formula è troppo annidata.");
    try {
      const x = guarda();
      if (!x) throw new ErroreFormula("La formula finisce a metà.");
      if (x.t === "op" && x.v === "-") { p++; return { tipo: "unario", arg: fattore() }; }
      if (x.t === "num") { p++; return { tipo: "numero", valore: x.v }; }
      if (x.t === "met") { p++; return { tipo: "metrica", id: x.v }; }
      if (x.t === "op" && x.v === "(") {
        p++;
        const dentro = espressione();
        if (!eOp(")")) throw new ErroreFormula("Manca una parentesi di chiusura.");
        p++;
        return dentro;
      }
      if (x.t === "nome") {
        if (!(x.v in FUNZIONI)) {
          throw new ErroreFormula("«{nome}» non è ammesso. Le metriche vanno fra graffe; le funzioni sono min, max, abs, round.", { nome: x.v });
        }
        const nome = x.v as FunzioneFormula;
        p++;
        if (!eOp("(")) throw new ErroreFormula("Dopo {nome} serve una parentesi.", { nome });
        p++;
        const args: NodoFormula[] = [espressione()];
        while (eOp(",")) { p++; args.push(espressione()); }
        if (!eOp(")")) throw new ErroreFormula("Manca una parentesi di chiusura.");
        p++;
        const { min, max } = FUNZIONI[nome];
        if (args.length < min || args.length > max) throw min === max ? new ErroreFormula("{nome} vuole {n} valori.", { nome, n: min }) : new ErroreFormula("{nome} vuole da {min} a {max} valori.", { nome, min, max });
        return { tipo: "funzione", nome, args };
      }
      throw new ErroreFormula("Qui serve un numero o una metrica.");
    } finally {
      profondita--;
    }
  }

  const albero = espressione();
  if (p < g.length) throw new ErroreFormula("C'è qualcosa in più in fondo alla formula.");
  if (metricheDellaFormula(albero).length > OPERANDI_MASSIMI) {
    throw new ErroreFormula("Una formula usa al massimo {n} metriche diverse.", { n: OPERANDI_MASSIMI });
  }
  return albero;
}

/** Le metriche usate, una volta ciascuna. */
export function metricheDellaFormula(n: NodoFormula): string[] {
  const viste = new Set<string>();
  const visita = (x: NodoFormula) => {
    if (x.tipo === "metrica") viste.add(x.id);
    else if (x.tipo === "unario") visita(x.arg);
    else if (x.tipo === "binario") { visita(x.sx); visita(x.dx); }
    else if (x.tipo === "funzione") x.args.forEach(visita);
  };
  visita(n);
  return [...viste];
}

/** Calcola. `null` se un operando manca o se si divide per zero. */
export function calcolaFormula(n: NodoFormula, valori: Record<string, number | null | undefined>): number | null {
  const v = (x: NodoFormula): number | null => {
    switch (x.tipo) {
      case "numero": return x.valore;
      case "metrica": {
        const y = valori[x.id];
        return typeof y === "number" && Number.isFinite(y) ? y : null;
      }
      case "unario": { const a = v(x.arg); return a == null ? null : -a; }
      case "binario": {
        const a = v(x.sx); const b = v(x.dx);
        if (a == null || b == null) return null;
        if (x.op === "+") return a + b;
        if (x.op === "-") return a - b;
        if (x.op === "*") return a * b;
        return b === 0 ? null : a / b;
      }
      case "funzione": {
        const args = x.args.map(v);
        if (args.some((a) => a == null)) return null;
        const a = args as number[];
        if (x.nome === "min") return Math.min(...a);
        if (x.nome === "max") return Math.max(...a);
        if (x.nome === "abs") return Math.abs(a[0]);
        const cifre = Math.max(0, Math.min(6, Math.trunc(a[1] ?? 0)));
        const scala = 10 ** cifre;
        return Math.round(a[0] * scala) / scala;
      }
    }
  };
  const esito = v(n);
  return esito != null && Number.isFinite(esito) ? esito : null;
}

export interface EsitoControlloFormula {
  ok: boolean;
  errore?: string;
  /** Lo stesso errore da tradurre: frase con segnaposto e valori. */
  erroreModello?: string;
  erroreParametri?: Record<string, string | number>;
  metriche: string[];
  albero?: NodoFormula;
}

/** Controlla una formula contro le metriche che chi scrive può usare. */
export function controllaFormula(testo: string, metricheAmmesse: Iterable<string>): EsitoControlloFormula {
  try {
    const albero = leggiFormula(testo);
    const metriche = metricheDellaFormula(albero);
    const ammesse = new Set(metricheAmmesse);
    const sconosciuta = metriche.find((m) => !ammesse.has(m));
    if (sconosciuta) return { ok: false, errore: `La metrica «${sconosciuta}» non esiste o non è attiva.`, erroreModello: "La metrica «{nome}» non esiste o non è attiva.", erroreParametri: { nome: sconosciuta }, metriche };
    if (metriche.length === 0) return { ok: false, errore: "La formula non usa nessuna metrica.", erroreModello: "La formula non usa nessuna metrica.", metriche };
    return { ok: true, metriche, albero };
  } catch (e) {
    if (e instanceof ErroreFormula) return { ok: false, errore: e.message, erroreModello: e.modello, erroreParametri: e.parametri, metriche: [] };
    return { ok: false, errore: "Formula non valida.", erroreModello: "Formula non valida.", metriche: [] };
  }
}
