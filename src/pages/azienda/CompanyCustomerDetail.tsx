import { CalendarDays, Euro, FileText, HardHat, LifeBuoy, Wrench } from "lucide-react";
import { commessaModificata } from "@/lib/programmazione/aggiornaCalendario";
import { QuickContactSendDialog } from "@/components/contacts/QuickContactSendDialog";
import { useMemo, lazy, Suspense } from "react";
import { PlanimetrieAssociate } from "@/components/planimetrie/PlanimetrieAssociate";
import { Navigate, useParams, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft, Loader2, Mail, MapPin, Phone, Wand2,
  AlertTriangle, MoreHorizontal, Pencil, Plus,
  ClipboardList, FileSignature, Ticket,
} from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuTrigger, DropdownMenuSeparator, DropdownMenuLabel,
} from "@/components/ui/dropdown-menu";
// 2026-05-27 (perf fix 2): EmailComposeDialog + AppointmentDialog erano
// eager-imported ma vengono usati SOLO on-demand (click bottone). Importati
// con lazy() per togliere dal chunk principale del CustomerDetail.
import type { ComposeContext } from "@/pages/azienda/email/components/EmailComposeDialog";
const EmailComposeDialog = lazy(() =>
  import("@/pages/azienda/email/components/EmailComposeDialog").then((m) => ({ default: m.EmailComposeDialog }))
);
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { ContactCallHistory } from "@/components/telephony/ContactCallHistory";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { looksLikePhone, looksLikeFiscalCode, looksLikeEmail } from "@/lib/customerDataSanitizer";
import { useState } from "react";
import { NuovoContrattoClienteDialog } from "@/components/clients/NuovoContrattoClienteDialog";
import { ChiediASilvio } from "@/components/silvio/ChiediASilvio";
import { CustomerProfileCard } from "@/components/clients/CustomerProfileCard";
import DistanceFromBase from "@/components/customers/DistanceFromBase";
import { CustomerActivityTimeline } from "@/components/clients/CustomerActivityTimeline";
import { CustomerComposeBar } from "@/components/clients/CustomerComposeBar";
const AppointmentDialog = lazy(() =>
  import("@/components/appointments/AppointmentDialog").then((m) => ({ default: m.AppointmentDialog }))
);
import { queryKeys } from "@/lib/queryKeys";
import {
  CustomerBusinessTabs,
} from "@/components/clients/CustomerBusinessTabs";
import { RigaNumeri } from "@/components/clients/RigaNumeri";
import { TestataScheda } from "@/components/clients/TestataScheda";
import { AzioniContattoScheda, IconaScheda, linkWhatsApp } from "@/components/clients/AzioniContattoScheda";
import { AzioniPersonaTelefono } from "@/components/shared/ContattoTelefono";
import { linkNaviga } from "@/lib/crm/telefono";
import { AiCallButton } from "@/components/telephony/AiCallButton";
import { usePannelloDestro } from "@/hooks/usePannelloDestro";
import { ColonneScheda } from "@/components/clients/ColonneScheda";
import { type SezioneLaterale } from "@/components/clients/PannelloLateraleScheda";
import { VoceEliminaCliente } from "@/components/clients/VoceEliminaCliente";
import { useFeatureFlags } from "@/hooks/useFeatureFlags";
import { APPALTATORE_MODULE_FLAG } from "@/hooks/useAppaltatoreModule";
import { useSchermoStretto } from "@/hooks/useSchermoStretto";
import { emailVera, useComunicazioniScheda, useContattoCollegato } from "@/hooks/useComunicazioniScheda";
import { euro, oggiRoma, rateConResiduo, totaleDaIncassare, type SchedaCliente } from "@/lib/clienti/schedaCliente";
import { computiNonInElenco, leggiComputiDelCliente } from "@/lib/preventivi/computiDelCliente";
import { azioniSuggerite } from "@/lib/clienti/cosaFareAdesso";
import { CosaFareAdesso } from "@/components/clients/CosaFareAdesso";
import { useAnagraficaFiscaleCliente } from "@/hooks/useAnagraficaFiscaleCliente";
import { useUfficiPa } from "@/hooks/useUfficiPa";
import { etichettaTipoCliente } from "@/lib/clienti/clienteFiscale";
import { anagraficaEPa } from "@/lib/orders/riferimentiPa";
import { RiferimentiPaCliente } from "@/components/orders/riferimentiPa/RiferimentiPaCliente";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

interface CustomerProfile {
  id: string;
  first_name: string | null;
  last_name: string;
  email: string;
  phone: string | null;
  address: string | null;
  fiscal_code: string | null;
  vat_number: string | null;
  site_address: string | null;
  notes: string | null;
  company_id: string | null;
  created_at: string;
  salesperson_id: string | null;
  marketing_contact_id?: string | null;
  // Nuovi campi
  is_business: boolean | null;
  business_name: string | null;
  city: string | null;
  postal_code: string | null;
  province: string | null;
  country: string | null;
  site_city: string | null;
  site_postal_code: string | null;
  site_province: string | null;
  customer_type: string | null;
}

/** Le sezioni della colonna destra: prima il lavoro e i soldi, poi chi è, poi il resto. */
const SEZIONI: SezioneLaterale[] = [
  { key: "ordini", icona: HardHat, label: "Commesse" },
  { key: "rate", icona: Euro, label: "Rate / Scadenzario", corto: "Rate" },
  { key: "preventivi", icona: FileSignature, label: "Preventivi" },
  { key: "documenti", icona: FileText, label: "Documenti / Fatture", corto: "Documenti" },
  { key: "assistenza", icona: LifeBuoy, label: "Assistenza" },
  { key: "interventi", icona: Wrench, label: "Interventi" },
  { key: "appuntamenti", icona: CalendarDays, label: "Appuntamenti" },
  { key: "email", icona: Mail, label: "Email" },
];

export default function CompanyCustomerDetail() {
  const tr = useT();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { effectiveCompany, user, role, viewAsUserId } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  // 2026-05-26: compose email dialog integrato (richiesta utente "vorrei che
  // potessi inviare email anche da qui"). Apre con destinatario pre-popolato
  // a customer.email.
  const [contactOpen, setContactOpen] = useState(false);
  const [composeOpen, setComposeOpen] = useState(false);
  const [nuovoContratto, setNuovoContratto] = useState(false);
  const [chiamataAi, setChiamataAi] = useState(false);
  const [composeContext, setComposeContext] = useState<ComposeContext>({ mode: "new" });
  // La sezione aperta nella colonna destra: si parte dalle commesse, cioè da cosa ha in corso.
  const [sezione, setSezione] = useState("ordini");
  const [destraAperta, setDestraAperta] = usePannelloDestro();
  // 2026-05-27 (richiesta utente "popup appuntamento"): apre AppointmentDialog
  // come modale invece di navigate /calendario. Pre-popolato con dati cliente
  // (address/city/province) e order_id del primo ordine (se esiste).
  const [appointmentDialogOpen, setAppointmentDialogOpen] = useState(false);
  const schermoStretto = useSchermoStretto();
  // Un committente ha la sua scheda: ci si arriva anche da ricerca, fatture e
  // conversazioni, che conoscono soltanto questo indirizzo.
  const { isFeatureEnabled, isLoading: flagInCaricamento } = useFeatureFlags();
  const moduloAppaltatori = isFeatureEnabled(APPALTATORE_MODULE_FLAG);

  // ── Core customer data ──────────────────────────────────────────────────────
  const { data: customer, isLoading, isError: customerError, refetch: refetchCustomer } = useQuery({
    queryKey: ["company-customer-detail", id, effectiveCompany?.id, user?.id, role, viewAsUserId],
    queryFn: async () => {
      if (!effectiveCompany?.id) throw new Error("Azienda non trovata");
      const query = supabase
        .from("profiles")
        .select("id, first_name, last_name, email, phone, address, fiscal_code, vat_number, site_address, notes, company_id, created_at, salesperson_id, marketing_contact_id, is_business, business_name, city, postal_code, province, country, site_city, site_postal_code, site_province, customer_type")
        .eq("id", id!)
        .eq("company_id", effectiveCompany.id);
      // maybeSingle: un cliente inesistente ritorna null (→ "non trovato") invece
      // di lanciare PGRST116, così un vero errore DB/RLS resta distinguibile.
      const { data, error } = await query.maybeSingle();
      if (error) throw error;
      return data as unknown as CustomerProfile | null;
    },
    enabled: !!id && !!effectiveCompany?.id,
  });

  // ── Tutto quello che serve alla scheda, in una lettura (23/10/2026) ───────
  // Prima erano nove richieste separate (commesse, anagrafica fiscale, fatture,
  // preventivi, ticket, interventi, appuntamenti, rate, da incassare): ognuna
  // ripreparava le regole di accesso, oltre 200 ms a tabella. La funzione
  // scheda_cliente le legge con i permessi di chi guarda e prepara una volta.
  const { data: scheda, error: schedaError, isLoading: schedaLoading, refetch: refetchScheda } = useQuery({
    queryKey: ["scheda-cliente", id, effectiveCompany?.id, user?.id, role, viewAsUserId, customer?.marketing_contact_id ?? null],
    enabled: !!id && !!effectiveCompany?.id && !!customer,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const lettura = (supabase as any).rpc("scheda_cliente", { p_customer_id: id, p_company_id: effectiveCompany!.id });
      // I preventivi fatti col computo non stanno in `quotes` finché non parte la firma (28/12/2026).
      const [{ data, error }, computi] = await Promise.all([
        lettura,
        leggiComputiDelCliente(effectiveCompany!.id, id!, customer?.marketing_contact_id).catch((e: unknown): null => { console.error("Computi del cliente non letti", e); return null; }),
      ]);
      if (error) throw new Error("Non riesco a leggere commesse, fatture e preventivi del cliente: riprova tra poco.");
      const letta = (data ?? null) as SchedaCliente | null;
      if (!letta) return null;
      const elenco = letta.preventivi ?? [];
      return {
        ...letta,
        computiNonLetti: computi === null,
        preventivi: [...elenco, ...computiNonInElenco(computi ?? [], elenco)].sort((a, b) => (a.created_at < b.created_at ? 1 : -1)),
      };
    },
  });
  const orders = scheda?.ordini ?? [];
  const anagraficaCollegata = scheda?.anagrafica ?? null;
  const fattureCliente = scheda?.fatture ?? [];
  const preventivi = scheda?.preventivi ?? [];
  const tickets = scheda?.ticket ?? [];
  const rapportini = scheda?.interventi ?? [];
  const appuntamenti = scheda?.appuntamenti ?? [];
  const rate = useMemo(() => rateConResiduo(scheda), [scheda]);
  const daIncassare = useMemo(() => totaleDaIncassare(scheda), [scheda]);
  const azioni = useMemo(() => azioniSuggerite({ rate, preventivi, tickets }, oggiRoma()), [rate, preventivi, tickets]);

  const {
    emailConversazioni: emailConversationsForTimeline,
    messaggi: conversazioniMessaggi,
    note: diaryMessagesForTimeline,
    invii: inviiEmailScheda,
    chiamate: chiamateScheda,
  } = useComunicazioniScheda(id, effectiveCompany?.id, customer?.email, customer?.marketing_contact_id);
  const { data: linkedContact, isError: erroreCRM, refetch: riprovaCRM } = useContattoCollegato(customer?.marketing_contact_id);

  // Il tipo fiscale vero (Privato, Azienda, PA, Estero) e, per un ente, i suoi uffici:
  // la testata e i riferimenti d'appalto lo leggono da qui, non da profiles.is_business.
  const { data: anaFiscale } = useAnagraficaFiscaleCliente(customer?.id);
  const clientePa = anagraficaEPa(anaFiscale);
  const { tutti: ufficiPa } = useUfficiPa(clientePa ? anaFiscale?.id : null);
  const nomiUffici = useMemo(() => Object.fromEntries(ufficiPa.map((u) => [u.id, u.descrizione])), [ufficiPa]);

  // ── Computed values ──────────────────────────────────────────────────────────
  const orderCount = orders.length;
  // Commesse tutte senza importo: chi guarda non può vederlo. «—», non «€ 0» (24/12/2026).
  const totalOrderValue = orderCount > 0 && orders.every((o) => o.total_amount == null) ? null
    : orders.reduce((s, o) => s + Number(o.total_amount || 0), 0);

  // ── Name helpers + dataIssues + sanitizeMutation ────────────────────────────
  // IMPORTANTE: questi hooks DEVONO stare sopra i `return` condizionali (loading
  // / not-found) per rispettare le Rules of Hooks di React. Prima erano dopo e
  // causavano "Rendered more hooks than during the previous render" al primo
  // transitorio customer undefined → customer definito.
  const first = (customer?.first_name || "").trim();
  const last = (customer?.last_name || "").trim();
  const biz = (customer?.business_name || "").trim();
  const isFirstPlaceholder = first === "—" || first === "-" || first === "";
  const isLastPlaceholder = last === "—" || last === "-" || last === "";
  const fullName = useMemo(() => {
    if (!customer) return "";
    if (customer.is_business && biz) return biz;
    const f = isFirstPlaceholder ? "" : first;
    const l = isLastPlaceholder ? "" : last;
    const joined = `${f} ${l}`.trim();
    return joined || "(senza nome)";
  }, [customer, biz, first, last, isFirstPlaceholder, isLastPlaceholder]);
  const referentName = useMemo(() => {
    if (!customer?.is_business) return null;
    const f = isFirstPlaceholder ? "" : first;
    const l = isLastPlaceholder ? "" : last;
    const joined = `${f} ${l}`.trim();
    return joined || null;
  }, [customer, first, last, isFirstPlaceholder, isLastPlaceholder]);

  // Detect dati problematici: nome/cognome è un numero, CF o email
  const dataIssues = useMemo(() => {
    const issues: Array<{ field: "first_name" | "last_name"; value: string; kind: string; label: string }> = [];
    if (!customer) return issues;
    if (first && looksLikePhone(first)) {
      issues.push({ field: "first_name", value: first, kind: "phone", label: "Il nome è un numero di telefono" });
    }
    if (last && looksLikePhone(last)) {
      issues.push({ field: "last_name", value: last, kind: "phone", label: "Il cognome è un numero di telefono" });
    }
    if (first && looksLikeFiscalCode(first)) {
      issues.push({ field: "first_name", value: first, kind: "fiscal_code", label: "Il nome è un CF/P.IVA" });
    }
    if (last && looksLikeFiscalCode(last)) {
      issues.push({ field: "last_name", value: last, kind: "fiscal_code", label: "Il cognome è un CF/P.IVA" });
    }
    if (first && looksLikeEmail(first)) {
      issues.push({ field: "first_name", value: first, kind: "email", label: "Il nome è un'email" });
    }
    return issues;
  }, [customer, first, last]);

  const customerId = customer?.id;
  const sanitizeMutation = useMutation({
    mutationFn: async () => {
      if (!customerId) throw new Error("Cliente non disponibile");
      const { data, error } = await supabase.rpc("sanitize_customer_profile" as never, {
        p_customer_id: customerId,
      } as never);
      if (error) throw error;
      return data as unknown as { changed: boolean; fixes: string[]; error?: string };
    },
    onSuccess: (data) => {
      if (data?.error) {
        toast({ title: tr("Errore"), description: data.error, variant: "destructive" });
        return;
      }
      if (!data?.changed) {
        toast({ title: tr("Nessuna correzione applicata"), description: tr("I dati sono già coerenti.") });
        return;
      }
      toast({
        title: tr("Correzioni applicate"),
        description: (data.fixes ?? []).join(" · ") || tr("Dati del cliente sistemati."),
      });
      if (customerId) {
        queryClient.invalidateQueries({ queryKey: ["company-customer-detail", customerId] });
        queryClient.invalidateQueries({ queryKey: queryKeys.customersList.all });
      }
      refetchCustomer();
    },
    onError: (e) => {
      toast({
        title: tr("Errore"),
        description: e instanceof Error ? e.message : tr("Impossibile correggere i dati"),
        variant: "destructive",
      });
    },
  });

  // ── Loading / not found ──────────────────────────────────────────────────────
  if (isLoading || (customer?.customer_type === "appaltatore" && flagInCaricamento)) {
    return (
      <div className="space-y-5">
        <div className="flex items-center gap-3">
          <Skeleton className="h-12 w-12 shrink-0 rounded-full" />
          <div className="space-y-2">
            <Skeleton className="h-6 w-48" />
            <Skeleton className="h-4 w-32" />
          </div>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <Skeleton className="h-48 w-full rounded-xl" />
          <Skeleton className="h-48 w-full rounded-xl" />
        </div>
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  if (customerError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>{tr("Impossibile caricare il cliente")}</AlertTitle>
        <AlertDescription className="space-y-3">
          <p>{tr("La lettura non è riuscita. Riprova oppure torna all’elenco clienti.")}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" aria-label={tr("Riprova caricamento cliente")} onClick={() => void refetchCustomer()}>{tr("Riprova")}</Button>
            <Button variant="outline" onClick={() => navigate("/azienda/clienti")}>{tr("Torna ai clienti")}</Button>
          </div>
        </AlertDescription>
      </Alert>
    );
  }

  if (!customer) {
    // 2026-05-26 (audit fix P1): dead-end mobile risolto. Prima il back arrow
    // era `hidden md:inline-flex` → mobile senza modo di tornare alla lista
    // se il cliente non esisteva più. Ora mostro empty state esplicita con
    // CTA visibile su tutti i breakpoint.
    return (
      <div className="flex min-h-[400px] flex-col items-center justify-center text-center p-6">
        <div className="rounded-full bg-orange-50 p-4 mb-4">
          <AlertTriangle className="h-8 w-8 text-orange-600" />
        </div>
        <h2 className="text-xl font-semibold text-slate-900">{tr("Cliente non trovato")}</h2>
        <p className="mt-2 text-sm text-muted-foreground max-w-sm">
          {tr("Il cliente che cerchi non esiste più, oppure non hai più i permessi per visualizzarlo.")}
        </p>
        <Button onClick={() => navigate("/azienda/clienti")} className="mt-6 gap-2">
          <ArrowLeft className="h-4 w-4" />
          {tr("Torna ai clienti")}
        </Button>
      </div>
    );
  }

  if (customer.customer_type === "appaltatore" && moduloAppaltatori) {
    return <Navigate to={`/azienda/committenti/${customer.id}`} replace />;
  }

  // 2026-05-26: header restyle ispirato alla pagina Contatti (MarketingContactDetail).
  // Pattern: back arrow + avatar + nome/badge + chip info + bottoni quick action a
  // destra (Chiama / Email / WhatsApp / Appuntamento) + Elimina.
  const customerEmailClean = emailVera(customer.email);
  const customerInitials = (fullName.match(/\b\w/g) ?? []).slice(0, 2).join("").toUpperCase() || "?";
  const waHref = linkWhatsApp(customer.phone);

  // Il sollecito già scritto, da leggere e cambiare prima di mandarlo.
  const apriSollecito = (oggetto: string, testo: string) => {
    const html = testo.split("\n\n").map((p) => `<p>${p.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\n/g, "<br>")}</p>`).join("");
    setComposeContext({ mode: "new", initialTo: customerEmailClean ? [customerEmailClean] : undefined, initialSubject: oggetto, initialBodyHtml: html, storicoScheda: true });
    setComposeOpen(true);
  };

  const openCompose = () => {
    setComposeContext({
      mode: "new",
      initialTo: customerEmailClean ? [customerEmailClean] : undefined,
      initialSubject: undefined,
      storicoScheda: true,
    });
    setComposeOpen(true);
  };

  // 2026-05-27 (richiesta utente: "rendi la pagina cliente coerente con
  // la pagina contatti marketing"): hero stile MarketingContactDetail.
  //  - background bianco/card (non più gradient blue/orange "loud")
  //  - h1 text-xl (non 2xl)
  //  - email button violet (standard marketing), WhatsApp emerald-100
  //  - dropdown "..." per azioni secondarie (Crea ordine/preventivo/
  //    ticket/appuntamento + Elimina) invece di pannello "CREA PER..."
  //  - KPI cards rounded-lg border bg-card (non più pastello pieno)
  //    con header label + icon corner + value + subtext muted
  // Gli stati veri dei ticket (aperto, in_lavorazione, risolto, chiuso…): prima
  // si escludevano «closed» e «resolved», che non esistono, e contavano tutti.
  const TICKET_CHIUSI = new Set(["risolto", "chiuso", "annullato", "preventivo_rifiutato", "closed", "resolved"]);
  const openTickets = tickets.filter((t) => !TICKET_CHIUSI.has(String(t.status ?? ""))).length;
  const PREVENTIVI_IN_ATTESA = new Set(["in_corso", "inviata", "inviato", "visualizzata", "visualizzato", "sent"]);
  const preventiviInAttesa = preventivi.filter((p) => PREVENTIVI_IN_ATTESA.has(String(p.status ?? ""))).length;
  const preventiviInBozza = preventivi.filter((p) => p.status === "bozza").length;
  const apri = (chiave: string) => {
    setSezione(chiave);
    if (!schermoStretto) setDestraAperta(true);
    if (schermoStretto) requestAnimationFrame(() => document.getElementById("sezioni-cliente")?.scrollIntoView?.({ behavior: "smooth", block: "start" }));
  };

  const vociCrea = <>
                <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                  {tr("Crea per questo cliente")}
                </DropdownMenuLabel>
                <DropdownMenuItem onClick={() => navigate(`/azienda/ordini/nuovo?customer_id=${customer.id}&customer_name=${encodeURIComponent(fullName)}`)}>
                  <ClipboardList className="h-3.5 w-3.5 mr-2" /> {tr("Nuovo ordine")}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setNuovoContratto(true)}>
                  <FileSignature className="h-3.5 w-3.5 mr-2" /> {tr("Nuovo contratto")}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => navigate(`/azienda/marketing/preventivi/nuovo?customer_id=${customer.id}&customer_name=${encodeURIComponent(fullName)}`)}>
                  <FileSignature className="h-3.5 w-3.5 mr-2" /> {tr("Nuovo preventivo")}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => navigate(`/azienda/assistenza/nuovo?customer_id=${customer.id}&customer_name=${encodeURIComponent(fullName)}`)}>
                  <Ticket className="h-3.5 w-3.5 mr-2" /> {tr("Nuovo ticket")}
                </DropdownMenuItem>
  </>;

  return (
    <div className="space-y-3">
      {contactOpen && <QuickContactSendDialog key={customer.id} open={contactOpen} onOpenChange={setContactOpen}
        companyWhatsappContext={{type: "customer", id: customer.id}} contactId={customer.marketing_contact_id}
        name={fullName} phone={customer.phone} email={customerEmailClean} defaultChannel={customerEmailClean ? "email" : "whatsapp"} />}
      {/* ───── Hero header stile MarketingContactDetail ───── */}
      <div className="rounded-xl border bg-card p-3 max-md:contents">
        <TestataScheda
          onIndietro={() => navigate("/azienda/clienti")}
          etichettaIndietro={tr("Torna ai clienti")}
          iniziali={customerInitials}
          nome={fullName}
          tipo={
            <>
              <Badge variant="outline" className="h-5 shrink-0 px-1.5 text-[10px]" data-testid="tipo-cliente-testata">
                {anaFiscale ? etichettaTipoCliente(anaFiscale.tipo_cliente) : customer.is_business ? "Azienda" : "Privato"}
              </Badge>
              {!customer.is_business && isFirstPlaceholder && isLastPlaceholder && !biz && (
                <span className="truncate text-xs font-normal text-muted-foreground">{tr("(anagrafica da completare)")}</span>
              )}
            </>
          }
          menu={
              <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0" aria-label={tr("Altre azioni")}>
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => setContactOpen(true)}>
                  <Mail className="h-3.5 w-3.5 mr-2" /> {tr("Contatta")}
                </DropdownMenuItem>
                {customer.phone && (
                  <>
                    <DropdownMenuItem onClick={() => setChiamataAi(true)}>
                      <Phone className="h-3.5 w-3.5 mr-2" /> {tr("Chiama con agente AI")}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                  </>
                )}
                <VoceEliminaCliente id={customer.id} commesse={orderCount} disabled={!scheda || Boolean(schedaError)} />
              </DropdownMenuContent>
            </DropdownMenu>
          }
          azioniTelefono={<ChiediASilvio ask={`Analizza il cliente ${fullName}: commesse/lavori, fatturato, crediti aperti, preventivi in corso e prossime azioni consigliate. Cosa devo sapere?`} />}
          nuovoTelefono={
            <DropdownMenu>
              <DropdownMenuTrigger asChild><Button aria-label={tr("Crea per questo cliente")} /></DropdownMenuTrigger>
              <DropdownMenuContent align="end">{vociCrea}</DropdownMenuContent>
            </DropdownMenu>
          }
          contatti={
            <>
              {referentName && <span>{tr("Referente:")} <span className="font-medium text-foreground">{referentName}</span></span>}
              {customerEmailClean && (
                <a href={`mailto:${customerEmailClean}`} className="inline-flex min-w-0 max-w-full items-center gap-1 transition-colors hover:text-primary">
                  <Mail className="h-3 w-3 shrink-0" />
                  <span className="truncate">{customerEmailClean}</span>
                </a>
              )}
              {customer.phone && (
                <a href={`tel:${customer.phone}`} className="inline-flex items-center gap-1 whitespace-nowrap transition-colors hover:text-primary">
                  <Phone className="h-3 w-3 shrink-0" />
                  {customer.phone}
                </a>
              )}
              {(customer.city || customer.address) && (
                <span className="inline-flex items-center gap-1"><MapPin className="h-3 w-3 shrink-0" />{customer.city || customer.address}</span>
              )}
              <DistanceFromBase address={customer.address} city={customer.city} province={customer.province} className="text-xs" />
            </>
          }
          azioni={
            <>
              <IconaScheda etichetta={tr("Chiedi a Silvio")}>
                <ChiediASilvio
                  soloIcona
                  size="icon"
                  className="h-9 w-9"
                  ask={`Analizza il cliente ${fullName}: commesse/lavori, fatturato, crediti aperti, preventivi in corso e prossime azioni consigliate. Cosa devo sapere?`}
                />
              </IconaScheda>
              <AzioniContattoScheda
                telefono={customer.phone ?? null}
                nome={fullName}
                contactId={customer.marketing_contact_id ?? undefined}
                email={customerEmailClean}
                onEmail={openCompose}
                onAppuntamento={() => setAppointmentDialogOpen(true)}
              />
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" className="ml-1 h-9 gap-1.5" aria-label={tr("Crea per questo cliente")}><Plus className="h-4 w-4" />{tr("Nuovo")}</Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">{vociCrea}</DropdownMenuContent>
              </DropdownMenu>
            </>
          }
        />
        <NuovoContrattoClienteDialog aperto={nuovoContratto} onChiudi={() => setNuovoContratto(false)} clienteId={customer.id} nomeCliente={fullName} />
        {customer.phone && (
          <AiCallButton senzaPulsante aperto={chiamataAi} onAperto={setChiamataAi} phone={customer.phone} contactId={customer.marketing_contact_id ?? undefined} contactName={fullName} />
        )}

        {/* Quick action mobile (sotto l'header) */}
        <AzioniPersonaTelefono
          className="mt-2 md:hidden"
          telefono={customer.phone}
          email={customerEmailClean}
          naviga={linkNaviga({ via: customer.address, citta: customer.city, cap: customer.postal_code, provincia: customer.province })
            ?? linkNaviga({ via: customer.site_address, citta: customer.site_city, cap: customer.site_postal_code, provincia: customer.site_province })}
          onEmail={openCompose}
          onAppuntamento={() => setAppointmentDialogOpen(true)}
        />

        {(schedaError || (!scheda && !schedaLoading)) && (
          <Alert variant="destructive" className="mt-3">
            <AlertTitle>{tr("Impossibile caricare il riepilogo cliente")}</AlertTitle>
            <AlertDescription className="space-y-2">
              <p>{scheda ? tr("I numeri già caricati restano visibili, ma potrebbero non essere aggiornati.") : tr("I numeri del cliente non sono disponibili. Riprova il caricamento.")}</p>
              <Button variant="outline" size="sm" aria-label={tr("Riprova riepilogo cliente")} onClick={() => void refetchScheda()}>{tr("Riprova")}</Button>
            </AlertDescription>
          </Alert>
        )}
        {/* Stesso posto dei numeri: quando arrivano la pagina non si sposta. */}
        {!scheda && schedaLoading && <><p role="status" className="sr-only">{tr("Caricamento riepilogo cliente…")}</p><Skeleton className="mt-2 h-10 w-full rounded-lg md:h-12" /></>}
        {scheda && <>
        {/* Cinque numeri che dicono come sta il cliente; ognuno apre il suo pannello. */}
        <RigaNumeri
          className="mt-2"
          numeri={[
            { label: tr("Commesse"), value: orderCount, sub: orderCount === 0 ? tr("Nessuna commessa") : tr("l'ultima del {data}", { data: new Date(orders[0].created_at).toLocaleDateString(intlCampo()) }), onClick: () => apri("ordini") },
            { label: tr("Valore lavori"), value: totalOrderValue === null ? "—" : euro(totalOrderValue), sub: tr("IVA esclusa"), onClick: () => apri("ordini") },
            {
              label: tr("Da incassare"),
              value: daIncassare ? euro(daIncassare.totale) : "—",
              sub: !daIncassare ? (orderCount === 0 ? tr("IVA inclusa") : tr("Importi non visibili con i tuoi permessi"))
                : daIncassare.totale === 0 ? tr("Tutto incassato")
                : daIncassare.scaduto > 0 ? tr("di cui {importo} scaduti", { importo: euro(daIncassare.scaduto) })
                : tr("IVA inclusa · niente di scaduto"),
              tono: daIncassare?.scaduto ? "rosso" : undefined,
              onClick: () => apri("rate"),
            },
            { label: tr("Preventivi"), value: scheda.computiNonLetti ? "—" : preventivi.length, sub: scheda.computiNonLetti ? tr("Non riesco a leggere i preventivi: riprova tra poco.") : preventivi.length === 0 ? tr("Nessun preventivo") : preventiviInAttesa > 0 ? tr("{n} in attesa di risposta", { n: preventiviInAttesa }) : preventiviInBozza > 0 ? tr("{n} in bozza", { n: preventiviInBozza }) : tr("nessuno in attesa"), onClick: () => apri("preventivi") },
            { label: tr("Assistenza aperta"), value: openTickets, sub: tickets.length > 0 ? tr("su {n} richieste", { n: tickets.length }) : tr("Nessuna richiesta"), onClick: () => apri("assistenza") },
          ]}
        />
        <CosaFareAdesso
          azioni={azioni}
          cliente={fullName}
          azienda={effectiveCompany?.name ?? ""}
          email={customerEmailClean}
          telefono={customer.phone ?? null}
          waHref={waHref}
          onEmail={apriSollecito}
          onApri={apri}
        />
        </>}
      </div>

      {/* ───── Banner data hygiene ───── */}
      {dataIssues.length > 0 && (
        <Alert variant="default" className="border-orange-200 bg-orange-50/60 dark:border-orange-900/50 dark:bg-orange-950/20">
          <AlertTriangle className="h-4 w-4 text-orange-600" />
          <AlertTitle className="text-orange-800 dark:text-orange-300">{tr("Anagrafica da correggere")}</AlertTitle>
          <AlertDescription className="text-orange-800 dark:text-orange-200 space-y-2">
            <ul className="list-disc pl-4 text-xs space-y-0.5">
              {dataIssues.map((iss, i) => (
                <li key={i}>
                  {tr(iss.label)}: <code className="px-1 rounded bg-orange-100 dark:bg-orange-900/30 font-mono">{iss.value}</code>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2 pt-1">
              <Button
                size="sm"
                variant="outline"
                                onClick={() => sanitizeMutation.mutate()}
                disabled={sanitizeMutation.isPending}
              >
                {sanitizeMutation.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                ) : (
                  <Wand2 className="h-3.5 w-3.5 mr-1.5" />
                )}
                {tr("Sistema automaticamente")}
              </Button>
              <p className="text-xs self-center">
                {tr("Oppure usa")} <Pencil className="h-3 w-3 inline -mt-0.5" /> {tr("per modificare a mano.")}
              </p>
            </div>
          </AlertDescription>
        </Alert>
      )}

      <PlanimetrieAssociate companyId={effectiveCompany?.id} tipo="cliente" schedaId={customer.id} nascondiSeVuoto />
        <ColonneScheda
          className="lg:h-[max(30rem,calc(100dvh-18.5rem))]"
          id="sezioni-cliente"
          attiva={sezione}
          onCambia={setSezione}
          aperto={destraAperta}
          onAperto={setDestraAperta}
          sezioni={SEZIONI.map((s) => ({
            ...s,
            conteggio: {
              ordini: orders.length, preventivi: preventivi.length, assistenza: tickets.length,
              interventi: rapportini.length, documenti: fattureCliente.length,
              appuntamenti: appuntamenti.length, rate: rate.length,
            }[s.key],
          }))}
          diario={
            <>
          {/* Wrapper flex-1 min-h-0: la timeline (h-full) scrolla qui dentro,
              lasciando il composer fisso in basso (come UnifiedContactTimeline). */}
          <div className="flex-1 min-h-0 overflow-hidden">
            <CustomerActivityTimeline
              customerId={customer.id}
              orders={orders}
              tickets={tickets}
              appuntamenti={appuntamenti}
              fatture={fattureCliente}
              emailConversations={emailConversationsForTimeline as unknown as Parameters<typeof CustomerActivityTimeline>[0]["emailConversations"]}
              diaryMessages={diaryMessagesForTimeline}
              messaggi={conversazioniMessaggi}
              invii={inviiEmailScheda}
              preventivi={preventivi}
              chiamate={chiamateScheda}
              customerCreatedAt={customer.created_at}
            />
          </div>
          <CustomerComposeBar
            customerId={customer.id}
            customerEmail={customerEmailClean}
            customerPhone={customer.phone ?? null}
          />
            </>
          }
          anagrafica={
            <>
              <CustomerProfileCard riprovaCRM={erroreCRM ? () => void riprovaCRM() : undefined}
                customer={customer}
                linkedContact={linkedContact}
                onSaved={() => refetchCustomer()}
                dopoDatiFattura={scheda ? (
                  <RiferimentiPaCliente commesse={orders} clientePa={clientePa} nomiUffici={nomiUffici} />
                ) : null}
              />
              {/* Storico chiamate sincronizzato (centralino + AI) */}
              <ContactCallHistory
                customerId={customer.id}
                contactId={customer.marketing_contact_id ?? undefined}
                phone={customer.phone}
                name={fullName}
                showActions={false}
              />
            </>
          }
        >
          {/* Senza il riepilogo gli elenchi vuoti direbbero «nessuna commessa»: si dice che non sono stati letti. */}
          {!scheda ? (
            schedaLoading
              ? <div className="space-y-2 p-1"><Skeleton className="h-14 w-full" /><Skeleton className="h-14 w-full" /></div>
              : <p className="p-2 text-sm text-muted-foreground">{tr("I numeri del cliente non sono disponibili. Riprova il caricamento.")}</p>
          ) : <CustomerBusinessTabs
            customerId={customer.id}
            companyId={effectiveCompany?.id ?? ""}
            customerFullName={fullName}
            customerEmail={customerEmailClean}
            orders={orders}
            preventivi={preventivi}
            preventiviNonLetti={scheda.computiNonLetti}
            tickets={tickets}
            rapportini={rapportini}
            fatture={fattureCliente}
            appuntamenti={appuntamenti}
            rate={rate}
            anagraficaCollegata={anagraficaCollegata ?? null}
            defaultTab={sezione}
            onCreateAppointment={() => setAppointmentDialogOpen(true)}
          />}
        </ColonneScheda>

      {/* 2026-05-27 (perf): dialog lazy-loaded → Suspense wrapper.
          Renderizzato solo quando open=true grazie alla guard `composeOpen`
          / `appointmentDialogOpen`, così evitiamo il fetch del chunk anche
          al primo click se non serve. */}
      {composeOpen && (
        <Suspense fallback={null}>
          <EmailComposeDialog
            open={composeOpen}
            onOpenChange={setComposeOpen}
            context={composeContext}
            companyIdOverride={effectiveCompany?.id}
          />
        </Suspense>
      )}

      {appointmentDialogOpen && (
        <Suspense fallback={null}>
          <AppointmentDialog
            open={appointmentDialogOpen}
            onOpenChange={setAppointmentDialogOpen}
            defaultTitle={`Appuntamento ${fullName}`}
            defaultOrderId={orders[0]?.id}
            showOrderSelect
            defaultAddress={customer.site_address || customer.address || null}
            defaultCity={customer.site_city || customer.city || null}
            defaultProvince={customer.site_province || customer.province || null}
            onSaved={() => {
              setAppointmentDialogOpen(false);
              queryClient.invalidateQueries({ queryKey: ["scheda-cliente", id, effectiveCompany?.id, user?.id, role, viewAsUserId] });
              commessaModificata(queryClient, effectiveCompany?.id);
              queryClient.invalidateQueries({ queryKey: queryKeys.calendarOrders.all });
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
