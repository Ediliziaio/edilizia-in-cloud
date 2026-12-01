import { parseSearchDate, parseSearchNumber, parseSearchQuery, SEARCH_DATE_FIELDS, SEARCH_PERIODS, SEARCH_PAYMENT_STATES, type SearchPaymentState, type SearchDateField, type SearchPeriod } from './query';

export const SEARCH_CRITERIA_VERSION = 1 as const;
export interface InvoiceSearchCriteria {
  version: 1;
  text: string;
  dateField: SearchDateField;
  from: string;
  to: string;
  period: SearchPeriod | '';
  residualOperator: '=' | '>' | '<' | '>=' | '<=';
  residual: string;
  /** Optional for compatibility with saved v1 criteria written before payment filters. */
  paymentStatus?: SearchPaymentState | '';
}
export const emptySearchCriteria = (text = ''): InvoiceSearchCriteria => ({ version: 1, text, dateField: 'emissione', from: '', to: '', period: '', residualOperator: '>', residual: '', paymentStatus: '' });
/** Saved criteria keep relative periods, never their once-calculated dates. */
export function criteriaSearchText(criteria: InvoiceSearchCriteria): string {
  const parts = [criteria.text.trim()];
  if (criteria.from || criteria.to || criteria.period) parts.push(`campo_data:${criteria.dateField}`);
  if (criteria.period) parts.push(`periodo:${criteria.period}`);
  else {
    if (criteria.from) parts.push(`dal:${criteria.from}`);
    if (criteria.to) parts.push(`al:${criteria.to}`);
  }
  if (criteria.residual.trim()) parts.push(`residuo${criteria.residualOperator}${criteria.residual.trim()}`);
  if (criteria.paymentStatus) parts.push(`pagamento:${criteria.paymentStatus}`);
  return parts.filter(Boolean).join(' ');
}
export function validateSearchCriteria(value: unknown): InvoiceSearchCriteria | null {
  if (!value || typeof value !== 'object') return null;
  const c = value as InvoiceSearchCriteria;
  if (c.version !== 1 || typeof c.text !== 'string' || c.text.length > 400 || !SEARCH_DATE_FIELDS.includes(c.dateField) || typeof c.from !== 'string' || typeof c.to !== 'string' || typeof c.period !== 'string' || (c.period && !SEARCH_PERIODS.includes(c.period)) || typeof c.residual !== 'string' || c.residual.length > 50 || !['=', '>', '<', '>=', '<='].includes(c.residualOperator)) return null;
  if (c.paymentStatus !== undefined && c.paymentStatus !== '' && !SEARCH_PAYMENT_STATES.includes(c.paymentStatus)) return null;
  if ((c.from && !parseSearchDate(c.from)) || (c.to && !parseSearchDate(c.to)) || (c.from && c.to && c.from > c.to) || (c.period && (c.from || c.to)) || (c.residual && parseSearchNumber(c.residual) === null)) return null;
  const clean: InvoiceSearchCriteria = { version: 1, text: c.text, dateField: c.dateField, from: c.from, to: c.to, period: c.period, residualOperator: c.residualOperator, residual: c.residual, paymentStatus: c.paymentStatus ?? '' };
  if (parseSearchQuery(criteriaSearchText(clean)).errors.length) return null;
  return clean;
}
export interface SearchStorageScope { company: string; user: string; authorization: string; direction: 'ricevute' | 'emesse' }
export interface SavedInvoiceSearch { id: string; name: string; criteria: InvoiceSearchCriteria; savedAt: string }
export interface SavedSearchStore { version: 1; searches: SavedInvoiceSearch[]; remembered?: InvoiceSearchCriteria }
export function searchCriteriaStorageKey(scope: SearchStorageScope): string {
  return `eic:invoice-search:1:${[scope.company, scope.user, scope.authorization, scope.direction].map(encodeURIComponent).join(':')}`;
}
export function readSearchCriteria(storage: Pick<Storage, 'getItem'>, scope: SearchStorageScope): SavedSearchStore {
  try {
    const raw = storage.getItem(searchCriteriaStorageKey(scope));
    if (!raw || raw.length > 32_000) return { version: 1, searches: [] };
    const parsed = JSON.parse(raw);
    if (parsed.version !== 1 || !Array.isArray(parsed.searches)) return { version: 1, searches: [] };
    const searches = parsed.searches.slice(0, 10).flatMap((row: SavedInvoiceSearch) => {
      const criteria = validateSearchCriteria(row?.criteria);
      if (!criteria || typeof row.id !== 'string' || row.id.length > 80 || typeof row.name !== 'string' || !row.name.trim() || row.name.length > 80 || typeof row.savedAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(row.savedAt)) return [];
      return [{ id: row.id, name: row.name, savedAt: row.savedAt, criteria }];
    });
    const remembered = validateSearchCriteria(parsed.remembered) ?? undefined;
    return { version: 1, searches, remembered };
  } catch { return { version: 1, searches: [] }; }
}
/** Local storage may be disabled or full; losing preferences must not block search. */
export function writeSearchCriteria(storage: Pick<Storage, 'setItem'>, scope: SearchStorageScope, value: SavedSearchStore): boolean {
  try {
    const clean = { version: 1, searches: value.searches.slice(0, 10).map(row => ({ id: row.id, name: row.name.slice(0, 80), savedAt: row.savedAt, criteria: validateSearchCriteria(row.criteria) })).filter(row => row.criteria), remembered: validateSearchCriteria(value.remembered) ?? undefined };
    storage.setItem(searchCriteriaStorageKey(scope), JSON.stringify(clean));
    return true;
  } catch { return false; }
}
