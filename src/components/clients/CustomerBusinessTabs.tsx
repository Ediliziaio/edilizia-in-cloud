import { usePermissions } from "@/hooks/usePermissions";
import { linkDallaScheda } from "@/lib/preventivi/linkPreventivo";
import { etichettaStatoDocumento, etichettaTipoDocumento } from "@/lib/fatturazione/etichetteDocumento";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ClipboardList, Ticket, ExternalLink,
  CalendarDays, CreditCard, FileSignature, Wrench, Plus,
  AlertTriangle, Mail, MessageSquare, Paperclip, Sparkles,
  PencilLine,
} from "lucide-react";
import { format } from "date-fns";
// KpiMini rimosso (2026-05-27): le KPI sono già nell'header CompanyCustomerDetail.
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { FascicoloCliente } from "@/components/clients/FascicoloCliente";
import { PreventiviCliente } from "@/components/clients/PreventiviCliente";
import { DocumentiCommesseCliente } from "@/components/clients/DocumentiCommesseCliente";
import { useDocumentiCommesseCliente } from "@/hooks/useDocumentiCommesseCliente";
import type { CommessaDelCliente } from "@/lib/clienti/documentiCommesseCliente";
import { EmailComposeDialog, type ComposeContext } from "@/pages/azienda/email/components/EmailComposeDialog";
import { StoricoEmailCliente } from "@/components/fatturazione/StoricoEmailDocumento";
import { euro } from "@/lib/clienti/schedaCliente";
import { sommaVisibile } from "@/lib/numberUtils";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

// ── Row types ────────────────────────────────────────────────────────────────

export interface OrderRow {
  id: string;
  order_code: string | null;
  description: string | null;
  total_amount: number | null;
  created_at: string;
  current_status_id: string | null;
  order_statuses: { name: string; color: string } | null;
}

export interface PreventivoRow {
  id: string;
  quote_number: string | null;
  title: string | null;
  total: number | null;
  status: string | null;
  created_at: string;
}

export interface TicketRow {
  id: string;
  title: string | null;
  status: string | null;
  priority: string | null;
  created_at: string;
}

export interface RapportinoRow {
  id: string;
  created_at: string;
  /** Schema reale (migration 20260809000001_interventi.sql): la colonna è
   *  `descrizione`, non `tipo_intervento`. Mantenere allineato. */
  descrizione: string;
  note: string | null;
}

export interface FatturaRow {
  id: string;
  tipo: string;
  numero: string | null;
  data_emissione: string | null;
  stato: string | null;
  totale_documento: number | null;
}

export interface AppuntamentoRow {
  id: string;
  title: string | null;
  /** Schema reale appointments: appointment_date (DATE) + appointment_time (TIME).
   *  2026-05-27: prima usavamo start_at/end_at che NON esistono nello schema reale
   *  → causa principale del soft-fail "Impossibile caricare gli appuntamenti". */
  appointment_date: string | null;
  appointment_time: string | null;
  appointment_end_time?: string | null;
  status: string | null;
  appointment_type?: string | null;
  order_id?: string | null;
}

/** Una rata con quanto resta da incassare (regola della scheda commessa). */
export interface RataRow {
  id: string;
  order_id: string;
  order_code: string | null;
  label: string | null;
  importo: number | null;
  /** Quanto resta da incassare; null se chi guarda non può vedere gli incassi. */
  residuo: number | null;
  scadenza: string | null;
  pagata: boolean;
  scaduta: boolean;
}

interface CustomerDocumentRow {
  id: string;
  document_type: "contract" | "identity" | "fiscal_code" | "other";
  file_name: string;
  file_path: string;
  file_type: string | null;
  file_size: number | null;
  created_at: string;
  thumb_path?: string | null;
  appalto_contratto_id?: string | null;
}

interface CustomerEmailConversationRow {
  id: string | null;
  thread_id: string | null;
  from_email: string | null;
  from_name: string | null;
  to_email: string | null;
  subject: string | null;
  received_at: string | null;
  ai_category: string | null;
  ai_priority: string | null;
  ai_summary: string | null;
  attachments: unknown;
  is_read: boolean | null;
  preview: string | null;
  status: string | null;
}


type CustomerDocumentsQueryClient = {
  from: (table: "customer_documents") => {
    select: (columns: string) => {
      eq: (column: "customer_id", value: string) => {
        order: (
          column: "created_at",
          options: { ascending: boolean },
        ) => Promise<{ data: CustomerDocumentRow[] | null; error: Error | null }>;
      };
    };
  };
};

// ── Props ────────────────────────────────────────────────────────────────────

interface CustomerBusinessTabsProps {
  customerId: string;
  companyId: string;
  customerFullName?: string;
  customerEmail?: string | null;
  orders: OrderRow[];
  preventivi: PreventivoRow[];
  /** Una parte dei preventivi non si è letta: si dice, invece di mostrare un elenco incompleto. */
  preventiviNonLetti?: boolean;
  tickets: TicketRow[];
  rapportini: RapportinoRow[];
  fatture: FatturaRow[];
  appuntamenti: AppuntamentoRow[];
  rate: RataRow[];
  anagraficaCollegata: { id: string; ragione_sociale: string | null } | null;
  /** @deprecated 2026-05-27: KPI rimossa, già nell'header. Resta per backcompat parent. */
  totalOrderValue?: number;
  /** @deprecated 2026-05-27: KPI rimossa, già nell'header. Resta per backcompat parent. */
  openTicketsCount?: number;
  /**
   * Tab da pre-selezionare quando il componente viene aperto da fuori
   * (es. dal pannello laterale destro del layout 3-col). Default "ordini".
   */
  defaultTab?: string;
  /** Callback per aprire il dialog "Nuovo appuntamento" dal parent.
   *  2026-05-27: invece di navigate /calendario, apre AppointmentDialog
   *  popup controllato da CompanyCustomerDetail. */
  onCreateAppointment?: () => void;
  /** Sulla scheda di un committente: niente documenti da persona. */
  perCommittente?: boolean;
  /** Per chi non ha il permesso sugli importi: fatture senza euro. */
  nascondiImporti?: boolean;
  dataWarnings?: {
    anagrafica?: string | null;
    fatture?: string | null;
    preventivi?: string | null;
    tickets?: string | null;
    rapportini?: string | null;
    appuntamenti?: string | null;
    rate?: string | null;
  };
}

// Helper: costruisce URL di creazione entità con cliente pre-selezionato
// via search params (le pagine target possono leggere `customer_id`).
function buildCreateUrl(base: string, customerId: string, customerName?: string): string {
  const u = new URL(base, window.location.origin);
  u.searchParams.set("customer_id", customerId);
  if (customerName) u.searchParams.set("customer_name", customerName);
  return `${u.pathname}${u.search}`;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function formatDate(dateStr: string | null | undefined): string {
  if (!dateStr) return "—";
  try {
    return format(new Date(dateStr), "dd MMM yyyy", { locale: dateFnsCampo() });
  } catch {
    return "—";
  }
}

function normalizeEmailForLookup(email: string | null | undefined): string | null {
  const value = (email ?? "").trim().toLowerCase();
  return value.includes("@") ? value : null;
}

function hasEmailAttachments(attachments: unknown): boolean {
  return Array.isArray(attachments) && attachments.length > 0;
}

function emailCategoryLabel(category: string | null): string | null {
  if (!category) return null;
  const labels: Record<string, string> = {
    lead: "Lead",
    lead_new: "Lead",
    lead_followup: "Follow-up",
    cliente_esistente: "Cliente",
    customer: "Cliente",
    fornitore: "Fornitore",
    supplier: "Fornitore",
    ddt: "Bolla",
    fattura: "Fattura",
    invoice: "Fattura",
    quote_request: "Preventivo",
    preventivo: "Preventivo",
    richiesta_preventivo: "Preventivo",
    support: "Supporto",
    assistenza: "Supporto",
    ticket: "Ticket",
  };
  return labels[category] ?? category.replace(/_/g, " ");
}

async function fetchCustomerEmailConversations(
  companyId: string,
  normalizedEmail: string,
): Promise<CustomerEmailConversationRow[]> {
  const selectColumns = [
    "id",
    "thread_id",
    "from_email",
    "from_name",
    "to_email",
    "subject",
    "received_at",
    "ai_category",
    "ai_priority",
    "ai_summary",
    "attachments",
    "is_read",
    "preview",
    "status",
  ].join(", ");

  // La view v_my_email_inbox è già filtrata su auth.uid(): qui aggiungiamo solo
  // il match operativo sul cliente, senza esporre caselle di altri utenti.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const client = supabase as any;
  const baseQuery = () =>
    client
      .from("v_my_email_inbox")
      .select(selectColumns)
      .eq("company_id", companyId)
      .order("received_at", { ascending: false })
      .limit(25);

  const [fromResult, toResult] = await Promise.all([
    baseQuery().ilike("from_email", normalizedEmail),
    baseQuery().ilike("to_email", normalizedEmail),
  ]);

  if (fromResult.error) throw fromResult.error;
  if (toResult.error) throw toResult.error;

  const byThread = new Map<string, CustomerEmailConversationRow>();
  const rows = [
    ...((fromResult.data ?? []) as CustomerEmailConversationRow[]),
    ...((toResult.data ?? []) as CustomerEmailConversationRow[]),
  ];

  for (const row of rows) {
    const key = row.thread_id || row.id;
    if (!key) continue;
    const current = byThread.get(key);
    const currentTime = current?.received_at ? new Date(current.received_at).getTime() : 0;
    const rowTime = row.received_at ? new Date(row.received_at).getTime() : 0;
    if (!current || rowTime >= currentTime) byThread.set(key, row);
  }

  return Array.from(byThread.values())
    .sort((a, b) => {
      const aTime = a.received_at ? new Date(a.received_at).getTime() : 0;
      const bTime = b.received_at ? new Date(b.received_at).getTime() : 0;
      return bTime - aTime;
    })
    .slice(0, 25);
}

function EmptyState({
  icon: Icon,
  label,
  actionLabel,
  actionHref,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  actionLabel?: string;
  actionHref?: string;
}) {
  const t = useT();
  const navigate = useNavigate();
  return (
    <div className="flex flex-col items-center justify-center py-10 text-center">
      <Icon className="h-10 w-10 text-muted-foreground/30 mb-3" />
      <p className="text-sm font-medium text-muted-foreground">{t("Nessun {label} trovato", { label: String(label ?? "") })}</p>
      <p className="text-xs text-muted-foreground mt-1 mb-3">
        {actionHref ? t("Crealo ora e verrà collegato a questo cliente.") : t("Apparirà qui quando sarà disponibile.")}
      </p>
      {actionHref && (
        <Button variant="outline" size="sm" onClick={() => navigate(actionHref)}>
          <Plus className="h-3.5 w-3.5 mr-1.5" />
          {actionLabel ?? t("Crea {label}", { label: String(label ?? "") })}
        </Button>
      )}
    </div>
  );
}

// ── Tab content components ────────────────────────────────────────────────────

function OrdiniTab({ orders, customerId, customerFullName }: { orders: OrderRow[]; customerId: string; customerFullName?: string }) {
  const t = useT();
  const navigate = useNavigate();
  if (orders.length === 0) {
    return (
      <EmptyState
        icon={ClipboardList}
        label={t("ordine")}
        actionLabel={t("Crea ordine")}
        actionHref={buildCreateUrl("/azienda/ordini/nuovo", customerId, customerFullName)}
      />
    );
  }
  return (
    <div className="space-y-1">
      {orders.map((order) => {
        const status = order.order_statuses;
        return (
          <button
            type="button"
            key={order.id}
            className="w-full text-left p-2.5 rounded-md hover:bg-muted/50 transition-colors group"
            onClick={() => navigate(`/azienda/ordini/${order.id}`)}
          >
            {/* Due righe: il codice intero e l'importo sopra, cosa e stato sotto
                (su una riga sola il codice si tagliava a «DEMO-202…»). */}
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-sm font-medium break-all">{order.order_code || "—"}</p>
              {order.total_amount != null && (
                <span className="text-sm font-medium tabular-nums whitespace-nowrap">
                  {euro(order.total_amount, true)}
                </span>
              )}
            </div>
            {order.description && <p className="text-xs text-muted-foreground line-clamp-1">{order.description}</p>}
            <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
              {status && (
                <Badge variant="outline" className="text-xs gap-1 font-normal">
                  <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: status.color }} />
                  {status.name}
                </Badge>
              )}
              <span>{t("dal {created_at}", { created_at: formatDate(order.created_at) })}</span>
              <ExternalLink className="ml-auto h-3.5 w-3.5 opacity-0 group-hover:opacity-100 transition-opacity" />
            </div>
          </button>
        );
      })}
    </div>
  );
}

function PreventiviTab({ items, customerId, customerFullName }: { items: PreventivoRow[]; customerId: string; customerFullName?: string }) {
  const t = useT();
  const permessi = usePermissions();
  const puoModificare = permessi.canEditPreventivi && !permessi.solaLettura;
  const navigate = useNavigate();
  if (items.length === 0) {
    return (
      <EmptyState
        icon={FileSignature}
        label={t("preventivo")}
        actionLabel={t("Crea preventivo")}
        actionHref={buildCreateUrl("/azienda/marketing/preventivi/nuovo", customerId, customerFullName)}
      />
    );
  }
  return (
    <div className="space-y-1">
      {items.map((item) => (
        <div
          key={item.id}
          className="flex items-center justify-between gap-2 p-2.5 rounded-md hover:bg-muted/50 cursor-pointer transition-colors group"
          onClick={() => navigate(linkDallaScheda(item, puoModificare))}
        >
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium truncate">{item.quote_number || item.title || "—"}</p>
            <p className="text-xs text-muted-foreground">{formatDate(item.created_at)}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {item.status && <Badge variant="outline" className="text-xs">{item.status}</Badge>}
            {item.total != null && (
              <span className="text-sm font-medium whitespace-nowrap">
                {euro(item.total, true)}
              </span>
            )}
            <ExternalLink className="h-3.5 w-3.5 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
          </div>
        </div>
      ))}
    </div>
  );
}

function AssistenzaTab({ tickets, customerId, customerFullName }: { tickets: TicketRow[]; customerId: string; customerFullName?: string }) {
  const t = useT();
  const navigate = useNavigate();
  if (tickets.length === 0) {
    return (
      <EmptyState
        icon={Ticket}
        label={t("ticket")}
        actionLabel={t("Apri ticket")}
        actionHref={buildCreateUrl("/azienda/assistenza/nuovo", customerId, customerFullName)}
      />
    );
  }
  return (
    <div className="space-y-1">
      {tickets.map((ticket) => (
        <div
          key={ticket.id}
          className="flex items-center justify-between gap-2 p-2.5 rounded-md hover:bg-muted/50 cursor-pointer transition-colors group"
          onClick={() => navigate(`/azienda/assistenza/${ticket.id}`)}
        >
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium truncate">{ticket.title || "—"}</p>
            <p className="text-xs text-muted-foreground">{formatDate(ticket.created_at)}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {ticket.status && <Badge variant="outline" className="text-xs">{ticket.status}</Badge>}
            {ticket.priority && <Badge variant="secondary" className="text-xs">{ticket.priority}</Badge>}
            <ExternalLink className="h-3.5 w-3.5 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
          </div>
        </div>
      ))}
    </div>
  );
}

function InterventiTab({ items }: { items: RapportinoRow[] }) {
  const t = useT();
  const navigate = useNavigate();
  if (items.length === 0) return <EmptyState icon={Wrench} label={t("intervento")} />;
  return (
    <div className="space-y-1">
      {items.map((item) => (
        <div
          key={item.id}
          className="flex items-center justify-between gap-2 p-2.5 rounded-md hover:bg-muted/50 cursor-pointer transition-colors group"
          onClick={() => navigate(`/azienda/assistenza/${item.id}`)}
        >
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium truncate">{item.descrizione || t("Intervento")}</p>
            <p className="text-xs text-muted-foreground">{formatDate(item.created_at)}</p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {item.note && (
              <span className="text-xs text-muted-foreground truncate max-w-[120px]">{item.note}</span>
            )}
            <ExternalLink className="h-3.5 w-3.5 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
          </div>
        </div>
      ))}
    </div>
  );
}

function DocumentiTab({
  fatture,
  customerDocuments,
  commesse,
  anagraficaCollegata,
  customerId,
  companyId,
  perCommittente = false,
  nascondiImporti = false,
}: {
  fatture: FatturaRow[];
  customerDocuments: CustomerDocumentRow[];
  commesse: CommessaDelCliente[];
  anagraficaCollegata: { id: string; ragione_sociale: string | null } | null;
  customerId: string;
  companyId: string;
  perCommittente?: boolean;
  nascondiImporti?: boolean;
}) {
  const t = useT();
  const navigate = useNavigate();
  return (
    <div className="space-y-4">
      {/* Prima le fatture, che si cercano di più; poi i documenti personali e
          quelli delle commesse. */}
      {fatture.length === 0 ? (
        <div className="rounded-lg border border-dashed p-3 text-center">
          <p className="text-sm font-medium text-muted-foreground">{t("Nessuna fattura")}</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {anagraficaCollegata ? `${t("Anagrafica fiscale: {nome}.", { nome: anagraficaCollegata.ragione_sociale ?? "" })} ` : ""}{t("Fatture e note di credito compaiono qui quando ci sono.")}
          </p>
        </div>
      ) : (
        <div className="rounded-lg border p-1">
          <p className="px-2 pt-1.5 pb-1 text-sm font-semibold">{t("Fatture e note di credito")}</p>
          {fatture.map((f) => (
            <button
              type="button"
              key={f.id}
              className="w-full text-left p-2 rounded-md hover:bg-muted/50 transition-colors group"
              onClick={() => navigate(`/azienda/documenti/${f.id}`)}
            >
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-sm font-medium break-all">{f.numero || "—"}</p>
                {f.totale_documento != null && !nascondiImporti && (
                  <span className="text-sm font-medium tabular-nums whitespace-nowrap">
                    {euro(f.totale_documento, true)}
                  </span>
                )}
              </div>
              <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground">
                <span>{etichettaTipoDocumento(f.tipo)} · {formatDate(f.data_emissione)}</span>
                {f.stato && <Badge variant="outline" className="text-[10px] font-normal">{etichettaStatoDocumento(f.stato)}</Badge>}
                <ExternalLink className="ml-auto h-3.5 w-3.5 opacity-0 group-hover:opacity-100 transition-opacity" />
              </div>
            </button>
          ))}
        </div>
      )}

      <FascicoloCliente customerId={customerId} companyId={companyId} documenti={perCommittente ? customerDocuments.filter((d) => !d.appalto_contratto_id) : customerDocuments} perCommittente={perCommittente} />

      <DocumentiCommesseCliente customerId={customerId} commesse={commesse} perCommittente={perCommittente} />
    </div>
  );
}

function AppuntamentiTab({
  items,
  onCreateClick,
  perCommittente = false,
}: {
  items: AppuntamentoRow[];
  customerId: string;
  customerFullName?: string;
  /** 2026-05-27: invece di navigate /calendario, apre AppointmentDialog popup
   *  controllato dalla pagina parent (CompanyCustomerDetail). */
  onCreateClick?: () => void;
  perCommittente?: boolean;
}) {
  const t = useT();
  const navigate = useNavigate();
  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-10 text-center">
        <CalendarDays className="h-10 w-10 text-muted-foreground/30 mb-3" />
        <p className="text-sm font-medium text-muted-foreground">{t("Nessun appuntamento trovato")}</p>
        <p className="text-xs text-muted-foreground mt-1 mb-3">
          {perCommittente ? t("Crealo ora e verrà collegato a questo committente.") : t("Crealo ora e verrà collegato a questo cliente.")}
        </p>
        {onCreateClick && (
          <Button variant="outline" size="sm" onClick={onCreateClick}>
            <Plus className="h-3.5 w-3.5 mr-1.5" />
            {t("Nuovo appuntamento")}
          </Button>
        )}
      </div>
    );
  }
  return (
    <div className="space-y-1">
      {items.map((item) => {
        const dateLabel = item.appointment_date
          ? format(new Date(item.appointment_date), "dd MMM yyyy", { locale: dateFnsCampo() })
          : "—";
        const timeLabel = item.appointment_time ? ` · ${item.appointment_time.substring(0, 5)}` : "";
        return (
          <div
            key={item.id}
            className="flex items-center justify-between gap-2 p-2.5 rounded-md hover:bg-muted/50 cursor-pointer transition-colors group"
            onClick={() => navigate(`/azienda/calendario`)}
          >
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium truncate">{item.title || t("Appuntamento")}</p>
              <p className="text-xs text-muted-foreground">{dateLabel}{timeLabel}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {item.appointment_type && (
                <Badge variant="secondary" className="text-[10px]">{item.appointment_type.replace(/_/g, " ")}</Badge>
              )}
              {item.status && <Badge variant="outline" className="text-xs">{item.status}</Badge>}
              <ExternalLink className="h-3.5 w-3.5 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function RateTab({ rate }: { rate: RataRow[] }) {
  const t = useT();
  if (rate.length === 0) return <EmptyState icon={CreditCard} label={t("rata")} />;
  // Per commessa, nell'ordine del piano: prima quelle con qualcosa di scaduto.
  const perCommessa = new Map<string, RataRow[]>();
  for (const r of rate) perCommessa.set(r.order_id, [...(perCommessa.get(r.order_id) ?? []), r]);
  const gruppi = [...perCommessa.values()].sort((a, b) => Number(b.some((r) => r.scaduta)) - Number(a.some((r) => r.scaduta)));
  return (
    <div className="space-y-3">
      {gruppi.map((righe) => {
        const daIncassare = sommaVisibile(righe.map((r) => r.residuo));
        const scaduto = sommaVisibile(righe.filter((r) => r.scaduta).map((r) => r.residuo)) ?? 0;
        return (
          <div key={righe[0].order_id} className="rounded-lg border p-1">
            <div className="flex items-baseline justify-between gap-2 px-2 pt-1.5 pb-1">
              <p className="text-sm font-semibold break-all">{righe[0].order_code ?? t("Commessa")}</p>
              {righe.some((r) => r.residuo != null) && (
                <span className={cn("text-xs tabular-nums whitespace-nowrap", scaduto > 0 ? "text-red-700 font-medium" : "text-muted-foreground")}>
                  {daIncassare === null ? "—" : daIncassare === 0 ? t("Tutto incassato") : scaduto > 0 ? t("{scaduto} scaduti", { scaduto: euro(scaduto, true) }) : t("{daIncassare} da incassare", { daIncassare: euro(daIncassare, true) })}
                </span>
              )}
            </div>
            {righe.map((r) => (
              <div key={r.id} className={cn("flex items-center justify-between gap-2 rounded-md px-2 py-1.5", r.scaduta && "bg-red-50 dark:bg-red-950/20")}>
                <div className="min-w-0">
                  <p className="text-sm truncate">{r.label || t("Rata")}</p>
                  <p className={cn("text-xs", r.scaduta ? "text-red-700 dark:text-red-400" : "text-muted-foreground")}>
                    {r.pagata ? t("Incassata") : r.scaduta ? t("Scaduta il {scadenza}", { scadenza: formatDate(r.scadenza) }) : r.scadenza ? t("Entro il {scadenza}", { scadenza: formatDate(r.scadenza) }) : t("Senza data")}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  {r.importo != null && <p className="text-sm font-medium tabular-nums">{euro(r.importo, true)}</p>}
                  {!r.pagata && r.residuo != null && r.importo != null && r.residuo > 0 && Math.abs(r.residuo - r.importo) > 0.005 && (
                    <p className="text-[11px] text-muted-foreground tabular-nums">{t("restano {residuo}", { residuo: euro(r.residuo, true) })}</p>
                  )}
                  {/* Rate che non coprono il totale con IVA: il server mette la differenza sul saldo. */}
                  {!r.pagata && r.residuo != null && r.importo != null && r.residuo - r.importo > 0.005 && (
                    <p className="text-[11px] text-muted-foreground tabular-nums">{t("comprende {importo} non divisi in rate", { importo: euro(r.residuo - r.importo, true) })}</p>
                  )}
                </div>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function EmailConversationsTab({
  conversations,
  customerEmail,
  companyId,
  isLoading,
  error,
}: {
  conversations: CustomerEmailConversationRow[];
  customerEmail: string | null;
  companyId: string;
  isLoading: boolean;
  error: unknown;
}) {
  const t = useT();
  const navigate = useNavigate();
  // 2026-05-26 (request utente "potere inviare email anche da qui"):
  // dialog di compose locale, apre con destinatario pre-popolato. Niente
  // più redirect forzato a /azienda/email per scrivere.
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeContext, setComposeContext] = useState<ComposeContext>({ mode: "new" });
  const openNewEmail = () => {
    setComposeContext({
      mode: "new",
      initialTo: customerEmail ? [customerEmail] : undefined,
      storicoScheda: true,
    });
    setComposeOpen(true);
  };
  const emailHref = customerEmail
    ? `/azienda/email?customer_email=${encodeURIComponent(customerEmail)}`
    : "/azienda/email";

  if (!customerEmail) {
    return (
      <div className="flex flex-col items-center justify-center py-10 text-center">
        <Mail className="h-10 w-10 text-muted-foreground/30 mb-3" />
        <p className="text-sm font-medium text-muted-foreground">{t("Nessuna email cliente disponibile")}</p>
        <p className="text-xs text-muted-foreground mt-1">
          {t("Quando l'anagrafica avrà un indirizzo email reale, qui vedrai le conversazioni collegate.")}
        </p>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="space-y-2">
        {[0, 1, 2].map((index) => (
          <div key={index} className="h-16 animate-pulse rounded-lg bg-muted" />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
        <div className="flex items-start gap-2">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">{t("Conversazioni email non caricate")}</p>
            <p className="mt-1 text-xs">{t("Puoi comunque aprire il client email e cercare manualmente {customerEmail}.", { customerEmail: String(customerEmail ?? "") })}</p>
            <Button variant="outline" size="sm" className="mt-2 bg-white" onClick={() => navigate(emailHref)}>
              {t("Apri client email")}
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (conversations.length === 0) {
    return (
      <>
        {/* Le fatture partono dal canale transazionale e non compaiono nella casella:
            lo storico dei documenti spediti si vede comunque (30/11/2026). */}
        <StoricoEmailCliente email={customerEmail} />
        <div className="flex flex-col items-center justify-center py-10 text-center">
          <MessageSquare className="h-10 w-10 text-muted-foreground/30 mb-3" />
          <p className="text-sm font-medium text-muted-foreground">{t("Nessuna conversazione email trovata")}</p>
          <p className="text-xs text-muted-foreground mt-1 mb-3">{t("Ho cercato nelle tue caselle personali collegate usando {customerEmail}.", { customerEmail: String(customerEmail ?? "") })}</p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <Button size="sm" className="gap-1.5" onClick={openNewEmail}>
              <PencilLine className="h-3.5 w-3.5" />
              {t("Scrivi prima email")}
            </Button>
            <Button variant="outline" size="sm" onClick={() => navigate(emailHref)}>
              {t("Cerca nel client")}
            </Button>
          </div>
        </div>
        <EmailComposeDialog
          open={composeOpen}
          onOpenChange={setComposeOpen}
          context={composeContext}
          companyIdOverride={companyId}
        />
      </>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2 rounded-lg border border-blue-100 bg-blue-50/60 p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
          <div>
            <p className="text-sm font-semibold text-blue-950">{t("Conversazioni collegate al cliente")}</p>
            <p className="text-xs text-blue-900/70">{t("Vista personale: email inviate o ricevute da {customerEmail}, con categoria AI e allegati.", { customerEmail: String(customerEmail ?? "") })}</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <Button size="sm" className="gap-1.5" onClick={openNewEmail}>
            <PencilLine className="h-3.5 w-3.5" />
            {t("Scrivi")}
          </Button>
          <Button variant="outline" size="sm" className="bg-white" onClick={() => navigate(emailHref)}>
            {t("Apri inbox")}
          </Button>
        </div>
      </div>

      <StoricoEmailCliente email={customerEmail} />

      <div className="space-y-1">
        {conversations.map((message) => {
          const threadId = message.thread_id || message.id;
          const category = emailCategoryLabel(message.ai_category);
          const highPriority = message.ai_priority === "alta" || message.ai_priority === "high";
          const sender = message.from_name || message.from_email || "Sconosciuto";
          const targetHref = threadId
            ? `/azienda/email?thread_id=${encodeURIComponent(threadId)}&customer_email=${encodeURIComponent(customerEmail)}`
            : emailHref;

          return (
            <button
              key={threadId ?? `${message.from_email}-${message.received_at}`}
              type="button"
              className="group flex w-full items-start justify-between gap-3 rounded-md border border-transparent p-2.5 text-left transition-colors hover:border-blue-100 hover:bg-blue-50/50"
              onClick={() => navigate(targetHref)}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  {!message.is_read && <span className="h-2 w-2 shrink-0 rounded-full bg-blue-500" />}
                  <p className="truncate text-sm font-medium">{sender}</p>
                  {category && (
                    <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
                      {category}
                    </Badge>
                  )}
                  {highPriority && (
                    <Badge variant="outline" className="h-5 border-allerta-200 bg-allerta-50 px-1.5 text-[10px] text-allerta-700">
                      {t("Priorità")}
                    </Badge>
                  )}
                </div>
                <p className="mt-0.5 truncate text-sm text-foreground">{message.subject || t("(senza oggetto)")}</p>
                <p className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                  {message.ai_summary || message.preview || t("Nessuna anteprima disponibile")}
                </p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1 text-xs text-muted-foreground">
                <span>{formatDate(message.received_at)}</span>
                <div className="flex items-center gap-1">
                  {hasEmailAttachments(message.attachments) && <Paperclip className="h-3.5 w-3.5" />}
                  <ExternalLink className="h-3.5 w-3.5 opacity-0 transition-opacity group-hover:opacity-100" />
                </div>
              </div>
            </button>
          );
        })}
      </div>

      <EmailComposeDialog
        open={composeOpen}
        onOpenChange={setComposeOpen}
        context={composeContext}
        companyIdOverride={companyId}
      />
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

export function CustomerBusinessTabs({
  customerId,
  companyId,
  customerFullName,
  customerEmail,
  orders,
  preventivi,
  preventiviNonLetti = false,
  tickets,
  rapportini,
  fatture,
  appuntamenti,
  rate,
  anagraficaCollegata,
  defaultTab,
  onCreateAppointment,
  dataWarnings,
  perCommittente = false,
  nascondiImporti = false,
}: CustomerBusinessTabsProps) {
  const t = useT();
  useAuth();
  const navigate = useNavigate();
  const normalizedCustomerEmail = normalizeEmailForLookup(customerEmail);
  const { data: customerDocuments = [] } = useQuery({
    queryKey: ["customer-documents", customerId],
    queryFn: async () => {
      const customerDocumentsClient = supabase as unknown as CustomerDocumentsQueryClient;
      const { data, error } = await customerDocumentsClient
        .from("customer_documents")
        .select("id, document_type, file_name, file_path, file_type, file_size, created_at, thumb_path, appalto_contratto_id")
        .eq("customer_id", customerId)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as CustomerDocumentRow[];
    },
    enabled: !!customerId,
  });
  // File delle commesse del cliente: stessa query della sezione nella tab
  // Documenti (React Query la fa una volta sola), qui serve per il conteggio.
  const commesse = useMemo<CommessaDelCliente[]>(
    () => orders.map((o) => ({
      id: o.id,
      order_code: o.order_code,
      description: o.description,
      fase: o.order_statuses,
    })),
    [orders],
  );
  const { data: documentiCommesse = [] } = useDocumentiCommesseCliente(customerId, commesse.map((c) => c.id));
  const {
    data: emailConversations = [],
    isLoading: isLoadingEmailConversations,
    error: emailConversationsError,
  } = useQuery({
    queryKey: ["customer-email-conversations", customerId, companyId, normalizedCustomerEmail],
    queryFn: () => fetchCustomerEmailConversations(companyId, normalizedCustomerEmail!),
    enabled: !!companyId && !!normalizedCustomerEmail,
    staleTime: 60 * 1000,
  });

  // Quick actions bar
  const quickActions: Array<{ label: string; href: string; icon: React.ComponentType<{ className?: string }> }> = [
    { label: t("Ordine"),      href: buildCreateUrl("/azienda/ordini/nuovo", customerId, customerFullName),       icon: ClipboardList },
    { label: t("Preventivo"),  href: buildCreateUrl("/azienda/marketing/preventivi/nuovo", customerId, customerFullName), icon: FileSignature },
    { label: t("Appuntamento"), href: buildCreateUrl("/azienda/calendario", customerId, customerFullName),         icon: CalendarDays },
    { label: t("Ticket"),      href: buildCreateUrl("/azienda/assistenza/nuovo", customerId, customerFullName),    icon: Ticket },
  ];

  // 2026-05-27 (richiesta utente "coerente con pagina contatti"):
  // 1. KPI cards rimosse — già nell'header CompanyCustomerDetail (stile marketing).
  // 2. Pannello "Crea per questo cliente" rimosso — spostato nel dropdown "..."
  //    del header (stile marketing che usa DropdownMenu invece di pulsantiera
  //    inline). Risultato: tabs partono subito senza chrome ridondante.
  void quickActions; // mantenuto per future estensioni; non più renderizzato qui.

  // 2026-05-27 (fix utente — bug pannello laterale destro):
  //   - quando il componente è renderizzato DENTRO il pannello laterale 340px
  //     (defaultTab forzato dall'icon strip), la TabsList con 8 tab si
  //     sovrappone orizzontalmente (label tagliate, "OrdiniPreventiviAssistenza...")
  //   - inoltre l'alert "X collegamenti non caricati" appariva DUPLICATO
  //     in ogni pannello aperto, mentre la vista mobile lo mostrava già
  //   ORA: quando defaultTab è forzato → niente TabsList, niente alert
  //   warnings, mostro solo il contenuto del singolo tab attivo (titolo
  //   con count è già nel header del pannello laterale).
  const isCompactPanel = !!defaultTab;
  return (
    <Tabs
      defaultValue={defaultTab ?? "ordini"}
      key={defaultTab ?? "ordini"}
      className={isCompactPanel ? "max-w-full overflow-hidden" : ""}
    >
      {/* Alert warnings: solo in vista full (mobile o standalone) */}
      {!isCompactPanel && dataWarnings && Object.values(dataWarnings).some(Boolean) && (
        <details className="mb-3 group">
          <summary className="cursor-pointer list-none flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800 hover:bg-amber-100 transition-colors">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span className="font-medium">
              {Object.values(dataWarnings).filter(Boolean).length === 1
                ? t("1 collegamento non caricato")
                : t("{n} collegamenti non caricati", { n: Object.values(dataWarnings).filter(Boolean).length })}
            </span>
            <span className="ml-auto text-[10px] text-amber-700 group-open:hidden">{t("Mostra dettagli")}</span>
            <span className="ml-auto text-[10px] text-amber-700 hidden group-open:inline">{t("Nascondi")}</span>
          </summary>
          <div className="mt-1.5 space-y-0.5 rounded-md border border-amber-100 bg-amber-50/50 px-3 py-2 text-[11px] text-amber-900">
            {Object.entries(dataWarnings)
              .filter(([, message]) => Boolean(message))
              .map(([key, message]) => (
                <p key={key}>· {message}</p>
              ))}
          </div>
        </details>
      )}

      {/* TabsList: solo in vista full (mobile / standalone). Nel pannello
          laterale 340px viene mostrato solo il contenuto della tab attiva. */}
      {!isCompactPanel && (
        // Mobile: riga unica scrollabile (prima grid-cols-2 = 4 righe di tab
        // che mangiavano mezza schermata); da sm in su torna a griglia.
        <TabsList className="flex w-full gap-1 overflow-x-auto scrollbar-hide sm:grid sm:grid-cols-4 lg:grid-cols-8 h-auto mb-2 justify-start">
          <TabsTrigger value="ordini" className="shrink-0 text-xs px-2 py-2 sm:px-1">{t("Ordini ({n})", { n: orders.length })}</TabsTrigger>
          <TabsTrigger value="preventivi" className="shrink-0 text-xs px-2 py-2 sm:px-1">{t("Preventivi ({n})", { n: preventivi.length })}</TabsTrigger>
          <TabsTrigger value="assistenza" className="shrink-0 text-xs px-2 py-2 sm:px-1">{t("Assistenza ({n})", { n: tickets.length })}</TabsTrigger>
          <TabsTrigger value="interventi" className="shrink-0 text-xs px-2 py-2 sm:px-1">{t("Interventi ({n})", { n: rapportini.length })}</TabsTrigger>
          <TabsTrigger value="documenti" className="shrink-0 text-xs px-2 py-2 sm:px-1">{t("Documenti ({n})", { n: fatture.length + customerDocuments.length + documentiCommesse.length })}</TabsTrigger>
          <TabsTrigger value="email" className="shrink-0 text-xs px-2 py-2 sm:px-1">{t("Email ({n})", { n: emailConversations.length })}</TabsTrigger>
          <TabsTrigger value="appuntamenti" className="shrink-0 text-xs px-2 py-2 sm:px-1">{t("Appuntamenti ({n})", { n: appuntamenti.length })}</TabsTrigger>
          <TabsTrigger value="rate" className="shrink-0 text-xs px-2 py-2 sm:px-1">{t("Rate ({n})", { n: rate.length })}</TabsTrigger>
        </TabsList>
      )}

      <TabsContent value="ordini">
        <OrdiniTab orders={orders} customerId={customerId} customerFullName={customerFullName} />
      </TabsContent>
      <TabsContent value="preventivi">
        {/* Cliente privato: lo stesso riquadro del committente, con le azioni (14/11/2026). */}
        {!perCommittente && companyId
          ? <PreventiviCliente customerId={customerId} companyId={companyId} elenco={preventivi} nonLetti={preventiviNonLetti} />
          : <PreventiviTab items={preventivi} customerId={customerId} customerFullName={customerFullName} />}
      </TabsContent>
      <TabsContent value="assistenza">
        <AssistenzaTab tickets={tickets} customerId={customerId} customerFullName={customerFullName} />
      </TabsContent>
      <TabsContent value="interventi">
        <InterventiTab items={rapportini} />
      </TabsContent>
      <TabsContent value="documenti">
        <DocumentiTab
          fatture={fatture}
          customerDocuments={customerDocuments}
          commesse={commesse}
          customerId={customerId}
          companyId={companyId}
          anagraficaCollegata={anagraficaCollegata}
          perCommittente={perCommittente}
          nascondiImporti={nascondiImporti}
        />
      </TabsContent>
      <TabsContent value="email">
        <EmailConversationsTab
          conversations={emailConversations}
          customerEmail={normalizedCustomerEmail}
          companyId={companyId}
          isLoading={isLoadingEmailConversations}
          error={emailConversationsError}
        />
      </TabsContent>
      <TabsContent value="appuntamenti">
        <AppuntamentiTab
          items={appuntamenti}
          customerId={customerId}
          customerFullName={customerFullName}
          onCreateClick={onCreateAppointment}
          perCommittente={perCommittente}
        />
      </TabsContent>
      <TabsContent value="rate">
        <RateTab rate={rate} />
      </TabsContent>
    </Tabs>
  );
}
