/**
 * CustomerActivityTimeline — timeline unificata pagina cliente.
 *
 * 2026-05-27 (richiesta utente "diario al centro come pagina contatti"):
 * aggrega le attività che già fetchiamo per il cliente (orders, tickets,
 * appuntamenti, email conversations, fatture) in un unico stream ordinato
 * per data, con filtro tabs.
 *
 * Pattern preso da UnifiedContactTimeline (marketing) ma adattato alle
 * entità business del cliente — NON c'è una tabella
 * `customer_activities` dedicata, quindi aggrego client-side.
 */
import { STATI_COMMITTENTE, statoCommittente } from "@/lib/preventivi/preventiviCommittente";
import { linkDallaScheda } from "@/lib/preventivi/linkPreventivo";
import { etichettaStatoDocumento, etichettaTipoDocumento } from "@/lib/fatturazione/etichetteDocumento";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { format, isToday, isYesterday } from "date-fns";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Activity, Mail, CalendarDays, StickyNote, ClipboardList,
  Ticket as TicketIcon, FileText, ExternalLink, MessageCircle, MessageSquare, FileSignature, Receipt, Phone,
} from "lucide-react";
import type {
  OrderRow, TicketRow, AppuntamentoRow, FatturaRow,
} from "@/components/clients/CustomerBusinessTabs";
import { euro, oggiRoma } from "@/lib/clienti/schedaCliente";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

// ── Types ──
import type { InvioEmailScheda } from "@/hooks/useInviiEmailScheda";
import { esitoInvio, etichettaInvio } from "@/lib/email/etichettaInvio";
import { DettaglioInvioEmail } from "@/components/comunicazioni/DettaglioInvioEmail";

type FilterCategory = "all" | "email" | "messaggio" | "call" | "appointment" | "note" | "activity";

interface TimelineEvent {
  id: string;
  category: FilterCategory;
  icon: React.ReactNode;
  iconBg: string;
  title: string;
  description?: string;
  timestamp: string;
  href?: string;
  onClick?: () => void;
}

/** Un fatto che non sta nelle letture della scheda: chi lo porta dice anche cosa aprire. */
export interface EventoDiario {
  id: string;
  tipo: "contratto" | "rendiconto";
  titolo: string;
  descrizione?: string;
  quando: string;
  onClick?: () => void;
}

interface EmailConversationLite {
  id: string | null;
  thread_id: string | null;
  from_name: string | null;
  from_email: string | null;
  subject: string | null;
  received_at: string | null;
  preview: string | null;
}

interface DiaryMessageLite {
  id: string;
  content: string;
  author_name?: string | null;
  created_at: string;
}

/** Messaggio dalla RPC conversazione_timeline (WhatsApp/SMS/campagne email). */
interface ConversazioneMessaggioLite {
  canale: string;
  direzione: string;
  controparte?: string | null;
  oggetto: string | null;
  testo: string | null;
  ts: string;
  ref_id: string;
}

interface CustomerActivityTimelineProps {
  /** Le email partite dal gestionale: area, allegati e il documento che aprono. */
  invii?: InvioEmailScheda[];
  /** I preventivi del cliente: stanno nella scheda, devono stare anche nel filo. */
  preventivi?: Array<{ id: string; title?: string | null; quote_number?: string | null; status?: string | null; total_amount?: number | null; created_at?: string | null; sent_at?: string | null; expires_at?: string | null }>;
  /** Le chiamate registrate sul contatto da cui viene questa anagrafica. */
  chiamate?: Array<{ id: string; outcome?: string | null; notes?: string | null; started_at?: string | null; duration_seconds?: number | null }>;
  customerId: string;
  orders: OrderRow[];
  tickets: TicketRow[];
  appuntamenti: AppuntamentoRow[];
  fatture: FatturaRow[];
  emailConversations?: EmailConversationLite[];
  diaryMessages?: DiaryMessageLite[];
  /** WhatsApp/SMS/campagne email dalla vista conversazioni unificata. */
  messaggi?: ConversazioneMessaggioLite[];
  customerCreatedAt?: string;
  /** Sulla scheda di un committente: le parole cambiano, gli eventi no. */
  perCommittente?: boolean;
  /** Per chi non ha il permesso sugli importi: niente euro nel diario. */
  nascondiImporti?: boolean;
  eventiExtra?: EventoDiario[];
}

const FILTER_OPTIONS: { key: FilterCategory; label: string; icon: React.ReactNode }[] = [
  { key: "all",         label: "Tutti",        icon: <Activity className="h-3 w-3" /> },
  { key: "email",       label: "Email",        icon: <Mail className="h-3 w-3" /> },
  { key: "messaggio",   label: "Messaggi",     icon: <MessageCircle className="h-3 w-3" /> },
  { key: "call",        label: "Chiamate",     icon: <Phone className="h-3 w-3" /> },
  { key: "appointment", label: "Appuntamenti", icon: <CalendarDays className="h-3 w-3" /> },
  { key: "note",        label: "Note",         icon: <StickyNote className="h-3 w-3" /> },
  { key: "activity",    label: "Attività",     icon: <ClipboardList className="h-3 w-3" /> },
];

/** «2023-06-08» è un giorno, non un'ora: letto come istante UTC diventava le 02:00. */
const SOLO_DATA = /^\d{4}-\d{2}-\d{2}$/;

export function dataEvento(dateStr: string): Date {
  if (SOLO_DATA.test(dateStr)) {
    const [y, m, d] = dateStr.split("-").map(Number);
    return new Date(y, m - 1, d);
  }
  return new Date(dateStr);
}

function getDateLabel(dateStr: string, tr: (testo: string) => string): string {
  const d = dataEvento(dateStr);
  if (Number.isNaN(d.getTime())) return "";
  if (isToday(d)) return tr("Oggi");
  if (isYesterday(d)) return tr("Ieri");
  return format(d, "d MMMM yyyy", { locale: dateFnsCampo() });
}

/** L'ora solo per gli eventi che ce l'hanno: una fattura ha il giorno, non l'ora. */
export function getTimeLabel(dateStr: string): string {
  if (SOLO_DATA.test(dateStr)) return "";
  const d = new Date(dateStr);
  return Number.isNaN(d.getTime()) ? "" : format(d, "HH:mm", { locale: dateFnsCampo() });
}

const maiuscola = (t: string) => t ? t.charAt(0).toUpperCase() + t.slice(1) : t;

const STATO_TICKET: Record<string, string> = {
  aperto: "Aperto", in_lavorazione: "In lavorazione", in_attesa: "In attesa", in_attesa_cliente: "In attesa del cliente",
  in_attesa_merce: "In attesa della merce", programmato: "Programmato", sopralluogo: "Sopralluogo", da_riprogrammare: "Da riprogrammare",
  preventivo_da_approvare: "Preventivo da approvare", da_fatturare: "Da fatturare", risolto: "Risolto", chiuso: "Chiuso", annullato: "Annullato",
};

export function CustomerActivityTimeline({
  customerId,
  orders,
  tickets,
  appuntamenti,
  fatture,
  emailConversations = [],
  diaryMessages = [],
  messaggi = [],
  invii = [],
  preventivi = [],
  chiamate = [],
  customerCreatedAt,
  perCommittente = false,
  nascondiImporti = false,
  eventiExtra,
}: CustomerActivityTimelineProps) {
  const tr = useT();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<FilterCategory>("all");
  // Filtri compatti quando non ci stanno (08/12/2026): con Anagrafica e un pannello aperti le
  // etichette si tagliavano («Chiamat…»). Se la barra trabocca resta il nome del filtro scelto; gli
  // altri sono icona e numero, col nome al passaggio del mouse e per i lettori di schermo. Si
  // misura il traboccare, non una larghezza fissa: le etichette cambiano con la lingua.
  const barraFiltri = useRef<HTMLDivElement | null>(null);
  const larghezzaPiena = useRef(0);
  const [filtriCompatti, setFiltriCompatti] = useState(false);
  const [invioAperto, setInvioAperto] = useState<InvioEmailScheda | null>(null);

  // Aggrega tutti gli eventi in un unico stream
  const events: TimelineEvent[] = useMemo(() => {
    const list: TimelineEvent[] = [];

    // Origin: cliente creato
    if (customerCreatedAt) {
      list.push({
        id: `customer-created-${customerId}`,
        category: "activity",
        icon: <Activity className="h-3.5 w-3.5" />,
        iconBg: "bg-emerald-100 text-emerald-600",
        title: perCommittente ? tr("Committente registrato") : tr("Cliente registrato"),
        description: tr("Anagrafica creata nel sistema"),
        timestamp: customerCreatedAt,
      });
    }

    // Orders
    orders.forEach((o) => {
      list.push({
        id: `order-${o.id}`,
        category: "activity",
        icon: <ClipboardList className="h-3.5 w-3.5" />,
        iconBg: "bg-blue-100 text-blue-600",
        title: tr("Commessa {codice}", { codice: o.order_code ?? "—" }),
        description: o.description || `${o.order_statuses?.name ?? tr("Nuovo")}${o.total_amount && !nascondiImporti ? ` · ${euro(o.total_amount, true)}` : ""}`,
        timestamp: o.created_at,
        href: `/azienda/ordini/${o.id}`,
      });
    });

    // Tickets
    tickets.forEach((t) => {
      list.push({
        id: `ticket-${t.id}`,
        category: "activity",
        icon: <TicketIcon className="h-3.5 w-3.5" />,
        iconBg: "bg-amber-100 text-amber-600",
        title: tr("Ticket: {titolo}", { titolo: t.title || tr("Senza titolo") }),
        description: [STATO_TICKET[String(t.status ?? "")] ? tr(STATO_TICKET[String(t.status ?? "")]) : maiuscola(String(t.status ?? "").replace(/_/g, " ")), t.priority ? tr("priorità {priorita}", { priorita: t.priority }) : ""].filter(Boolean).join(" · "),
        timestamp: t.created_at,
        href: `/azienda/assistenza/${t.id}`,
      });
    });

    // Appuntamenti
    appuntamenti.forEach((a) => {
      if (!a.appointment_date) return;
      list.push({
        id: `appt-${a.id}`,
        category: "appointment",
        icon: <CalendarDays className="h-3.5 w-3.5" />,
        iconBg: "bg-violet-100 text-violet-600",
        title: a.title || tr("Appuntamento"),
        description: a.status ? tr("Stato: {stato}", { stato: a.status }) : undefined,
        timestamp: a.appointment_time ? `${a.appointment_date}T${a.appointment_time}` : a.appointment_date,
        href: "/azienda/calendario",
      });
    });

    // Fatture
    fatture.forEach((f) => {
      if (!f.data_emissione) return;
      list.push({
        id: `fatt-${f.id}`,
        category: "activity",
        icon: <FileText className="h-3.5 w-3.5" />,
        iconBg: "bg-emerald-100 text-emerald-600",
        title: `${etichettaTipoDocumento(f.tipo)} ${f.numero || ""}`.trim(),
        description: f.totale_documento != null && !nascondiImporti
          ? `${euro(f.totale_documento, true)}${f.stato ? ` · ${etichettaStatoDocumento(f.stato)}` : ""}`
          : (etichettaStatoDocumento(f.stato) || undefined),
        timestamp: f.data_emissione,
        href: `/azienda/documenti/${f.id}`,
      });
    });

    // Email
    emailConversations.forEach((e) => {
      if (!e.received_at) return;
      const senderName = e.from_name || e.from_email || tr("Sconosciuto");
      const threadHref = e.thread_id
        ? `/azienda/email?thread_id=${encodeURIComponent(e.thread_id)}`
        : "/azienda/email";
      list.push({
        id: `email-${e.id ?? e.thread_id ?? e.received_at}`,
        category: "email",
        icon: <Mail className="h-3.5 w-3.5" />,
        iconBg: "bg-violet-100 text-violet-600",
        title: e.subject || tr("(senza oggetto)"),
        description: `${tr("Da: {nome}", { nome: senderName })}${e.preview && !nascondiImporti ? ` — ${e.preview.substring(0, 80)}` : ""}`,
        timestamp: e.received_at,
        href: threadHref,
      });
    });

    // Diary messages (note interne)
    // I preventivi: nella scheda ci sono già, nel filo mancavano.
    preventivi.forEach((p) => {
      const quando = p.sent_at || p.created_at;
      if (!quando) return;
      list.push({
        id: `prev-${p.id}`,
        category: "activity",
        icon: <FileSignature className="h-3.5 w-3.5" />,
        iconBg: "bg-indigo-100 text-indigo-600",
        title: tr("Preventivo {numero}", { numero: p.quote_number ?? "—" }),
        description: [
          p.status ? tr(STATI_COMMITTENTE[statoCommittente({ status: p.status, expires_at: p.expires_at }, oggiRoma())].label) : null,
          p.total_amount != null && !nascondiImporti ? euro(p.total_amount, true) : null,
        ].filter(Boolean).join(" · ") || undefined,
        timestamp: quando,
        href: linkDallaScheda(p),
      });
    });

    // Le chiamate registrate sul contatto da cui viene questa anagrafica.
    chiamate.forEach((c) => {
      if (!c.started_at) return;
      const minuti = c.duration_seconds ? Math.round(c.duration_seconds / 60) : null;
      list.push({
        id: `call-${c.id}`,
        category: "call",
        icon: <Phone className="h-3.5 w-3.5" />,
        iconBg: "bg-sky-100 text-sky-600",
        title: tr("Chiamata"),
        description: [
          c.outcome ? maiuscola(String(c.outcome).replace(/_/g, " ")) : null,
          minuti ? `${minuti} min` : null,
          c.notes || null,
        ].filter(Boolean).join(" · ") || undefined,
        timestamp: c.started_at,
      });
    });

    // Le email partite dal gestionale: una riga che dice che cosa abbiamo mandato,
    // che cosa c'era attaccato, com'è finita e dove si apre il documento.
    invii.forEach((invio) => {
      const esito = esitoInvio(invio);
      const allegati = (invio.allegati ?? []).filter(Boolean);
      list.push({
        id: `invio-${invio.id}`,
        category: "email",
        icon: <Mail className="h-3.5 w-3.5" />,
        iconBg: esito.grave ? "bg-red-100 text-red-600" : "bg-blue-100 text-blue-600",
        title: `${tr(etichettaInvio(invio.tipo_invio))}${invio.oggetto ? ` · ${invio.oggetto}` : ""}`,
        description: [
          tr(esito.testo),
          // Da quale casella è uscita: con più mittenti in azienda cambia la lettura.
          invio.mittente ? tr("Da: {nome}", { nome: invio.mittente }) : null,
          allegati.length ? `📎 ${allegati.join(", ")}` : null,
          esito.grave && invio.errore ? invio.errore : null,
        ].filter(Boolean).join(" — "),
        timestamp: invio.inviata_il,
        // Un clic apre l'email: da, a, orari, allegati e il PDF del documento.
        onClick: () => setInvioAperto(invio),
      });
    });

    diaryMessages.forEach((m) => {
      list.push({
        id: `diary-${m.id}`,
        category: "note",
        icon: <StickyNote className="h-3.5 w-3.5" />,
        iconBg: "bg-amber-100 text-amber-600",
        title: m.author_name || tr("Nota"),
        description: m.content,
        timestamp: m.created_at,
      });
    });

    // Lo storico condiviso: WhatsApp, SMS, campagne e le email della scheda,
    // comprese quelle di un collega. I doppioni con la casella di chi guarda
    // li ha già tolti useComunicazioniScheda.
    messaggi.forEach((m) => {
      const isWa = m.canale === "whatsapp";
      const isSms = m.canale === "sms";
      const out = m.direzione === "out";
      list.push({
        id: `conv-${m.ref_id}`,
        category: isWa || isSms ? "messaggio" : "email",
        icon: isWa
          ? <MessageCircle className="h-3.5 w-3.5" />
          : isSms
            ? <MessageSquare className="h-3.5 w-3.5" />
            : <Mail className="h-3.5 w-3.5" />,
        iconBg: isWa
          ? "bg-green-100 text-green-600"
          : isSms
            ? "bg-sky-100 text-sky-600"
            : "bg-violet-100 text-violet-600",
        title: m.oggetto || (isWa ? "WhatsApp" : isSms ? "SMS" : "Email"),
        description: isWa || isSms
          ? `${out ? `${tr("Tu:")} ` : ""}${(m.testo ?? "").substring(0, 120)}`
          : [
              out ? tr("Inviata") : tr("Da: {nome}", { nome: m.controparte ?? "—" }),
              // Un sollecito ha l'importo nelle prime righe: chi non vede gli importi non legge il testo.
              ...(nascondiImporti ? [] : [(m.testo ?? "").substring(0, 120)]),
            ].filter(Boolean).join(" — "),
        timestamp: m.ts,
      });
    });

    (eventiExtra ?? []).forEach((e) => {
      list.push({
        id: e.id,
        category: "activity",
        icon: e.tipo === "contratto" ? <FileSignature className="h-3.5 w-3.5" /> : <Receipt className="h-3.5 w-3.5" />,
        iconBg: e.tipo === "contratto" ? "bg-orange-100 text-orange-600" : "bg-indigo-100 text-indigo-600",
        title: e.titolo,
        description: e.descrizione,
        timestamp: e.quando,
        onClick: e.onClick,
      });
    });

    // Sort by timestamp desc
    list.sort((a, b) => dataEvento(b.timestamp).getTime() - dataEvento(a.timestamp).getTime());
    return list;
  }, [customerId, customerCreatedAt, orders, tickets, appuntamenti, fatture, emailConversations, diaryMessages, messaggi, invii, preventivi, chiamate, perCommittente, nascondiImporti, eventiExtra, tr]);

  // Filtra in base a tab attivo
  const filteredEvents = useMemo(() => {
    if (filter === "all") return events;
    return events.filter((e) => e.category === filter);
  }, [events, filter]);

  // Conteggi per i tab
  const counts = useMemo(() => {
    const acc: Record<FilterCategory, number> = {
      all: events.length,
      email: 0,
      appointment: 0,
      note: 0,
      activity: 0,
      messaggio: 0,
      call: 0,
    };
    events.forEach((e) => {
      acc[e.category] = (acc[e.category] ?? 0) + 1;
    });
    return acc;
  }, [events]);
  const countsChiave = FILTER_OPTIONS.map((o) => counts[o.key] ?? 0).join(",");
  useEffect(() => {
    const el = barraFiltri.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const misura = () => {
      if (el.clientWidth === 0) return;
      setFiltriCompatti((compatti) => {
        if (!compatti) {
          if (el.scrollWidth > el.clientWidth + 1) {
            larghezzaPiena.current = el.scrollWidth;
            return true;
          }
          return false;
        }
        return el.clientWidth < larghezzaPiena.current;
      });
    };
    misura();
    const osservatore = new ResizeObserver(misura);
    osservatore.observe(el);
    return () => osservatore.disconnect();
    // i numeri cambiano la larghezza senza ridimensionare la barra: si rimisura quando arrivano
  }, [countsChiave]);

  // Raggruppa per data (label "Oggi", "Ieri", "15 maggio 2026"...)
  const groupedEvents = useMemo(() => {
    const groups = new Map<string, TimelineEvent[]>();
    filteredEvents.forEach((e) => {
      const label = getDateLabel(e.timestamp, tr);
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label)!.push(e);
    });
    return Array.from(groups.entries());
  }, [filteredEvents, tr]);

  return (
    <div className="flex flex-col h-full">
      {/* Tabs filtro */}
      <div ref={barraFiltri} className="flex items-center gap-1 px-3 py-2 border-b bg-card overflow-x-auto shrink-0" data-compatti={filtriCompatti || undefined}>
        {FILTER_OPTIONS.map((opt) => {
          const soloIcona = filtriCompatti && filter !== opt.key;
          return (
          <Button
            key={opt.key}
            variant={filter === opt.key ? "scelta" : "ghost"}
            size="sm"
            className={cn(
              "h-7 text-xs shrink-0",
              soloIcona ? "px-1.5 gap-1" : "px-2.5 gap-1.5",
            )}
            title={soloIcona ? tr(opt.label) : undefined}
            aria-label={soloIcona ? `${tr(opt.label)} (${counts[opt.key] ?? 0})` : undefined}
            aria-pressed={filter === opt.key}
            onClick={() => setFilter(opt.key)}
          >
            {opt.icon}
            {!soloIcona && tr(opt.label)}
            <span className={cn(
              "ml-0.5 text-[10px] tabular-nums",
              filter === opt.key ? "opacity-90" : "opacity-60"
            )}>
              {soloIcona ? counts[opt.key] ?? 0 : `(${counts[opt.key] ?? 0})`}
            </span>
          </Button>
          );
        })}
      </div>

      {/* Timeline scrollabile */}
      <div className="flex-1 overflow-y-auto px-2 py-2">
        {filteredEvents.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-12 text-center">
            <Activity className="h-10 w-10 text-muted-foreground/30 mb-3" />
            <p className="text-sm font-medium text-muted-foreground">{tr("Nessuna attività da mostrare")}</p>
            <p className="text-xs text-muted-foreground mt-1">
              {filter === "all"
                ? (perCommittente ? tr("Le interazioni con questo committente appariranno qui.") : tr("Le interazioni con questo cliente appariranno qui."))
                : tr("Nessuna attività di tipo \"{tipo}\".", { tipo: tr(FILTER_OPTIONS.find((o) => o.key === filter)?.label ?? "") })}
            </p>
          </div>
        ) : (
          <div className="space-y-1.5">
            {groupedEvents.map(([dateLabel, evs]) => (
              <div key={dateLabel}>
                {/* Separator data centrato (stile marketing) */}
                <div className="text-center text-[11px] text-muted-foreground font-medium py-0.5">
                  {dateLabel}
                </div>
                <div>
                  {evs.map((ev) => (
                    <button
                      key={ev.id}
                      type="button"
                      disabled={!ev.href && !ev.onClick}
                      onClick={() => { if (ev.onClick) ev.onClick(); else if (ev.href) navigate(ev.href); }}
                      className={cn(
                        "w-full flex items-start gap-2 px-2 py-1.5 rounded-md text-left transition-colors group",
                        ev.href || ev.onClick ? "hover:bg-muted/50 cursor-pointer" : "cursor-default",
                      )}
                    >
                      <div className={cn("h-6 w-6 rounded-full flex items-center justify-center shrink-0 [&_svg]:h-3 [&_svg]:w-3", ev.iconBg)}>
                        {ev.icon}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-baseline justify-between gap-2">
                          <p className="text-xs font-medium truncate">{ev.title}</p>
                          <span className="text-[10px] text-muted-foreground shrink-0">
                            {getTimeLabel(ev.timestamp)}
                          </span>
                        </div>
                        {ev.description && (
                          <p className="text-[11px] leading-snug text-muted-foreground line-clamp-2">{ev.description}</p>
                        )}
                      </div>
                      {ev.href && (
                        <ExternalLink className="h-3.5 w-3.5 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity shrink-0 mt-1" />
                      )}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      <DettaglioInvioEmail invio={invioAperto} onChiudi={() => setInvioAperto(null)} />
    </div>
  );
}
