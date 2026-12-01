import { describe, expect, it } from 'vitest';
import fixtures from '../../../shared/search/fixtures.json';
import { matchSearchUnits, normalizeSearchText, parseSearchNumber, parseSearchQuery, searchTokens } from '../../../shared/search/query';

describe('Search Engine 3.0 deterministic contract', () => {
  for (const fixture of fixtures) it(`shared token fixture: ${fixture.input}`, () => {
    expect(searchTokens(fixture.input)).toEqual(fixture.tokens);
  });
  it('combines free terms, document filters and typed economic filters', () => {
    expect(parseSearchQuery('tubi 20 X 20 fornitore:"Rossi S.r.l." anno:2026 prezzo<20')).toEqual({
      version: 1, raw: 'tubi 20 X 20 fornitore:"Rossi S.r.l." anno:2026 prezzo<20',
      terms: ['tubo', '20x20'], phrases: [], excluded: [],
      filters: [{ field:'fornitore', operator:':', value:'Rossi S.r.l.' }, { field:'anno', operator:':', value:'2026' }, { field:'prezzo', operator:'<', value:'20' }], errors: [],
    });
  });
  it('preserves significant codes in filters', () => {
    expect(parseSearchQuery('articolo:000123 fattura:AB/123').filters.map(f => f.value)).toEqual(['000123','AB/123']);
    expect(searchTokens('AB-123')).not.toEqual(searchTokens('AB123'));
  });
  it.each(['20x200','200x200','20x20x2','200x20'])('does not silently equate 20x20 with %s', other => {
    expect(matchSearchUnits(parseSearchQuery('tubi 20x20'), [{ id:'x', source:'line', text:`Tubo ${other}` }])).toEqual([]);
  });
  it.each([['M8','M80'],['DN50','DN500'],['6 kW','6 kWh'],['12,5 mm','125 mm'],['25 kg','250 kg'],['1200x1400 mm','1400x1200 mm'],['000123','123']])('does not equate %s with %s', (q, text) => {
    expect(matchSearchUnits(parseSearchQuery(q), [{ id:'x', source:'line', text }])).toEqual([]);
  });
  it('allows conversions only with explicit compatible units', () => {
    expect(matchSearchUnits(parseSearchQuery('1200x1400 mm'), [{id:'a',source:'line',text:'Finestra 120x140 cm'}])).toHaveLength(1);
    expect(matchSearchUnits(parseSearchQuery('20x20'), [{id:'a',source:'line',text:'20x20 mm'}])).toHaveLength(0);
    expect(searchTokens('100 cm')).toEqual(searchTokens('1 m'));
    expect(searchTokens('1 kg')).not.toEqual(searchTokens('1 l'));
  });
  it('never combines unrelated rows into an exact product match', () => {
    const rows = [{id:'1',source:'line' as const,text:'Tubi zincati 30x30'},{id:'2',source:'line' as const,text:'Pannelli in legno 20x20'}];
    expect(matchSearchUnits(parseSearchQuery('tubi 20x20'), rows)).toEqual([]);
    expect(matchSearchUnits(parseSearchQuery('pannelli 20x20'), rows).map(r=>r.id)).toEqual(['2']);
  });
  it('negative terms and phrases respect token boundaries, preserving source', () => {
    const q = parseSearchQuery('"tubo zincato" -alluminio');
    const rows = [{id:'a',source:'line' as const,text:'Tubo zincato 20x20'}, {id:'b',source:'line' as const,text:'Tubo zincato alluminio'}, {id:'c',source:'line' as const,text:'Tubo molto zincato'}];
    expect(matchSearchUnits(q,rows)).toEqual([{id:'a',source:'line',original:'Tubo zincato 20x20',kind:'normalized'}]);
    expect(parseSearchQuery('AB-123').excluded).toEqual([]);
  });
  it.each(['anno:foo','fornitore:','prezzo:abc','fattura>1','sconosciuto:a','"frase aperta','tubo OR cemento','prezzo!=20','-"tubo zincato"','a'.repeat(401)])('invalid syntax is explicit: %s', input => {
    const q = parseSearchQuery(input); expect(q.errors.length).toBeGreaterThan(0);
    expect(matchSearchUnits(q,[{id:'a',source:'line',text:input}])).toEqual([]);
  });
  it('limits tokens and filters', () => {
    expect(parseSearchQuery(Array.from({length:21},(_,i)=>`term${i}`).join(' ')).errors).not.toEqual([]);
    expect(parseSearchQuery(Array.from({length:11},()=>`iva:22`).join(' ')).errors).not.toEqual([]);
  });
  it.each([['1.250,50','1250.5'],['1250.50','1250.5'],['20€','20'],['20,00','20'],['20 euro','20'],['1,2,3',null],['NaN',null],['20abc',null]])('money %s is %s', (input, expected) => {
    expect(parseSearchNumber(input)).toBe(expected);
  });
  it('normalizes accents without removing identifier punctuation', () => {
    expect(normalizeSearchText(' ÀLPINA\t AB/001 ')).toBe('alpina ab/001');
  });
  it('distinguishes fractional inches from invoice identifiers and quoted phrases', () => {
    expect(parseSearchQuery('raccordo 3/4"').errors).toEqual([]);
    expect(parseSearchQuery('raccordo 3/4"').terms).toEqual(['raccordo', '3/4in']);
    expect(searchTokens('raccordo 3/4″')).toEqual(['raccordo', '3/4in']);
    expect(searchTokens('3/4')).toEqual(['3/4']);
    expect(parseSearchQuery('"fattura 3/4"').phrases).toEqual(['fattura 3/4']);
    expect(matchSearchUnits(parseSearchQuery('3/4"'), [{id:'a',source:'line',text:'Fattura 3/4'}])).toEqual([]);
  });
  it.each(['%', '---', 'fattura:---', 'articolo:%%%', '-alluminio'])('rejects searches without positive searchable criteria: %s', input => {
    expect(parseSearchQuery(input).errors.length).toBeGreaterThan(0);
  });
  it('keeps exact decimal monetary criteria without floating point coercion', () => {
    expect(parseSearchNumber('9007199254740993')).toBe('9007199254740993');
    expect(parseSearchNumber('0.10000000000000001')).toBe('0.10000000000000001');
    expect(parseSearchNumber('-00020,0100')).toBe('-20.01');
    expect(parseSearchNumber('-0,00')).toBe('0');
  });
  it('does not extract an exact dimension from an alphanumeric product code', () => {
    expect(searchTokens('20x20A')).toEqual(['20x20a']);
    expect(matchSearchUnits(parseSearchQuery('20x20'), [{id:'a',source:'line',text:'Codice 20x20A'}])).toEqual([]);
    expect(searchTokens('12.5A')).toEqual(['12.5a']);
    expect(searchTokens('12,5A')).toEqual(['12,5a']);
    expect(searchTokens('12.5x20 cm')).toEqual(['125x200mm']);
    expect(matchSearchUnits(parseSearchQuery('12.5'), [{id:'a',source:'line',text:'Codice 12.5A'}])).toEqual([]);
  });
  it('uses the same versioned combining-mark ranges for non-Latin text', () => {
    expect(searchTokens('عَلِي')).toEqual(['علي']);
    expect(searchTokens('a\u1ab0lfa')).toEqual(['alfa']);
  });
  it('keeps an explicit diameter bound to its own compatible unit', () => {
    expect(searchTokens('Ø100 mm')).toEqual(searchTokens('Ø10 cm'));
    expect(searchTokens('Ø100 mm')).not.toEqual(searchTokens('Ø100 cm'));
    expect(searchTokens('Ø100')).not.toEqual(searchTokens('Ø100 mm'));
    expect(searchTokens('Ø100A')).toEqual(['ø100a']);
  });
  it('does not silently ignore row exclusions with header-only filters', () => {
    expect(parseSearchQuery('fornitore:Rossi -cemento').errors.length).toBeGreaterThan(0);
    expect(parseSearchQuery('prezzo<20 -cemento').errors).toEqual([]);
  });
});
