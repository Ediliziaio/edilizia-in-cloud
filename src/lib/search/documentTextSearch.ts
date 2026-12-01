import { parseSearchQuery, searchTokens } from '../../../shared/search/query';

export type PreparedDocumentSearch = readonly {
  readonly tokens: ReadonlySet<string>;
  readonly sequences: readonly string[];
}[];

/** Prepare once per data change; typing only checks tokens, without Unicode parsing again. */
export function prepareDocumentSearchFields(fields: readonly unknown[]): PreparedDocumentSearch {
  return fields.map(field => {
    // An array is ONE original row's fields, never several products merged together.
    const parts = (Array.isArray(field) ? field : [field])
      .filter((value): value is string | number => typeof value === 'string'
        || (typeof value === 'number' && Number.isFinite(value)))
      .map(value => searchTokens(String(value)));
    return { tokens: new Set(parts.flat()), sequences: parts.map(part => ` ${part.join(' ')} `) };
  });
}

/** Plain document search: existing section controls remain authoritative for typed filters. */
export function compileDocumentSearch(input: string) {
  const parsed = parseSearchQuery(input);
  const errors = [...parsed.errors];
  if (parsed.filters.length) errors.push('Per date, stato e importi usa i filtri dell’elenco.');
  const matchesPrepared = (units: PreparedDocumentSearch): boolean => {
      if (errors.length) return false;
      if (!input.trim()) return true;
      return units.some(({ tokens, sequences }) => {
        return parsed.terms.every(term => tokens.has(term))
          && parsed.excluded.every(term => !tokens.has(term))
          && parsed.phrases.every(phrase => sequences.some(sequence => sequence.includes(` ${phrase} `)));
      });
  };
  return {
    errors,
    matchesPrepared,
    matches: (fields: readonly unknown[]) => !errors.length && (!input.trim() || matchesPrepared(prepareDocumentSearchFields(fields))),
  };
}

export function matchesDocumentSearch(query: string, fields: readonly unknown[]): boolean {
  return compileDocumentSearch(query).matches(fields);
}

export function documentSearchErrors(query: string): string[] {
  return compileDocumentSearch(query).errors;
}
