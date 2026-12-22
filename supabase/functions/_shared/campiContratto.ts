/** Company-defined {{contratto.nome_campo}} variables. No fabricated defaults. */
export type TipoCampoContratto = 'testo' | 'data' | 'numero' | 'importo';
export interface CampoContratto { nome: string; etichetta: string; tipo: TipoCampoContratto }

/**
 * Il tipo sta nel nome del campo, così il testo del contratto basta a sé: niente seconda tabella da tenere allineata.
 * `data_…` è una data, `importo_…` un importo in euro, `num_…` (o un nome che finisce in «giorni») un numero.
 */
const tipoDelNome = (nome: string): TipoCampoContratto =>
  nome.startsWith('data_') ? 'data' : nome.startsWith('importo_') ? 'importo'
    : nome.startsWith('num_') || /(?:giorni|giorno)$/.test(nome) ? 'numero' : 'testo';

/** «num_penale_giornaliera» → «Penale giornaliera». */
export const etichettaDelCampo = (nome: string): string =>
  nome.replace(/^num_/, '').replace(/_/g, ' ').replace(/^./, c => c.toUpperCase());

/** Da quello che scrive l'azienda («Penale giornaliera», importo) al nome nel testo («importo_penale_giornaliera»). */
export function nomeDelCampo(etichetta: string, tipo: TipoCampoContratto = 'testo'): string {
  const base = etichetta.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '_').replace(/^[_0-9]+|_+$/g, '');
  if (!base) return '';
  const prefisso = tipo === 'data' ? 'data_' : tipo === 'importo' ? 'importo_' : tipo === 'numero' ? 'num_' : '';
  const gia = tipoDelNome(base) === tipo;
  // «Data di nascita» chiesta come testo resterebbe una data: il nome lo deve dire.
  const nome = gia ? base : tipo === 'testo' ? `testo_${base}` : prefisso + base;
  const corto = nome.slice(0, 64).replace(/_+$/, '');
  // Tagliando un nome lungo può sparire «giorni» in coda: il tipo non deve cambiare.
  return tipoDelNome(corto) === tipo ? corto : (prefisso + corto).slice(0, 64).replace(/_+$/, '');
}

export function campiContratto(...texts: Array<string | null | undefined>): CampoContratto[] {
  const names = new Set<string>();
  for (const text of texts) for (const match of (text ?? '').matchAll(/\{\{\s*contratto\.([a-z][a-z0-9_]{0,63})\s*\}\}/g)) names.add(match[1]);
  return [...names].map(nome => ({ nome, etichetta: etichettaDelCampo(nome), tipo: tipoDelNome(nome) }));
}
export function leggiValoriContratto(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([k, v]) => /^[a-z][a-z0-9_]{0,63}$/.test(k) && typeof v === 'string'));
}

/** «1.250,50», «1250.50», «€ 1250» → 1250.5. Null se non è un importo solo (allora si stampa com'è scritto). */
function leggiImporto(v: string): number | null {
  const s = v.replace(/€|euro/gi, '').replace(/\s/g, '');
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$|^\d+,\d{1,2}$/.test(s)) return Number(s.replace(/\./g, '').replace(',', '.'));
  return /^\d+(?:\.\d{1,2})?$/.test(s) ? Number(s) : null;
}
const inEuro = (n: number): string => {
  const [intero, decimali] = n.toFixed(2).split('.');
  return `${intero.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${decimali} €`;
};

export function erroriCampiContratto(fields: CampoContratto[], values: Record<string, string>): string[] {
  return fields.flatMap(field => {
    const v = Object.hasOwn(values, field.nome) ? values[field.nome].trim() : '';
    if (!v) return [`${field.etichetta}: da compilare`];
    if (field.tipo === 'numero' && !/^\d+(?:[.,]\d+)?$/.test(v)) return [`${field.etichetta}: numero non valido`];
    if (field.tipo === 'data' && (!/^\d{4}-\d{2}-\d{2}$/.test(v) || !Number.isFinite(Date.parse(v)) || new Date(v).toISOString().slice(0, 10) !== v)) return [`${field.etichetta}: data non valida`];
    return [];
  });
}
export function formattaValoriContratto(values: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(values).map(([k, v]) => {
    if (k.startsWith('data_') && /^\d{4}-\d{2}-\d{2}$/.test(v)) return [k, v.split('-').reverse().join('/')];
    const importo = k.startsWith('importo_') ? leggiImporto(v) : null;
    // «1.250 €» accanto a un «€» già scritto nel testo: il simbolo doppio lo toglie `valoriPerIlDocumento`.
    return [k, importo == null ? v : inEuro(importo)];
  }));
}

/** Come esce un campo non ancora compilato: una riga da riempire a penna, mai un buco nella frase. */
export const RIGA_DA_COMPILARE = '__________';
const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * I valori pronti da mettere nel testo del contratto: date e importi in italiano, caratteri speciali al sicuro
 * (il testo può essere HTML) e la riga vuota dove manca.
 */
export function valoriPerIlDocumento(testo: string | null | undefined, valori: unknown): Record<string, string> {
  const scritti = formattaValoriContratto(leggiValoriContratto(valori));
  return Object.fromEntries(campiContratto(testo).map(({ nome, tipo }) => {
    const v = (scritti[nome] ?? '').trim();
    if (!v) return [nome, RIGA_DA_COMPILARE];
    const conSimbolo = tipo === 'importo' && new RegExp(`(?:€|euro)\\s*(?:<[^>]*>)*\\{\\{\\s*contratto\\.${nome}\\s*\\}\\}|\\{\\{\\s*contratto\\.${nome}\\s*\\}\\}(?:<[^>]*>)*\\s*(?:€|euro)`, 'i').test(testo ?? '');
    return [nome, escape(conSimbolo ? v.replace(/\s*€$/, '') : v)];
  }));
}

/** I campi del testo che non hanno ancora un valore buono, con l'etichetta da mostrare. */
export function campiDaCompletare(testo: string | null | undefined, valori: unknown): CampoContratto[] {
  const v = leggiValoriContratto(valori);
  return campiContratto(testo).filter((c) => erroriCampiContratto([c], v).length > 0);
}

// ── Il contratto incollato ───────────────────────────────────────────────────

/** Un punto da compilare trovato in un contratto incollato: «____», «……», «[importo]». */
export interface PuntoDaCompilare {
  /** La posizione nel testo, che lo identifica. */
  inizio: number;
  scritto: string;
  prima: string;
  dopo: string;
  etichetta: string;
  tipo: TipoCampoContratto;
}

const PUNTO = /(?:_[ \u00a0]?){3,}|(?:\.[ \u00a0]?){4,}|(?:…[ \u00a0]?){2,}|\[(?!\s*\])[^[\]{}<>\n]{1,60}\]|\[\s*\]|\bX{3,}\b/g;
const VUOTE = new Set(['il', 'lo', 'la', 'i', 'gli', 'le', 'l', 'un', 'una', 'uno', 'di', 'del', 'dello', 'della', 'dei', 'degli', 'delle', 'dell',
  'a', 'al', 'alla', 'allo', 'ai', 'agli', 'alle', 'all', 'da', 'dal', 'dalla', 'in', 'nel', 'nella', 'con', 'per', 'su', 'e', 'ed', 'o', 'n', 'pari', 'euro', 'eur',
  'è', 'sono', 'entro', 'giorno', 'sig', 'che', 'sul', 'sulla', 'si', 'non', 'presso', 'sito', 'sita', 'numero', 'nr']);
const GENERICHE = /^(?:da (?:completare|compilare|inserire|definire)|\.+|…+|_+|x+|\*+|-+|omissis)?$/i;

const testoDi = (html: string): string => html.replace(/<\/(?:p|div|li|h[1-6])>|<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '')
  .replace(/&nbsp;|\u00a0/gi, ' ').replace(/&amp;/g, '&').replace(/&(?:rsquo|#39|apos);/g, "'").replace(/&euro;/g, '€').replace(/&[a-z]+;/gi, ' ');

/** Trova i punti da compilare fuori dai tag. Non cambia niente: propone, e l'azienda sceglie. */
export function trovaPuntiDaCompilare(html: string | null | undefined): PuntoDaCompilare[] {
  const testo = html ?? '';
  const trovati: PuntoDaCompilare[] = [];
  const usate = new Map<string, number>();
  for (const pezzo of testo.matchAll(/<[^>]*>|[^<]+/g)) {
    if (pezzo[0].startsWith('<')) continue;
    for (const m of pezzo[0].matchAll(PUNTO)) {
      const inizio = pezzo.index + m.index;
      const scritto = m[0].replace(/[ \u00a0]+$/, '');
      const prima = testoDi(testo.slice(Math.max(0, inizio - 400), inizio)).split('\n').at(-1) ?? '';
      const dopo = testoDi(testo.slice(inizio + scritto.length, inizio + scritto.length + 200)).split('\n')[0];
      const dentro = /^\[(.*)\]$/s.exec(scritto)?.[1].trim() ?? '';
      const conNome = dentro && !GENERICHE.test(dentro) ? dentro.replace(/^(?:inserire|indicare|specificare)\s+/i, '') : '';
      const vicino = `${prima.slice(-24)} ${conNome}`;
      const tipo: TipoCampoContratto = /€\s*$|\b(?:euro|eur)\.?\s*$/i.test(prima) || /^\s*(?:€|euro\b)/i.test(dopo) || /\b(?:importo|prezzo|caparra|acconto)\b/i.test(conNome) ? 'importo'
        : /^\s*(?:%|per\s?cento|giorni|gg\b|mesi|mq\b|m²|ore\b)/i.test(dopo) || /\b(?:giorni|percentuale)\b/i.test(conNome) ? 'numero'
          : /\bdata\b/i.test(vicino) || /\b(?:dal|entro il|in data|il giorno|a partire dal)\s*$|\b(?:inizi\w*|termin\w*|scad\w*|decorr\w*|consegn\w*)\s+(?:il|dal|al|entro il)\s*$/i.test(prima) ? 'data' : 'testo';
      const paroleDi = (s: string) => s.replace(/[€()"«»“”:,;.]/g, ' ').replace(/['’]/g, ' ')
        .split(/\s+/).filter((p) => /[a-zàèéìòù]/i.test(p) && !VUOTE.has(p.toLowerCase()));
      // «e versa € ____ di acconto»: di un importo dice cos'è la parola che segue. Altrimenti le parole dopo il
      // punto vuoto precedente, e solo se non ce ne sono quelle dell'intera frase.
      const seguito = tipo === 'importo' ? /^\s*(?:€|euro)?\s*(?:di|a titolo di|come|quale)\s+(acconto|caparra(?: confirmatoria)?|saldo|anticipo|penale|cauzione)\b/i.exec(dopo)?.[1] : undefined;
      const frase = prima.split(/[.;:!?](?=\s+\S+\s+\S)/).at(-1)!;
      const vicine = paroleDi(frase.split(/_{3,}|…{2,}|\.{4,}/).at(-1)!);
      const parole = seguito ? [seguito] : vicine.length ? vicine : paroleDi(frase);
      const unita = tipo === 'numero' ? /^\s*(giorni|gg|mesi|ore)\b/i.exec(dopo)?.[1].toLowerCase().replace('gg', 'giorni') ?? '' : '';
      let etichetta = (conNome || [...parole.slice(-3), unita].filter(Boolean).join(' ') || 'Campo').slice(0, 50).trim();
      etichetta = etichetta[0].toUpperCase() + etichetta.slice(1).toLowerCase();
      // Due punti diversi con le stesse parole davanti non sono lo stesso dato, a meno che il nome non sia scritto tra parentesi.
      const chiave = `${tipo} ${etichetta}`;
      const volte = (usate.get(chiave) ?? 0) + 1;
      usate.set(chiave, volte);
      if (volte > 1 && !conNome) etichetta = `${etichetta} ${volte}`;
      trovati.push({ inizio, scritto, prima: prima.slice(-60).trimStart(), dopo: dopo.slice(0, 40).trimEnd(), etichetta, tipo });
    }
  }
  return trovati;
}

/** Mette un campo al posto dei punti scelti (`cliente.nome_completo` se è già intero, altrimenti `contratto.…`). Il testo attorno resta uguale al carattere. */
export function trasformaPunti(html: string, scelti: ReadonlyArray<Pick<PuntoDaCompilare, 'inizio' | 'scritto'> & { nome: string }>): string {
  return [...scelti].sort((a, b) => b.inizio - a.inizio).reduce((t, p) =>
    p.nome && t.startsWith(p.scritto, p.inizio)
      ? `${t.slice(0, p.inizio)}{{${p.nome.includes('.') ? p.nome : `contratto.${p.nome}`}}}${t.slice(p.inizio + p.scritto.length)}` : t, html);
}
