/** Deterministic search contract. No I/O, AI, catalog writes or accounting effects. */
import unicodeMarks from './unicode-marks.json';
const combiningMarks = new RegExp(`[${unicodeMarks.ranges}]`, 'gu');
export const SEARCH_VERSION = 1 as const;
export const SEARCH_LIMITS = { characters: 400, terms: 20, filters: 10 } as const;
export type SearchField = 'fattura' | 'fornitore' | 'cliente' | 'articolo' | 'anno' | 'prezzo' | 'importo' | 'iva' | 'stato' | 'data_emissione' | 'data_ricezione' | 'data_scadenza' | 'data_pagamento' | 'residuo' | 'pagamento';
export interface SearchFilter { field: SearchField; operator: ':' | '=' | '<' | '>' | '<=' | '>='; value: string }
export interface SearchQuery {
  version: 1; raw: string; terms: string[]; phrases: string[]; excluded: string[];
  filters: SearchFilter[]; errors: string[];
}

/** Punctuation inside identifiers and significant leading zeros are preserved. */
export function normalizeSearchText(value: string): string {
  return value.normalize('NFKD').replace(combiningMarks, '').toLowerCase()
    .replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\s+/gu, ' ').trim();
}

const units: Record<string, { factor: number; unit: string }> = {
  mm: { factor: 1, unit: 'mm' }, cm: { factor: 10, unit: 'mm' }, m: { factor: 1000, unit: 'mm' },
  g: { factor: 1, unit: 'g' }, kg: { factor: 1000, unit: 'g' },
  l: { factor: 1, unit: 'l' }, litri: { factor: 1, unit: 'l' }, litro: { factor: 1, unit: 'l' },
  kw: { factor: 1, unit: 'kw' }, kwh: { factor: 1, unit: 'kwh' },
  'mm²': { factor: 1, unit: 'mm2' }, mm2: { factor: 1, unit: 'mm2' },
  'm²': { factor: 1, unit: 'm2' }, m2: { factor: 1, unit: 'm2' },
  'm³': { factor: 1000, unit: 'l' }, m3: { factor: 1000, unit: 'l' },
};
const numeric = (value: string) => Number(value.replace(',', '.'));
const decimal = (value: number) => String(Math.round(value * 1e9) / 1e9);
const aliases: Record<string, string> = { tubi: 'tubo', zincati: 'zincato', zincata: 'zincato', zincate: 'zincato', cartongessi: 'cartongesso' };

/** Tokens are whole units: M8 never matches M80; kW never matches kWh. */
export function searchTokens(value: string): string[] {
  // Preserve superscripts until units are recognized (NFKD would turn m² into m2).
  const text = normalizeSearchText(value.replace(/(\d+\/\d+)\s*["″]/g, '$1in')).replace(/[×*]/g, 'x')
    .replace(/(\d)\s+per\s+(?=\d)/g, '$1x')
    .replace(/(\d)\s*x\s*(?=\d)/g, '$1x');
  const pattern = /\d{1,3}(?:\.\d{3})+,\d+|\d+(?:[.,]\d+)?(?:x\d+(?:[.,]\d+)?){1,2}(?:\s*(?:mm|cm|m)\b)?(?![\p{L}\p{N}])|\d+(?:[.,]\d+)?\s*(?:mm2|m2|m3|kwh|kw|mm|cm|kg|litri|litro|g|l|m)\b|\d+[.,]\d+[\p{L}][\p{L}\p{N}]*|[øØ]\s*\d+(?:[.,]\d+)?(?:\s*(?:mm|cm|m)\b)?(?![\p{L}\p{N}])|\d+[.,]\d+(?![\p{L}\p{N}])|[\p{L}\p{N}]+(?:[-./_][\p{L}\p{N}]+)*/gu;
  return [...text.matchAll(pattern)].map(([part]) => {
    const dim = part.match(/^(\d+(?:[.,]\d+)?(?:x\d+(?:[.,]\d+)?){1,2})(?:\s*(mm|cm|m))?$/);
    if (dim) {
      const factor = dim[2] ? units[dim[2]].factor : 1;
      return dim[1].split('x').map(n => decimal(numeric(n) * factor)).join('x') + (dim[2] ? 'mm' : '');
    }
    const measure = part.match(/^(\d+(?:[.,]\d+)?)\s*(mm2|m2|m3|kwh|kw|mm|cm|kg|litri|litro|g|l|m)$/);
    if (measure) { const u = units[measure[2]]; return decimal(numeric(measure[1]) * u.factor) + u.unit; }
    const diameter = part.match(/^ø\s*(\d+(?:[.,]\d+)?)(?:\s*(mm|cm|m))?$/);
    if (diameter) return 'ø' + decimal(numeric(diameter[1]) * (diameter[2] ? units[diameter[2]].factor : 1)) + (diameter[2] ? 'mm' : '');
    if (/^\d{1,3}(?:\.\d{3})+,\d+$/.test(part)) return parseSearchNumber(part)!;
    return aliases[part] ?? part.replace(/^ø\s*/, 'ø').replace(/^(\d+),(\d+)$/, '$1.$2');
  });
}

const fields = new Set<SearchField>(['fattura', 'fornitore', 'cliente', 'articolo', 'anno', 'prezzo', 'importo', 'iva', 'stato', 'data_emissione', 'data_ricezione', 'data_scadenza', 'data_pagamento', 'residuo', 'pagamento']);
const numericFields = new Set<SearchField>(['prezzo', 'importo', 'iva', 'residuo']);
/** Italian money syntax or an unambiguous decimal dot; never parseFloat partial input. */
export function parseSearchNumber(value: string): string | null {
  const v = value.replace(/^€\s*|\s*(?:€|euro)$/gi, '').trim();
  let normalized: string;
  if (/^-?\d{1,3}(?:\.\d{3})+,\d+$/.test(v)) normalized = v.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d+(?:[.,]\d+)?$/.test(v)) normalized = v.replace(',', '.');
  else return null;
  if (normalized.length > 40) return null;
  const negative = normalized.startsWith('-');
  const [whole, fraction = ''] = normalized.replace(/^-/, '').split('.');
  const integer = whole.replace(/^0+(?=\d)/, '');
  const decimalPart = fraction.replace(/0+$/, '');
  const canonical = integer + (decimalPart ? `.${decimalPart}` : '');
  return negative && canonical !== '0' ? `-${canonical}` : canonical;
}

export type SearchPaymentState = 'pagata' | 'parziale' | 'da-pagare' | 'non-previsto';
export const SEARCH_PAYMENT_STATES: readonly SearchPaymentState[] = ['pagata', 'parziale', 'da-pagare', 'non-previsto'];
export type SearchDateField = 'emissione' | 'ricezione' | 'scadenza' | 'pagamento';
export const SEARCH_DATE_FIELDS: readonly SearchDateField[] = ['emissione', 'ricezione', 'scadenza', 'pagamento'];
export type SearchPeriod = 'ultimi-30-giorni' | 'ultimi-3-mesi' | 'ultimo-trimestre' | 'anno-precedente';
export const SEARCH_PERIODS: readonly SearchPeriod[] = ['ultimi-30-giorni', 'ultimi-3-mesi', 'ultimo-trimestre', 'anno-precedente'];

/** Calendar dates are interpreted in the application's Italian format, never Date.parse rollover. */
export function parseSearchDate(value: string): string | null {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const italian = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  if (!iso && !italian) return null;
  const [year, month, day] = iso ? iso.slice(1).map(Number) : [Number(italian![3]), Number(italian![2]), Number(italian![1])];
  if (year < 1900 || year > 2199) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
export function italianSearchDate(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const part = (type: string) => parts.find(item => item.type === type)!.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}
export function searchPeriodDates(period: SearchPeriod, now = new Date()): { from: string; to: string } {
  const [year, month, day] = italianSearchDate(now).split('-').map(Number);
  const end = new Date(Date.UTC(year, month - 1, day));
  const start = new Date(end);
  if (period === 'ultimi-30-giorni') start.setUTCDate(day - 29);
  else if (period === 'ultimi-3-mesi') {
    start.setUTCDate(1); start.setUTCMonth(month - 4);
    const last = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
    start.setUTCDate(Math.min(day, last));
  } else if (period === 'anno-precedente') {
    start.setUTCFullYear(year - 1, 0, 1); end.setUTCFullYear(year - 1, 11, 31);
  } else {
    const quarterStart = Math.floor((month - 1) / 3) * 3;
    start.setUTCFullYear(year, quarterStart - 3, 1);
    end.setUTCFullYear(year, quarterStart, 0);
  }
  return { from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10) };
}

export function parseSearchQuery(input: string, now = new Date()): SearchQuery {
  const result: SearchQuery = { version: SEARCH_VERSION, raw: input, terms: [], phrases: [], excluded: [], filters: [], errors: [] };
  if (input.length > SEARCH_LIMITS.characters) { result.errors.push('La ricerca supera 400 caratteri.'); return result; }
  // A double quote after a fractional measurement is an inch unit, unless it
  // closes an already opened phrase. Preserve invoice identifiers like 3/4.
  const lexical = input.replace(/(\d+\/\d+)\s*["″]/g, (part, fraction: string, offset: number) => {
    const quotesBefore = (input.slice(0, offset).match(/"/g) ?? []).length;
    return part.endsWith('″') || quotesBefore % 2 === 0 ? `${fraction}in` : part;
  });
  if ((lexical.match(/"/g)?.length ?? 0) % 2) { result.errors.push('Chiudi le virgolette della frase.'); return result; }
  const chunks = lexical.match(/(?:[^\s"]+|"[^"]*")+/gu) ?? [];
  const free: string[] = [];
  let dateField: SearchDateField = 'emissione';
  let explicitDateField: SearchDateField | null = null;
  const deferredDates: { operator: '>=' | '<='; value: string }[] = [];
  let period: SearchPeriod | null = null;
  for (const chunk of chunks) {
    const filter = chunk.match(/^([\p{L}_]+)(:|<=|>=|=|<|>)(.*)$/u);
    if (filter) {
      let field = normalizeSearchText(filter[1]);
      let value = filter[3].replace(/^"|"$/g, '').trim();
      if (['campo_data', 'data'].includes(field)) {
        value = normalizeSearchText(value);
        if (![':', '='].includes(filter[2]) || !SEARCH_DATE_FIELDS.includes(value as SearchDateField)) result.errors.push('Scegli un campo data: emissione, ricezione, scadenza o pagamento.');
        else if (explicitDateField && explicitDateField !== value) result.errors.push('Scegli un solo campo data per dal/al e periodo.');
        else { dateField = value as SearchDateField; explicitDateField = dateField; }
        continue;
      }
      if (['dal', 'al'].includes(field)) {
        if (![':', '='].includes(filter[2]) || !parseSearchDate(value)) result.errors.push(`Data non valida per ${field}: usa GG/MM/AAAA oppure AAAA-MM-GG.`);
        else deferredDates.push({ operator: field === 'dal' ? '>=' : '<=', value: parseSearchDate(value)! });
        continue;
      }
      if (field === 'periodo') {
        value = normalizeSearchText(value);
        if (![':', '='].includes(filter[2]) || !SEARCH_PERIODS.includes(value as SearchPeriod)) result.errors.push('Periodo non supportato. Usa ultimi-30-giorni, ultimi-3-mesi, ultimo-trimestre o anno-precedente.');
        else if (period) result.errors.push('Usa un solo periodo relativo.');
        else period = value as SearchPeriod;
        continue;
      }
      if (field === 'pagamento' && !parseSearchDate(value)) {
        value = normalizeSearchText(value);
        if (![':', '='].includes(filter[2]) || !SEARCH_PAYMENT_STATES.includes(value as SearchPaymentState)) result.errors.push('Pagamento non valido: usa pagata, parziale, da-pagare, non-previsto oppure una data.');
        else result.filters.push({ field: 'pagamento', operator: filter[2] as ':' | '=', value });
        continue;
      }
      if (SEARCH_DATE_FIELDS.includes(field as SearchDateField)) field = `data_${field}` as SearchField;
      if (!fields.has(field as SearchField)) { result.errors.push(`Filtro non supportato: ${filter[1]}.`); continue; }
      if (!value) { result.errors.push(`Manca il valore del filtro ${field}.`); continue; }
      if (field.startsWith('data_')) {
        const date = parseSearchDate(value);
        if (!date) { result.errors.push(`Data non valida per ${field}: usa GG/MM/AAAA oppure AAAA-MM-GG.`); continue; }
        value = date;
      } else if (numericFields.has(field as SearchField)) {
        const number = parseSearchNumber(value);
        if (number === null) { result.errors.push(`Valore numerico non valido per ${field}.`); continue; }
        value = number;
      } else if (filter[2] !== ':' && filter[2] !== '=') {
        result.errors.push(`Il filtro ${field} richiede : oppure =.`); continue;
      }
      if (field === 'anno' && !/^(?:19|20|21)\d{2}$/.test(value)) { result.errors.push('Anno non valido.'); continue; }
      if (['fattura', 'fornitore', 'cliente', 'articolo', 'stato'].includes(field) && !searchTokens(value).length) {
        result.errors.push(`Il filtro ${field} deve contenere un valore ricercabile.`); continue;
      }
      result.filters.push({ field: field as SearchField, operator: filter[2] as SearchFilter['operator'], value });
    } else if (chunk.startsWith('-"')) {
      result.errors.push('Le frasi negative non sono supportate: escludi una parola alla volta.');
    } else if (chunk.startsWith('-') && chunk.length > 1) {
      result.excluded.push(...searchTokens(chunk.slice(1).replace(/^"|"$/g, '')));
    } else if (chunk.startsWith('"') && chunk.endsWith('"')) {
      const phrase = searchTokens(chunk.slice(1, -1)).join(' ');
      if (phrase) result.phrases.push(phrase);
    } else if (chunk === 'OR' || chunk === 'AND') result.errors.push('Gli operatori OR e AND non sono supportati: usa tutti i termini o una frase tra virgolette.');
    else if (/[<>=:]/.test(chunk)) result.errors.push(`Operatore non supportato: ${chunk}.`);
    else free.push(chunk);
  }
  if (period && deferredDates.length) result.errors.push('Scegli un periodo relativo oppure le date dal/al, senza combinarli.');
  if (period) {
    const dates = searchPeriodDates(period, now);
    deferredDates.push({ operator: '>=', value: dates.from }, { operator: '<=', value: dates.to });
  }
  for (const date of deferredDates) result.filters.push({ field: `data_${dateField}` as SearchField, ...date });
  for (const field of ['data_emissione', 'data_ricezione', 'data_scadenza', 'data_pagamento'] as const) {
    const lower = result.filters.filter(f => f.field === field && ['>=', '>', ':', '='].includes(f.operator)).map(f => f.value).sort().at(-1);
    const upper = result.filters.filter(f => f.field === field && ['<=', '<', ':', '='].includes(f.operator)).map(f => f.value).sort()[0];
    if (lower && upper && lower > upper) result.errors.push(`Intervallo date non valido per ${field}: la data iniziale segue quella finale.`);
  }
  result.terms = [...new Set(searchTokens(free.join(' ')))];
  result.excluded = [...new Set(result.excluded)];
  if (result.terms.length + result.excluded.length + result.phrases.length > SEARCH_LIMITS.terms) result.errors.push('Usa al massimo 20 termini.');
  if (result.filters.length > SEARCH_LIMITS.filters) result.errors.push('Usa al massimo 10 filtri.');
  if (result.excluded.length && !result.terms.length && !result.phrases.length &&
    !result.filters.some(filter => ['articolo', 'prezzo', 'iva'].includes(filter.field))) {
    result.errors.push('Per escludere una parola, aggiungi un termine o un filtro sulla riga.');
  }
  if (input.trim() && !result.terms.length && !result.phrases.length && !result.filters.length && !result.errors.length) {
    result.errors.push('Inserisci almeno un termine o un filtro ricercabile.');
  }
  return result;
}

export interface SearchUnit { id: string; source: 'header' | 'line' | 'note' | 'reference' | 'attachment'; text: string }
export interface SearchUnitMatch { id: string; source: SearchUnit['source']; original: string; kind: 'normalized' }
/** A unit is a single original line/field. Distinct products are never concatenated. */
export function matchSearchUnits(query: SearchQuery, unitsToSearch: readonly SearchUnit[]): SearchUnitMatch[] {
  if (query.errors.length) return [];
  // Filters require authoritative typed fields in the backend, never infer them from prose.
  return unitsToSearch.flatMap(unit => {
    const tokens = searchTokens(unit.text);
    const set = new Set(tokens);
    const sequence = ` ${tokens.join(' ')} `;
    if (!query.terms.every(term => set.has(term))) return [];
    if (!query.phrases.every(phrase => sequence.includes(` ${phrase} `))) return [];
    if (query.excluded.some(term => set.has(term))) return [];
    return [{ id: unit.id, source: unit.source, original: unit.text, kind: 'normalized' as const }];
  });
}
