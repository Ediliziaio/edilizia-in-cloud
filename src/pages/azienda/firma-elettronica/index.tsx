import { BOTTONE_NUOVO, BOTTONE_SECONDARIO, RICERCA_BARRA, TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { useEffect, useState, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { usePermissions } from '@/hooks/usePermissions';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import {
  Plus, FileText, Loader2, Send, AlertTriangle,
  Search, CheckCircle2, Clock, XCircle,
  FileStack, Target, RefreshCw, IdCard,
} from 'lucide-react';

import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { ArchivioFirmeTable, MenuColonneFirme, useColonneFirme } from "./ArchivioFirmeTable";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';

import { supabase } from '@/integrations/supabase/client';
import { useEffectiveCompanyId } from '@/hooks/useEffectiveCompanyId';
import { useFirmaElettronicaAuthorization } from '@/hooks/useFirmaElettronicaAuthorization';
import { FirmatariIdentificati } from '@/components/fea/FirmatariIdentificati';
import { useDocumentoSessioni } from '@/hooks/useDocumentoSessioni';
import { createTimeoutSignal, withClientTimeout } from '@/lib/query-timeout';
import { DocumentiList } from '@/components/documenti/DocumentiList';
import { FEABadge } from '@/components/fea/FEABadge';
import { CercaConFiltri, KpiMobili, PannelloFiltri, PilloleFiltro } from '@/components/mobile/FiltriMobile';
import { RichiediFirmaDialog } from '@/components/fea/RichiediFirmaDialog';
import type { DocumentoTemplate } from '@/types/fea';
import { toast } from 'sonner';
import { apriPdfFirmato } from '@/lib/fea/pdfFirmatoDownload';
import {
  filterSignatureRequests, moduliPerFirma, TIPO_DOC_LABEL,
  formatFirmaDate,
  getLegacyQuoteStatusFilter,
  getFirmaRequestErrorMessage,
  isFirmaExpired,
  shouldShowFirmaRequestsLoader,
  unisciPagineFirma,
} from '@/lib/fea/firmaElettronicaHub';
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export interface SignatureRequestRow {
  id: string;
  token: string | null;
  signer_name: string | null;
  signer_email: string | null;
  status: string;
  tipo_documento: string;
  tipo_firmatario: string;
  order_id: string | null;
  quote_id: string | null;
  sessione_id: string | null;
  created_at: string;
  expires_at: string | null;
  signed_at: string | null;
  otp_tentativi: number | null;
  documento_label: string | null;
  documento_subtitle: string | null;
  documento_url: string | null;
  firma_url: string | null;
  metodo_firma: "FEA OTP" | "Link preventivo";
  gruppo_firma_id?: string | null;
  ordine_firmatario?: number;
  firmatari_richiesti?: number;
  contratto_subappalto_id?: string | null;
  sal_id?: string | null;
  sent_at?: string | null;
  source_kind: "fea" | "quote";
}

type SignatureRequestBaseRow = Omit<
  SignatureRequestRow,
  "documento_label" | "documento_subtitle" | "documento_url" | "firma_url" | "metodo_firma" | "source_kind"
>;

interface QuoteSignatureRow {
  id: string;
  quote_number: string | null;
  client_name: string | null;
  client_email: string | null;
  title: string | null;
  status: string | null;
  signature_token: string | null;
  sent_at: string | null;
  created_at: string;
  signed_at: string | null;
  expires_at: string | null;
  refused_at: string | null;
  total: number | null;
}

interface OrderLite {
  id: string;
  order_code: string | null;
  description: string | null;
}

interface QuoteLite {
  id: string;
  quote_number: string | null;
  client_name: string | null;
  title: string | null;
}

interface SessioneLite {
  id: string;
  nome: string;
  template?: { nome?: string | null; tipo_doc?: string | null } | null;
}

const STATUS_CFG: Record<string, { label: string; icon: React.ElementType; className: string }> = {
  pending: { label: "In attesa firma", icon: Clock, className: "bg-yellow-100 text-yellow-800 border-yellow-200" },
  otp_verified: { label: "OTP verificato", icon: Target, className: "bg-blue-100 text-blue-700 border-blue-200" },
  signed: { label: "Firmato", icon: CheckCircle2, className: "bg-green-100 text-green-700 border-green-200" },
  refused: { label: "Rifiutato", icon: XCircle, className: "bg-red-100 text-red-700 border-red-200" },
  expired: { label: "Scaduto", icon: Clock, className: "bg-slate-100 text-slate-600 border-slate-200" },
  cancelled: { label: "Annullato", icon: XCircle, className: "bg-slate-100 text-slate-600 border-slate-200" },
};

const SIGNATURE_REQUESTS_TIMEOUT_MS = 12_000;
const SIGNATURE_OPTIONAL_LOOKUP_TIMEOUT_MS = 4_000;
type PaginaFirma = { righe: SignatureRequestRow[]; incompleto: boolean; ancora: boolean };
const VUOTO: SignatureRequestRow[] = [];
const SIGNATURE_ARCHIVE_PAGE_SIZE = 100;

// Solo per query SECONDARIE (dettagli ordini/preventivi/sessioni, legacy quotes):
// null distingue una lettura fallita da una lista vuota.
async function readOptionalRows<T>(
  task: PromiseLike<{ data: T[] | null; error?: unknown }> | null,
  label: string,
  timeoutMs = SIGNATURE_OPTIONAL_LOOKUP_TIMEOUT_MS,
): Promise<T[] | null> {
  if (!task) return [];
  try {
    const { data, error } = await withClientTimeout(task, label, timeoutMs);
    if (!error) return data ?? [];
  } catch {
    // Conserva le altre fonti e segnala in pagina la lettura incompleta.
  }
  return null;
}

function aperta(r: SignatureRequestRow) {
  return r.status === "pending" || r.status === "otp_verified";
}

function statoArchivio(r: SignatureRequestRow) {
  return aperta(r) && isFirmaExpired(r.expires_at, r.status) ? "expired" : r.status;
}

function corrispondeStato(r: SignatureRequestRow, filtro: string) {
  const stato = statoArchivio(r);
  if (filtro === "aperte" || filtro === "scadenza") {
    if (!aperta(r) || stato === "expired") return false;
    return filtro === "aperte" || (!!r.expires_at && Date.parse(r.expires_at) <= Date.now() + 7 * 86400000);
  }
  return filtro === "tutti" || stato === filtro;
}

export default function FirmaElettronicaHub() {
  const companyId = useEffectiveCompanyId();
  const { user } = useAuth();
  return <ArchivioAzienda key={JSON.stringify([companyId, user?.id])} />;
}

function ArchivioAzienda() {
  const t = useT();
  const navigate = useNavigate();
  const location = useLocation();
  const companyId = useEffectiveCompanyId();
  const { user } = useAuth();
  // Azioni della Firma elettronica (20290914111000): contano solo i «nega».
  const azioniFirma = useFirmaElettronicaAuthorization();
  const puoRichiedere = azioniFirma.prepara && azioniFirma.invia;
  const permessi = usePermissions();
  const gestisceModelli = !permessi.isLoading && (permessi.isAdmin || permessi.canEditSettingsCustomization);
  const colonneFirme = useColonneFirme(`firma-colonne-v1:${user?.id}:${companyId}`);
  const { sessioni, isLoading: sessioniLoading, isError: erroreModuli, refetch: ricaricaModuli } = useDocumentoSessioni();
  const isMarketingContext = location.pathname.startsWith("/azienda/marketing/");

  const [activeTab, setActiveTab] = useState("richieste");
  const [ricercaModulo, setRicercaModulo] = useState("");
  const [scegliDocumento, setScegliDocumento] = useState(false);
  const [dettaglioId, setDettaglioId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("tutti");
  const [tipoDocFilter, setTipoDocFilter] = useState<string>("tutti");
  const [filtriMobileAperti, setFiltriMobileAperti] = useState(false);
  const [requestsLoadingTimedOut, setRequestsLoadingTimedOut] = useState(false);
  const [richiediFirmaOpen, setRichiediFirmaOpen] = useState<{
    open: boolean;
    documento_id: string;
    titolo: string;
    pdfMissing: boolean;
  }>({ open: false, documento_id: "", titolo: "", pdfMissing: false });

  // ── Richieste di firma (signature_requests) ──────────────────────────────
  const [archivioEsteso, setArchivioEsteso] = useState(false);
  const opzioniArchivio = (statusFilter: string, tipoDocFilter: string) => ({
    queryKey: ["signature-requests", companyId, user?.id, "pagine", statusFilter, tipoDocFilter],
    enabled: !!companyId,
    initialPageParam: 0,
    getNextPageParam: (last: PaginaFirma, pages: PaginaFirma[]) => last.ancora ? pages.length : undefined,
    refetchInterval: () => activeTab === "richieste" && !archivioEsteso ? 15000 : false as const,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal, pageParam }: { signal: AbortSignal; pageParam: number }) => {
      const offset = pageParam * SIGNATURE_ARCHIVE_PAGE_SIZE;
      let q = supabase
        .from("signature_requests" as never)
        .select("id, token, signer_name, signer_email, status, tipo_documento, tipo_firmatario, order_id, quote_id, sessione_id, created_at, expires_at, signed_at, otp_tentativi, gruppo_firma_id, ordine_firmatario, firmatari_richiesti, contratto_subappalto_id, sal_id")
        .eq("company_id", companyId!)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false }).range(offset, offset + SIGNATURE_ARCHIVE_PAGE_SIZE);
      if (["aperte", "scadenza", "pending", "otp_verified"].includes(statusFilter)) {
        const stati = ["aperte", "scadenza"].includes(statusFilter) ? ["pending", "otp_verified"] : [statusFilter];
        q = q.in("status", stati).or(`expires_at.is.null,expires_at.gte.${new Date().toISOString()}`);
        if (statusFilter === "scadenza") q = q.lte("expires_at", new Date(Date.now() + 7 * 86400000).toISOString());
      } else if (statusFilter === "expired") {
        q = q.or(`status.eq.expired,and(status.in.(pending,otp_verified),expires_at.lt.${new Date().toISOString()})`);
      } else if (statusFilter !== "tutti") q = q.eq("status", statusFilter);
      if (tipoDocFilter !== "tutti") q = q.eq("tipo_documento", tipoDocFilter) as typeof q;

      const requestTimeout = createTimeoutSignal(SIGNATURE_REQUESTS_TIMEOUT_MS, signal);
      let feaRows: SignatureRequestBaseRow[];
      try {
        // Query PRINCIPALE: l'errore deve propagarsi, così la UI mostra
        // lo stato di errore con il bottone "Riprova caricamento".
        const { data, error } = await withClientTimeout(
          q.abortSignal(requestTimeout.signal) as unknown as PromiseLike<{ data: SignatureRequestBaseRow[] | null; error?: unknown }>,
          "Archivio FEA",
          SIGNATURE_REQUESTS_TIMEOUT_MS,
        );
        if (error) {
          throw error instanceof Error
            ? error
            : new Error((error as { message?: string })?.message ?? "Archivio FEA: errore di caricamento");
        }
        feaRows = data ?? [];
      } finally {
        requestTimeout.dispose();
      }

      const altreFea = feaRows.length > SIGNATURE_ARCHIVE_PAGE_SIZE;
      feaRows = feaRows.slice(0, SIGNATURE_ARCHIVE_PAGE_SIZE);
      const unique = (values: Array<string | null | undefined>) => Array.from(new Set(values.filter(Boolean))) as string[];
      const orderIds = unique(feaRows.map((r) => r.order_id));
      const quoteIds = unique(feaRows.map((r) => r.quote_id));
      const sessioneIds = unique(feaRows.map((r) => r.sessione_id));
      const legacyQuoteStatuses = getLegacyQuoteStatusFilter(statusFilter);
      const shouldFetchLegacyQuotes = (tipoDocFilter === "tutti" || tipoDocFilter === "quote") && legacyQuoteStatuses.length > 0;

      const subIds = unique(feaRows.map(r => r.contratto_subappalto_id));
      const salIds = unique(feaRows.map(r => r.sal_id));
      const optionalTimeout = createTimeoutSignal(SIGNATURE_OPTIONAL_LOOKUP_TIMEOUT_MS, signal);
      let incompleto: boolean;
      let altreOfferte: boolean;
      const riferimenti = new Map<string, string>();
      const quoteIdsAlreadyInFea = new Set(quoteIds);
      let orderRows: OrderLite[];
      let quoteRows: QuoteLite[];
      let sessioneRows: SessioneLite[];
      let legacyQuotes: QuoteSignatureRow[];

      try {
        const risultati = await Promise.all([
          readOptionalRows<OrderLite>(
            orderIds.length
              ? supabase
                  .from("orders")
                  .select("id, order_code, description")
                  .eq("company_id", companyId!)
                  .in("id", orderIds)
                  .abortSignal(optionalTimeout.signal) as unknown as PromiseLike<{ data: OrderLite[] | null; error?: unknown }>
              : null,
            "Dettagli ordini firma",
          ),
          readOptionalRows<QuoteLite>(
            quoteIds.length
              ? supabase
                  .from("quotes")
                  .select("id, quote_number, client_name, title")
                  .eq("company_id", companyId!)
                  .in("id", quoteIds)
                  .abortSignal(optionalTimeout.signal) as unknown as PromiseLike<{ data: QuoteLite[] | null; error?: unknown }>
              : null,
            "Dettagli preventivi firma",
          ),
          readOptionalRows<SessioneLite>(
            sessioneIds.length
              ? supabase
                  .from("documento_sessioni" as never)
                  .select("id, nome, template:documento_templates(nome, tipo_doc)")
                  .eq("company_id", companyId!)
                  .in("id", sessioneIds)
                  .abortSignal(optionalTimeout.signal) as unknown as PromiseLike<{ data: SessioneLite[] | null; error?: unknown }>
              : null,
            "Dettagli documenti firma",
          ),
          readOptionalRows<QuoteSignatureRow>(
            shouldFetchLegacyQuotes
              ? supabase
                  .from("quotes")
                  .select("id, quote_number, client_name, client_email, title, status, signature_token, sent_at, created_at, signed_at, expires_at, refused_at, total")
                  .eq("company_id", companyId!)
                  .in("status", legacyQuoteStatuses)
                  .not("signature_token", "is", null)
                  .order("created_at", { ascending: false })
                  .order("id", { ascending: false }).range(offset, offset + SIGNATURE_ARCHIVE_PAGE_SIZE)
                  .abortSignal(optionalTimeout.signal) as unknown as PromiseLike<{ data: QuoteSignatureRow[] | null; error?: unknown }>
              : null,
            "Preventivi legacy firma",
          ),
          readOptionalRows(subIds.length ? supabase.from("contratti_subappalto").select("id,numero_contratto")
            .eq("company_id", companyId!).in("id", subIds).abortSignal(optionalTimeout.signal) : null, "Subappalti"),
          readOptionalRows(salIds.length ? supabase.from("sal_records").select("id,numero_sal")
            .eq("company_id", companyId!).in("id", salIds).abortSignal(optionalTimeout.signal) : null, "SAL"),
        ]);
        incompleto = risultati.some(r => r === null);
        orderRows = risultati[0] ?? [];
        quoteRows = risultati[1] ?? [];
        sessioneRows = risultati[2] ?? [];
        legacyQuotes = risultati[3] ?? [];
        altreOfferte = legacyQuotes.length > SIGNATURE_ARCHIVE_PAGE_SIZE;
        legacyQuotes = legacyQuotes.slice(0, SIGNATURE_ARCHIVE_PAGE_SIZE);
        for (const r of risultati[4] ?? []) riferimenti.set(r.id, r.numero_contratto || r.id.slice(0, 8));
        for (const r of risultati[5] ?? []) riferimenti.set(r.id, String(r.numero_sal));
        // Una FEA può trovarsi in un'altra pagina o avere uno stato diverso dal preventivo.
        const candidati = legacyQuotes.filter(q => !quoteIdsAlreadyInFea.has(q.id)).map(q => q.id);
        if (candidati.length) {
          const esistenti = await readOptionalRows(supabase.from("signature_requests").select("quote_id")
            .eq("company_id", companyId!).in("quote_id", candidati).abortSignal(optionalTimeout.signal), "Firma preventivi");
          if (esistenti === null || esistenti.length >= 1000) {
            incompleto = true;
            legacyQuotes = [];
          } else for (const r of esistenti) if (r.quote_id) quoteIdsAlreadyInFea.add(r.quote_id);
        }
      } finally {
        optionalTimeout.dispose();
      }

      const ordersById = new Map(orderRows.map((o) => [o.id, o]));
      const quotesById = new Map(quoteRows.map((quote) => [quote.id, quote]));
      const sessioniById = new Map(sessioneRows.map((s) => [s.id, s]));
      const mappedFeaRows: SignatureRequestRow[] = feaRows.map((r) => {
        const quote = r.quote_id ? quotesById.get(r.quote_id) : null;
        const order = r.order_id ? ordersById.get(r.order_id) : null;
        const sessione = r.sessione_id ? sessioniById.get(r.sessione_id) : null;
        const token = typeof r.token === "string" ? r.token : "";
        const ref = r.contratto_subappalto_id ?? r.sal_id;
        const documentoLabel =
          ref ? `${TIPO_DOC_LABEL[r.tipo_documento] ?? "Documento"} · ${riferimenti.get(ref) ?? ref.slice(0, 8)}` :
          quote ? `${quote.quote_number ?? "Preventivo"}${quote.title ? ` · ${quote.title}` : ""}` :
          order ? `${order.order_code ?? "Ordine"}${order.description ? ` · ${order.description}` : ""}` :
          sessione ? sessione.nome :
          TIPO_DOC_LABEL[r.tipo_documento] ?? "Documento";
        const documentoSubtitle =
          quote?.client_name ??
          sessione?.template?.nome ??
          null;
        const documentoUrl =
          r.quote_id ? `/azienda/marketing/preventivi/${r.quote_id}` :
          r.order_id ? `/azienda/ordini/${r.order_id}` :
          null;

        return {
          ...r,
          token,
          documento_label: documentoLabel,
          documento_subtitle: documentoSubtitle,
          documento_url: documentoUrl,
          firma_url: token ? `/firma-fea/${token}` : null,
          metodo_firma: "FEA OTP",
          source_kind: "fea",
        };
      });

      const mappedQuoteRows: SignatureRequestRow[] = legacyQuotes
        .filter((quote) => !quoteIdsAlreadyInFea.has(quote.id))
        .map((quote): SignatureRequestRow => {
          const status =
            quote.status === "accettata" || quote.signed_at ? "signed" :
            quote.status === "rifiutata" || quote.refused_at ? "refused" :
            isFirmaExpired(quote.expires_at, "pending") ? "expired" :
            "pending";

          return {
            id: `quote-${quote.id}`,
            token: quote.signature_token ?? "",
            signer_name: quote.client_name ?? "Cliente",
            signer_email: quote.client_email ?? "",
            status,
            tipo_documento: "quote",
            tipo_firmatario: "b2c",
            order_id: null as null,
            quote_id: quote.id,
            sessione_id: null as null,
            created_at: quote.created_at,
            sent_at: quote.sent_at,
            expires_at: quote.expires_at,
            signed_at: quote.signed_at,
            otp_tentativi: null as null,
            documento_label: `${quote.quote_number ?? "Preventivo"}${quote.title ? ` · ${quote.title}` : ""}`,
            documento_subtitle: quote.client_name,
            documento_url: `/azienda/marketing/preventivi/${quote.id}`,
            firma_url: quote.signature_token ? `/offerta/${quote.signature_token}` : null,
            metodo_firma: "Link preventivo",
            source_kind: "quote",
          };
        })
        .filter((quote) => corrispondeStato(quote, statusFilter));

      return { righe: [...mappedFeaRows, ...mappedQuoteRows], incompleto, ancora: altreFea || altreOfferte };
    },
    retry: 0,
  });

  const {
    data: archivio, hasNextPage, fetchNextPage, isFetchNextPageError,
    isLoading: reqLoading,
    fetchStatus: reqFetchStatus,
    isError: reqIsError,
    error: reqError,
    refetch: refetchRequests,
    isFetching: reqFetching,
  } = useInfiniteQuery(opzioniArchivio(statusFilter, tipoDocFilter));
  const richiesteTotali = useInfiniteQuery(opzioniArchivio("tutti", "tutti"));
  const requests = useMemo(() => archivio ? unisciPagineFirma(archivio.pages, statusFilter === "scadenza") : VUOTO, [archivio, statusFilter]);
  const riepilogo = useMemo(() => richiesteTotali.data ? unisciPagineFirma(richiesteTotali.data.pages, false) : VUOTO, [richiesteTotali.data]);
  const parziale = archivio?.pages.some(p => p.incompleto) || richiesteTotali.data?.pages.some(p => p.incompleto) || richiesteTotali.isError;
  const filtrato = !!search.trim() || statusFilter !== "tutti" || tipoDocFilter !== "tutti";
  const dettaglio = requests.find(r => r.id === dettaglioId);
  const storico = useQuery({
    queryKey: ["firma-storico", companyId, dettaglioId],
    enabled: !!companyId && dettaglio?.source_kind === "fea",
    queryFn: async () => {
      const { data, error } = await supabase.from("fea_audit_log").select("id, evento, created_at")
        .eq("company_id", companyId!).eq("request_id", dettaglioId!).order("created_at");
      if (error) throw error;
      return data;
    },
  });
  const gruppo = useQuery({
    queryKey: ["firma-gruppo", companyId, user?.id, dettaglio?.gruppo_firma_id],
    enabled: !!companyId && !!dettaglio?.gruppo_firma_id,
    queryFn: async () => {
      const { data, error } = await supabase.from("signature_requests")
        .select("id, signer_name, ordine_firmatario, status, expires_at")
        .eq("company_id", companyId!).eq("gruppo_firma_id", dettaglio!.gruppo_firma_id!).order("ordine_firmatario");
      if (error) throw error;
      return data;
    },
  });
  const filteredRequests = useMemo(
    () => filterSignatureRequests(requests, search),
    [requests, search],
  );
  const showRequestsLoader = shouldShowFirmaRequestsLoader({
    hasCompanyId: Boolean(companyId),
    isLoading: reqLoading,
    fetchStatus: reqFetchStatus,
  });
  const showRequestsError = (reqIsError && !isFetchNextPageError) || requestsLoadingTimedOut;
  const requestErrorMessage = requestsLoadingTimedOut
    ? getFirmaRequestErrorMessage(new Error("Richieste firma: timeout dopo 12 secondi"))
    : getFirmaRequestErrorMessage(reqError);

  useEffect(() => {
    if (!showRequestsLoader) {
      const reset = window.setTimeout(() => setRequestsLoadingTimedOut(false), 0);
      return () => window.clearTimeout(reset);
    }

    const timer = window.setTimeout(() => setRequestsLoadingTimedOut(true), SIGNATURE_REQUESTS_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [showRequestsLoader, companyId, statusFilter, tipoDocFilter]);

  // ── Stato provider email transazionale piattaforma (Resend via platform_settings)
  // La configurazione è centralizzata a livello superadmin: ogni company eredita
  // il provider globale. Qui leggiamo platform_settings per mostrare lo stato.
  const { data: emailProvider } = useQuery({
    queryKey: ["platform-email-provider"],
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data } = await supabase
        .from("platform_settings" as never)
        .select("key, value")
        .eq("key", "email_transactional_provider")
        .maybeSingle();
      const row = data as { key: string; value: string } | null;
      const provider = row?.value?.replace(/"/g, "") ?? null;
      return { provider, is_active: !!provider };
    },
  });

  // ── KPI calcolati ────────────────────────────────────────────────────────
  const kpi = useMemo(() => {
    return {
      totale: riepilogo.length,
      inAttesa: riepilogo.filter(r => corrispondeStato(r, "aperte")).length,
      inScadenza: riepilogo.filter(r => corrispondeStato(r, "scadenza")).length,
      firmati: riepilogo.filter(r => r.status === "signed").length,
      scaduti: riepilogo.filter(r => statoArchivio(r) === "expired").length,
    };
  }, [riepilogo]);

  const indicatori = [
    ["aperte", "Da firmare", kpi.inAttesa],
    ["scadenza", "In scadenza entro 7 giorni", kpi.inScadenza],
    ["expired", "Scadute", kpi.scaduti],
    ["signed", "Firmate", kpi.firmati],
    ["refused", "Rifiutate", riepilogo.filter(r => r.status === "refused").length],
    ["cancelled", "Annullate", riepilogo.filter(r => r.status === "cancelled").length],
  ] as const;
  const selezionaIndicatore = (filtro: string) => {
    setActiveTab("richieste");
    setSearch("");
    setTipoDocFilter("tutti");
    setStatusFilter(statusFilter === filtro ? "tutti" : filtro);
  };
  const moduliPronti = scegliDocumento ? moduliPerFirma(sessioni, ricercaModulo) : [];
  const selezionato = richiediFirmaOpen.open ? sessioni.find(s => s.id === richiediFirmaOpen.documento_id) : undefined;
  const contatto = useQuery({
    queryKey: ["firma-contatto", companyId, user?.id, selezionato?.contact_id],
    enabled: !!companyId && !!selezionato?.contact_id,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    retry: 0,
    queryFn: async () => {
      const { data, error } = await supabase.from("marketing_contacts").select("first_name,last_name,email")
        .eq("company_id", companyId!).eq("id", selezionato!.contact_id!).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const ultimoInvio = storico.data?.filter(e => e.evento === "link_inviato").at(-1)?.created_at ?? dettaglio?.sent_at;

  const handleSelectTemplate = (template: DocumentoTemplate) => {
    navigate(`/azienda/firma-elettronica/nuovo-template?templateId=${template.id}`);
  };

  // Il PDF firmato (timbro su ogni pagina + certificato). Se manca lo costruisce il server.
  const [pdfFirmatoInCorso, setPdfFirmatoInCorso] = useState<string | null>(null);
  const scaricaPdfFirmato = async (richiestaId: string) => {
    setPdfFirmatoInCorso(richiestaId);
    try {
      await apriPdfFirmato(async () => {
        const { data, error } = await supabase.functions.invoke("fea-pdf-firmato", { body: { request_id: richiestaId } });
        if (error) throw new Error("Non riesco a preparare il PDF firmato. Riprova tra qualche istante.");
        if (typeof data?.url !== "string" || !data.url) throw new Error("Link alla copia firmata non disponibile. Riprova.");
        return data.url;
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Non riesco a preparare il PDF firmato. Riprova tra qualche istante."));
    } finally {
      setPdfFirmatoInCorso(null);
    }
  };

  const copyLink = async (firmaUrl: string) => {
    const link = firmaUrl.startsWith("http") ? firmaUrl : `${window.location.origin}${firmaUrl}`;
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard non disponibile");
      await navigator.clipboard.writeText(link);
      toast.success(t("Link firma copiato negli appunti"));
    } catch {
      toast.error(t("Non riesco a copiare il link. Aprilo e copialo dalla barra del browser."));
    }
  };

  const handleRefetchRequests = () => {
    setRequestsLoadingTimedOut(false);
    void refetchRequests();
    if (statusFilter !== "tutti" || tipoDocFilter !== "tutti") void richiesteTotali.refetch();
  };

  return (
    // Niente padding né larghezza massima propri: il margine lo dà <main>
    // (erano 48px per lato sul desktop) e la tabella dell'archivio usa la pagina.
    <div className="space-y-6 max-sm:space-y-3">
      {/* Mobile: solo il titolo. Le firme partono dal documento (preventivo,
          commessa), i template si creano al computer: qui su telefono si guarda
          l'archivio e si rimanda il link. */}
      <div className="testata-pagina rounded-2xl border border-slate-200 bg-gradient-to-br from-white via-white to-orange-50/50 px-3 py-2.5 sm:px-4 sm:py-3 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="min-w-0">
              <h1 className="text-xl font-bold leading-tight tracking-tight text-slate-950">{t("Firma Elettronica")}</h1>
              <p className="sr-only">
                {isMarketingContext
                  ? t("Preventivi e contratti firmati dal cliente, collegati a CRM e opportunità.")
                  : t("Contratti, DDT, collaudi e moduli operativi firmati, collegati a clienti e commesse.")}
              </p>
            </div>
          </div>
          {/* v8.6.67 — flex-wrap su mobile: prima i 3 elementi (badge + 2 button)
              finivano in una riga forzata e uscivano dal viewport iPhone (375px). */}
          <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
            {/* Solo l'avviso: «Email transazionale · resend» quando tutto va era
                un dettaglio tecnico in testata. */}
            {emailProvider?.is_active === false && (
              <Badge variant="outline" className="gap-1.5 border-yellow-200 bg-yellow-50 text-yellow-700">
                <AlertTriangle className="h-3 w-3" />
                {t("Email transazionale non configurata")}
              </Badge>
            )}
            <Button
              variant="outline"
              size="sm"
              className={BOTTONE_SECONDARIO}
              onClick={() => navigate(isMarketingContext ? '/azienda/marketing/preventivi' : '/azienda/ordini')}
            >
              <FileText />
              {isMarketingContext ? t("Apri preventivi") : t("Apri commesse")}
            </Button>
            <Button size="sm" className={BOTTONE_NUOVO} disabled={!puoRichiedere} onClick={() => { setRicercaModulo(""); setScegliDocumento(true); }}><Send className="h-3.5 w-3.5" />{t("Richiedi firma")}</Button>
          </div>
        </div>
      </div>

      {/* Qui c'era il riquadro «Flusso corretto»: titolo, due frasi e quattro
          passi per spiegare che la firma parte dal documento (130px prima dei
          numeri). La pagina resta l'archivio; le firme si mandano dal documento. */}

      <KpiMobili className="sm:hidden" voci={indicatori.map(([filtro, label, valore]) => ({
        label: t(label), valore: richiesteTotali.data ? String(valore) : "—", attivo: statusFilter === filtro, onClick: () => selezionaIndicatore(filtro),
      }))} />
      <div className="max-sm:hidden">
        <OperationalSummary compatto fascia label={t("Riepilogo firme")} title={t("Dal documento alla firma")} icon={FileStack}
          note={t("Conteggi sulle richieste recenti. Seleziona un indicatore per filtrare l’archivio.")}>
          {indicatori.map(([filtro, label, valore]) =>
            <OperationalSummaryMetric key={filtro} label={t(label)} value={richiesteTotali.data ? String(valore) : "—"}
              active={statusFilter === filtro} onClick={() => selezionaIndicatore(filtro)} />)}
        </OperationalSummary>
      </div>

      {emailProvider?.is_active === false && (
        <Alert className="border-yellow-500/40 bg-yellow-50/60 max-sm:py-2.5">
          <AlertTriangle className="h-4 w-4 text-yellow-600" />
          <AlertTitle className="max-sm:mb-0 max-sm:text-[13px]">{t("Email transazionale non configurata")}</AlertTitle>
          <AlertDescription className="text-sm max-sm:hidden">
            {t("Le richieste di firma necessitano dell'invio di email automatiche con OTP e link. Configura un provider (Resend, SendGrid o Elastic Email) in")}{" "}
            <a href="/azienda/impostazioni/dominio-email" className="underline font-medium">{t("Impostazioni → Dominio email")}</a>
            {" "}{t("per attivare l'invio.")}
          </AlertDescription>
        </Alert>
      )}

      <Tabs value={activeTab} onValueChange={setActiveTab}>
        {/* Mobile: archivio e moduli; i template si gestiscono al computer. */}
        <TabsList className="h-auto gap-1 rounded-2xl border border-slate-200 bg-white p-2 shadow-sm max-sm:grid max-sm:w-full max-sm:grid-cols-2 max-sm:rounded-xl max-sm:p-1">
          <TabsTrigger value="richieste" className="gap-1.5 data-[state=active]:bg-orange-50 data-[state=active]:text-orange-700">
            <Send className="h-3.5 w-3.5" /> {t("Archivio firme")}
            {kpi.totale > 0 && <Badge variant="secondary" className="ml-1 h-4 px-1.5 text-[10px]">{kpi.totale}</Badge>}
          </TabsTrigger>
          <TabsTrigger value="documenti" className="gap-1.5 data-[state=active]:bg-orange-50 data-[state=active]:text-orange-700">
            <FileText className="h-3.5 w-3.5" /> {t("Moduli custom")}
          </TabsTrigger>
          <TabsTrigger value="template" className="gap-1.5 data-[state=active]:bg-orange-50 data-[state=active]:text-orange-700 max-sm:hidden">
            <FileStack className="h-3.5 w-3.5" /> {t("Template moduli")}
          </TabsTrigger>
          <TabsTrigger value="firmatari" className="gap-1.5 data-[state=active]:bg-orange-50 data-[state=active]:text-orange-700">
            <IdCard className="h-3.5 w-3.5" /> {t("Firmatari")}
          </TabsTrigger>
        </TabsList>

        {/* ── Tab RICHIESTE FIRMA ─────────────────────────────────────────── */}
        <TabsContent value="richieste" className="mt-4 space-y-3 max-sm:mt-3 max-sm:space-y-2">
          <div className="flex items-center gap-2 sm:hidden">
          <CercaConFiltri
            className="min-w-0 flex-1"
            valore={search}
            onCambia={setSearch}
            filtriAttivi={[statusFilter !== "tutti", tipoDocFilter !== "tutti"].filter(Boolean).length}
            onApriFiltri={() => setFiltriMobileAperti(true)}
          />
            <span className="max-sm:hidden"><MenuColonneFirme {...colonneFirme} /></span>
          </div>
          {/* Filtri in riga sopra la tabella, senza riquadro attorno. */}
          <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-white p-2.5 shadow-sm max-sm:hidden">
            <div className={RICERCA_BARRA}>
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                aria-label={t("Cerca documento")}
                placeholder={t("Cerca per documento, cliente, email o token...")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="h-8 pl-8 text-xs"
              />
            </div>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger aria-label={t("Stato")} className={TENDINA_STATO_BARRA}>
                <SelectValue placeholder={t("Stato")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="tutti">{t("Tutti gli stati")}</SelectItem>
                <SelectItem value="aperte">{t("Da firmare")}</SelectItem>
                <SelectItem value="scadenza">{t("In scadenza entro 7 giorni")}</SelectItem>
                <SelectItem value="pending">{t("In attesa firma")}</SelectItem>
                <SelectItem value="otp_verified">{t("OTP verificato")}</SelectItem>
                <SelectItem value="signed">{t("Firmato")}</SelectItem>
                <SelectItem value="refused">{t("Rifiutato")}</SelectItem>
                <SelectItem value="expired">{t("Scaduto")}</SelectItem>
                <SelectItem value="cancelled">{t("Annullato")}</SelectItem>
              </SelectContent>
            </Select>
            <Select value={tipoDocFilter} onValueChange={setTipoDocFilter}>
              <SelectTrigger aria-label={t("Tipo documento")} className={TENDINA_STATO_BARRA}>
                <SelectValue placeholder={t("Tipo documento")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="tutti">{t("Tutti i tipi")}</SelectItem>
                {Object.entries(TIPO_DOC_LABEL).map(([value, label]) =>
                  <SelectItem key={value} value={value}>{t(label)}</SelectItem>)}
              </SelectContent>
            </Select>
            <span className="max-sm:hidden"><MenuColonneFirme {...colonneFirme} /></span>
          </div>

          {filtrato && <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span role="status">{!reqLoading && !showRequestsError && `${t("Risultati")} · ${filteredRequests.length}`}</span>
            <Button size="sm" variant="ghost" onClick={() => { setStatusFilter("tutti"); setTipoDocFilter("tutti"); setSearch(""); }}>{t("Azzera filtri")}</Button>
          </div>}
          {parziale && !showRequestsError && <div role="alert" className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            <AlertTriangle className="h-4 w-4" />{t("Dati incompleti")}
            <Button size="sm" className="ml-auto" variant="outline" disabled={reqFetching || richiesteTotali.isFetching} onClick={handleRefetchRequests}>{t("Riprova")}</Button>
          </div>}
          {archivioEsteso && <Button size="sm" variant="outline" disabled={reqFetching} onClick={handleRefetchRequests}><RefreshCw className="mr-2 h-4 w-4" />{t("Aggiorna")}</Button>}
          {!companyId && (
            <Alert className="border-blue-200 bg-blue-50/60">
              <AlertTriangle className="h-4 w-4 text-blue-600" />
              <AlertTitle>{t("Connessione azienda in aggiornamento")}</AlertTitle>
              <AlertDescription className="text-sm">
                {t("Sto recuperando il contesto aziendale. La pagina resta consultabile e si aggiorna appena i dati sono disponibili.")}
              </AlertDescription>
            </Alert>
          )}

          {showRequestsError ? (
            <Alert className="border-red-200 bg-red-50/70">
              <AlertTriangle className="h-4 w-4 text-red-600" />
              <AlertTitle>{t("Richieste firma non caricate")}</AlertTitle>
              <AlertDescription className="text-sm">
                {requestErrorMessage}
              </AlertDescription>
              <Button
                variant="outline"
                size="sm"
                className="mt-3 gap-2 bg-white"
                onClick={handleRefetchRequests}
                disabled={reqFetching && !requestsLoadingTimedOut}
              >
                {reqFetching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                {t("Riprova caricamento")}
              </Button>
            </Alert>
          ) : showRequestsLoader ? (
            <div className="flex items-center gap-2 text-slate-500 py-8">
              <Loader2 className="h-5 w-5 animate-spin" />
              {t("Caricamento richieste...")}
            </div>
          ) : !companyId || (parziale && !requests.length) ? null : filteredRequests.length === 0 ? (
            <Card>
              <CardContent className="p-8 text-center max-sm:p-5">
                <Send className="h-12 w-12 text-slate-300 mx-auto mb-3 max-sm:hidden" />
                <p className="text-slate-500 font-medium max-sm:text-sm">
                  {hasNextPage ? t("Altri risultati") : !filtrato ? t("Nessuna richiesta di firma ancora") : t("Nessuna richiesta corrisponde ai filtri")}
                </p>
                {!filtrato && !hasNextPage && (
                  <p className="text-slate-400 text-sm mt-1 max-sm:hidden">
                    {t("Invia un preventivo dalla sua scheda oppure richiedi una firma da un modulo custom.")}
                  </p>
                )}
              </CardContent>
            </Card>
          ) : (
            <ArchivioFirmeTable
              key={JSON.stringify([user?.id, companyId, statusFilter, tipoDocFilter, search])}
              visible={colonneFirme.visible}
              rows={filteredRequests}
              openDetail={setDettaglioId}
              status={r => STATUS_CFG[statoArchivio(r)] ?? STATUS_CFG.pending}
              documentType={r => TIPO_DOC_LABEL[r.tipo_documento] ?? r.tipo_documento}
              actions={r => {
                const stato = statoArchivio(r);
                return (stato === "signed" && r.source_kind === "fea"
                        ? <Button size="sm" variant="outline" disabled={pdfFirmatoInCorso === r.id || !azioniFirma.esito} onClick={() => void scaricaPdfFirmato(r.id)}>{t("Scarica PDF")}</Button>
                        : <Button size="sm" variant="outline" onClick={() => setDettaglioId(r.id)}>
                            {corrispondeStato(r, "aperte") && r.signer_email && r.firma_url ? t("Sollecita") : stato === "expired" && (r.sessione_id || r.documento_url) ? t("Prepara nuova richiesta") : t("Dettagli")}
                          </Button>
                );
              }}
            />
          )}
          {(hasNextPage || isFetchNextPageError) && !showRequestsError &&
            <div className="flex items-center justify-center gap-3">
              <Button variant="outline" disabled={reqFetching} onClick={() => { setArchivioEsteso(true); void fetchNextPage(); }}>
                {reqFetching ? t("Caricamento…") : isFetchNextPageError ? t("Riprova caricamento") : t("Mostra altre")}
              </Button>
            </div>}
        </TabsContent>

        {/* ── Tab DOCUMENTI COMPILATI ──────────────────────────────────────── */}
        <TabsContent value="documenti" className="mt-4 max-sm:mt-3">
          {erroreModuli ? <Button variant="outline" onClick={() => void ricaricaModuli()}>{t("Moduli")} · {t("Riprova caricamento")}</Button> : sessioniLoading ? (
            <div className="flex items-center gap-2 text-slate-500 py-8">
              <Loader2 className="h-5 w-5 animate-spin" />
              {t("Caricamento documenti...")}
            </div>
          ) : sessioni.length === 0 ? (
            <Card>
              <CardContent className="p-8 text-center max-sm:p-5">
                <FileText className="h-12 w-12 text-slate-300 mx-auto mb-3 max-sm:hidden" />
                <p className="text-slate-500 font-medium max-sm:text-sm">{t("Nessun documento ancora")}</p>
                <p className="text-slate-400 text-sm mt-1 max-sm:hidden">
                  {t("Crea un documento da un template per iniziare")}
                </p>
              </CardContent>
            </Card>
          ) : (
            <Card className="overflow-hidden rounded-xl border-slate-200"><Table aria-label={t("Moduli custom")} className="min-w-[850px] text-xs [&_th]:px-3 [&_td]:px-3 [&_td]:py-2 [&_td]:border-r [&_td]:border-slate-100">
              <TableHeader className="bg-slate-50"><TableRow><TableHead>{t("Documento")}</TableHead><TableHead>{t("Template")}</TableHead><TableHead>PDF</TableHead><TableHead>{t("Stato firma")}</TableHead><TableHead>{t("Creato il")}</TableHead><TableHead className="text-right">{t("Azioni")}</TableHead></TableRow></TableHeader>
              <TableBody>{sessioni.map(s => {
                const canRequestSign = s.stato !== "firmato" && puoRichiedere;
                const pdfMissing = !(s as unknown as {pdf_url?: string | null}).pdf_url;
                return <TableRow key={s.id}>
                  <TableCell className="max-w-[320px] truncate font-medium" title={s.nome}>{s.nome}</TableCell>
                  <TableCell className="max-w-[220px] truncate">{s.template?.nome || "—"}</TableCell>
                  <TableCell className={pdfMissing ? "text-amber-700" : "text-emerald-700"}>{pdfMissing ? t("Da generare") : t("Disponibile")}</TableCell>
                  <TableCell><FEABadge stato={s.stato === 'firmato' ? 'signed' : s.stato === 'in_firma' ? 'pending' : null} /></TableCell>
                  <TableCell className="whitespace-nowrap">{formatFirmaDate(s.created_at)}</TableCell>
                  <TableCell className="text-right">{canRequestSign && <Button size="sm" variant="outline" className="h-8 gap-1.5" aria-label={t("Richiedi firma")} onClick={() => setRichiediFirmaOpen({open:true,documento_id:s.id,titolo:s.nome,pdfMissing})}><Send className="h-3.5 w-3.5" />{t("Richiedi firma")}</Button>}</TableCell>
                </TableRow>;
              })}</TableBody>
            </Table></Card>
          )}
        </TabsContent>

        {/* ── Tab TEMPLATE ─────────────────────────────────────────────────── */}
        <TabsContent value="template" className="mt-4">
          {gestisceModelli && <Button className="mb-3" onClick={() => navigate('/azienda/firma-elettronica/nuovo-template')}><Plus className="mr-2 h-4 w-4" />{t("Nuovo modello")}</Button>}
          <DocumentiList canManage={gestisceModelli} onSelect={handleSelectTemplate} layout="table" />
        </TabsContent>

        {/* ── Tab FIRMATARI (firma avanzata) ──────────────────────────────── */}
        <TabsContent value="firmatari" className="mt-4">
          <FirmatariIdentificati />
        </TabsContent>
      </Tabs>

      <PannelloFiltri
        aperto={filtriMobileAperti}
        onAperto={setFiltriMobileAperti}
        attivi={[statusFilter !== "tutti", tipoDocFilter !== "tutti"].filter(Boolean).length}
        onAzzera={() => { setStatusFilter("tutti"); setTipoDocFilter("tutti"); }}
        risultati={filteredRequests.length}
      >
        <PilloleFiltro
          titolo={t("Stato")}
          valore={statusFilter}
          onScegli={setStatusFilter}
          scelte={[
            { value: "tutti", label: t("Tutti") },
            { value: "aperte", label: t("Da firmare") },
            { value: "scadenza", label: t("In scadenza") },
            { value: "pending", label: t("In attesa firma") },
            { value: "otp_verified", label: t("OTP verificato") },
            { value: "cancelled", label: t("Annullate") },
            { value: "signed", label: t("Firmati") },
            { value: "refused", label: t("Rifiutati") },
            { value: "expired", label: t("Scaduti") },
          ]}
        />
        <PilloleFiltro
          titolo={t("Documento")}
          valore={tipoDocFilter}
          onScegli={setTipoDocFilter}
          scelte={[
            { value: "tutti", label: t("Tutti") },
            ...Object.entries(TIPO_DOC_LABEL).map(([value, label]) => ({ value, label: t(label) })),
          ]}
        />
      </PannelloFiltri>

      <Dialog open={scegliDocumento} onOpenChange={setScegliDocumento}>
        <DialogContent className="max-h-[80dvh] min-w-0 overflow-y-auto [overflow-wrap:anywhere]">
          <DialogTitle>{t("Richiedi firma")}</DialogTitle>
          <DialogDescription>{t("Scegli il documento, poi verifica il firmatario prima dell’invio.")}</DialogDescription>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => navigate("/azienda/marketing/preventivi")}>{t("Scegli preventivo")}</Button>
            <Button variant="outline" onClick={() => navigate("/azienda/ordini")}>{t("Scegli commessa")}</Button>
          </div>
          <h3 className="text-sm font-semibold">{t("Moduli pronti per la firma")}</h3>
          <Input type="search" aria-label={t("Cerca documento")} placeholder={t("Cerca documento")} value={ricercaModulo} onChange={e => setRicercaModulo(e.target.value)} />
          {erroreModuli ? <Button variant="outline" onClick={() => void ricaricaModuli()}>{t("Riprova caricamento")}</Button> : sessioniLoading ? <p>{t("Caricamento moduli…")}</p> : !moduliPronti.length ? <p className="text-sm text-muted-foreground">{ricercaModulo.trim() ? t("Nessun risultato") : t("Nessun modulo pronto.")}</p> :
            moduliPronti.map(s =>
              <Button key={s.id} className="h-auto min-w-0 justify-start whitespace-normal text-left" variant="outline" onClick={() => { setScegliDocumento(false); setRichiediFirmaOpen({open:true, documento_id:s.id, titolo:s.nome, pdfMissing:false}); }}>{s.nome}</Button>)}
        </DialogContent>
      </Dialog>
      <Dialog open={!!dettaglio} onOpenChange={open => { if (!open) setDettaglioId(null); }}>
        {dettaglio && <DialogContent className="max-h-[80dvh] min-w-0 overflow-y-auto [overflow-wrap:anywhere]">
          <DialogTitle>{dettaglio.documento_label || t("Richiesta di firma")}</DialogTitle>
          <DialogDescription>{t(dettaglio.metodo_firma)} · {t(STATUS_CFG[statoArchivio(dettaglio)]?.label ?? "")}</DialogDescription>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt>{t("Firmatario")}</dt><dd>{dettaglio.signer_name || "—"}</dd>
            <dt>{t("Email")}</dt><dd className="break-all">{dettaglio.signer_email || "—"}</dd>
            <dt>{t("Creata il")}</dt><dd>{formatFirmaDate(dettaglio.created_at)}</dd>
            {ultimoInvio && <><dt>{t("Ultimo invio registrato")}</dt><dd>{formatFirmaDate(ultimoInvio, "dd MMM yyyy HH:mm")}</dd></>}
            <dt>{t("Scadenza")}</dt><dd>{formatFirmaDate(dettaglio.expires_at, "dd MMM yyyy HH:mm")}</dd>
            {dettaglio.signed_at && <><dt>{t("Firmata il")}</dt><dd>{formatFirmaDate(dettaglio.signed_at)}</dd></>}
          </dl>
          {dettaglio.gruppo_firma_id && <section className="rounded-lg border p-3 text-sm">
            <h3 className="font-semibold">{t("Firmatari")} · {gruppo.data ? gruppo.data.filter(r => r.status === "signed").length : "—"}/{dettaglio.firmatari_richiesti}</h3>
            {gruppo.isError ? <Button variant="ghost" onClick={() => void gruppo.refetch()}>{t("Riprova")}</Button> :
              gruppo.data?.map(r => <div key={r.id} className="mt-2 flex justify-between gap-2">
                <span>{r.ordine_firmatario}. {r.signer_name}</span>
                <span>{t(STATUS_CFG[["pending","otp_verified"].includes(r.status) && isFirmaExpired(r.expires_at, r.status) ? "expired" : r.status]?.label ?? r.status)}</span>
              </div>)}
          </section>}
          {dettaglio.source_kind === "fea" && <div className="text-sm"><h3 className="font-semibold">{t("Cronologia")}</h3>
            {storico.isLoading ? t("Caricamento…") : storico.isError ? t("Cronologia non disponibile.") : !storico.data?.length ? t("Nessun evento registrato.") : storico.data.map(e =>
              <p key={e.id}>{formatFirmaDate(e.created_at, "dd MMM yyyy HH:mm")} · {e.evento.replaceAll("_", " ")}</p>)}
          </div>}
          <div className="flex flex-wrap gap-2">
            {statoArchivio(dettaglio) === "signed" && dettaglio.source_kind === "fea" &&
              <Button disabled={pdfFirmatoInCorso === dettaglio.id} onClick={() => void scaricaPdfFirmato(dettaglio.id)}>{t("Scarica PDF")}</Button>}
            {corrispondeStato(dettaglio, "aperte") && dettaglio.firma_url && <>
              {dettaglio.signer_email && <Button asChild><a href={`mailto:${encodeURIComponent(dettaglio.signer_email)}?subject=${encodeURIComponent("Promemoria firma · " + dettaglio.documento_label)}&body=${encodeURIComponent("Buongiorno, ricordiamo che il documento " + dettaglio.documento_label + " è in attesa della sua firma. Può utilizzare il link ricevuto con l’invito.")}`}>{t("Prepara email di sollecito")}</a></Button>}
              <Button variant="outline" onClick={() => void copyLink(dettaglio.firma_url!)}>{t("Copia link firma")}</Button>
              <Button variant="outline" asChild><a href={dettaglio.firma_url} target="_blank" rel="noreferrer">{t("Apri link firma")}</a></Button>
            </>}
            {puoRichiedere && statoArchivio(dettaglio) === "expired" && dettaglio.sessione_id && sessioni.some(s => s.id === dettaglio.sessione_id && s.stato !== "firmato") &&
              <Button onClick={() => { const s = sessioni.find(s => s.id === dettaglio.sessione_id)!; setDettaglioId(null); setRichiediFirmaOpen({open:true, documento_id:s.id,titolo:s.nome,pdfMissing:!s.pdf_url}); }}>{t("Prepara nuova richiesta")}</Button>}
            {dettaglio.documento_url && <Button variant="outline" onClick={() => navigate(dettaglio.documento_url!)}>{statoArchivio(dettaglio) === "expired" ? t("Prepara nuova richiesta dal documento") : t("Apri documento")}</Button>}
          </div>
        </DialogContent>}
      </Dialog>
      {richiediFirmaOpen.open && contatto.isLoading && <Dialog open onOpenChange={() => setRichiediFirmaOpen(prev => ({ ...prev, open: false }))}>
        <DialogContent><DialogTitle>{t("Firmatario")}</DialogTitle><DialogDescription>{t("Caricamento…")}</DialogDescription></DialogContent>
      </Dialog>}
      <RichiediFirmaDialog
        key={richiediFirmaOpen.documento_id}
        open={richiediFirmaOpen.open && !contatto.isLoading}
        default_nome={[contatto.data?.first_name, contatto.data?.last_name].filter(Boolean).join(" ")}
        default_email={contatto.data?.email ?? ""}
        anteprima={selezionato?.pdf_url?.startsWith(import.meta.env.VITE_SUPABASE_URL + "/storage/v1/object/") ? selezionato.pdf_url : undefined}
        onOpenChange={(o) => setRichiediFirmaOpen((prev) => ({ ...prev, open: o }))}
        tipo_documento="sessione"
        documento_id={richiediFirmaOpen.documento_id}
        documento_titolo={richiediFirmaOpen.titolo}
        pdf_missing={richiediFirmaOpen.pdfMissing}
      />
    </div>
  );
}
