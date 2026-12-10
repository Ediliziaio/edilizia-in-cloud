import { beforeEach, describe, expect, it } from 'vitest';
import { italianSearchDate, parseSearchDate, parseSearchQuery, searchPeriodDates } from '../../../shared/search/query';
import { criteriaSearchText, emptySearchCriteria, readSearchCriteria, searchCriteriaStorageKey, validateSearchCriteria, writeSearchCriteria, type SearchStorageScope } from '../../../shared/search/criteria';

const now = new Date('2026-12-01T10:00:00Z');
const scope: SearchStorageScope = { company: 'demo2', user: 'alice', authorization: 'admin', direction: 'ricevute' };
beforeEach(() => localStorage.clear());
describe('Date e criteri Search Engine', () => {
  it.each(['2026-02-29', '31/04/2026', '2026-13-01', '2026-00-01', '01/01/1899', '2200-01-01', '2026-12-1', '03/04/26'])('non inventa date: %s', value => {
    expect(parseSearchDate(value)).toBeNull();
  });
  it('rispetta il formato italiano, gli anni bisestili e il campo scelto', () => {
    expect(parseSearchDate('29/02/2024')).toBe('2024-02-29');
    expect(parseSearchDate('03/04/2026')).toBe('2026-04-03');
    expect(parseSearchQuery('dal:01/11/2026 al:30/11/2026 campo_data:ricezione', now).filters).toEqual([
      { field:'data_ricezione', operator:'>=', value:'2026-11-01' }, { field:'data_ricezione', operator:'<=', value:'2026-11-30' },
    ]);
    expect(parseSearchQuery('scadenza<=2026-12-31 residuo>20,01', now).filters).toEqual([
      {field:'data_scadenza',operator:'<=',value:'2026-12-31'}, {field:'residuo',operator:'>',value:'20.01'},
    ]);
  });
  it('date invertite e periodi conflittuali producono errore', () => {
    expect(parseSearchQuery('dal:2026-12-31 al:2026-01-01', now).errors.length).toBeGreaterThan(0);
    expect(parseSearchQuery('periodo:ultimi-30-giorni dal:2026-01-01', now).errors.length).toBeGreaterThan(0);
    expect(parseSearchQuery('campo_data:sconosciuta', now).errors.length).toBeGreaterThan(0);
    expect(parseSearchQuery('campo_data:ricezione campo_data:emissione dal:2026-01-01', now).errors.length).toBeGreaterThan(0);
    expect(parseSearchQuery('pagamento:31/02/2026', now).errors.length).toBeGreaterThan(0);
  });
  it('il calendario segue Europe/Rome anche prima di mezzanotte UTC', () => {
    expect(italianSearchDate(new Date('2026-11-30T23:30:00Z'))).toBe('2026-12-01');
    expect(searchPeriodDates('ultimi-30-giorni', now)).toEqual({from:'2026-11-02',to:'2026-12-01'});
    expect(searchPeriodDates('ultimi-3-mesi', new Date('2026-05-31T12:00Z'))).toEqual({from:'2026-02-28',to:'2026-05-31'});
  });
  it('trimestre precedente e anno precedente sono periodi chiusi', () => {
    expect(searchPeriodDates('ultimo-trimestre', now)).toEqual({from:'2026-07-01',to:'2026-09-30'});
    expect(searchPeriodDates('ultimo-trimestre', new Date('2026-01-31T10:00Z'))).toEqual({from:'2025-10-01',to:'2025-12-31'});
    expect(searchPeriodDates('anno-precedente', now)).toEqual({from:'2025-01-01',to:'2025-12-31'});
  });
  it('riesegue un periodo salvato rispetto al giorno della ricerca', () => {
    const criteria = {...emptySearchCriteria('cemento'), period: 'ultimi-30-giorni' as const};
    const text = criteriaSearchText(criteria);
    expect(text).toContain('periodo:ultimi-30-giorni');
    expect(parseSearchQuery(text, now).filters.at(-1)?.value).toBe('2026-12-01');
    expect(parseSearchQuery(text, new Date('2027-01-01T10:00Z')).filters.at(-1)?.value).toBe('2027-01-01');
  });
  it('salva solo criteri versionati, mai copie dei risultati', () => {
    const criteria = {...emptySearchCriteria('tubo'), results:[{secret:'must not persist'}]};
    const saved = {id:'1',name:'Tubi',criteria,savedAt:'2026-12-01T12:00:00Z',results:['private']};
    expect(writeSearchCriteria(localStorage, scope, {version:1,searches:[saved],remembered:criteria})).toBe(true);
    const raw = localStorage.getItem(searchCriteriaStorageKey(scope))!;
    expect(raw).not.toContain('secret'); expect(raw).not.toContain('private'); expect(raw).not.toContain('results');
    expect(readSearchCriteria(localStorage,scope).searches[0].criteria.text).toBe('tubo');
  });
  it('isola azienda, utente, ruolo e direzione e rifiuta memorie malformate', () => {
    writeSearchCriteria(localStorage,scope,{version:1,searches:[],remembered:emptySearchCriteria('riservato')});
    for (const other of [{...scope,company:'other'}, {...scope,user:'bob'}, {...scope,authorization:'reader'}, {...scope,direction:'emesse' as const}]) expect(readSearchCriteria(localStorage,other).remembered).toBeUndefined();
    localStorage.setItem(searchCriteriaStorageKey(scope),'{bad');
    expect(readSearchCriteria(localStorage,scope).searches).toEqual([]);
    expect(validateSearchCriteria({...emptySearchCriteria(),from:'2026-02-30'})).toBeNull();
    expect(validateSearchCriteria({...emptySearchCriteria(),period:'invented'})).toBeNull();
  });
  it('un browser senza storage non blocca il motore', () => {
    const storage = {setItem: () => {throw new Error('quota');}};
    expect(writeSearchCriteria(storage,scope,{version:1,searches:[]})).toBe(false);
    expect(readSearchCriteria({getItem: () => {throw new Error('denied');}},scope).searches).toEqual([]);
  });
  it('distingue stato pagamento, stato documentale e data di pagamento', () => {
    expect(parseSearchQuery('pagamento:pagata stato:emessa pagamento>=2026-11-01').filters).toEqual([
      {field:'pagamento',operator:':',value:'pagata'},
      {field:'stato',operator:':',value:'emessa'},
      {field:'data_pagamento',operator:'>=',value:'2026-11-01'},
    ]);
    expect(parseSearchQuery('pagamento:non-previsto').errors).toEqual([]);
    expect(parseSearchQuery('PAGAMENTO:PAGATA').filters).toEqual([{field:'pagamento',operator:':',value:'pagata'}]);
    expect(parseSearchQuery('CAMPO_DATA:RICEZIONE PERIODO:ULTIMI-30-GIORNI', now).errors).toEqual([]);
    expect(parseSearchQuery('pagamento:inventato').errors.length).toBeGreaterThan(0);
    expect(parseSearchQuery('pagamento>pagata').errors.length).toBeGreaterThan(0);
  });
  it('mantiene compatibilità con criteri v1 salvati prima dello stato pagamento', () => {
    const old = emptySearchCriteria('cemento'); delete old.paymentStatus;
    expect(validateSearchCriteria(old)?.paymentStatus).toBe('');
    const criteria = {...old,paymentStatus:'parziale' as const};
    expect(criteriaSearchText(criteria)).toContain('pagamento:parziale');
    expect(validateSearchCriteria({...criteria,paymentStatus:'paid'})).toBeNull();
  });

});
