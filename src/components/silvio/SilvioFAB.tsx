/**
 * SilvioFAB — il tondo di Silvio in basso a destra e il suo pannello
 * «Regia Silvio», dall'alto:
 *   1. Testata con contesto pagina e, solo se c'è il briefing di oggi, il
 *      badge delle priorità.
 *   2. Casella «Scrivi a Silvio…» e 3-4 domande rapide della pagina
 *      (src/lib/silvio/domandeRapide.ts) che aprono la chat già compilata.
 *   3. Priorità di oggi: SOLO i punti del briefing del mattino, niente voci
 *      fisse (prima, senza briefing, il badge diceva «3 priorità» finte).
 *   4. Carica documento (una riga), Strumenti PDF e Cerca ⌘K affiancati.
 *   5. «Cose da sapere», chiuso.
 *
 * Visibile in CompanyLayout da tablet/desktop. Su mobile resta disponibile
 * dalla sezione Chat, così non copre CTA, input e bottom navigation.
 *
 * Pattern: Popover ancorato al bottone, animazioni leggere via framer-motion.
 */
import { useCallback, useEffect, useMemo, useState, lazy, Suspense, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useSilvioPageContext } from "@/hooks/useSilvioPageContext";
import { rottaDelGuscio } from "@/components/preventivatore/rotte";
import { cn } from "@/lib/utils";
import { badgePriorita, domandeRapide, prioritaDalBriefing } from "@/lib/silvio/domandeRapide";
import {
  MessageSquare,
  Brain,
  Search,
  X,
  Lightbulb,
  ArrowRight,
  AlertTriangle,
  // 🆕 Icon set espansa
  Sparkles,
  Inbox,
  Network,
  Send,
  UploadCloud,
  FileText,
} from "lucide-react";
import { SilvioAvatar } from "@/components/silvio/SilvioAvatar";
import { usePermissions } from "@/hooks/usePermissions";
import { silvioInternoAuthorization } from "@/lib/authorization/chatSilvioAccess";
import { SilvioVivo } from "@/components/silvio/SilvioVivo";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
// Lazy load: il SmartDocumentImportModal e il SilvioChatSheet sono pesanti
// (chat ha 1k LOC + supabase realtime + framer-motion + audio recording).
// Caricamento on-demand al primo open → boot iniziale del CompanyLayout
// resta veloce (fab visibile immediatamente, modali si fetchano al click).
const SmartDocumentImportModal = lazy(() =>
  import("@/components/documenti/SmartDocumentImportModal").then(m => ({ default: m.SmartDocumentImportModal })),
);
const SilvioChatSheet = lazy(() =>
  import("@/components/silvio/SilvioChatSheet").then(m => ({ default: m.SilvioChatSheet })),
);
const PdfToolkitDialog = lazy(() =>
  import("@/components/documenti/PdfToolkitDialog").then(m => ({ default: m.PdfToolkitDialog })),
);

// ─────────────────────────────────────────────────────────────────────────
// Tip rotanti — "Cose da sapere" che gli utenti trovano utili
// (estendibili leggendo da DB se serve)
// ─────────────────────────────────────────────────────────────────────────
const KNOW_HOW_TIPS: Array<{
  title: string;
  body: string;
  cta?: { label: string; action: string };
}> = [
  {
    title: "Documento intelligente",
    body: "Carica QUALSIASI documento (PDF, foto, Excel). L'AI capisce se è un computo, una bolla, fattura o contratto e lo smista al modulo giusto. Le bolle le allega da sola all'OdA aperto.",
    cta: { label: "Prova ora", action: "smart_doc" },
  },
  {
    title: "Chat con Silvio",
    body: "Silvio è il tuo CFO/PM/Capocantiere AI. Puoi chiedere qualsiasi cosa: cashflow, margini, stato cantieri, allerta crediti. Risponde con i dati reali della tua azienda.",
    cta: { label: "Apri chat", action: "open_chat" },
  },
  {
    title: "Computo → Preventivo in 3 click",
    body: "Carica un computo metrico estimativo (anche scansionato): l'AI estrae le voci, ti fa rivedere i prezzi e genera il preventivo cliente automaticamente.",
    cta: { label: "Prova", action: "import_computo" },
  },
  {
    title: "Bolla al volo dalla foto",
    body: "Fai la foto a una bolla cartacea dal cantiere. L'AI riconosce mittente, merce e quantità, poi la collega da sola all'Ordine d'Acquisto giusto.",
    cta: { label: "Prova", action: "smart_doc" },
  },
  {
    title: "Auto + Conferma differenziati",
    body: "Per bolle, foto cantiere e biglietti da visita l'AI agisce autonomamente (con annulla rapido). Per fatture, contratti e polizze ti chiede sempre conferma — sicurezza prima di tutto.",
  },
  {
    title: "Decision Log automatico",
    body: "Ogni decisione AI viene tracciata. Puoi vedere perché Silvio ha proposto X, quali alternative ha valutato e l'esito reale. Trasparenza totale per audit AI Act.",
  },
];

interface Props {
  /** Se true, nasconde il FAB (es. dentro modali). Default false. */
  hidden?: boolean;
  /** Modalità chat: "azienda" (default) o "admin" (Silvio Superadmin) */
  mode?: "azienda" | "admin";
  /** Il layout azienda ascolta l'evento anche mentre il pannello si sta caricando. */
  richiestaChat?: { draft?: string } | null;
}

/**
 * Configurazione contenuti popover Silvio per ogni modalità.
 * Permette di mostrare Hub AI / Carica documento / Search / Routes
 * specifiche al context (azienda vs piattaforma).
 */
interface ModeContent {
  uploadCard: {
    visible: boolean;
    title: string;
    description: string;
    chips: string[];
  };
  hub: Array<{
    icon: typeof Inbox;
    title: string;
    subtitle: string;
    tone: "amber" | "orange" | "emerald" | "blue";
    action: string;
  }>;
  searchPlaceholder: string;
  routes: Record<string, string>;
  chatExpandRoute: string;
}

const MODE_CONTENT: Record<"azienda" | "admin", ModeContent> = {
  azienda: {
    uploadCard: {
      visible: true,
      title: "Carica documento",
      description: "Silvio classifica PDF, foto, computi, fatture, bolle e contratti.",
      chips: ["Computo", "Foto/voce", "Bolle", "Fatture"],
    },
    // 2026-06-11 (richiesta utente): niente griglia "Hub AI" nel popover
    // azienda — le stesse destinazioni restano in sidebar e ⌘K.
    hub: [],
    searchPlaceholder: "Cerca clienti, cantieri, fatture…",
    routes: {
      azioni_proposte: "/azienda/azioni-proposte",
      personas_18: "/azienda/assistente-ai",
      ai_memoria: "/azienda/ai-memoria",
      import_computo: "/azienda/marketing/preventivi?action=import-computo",
      import_foto_preventivo: "/azienda/marketing/preventivi?action=import-foto",
      search_commesse: "/azienda/cantieri",
      documenti: "/azienda/documenti",
    },
    chatExpandRoute: "/azienda/chat",
  },
  admin: {
    uploadCard: {
      visible: false,
      title: "",
      description: "",
      chips: [],
    },
    // Hub AI mappato alle 21 personas già esistenti in DB (tabella
    // silvio_admin_personas): Beatrice CFO, Marco Vendite, Sofia Marketing,
    // Tommaso Outbound, Elena CS, Giorgio Support, Chiara Product,
    // Luca/Davide/Eleonora/Roberta/Vittorio/Antonio/Laura/Alessandro/
    // Giulia/Ferrari/Matteo/Federico/Valentina/Gabriele.
    hub: [
      { icon: Inbox, title: "Approvazioni AI", subtitle: "Azioni da rivedere", tone: "amber", action: "azioni_proposte" },
      { icon: Sparkles, title: "21 Personas SA", subtitle: "Beatrice, Marco, Sofia…", tone: "orange", action: "personas_18" },
      { icon: Brain, title: "Memoria SA", subtitle: "Knowledge piattaforma", tone: "emerald", action: "ai_memoria" },
      { icon: Network, title: "Cross-tenant", subtitle: "Vista N aziende", tone: "blue", action: "cross_tenant" },
    ],
    searchPlaceholder: "Cerca aziende, ticket, MRR, clienti…",
    routes: {
      // Tutte le route admin operative vivono in /admin/ai-operate (8 tab:
      // approvals/queue/policies/agents/chief/personas/memory/learning).
      // Le 21 personas superadmin (silvio_admin_personas) e le memorie
      // dedicate (silvio_persona_memory) sono già accessibili via tab.
      azioni_proposte: "/admin/ai?tab=approvals",
      personas_18: "/admin/ai?tab=personas",
      ai_memoria: "/admin/ai?tab=memory",
      cross_tenant: "/admin/aziende",
      search_commesse: "/admin/aziende",
      documenti: "/admin",
    },
    chatExpandRoute: "/admin/chat",
  },
};

interface MorningBriefing {
  id: string;
  content: string;
  key_points: Array<{ text: string; severity?: "info" | "attention" | "urgent"; action_hint?: string }>;
  severity: "info" | "attention" | "urgent";
  brief_date: string;
  read_at: string | null;
}



export function SilvioFAB({ hidden = false, mode = "azienda", richiestaChat }: Props) {
  const tr = useT();
  const navigate = useNavigate();
  const location = useLocation();
  const pageContext = useSilvioPageContext();
  const { user } = useAuth();
  const silvioInterno = silvioInternoAuthorization(usePermissions());
  const [open, setOpen] = useState(false);
  const [sopra, setSopra] = useState(false);
  // Audit UX 2026-09: il FAB (105×56 col testo) copriva la colonna Azioni
  // delle tabelle e l'ultima card di ogni pagina. Ora: sola icona 56×56 e
  // auto-hide quando si scrolla in giù (torna scrollando in su) — così in
  // fondo pagina, dove ci si arriva scrollando giù, non copre mai niente.
  const [scrollHidden, setScrollHidden] = useState(false);
  useEffect(() => {
    const lastY = new WeakMap<EventTarget, number>();
    const onScroll = (e: Event) => {
      const t = e.target;
      if (!t) return;
      // Lo scroll di pagina arriva con target=document: lì scrollTop vive su
      // scrollingElement. I container interni arrivano come elementi normali.
      const el = t === document
        ? (document.scrollingElement as HTMLElement | null)
        : (t as HTMLElement);
      if (!el || typeof el.scrollTop !== "number") return;
      // La sidebar ha il suo scroll: non deve nascondere il FAB.
      if (t !== document && (el.closest?.('[data-sidebar]') || el.getBoundingClientRect().left < 190)) return;
      const prev = lastY.get(t) ?? el.scrollTop;
      const delta = el.scrollTop - prev;
      lastY.set(t, el.scrollTop);
      if (delta > 6) setScrollHidden(true);
      else if (delta < -6) setScrollHidden(false);
    };
    // capture: true — lo scroll non fa bubbling, ma in capture si intercetta
    // qualunque container interno (il layout scrolla in un div, non su window).
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => document.removeEventListener("scroll", onScroll, { capture: true });
  }, []);
  const [quickPrompt, setQuickPrompt] = useState("");
  const [chatPrefill, setChatPrefill] = useState("");
  // Contenuti popover specifici al mode (azienda vs admin/superadmin)
  const content = MODE_CONTENT[mode];

  // Briefing del giorno generato dal cron silvio-morning-brief.
  // Fetched solo se l'utente apre il FAB (enabled: open) per non sprecare
  // bandwidth al boot. Refresh dopo 10 min staleTime.
  const { data: morningBrief } = useQuery({
    queryKey: ["silvio-morning-brief", user?.id],
    enabled: !!user?.id && open,
    staleTime: 10 * 60 * 1000,
    queryFn: async (): Promise<MorningBriefing | null> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data } = await (supabase as any)
        .from("silvio_morning_briefings")
        .select("id, content, key_points, severity, brief_date, read_at")
        .eq("user_id", user!.id)
        .gte("brief_date", new Date().toISOString().slice(0, 10))
        .order("brief_date", { ascending: false })
        .limit(1)
        .maybeSingle();
      return (data as MorningBriefing | null) ?? null;
    },
  });
  // Il briefing e' «letto» quando l'utente apre il pannello e se lo trova
  // davanti. Prima nessuno scriveva mai read_at: il pallino restava acceso
  // per sempre e, a registro, 33 briefing su 33 in un mese risultavano mai
  // letti — non si poteva dire se qualcuno li leggesse. La card resta
  // visibile per tutta la giornata: cambia solo il conteggio del pallino.
  const qc = useQueryClient();
  useEffect(() => {
    if (!open || !morningBrief || morningBrief.read_at || !user?.id) return;
    const lettoAlle = new Date().toISOString();
    const briefId = morningBrief.id;
    const userId = user.id;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    void (supabase as any)
      .from("silvio_morning_briefings")
      .update({ read_at: lettoAlle })
      .eq("id", briefId)
      .then(
        (): void => {
          qc.setQueryData<MorningBriefing | null>(
            ["silvio-morning-brief", userId],
            (prev) => (prev && prev.id === briefId ? { ...prev, read_at: lettoAlle } : prev),
          );
        },
        (): void => {},
      );
  }, [open, morningBrief, user?.id, qc]);
  const [smartImportOpen, setSmartImportOpen] = useState(false);
  const [pdfToolsOpen, setPdfToolsOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  // Una volta aperta la prima volta, manteniamo SilvioChatSheet montato (anche
  // quando chatOpen=false). Così non si ricarica ogni apertura: messaggi, query
  // realtime e cache React Query restano vivi tra open/close.
  const [chatHasMounted, setChatHasMounted] = useState(false);


  const apriChatDaEvento = useCallback((draft?: string) => {
    setOpen(false);
    if (draft) setChatPrefill(`${Date.now()}::${draft}`);
    setChatHasMounted(true);
    setChatOpen(true);
  }, []);
  useEffect(() => {
    if (!richiestaChat) return;
    const frame = requestAnimationFrame(() => apriChatDaEvento(richiestaChat.draft));
    return () => cancelAnimationFrame(frame);
  }, [richiestaChat, apriChatDaEvento]);

  // Listener globale per aprire il sheet da componenti esterni (es. il bell
  // popover "Apri chat con Silvio"). Pattern d'uso:
  //   window.dispatchEvent(new Event("silvio:open-chat"))                 // apre vuoto
  //   window.dispatchEvent(new CustomEvent("silvio:open-chat",            // apre con draft
  //     { detail: { draft: "Riassumi candidato Marco" } }))
  const ascoltaEventi = richiestaChat === undefined;
  useEffect(() => {
    if (!ascoltaEventi) return;
    const openHandler = (e: Event) => {
      // consuma l'eventuale flag pending (vedi sotto) per evitare riaperture a un futuro remount
      (window as unknown as { __silvioOpenPending?: boolean }).__silvioOpenPending = false;
      const detail = (e as CustomEvent<{ draft?: string }>).detail;
      apriChatDaEvento(detail?.draft);
    };
    window.addEventListener("silvio:open-chat", openHandler);
    // Compatibilità con il flag delle vecchie barre di navigazione.
    if ((window as unknown as { __silvioOpenPending?: boolean }).__silvioOpenPending) {
      const frame = requestAnimationFrame(() => {
        (window as unknown as { __silvioOpenPending?: boolean }).__silvioOpenPending = false;
        apriChatDaEvento();
      });
      return () => { cancelAnimationFrame(frame); window.removeEventListener("silvio:open-chat", openHandler); };
    }
    return () => window.removeEventListener("silvio:open-chat", openHandler);
  }, [apriChatDaEvento, ascoltaEventi]);
  const [tipIdx, setTipIdx] = useState(0);
  const [tipsExpanded, setTipsExpanded] = useState(false);

  // Rotate tip ogni 7s quando il popover è aperto
  useEffect(() => {
    if (!open) return;
    const id = setInterval(() => setTipIdx((i) => (i + 1) % KNOW_HOW_TIPS.length), 7000);
    return () => clearInterval(id);
  }, [open]);

  const currentTip = useMemo(() => KNOW_HOW_TIPS[tipIdx], [tipIdx]);

  const pageContextLabel = (() => {
    if (pageContext?.route_label) return pageContext.route_label;
    if (location.pathname.includes("/cruscotto")) return "Cruscotto aziendale";
    if (location.pathname.includes("/contenuti-multimediali")) return "EiC Drive";
    if (location.pathname.includes("/impostazioni")) return "Impostazioni";
    if (location.pathname === "/azienda" || location.pathname === "/azienda/") return "Home azienda";
    if (location.pathname === "/admin" || location.pathname === "/admin/") return "Home Superadmin";
    if (location.pathname.startsWith("/admin/email")) return "Email Superadmin";
    if (location.pathname.startsWith("/admin/aziende")) return "Aziende clienti";
    if (location.pathname.startsWith("/admin/ai")) return "AI Operatività";
    if (location.pathname.startsWith("/admin/")) return "Area Superadmin";
    return "Pagina corrente";
  })();

  // Priorità solo dal briefing del mattino: senza briefing niente sezione e
  // niente badge (prima c'erano tre voci fisse e il badge diceva «3 priorità»).
  const priorita = useMemo(() => prioritaDalBriefing(morningBrief), [morningBrief]);
  const badge = useMemo(() => badgePriorita(morningBrief), [morningBrief]);
  const domande = useMemo(
    () => domandeRapide(location.pathname, pageContext?.route_label, mode),
    [location.pathname, pageContext?.route_label, mode],
  );

  const openChat = (prefill?: string) => {
    const cleanPrefill = prefill?.trim() ?? "";
    setOpen(false);
    if (cleanPrefill) setQuickPrompt("");
    apriChatDaEvento(cleanPrefill);
  };

  const handleQuickPrompt = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    openChat(quickPrompt || `Analizza ${pageContextLabel} e dimmi cosa fare ora.`);
  };

  const handleAction = (action: string) => {
    setOpen(false);
    // Action speciali (non-routing)
    if (action === "open_chat") {
      openChat();
      return;
    }
    if (action === "smart_doc") {
      setSmartImportOpen(true);
      return;
    }
    if (action === "command_palette") {
      // document + bubbles: il listener azienda è su document, quello admin
      // su window — un dispatch su window non raggiunge MAI i listener su
      // document, quindi il bottone era muto in azienda.
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "k", metaKey: true, bubbles: true }));
      return;
    }
    // Actions routing: usa la mappa mode-aware
    const route = content.routes[action];
    if (route) navigate(route);
  };

  if (hidden) return null;
  // «Silvio · Aprire il proprio assistente» negato: niente pulsante.
  if (mode === "azienda" && !silvioInterno.apri) return null;

  // 2026-06-11 (richiesta utente): il click sul FAB desktop apre la
  // "Regia Silvio" a popover con le azioni rapide in TUTTE le modalità
  // (prima in azienda navigava dritto a /azienda/silvio-ai). Sulla pagina
  // Silvio AI resta nascosto: lì la chat è già a tutto schermo.
  if (mode === "azienda" && location.pathname.startsWith("/azienda/silvio-ai")) return null;

  // Chat Team ed Email sono a tutta pagina: in basso a destra c'è il campo
  // di scrittura, e il tondo copriva il tasto di invio. Lì si nasconde solo il
  // bottone: il componente resta montato perché ascolta «silvio:open-chat».
  const senzaTondo = mode === "azienda" && (rottaDelGuscio(location.pathname) || /^\/azienda\/(chat|email|scadenzario|prima-nota)\/?$/.test(location.pathname) || /^\/azienda\/marketing\/preventivi\/(nuovo|[^/]+\/modifica)\/?$/.test(location.pathname));

  // Contabilità generale: la colonna a destra sono importi e la riga dei totali sta ferma in fondo, proprio dove
  // starebbe Silvio. Anche sul computer diventa la linguetta attaccata al bordo, che sta nel margine.
  // Lo stesso dentro una commessa: in «Margini e costi» copriva lo scarto dal budget, in «Rapportini» i pulsanti.
  // E nella nuova tabella dei finanziamenti, dove stava sopra «Avanti» (28/12/2026).
  const alBordo = mode === "azienda" && /^\/azienda\/(contabilita-generale|impostazioni\/finanziamenti\/nuova|ordini\/[0-9a-f-]{36})\/?$/.test(location.pathname);

  const fabButton = (
	          <motion.button
	            type="button"
	            aria-label={tr("Apri assistente Silvio")}
              aria-expanded={open}
	            className={cn(
                "fixed bottom-4 right-4 z-40 hidden h-14 w-14 items-center justify-center rounded-full text-white transition-all hover:scale-105 md:bottom-6 md:right-6 md:flex",
                // Chiuso c'è Silvio in persona, senza cerchio; aperto torna il tondo con la X.
                open && "bg-gradient-to-br from-orange-500 via-orange-500 to-eic-amber shadow-xl shadow-orange-300/40 hover:shadow-2xl",
                // Tablet (24/12/2026): il tondo copriva gli importi a destra delle prime righe. Diventa una linguetta
                // larga 28px attaccata al bordo, che sta nel margine della pagina e non sopra i numeri.
                "md:max-lg:right-0 md:max-lg:w-7 md:max-lg:bg-gradient-to-br md:max-lg:from-orange-500 md:max-lg:via-orange-500 md:max-lg:to-eic-amber md:max-lg:rounded-r-none md:max-lg:rounded-l-2xl md:max-lg:shadow-md md:max-lg:hover:scale-100",
                alBordo && "md:max-lg:w-6 lg:right-0 lg:w-7 lg:bg-gradient-to-br lg:from-orange-500 lg:via-orange-500 lg:to-eic-amber lg:rounded-r-none lg:rounded-l-2xl lg:shadow-md lg:hover:scale-100",
                senzaTondo && "md:hidden",
              )}
              style={{
                bottom: "calc(1rem + env(safe-area-inset-bottom))",
                pointerEvents: scrollHidden && !open ? "none" : undefined,
              }}
              animate={{
                y: scrollHidden && !open ? 110 : 0,
                opacity: scrollHidden && !open ? 0 : 1,
              }}
              onMouseEnter={() => setSopra(true)}
              onMouseLeave={() => setSopra(false)}
	            transition={{ duration: 0.35 }}
	          >
            <AnimatePresence mode="wait">
              {open ? (
                <motion.span
                  key="x"
                  initial={{ rotate: -90, opacity: 0 }}
                  animate={{ rotate: 0, opacity: 1 }}
                  exit={{ rotate: 90, opacity: 0 }}
                  transition={{ duration: 0.2 }}
                >
                  <X className="h-6 w-6" />
                </motion.span>
              ) : (
                <motion.span
                  key="brain"
                  initial={{ scale: 0.5, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.5, opacity: 0 }}
                  className="relative z-10 flex h-14 items-center justify-center"
                >
                  <span title="Silvio AI" className={cn("silvio-stacco absolute bottom-0 left-1/2 -translate-x-1/2 md:max-lg:hidden", alBordo && "lg:hidden")}><SilvioVivo altezza={76} benvenuto="saluto" richiamo={sopra} /></span>
                  <SilvioAvatar size={24} className={cn("hidden md:max-lg:block", alBordo && "lg:block")} />
                </motion.span>
	              )}
            </AnimatePresence>
          </motion.button>
  );

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>{fabButton}</PopoverTrigger>

        <PopoverContent
          side="top"
          align="end"
          sideOffset={12}
          collisionPadding={12}
          /* v8.6.66 — mobile fix: width responsive con max viewport-aware
             per evitare che il popover fuoriesca dal bordo destro quando
             aperto su trigger nascosti (es. da bell popover o link Silvio
             in bottom-nav). Era w-[340px] fisso = overflow su iPhone SE. */
          className="w-[min(340px,calc(100vw-1.5rem))] sm:w-[380px] max-h-[calc(100vh-120px)] p-0 border-slate-200 rounded-xl overflow-hidden flex flex-col"
        >
          {/* Testata, casella e domande rapide in alto: scrivere a Silvio è la
              cosa più usata e non deve stare in fondo, dopo uno scorrimento. */}
          <div className="shrink-0 border-b border-slate-200 bg-white px-3 py-2.5">
            <div className="flex items-center gap-2">
              <SilvioAvatar size={28} className="rounded-full" />
              <p className="shrink-0 text-sm font-semibold leading-tight text-slate-900">{tr("Regia Silvio")}</p>
              <p className="min-w-0 flex-1 truncate text-[11px] leading-tight text-slate-500" title={tr("Contesto pagina")}>
                · {tr(pageContextLabel)}
              </p>
              {badge.conteggio > 0 && (
                <span
                  data-testid="silvio-badge-priorita"
                  className={cn(
                    "shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold",
                    badge.nonLetto
                      ? "border-orange-500 bg-orange-500 text-white"
                      : "border-orange-200 bg-white text-orange-700",
                  )}
                >
                  {tr("{n} priorità", { n: badge.conteggio })}
                </span>
              )}
            </div>
            <form onSubmit={handleQuickPrompt} className="mt-2">
              <div className="flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-2.5 py-1 focus-within:border-blue-600 focus-within:ring-1 focus-within:ring-blue-600">
                <MessageSquare aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-400" />
                <input
                  value={quickPrompt}
                  onChange={(event) => setQuickPrompt(event.target.value)}
                  placeholder={tr("Scrivi a Silvio...")}
                  aria-label={tr("Scrivi a Silvio")}
                  className="min-w-0 flex-1 bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400"
                  autoFocus
                />
                <button
                  type="submit"
                  className="flex h-7 w-7 items-center justify-center rounded-lg bg-orange-500 text-white transition-colors hover:bg-orange-600 shrink-0"
                  aria-label={tr("Apri chat con Silvio")}
                >
                  <Send className="h-3.5 w-3.5" />
                </button>
              </div>
            </form>
            <div className="mt-1.5 flex flex-wrap gap-1" data-testid="silvio-domande-rapide">
              {domande.map(({ etichetta, domanda }) => (
                <button
                  key={etichetta}
                  type="button"
                  onClick={() => openChat(domanda)}
                  title={domanda}
                  className="tap-compact min-h-7 rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-xs font-medium text-slate-700 hover:border-slate-300 hover:bg-slate-50"
                >
                  {etichetta}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 space-y-2 overflow-y-auto bg-white p-3">
            {morningBrief && priorita.length > 0 && (
              <section
                data-testid="silvio-priorita"
                className={cn(
                  "rounded-lg border px-2.5 py-2",
                  morningBrief.severity === "urgent"
                    ? "border-rose-200 bg-rose-50"
                    : morningBrief.severity === "attention"
                      ? "border-orange-200 bg-orange-50"
                      : "border-slate-200 bg-slate-50",
                )}
              >
                <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                  {morningBrief.severity === "urgent"
                    ? <AlertTriangle className="h-3 w-3 text-rose-600" />
                    : <Sparkles className="h-3 w-3 text-blue-700" />}
                  {tr("Priorità di oggi · {data}", { data: new Date(morningBrief.brief_date).toLocaleDateString(intlCampo(), { day: "numeric", month: "short" }) })}
                </p>
                <div className="space-y-0.5">
                  {priorita.map((punto, index) => (
                    <button
                      key={`${punto.text}-${index}`}
                      type="button"
                      onClick={() => openChat(punto.text)}
                      title={punto.action_hint ?? tr("Chiedi a Silvio")}
                      className="group flex w-full items-start gap-1.5 rounded-md px-1 py-0.5 text-left transition-colors hover:bg-white/70"
                    >
                      <span className={cn(
                        "mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full",
                        punto.severity === "urgent" ? "bg-rose-500" : punto.severity === "attention" ? "bg-orange-500" : "bg-blue-600",
                      )} />
                      <span className="min-w-0 flex-1 text-[13px] leading-snug text-slate-800">{punto.text}</span>
                      <ArrowRight className="mt-0.5 h-3 w-3 shrink-0 text-orange-500 opacity-0 transition-opacity group-hover:opacity-100" />
                    </button>
                  ))}
                </div>
              </section>
            )}

            {content.hub.length > 0 && (
              <div className="grid grid-cols-2 gap-1.5">
                {content.hub.map((item) => (
                  <ActionCard
                    key={item.action}
                    icon={item.icon}
                    title={item.title}
                    subtitle={item.subtitle}
                    compact
                    onClick={() => handleAction(item.action)}
                  />
                ))}
              </div>
            )}

            {/* Un solo accesso al caricamento: una riga con icona, titolo e chip. */}
            {content.uploadCard.visible && (
              <button
                type="button"
                onClick={() => handleAction("smart_doc")}
                title={tr(content.uploadCard.description)}
                className="flex w-full items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-2 text-left transition-colors hover:bg-slate-50"
              >
                <UploadCloud className="h-4 w-4 shrink-0 text-slate-500" />
                <span className="shrink-0 text-[13px] font-medium text-slate-800">{tr(content.uploadCard.title)}</span>
                <span className="min-w-0 flex-1 truncate text-right text-xs text-slate-500">
                  {content.uploadCard.chips.map((c) => tr(c)).join(" · ")}
                </span>
              </button>
            )}

            <div className={cn("grid gap-1.5", content.uploadCard.visible ? "grid-cols-2" : "grid-cols-1")}>
              {content.uploadCard.visible && (
                <button
                  type="button"
                  onClick={() => { setOpen(false); setPdfToolsOpen(true); }}
                  title={tr("Immagini→PDF, unisci, ruota")}
                  className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-left transition-colors hover:bg-slate-50"
                >
                  <FileText className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                  <span className="truncate text-[13px] text-slate-700">{tr("Strumenti PDF")}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => handleAction("command_palette")}
                title={tr(content.searchPlaceholder)}
                className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-left transition-colors hover:bg-slate-50"
              >
                <Search className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                <span className="min-w-0 flex-1 truncate text-[13px] text-slate-700">
                  {content.uploadCard.visible ? tr("Cerca") : tr(content.searchPlaceholder)}
                </span>
                <kbd className="shrink-0 rounded border bg-white px-1.5 py-0.5 font-mono text-[9px]">⌘K</kbd>
              </button>
            </div>

            <div className="border-t pt-1">
              <button
                type="button"
                onClick={() => setTipsExpanded((v) => !v)}
                className="w-full flex items-center justify-between text-[13px] font-medium text-slate-600 px-1 hover:text-slate-700 transition-colors py-1"
              >
                <span className="flex items-center gap-1.5">
                  <Lightbulb className="h-3 w-3 text-slate-500" />
                  {tr("Cose da sapere")}
                  <span className="text-xs font-normal text-slate-500">{tr("({n} suggerimenti)", { n: KNOW_HOW_TIPS.length })}</span>
                </span>
                <motion.span animate={{ rotate: tipsExpanded ? 90 : 0 }} transition={{ duration: 0.2 }}>
                  <ArrowRight className="h-3 w-3" />
                </motion.span>
              </button>
              <AnimatePresence initial={false}>
                {tipsExpanded && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.25 }}
                    className="overflow-hidden"
                  >
                    <div className="pt-2">
                      <AnimatePresence mode="wait">
                        <motion.div
                          key={tipIdx}
                          initial={{ opacity: 0, x: 10 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, x: -10 }}
                          transition={{ duration: 0.2 }}
                          className="rounded-lg border border-slate-200 bg-slate-50 p-3"
                        >
                          <p className="text-[13px] font-semibold text-slate-800 mb-1 leading-snug">
                            {tr(currentTip.title)}
                          </p>
                          <p className="text-xs leading-relaxed text-slate-600">{tr(currentTip.body)}</p>
                          {currentTip.cta && (
                            <button
                              type="button"
                              className="text-orange-600 hover:text-orange-700 mt-1.5 text-[11px] font-semibold flex items-center gap-1"
                              onClick={() => handleAction(currentTip.cta!.action)}
                            >
                              {tr(currentTip.cta.label)} <ArrowRight className="h-3 w-3" />
                            </button>
                          )}
                        </motion.div>
                      </AnimatePresence>
                      <div className="flex items-center justify-between mt-2 px-1">
                        <button
                          type="button"
                          onClick={() => setTipIdx((i) => (i - 1 + KNOW_HOW_TIPS.length) % KNOW_HOW_TIPS.length)}
                          className="text-xs text-slate-500 hover:text-slate-800"
                          aria-label={tr("Tip precedente")}
                        >{tr("‹ prec")}</button>
                        <div className="flex gap-1">
                          {KNOW_HOW_TIPS.map((_, i) => (
                            <button
                              key={i}
                              type="button"
                              onClick={() => setTipIdx(i)}
                              className={`h-1 rounded-full transition-all ${
                                i === tipIdx ? "bg-orange-500 w-3" : "bg-slate-300 w-1 hover:bg-slate-400"
                              }`}
                              aria-label={tr("Tip {n}", { n: i + 1 })}
                            />
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={() => setTipIdx((i) => (i + 1) % KNOW_HOW_TIPS.length)}
                          className="text-xs text-slate-500 hover:text-slate-800"
                          aria-label={tr("Tip successivo")}
                        >{tr("succ ›")}</button>
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </PopoverContent>
      </Popover>

      {/* Smart Document Import Modal — gestito dal FAB (lazy: carica al primo open) */}
      {smartImportOpen && (
        <Suspense fallback={null}>
          <SmartDocumentImportModal
            open={smartImportOpen}
            onOpenChange={setSmartImportOpen}
          />
        </Suspense>
      )}

      {/* Strumenti PDF (immagini→PDF, unisci/ruota/riordina) — lazy al primo open */}
      {pdfToolsOpen && (
        <Suspense fallback={null}>
          <PdfToolkitDialog open={pdfToolsOpen} onOpenChange={setPdfToolsOpen} />
        </Suspense>
      )}

      {/* Chat con Silvio inline (sheet laterale) — lazy: carica al primo open
          e poi resta montata (chatHasMounted) per non ricaricarsi ogni volta */}
      {chatHasMounted && (
        <Suspense fallback={null}>
          <SilvioChatSheet open={chatOpen} onOpenChange={setChatOpen} prefillDraft={chatPrefill} mode={mode} />
        </Suspense>
      )}
    </>
  );
}

// ─────────────────────────────────────────────────────────────────────────
// Sub-componente ActionCard
// ─────────────────────────────────────────────────────────────────────────
function ActionCard({
  icon: Icon,
  title,
  subtitle,
  compact = false,
  onClick,
}: {
  icon: typeof MessageSquare;
  title: string;
  subtitle: string;
  compact?: boolean;
  onClick: () => void;
}) {
  return (
    <motion.button
      type="button"
      onClick={onClick}
      className={`rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 ${compact ? "p-2" : "p-2.5"} text-left transition-colors`}
    >
      <Icon className={compact ? "h-3.5 w-3.5 mb-0.5" : "h-4 w-4 mb-1"} />
      <p className={`${compact ? "text-[11px]" : "text-xs"} font-semibold leading-tight text-slate-800`}>
        {title}
      </p>
      <p className="text-[9px] text-slate-500 leading-tight">{subtitle}</p>
    </motion.button>
  );
}

export default SilvioFAB;
