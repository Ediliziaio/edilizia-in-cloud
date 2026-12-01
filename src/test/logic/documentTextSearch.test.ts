import { describe, expect, it } from 'vitest';
import { compileDocumentSearch, matchesDocumentSearch, prepareDocumentSearchFields } from '@/lib/search/documentTextSearch';

describe('ricerca negli elenchi documentali', () => {
  it('prepara una volta il documento preservando frasi, righe e identificativi fra query successive', () => {
    const fields = [['DDT-001', 'Qualità e consegna speciale'], ['Tubi zincati 20x40', 'AB-001'], ['Piastra alluminio 20x20']];
    const prepared = prepareDocumentSearchFields(fields);
    for (const query of ['', 'qualita', 'DDT-001', 'AB-001', 'tubo 20x40', 'tubo 20x20', '"consegna speciale"', 'tubo -zincato', '"tubo']) {
      const search = compileDocumentSearch(query);
      expect(search.matchesPrepared(prepared), query).toBe(search.matches(fields));
    }
    expect(compileDocumentSearch('tubo 20x20').matchesPrepared(prepared)).toBe(false);
    expect(compileDocumentSearch('piastra 20x20').matchesPrepared(prepared)).toBe(true);
  });
  it('mantiene tutti i documenti senza ricerca', () => {
    expect(matchesDocumentSearch('  ', [])).toBe(true);
  });
  it('trova tutte le parole nei campi di una stessa unità originale', () => {
    expect(matchesDocumentSearch('rossi cemento', [['Rossi srl', 'cemento rapido']])).toBe(true);
    expect(matchesDocumentSearch('rossi acciaio', ['Rossi srl', 'cemento rapido'])).toBe(false);
  });
  it('non inventa corrispondenze mescolando prodotti diversi', () => {
    expect(matchesDocumentSearch('tubo 20x20', [['tubo', '20x40'], ['piastra', '20x20']])).toBe(false);
    expect(matchesDocumentSearch('tubo 20x20', [['tubo', '20x20']])).toBe(true);
  });
  it('normalizza accenti, maiuscole e Unicode', () => {
    expect(matchesDocumentSearch('QUALITA', ['Qualità'])).toBe(true);
    expect(matchesDocumentSearch('qualità', ['QUALITA\u0300'])).toBe(true);
  });
  it('trova frasi contigue senza inventarle fra due campi', () => {
    expect(matchesDocumentSearch('"posa serramenti"', ['Lavori di posa serramenti in PVC'])).toBe(true);
    expect(matchesDocumentSearch('"posa serramenti"', ['posa', 'serramenti'])).toBe(false);
    expect(matchesDocumentSearch('"posa serramenti"', ['posa nuovi serramenti'])).toBe(false);
  });
  it('non confonde M8 con M80 o kW con kWh', () => {
    expect(matchesDocumentSearch('M8', ['Bullone M80'])).toBe(false);
    expect(matchesDocumentSearch('kW', ['energia kWh'])).toBe(false);
  });
  it('mantiene i codici e gli zeri significativi', () => {
    expect(matchesDocumentSearch('DDT-001', ['DDT-001'])).toBe(true);
    expect(matchesDocumentSearch('DDT-001', ['DDT-0010'])).toBe(false);
  });
  it('condivide alias e misure della ricerca fatture', () => {
    expect(matchesDocumentSearch('tubi zincati 2cm', ['Tubo zincato 20 mm'])).toBe(true);
  });
  it('esclude una parola presente nel documento', () => {
    expect(matchesDocumentSearch('cemento -rapido', ['cemento rapido'])).toBe(false);
    expect(matchesDocumentSearch('cemento -rapido', ['cemento bianco'])).toBe(true);
  });
  it('non serializza oggetti o campi non esplicitamente autorizzati', () => {
    expect(matchesDocumentSearch('segreto', [{ note: 'segreto' }, null, undefined])).toBe(false);
    expect(matchesDocumentSearch('NaN', [Number.NaN])).toBe(false);
  });
  it('non mostra risultati per virgolette aperte', () => {
    const search = compileDocumentSearch('"cemento');
    expect(search.errors).toContain('Chiudi le virgolette della frase.');
    expect(search.matches(['cemento'])).toBe(false);
  });
  it('non attribuisce filtri finanziari delle fatture agli altri documenti', () => {
    const search = compileDocumentSearch('residuo:10');
    expect(search.errors).toContain('Per date, stato e importi usa i filtri dell’elenco.');
    expect(search.matches(['10'])).toBe(false);
  });
  it('rifiuta query eccessive e simboli senza termini', () => {
    expect(compileDocumentSearch('a'.repeat(401)).errors.length).toBeGreaterThan(0);
    expect(compileDocumentSearch('!!!').matches(['qualsiasi'])).toBe(false);
  });
  it('conserva indipendenza fra documenti e query compilate', () => {
    const search = compileDocumentSearch('cemento');
    expect(search.matches(['cemento'])).toBe(true);
    expect(search.matches(['acciaio'])).toBe(false);
    expect(compileDocumentSearch('acciaio').matches(['acciaio'])).toBe(true);
  });
});
