import { useIsMobile } from "@/hooks/use-mobile";
import { TestataScheda } from "@/components/orders/TestataScheda";
import { areaOperativa, listaAreeOperative } from "@/components/shared/stileSchedaOperativa";
import { leggiPagine } from "@/lib/manutenzione/storico";
import { lazy, Suspense, useState } from "react";
import { useParams, useNavigate, useSearchParams, Link } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useTicketsAuthorization } from "@/hooks/useTicketsAuthorization";
import { useInterventiAuthorization } from "@/hooks/useInterventiAuthorization";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { TicketPagamentoCard } from "@/components/tickets/TicketPagamentoCard";
import { TicketMerceCard } from "@/components/tickets/TicketMerceCard";
import { TicketMaterialiUsati } from "@/components/tickets/TicketMaterialiUsati";
import { TicketFattureFornitori } from "@/components/tickets/TicketFattureFornitori";
import { TicketContoEconomico } from "@/components/tickets/TicketContoEconomico";
import { ContoEconomicoConFatture, CostiFattureIntervento } from "@/components/tickets/CostiFattureIntervento";
import { OrderWorkspaceNav } from "@/components/orders/OrderWorkspaceNav";
import { MATERIALI_VIEWS, COSTI_VIEWS } from "@/lib/orders/detailNavigation";
import { TicketRichiamiCard } from "@/components/tickets/TicketRichiamiCard";
import { TicketCostiCard } from "@/components/tickets/TicketCostiCard";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { CampoIndirizzo } from "@/components/shared/CampoIndirizzo";
import { EntityCustomFieldsSection } from "@/components/shared/EntityCustomFieldsSection";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import {
  ArrowLeft, Package, User, Mail, Phone, MapPin, Clock, CalendarPlus, MessageCircle,
  AlertCircle, RefreshCw, Save, ChevronDown, Wrench, Loader2, CheckCircle2,
  LifeBuoy, AlertTriangle, Sparkles, ListChecks, LayoutDashboard, Wallet, Receipt,
} from "lucide-react";
import { AppointmentDialog } from "@/components/appointments/AppointmentDialog";
import { QuickContactSendDialog } from "@/components/contacts/QuickContactSendDialog";
import {
  formatRelativeTime,
  getTicketStatusColor,
  getTicketStatusLabel,
  getTicketPriorityColor,
  getTicketPriorityLabel,
} from "@/lib/formatters";
import {
  Select, SelectContent, SelectItem,
  SelectTrigger, SelectValue, SelectGroup, SelectLabel } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { TicketAIActivity } from "@/components/tickets/TicketAIActivity";
import { LinkedTasks } from "@/components/tasks/LinkedTasks";
import { PlaybookEditorDialog } from "@/components/orders/PlaybookEditorDialog";
import { applyPlaybookToTicket } from "@/lib/ticketPlaybook";
import { TicketAttachments } from "@/components/tickets/TicketAttachments";
import { RapportiniIntervento } from "@/components/tickets/RapportiniIntervento";
import type { TicketDetail as TicketDetailType } from "@/types/tickets";
import { chiudeUnaVisita, proponiVisitaFatta } from "@/lib/manutenzione/visitaDaSegnare";
import { useTicketMessages } from "@/hooks/useTicketMessages";
import { SUPPORT_PRIORITIES, TICKET_STATI, TICKET_FASI } from "@/types/tickets";
import { calcolaFermo, CLASSI_FERMO } from "@/lib/assistenzaSla";
import { dataOraRoma, istanteRoma } from "@/lib/manutenzione/agenda";
import { emailVera } from "@/lib/preventivatore/selezionaCliente";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

type CampiIntervento = {
  indirizzo: string;
  data: string;
  durata: string;
  note: string;
};
type LetturaTicket = { eq: (campo: string, valore: string) => LetturaTicket; single: () => PromiseLike<{ data: unknown; error: Error | null }> };

const NuovaAttivita = lazy(()=>import("@/components/tasks/TaskDialog").then(m=>({default:m.TaskDialog})));
const LavorazioniAssistenza = lazy(() => import("@/components/tickets/LavorazioniAssistenza").then((m) => ({ default: m.LavorazioniAssistenza })));
const RendicontiGiornalieri = lazy(() => import("@/components/orders/RendicontiGiornalieri").then((m) => ({ default: m.RendicontiGiornalieri })));
const RendicontoAssistenza = lazy(() => import("@/components/tickets/RendicontoAssistenza").then((m) => ({ default: m.RendicontoAssistenza })));
const OfferteCommessa = lazy(() => import("@/components/orders/OrderRichiesteOfferta").then((m) => ({ default: m.OrderRichiesteOfferta })));
const BolleCommessa = lazy(() => import("@/components/orders/OrderDocumentiFornitore").then((m) => ({ default: m.OrderBolleDdtCard })));
const MaterialiCommessa = lazy(() => import("@/components/orders/materiali/MaterialiPerFase").then((m) => ({ default: m.MaterialiPerFase })));
const UsciteCommessa = lazy(() => import("@/components/orders/QuadroPagamentiCommessa").then((m) => ({ default: m.UsciteCommessa })));
const ArticoliAssistenza = lazy(() => import("@/components/tickets/ArticoliAssistenza").then((m) => ({ default: m.ArticoliAssistenza })));
const RichiesteOffertaAssistenza = lazy(() => import("@/components/tickets/RichiesteOffertaAssistenza").then((m) => ({ default: m.RichiesteOffertaAssistenza })));
const BolleAssistenza = lazy(() => import("@/components/tickets/BolleAssistenza").then((m) => ({ default: m.BolleAssistenza })));

export default function TicketDetail() {
  const { id } = useParams<{ id: string }>();
  const { effectiveCompany } = useAuth();
  return <SchedaTicket key={`${effectiveCompany?.id ?? ""}:${id ?? ""}`} id={id} />;
}

export function SchedaTicket({ id, onTorna }: { id: string | undefined; onTorna?: () => void }) {
  const tr = useT();
  const telefono = useIsMobile();
  const navigate = useNavigate();
  const tornaAllaLista = () => onTorna ? onTorna() : navigate("/azienda/assistenza");
  const [searchParams, setSearchParams] = useSearchParams();
  const sezioneRichiesta = searchParams.get("scheda");
  const sezioneValida = ["panoramica", "lavoro", "materiali", "costi", "economia"].includes(sezioneRichiesta ?? "") ? sezioneRichiesta! : "panoramica";
  const vistaRichiesta = searchParams.get("vista_lavoro");
  const diarioRichiesto = searchParams.get("sezione_diario") === "rendiconti" || vistaRichiesta === "rendiconti" ? "rendiconti" : "rapportini";
  const [rendicontoVisitato, setRendicontoVisitato] = useState(diarioRichiesto === "rendiconti");
  const vistaLavoroRichiesta = vistaRichiesta === "rendiconti" ? "rapportini" : ["intervento", "lavorazioni", "rapportini", "attivita", "documenti"].includes(vistaRichiesta ?? "") ? vistaRichiesta! : "lavorazioni";
  const vaiADiario = (value: "rapportini" | "rendiconti") => {
    if (value === "rendiconti") setRendicontoVisitato(true);
    setSearchParams((prev) => { const next = new URLSearchParams(prev); next.set("vista_lavoro", "rapportini"); if (value === "rapportini") next.delete("sezione_diario"); else next.set("sezione_diario", value); return next; }, { replace: true });
  };
  const materialeRichiesto = searchParams.get("vista_materiali");
  const vaiAVistaMateriali = (value: string) => setSearchParams((prev) => {
    const next = new URLSearchParams(prev);
    if (value === "articoli") next.delete("vista_materiali"); else next.set("vista_materiali", value);
    return next;
  }, { replace: true });
  const vaiAVistaLavoro = (value: string) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (value === "lavorazioni") next.delete("vista_lavoro"); else next.set("vista_lavoro", value);
      return next;
    }, { replace: true });
  };
  const vaiASezione = (value: string) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (value === "panoramica") next.delete("scheda");
      else next.set("scheda", value);
      if (value === "materiali" && next.get("vista_materiali") === "fatture") next.delete("vista_materiali");
      return next;
    }, { replace: true });
  };

  const { effectiveCompany } = useAuth();
  const { canEditTickets, canEditOrders, canEditWarehouse, canViewCosts, canViewBilling, canViewOrders, canViewOrderAmounts, canViewWarehouse, canManagePurchasing, solaLettura } = usePermissions();
  const vistaMateriali = materialeRichiesto === "merce" ? "acquisti" : materialeRichiesto === "usati" ? "articoli" : MATERIALI_VIEWS.find((v) => v.value === materialeRichiesto)?.value ?? "articoli";
  const costiRichiesti = searchParams.get("vista_costi") ?? (materialeRichiesto === "fatture" ? "fornitori" : null);
  const vistaCosti = costiRichiesti === "fornitori" && (!canManagePurchasing || !canViewBilling) ? "tutte" : COSTI_VIEWS.find((v) => v.value === costiRichiesti)?.value ?? "tutte";
  const vistaEconomia = searchParams.get("vista_economia") === "pagamenti" ? "pagamenti" : "margini";
  const vaiAVisteEconomiche = (sezione: "costi" | "economia", vista: string) => setSearchParams((prev) => {
    const next = new URLSearchParams(prev); next.set("scheda", sezione); next.set(sezione === "costi" ? "vista_costi" : "vista_economia", vista); return next;
  }, { replace: true });
  const vistaLavoro = vistaLavoroRichiesta;
  const sezioneDiario = diarioRichiesto === "rendiconti" && canViewCosts ? "rendiconti" : "rapportini";
  const puoModificare = !!canEditTickets && !solaLettura;
  const azioniTicket = useTicketsAuthorization();
  const azioniIntervento = useInterventiAuthorization();
  const [confermaChiusura, setConfermaChiusura] = useState(false);
  const [usciteCommessaAperte, setUsciteCommessaAperte] = useState(false);
  const [articoliCommessaAperti, setArticoliCommessaAperti] = useState(false);
  const sezione = (sezioneValida === "economia" || sezioneValida === "costi") && !canViewCosts ? "panoramica" : sezioneValida === "materiali" && materialeRichiesto === "fatture" && canViewCosts ? "costi" : sezioneValida;
  // Flusso di lavoro dell'assistenza: stesso motore delle commesse
  // (src/lib/flussoLavoro.ts), agganciato al ticket invece che alla commessa.
  const [flussoInCorso, setFlussoInCorso] = useState(false);
  const [editorFlussoAperto, setEditorFlussoAperto] = useState(false);

  const queryClient = useQueryClient();
  const aggiornaElenchi = () => {
    void queryClient.invalidateQueries({queryKey:queryKeys.companyTickets.all});
    for(const key of ["interventi-impianto","storico-rapportini-impianto","visite-pianificate"])
      void queryClient.invalidateQueries({queryKey:[key]});
  };

  const [bozzaNote, setBozzaNote] = useState<string | undefined>(undefined);
  const [aperturaNote, setAperturaNote] = useState<boolean | undefined>(undefined);
  // Escalation a intervento (disponibile per tipo=supporto)
  const [aiTriaging, setAiTriaging] = useState(false);
  const [escalationOpen, setEscalationOpen] = useState(false);
  const [escalationIndirizzo, setEscalationIndirizzo] = useState("");
  const [escalationData, setEscalationData] = useState("");
  const [escalationTecnicoId, setEscalationTecnicoId] = useState("__unassign__");
  const [escalationNote, setEscalationNote] = useState("");
  // Dialog appuntamento
  const [appointmentOpen, setAppointmentOpen] = useState(false);
  // Canale aperto per scrivere al cliente (WhatsApp/Email), come nelle commesse.
  const [contattoCanale, setContattoCanale] = useState<"whatsapp" | "email" | null>(null);
  // Editing "dettagli intervento" inline
  const [bozzaIntervento, setBozzaIntervento] = useState<Partial<CampiIntervento>>({});

  const [bozzaAttivita,preparaAttivita]=useState<React.ComponentProps<typeof NuovaAttivita>["task"]>(null);
  const pianificaAttivita=(title:string,assigned_to:string|null,due_date:string|null)=>{
    preparaAttivita({title,notes:"",status:"da_fare",priority:"normale",due_date,assigned_to,order_id:null,stock_item_id:null,cost_id:null,contact_id:null,opportunity_id:null,ticket_id:id??null,category:"assistenza"});
  };
  const verificaRapportino=useQuery({
    queryKey:["verifica-rapportino",effectiveCompany?.id,id],
    enabled:confermaChiusura && !!id && !!effectiveCompany?.id,
    queryFn:async()=>{
      const {data,error}=await supabase.from("rapportini_intervento").select("id,stato").eq("company_id",effectiveCompany!.id).eq("ticket_id",id!);
      if(error) throw error;
      return data??[];
    }
  });
  const chiaveDettaglio = [...queryKeys.adminTicket.detail(id), effectiveCompany?.id, !!canViewCosts] as const;
  const { data: ticket, isLoading: ticketLoading, isError: ticketError, refetch: refetchTicket } = useQuery({
    queryKey: chiaveDettaglio,
    queryFn: async () => {
      const clientTicket = supabase as unknown as { from: (tabella: "tickets") => { select: (campi: string) => LetturaTicket } };
      const { data, error } = await clientTicket
        .from("tickets")
        .select(`
          id, subject, descrizione, status, priority, tipo, fonte, created_at, customer_id, order_id,
          assigned_to, squadra_id, category, internal_notes, impianto_id,
          merce_richiesta,
          ${canViewCosts ? "a_pagamento, motivo_gratuito, importo_preventivato, importo_finale, pagato, data_pagamento, metodo_pagamento, note_pagamento, ore_effettive, costo_orario_applicato, costo_trasferta, costo_materiale, scadenza_id, documento_fiscale_id," : ""}
          richiami_count, ultimo_richiamo_at, note_richiami,
          merce_stato, merce_mancante, merce_arrivata_at,
          updated_at, last_message_at,
          data_intervento_prevista, data_intervento_effettiva, indirizzo_intervento, durata_ore, note_tecnico,
          customer:profiles!tickets_customer_id_fkey(first_name, last_name, email, phone),
          order:orders(id, description)
        `)
        .eq("id", id!)
        .eq("company_id", effectiveCompany!.id)
        .single();
      if (error) throw error;
      return data as unknown as TicketDetailType;
    },
    enabled: !!id && !!effectiveCompany?.id,
    staleTime: 30 * 1000,
  });

  const internalNotes = bozzaNote ?? ticket?.internal_notes ?? "";
  const notesOpen = aperturaNote ?? Boolean(ticket?.internal_notes);
  const dataPrevista = ticket?.data_intervento_prevista ? new Date(ticket.data_intervento_prevista) : null;
  const valoriSalvati: CampiIntervento = {
    indirizzo: ticket?.indirizzo_intervento ?? "",
    data: dataPrevista && Number.isFinite(dataPrevista.getTime()) ? dataOraRoma(ticket?.data_intervento_prevista) : "",
    durata: ticket?.durata_ore != null ? String(ticket.durata_ore) : "",
    note: ticket?.note_tecnico ?? "",
  };
  const campiIntervento = { ...valoriSalvati, ...bozzaIntervento };
  const chiaviIntervento = Object.keys(valoriSalvati) as (keyof CampiIntervento)[];
  const interventoDirty = chiaviIntervento.some((chiave) => campiIntervento[chiave] !== valoriSalvati[chiave]);
  const cambiaCampo = (chiave: keyof CampiIntervento, valore: string) => {
    setBozzaIntervento((bozza) => ({ ...bozza, [chiave]: valore }));
  };

  const { messages, refetch: refetchMessages } = useTicketMessages(id, queryKeys.adminTicketMessages.byTicket(id));

  // Staff members for assignment dropdown — use staff_permissions (company-level RLS)
  const { data: staffMembers = [] } = useQuery({
    queryKey: queryKeys.companyStaffMembers.list(effectiveCompany?.id),
    queryFn: async () => {
      const perms = await leggiPagine((da,a)=>supabase.from("staff_permissions")
        .select("user_id").eq("company_id", effectiveCompany!.id).order("user_id").range(da,a));
      const staff = [];
      for(let i=0;i<perms.length;i+=100){
        const { data, error } = await supabase.from("profiles").select("id, first_name, last_name")
          .eq("company_id", effectiveCompany!.id).in("id",perms.slice(i,i+100).map(p=>p.user_id));
        if(error) throw error;
        staff.push(...(data || []).filter(p=>p.first_name || p.last_name));
      }
      return staff;
    },
    enabled: !!effectiveCompany?.id,
    staleTime: 10 * 60 * 1000,
  });

  // Le squadre interne: sull'intervento si può mandare una squadra intera invece
  // di una persona sola. Chi ne fa parte lo vede nell'app di cantiere.
  const { data: squadre = [] } = useQuery({
    queryKey: ["squadre-interne", effectiveCompany?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("external_teams")
        .select("id, name")
        .eq("company_id", effectiveCompany!.id)
        .eq("kind", "interna")
        .eq("is_active", true)
        .order("name");
      if (error) throw error;
      return (data ?? []) as { id: string; name: string }[];
    },
    enabled: !!effectiveCompany?.id,
    staleTime: 10 * 60 * 1000,
  });

  // La stessa sorgente della vista Lavorazioni: il riepilogo non inventa un avanzamento.
  const fasiAssistenza = useQuery({
    queryKey: ["assistenza-lavorazioni", effectiveCompany?.id, id],
    enabled: !!effectiveCompany?.id && !!id,
    queryFn: async () => {
      const { data, error } = await (supabase as any).from("assistenza_lavorazioni")
        .select("id,parent_id,nome,stato,assigned_to,squadra_id,dal,al,posizione,versione")
        .eq("company_id", effectiveCompany!.id).eq("ticket_id", id!).order("posizione").order("created_at");
      if (error) throw error;
      return (data ?? []) as { id: string; parent_id: string | null; stato: string }[];
    },
  });
  const apriLavoro = (vista: string) => setSearchParams((prev) => {
    const next = new URLSearchParams(prev);
    next.set("scheda", "lavoro");
    if (vista === "lavorazioni") next.delete("vista_lavoro"); else next.set("vista_lavoro", vista);
    return next;
  }, { replace: true });


  const { data: tecnici = [] } = useQuery({
    queryKey: ["tecnici-escalation", effectiveCompany?.id],
    queryFn: async () => {
      if (!effectiveCompany?.id) return [];
      return leggiPagine((da,a)=>supabase.from("profiles").select("id, first_name, last_name")
        .eq("company_id",effectiveCompany!.id).order("first_name").order("id").range(da,a));
    },
    enabled: !!effectiveCompany?.id,
    staleTime: 10 * 60 * 1000,
  });

  const escalationMutation = useMutation({
    mutationFn: async () => {
      if (!id || !effectiveCompany?.id) throw new Error("Dati mancanti");
      if (escalationData && !istanteRoma(escalationData)) throw new Error(tr("Orario non valido o ambiguo in Italia."));
      const { error } = await supabase
        .from("tickets")
        .update({
          tipo: "intervento" as const,
          indirizzo_intervento: escalationIndirizzo.trim() || null,
          data_intervento_prevista: escalationData
            ? istanteRoma(escalationData)
            : null,
          assigned_to: escalationTecnicoId && escalationTecnicoId !== "__unassign__" ? escalationTecnicoId : null,
          note_tecnico: escalationNote.trim() || null,
        })
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(tr("Ticket convertito in Intervento"));
      setEscalationOpen(false);
      // Dopo unificazione restiamo sulla stessa pagina — la vista mostra già
      // i campi intervento aggiornati dopo invalidate.
      queryClient.invalidateQueries({ queryKey: queryKeys.adminTicket.detail(id) });
      aggiornaElenchi();
      queryClient.invalidateQueries({ queryKey: ["programmazione", "uscite"] });
    },
    onError: () => toast.error(tr("Errore nella conversione")),
  });

  // Salva modifiche "Dettagli Intervento"
  const saveInterventoMutation = useMutation({
    mutationFn: async (modifiche: Partial<CampiIntervento>) => {
      if (!id || !effectiveCompany?.id) throw new Error("Dati mancanti");
      if (modifiche.data && !istanteRoma(modifiche.data)) throw new Error(tr("Orario non valido o ambiguo in Italia."));
      if (modifiche.data === "" && ticket?.status === "programmato") throw new Error(tr("Una visita programmata richiede data e ora."));
      const durata = modifiche.durata ? Number(modifiche.durata) : null;
      if (durata!==null && (!Number.isFinite(durata)||durata<=0)) throw new Error(tr("Inserisci una durata positiva."));
      const { data, error } = await supabase
        .from("tickets")
        .update({
          ...(modifiche.indirizzo !== undefined ? { indirizzo_intervento: modifiche.indirizzo.trim() || null } : {}),
          ...(modifiche.data !== undefined ? { data_intervento_prevista: modifiche.data ? istanteRoma(modifiche.data) : null } : {}),
          ...(modifiche.durata !== undefined ? { durata_ore: durata && Number.isFinite(durata) ? durata : null } : {}),
          ...(modifiche.note !== undefined ? { note_tecnico: modifiche.note.trim() || null } : {}),
          updated_at: new Date().toISOString(),
        })
        .eq("id", id)
        .eq("company_id", effectiveCompany.id)
        .select("indirizzo_intervento, data_intervento_prevista, durata_ore, note_tecnico, updated_at")
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: (salvato, modifiche) => {
      queryClient.setQueryData<TicketDetailType>(chiaveDettaglio, (corrente) => corrente && { ...corrente, ...salvato });
      setBozzaIntervento((bozza) => {
        const rimaste = { ...bozza };
        for (const chiave of chiaviIntervento) {
          if (rimaste[chiave] === modifiche[chiave]) delete rimaste[chiave];
        }
        return rimaste;
      });
      toast.success(tr("Dettagli intervento salvati"));
      queryClient.invalidateQueries({ queryKey: queryKeys.adminTicket.detail(id) });
      aggiornaElenchi();
      queryClient.invalidateQueries({ queryKey: ["programmazione", "uscite"] });
    },
    onError: (err: Error) => toast.error(err.message || tr("Errore salvataggio")),
  });

  // Chiudi intervento: set status=risolto + data_intervento_effettiva=now
  const isIntervento = (ticket?.tipo ?? "supporto") === "intervento" || (ticket?.tipo ?? "") === "emergenza";
  const isEmergenza = ticket?.tipo === "emergenza";
  const isClosed = ticket?.status === "risolto" || ticket?.status === "chiuso";
  // Sugli interventi le azioni proprie si sommano a quelle del ticket (20290914071000).
  const puoInIntervento = (azione: boolean) => !isIntervento || azione;
  const statoConsentito = (stato: string) => {
    const chiusura = isClosed || stato === "risolto" || stato === "chiuso";
    if (chiusura) return azioniTicket.chiudi && puoInIntervento(azioniIntervento.chiudi);
    return azioniTicket.modifica && (stato !== "in_lavorazione" || puoInIntervento(azioniIntervento.esegui));
  };
  const puoChiudere = !!ticket && puoModificare && statoConsentito("risolto");
  const chiudiMutation = useMutation({
    mutationFn: async () => {
      if (!puoChiudere) throw new Error("Operazione non consentita");
      if (!id || !effectiveCompany?.id) throw new Error("Dati mancanti");
      const { error } = await supabase
        .from("tickets")
        .update({
          status: "risolto" as const,
          // Se il giorno della visita c'è già, chiudere dopo non lo cambia.
          data_intervento_effettiva: ticket?.data_intervento_effettiva ?? new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", id)
        .eq("company_id", effectiveCompany.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(tr("Intervento chiuso"));
      if (id && effectiveCompany?.id && chiudeUnaVisita(ticket?.status, "risolto")) {
        void proponiVisitaFatta({ companyId: effectiveCompany.id, ids: [id], t: tr, queryClient });
      }
      queryClient.invalidateQueries({ queryKey: queryKeys.adminTicket.detail(id) });
      aggiornaElenchi();
      queryClient.invalidateQueries({ queryKey: ["programmazione", "uscite"] });
    },
    onError: () => toast.error(tr("Errore chiusura intervento")),
  });

  const updateTicketMutation = useMutation({
    mutationFn: async (updates: Record<string, unknown>) => {
      if (!puoModificare || !ticket ||
        ("status" in updates && !statoConsentito(String(updates.status))) ||
        (("priority" in updates || "internal_notes" in updates) && !azioniTicket.modifica) ||
        (("assigned_to" in updates || "squadra_id" in updates) && (!azioniTicket.assegna || !puoInIntervento(azioniIntervento.assegna)))
      ) throw new Error("Operazione non consentita");
      if (!id || !effectiveCompany?.id) throw new Error("Dati mancanti");
      const { data, error } = await supabase
        .from("tickets")
        .update({ ...updates, updated_at: new Date().toISOString() })
        .eq("id", id)
        .eq("company_id", effectiveCompany.id)
        .select("internal_notes, updated_at")
        .single();
      if (error) throw error;
      return data;
    },
    onSuccess: (salvato, updates) => {
      if ("internal_notes" in updates) {
        queryClient.setQueryData<TicketDetailType>(chiaveDettaglio, (corrente) => corrente && { ...corrente, ...salvato });
        setBozzaNote((corrente) => corrente === (updates.internal_notes ?? "") ? undefined : corrente);
      }
      toast.success(tr("Ticket aggiornato con successo."));
      if (id && effectiveCompany?.id && chiudeUnaVisita(ticket?.status, updates.status)) {
        void proponiVisitaFatta({ companyId: effectiveCompany.id, ids: [id], t: tr, queryClient });
      }
      queryClient.invalidateQueries({ queryKey: queryKeys.adminTicket.detail(id) });
      aggiornaElenchi();
      queryClient.invalidateQueries({ queryKey: ["programmazione", "uscite"] });
    },
    onError: () => {
      toast.error(tr("Impossibile aggiornare il ticket."));
    },
  });

  // Triage AI: l'AI analizza oggetto + thread e suggerisce la priorità.
  const handleAiTriage = async () => {
    if (aiTriaging || !ticket || !puoModificare || !azioniTicket.modifica) return;
    setAiTriaging(true);
    try {
      const content = [ticket.subject, ...messages.map((m) => m.message)]
        .filter(Boolean)
        .join("\n");
      const { data, error } = await supabase.functions.invoke("support-ai-chat", {
        body: { action: "chat", conversation: [{ role: "user", content }] },
      });
      if (error) throw error;
      const sp = String(data?.suggested_priority ?? "");
      if ((SUPPORT_PRIORITIES as readonly string[]).includes(sp)) {
        if (sp !== ticket.priority) {
          updateTicketMutation.mutate({ priority: sp });
          toast.success(tr("Priorità suggerita dall'AI: {sp}", { sp: String(sp ?? "") }));
        } else {
          toast.info(tr("L'AI conferma la priorità attuale ({sp}).", { sp: String(sp ?? "") }));
        }
      } else {
        toast.info(tr("Analisi AI completata: nessun cambio di priorità suggerito."));
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : tr("Triage AI non riuscito."));
    } finally {
      setAiTriaging(false);
    }
  };

  // Escalation azienda→piattaforma: inoltra il ticket al supporto della piattaforma
  // riusando support-ai-chat (action escalate → inbox support_messages superadmin).
  if (ticketLoading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-10 w-48" />
        <div className="grid md:grid-cols-3 gap-6">
          <Skeleton className="h-48" />
          <Skeleton className="h-96 md:col-span-2" />
        </div>
      </div>
    );
  }

  if (ticketError) {
    return (
      <div className="space-y-6">
        <Button variant="ghost" size="icon" className="hidden md:inline-flex" onClick={tornaAllaLista}>
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription className="flex items-center justify-between">
            {tr("Errore nel caricamento del ticket.")}
            <Button variant="outline" size="sm" onClick={() => { refetchTicket(); refetchMessages(); }}>
              <RefreshCw className="h-4 w-4 mr-2" /> {tr("Riprova")}
            </Button>
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  if (!ticket) {
    return (
      <div className="text-center py-12">
        <p className="text-muted-foreground">{tr("Ticket non trovato")}</p>
        <Button variant="link" onClick={tornaAllaLista}>
          {tr("Torna all'assistenza")}
        </Button>
      </div>
    );
  }

  const statusColor = getTicketStatusColor(ticket.status);
  const priorityColor = getTicketPriorityColor(ticket.priority);
  const emailCliente=emailVera(ticket.customer?.email);
  const inizio=istanteRoma(campiIntervento.data);
  const fineMs=inizio ? Date.parse(inizio)+Number(campiIntervento.durata)*3600000 : NaN;
  const fineVisita=Number(campiIntervento.durata)>0 && Number.isFinite(new Date(fineMs).getTime())
    ? new Date(fineMs).toLocaleString(intlCampo(),{timeZone:"Europe/Rome",dateStyle:"medium",timeStyle:"short"}) : null;
  const TipoIcon = isEmergenza ? AlertTriangle : isIntervento ? Wrench : LifeBuoy;
  const tipoLabel = isEmergenza ? "Emergenza" : isIntervento ? "Intervento" : "Supporto";

  const clienteNome=[ticket.customer?.first_name,ticket.customer?.last_name].filter(Boolean).join(" ");
  const incaricato=staffMembers.find(persona=>persona.id===ticket.assigned_to);
  const tecnicoNome=[incaricato?.first_name,incaricato?.last_name].filter(Boolean).join(" ");
  const visitaSalvata=dataPrevista && Number.isFinite(dataPrevista.getTime())
    ? dataPrevista.toLocaleString(intlCampo(), {timeZone:"Europe/Rome", dateStyle:"medium",timeStyle:"short"})
    : isClosed || ticket.status==="annullato" ? tr("Nessuna data prevista") : tr("Da programmare");

  const tipoTicket = (
              <Badge variant="outline" className={isEmergenza ? "gap-1 border-red-200 bg-red-50 text-red-800" : "gap-1 rounded-md border-slate-100 bg-slate-100 text-slate-700"}>
                <TipoIcon className="size-3" />{tr(tipoLabel)}
              </Badge>
  );
  const chiAperto = <>
              {clienteNome || tr("Nessun cliente collegato")} · {tr("Aperto")} {formatRelativeTime(ticket.created_at)}
  </>;
  const pulsantiTicket = <>
          {/* Azioni rapide come nelle commesse: scrivi al cliente senza uscire. */}
          {ticket.customer?.phone && (
            <Button
              variant="outline"
              aria-label={tr("WhatsApp al cliente")}
              className="tap-compact gap-2 text-emerald-700 border-emerald-300 hover:bg-emerald-50"
              onClick={() => setContattoCanale("whatsapp")}
            >
              <MessageCircle className="h-4 w-4" />
              <span className="hidden sm:inline">WhatsApp</span>
            </Button>
          )}
          {emailCliente && (
            <Button
              variant="outline"
              aria-label={tr("Email al cliente")}
              className="tap-compact gap-2 text-blue-700 border-blue-300 hover:bg-blue-50"
              onClick={() => setContattoCanale("email")}
            >
              <Mail className="h-4 w-4" />
              <span className="hidden sm:inline">Email</span>
            </Button>
          )}
          {/* Escalation — solo per tipo=supporto */}
          {!isIntervento && (
            <Button
              variant="outline"
              aria-label={tr("Converti in Intervento")}
              className="tap-compact gap-2 text-orange-700 border-orange-300 hover:bg-orange-50"
              disabled={!puoModificare || !azioniTicket.modifica || !azioniIntervento.programma}
              onClick={() => setEscalationOpen(true)}
            >
              <Wrench className="h-4 w-4" />
              <span className="hidden sm:inline">{tr("Converti in Intervento")}</span>
            </Button>
          )}
          {/* Crea appuntamento calendario */}
          <Button
            variant="outline"
            aria-label={tr("Appuntamento")}
            className="tap-compact gap-2"
            disabled={!puoModificare}
            onClick={() => setAppointmentOpen(true)}
          >
            <CalendarPlus className="h-4 w-4" />
            <span className="hidden sm:inline">{tr("Appuntamento")}</span>
          </Button>
          {puoModificare && <Button asChild variant="outline" className="tap-compact gap-2" aria-label={tr("Compila rapportino")}>
            <Link to={`/azienda/assistenza/${ticket.id}/chiudi`}><ListChecks className="h-4 w-4" /><span className="hidden sm:inline">{tr("Rapportino")}</span></Link>
          </Button>}
          {/* Chiudi intervento — visibile per tutti i tipi se non già chiuso */}
          {!isClosed && (
            <Button
              variant="outline"
              aria-label={tr("Chiudi")}
              className="tap-compact gap-2 text-green-700 border-green-300 hover:bg-green-50 max-md:hidden"
              onClick={() => setConfermaChiusura(true)}
              disabled={!puoChiudere || chiudiMutation.isPending}
            >
              {chiudiMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              <span className="hidden sm:inline">{tr("Chiudi")}</span>
            </Button>
          )}
  </>;
  return (
    <div className="space-y-4 pb-6 max-sm:space-y-3">
      {telefono && <TestataScheda titolo={ticket.subject} indietro={{ etichetta: tr("Torna alle assistenze"), onClick: tornaAllaLista }} azioni={pulsantiTicket}
        sotto={<>{tipoTicket}<span className="min-w-0 break-words">{chiAperto}</span></>}
        nuovo={isClosed ? undefined : { etichetta: tr("Chiudi"), icona: CheckCircle2, disabled: !puoChiudere || chiudiMutation.isPending, onClick: () => setConfermaChiusura(true) }} />}
      <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm max-sm:rounded-xl max-sm:px-3 max-sm:py-2.5">
        {!telefono && (
        <div className="flex flex-wrap items-center gap-3 max-sm:gap-2">
          <Button aria-label={tr("Torna alle assistenze")} variant="ghost" size="sm" onClick={tornaAllaLista} className="-ml-2 max-sm:hidden">
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div className="min-w-0 flex-1 basis-72">
            <div className="flex flex-wrap items-center gap-2 max-sm:gap-1.5">
              {tipoTicket}
              <h1 className="min-w-0 break-words text-xl font-bold max-sm:text-base max-sm:leading-tight">{ticket.subject}</h1>
            </div>
            <p className="mt-0.5 break-words text-sm text-gray-500 max-sm:text-xs">
              {chiAperto}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 max-md:gap-1.5 [&>button]:max-sm:h-10 [&>button]:max-sm:w-10 [&>button]:max-sm:p-0">
            {pulsantiTicket}
          </div>
        </div>
        )}
        <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-2 border-t pt-2.5 text-sm max-md:mt-0 max-md:border-t-0 max-md:pt-0 max-sm:gap-x-3 max-sm:text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <span aria-hidden="true" className="size-2 rounded-full" style={{backgroundColor:statusColor.text}}/>
            {tr(getTicketStatusLabel(ticket.status))}
          </span>
          <span className="text-muted-foreground">{tr("Priorità")} <strong style={{color:priorityColor.text}}>{tr(getTicketPriorityLabel(ticket.priority))}</strong></span>
          <span className="text-muted-foreground">{tr("Tecnico")} <span className="font-medium text-foreground">{tecnicoNome || (ticket.assigned_to ? tr("Assegnato") : tr("Non assegnato"))}</span></span>
          {ticket.data_intervento_effettiva && <span>{tr("Data effettiva registrata")} · {new Date(ticket.data_intervento_effettiva).toLocaleDateString(intlCampo(),{timeZone:"Europe/Rome"})}</span>}
          {ticket.impianto_id && <Link className="text-primary hover:underline" to={"/azienda/impianti/"+ticket.impianto_id+"/storico"}>{tr("Storico impianto")} →</Link>}
        </div>
      </div>

      {canViewCosts && <section aria-label={tr("L'intervento in numeri")} className="eic-riepilogo p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 className="text-sm font-semibold uppercase tracking-wider">{tr("L'intervento in numeri")}</h2><button type="button" onClick={() => vaiASezione("economia")} className="text-xs text-primary underline-offset-2 hover:underline">{tr("Apri economia")} →</button></div>
        <div className="grid gap-2 sm:grid-cols-3">
          <button type="button" onClick={()=>vaiASezione("economia")} className="rounded-lg border bg-slate-50/70 p-3 text-left transition-colors hover:border-orange-200 hover:bg-orange-50/50 dark:bg-white/5 dark:hover:bg-orange-500/10"><span className="block text-xs uppercase tracking-wide text-muted-foreground">{tr("Corrispettivo")}</span><span className="mt-1 block text-base font-semibold text-[color:var(--blu)]">{ticket.a_pagamento ? (ticket.importo_finale != null || ticket.importo_preventivato != null ? Number(ticket.importo_finale ?? ticket.importo_preventivato).toLocaleString(intlCampo(), { style: "currency", currency: "EUR" }) : tr("Da definire")) : ticket.a_pagamento === false ? tr("Non a pagamento") : tr("Da definire")}</span><span className="mt-1 block text-xs text-muted-foreground">{ticket.a_pagamento ? (ticket.importo_finale != null ? tr("Importo finale indicato") : ticket.importo_preventivato != null ? tr("Importo preventivato") : tr("Nessun importo indicato")) : tr("Verifica le condizioni dell'intervento")}</span></button>
          <button type="button" onClick={()=>vaiASezione("economia")} className="rounded-lg border bg-slate-50/70 p-3 text-left transition-colors hover:border-orange-200 hover:bg-orange-50/50 dark:bg-white/5 dark:hover:bg-orange-500/10"><span className="block text-xs uppercase tracking-wide text-muted-foreground">{tr("Pagamento")}</span><span className="mt-1 block text-base font-semibold text-[color:var(--blu)]">{ticket.a_pagamento ? (ticket.pagato ? tr("Segnato come pagato") : tr("Non segnato come pagato")) : ticket.a_pagamento === false ? tr("Non previsto") : tr("Da definire")}</span><span className="mt-1 block text-xs text-muted-foreground">{tr("Stato registrato sull'intervento")}</span></button>
          <button type="button" onClick={() => vaiASezione("costi")} className="rounded-lg border bg-slate-50/70 p-3 text-left transition-colors hover:border-orange-200 hover:bg-orange-50/50 dark:bg-white/5 dark:hover:bg-orange-500/10"><span className="block text-xs uppercase tracking-wide text-muted-foreground">{tr("Costi")}</span><span className="mt-1 block text-base font-semibold text-[color:var(--blu)]">{tr("Apri il dettaglio")} →</span><span className="mt-1 block text-xs text-muted-foreground">{tr("Manodopera, trasferta e materiali")}</span></button>
        </div>
      </section>}
      <section aria-label={tr("Riepilogo intervento")} className="grid overflow-hidden rounded-xl border border-slate-200 bg-white sm:grid-cols-3 dark:border-white/15 dark:bg-white/5">
          <button type="button" onClick={() => apriLavoro("lavorazioni")} className="min-w-0 border-b p-3 text-left sm:border-b-0 sm:border-r hover:bg-orange-50/60"><span className="block text-xs uppercase text-slate-500">{tr("Lavorazioni")} →</span><span className="mt-1 block font-semibold">{fasiAssistenza.isError ? tr("Dati non disponibili") : fasiAssistenza.isLoading ? tr("Caricamento…") : fasiAssistenza.data?.length ? tr("{n} fasi e sottofasi", { n: String(fasiAssistenza.data.length) }) : tr("Nessuna fase")}</span><span className="mt-1 block text-xs text-muted-foreground">{tr("Apri fasi e assegnazioni")}</span></button>
          <button type="button" onClick={() => {
            vaiASezione("panoramica");
            requestAnimationFrame(()=>document.getElementById("dettagli-visita")?.scrollIntoView({block:"center"}));
          }} className="min-w-0 border-b p-3 text-left sm:border-b-0 sm:border-r hover:bg-orange-50/60"><span className="block text-xs uppercase text-slate-500">{tr("Visita prevista")} →</span><span className="mt-1 block font-semibold">{visitaSalvata}</span><span className="mt-1 block truncate text-xs text-muted-foreground">{ticket.indirizzo_intervento || tr("Indirizzo da indicare")}</span></button>
          <button type="button" onClick={() => apriLavoro("rapportini")} className="min-w-0 p-3 text-left hover:bg-orange-50/60"><span className="block text-xs uppercase text-slate-500">{tr("Rapportini e rendiconti")} →</span><span className="mt-1 block font-semibold">{tr("Apri il diario")}</span><span className="mt-1 block text-xs text-muted-foreground">{tr("Visite, rapportini e rendiconti")}</span></button>
      </section>
      <nav aria-label={tr("Aree dell'assistenza")} className={listaAreeOperative}>
        {[
          { id: "panoramica", label: tr("Panoramica"), Icon: LayoutDashboard },
          { id: "lavoro", label: tr("Lavoro"), Icon: Wrench },
          { id: "materiali", label: tr("Materiali"), Icon: Package },
          ...(canViewCosts ? [{ id: "costi", label: tr("Costi"), Icon: Receipt }, { id: "economia", label: tr("Economia"), Icon: Wallet }] : []),
        ].map(({ id: voce, label, Icon }) => (
          <button key={voce} type="button" aria-pressed={sezione === voce} onClick={() => vaiASezione(voce)}
            className={areaOperativa+" text-slate-500 aria-pressed:bg-orange-50 aria-pressed:text-orange-800 aria-pressed:shadow-sm focus-visible:ring-2"}>
            <Icon className="h-4 w-4" aria-hidden="true" />{label}
          </button>
        ))}
      </nav>

      {/* I pannelli rimangono montati per conservare le bozze mentre si cambia sezione. */}
      <div className={sezione === "panoramica" ? "grid items-start gap-4 max-md:gap-3 md:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px]" : "w-full"}>
        <div className="space-y-4">
          <div hidden={sezione !== "panoramica"} className="space-y-4">
          {/* Card unificata: Gestione + Contesto */}
          <Card>
            <CardContent className="p-4 space-y-3">
              <h2 className="border-l-4 border-orange-500 pl-3 text-base font-semibold">{tr("Gestione intervento")}</h2>
              {/* Stato */}
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs text-muted-foreground shrink-0">{tr("Stato")}</label>
                <Select
                  value={ticket.status}
                  onValueChange={(v) => updateTicketMutation.mutate({ status: v })}
                  disabled={!puoModificare || !TICKET_STATI.some((st) => st.value !== ticket.status && statoConsentito(st.value)) || updateTicketMutation.isPending}
                >
                  <SelectTrigger className="tap-compact w-[160px] h-8 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="max-h-[380px]">
                    {TICKET_FASI.map((fase) => {
                      const stati = TICKET_STATI.filter((st) => st.fase === fase.key);
                      if (stati.length === 0) return null;
                      return (
                        <SelectGroup key={fase.key}>
                          <SelectLabel className="text-[10px] uppercase tracking-wide text-muted-foreground">
                            {tr(fase.label)}
                          </SelectLabel>
                          {stati.map((st) => (
                            <SelectItem key={st.value} value={st.value} className="text-xs" disabled={st.value !== ticket.status && !statoConsentito(st.value)}>
                              {tr(st.label)}
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      );
                    })}
                  </SelectContent>
                </Select>
              </div>
              {/* Da quanto è ferma: la prima cosa da sapere aprendo un'assistenza */}
              {(() => {
                const fermo = calcolaFermo(ticket as never);
                return fermo ? (
                  <p className={`text-right text-[11px] ${CLASSI_FERMO[fermo.livello]}`}>
                    {fermo.etichetta}
                    {fermo.livello !== "ok" ? tr(" — oltre i {soglia} giorni previsti", { soglia: String(fermo.soglia ?? "") }) : ""}
                  </p>
                ) : null;
              })()}
              {/* Cosa vuol dire lo stato scelto: 15 stati sono troppi da tenere a mente */}
              {TICKET_STATI.find((st) => st.value === ticket.status)?.desc && (
                <p className="-mt-1 text-right text-[11px] leading-tight text-muted-foreground">
                  {TICKET_STATI.find((st) => st.value === ticket.status)?.desc}
                </p>
              )}
              {/* Priorità */}
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs text-muted-foreground shrink-0">{tr("Priorità")}</label>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-violet-600 hover:text-violet-700 dark:text-violet-400"
                    onClick={handleAiTriage}
                    disabled={!puoModificare || !azioniTicket.modifica || aiTriaging || updateTicketMutation.isPending}
                    title={tr("Triage AI: suggerisci priorità")}
                  >
                    {aiTriaging ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Sparkles className="h-4 w-4" />
                    )}
                  </Button>
                  <Select
                    value={ticket.priority}
                    onValueChange={(v) => updateTicketMutation.mutate({ priority: v })}
                    disabled={!puoModificare || !azioniTicket.modifica || updateTicketMutation.isPending}
                  >
                    <SelectTrigger className="tap-compact w-[160px] h-8 text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="bassa">{tr("Bassa")}</SelectItem>
                      <SelectItem value="normale">{tr("Normale")}</SelectItem>
                      <SelectItem value="alta">{tr("Alta")}</SelectItem>
                      <SelectItem value="urgente">{tr("Urgente")}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
              {/* Assegnato */}
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs text-muted-foreground shrink-0">{tr("Assegnato")}</label>
                <Select
                  value={ticket.assigned_to || "unassigned"}
                  onValueChange={(v) => updateTicketMutation.mutate({ assigned_to: v === "unassigned" ? null : v })}
                  disabled={!puoModificare || !azioniTicket.assegna || !puoInIntervento(azioniIntervento.assegna) || updateTicketMutation.isPending}
                >
                  <SelectTrigger className="tap-compact w-[160px] h-8 text-xs">
                    <SelectValue placeholder={tr("Non assegnato")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="unassigned">{tr("Non assegnato")}</SelectItem>
                    {staffMembers.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.first_name} {s.last_name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {/* Squadra: si può mandare una squadra intera. Chi ne fa parte
                  vede l'intervento nell'app di cantiere, con data e indirizzo. */}
              {squadre.length > 0 && (
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs text-muted-foreground shrink-0">{tr("Squadra")}</label>
                  <Select
                    value={ticket.squadra_id || "nessuna"}
                    onValueChange={(v) => updateTicketMutation.mutate({ squadra_id: v === "nessuna" ? null : v })}
                    disabled={!puoModificare || !azioniTicket.assegna || !puoInIntervento(azioniIntervento.assegna) || updateTicketMutation.isPending}
                  >
                    <SelectTrigger className="tap-compact w-[160px] h-8 text-xs">
                      <SelectValue placeholder={tr("Nessuna squadra")} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="nessuna">{tr("Nessuna squadra")}</SelectItem>
                      {squadre.map((s) => (
                        <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <Separator />

              {/* Cliente */}
              <div className="space-y-1.5">
                <label className="text-xs text-muted-foreground">{tr("Cliente")}</label>
                {/* Senza cliente comparivano due icone sole e un link «mailto:undefined». */}
                {!ticket.customer ? (
                  <p className="text-xs text-muted-foreground">{tr("Nessun cliente collegato")}</p>
                ) : (
                  <div className="flex items-center gap-2">
                    <User className="h-3.5 w-3.5 text-muted-foreground" />
                    <Link to={`/azienda/clienti/${ticket.customer_id}`} className="font-medium text-sm text-primary hover:underline">
                      {ticket.customer.first_name} {ticket.customer.last_name}
                    </Link>
                  </div>
                )}
                {emailCliente && (
                  <div className="flex items-center gap-2">
                    <Mail className="h-3.5 w-3.5 text-muted-foreground" />
                    <a href={`mailto:${emailCliente}`} className="text-xs text-primary hover:underline truncate">
                      {emailCliente}
                    </a>
                  </div>
                )}
                {ticket.customer?.phone && (
                  <div className="flex items-center gap-2">
                    <Phone className="h-3.5 w-3.5 text-muted-foreground" />
                    <a href={`tel:${ticket.customer?.phone}`} className="text-xs text-primary hover:underline">
                      {ticket.customer?.phone}
                    </a>
                  </div>
                )}
              </div>

              {/* Ordine collegato */}
              {ticket.order && (
                <>
                  <Separator />
                  <div>
                    <label className="text-xs text-muted-foreground mb-1 block">{tr("Ordine")}</label>
                    <Link to={`/azienda/ordini/${ticket.order.id}`} className="flex items-start gap-2 text-primary hover:underline">
                      <Package className="h-3.5 w-3.5 mt-0.5" />
                      <span className="text-xs">
                        {(ticket.order.description ?? "").length > 50
                          ? (ticket.order.description ?? "").substring(0, 50) + "..."
                          : ticket.order.description || tr("Commessa collegata")}
                      </span>
                    </Link>
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          <Card id="dettagli-visita" className="scroll-mt-24">
            <CardContent className="space-y-4 p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Wrench className="h-4 w-4 text-muted-foreground" />
                  <h3 className="font-semibold text-sm">{tr("Dettagli Intervento")}</h3>
                </div>
                {interventoDirty && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs"
                    onClick={() => saveInterventoMutation.mutate(Object.fromEntries(
                      chiaviIntervento.filter((chiave) => campiIntervento[chiave] !== valoriSalvati[chiave])
                        .map((chiave) => [chiave, campiIntervento[chiave]]),
                    ))}
                    disabled={!puoModificare || !azioniTicket.modifica || (campiIntervento.data !== valoriSalvati.data && !azioniIntervento.programma) || saveInterventoMutation.isPending}
                  >
                    {saveInterventoMutation.isPending ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : <Save className="h-3 w-3 mr-1" />}
                    {tr("Salva")}
                  </Button>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ticket-intervento-indirizzo" className="text-xs text-muted-foreground flex items-center gap-1">
                  <MapPin className="h-3 w-3" />
                  {tr("Indirizzo intervento")}
                </Label>
                <CampoIndirizzo
                  id="ticket-intervento-indirizzo"
                  value={campiIntervento.indirizzo}
                  onChange={(valore) => cambiaCampo("indirizzo", valore)}
                  placeholder={tr("Via, n°, città…")}
                  className="h-8 text-xs"
                  disabled={isClosed || !puoModificare}
                />
              </div>

              <div className="grid min-w-0 gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                <div className="min-w-0 space-y-1.5">
                  <Label htmlFor="visita-data" className="text-xs text-muted-foreground">{tr("Data prevista")} · {tr("Ora italiana")}</Label>
                  <Input
                    id="visita-data" type="datetime-local"
                    value={campiIntervento.data}
                    onChange={(e) => cambiaCampo("data", e.target.value)}
                    className="h-11 min-w-0 text-sm"
                    disabled={isClosed || !puoModificare || !azioniIntervento.programma}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="visita-durata" className="text-xs text-muted-foreground flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    {tr("Durata (h)")}
                  </Label>
                  <Input
                    id="visita-durata" type="number"
                    step="any"
                    min="0"
                    value={campiIntervento.durata}
                    onChange={(e) => cambiaCampo("durata", e.target.value)}
                    placeholder="2"
                    className="h-11 min-w-0 text-sm"
                    disabled={isClosed || !puoModificare}
                  />
                </div>
              </div>

              {fineVisita && <p className="text-sm text-muted-foreground">{tr("Fine prevista")} · {fineVisita}</p>}
              {interventoDirty && <p role="status" className="text-xs font-medium text-allerta-800">{tr("Modifiche da salvare")}</p>}
              <div className="flex flex-wrap items-center gap-2 empty:hidden">
            {canViewOrders && <Button asChild variant="outline" size="sm"><Link to={`/azienda/ordini?tab=programmazione${dataPrevista ? `&giorno=${valoriSalvati.data.slice(0,10)}` : ""}`}>{tr("Apri programmazione")}</Link></Button>}
                {ticket.indirizzo_intervento && <Button asChild size="sm" variant="outline"><a href={"https://www.google.com/maps/dir/?api=1&destination="+encodeURIComponent(ticket.indirizzo_intervento)} target="_blank" rel="noreferrer">{tr("Naviga")}</a></Button>}
              </div>
              {ticket.data_intervento_effettiva && (
                <div className="text-xs bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-800 rounded px-2 py-1.5 text-green-800 dark:text-green-300 flex items-center gap-1.5">
                  <CheckCircle2 className="h-3 w-3" />
                  {tr("Eseguito il {data}", { data: new Date(ticket.data_intervento_effettiva).toLocaleString(intlCampo(), { dateStyle: "short", timeStyle: "short" }) })}
                </div>
              )}

              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">{tr("Note per il tecnico")}</Label>
                <Textarea
                  value={campiIntervento.note}
                  onChange={(e) => cambiaCampo("note", e.target.value)}
                  placeholder={tr("Istruzioni, materiali, accessi…")}
                  rows={2}
                  className="text-xs resize-none"
                  disabled={isClosed || !puoModificare}
                />
              </div>
            </CardContent>
          </Card>

          <EntityCustomFieldsSection entityType="ticket" entityId={ticket.id} disabled={isClosed || !puoModificare} soloSeConfigurati className="rounded-lg border bg-card p-4" />
          </div>
          <div hidden={sezione !== "costi"} className="space-y-4">
            <OrderWorkspaceNav label="Viste di fatture e costi" views={COSTI_VIEWS.filter((v) => v.value !== "fornitori" || (!!canManagePurchasing && !!canViewBilling)).map((v) => ({ ...v, description: v.value === "tutte" ? "Costi e documenti collegati a questo intervento." : v.value === "manodopera" ? "Ore e costo manuale dell'intervento." : v.description }))} value={vistaCosti} onChange={(v) => vaiAVisteEconomiche("costi", v)} />
            <details hidden={vistaCosti !== "tutte" && vistaCosti !== "manodopera"} className="rounded-lg border bg-white p-4">
              <summary className="cursor-pointer text-sm font-semibold">{tr("Stima manuale di manodopera e materiali")}</summary>
              <p className="my-3 text-xs text-muted-foreground">{tr("Usa questi valori per una stima dell'intervento. Sono separati dalle fatture e possono riferirsi agli stessi costi: verificali prima di sommarli.")}</p>
              {canViewCosts && effectiveCompany?.id && <TicketCostiCard ticketId={ticket.id} ticket={ticket as never} companyId={effectiveCompany.id} canEdit={puoModificare} />}
            </details>
            {vistaCosti === "subappaltatori" && sezione === "costi" && <div className="rounded-lg border bg-white p-4 text-sm text-muted-foreground"><p>{tr("I costi dei subappaltatori non sono ancora collegati direttamente a questo intervento.")}</p>{ticket.order_id && canViewOrders && <Button asChild size="sm" variant="outline" className="mt-3"><Link to={`/azienda/ordini/${ticket.order_id}?tab=costi&vista_costi=subappaltatori`}>{tr("Apri i subappaltatori della commessa")}</Link></Button>}</div>}
            {vistaCosti === "altri" && sezione === "costi" && <div className="rounded-lg border bg-white p-4 text-sm text-muted-foreground">{tr("Gli altri costi non sono ancora collegati direttamente a questo intervento.")}</div>}
            {(vistaCosti === "fornitori" || vistaCosti === "tutte") && sezione === "costi" && canManagePurchasing && canViewBilling && effectiveCompany?.id && <TicketFattureFornitori companyId={effectiveCompany.id} ticketId={ticket.id} />}
            {vistaCosti === "tutte" && sezione === "costi" && ticket.order_id && canViewOrders && <details className="rounded-lg border bg-white p-4" onToggle={(event) => setUsciteCommessaAperte(event.currentTarget.open)}><summary className="cursor-pointer text-sm font-semibold">{tr("Pagamenti dell'intera commessa collegata")}</summary><p className="my-3 text-sm text-muted-foreground">{tr("Questi pagamenti comprendono anche eventuali altri lavori: non vengono attribuiti automaticamente all'assistenza.")}</p>{usciteCommessaAperte && <Suspense fallback={<Skeleton className="h-24" />}><UsciteCommessa orderId={ticket.order_id} onApriSubappalti={() => navigate(`/azienda/ordini/${ticket.order_id}?tab=costi&vista_costi=subappaltatori`)} onApriMezzi={() => navigate(`/azienda/ordini/${ticket.order_id}?tab=cantiere`)} /></Suspense>}</details>}
            {vistaCosti === "subappaltatori" && <div className="rounded-lg border bg-white p-4 text-sm">{ticket.order_id && canViewOrders ? <><p>{tr("Subappalti e pagamenti sono riferiti all'intera commessa collegata.")}</p><Button asChild size="sm" variant="outline" className="mt-3"><Link to={`/azienda/ordini/${ticket.order_id}?tab=costi&vista_costi=subappaltatori`}>{tr("Apri subappalti della commessa")}</Link></Button></> : tr("Non è ancora disponibile un registro subappalti autonomo per questa assistenza.")}</div>}
            {ticket.order_id && canViewOrders && <p className="rounded-lg border bg-slate-50 p-3 text-xs text-muted-foreground">{tr("I costi della commessa collegata possono comprendere altri lavori.")} <Link className="text-primary underline" to={`/azienda/ordini/${ticket.order_id}?tab=costi`}>{tr("Apri tutti i costi della commessa")}</Link></p>}
          </div>
          <div hidden={sezione !== "economia"} className="space-y-4">
            <OrderWorkspaceNav label="Viste economiche" views={[{ value: "margini", label: "Margini e costi", description: "Risultato parziale dell'assistenza e costi da verificare." }, { value: "pagamenti", label: "Fatture e Incassi", description: "Corrispettivo e stato del pagamento dell'intervento." }]} value={vistaEconomia} onChange={(v) => vaiAVisteEconomiche("economia", v)} />
            {canViewCosts && <div hidden={vistaEconomia !== "margini"} className="space-y-3">{canViewBilling && canManagePurchasing && effectiveCompany?.id && sezione === "economia" && vistaEconomia === "margini" ? <><ContoEconomicoConFatture companyId={effectiveCompany.id} ticketId={ticket.id} ticket={ticket as never} onCosti={() => vaiAVisteEconomiche("costi", "tutte")} onPagamenti={() => vaiAVisteEconomiche("economia", "pagamenti")} /><CostiFattureIntervento companyId={effectiveCompany.id} ticketId={ticket.id} /></> : <TicketContoEconomico ticket={ticket as never} onCosti={() => vaiAVisteEconomiche("costi", "tutte")} onPagamenti={() => vaiAVisteEconomiche("economia", "pagamenti")} />}</div>}
            {canViewCosts && <div hidden={vistaEconomia !== "pagamenti"}><TicketPagamentoCard ticketId={ticket.id} ticket={ticket as never} companyId={effectiveCompany?.id ?? ""} canEdit={puoModificare} canViewBilling={!!canViewBilling} /></div>}
            {ticket.order_id && canViewOrders && <p className="rounded-lg border bg-slate-50 p-3 text-xs text-muted-foreground">{tr("Fatture, incassi e margini dell'intera commessa sono separati da quelli dell'assistenza.")} <Link className="text-primary underline" to={`/azienda/ordini/${ticket.order_id}?tab=finanza`}>{tr("Apri economia della commessa")}</Link></p>}
          </div>
          <div hidden={sezione !== "materiali"} className="space-y-4">
            <OrderWorkspaceNav label="Viste dei materiali" views={MATERIALI_VIEWS.filter((v) => (v.value !== "offerte" && v.value !== "acquisti") || !!canManagePurchasing)} value={vistaMateriali} onChange={vaiAVistaMateriali} />
            <div hidden={vistaMateriali !== "articoli"} className="space-y-3">
              {effectiveCompany?.id && sezione === "materiali" && vistaMateriali === "articoli" && <Suspense fallback={<Skeleton className="h-24" />}><ArticoliAssistenza companyId={effectiveCompany.id} ticketId={ticket.id} canEdit={puoModificare} /></Suspense>}
              <p className="text-sm text-muted-foreground">{tr("Materiali indicati nei rapportini: non costituiscono automaticamente uno scarico di magazzino.")}</p>
              {effectiveCompany?.id && <TicketMaterialiUsati companyId={effectiveCompany.id} ticketId={ticket.id} attivo={sezione === "materiali" && vistaMateriali === "articoli"} />}
              {ticket.order_id && canViewOrders && sezione === "materiali" && vistaMateriali === "articoli" && <details className="rounded-lg border bg-white p-4" onToggle={(event) => setArticoliCommessaAperti(event.currentTarget.open)}><summary className="cursor-pointer text-sm font-semibold">{tr("Articoli e misure della commessa collegata")}</summary><p className="my-3 text-sm text-muted-foreground">{tr("Questa vista comprende tutta la commessa e può contenere materiali di altri lavori. Le modifiche agiscono sulla commessa.")}</p>{articoliCommessaAperti && <Suspense fallback={<Skeleton className="h-24" />}><MaterialiCommessa orderId={ticket.order_id} /></Suspense>}<Button asChild size="sm" variant="outline" className="mt-3"><Link to={`/azienda/ordini/${ticket.order_id}?tab=articoli`}>{tr("Apri e modifica gli articoli nella commessa")}</Link></Button></details>}
            </div>
            <div hidden={vistaMateriali !== "acquisti"} className="space-y-4">
              {effectiveCompany?.id && <TicketMerceCard ticketId={ticket.id} orderId={ticket.order_id ?? null} companyId={effectiveCompany.id} ticket={ticket as never} canEdit={puoModificare} canViewPurchases={!!canManagePurchasing} />}
            </div>
            {vistaMateriali === "offerte" && sezione === "materiali" && canManagePurchasing && <div className="space-y-3">{effectiveCompany?.id && <Suspense fallback={<Skeleton className="h-24" />}><RichiesteOffertaAssistenza companyId={effectiveCompany.id} ticketId={ticket.id} canEdit={puoModificare} /></Suspense>}{ticket.order_id && canViewOrders && <details className="rounded-lg border bg-white p-4"><summary className="cursor-pointer text-sm font-semibold">{tr("Richieste dell'intera commessa collegata")}</summary><p className="my-3 text-sm text-muted-foreground">{tr("Possono comprendere altri lavori e non sono richieste specifiche dell'assistenza.")}</p><Suspense fallback={<Skeleton className="h-24" />}><OfferteCommessa orderId={ticket.order_id} /></Suspense></details>}</div>}
            {vistaMateriali === "bolle" && sezione === "materiali" && <div className="space-y-3">{effectiveCompany?.id && (canViewWarehouse || canManagePurchasing || canViewOrders) && <Suspense fallback={<Skeleton className="h-24" />}><BolleAssistenza companyId={effectiveCompany.id} ticketId={ticket.id} canUpload={!solaLettura && !!(canManagePurchasing || canEditWarehouse || canEditOrders)} canViewOrders={!!canViewOrders} /></Suspense>}{ticket.order_id && canViewOrders && <details className="rounded-lg border bg-white p-4"><summary className="cursor-pointer text-sm font-semibold">{tr("Bolle e DDT dell'intera commessa collegata")}</summary><p className="my-3 text-sm text-muted-foreground">{tr("Comprende anche eventuali altri lavori della commessa.")}</p><Suspense fallback={<Skeleton className="h-24" />}><BolleCommessa orderId={ticket.order_id} puoAprireDocumenti={!!canViewBilling} /></Suspense></details>}</div>}
            {vistaMateriali === "magazzino" && sezione === "materiali" && <div className="rounded-lg border bg-white p-4 text-sm"><p>{tr("I materiali dei rapportini non sono automaticamente movimenti di magazzino.")}</p>{canViewWarehouse && <Button asChild size="sm" variant="outline" className="mt-3"><Link to="/azienda/magazzino">{tr("Apri magazzino")}</Link></Button>}</div>}
          </div>
          <div hidden={sezione !== "lavoro"} className="space-y-4">
          <OrderWorkspaceNav label="Viste del lavoro" value={vistaLavoro} onChange={vaiAVistaLavoro} views={[
            { value: "lavorazioni", label: "Lavorazioni", description: "" },
            { value: "intervento", label: "Note e richiami", description: "Informazioni operative e richiami del cliente." },
            { value: "rapportini", label: "Rapportini", description: "Visite, rapportini e rendiconti." },
            { value: "attivita", label: "Attività", description: "Attività collegate all'intervento." },
            { value: "documenti", label: "Documenti e foto", description: "Allegati dell'intervento." },
          ]} />
          <div hidden={vistaLavoro !== "lavorazioni"}>
            {sezione === "lavoro" && vistaLavoro === "lavorazioni" && effectiveCompany?.id && <Suspense fallback={<Skeleton className="h-24" />}><LavorazioniAssistenza onTask={pianificaAttivita} key={ticket.id} onReports={()=>apriLavoro("rapportini")} ticketId={ticket.id} companyId={effectiveCompany.id} canEdit={puoModificare} staff={staffMembers} squadre={squadre} puoVedereProgrammazione={!!canViewOrders} /></Suspense>}
          </div>
          <div hidden={vistaLavoro !== "intervento"}>
          <div className="space-y-4">

          <div className="space-y-4">
          {puoModificare && <Button variant="outline" onClick={()=>pianificaAttivita("Richiamare · "+ticket.subject,null,null)}>Pianifica richiamo come attività</Button>}
          <TicketRichiamiCard ticketId={ticket.id} ticket={ticket as never} canEdit={puoModificare} />
          {/* Note Interne collassabili */}
          <Collapsible open={notesOpen} onOpenChange={setAperturaNote}>
            <Card>
              <CollapsibleTrigger asChild>
                <button className="w-full flex items-center justify-between p-4 text-sm font-medium hover:bg-muted/50 rounded-t-lg transition-colors">
                  <span>{tr("Note Interne")}</span>
                  <ChevronDown className={`h-4 w-4 text-muted-foreground transition-transform ${notesOpen ? 'rotate-180' : ''}`} />
                </button>
              </CollapsibleTrigger>
              <CollapsibleContent>
                <CardContent className="pt-0 px-4 pb-4 space-y-2">
                  <Textarea
                    value={internalNotes}
                    disabled={!puoModificare || !azioniTicket.modifica}
                    onChange={(e) => setBozzaNote(e.target.value)}
                    placeholder={tr("Note visibili solo allo staff...")}
                    rows={3}
                    maxLength={1000}
                    className="resize-none text-sm"
                  />
                  <Button
                    size="sm"
                    variant="outline"
                    className="w-full"
                    disabled={!puoModificare || !azioniTicket.modifica || updateTicketMutation.isPending || internalNotes === (ticket.internal_notes || "")}
                    onClick={() => updateTicketMutation.mutate({ internal_notes: internalNotes || null })}
                  >
                    <Save className="h-3.5 w-3.5 mr-1.5" />
                    {tr("Salva Note")}
                  </Button>
                </CardContent>
              </CollapsibleContent>
            </Card>
          </Collapsible>

          </div>
          </div>
          </div>
          <div hidden={vistaLavoro !== "rapportini"} className="space-y-3">
            <div role="group" aria-label={tr("Rapportini e rendiconti")} className="inline-flex rounded-md border bg-muted/40 p-0.5">
              {[
                { id: "rapportini" as const, label: tr("Rapportini") },
                ...(canViewCosts ? [{ id: "rendiconti" as const, label: tr("Rendiconti al committente") }] : []),
              ].map((voce) => <button key={voce.id} type="button" aria-pressed={sezioneDiario === voce.id} onClick={() => vaiADiario(voce.id)} className={`h-7 rounded px-3 text-xs font-medium transition-colors ${sezioneDiario === voce.id ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground"}`}>{voce.label}</button>)}
            </div>
            <div hidden={sezioneDiario !== "rapportini"}><RapportiniIntervento ticketId={ticket.id} canEdit={puoModificare} /></div>
          <div hidden={sezioneDiario !== "rendiconti" || !canViewCosts} className="space-y-4">
          {(rendicontoVisitato || (sezione === "lavoro" && vistaLavoro === "rapportini" && sezioneDiario === "rendiconti")) && ticket.order_id && canViewOrders && canViewOrderAmounts && (
            <Card><CardContent className="space-y-2 p-4">
              <h3 className="text-sm font-semibold">{tr("Rendiconti al committente")}</h3>
              <p className="text-sm text-muted-foreground">{tr("Apri i rendiconti della commessa collegata. Comprendono tutte le lavorazioni della commessa, non solo questa assistenza.")}</p>
              <details className="rounded-lg border p-3">
                <summary className="cursor-pointer text-sm font-medium">{tr("Gestisci i rendiconti della commessa")}</summary>
                <p className="mt-2 text-xs text-muted-foreground">{tr("I rapportini di assistenza non vengono importati automaticamente: verifica le voci del rendiconto prima di confermarlo.")}</p>
                <div className="mt-3"><Suspense fallback={<Skeleton className="h-24" />}><RendicontiGiornalieri orderId={ticket.order_id} /></Suspense></div>
              </details>
              <Button asChild variant="outline" size="sm"><Link to={`/azienda/ordini/${ticket.order_id}?tab=cantiere&vista_cantiere=diario&sezione=rendiconti`}>{tr("Apri rendiconti della commessa")}</Link></Button>
            </CardContent></Card>
          )}
          {(rendicontoVisitato || (sezione === "lavoro" && vistaLavoro === "rapportini" && sezioneDiario === "rendiconti")) && !ticket.order_id && canViewCosts && effectiveCompany?.id && <Suspense fallback={<Skeleton className="h-24" />}><RendicontoAssistenza key={ticket.id} ticketId={ticket.id} companyId={effectiveCompany.id} titolo={ticket.subject} canEdit={puoModificare} /></Suspense>}

          </div>
          </div>
          <div hidden={vistaLavoro !== "documenti"}>
            <TicketAttachments ticketId={ticket.id} canUpload={puoModificare} />
          </div>
          <div hidden={vistaLavoro !== "attivita"} className="space-y-4">
          {/* Flusso di lavoro: crea in blocco le attività dell'assistenza,
              già incatenate e assegnate come configurato in "Gestisci". */}
          <div className="flex items-center gap-2 flex-wrap rounded-lg border bg-muted/20 px-3 py-2">
            <ListChecks className="h-4 w-4 shrink-0 text-muted-foreground" />
            <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{tr("Flusso")}</span>
            <span className="text-xs text-muted-foreground max-md:hidden">{tr("Crea le attività standard dell'assistenza.")}</span>
            <div className="ml-auto flex items-center gap-2">
              <Button
                size="sm"
                className="h-7 text-xs"
                disabled={!puoModificare || flussoInCorso || !effectiveCompany?.id}
                onClick={async () => {
                  if (!effectiveCompany?.id) return;
                  setFlussoInCorso(true);
                  try {
                    const { created } = await applyPlaybookToTicket({
                      companyId: effectiveCompany.id,
                      ticketId: ticket.id,
                      category: ticket.category,
                      baseDate: new Date(ticket.created_at ?? Date.now()),
                      assignedTo: ticket.assigned_to,
                    });
                    // "0 create" non è un errore: vuol dire che il flusso c'è già.
                    toast.success(created > 0
                      ? tr("{created} attività create dal flusso assistenza.", { created: String(created ?? "") })
                      : tr("Il flusso è già applicato a questo ticket."));
                    queryClient.invalidateQueries({ queryKey: queryKeys.tasks.all });
                  } catch (e) {
                    toast.error("Non riesco ad applicare il flusso: " + (e instanceof Error ? e.message : "riprova"));
                  } finally {
                    setFlussoInCorso(false);
                  }
                }}
              >
                <Sparkles className="h-3.5 w-3.5 mr-1" />
                {flussoInCorso ? tr("Applico…") : tr("Applica flusso")}
              </Button>
              <Button variant="ghost" size="sm" className="h-7 text-xs text-muted-foreground max-md:hidden" disabled={!puoModificare} onClick={() => setEditorFlussoAperto(true)}>
                {tr("Gestisci")}
              </Button>
            </div>
          </div>

          {/* Linked Tasks */}
          {sezione === "lavoro" && vistaLavoro === "attivita" && <LinkedTasks
            ticketId={ticket.id}
            category="assistenza"
            companyId={effectiveCompany?.id}
            editable={puoModificare}
          />}

          {effectiveCompany?.id && (
            <PlaybookEditorDialog
              open={editorFlussoAperto}
              onOpenChange={setEditorFlussoAperto}
              companyId={effectiveCompany.id}
              ambito="ticket"
              vertical={ticket.category ?? null}
            />
          )}
          </div>
          </div>
        </div>

        {/* Informazioni operative e attività collegate all'intervento. */}
        <div hidden={sezione !== "panoramica"} className="min-w-0 space-y-4">
          {ticket.descrizione && <Card><CardContent className="p-4"><h2 className="mb-3 text-sm font-semibold">{tr("Richiesta del cliente")}</h2><p className="whitespace-pre-wrap break-words text-sm leading-6">{ticket.descrizione}</p></CardContent></Card>}
          {sezione === "panoramica" && <LinkedTasks ticketId={ticket.id} category="assistenza" companyId={effectiveCompany?.id} editable={puoModificare} title={tr("Attività dell'intervento")} description={tr("Attività da svolgere e completate, collegate a questa assistenza.")} />}
          {effectiveCompany?.id && <TicketAIActivity companyId={effectiveCompany.id} ticketId={ticket.id}/>}
        </div>
      </div>

      {puoModificare && bozzaAttivita && bozzaAttivita.ticket_id===ticket.id && <Suspense fallback={<Skeleton className="h-12"/>}><NuovaAttivita open onOpenChange={v=>{if(!v)preparaAttivita(null)}} task={bozzaAttivita} defaultTicketId={ticket.id} defaultCategory="assistenza" onSaved={()=>{void queryClient.invalidateQueries({queryKey:queryKeys.tasks.all});preparaAttivita(null)}}/></Suspense>}
      <Dialog open={confermaChiusura && puoChiudere} onOpenChange={setConfermaChiusura}>
        <DialogContent>
          <DialogHeader><DialogTitle>{tr("Chiudi intervento")}</DialogTitle></DialogHeader>
          <p role="status" className="rounded-md bg-slate-50 p-3 text-sm">{verificaRapportino.isFetching ? tr("Verifica rapportini…") : verificaRapportino.isError ? tr("Verifica rapportini non disponibile.") : !verificaRapportino.data?.length ? tr("Nessun rapportino registrato.") : verificaRapportino.data.every(r=>!r.stato||r.stato==="bozza") ? tr("Sono presenti solo bozze di rapportino.") : tr("Rapportino presente.")}</p>
          <p className="text-sm text-muted-foreground">{tr("Puoi compilare il rapportino con note, ore e firma, oppure chiudere senza rapportino se non è necessario.")}</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setConfermaChiusura(false); navigate(`/azienda/assistenza/${ticket.id}/chiudi`); }}>{tr("Compila rapportino")}</Button>
            <Button disabled={!puoChiudere || chiudiMutation.isPending} onClick={() => { chiudiMutation.mutate(); setConfermaChiusura(false); }}>{tr("Chiudi senza rapportino")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog Escalation Ticket → Intervento */}
      <Dialog open={escalationOpen} onOpenChange={setEscalationOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Wrench className="h-5 w-5 text-orange-500" />
              {tr("Converti in Intervento")}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="ticket-escalation-indirizzo">{tr("Indirizzo intervento")}</Label>
              <CampoIndirizzo
                id="ticket-escalation-indirizzo"
                placeholder={tr("Via Roma 1, Milano...")}
                value={escalationIndirizzo}
                onChange={setEscalationIndirizzo}
              />
            </div>
            <div className="space-y-1.5">
              <Label>{tr("Data/ora prevista")}</Label>
              <Input
                type="datetime-local"
                value={escalationData}
                onChange={(e) => setEscalationData(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>{tr("Assegna tecnico")}</Label>
              <Select value={escalationTecnicoId} onValueChange={setEscalationTecnicoId}>
                <SelectTrigger><SelectValue placeholder={tr("Seleziona tecnico...")} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__unassign__">{tr("Nessuno")}</SelectItem>
                  {tecnici.map((t) => (
                    <SelectItem key={t.id} value={t.id}>{[t.first_name, t.last_name].filter(Boolean).join(" ") || t.id}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>{tr("Note per il tecnico")}</Label>
              <Textarea
                placeholder={tr("Istruzioni specifiche per il tecnico...")}
                value={escalationNote}
                onChange={(e) => setEscalationNote(e.target.value)}
                rows={3}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEscalationOpen(false)}>{tr("Annulla")}</Button>
            <Button
              onClick={() => escalationMutation.mutate()}
              disabled={escalationMutation.isPending}
              className="bg-orange-600 hover:bg-orange-700 text-white"
            >
              {escalationMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {tr("Converti in Intervento")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Appuntamento in calendario, pre-compilato dai dati ticket */}
      <AppointmentDialog
        open={appointmentOpen}
        onOpenChange={setAppointmentOpen}
        defaultOrderId={ticket.order_id ?? undefined}
        defaultDate={
          ticket.data_intervento_prevista
            ? new Date(ticket.data_intervento_prevista).toISOString().slice(0, 10)
            : undefined
        }
        defaultTime={
          ticket.data_intervento_prevista
            ? (() => {
                const d = new Date(ticket.data_intervento_prevista!);
                return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
              })()
            : undefined
        }
        showOrderSelect
        hideMarketingFields
        requireTime
        defaultAppointmentType="assistenza"
        defaultTitle={ticket.subject ? `Assistenza · ${ticket.subject}` : "Assistenza cliente"}
        defaultAddress={ticket.indirizzo_intervento}
        defaultAssignedTo={ticket.assigned_to}
        onSaved={() => {
          setAppointmentOpen(false);
          queryClient.invalidateQueries({ queryKey: ["appointments"] });
          toast.success(tr("Appuntamento creato in calendario"));
        }}
      />

      {/* Scrivi al cliente: WhatsApp o Email, la stessa finestra delle commesse. */}
      <QuickContactSendDialog
        open={contattoCanale !== null}
        onOpenChange={(o) => { if (!o) setContattoCanale(null); }}
        contactId={ticket.customer_id}
        name={ticket.customer ? `${ticket.customer.first_name ?? ""} ${ticket.customer.last_name ?? ""}`.trim() : null}
        phone={ticket.customer?.phone}
        email={emailCliente ?? undefined}
        context={ticket.subject}
        defaultChannel={contattoCanale ?? "whatsapp"}
        orderId={ticket.order_id}
      />
    </div>
  );
}
