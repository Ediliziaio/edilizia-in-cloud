import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Search, ArrowRight, Loader2, RotateCcw, Bookmark, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { useAuth } from "@/contexts/AuthContext";
import { criteriaSearchText, emptySearchCriteria, readSearchCriteria, writeSearchCriteria, searchCriteriaStorageKey, type InvoiceSearchCriteria, type SavedInvoiceSearch, type SearchStorageScope, type SavedSearchStore } from "../../../shared/search/criteria";
import { SEARCH_DATE_FIELDS, SEARCH_PERIODS, SEARCH_PAYMENT_STATES, type SearchPaymentState, type SearchDateField, type SearchPeriod } from "../../../shared/search/query";
import { Input } from "@/components/ui/input";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency, formatDateShort } from "@/lib/formatters";
import { InvoiceSearchError, invoiceSearchUrl, invoiceSearchOriginUrl, useInvoiceSearch, type InvoiceSearchDirection, type InvoiceSearchResult, type InvoiceSearchOrigin } from "@/hooks/useInvoiceSearch";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";

export interface InvoiceSearchDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialQuery?: string;
  direction: InvoiceSearchDirection;
  onOpenDocument?: (result: InvoiceSearchResult) => void;
  onOpenOrigin?: (origin: InvoiceSearchOrigin) => void;
  onUseSimpleSearch?: (query: string) => void;
}

/** Highlight literal original tokens as React text, never HTML from documents.
 * Converted units and aliases still show their original spelling unchanged. */
export function InvoiceSearchSnippet({ text, terms }: { text: string; terms: readonly string[] }) {
  if (!terms.length) return <>{text}</>;
  const escaped = [...new Set(terms)].filter(Boolean).map(term => term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!escaped.length) return <>{text}</>;
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])(${escaped.join('|')})(?![\\p{L}\\p{N}])`, 'giu');
  const parts: ReactNode[] = [];
  let start = 0;
  for (const match of text.matchAll(pattern)) {
    const position = match.index!;
    parts.push(text.slice(start, position), <mark key={position} className="rounded bg-amber-100 px-0.5 text-inherit">{match[0]}</mark>);
    start = position + match[0].length;
  }
  parts.push(text.slice(start));
  return <>{parts}</>;
}


interface InvoiceSearchSessionOptions {
  presentation?: 'dialog' | 'inline';
  controlledQuery?: string;
  onQueryChange?: (query: string) => void;
  onUnavailable?: () => void;
  contextQuery?: string;
  scopeDescription?: string;
}
export interface InvoiceSearchInlineProps extends Pick<InvoiceSearchDialogProps, 'direction' | 'onOpenDocument' | 'onOpenOrigin'> {
  query: string;
  onQueryChange?: (query: string) => void;
  onUnavailable?: () => void;
  contextQuery?: string;
  scopeDescription?: string;
}
const leaveInlineOpen = () => {};
const SEARCH_PREFERENCES_UPDATED = 'eic:invoice-search-preferences-updated';
function notifySearchPreferences(scope: SearchStorageScope) {
  window.dispatchEvent(new CustomEvent(SEARCH_PREFERENCES_UPDATED, { detail: { key: searchCriteriaStorageKey(scope) } }));
}

/** Optional advanced dialog; the original list input stays the primary search. */
export function InvoiceSearchDialog(props: InvoiceSearchDialogProps) {
  return <InvoiceSearchScope {...props} />;
}
/** Results follow the existing list input without creating another input or moving focus. */
export function InvoiceSearchInline({ query, ...props }: InvoiceSearchInlineProps) {
  return <InvoiceSearchScope {...props} open onOpenChange={leaveInlineOpen} presentation="inline" initialQuery={query} controlledQuery={query} />;
}
function InvoiceSearchScope(props: InvoiceSearchDialogProps & InvoiceSearchSessionOptions) {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const auth = useAuth();
  const authorization = [auth.role, auth.userRoles?.join(','), auth.viewAsRole, auth.viewAsUserId].join(':');
  const storageScope: SearchStorageScope | null = companyId && auth.user?.id ? { company: companyId, user: auth.user.id, authorization, direction: props.direction } : null;
  // Scope changes reset criteria/results; typing never remounts this session.
  return <InvoiceSearchSession key={`${companyId}:${auth.user?.id}:${authorization}:${props.direction}:${props.open}:${props.presentation}`} {...props} storageScope={storageScope} t={t} />;
}
function InvoiceSearchSession({ open, onOpenChange, initialQuery = "", direction, onOpenDocument, onOpenOrigin, onUseSimpleSearch, storageScope, t, presentation = 'dialog', controlledQuery, onQueryChange, onUnavailable, contextQuery = '', scopeDescription }: InvoiceSearchDialogProps & InvoiceSearchSessionOptions & { t: ReturnType<typeof useT>; storageScope: SearchStorageScope | null }) {
  const labelId = useId();
  const [stored, setStored] = useState<SavedSearchStore>(() => {
    try { return storageScope ? readSearchCriteria(localStorage, storageScope) : { version: 1 as const, searches: [] as SavedInvoiceSearch[] }; }
    catch { return { version: 1 as const, searches: [] as SavedInvoiceSearch[] }; }
  });
  const [criteria, setCriteria] = useState<InvoiceSearchCriteria>(() => presentation === 'inline' ? { ...(stored.remembered ?? emptySearchCriteria()), text: controlledQuery ?? initialQuery } : initialQuery ? emptySearchCriteria(initialQuery) : stored.remembered ?? emptySearchCriteria());
  const [remember, setRemember] = useState(!!stored.remembered);
  const [saveName, setSaveName] = useState('');
  const [preferenceError, setPreferenceError] = useState(false);
  const effectiveCriteria = useMemo(() => controlledQuery === undefined ? criteria : { ...criteria, text: controlledQuery }, [criteria, controlledQuery]);
  const criteriaText = criteriaSearchText(effectiveCriteria);
  const advancedCriteria = criteriaSearchText({ ...effectiveCriteria, text: '' });
  const text = [criteriaText, contextQuery.trim()].filter(Boolean).join(' ');
  const [pagination, setPagination] = useState({ query: text, page: 0 });
  const page = pagination.query === text ? pagination.page : 0;
  const setPage = (next: number | ((current: number) => number)) => setPagination({ query: text, page: typeof next === 'function' ? next(page) : next });
  const search = useInvoiceSearch(text, direction, page, open && (presentation !== 'inline' || !!controlledQuery?.trim()));
  const coverage = search.data?.coverage;
  const incomplete = coverage?.partial === true;
  const empty = presentation === 'inline' ? !controlledQuery?.trim() : !criteriaText.trim();
  const busy = search.accessReady && !empty && !search.errors.length && (search.waiting || search.isFetching || search.isPending);
  const errorKind = search.error instanceof InvoiceSearchError ? search.error.kind : "temporary";
  const fieldLabel = (field: string) => {
    const labels: Record<string, string> = { numero_fattura: "Numero fattura", cedente_ragione_sociale: "Fornitore", cedente_piva: "Partita IVA fornitore", cedente_cf: "Codice fiscale fornitore", cedente_indirizzo: "Indirizzo fornitore", cedente_comune: "Comune fornitore", cedente_cap: "CAP fornitore", cedente_provincia: "Provincia fornitore", cliente_snapshot: "Dati cliente", rettifica_motivo: "Motivo rettifica", note_interne: "Note interne", note_documento: "Note documento", riferimenti_ddt: "Riferimento DDT", riferimenti_ordine: "Riferimento ordine", riferimenti_pa: "Riferimento PA", codice_commessa_convenzione: "Codice commessa", invoice_number: "Numero fattura", client_company_name: "Cliente", client_vat_number: "Partita IVA cliente", client_fiscal_code: "Codice fiscale cliente", client_address: "Indirizzo cliente", client_city: "Comune cliente", client_zip: "CAP cliente", notes: "Note", footer_text: "Note finali", rif_fattura_numero: "Riferimento fattura", filtri_documento: "Filtri del documento", totale_documento: "Totale documento", imponibile_totale: "Imponibile documento", iva_totale: "IVA documento", prezzo_unitario_xml: "Prezzo unitario XML", imponibile_riga_xml: "Imponibile riga XML", imponibile_documento: "Imponibile documento", iva_documento: "IVA documento", allegato_nome: "Nome allegato", allegato_ocr: "Testo già estratto dall’allegato", ddt_collegato: "Riga del DDT collegato", native_ddt_collegato: "Riga del DDT collegato", ordine_collegato: "Articolo presente nell’ordine collegato", prezzo_unitario: "Prezzo unitario", imponibile_riga: "Imponibile riga", totale_riga: "Totale riga", header: "Dati fattura", testata: "Dati fattura", line: "Riga", riga: "Riga", riga_xml: "Riga XML", riga_importata: "Riga importata", riferimento_xml: "Riferimento XML", riferimenti: "Riferimenti", numero: "Numero fattura", controparte: "Controparte", note: "Note", reference: "Riferimento", riferimento: "Riferimento", causale: "Causale", xml: "Riferimento XML", attachment: "Allegato" };
    return t(labels[field] ?? field);
  };
  const changeCriteria = (changes: Partial<InvoiceSearchCriteria>) => { setCriteria(current => ({ ...current, ...changes })); setPage(0); };
  const changeText = (value: string) => { if (controlledQuery !== undefined) onQueryChange?.(value); else changeCriteria({ text: value }); };
  const applySavedCriteria = (saved: InvoiceSearchCriteria) => {
    if (controlledQuery !== undefined && !saved.text.trim()) {
      // The list mounts inline results only for a non-empty original input.
      // Keep criteria-only saved searches alive by serializing their meaning
      // into that input, then clear visual fields to avoid duplicate filters.
      const serialized = criteriaSearchText(saved);
      if (!serialized.trim()) return;
      setCriteria(emptySearchCriteria(serialized));
      onQueryChange?.(serialized);
    } else {
      setCriteria(saved);
      if (controlledQuery !== undefined) onQueryChange?.(saved.text);
    }
    setPage(0);
  };
  useEffect(() => {
    if (presentation === 'inline' && search.isError && errorKind === 'not-installed') onUnavailable?.();
  }, [presentation, search.isError, errorKind, onUnavailable]);
  const persist = (update: (latest: SavedSearchStore) => SavedSearchStore) => {
    try {
      const latest = storageScope ? readSearchCriteria(localStorage, storageScope) : stored;
      const next = update(latest);
      setStored(next);
      if (!storageScope) return;
      const written = writeSearchCriteria(localStorage, storageScope, next);
      setPreferenceError(!written);
      if (written) notifySearchPreferences(storageScope);
    } catch { setPreferenceError(true); }
  };
  const scopeCompany = storageScope?.company;
  const scopeUser = storageScope?.user;
  const scopeAuthorization = storageScope?.authorization;
  const scopeDirection = storageScope?.direction;
  useEffect(() => {
    if (!scopeCompany || !scopeUser || !scopeDirection || scopeAuthorization === undefined) return;
    const scope = { company: scopeCompany, user: scopeUser, authorization: scopeAuthorization, direction: scopeDirection };
    const key = searchCriteriaStorageKey(scope);
    const reload = () => {
      const latest = readSearchCriteria(localStorage, scope);
      // Preference changes never replace the active query, filters or focus.
      setStored(current => JSON.stringify(current) === JSON.stringify(latest) ? current : latest);
      // Revoking remembered criteria in another panel revokes this writer too.
      // Never enable remembering remotely: that would persist active criteria
      // the operator did not choose to remember in this session.
      if (!latest.remembered) setRemember(false);
    };
    const localChange = (event: Event) => { if ((event as CustomEvent<{ key?: string }>).detail?.key === key) reload(); };
    const otherTabChange = (event: StorageEvent) => { if (event.key === key || event.key === null) reload(); };
    window.addEventListener(SEARCH_PREFERENCES_UPDATED, localChange);
    window.addEventListener('storage', otherTabChange);
    return () => { window.removeEventListener(SEARCH_PREFERENCES_UPDATED, localChange); window.removeEventListener('storage', otherTabChange); };
  }, [scopeCompany, scopeUser, scopeAuthorization, scopeDirection]);
  useEffect(() => {
    if (!remember || !scopeCompany || !scopeUser || !scopeDirection || scopeAuthorization === undefined || search.errors.length) return;
    const scope = { company: scopeCompany, user: scopeUser, authorization: scopeAuthorization, direction: scopeDirection };
    const timer = setTimeout(() => {
      try {
        // Another open dialog may have just saved a search. Update only the
        // remembered criteria, preserving its latest named searches.
        const latest = readSearchCriteria(localStorage, scope);
        // Recheck consent at write time in case an opt-out arrived before the
        // pending effect timer was cleaned up.
        if (!latest.remembered) return;
        const written = writeSearchCriteria(localStorage, scope, { ...latest, remembered: effectiveCriteria });
        setPreferenceError(!written);
        if (written) notifySearchPreferences(scope);
      } catch { setPreferenceError(true); }
    }, 0);
    return () => clearTimeout(timer);
  }, [remember, effectiveCriteria, scopeCompany, scopeUser, scopeAuthorization, scopeDirection, search.errors.length]);
  const dateLabels: Record<SearchDateField, string> = { emissione: 'Data emissione', ricezione: 'Data ricezione', scadenza: 'Data scadenza', pagamento: 'Data pagamento' };
  const paymentLabels: Record<SearchPaymentState, string> = { pagata: direction === 'ricevute' ? 'Pagata' : 'Incassata', parziale: 'Parzialmente pagata/incassata', 'da-pagare': direction === 'ricevute' ? 'Da pagare' : 'Da incassare', 'non-previsto': 'Pagamento non previsto' };
  const periodLabels: Record<SearchPeriod, string> = { 'ultimi-30-giorni': 'Ultimi 30 giorni', 'ultimi-3-mesi': 'Ultimi tre mesi', 'ultimo-trimestre': 'Trimestre precedente', 'anno-precedente': 'Anno precedente' };
  const description = scopeDescription ?? (contextQuery.trim() ? t("Filtri dell’elenco applicati: {filtri}", { filtri: contextQuery }) : t("Ricerca nelle fatture {direzione} di tutti gli anni. I filtri dell’elenco non vengono applicati.", { direzione: direction }));
  const content = <div className="min-w-0 space-y-4">
          {presentation === 'inline' && advancedCriteria && <div className="flex flex-wrap items-center justify-between gap-2 rounded border p-2 text-xs text-muted-foreground"><p>{t("Filtri avanzati attivi: {filtri}", { filtri: advancedCriteria })}</p><Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => { setCriteria(emptySearchCriteria(effectiveCriteria.text)); setPage(0); }}>{t("Azzera filtri avanzati")}</Button></div>}
          {presentation !== 'inline' && <div className="flex gap-2">
            <div className="relative min-w-0 flex-1">
              <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <Input aria-label={t("Cerca nelle fatture, nelle righe e nei riferimenti")} placeholder={t("Es. tubi 20x20 fornitore:Rossi anno:2026")} value={criteria.text} onChange={event => changeText(event.target.value)} className="pl-9" maxLength={401} />
            </div>
            {!!text && <Button variant="outline" onClick={() => { setCriteria(emptySearchCriteria()); if (controlledQuery !== undefined) onQueryChange?.(''); setPage(0); }}>{t("Cancella")}</Button>}
          </div>}
          <details className="rounded border p-3 text-sm">
            <summary className="cursor-pointer font-medium">{t("Date, residuo e ricerche salvate")}</summary>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div><label className="mb-1 block text-xs" id={`${labelId}-date`}>{t("Quale data cercare")}</label><Select value={criteria.dateField} onValueChange={value => changeCriteria({ dateField: value as SearchDateField })}><SelectTrigger aria-labelledby={`${labelId}-date`}><SelectValue /></SelectTrigger><SelectContent>{SEARCH_DATE_FIELDS.map(field => <SelectItem key={field} value={field}>{t(dateLabels[field])}</SelectItem>)}</SelectContent></Select></div>
              <div><label className="mb-1 block text-xs" id={`${labelId}-period`}>{t("Periodo")}</label><Select value={criteria.period || 'custom'} onValueChange={value => changeCriteria({ period: value === 'custom' ? '' : value as SearchPeriod, from: '', to: '' })}><SelectTrigger aria-labelledby={`${labelId}-period`}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="custom">{t("Date libere")}</SelectItem>{SEARCH_PERIODS.map(period => <SelectItem key={period} value={period}>{t(periodLabels[period])}</SelectItem>)}</SelectContent></Select></div>
              <label className="text-xs">{t("Dal")}<Input type="date" aria-label={t("Data iniziale")} value={criteria.from} min="1900-01-01" max="2199-12-31" disabled={!!criteria.period} onChange={event => changeCriteria({ from: event.target.value })} className="mt-1" /></label>
              <label className="text-xs">{t("Al")}<Input type="date" aria-label={t("Data finale")} value={criteria.to} min="1900-01-01" max="2199-12-31" disabled={!!criteria.period} onChange={event => changeCriteria({ to: event.target.value })} className="mt-1" /></label>
              <div><label className="mb-1 block text-xs" id={`${labelId}-payment`}>{t("Stato pagamento")}</label><Select value={criteria.paymentStatus || 'all'} onValueChange={value => changeCriteria({ paymentStatus: value === 'all' ? '' : value as SearchPaymentState })}><SelectTrigger aria-labelledby={`${labelId}-payment`}><SelectValue /></SelectTrigger><SelectContent><SelectItem value="all">{t("Tutti i pagamenti")}</SelectItem>{SEARCH_PAYMENT_STATES.map(status => <SelectItem key={status} value={status}>{t(paymentLabels[status])}</SelectItem>)}</SelectContent></Select></div>
              <div><label className="mb-1 block text-xs" id={`${labelId}-residual`}>{t("Residuo da pagare/incassare")}</label><div className="flex gap-1"><Select value={criteria.residualOperator} onValueChange={value => changeCriteria({ residualOperator: value as InvoiceSearchCriteria['residualOperator'] })}><SelectTrigger aria-label={t("Confronto residuo")} className="w-20"><SelectValue /></SelectTrigger><SelectContent>{['>', '>=', '=', '<=', '<'].map(operator => <SelectItem key={operator} value={operator}>{operator}</SelectItem>)}</SelectContent></Select><Input inputMode="decimal" aria-labelledby={`${labelId}-residual`} placeholder="0,00" value={criteria.residual} onChange={event => changeCriteria({ residual: event.target.value })} /></div></div>
            </div>
            {criteria.period && <p className="mt-2 text-xs text-muted-foreground">{t("Il periodo viene ricalcolato a ogni ricerca secondo il calendario Europe/Rome.")}</p>}
            <p className="mt-2 text-xs text-muted-foreground">{t("Date o residui non disponibili nella fonte non vengono inventati: quei documenti non corrispondono al filtro.")}</p>
            <div className="mt-4 border-t pt-3">
              <label className="flex items-center gap-2 text-xs"><Checkbox checked={remember} onCheckedChange={value => { const checked = value === true; setRemember(checked); persist(latest => ({ ...latest, remembered: checked ? effectiveCriteria : undefined })); }} />{t("Ricorda questi criteri su questo dispositivo")}</label>
              <div className="mt-3 flex flex-wrap gap-2"><Input className="min-w-0 flex-1" aria-label={t("Nome della ricerca salvata")} maxLength={80} placeholder={t("Nome della ricerca")} value={saveName} onChange={event => setSaveName(event.target.value)} /><Button variant="outline" disabled={!saveName.trim() || empty || !!search.errors.length || !storageScope} onClick={() => { const row = { id: crypto.randomUUID(), name: saveName.trim(), criteria: effectiveCriteria, savedAt: new Date().toISOString() }; persist(latest => ({ ...latest, searches: [row, ...latest.searches.filter(saved => saved.name !== row.name)].slice(0, 10), remembered: remember ? effectiveCriteria : latest.remembered })); setSaveName(''); }}><Bookmark className="mr-2 h-3.5 w-3.5" />{t("Salva criteri")}</Button></div>
              {stored.searches.length > 0 && <ul className="mt-2 space-y-1">{stored.searches.map(saved => <li key={saved.id} className="flex items-center justify-between gap-2 rounded border px-2 py-1"><button type="button" className="min-w-0 flex-1 truncate text-left text-xs underline-offset-2 hover:underline" disabled={presentation === 'inline' && !onQueryChange} onClick={() => applySavedCriteria(saved.criteria)}>{saved.name}</button><Button variant="ghost" size="sm" aria-label={t("Elimina ricerca {nome}", { nome: saved.name })} onClick={() => persist(latest => ({ ...latest, searches: latest.searches.filter(row => row.id !== saved.id), remembered: remember ? effectiveCriteria : latest.remembered }))}><Trash2 className="h-3.5 w-3.5" /></Button></li>)}</ul>}
              <p className="mt-2 text-xs text-muted-foreground">{t("Si salvano solo i criteri, per questa azienda, utente e ruolo. I risultati vengono sempre riletti con i permessi attuali.")}</p>
              {preferenceError && <p role="status" className="mt-2 text-xs text-amber-900">{t("Il browser non consente di salvare le preferenze. La ricerca resta disponibile.")}</p>}
            </div>
          </details>
          <details className="text-xs text-muted-foreground">
            <summary className="cursor-pointer">{t("Come cercare")}</summary>
            <p className="mt-2">{t('Tutti i termini devono comparire nella stessa riga o nello stesso campo. Usa le virgolette per una frase e -parola per escludere un termine.')}</p>
            <p className="mt-1 break-words">{t('Filtri: fattura:128, articolo:AB-123, fornitore:Rossi, cliente:Bianchi, anno:2026, prezzo<20, importo>1000, iva:22. Il filtro stato usa lo stato documentale originale. Per i saldi usa pagamento:pagata, pagamento:parziale, pagamento:da-pagare oppure pagamento:non-previsto.')}</p>
          </details>
          {!!search.errors.length && <div role="alert" className="rounded border border-destructive/30 p-3 text-sm text-destructive">{search.errors.map(message => <p key={message}>{t(message)}</p>)}</div>}
          {!search.accessReady && <p role="alert" className="text-sm text-destructive">{t("Accedi e seleziona un’azienda per cercare le fatture.")}</p>}
          {empty && <p className="py-8 text-center text-sm text-muted-foreground">{t("Scrivi un prodotto, una misura, un codice o un riferimento.")}</p>}
          {busy && <p role="status" className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{t("Ricerca in corso…")}</p>}
          {!busy && !empty && !search.errors.length && search.isError && <div role="alert" className="rounded border border-destructive/30 p-4 text-sm">
            <p>{t(errorKind === "not-installed" ? "Il nuovo motore non è installato in questo ambiente. La ricerca dell’elenco resta disponibile." : errorKind === "unauthorized" ? "Non hai accesso alla ricerca per questa azienda. Verifica l’accesso e riprova." : "La ricerca non è riuscita. Riprova senza modificare i documenti.")}</p>
            {errorKind === "temporary" && <Button className="mt-2" size="sm" variant="outline" onClick={() => void search.refetch()}><RotateCcw className="mr-2 h-3 w-3" />{t("Riprova")}</Button>}
            {onUseSimpleSearch && errorKind !== "unauthorized" && <Button className="mt-2" size="sm" variant="ghost" onClick={() => { onOpenChange(false); onUseSimpleSearch(text); }}>{t("Usa la ricerca semplice dell’elenco")}</Button>}
          </div>}
          {!busy && !search.errors.length && search.data && <>
            {incomplete && <div role="status" className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950"><p>{t("Copertura parziale: alcuni contenuti non sono ancora ricercabili.")}</p>{coverage?.limitations?.length ? <details className="mt-1 text-xs"><summary className="cursor-pointer">{t("Cosa non viene cercato")}</summary><ul className="mt-1 list-inside list-disc">{coverage.limitations.map(limit => <li key={limit}>{t(limit)}</li>)}</ul></details> : null}</div>}
            {!search.data.results.length ? <p className="py-8 text-center text-sm text-muted-foreground">{t(incomplete ? "Nessun risultato nei contenuti attualmente ricercabili. Prova con meno termini o un altro riferimento." : "Nessun risultato. Prova con meno termini o rimuovi un filtro.")}</p> : <ul className="space-y-3" aria-label={t("Risultati della ricerca")}>
              {search.data.results.map(result => <li key={`${result.source}:${result.id}`} className="rounded-lg border p-3 sm:p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="break-words font-medium">{result.controparte || t("Controparte non disponibile")}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{t(["TD04", "TD08", "nota_credito", "credit_note", "credit note"].includes(result.tipo ?? "") ? "Nota di credito {numero}" : "Documento {numero}", { numero: result.numero || "—" })}{result.data ? ` · ${formatDateShort(result.data)}` : ""}{result.stato ? ` · ${t(result.stato)}` : ""}</p>
                  </div>
                  {result.totale !== null && <span className="text-sm font-medium tabular-nums">{formatCurrency(result.totale)}</span>}
                </div>
                <ul className="mt-3 space-y-2">
                  {result.matches.map((match, index) => <li key={`${match.field}:${match.line}:${index}`} className="border-l-2 border-primary/25 pl-2 text-sm">
                    <p className="text-xs font-medium text-muted-foreground">{t("Trovato in:")} {fieldLabel(match.field)}{match.line != null ? ` ${match.line}` : ""}</p>
                    <p className="mt-0.5 whitespace-pre-wrap break-words"><InvoiceSearchSnippet text={match.text} terms={search.highlightTerms ?? []} /></p>
                    {match.origin && <div className="mt-1 text-xs text-muted-foreground">
                      <p>{t(match.origin.kind === 'ddt' ? "Contenuto del DDT collegato: non prova che l’articolo sia stato consegnato, fatturato o pagato." : match.origin.kind === 'ordine' ? "Contenuto dell’ordine collegato: non prova che l’ordine sia stato inviato o che l’articolo sia stato consegnato o fatturato." : match.origin.content === 'ocr' ? "Testo dell’allegato già estratto: corrispondenza documentale, righe e quantità non verificate." : "Riferimento all’allegato del documento.")}</p>
                      {match.origin.kind === 'allegato' && !onOpenOrigin && <p className="mt-1">{t("Il collegamento apre il documento: cerca il file {nome} nella sezione Allegati.", { nome: match.origin.label })}</p>}
                      {invoiceSearchOriginUrl(match.origin, result) && <Link className="mt-1 inline-block underline underline-offset-2" to={invoiceSearchOriginUrl(match.origin, result)!} reloadDocument={!onOpenOrigin && !onOpenDocument && match.origin.kind === 'allegato' && result.source === 'ricevute'} onClick={event => { if (onOpenOrigin) { event.preventDefault(); onOpenOrigin(match.origin!); } else if (match.origin?.kind === 'allegato' && onOpenDocument && (!match.origin.parentDocumentId || match.origin.parentDocumentId === result.id)) { event.preventDefault(); onOpenDocument(result); } onOpenChange(false); }}>{t("Apri origine:")} {match.origin.label}</Link>}
                    </div>}
                  </li>)}
                </ul>
                {result.match_count != null && result.match_count > result.matches.length && <p className="mt-2 text-xs text-muted-foreground">{t("Anteprima di {mostrate} su {totale} corrispondenze. Apri la fattura per consultarle.", { mostrate: result.matches.length, totale: result.match_count })}</p>}
                <div className="mt-3 flex justify-end">
                  {onOpenDocument ? <Button variant="outline" size="sm" onClick={() => { onOpenChange(false); onOpenDocument(result); }}>{t("Apri fattura")}<ArrowRight className="ml-2 h-3 w-3" /></Button> : <Button asChild variant="outline" size="sm"><Link to={invoiceSearchUrl(result, direction)} onClick={() => onOpenChange(false)}>{t("Apri fattura")}<ArrowRight className="ml-2 h-3 w-3" /></Link></Button>}
                </div>
              </li>)}
            </ul>}
            <nav className="flex items-center justify-between gap-2 border-t pt-3" aria-label={t("Pagine dei risultati")}>
              <Button size="sm" variant="outline" disabled={page === 0} onClick={() => setPage(current => Math.max(0, current - 1))}>{t("Precedente")}</Button>
              <span className="text-xs text-muted-foreground">{t("Pagina {numero}", { numero: page + 1 })}</span>
              <Button size="sm" variant="outline" disabled={!search.data.hasMore} onClick={() => setPage(current => current + 1)}>{t("Successiva")}</Button>
            </nav>
          </>}
        </div>;
  if (presentation === 'inline') return <section aria-label={t("Ricerca nelle fatture")} aria-busy={busy} className="min-w-0 space-y-3"><p className="text-xs text-muted-foreground">{description}</p>{content}</section>;
  return <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent ampiezza="spazio" struttura="scorrevole" className="sm:max-w-4xl">
      <DialogHeader><DialogTitle>{t("Cerca nelle righe e nei riferimenti")}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
      {content}
    </DialogContent>
  </Dialog>;
}
export function InvoiceSearchButton({ initialQuery, direction, onOpenDocument }: Omit<InvoiceSearchDialogProps, "open" | "onOpenChange">) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (import.meta.env.VITE_SEARCH_ENGINE_V3 !== "1") return null;
  return <>
    <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => setOpen(true)}><Search className="h-3.5 w-3.5" />{t("Cerca nelle righe e nei riferimenti")}</Button>
    {open && <InvoiceSearchDialog open={open} onOpenChange={setOpen} initialQuery={initialQuery} direction={direction} onOpenDocument={onOpenDocument} />}
  </>;
}

/** The existing input remains mounted and editable. Advanced options are optional. */
export function InvoiceSearchField({ children, className = "", active = true, onOpenFilters: _onOpenFilters, filterCount: _filterCount, onSimpleSearchQuery, ...props }: Omit<InvoiceSearchDialogProps, "open" | "onOpenChange"> & { children: ReactNode; className?: string; active?: boolean; onOpenFilters?: () => void; filterCount?: number; onSimpleSearchQuery?: (query: string) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (!active || import.meta.env.VITE_SEARCH_ENGINE_V3 !== "1") return <>{children}</>;
  return <>
    <div className={`flex min-w-0 items-center gap-1 ${className}`}>
      <div className="min-w-0 flex-1 [&>div]:w-full">{children}</div>
      <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label={t("Ricerca avanzata")} title={t("Ricerca avanzata")} onClick={() => setOpen(true)}><Search className="h-3.5 w-3.5" /></Button>
    </div>
    {open && <InvoiceSearchDialog {...props} open={open} onOpenChange={setOpen} onUseSimpleSearch={query => { onSimpleSearchQuery?.(query); }} />}
  </>;
}
