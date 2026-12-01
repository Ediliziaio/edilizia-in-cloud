import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/contexts/AuthContext";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { withAbortableClientTimeout } from "@/lib/query-timeout";
import { useDebounce } from "@/hooks/useDebounce";
import { supabase } from "@/integrations/supabase/client";
import { italianSearchDate, parseSearchQuery } from "../../shared/search/query";

export type InvoiceSearchDirection = "ricevute" | "emesse";
export interface InvoiceSearchOrigin {
  kind: 'allegato' | 'ddt' | 'ordine'; id: string; label: string; url?: string;
  parentDocumentId?: string; parentSource?: string; attachmentId?: string; analysisId?: string; analysisUpdatedAt?: string;
  line?: number; relation: 'esplicita'; content: 'ocr' | 'metadata' | 'riga';
}
export interface InvoiceSearchMatch { field: string; line: number | null; text: string; origin?: InvoiceSearchOrigin }
export interface InvoiceSearchResult {
  id: string; source: string; tipo?: string; numero: string | null; data: string | null;
  controparte: string | null; totale: number | null; stato: string | null;
  score: number; match_count?: number; matches: InvoiceSearchMatch[];
}
export interface InvoiceSearchResponse {
  results: InvoiceSearchResult[];
  hasMore: boolean;
  coverage?: { version?: number; scope?: string; partial?: boolean; limitations?: string[] };
}
export class InvoiceSearchError extends Error {
  constructor(public readonly kind: "not-installed" | "unauthorized" | "temporary" | "too-broad", message: string) { super(message); }
}

/** A bounded RPC, never a download of invoice tables or an OCR/AI fallback. */
export function useInvoiceSearch(text: string, direction: InvoiceSearchDirection, page: number, enabled: boolean) {
  const companyId = useEffectiveCompanyId();
  const auth = useAuth();
  const debounced = useDebounce(text, 300);
  const [calendarDay, setCalendarDay] = useState(() => italianSearchDate());
  useEffect(() => {
    if (!enabled) return;
    const refresh = () => setCalendarDay(italianSearchDate());
    const timer = setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    return () => { clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [enabled]);
  const parsed = useMemo(() => parseSearchQuery(debounced, new Date(`${calendarDay}T12:00:00Z`)), [debounced, calendarDay]);
  const currentParsed = useMemo(() => parseSearchQuery(text, new Date(`${calendarDay}T12:00:00Z`)), [text, calendarDay]);
  const identity = [auth.user?.id, auth.role, auth.userRoles?.join(","), auth.viewAsRole, auth.viewAsUserId];
  const waiting = text !== debounced;
  const accessReady = !!companyId && !!auth.user?.id;
  const query = useQuery({
    queryKey: ["invoice-search-v3", companyId, ...identity, direction, parsed, page, text],
    enabled: enabled && !!companyId && !!auth.user?.id && !!debounced.trim() && !parsed.errors.length && !waiting,
    queryFn: async ({ signal }): Promise<InvoiceSearchResponse> => {
      const { data, error } = await withAbortableClientTimeout(requestSignal => supabase.rpc("search_invoice_documents" as never, {
        p_company_id: companyId, p_direction: direction, p_query: parsed, p_limit: 25, p_offset: page * 25,
      } as never).abortSignal(requestSignal), "Ricerca fatture", 12_000, signal);
      if (error) {
        if (["PGRST202", "42883"].includes(error.code)) throw new InvoiceSearchError("not-installed", "Motore di ricerca non installato in questo ambiente.");
        if (["42501", "PGRST301", "PGRST302"].includes(error.code)) throw new InvoiceSearchError("unauthorized", "Accesso alla ricerca non autorizzato.");
        throw new InvoiceSearchError("temporary", "La ricerca non è disponibile. Riprova.");
      }
      if (!data || typeof data !== "object" || !Array.isArray((data as unknown as InvoiceSearchResponse).results)) {
        throw new InvoiceSearchError("temporary", "La ricerca ha restituito una risposta non valida. Riprova.");
      }
      return data as unknown as InvoiceSearchResponse;
    },
    retry: false,
    staleTime: 0,
    gcTime: 0,
    meta: { persist: false },
    refetchOnWindowFocus: true,
  });
  // While typing, hide the preceding query's result, even during the debounce.
  return { ...query, data: waiting || !accessReady || query.isError ? undefined : query.data, waiting, accessReady,
    errors: currentParsed.errors, highlightTerms: [...currentParsed.terms, ...currentParsed.phrases.flatMap(phrase => phrase.split(' '))] };
}

export function invoiceSearchUrl(result: InvoiceSearchResult, direction: InvoiceSearchDirection): string {
  const id = encodeURIComponent(result.id);
  if (direction === "ricevute") return `/azienda/documenti/fatture-ricevute?fattura=${id}`;
  if (["invoices", "importate", "importata"].includes(result.source)) return `/azienda/documenti/importata/${id}`;
  return `/azienda/documenti/${id}/dettaglio`;
}

/** Search responses may only navigate to known in-app routes, never document-provided URLs. */
export function invoiceSearchOriginUrl(origin: InvoiceSearchOrigin | undefined, document?: Pick<InvoiceSearchResult, 'id' | 'source'>): string | null {
  if (!origin || !['allegato', 'ddt', 'ordine'].includes(origin.kind) || origin.relation !== 'esplicita') return null;
  let url = origin.url;
  // Older indexes may identify an attachment without its parent URL. There is
  // no standalone attachment route: open the known parent and show its file name.
  if (url === undefined && origin.kind === 'allegato') {
    const source = origin.parentSource ?? document?.source;
    const parentId = origin.parentDocumentId ?? document?.id;
    if (!parentId) return null;
    const id = encodeURIComponent(parentId);
    if (source === 'ricevute') url = `/azienda/documenti/fatture-ricevute?fattura=${id}`;
    else if (['native', 'documenti_fiscali'].includes(source ?? '')) url = `/azienda/documenti/${id}/dettaglio`;
    else if (['importate', 'invoices', 'importata'].includes(source ?? '')) url = `/azienda/documenti/importata/${id}`;
  }
  if (typeof url !== 'string' || url.length > 500 || !url.startsWith('/azienda/') || url.startsWith('//') || /[\\\r\n]/.test(url)) return null;
  try {
    const parsed = new URL(url, 'https://local.invalid');
    if (parsed.origin !== 'https://local.invalid' || !/^\/azienda\/(?:documenti|ddt|ddt-ricezione|ordini-acquisto|acquisti|ordini)(?:\/|$)/.test(parsed.pathname)) return null;
    return parsed.pathname + parsed.search + parsed.hash;
  } catch { return null; }
}

interface InvoiceSearchIdData { ids: string[]; sourceIds: string[] }

/** Complete identifier set for the original invoice table. No previews or
 * partially fetched pages are exposed, and every RPC retains source RLS. */
export function useInvoiceSearchIds(text: string, direction: InvoiceSearchDirection, enabled: boolean, contextQuery = '') {
  const companyId = useEffectiveCompanyId();
  const auth = useAuth();
  const scopedText = [text, contextQuery.trim()].filter(Boolean).join(' ');
  const debounced = useDebounce(scopedText, 300);
  const [calendarDay, setCalendarDay] = useState(() => italianSearchDate());
  useEffect(() => {
    if (!enabled) return;
    const refresh = () => setCalendarDay(italianSearchDate());
    const timer = setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    return () => { clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [enabled]);
  // An idle, disabled page can become searchable after Italian midnight.
  // Capture the active day before useQuery starts, rather than issuing one
  // stale request and correcting it later in a passive effect.
  const queryDay = enabled ? italianSearchDate() : calendarDay;
  const parsed = useMemo(() => parseSearchQuery(debounced, new Date(`${queryDay}T12:00:00Z`)), [debounced, queryDay]);
  const currentParsed = useMemo(() => parseSearchQuery(scopedText, new Date(`${queryDay}T12:00:00Z`)), [scopedText, queryDay]);
  const identity = [auth.user?.id, auth.role, auth.userRoles?.join(','), auth.viewAsRole, auth.viewAsUserId];
  const waiting = scopedText !== debounced;
  const accessReady = !!companyId && !!auth.user?.id;
  const query = useQuery({
    queryKey: ['invoice-search-v3', companyId, ...identity, direction, parsed, 'ids', scopedText],
    enabled: enabled && accessReady && !!text.trim() && !parsed.errors.length && !waiting,
    queryFn: async ({ signal }): Promise<InvoiceSearchIdData> => {
      const ids = new Set<string>();
      const sourceIds = new Set<string>();
      for (let offset = 0; ; offset += 100) {
        if (signal.aborted) throw signal.reason ?? new DOMException('Ricerca annullata', 'AbortError');
        if (offset > 10_000) throw new InvoiceSearchError('too-broad', 'La ricerca supera 10.100 documenti. Aggiungi un termine o un filtro per restringerla.');
        const { data, error } = await withAbortableClientTimeout(requestSignal => supabase.rpc('search_invoice_documents' as never, {
          p_company_id: companyId, p_direction: direction, p_query: { ...parsed, mode: 'ids' }, p_limit: 100, p_offset: offset,
        } as never).abortSignal(requestSignal), 'Ricerca fatture', 12_000, signal);
        if (error) {
          if (['PGRST202', '42883'].includes(error.code)) throw new InvoiceSearchError('not-installed', 'Motore di ricerca non installato in questo ambiente.');
          if (['42501', 'PGRST301', 'PGRST302'].includes(error.code)) throw new InvoiceSearchError('unauthorized', 'Accesso alla ricerca non autorizzato.');
          throw new InvoiceSearchError('temporary', 'La ricerca non è disponibile. Riprova.');
        }
        const page = data as unknown as Partial<InvoiceSearchResponse> | null;
        if (!page || !Array.isArray(page.results) || typeof page.hasMore !== 'boolean' || page.results.length > 100 || (page.hasMore && page.results.length !== 100)) {
          throw new InvoiceSearchError('temporary', 'La ricerca ha restituito una pagina non valida. Riprova.');
        }
        for (const row of page.results) {
          if (!row || typeof row.id !== 'string' || !row.id || row.id.length > 100 || !((direction === 'ricevute' && row.source === 'ricevute') || (direction === 'emesse' && ['native', 'importate'].includes(row.source)))) {
            throw new InvoiceSearchError('temporary', 'La ricerca ha restituito un identificativo non valido. Riprova.');
          }
          ids.add(row.id);
          sourceIds.add(`${row.source}:${row.id}`);
        }
        if (!page.hasMore) return { ids: [...ids], sourceIds: [...sourceIds] };
      }
    },
    retry: false,
    staleTime: 0,
    gcTime: 0,
    meta: { persist: false },
    refetchOnWindowFocus: true,
  });
  const complete = enabled && accessReady && !waiting && !currentParsed.errors.length && !query.isError && !query.isFetching && !!text.trim();
  const data = complete ? query.data : undefined;
  const ids = useMemo<ReadonlySet<string> | undefined>(() => data ? new Set(data.ids) : undefined, [data]);
  const sourceIds = useMemo<ReadonlySet<string> | undefined>(() => data ? new Set(data.sourceIds) : undefined, [data]);
  return { ...query, data, ids, sourceIds, waiting, accessReady, errors: currentParsed.errors };
}
