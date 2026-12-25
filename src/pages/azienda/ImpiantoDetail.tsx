import { WorkspaceTabs } from "@/components/ui/workspace-tabs";
import { useIsMobile } from "@/hooks/use-mobile";
import { TestataScheda } from "@/components/orders/TestataScheda";
import { usePermissions } from "@/hooks/usePermissions";
import { useManutenzioneAuthorization } from "@/hooks/useManutenzioneAuthorization";
import { useTicketsAuthorization } from "@/hooks/useTicketsAuthorization";
import { useInterventiAuthorization } from "@/hooks/useInterventiAuthorization";
import { lazy, Suspense, useRef, useState } from "react";
import { Link, Navigate, useLocation, useParams, useNavigate, useSearchParams } from "react-router-dom";
import { datiContrattoManutenzione } from "@/lib/contratti/contrattiDaModello";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { NuovoInterventoDialog } from "@/components/interventi/NuovoInterventoDialog";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ArrowLeft, AlertCircle, Plus, Loader2, Wrench, Pencil, Archive, ArchiveRestore, MessageCircle, Mail, History, Camera, Receipt, Settings, FileText, Calendar, LayoutDashboard, Package, Wallet, Users, ClipboardCheck } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { statoManutenzione, etichettaScadenza } from "@/lib/manutenzione/statoManutenzione";
import { QuickContactSendDialog } from "@/components/contacts/QuickContactSendDialog";
import { RapportiniIntervento } from "@/components/tickets/RapportiniIntervento";
import { EntityCustomFieldsSection } from "@/components/shared/EntityCustomFieldsSection";
import { areaOperativa, listaAreeOperative, listaVisteOperative, vistaOperativa } from "@/components/shared/stileSchedaOperativa";
import { CreaFatturaAssistenzaDialog } from "@/components/tickets/CreaFatturaAssistenzaDialog";
import { OrderWorkspaceNav } from "@/components/orders/OrderWorkspaceNav";
import { MATERIALI_VIEWS } from "@/lib/orders/detailNavigation";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { format, differenceInDays } from "date-fns";
import { toast } from "sonner";
import { useAuth } from "@/contexts/AuthContext";
import { ContrattoDialog } from "@/components/manutenzione/ContrattoDialog";
import { RinnovaContrattoDialog } from "@/components/manutenzione/RinnovaContrattoDialog";
import { useAggiornaContratti, useCanoniDaFatturare, useContratto } from "@/hooks/useContrattoManutenzione";
import { dataIt, FATTURAZIONE, statoRinnovo } from "@/lib/manutenzione/contratto";
import { costoGaranzia, costoIntervento } from "@/lib/manutenzione/costoIntervento";
import { useCommessaDellaScheda } from "@/hooks/useManutenzioniNelleCommesse";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

const STATI_CONTRATTO: Record<string, string> = { sospeso: "Sospeso", terminato: "Cessato" };

const SchedaIntervento = lazy(() => import("@/pages/azienda/TicketDetail").then((m) => ({ default: m.SchedaTicket })));
const LavorazioniManutenzione = lazy(() => import("@/components/tickets/LavorazioniAssistenza").then((m) => ({ default: m.LavorazioniAssistenza })));
const ArticoliIntervento = lazy(() => import("@/components/tickets/ArticoliAssistenza").then((m) => ({ default: m.ArticoliAssistenza })));
const OfferteIntervento = lazy(() => import("@/components/tickets/RichiesteOffertaAssistenza").then((m) => ({ default: m.RichiesteOffertaAssistenza })));
const OrdiniIntervento = lazy(() => import("@/components/tickets/TicketMerceCard").then((m) => ({ default: m.TicketMerceCard })));
const DdtIntervento = lazy(() => import("@/components/tickets/BolleAssistenza").then((m) => ({ default: m.BolleAssistenza })));
const ContrattoDaModelloDialog = lazy(() => import("@/components/condizioni/ContrattoDaModelloDialog"));
const FattureCanone = lazy(() => import("@/components/tickets/FattureCanoneManutenzione").then((m) => ({ default: m.FattureCanoneManutenzione })));
type InterventoImpianto = Pick<Tables<"tickets">, "id" | "subject" | "status" | "priority" | "tipo" | "data_intervento_prevista" | "created_at" | "assigned_to" | "order_id" | "merce_stato" | "merce_mancante"> & Partial<Tables<"tickets">>;

export default function ImpiantoDetail() {
  const { id } = useParams<{ id: string }>();
  return <SchedaManutenzione id={id} />;
}

/**
 * La scheda di una manutenzione. È la stessa nelle due strade: da sola (Assistenza → Manutenzioni) o come
 * sottocommessa di una commessa «Manutenzioni» (`macro`). Se è in una commessa, si apre sempre lì: una pagina sola.
 */
export function SchedaManutenzione({ id, macro = null }: { id: string | undefined; macro?: { id: string; nome: string; clienteId: string | null } | null }) {
  const t = useT();
  const telefono = useIsMobile();
  const { search } = useLocation();
  const permissions = usePermissions();
  const azioniManutenzione = useManutenzioneAuthorization();
  const azioniTicket = useTicketsAuthorization();
  const azioniIntervento = useInterventiAuthorization();
  // Registrare una visita è «programmare» la manutenzione; un intervento nuovo
  // è «aprire» il ticket e «programmare» l'intervento.
  const puoNuovoIntervento = azioniTicket.apri && azioniIntervento.programma;
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const { effectiveCompany } = useAuth();
  const operazioneEsecuzione = useRef<{ dati: string; id: string } | null>(null);
  const [esecuzioneOpen, setEsecuzioneOpen] = useState(false);
  const [selectedPianoId, setSelectedPianoId] = useState<string | null>(null);
  const [esecuzioneForm, setEsecuzioneForm] = useState({ data: new Date().toLocaleDateString("en-CA"), esito: "ok", note: "" });
  const [nuovoInterventoOpen, setNuovoInterventoOpen] = useState(false);
  // ── Correggere e disfare (ondata 4) ────────────────────────────────────
  // La scheda impianto era di sola lettura: una matricola sbagliata o un
  // impianto smantellato restavano lì com'erano, per sempre.
  const [modificaOpen, setModificaOpen] = useState(false);
  const [fatturaOpen, setFatturaOpen] = useState(false);
  const [contrattoPdfOpen, setContrattoPdfOpen] = useState(false);
  const [contattoCanale, setContattoCanale] = useState<"whatsapp" | "email" | null>(null);
  const [archiviaOpen, setArchiviaOpen] = useState(false);
  const [formImpianto, setFormImpianto] = useState({
    tipo_impianto: "", marca: "", modello: "", matricola: "",
    data_installazione: "", garanzia_scadenza: "", note_tecniche: "",
  });
  const [contrattoAperto, setContrattoAperto] = useState<"modifica" | "nuovo" | "rinnova" | null>(null);

  const { data: impianto, isLoading, isError: impiantoError } = useQuery({
    queryKey: ["impianto", id, effectiveCompany?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("impianti_cliente")
        .select("*, customer:profiles!impianti_cliente_customer_id_fkey(id, first_name, last_name, email, phone, business_name, fiscal_code, vat_number, address, city, postal_code, province)")
        .eq("company_id", effectiveCompany!.id)
        .eq("id", id!)
        .single();
      if (error) throw error;
      return data;
    },
    enabled: !!id && !!effectiveCompany?.id,
  });

  // La colonna arriva col tipo «Manutenzioni»: prima non c'è, e la scheda resta qui.
  const commessaCollegata = (impianto as { commessa_manutenzione_id?: string | null } | undefined)?.commessa_manutenzione_id;
  const { data: commessaViva } = useCommessaDellaScheda(commessaCollegata, !macro && !!permissions.canViewOrders);

  // Il suo contratto e quello di tutta la commessa: possono esserci tutti e due, e i canoni si sommano.
  const { data: contratti } = useContratto(id, macro?.id ?? null);
  const contratto = contratti?.suo ?? null;
  const comune = contratti?.comune ?? null;
  // Rinnovo e canoni maturati ci sono solo dove il database li conosce: la colonna lo dice.
  const conCanoni = !!contratto && "visite_comprese" in contratto;
  const { data: canoni = [] } = useCanoniDaFatturare(macro?.id ?? null, conCanoni && !!permissions.canViewBilling);
  const canone = canoni.find((c) => c.contratto_id === contratto?.id);
  const aggiornaContratti = useAggiornaContratti();

  const { data: piani = [], isPending: caricamentoPiani, isError: errorePiani, refetch: ricaricaPiani } = useQuery({
    queryKey: ["piani-impianto", id, effectiveCompany?.id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("piani_manutenzione")
        .select("*, tecnico:profiles!piani_manutenzione_tecnico_preferito_fkey(first_name, last_name)")
        .eq("company_id", effectiveCompany!.id)
        .eq("impianto_id", id!)
        .order("prossima_scadenza", { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!id && !!effectiveCompany?.id,
  });

  const { data: interventiImpianto = [], isLoading: caricaInterventi, isError: erroreInterventi, refetch: ricaricaInterventi } = useQuery({
    queryKey: ["interventi-impianto", id, !!permissions.canViewCosts, effectiveCompany?.id],
    queryFn: async () => {
      if (!id || !effectiveCompany?.id) return [];
      const { data, error } = await supabase
        .from("tickets")
        .select(`id, subject, status, priority, tipo, data_intervento_prevista, created_at, assigned_to, order_id, merce_stato, merce_mancante, piano_visita_id${permissions.canViewCosts ? ", a_pagamento, motivo_gratuito, pagato, importo_finale, importo_preventivato, costo_materiale, costo_trasferta, costo_orario_applicato, ore_effettive, durata_ore" : ""}`)
        .eq("impianto_id", id)
        .eq("company_id", effectiveCompany.id)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data ?? []) as unknown as InterventoImpianto[];
    },
    enabled: !!id && !!effectiveCompany?.id,
  });

  const idsInterventi = interventiImpianto.map((iv) => iv.id).sort();
  const { data: attivitaInterventi = [], isLoading: caricaAttivita, isError: erroreAttivita, refetch: ricaricaAttivita } = useQuery({
    queryKey: ["attivita-manutenzione", effectiveCompany?.id, idsInterventi],
    enabled: !!effectiveCompany?.id && idsInterventi.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.from("tasks").select("id,title,status,ticket_id").eq("company_id", effectiveCompany!.id).in("ticket_id", idsInterventi).order("created_at", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
  });

  const fasiAperte = searchParams.get("scheda") === "lavoro" && searchParams.get("vista_lavoro") === "lavorazioni";
  const { data: personaleFasi = [], isError: errorePersonaleFasi, isLoading: caricaPersonaleFasi } = useQuery({
    queryKey: ["personale-fasi-manutenzione", effectiveCompany?.id], enabled: fasiAperte && !!effectiveCompany?.id,
    queryFn: async () => {
      const { data: permessi, error } = await supabase.from("staff_permissions").select("user_id").eq("company_id", effectiveCompany!.id);
      if (error) throw error;
      const ids = (permessi ?? []).map((p) => p.user_id);
      if (!ids.length) return [];
      const { data, error: errorProfili } = await supabase.from("profiles").select("id, first_name, last_name").in("id", ids).limit(200);
      if (errorProfili) throw errorProfili;
      return data ?? [];
    },
  });
  const { data: squadreFasi = [], isError: erroreSquadreFasi, isLoading: caricaSquadreFasi } = useQuery({
    queryKey: ["squadre-interne", effectiveCompany?.id], enabled: fasiAperte && !!effectiveCompany?.id,
    queryFn: async () => {
      const { data, error } = await supabase.from("external_teams").select("id,name").eq("company_id", effectiveCompany!.id).eq("kind", "interna").eq("is_active", true).order("name");
      if (error) throw error;
      return data ?? [];
    },
  });

  /** I materiali di tutti i rapportini di questa manutenzione, messi insieme:
   *  erano già scritti dentro ogni rapportino, ma non li sommava nessuno. */
  const { data: rapportiniMateriali = [], isLoading: caricaMateriali, isError: erroreMateriali, refetch: ricaricaMateriali } = useQuery({
    queryKey: ["materiali-manutenzione", id],
    queryFn: async () => {
      if (!id) return [];
      const { data, error } = await supabase
        .from("rapportini_intervento")
        .select("id, numero, data_intervento, materiali_usati, ticket_id")
        .eq("impianto_id", id)
        .order("data_intervento", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
    enabled: !!id,
  });

  const { data: esecuzioni = [], isLoading: caricaEsecuzioni, isError: erroreEsecuzioni, refetch: ricaricaEsecuzioni } = useQuery({
    queryKey: ["esecuzioni-impianto", id, piani.map((p) => p.id)],
    queryFn: async () => {
      if (piani.length === 0) return [];
      const { data, error } = await supabase
        .from("esecuzioni_manutenzione")
        .select("*, piano:piani_manutenzione(titolo)")
        .in("piano_id", piani.map((p) => p.id))
        .order("data_esecuzione", { ascending: false });
      if (error) throw error;
      return data ?? [];
    },
    enabled: piani.length > 0,
  });

  const registraEsecuzioneMutation = useMutation({
    mutationFn: async () => {
      if (permissions.solaLettura) throw new Error(t("Modalità di sola lettura"));
      if (!selectedPianoId) throw new Error(t("Seleziona un piano"));
      if (!esecuzioneForm.data) throw new Error(t("La data è obbligatoria"));
      if (!id) throw new Error(t("Manutenzione non disponibile"));
      const dati = {
        p_piano_id: selectedPianoId,
        p_impianto_id: id,
        p_data: esecuzioneForm.data,
        p_esito: esecuzioneForm.esito,
        p_note: esecuzioneForm.note.trim() || null,
      };
      const versione = JSON.stringify(dati);
      if (operazioneEsecuzione.current?.dati !== versione) {
        operazioneEsecuzione.current = { dati: versione, id: crypto.randomUUID() };
      }
      const { error } = await supabase.rpc("manutenzione_registra_esecuzione", {
        ...dati,
        p_operazione: operazioneEsecuzione.current.id,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      operazioneEsecuzione.current = null;
      toast.success(t("Esecuzione registrata"));
      queryClient.invalidateQueries({ queryKey: ["esecuzioni-impianto", id] });
      queryClient.invalidateQueries({ queryKey: ["piani-impianto", id] });
      queryClient.invalidateQueries({ queryKey: ["piani-attivi", effectiveCompany?.id] });
      queryClient.invalidateQueries({ queryKey: ["cal-manutenzioni", effectiveCompany?.id] });
      setEsecuzioneOpen(false);
    },
    onError: (e: Error) => toast.error(e.message || t("Errore nella registrazione")),
  });

  /** La visita vicina diventa un intervento da sola: scelta su ogni ricorrenza, spenta di base. */
  const preparaVisita = useMutation({
    mutationFn: async ({ pianoId, attiva }: { pianoId: string; attiva: boolean }) => {
      if (permissions.solaLettura) throw new Error(t("Modalità di sola lettura"));
      const { data, error } = await supabase.from("piani_manutenzione")
        .update({ prepara_intervento: attiva } as never)
        .eq("id", pianoId).eq("company_id", effectiveCompany!.id).select("id");
      if (error) throw error;
      if (!data?.length) throw new Error(t("Salvataggio non riuscito"));
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["piani-impianto", id] }),
    onError: (e: Error) => toast.error(e.message || t("Salvataggio non riuscito")),
  });

  /** Riempie il modulo di modifica coi dati attuali e lo apre. */
  const apriModificaImpianto = () => {
    if (!impianto) return;
    setFormImpianto({
      tipo_impianto: impianto.tipo_impianto ?? "",
      marca: impianto.marca ?? "",
      modello: impianto.modello ?? "",
      matricola: impianto.matricola ?? "",
      data_installazione: impianto.data_installazione ?? "",
      garanzia_scadenza: impianto.garanzia_scadenza ?? "",
      note_tecniche: impianto.note_tecniche ?? "",
    });
    setModificaOpen(true);
  };

  const salvaImpianto = useMutation({
    mutationFn: async () => {
      if (permissions.solaLettura) throw new Error(t("Modalità di sola lettura"));
      if (!formImpianto.tipo_impianto.trim()) throw new Error(t("Il tipo è obbligatorio"));
      const { error } = await supabase
        .from("impianti_cliente")
        .update({
          tipo_impianto: formImpianto.tipo_impianto.trim(),
          marca: formImpianto.marca.trim() || null,
          modello: formImpianto.modello.trim() || null,
          matricola: formImpianto.matricola.trim() || null,
          data_installazione: formImpianto.data_installazione || null,
          garanzia_scadenza: formImpianto.garanzia_scadenza || null,
          note_tecniche: formImpianto.note_tecniche.trim() || null,
        })
        .eq("id", id!)
        .eq("company_id", effectiveCompany!.id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("Manutenzione aggiornata"));
      queryClient.invalidateQueries({ queryKey: ["impianto", id] });
      setModificaOpen(false);
    },
    onError: (e: Error) => toast.error(e.message || t("Salvataggio non riuscito")),
  });

  /**
   * Archivia invece di cancellare: `impianti_cliente.attivo` esiste già e
   * l'elenco manutenzione filtra su di lui. Così un impianto smantellato esce
   * dalle liste ma non si porta dietro nel nulla contratti, piani e interventi
   * che lo citano — e si può rimettere.
   */
  const cambiaArchiviazione = useMutation({
    mutationFn: async (attivo: boolean) => {
      if (permissions.solaLettura) throw new Error(t("Modalità di sola lettura"));
      const { error } = await supabase
        .from("impianti_cliente")
        .update({ attivo })
        .eq("id", id!)
        .eq("company_id", effectiveCompany!.id);
      if (error) throw error;
      return attivo;
    },
    onSuccess: (attivo) => {
      toast.success(attivo ? t("Manutenzione ripristinata") : t("Manutenzione archiviata"));
      queryClient.invalidateQueries({ queryKey: ["impianto", id] });
      setArchiviaOpen(false);
    },
    onError: (e: Error) => toast.error(e.message || t("Operazione non riuscita")),
  });

  const rinnovo = contratto ? statoRinnovo(contratto, new Date().toLocaleDateString("en-CA")) : null;

  if (isLoading) return (
    <div className="p-6 space-y-4">
      <Skeleton className="h-8 w-48" />
      <Skeleton className="h-40 w-full rounded-lg" />
    </div>
  );

  if (impiantoError) return (
    <div className="p-6 max-w-md mx-auto">
      <Alert variant="destructive">
        <AlertCircle className="h-4 w-4" />
        <AlertDescription>{t("Non riesco a leggere la manutenzione. Riprova.")}</AlertDescription>
      </Alert>
      <Button variant="outline" className="mt-4" onClick={() => navigate("/azienda/manutenzione")}>{t("Torna alla lista")}</Button>
    </div>
  );

  if (!impianto) return (
    <div className="p-6 text-center py-20">
      <AlertCircle className="h-12 w-12 text-gray-300 mx-auto mb-3" />
      <p className="text-gray-500">{t("Manutenzione non trovata")}</p>
      <Button variant="outline" className="mt-4" onClick={() => navigate("/azienda/manutenzione")}>{t("Torna alla lista")}</Button>
    </div>
  );

  if (!macro && commessaCollegata && commessaViva) return <Navigate replace to={`/azienda/ordini/${commessaViva}${search}`} />;

  const garanziaGiorni = impianto.garanzia_scadenza ? differenceInDays(new Date(impianto.garanzia_scadenza), new Date()) : null;

  // ── Quello che la testata deve dire senza far scorrere ───────────────────
  const pianoPrincipale = (piani as any[]).find((pi) => pi.prossima_scadenza) ?? (piani as any[])[0] ?? null;
  const stato = statoManutenzione(pianoPrincipale?.prossima_scadenza ?? null, piani.length > 0);
  const pallinoStato = stato === "scaduta" ? "bg-red-500" : stato === "in_scadenza" ? "bg-amber-500" : stato === "in_regola" ? "bg-emerald-500" : "bg-slate-400";
  const incaricato = [pianoPrincipale?.tecnico?.first_name, pianoPrincipale?.tecnico?.last_name].filter(Boolean).join(" ");
  const clienteNome = [(impianto.customer as any)?.first_name, (impianto.customer as any)?.last_name].filter(Boolean).join(" ");

  // ── I soldi: si sommano gli interventi, il calcolo del singolo esiste già ─
  const interventiSoldi = (interventiImpianto as any[]);
  const importoDi = (iv: any) => Number(iv.importo_finale ?? iv.importo_preventivato ?? 0);
  const incassato = interventiSoldi.filter((iv) => iv.a_pagamento && iv.pagato).reduce((n, iv) => n + importoDi(iv), 0);
  const daIncassare = interventiSoldi.filter((iv) => iv.a_pagamento && !iv.pagato).reduce((n, iv) => n + importoDi(iv), 0);
  const costoTotale = interventiSoldi.reduce((n, iv) => n + costoIntervento(iv), 0);
  const inGaranzia = costoGaranzia(interventiSoldi);
  const margine = incassato + daIncassare - costoTotale;
  const eur = (n: number) => n.toLocaleString("it-IT", { style: "currency", currency: "EUR" });
  const costiIncompleti = interventiSoldi.filter((iv) => iv.ore_effettive == null || iv.costo_orario_applicato == null || iv.costo_trasferta == null || iv.costo_materiale == null).length;
  const ricaviDaDefinire = interventiSoldi.filter((iv) => iv.a_pagamento && iv.importo_finale == null && iv.importo_preventivato == null).length;
  const costiIndicati = interventiSoldi.some((iv) => iv.ore_effettive != null || iv.durata_ore != null || iv.costo_trasferta != null || iv.costo_materiale != null);

  // ── I materiali di tutti i rapportini, una riga per materiale ────────────
  const righeMateriali = (rapportiniMateriali as any[]).flatMap((r) =>
    (Array.isArray(r.materiali_usati) ? r.materiali_usati : []).map((m: any, i: number) => ({
      key: `${r.id}-${i}`,
      nome: m?.nome ?? m?.descrizione ?? "—",
      quantita: m?.quantita ?? null,
      unita: m?.unita ?? "",
      data: r.data_intervento as string | null,
      ticketId: r.ticket_id as string | null,
    })),
  );

  // La scheda aperta sta nell'indirizzo: le notifiche e i link salvati
  // riaprono quella giusta, e il vecchio indirizzo senza «scheda» apre la
  // Panoramica, cioè quello che si vedeva prima in cima alla pagina.
  const schedaRichiesta = searchParams.get("scheda");
  const scheda = schedaRichiesta === "soldi" ? "economia" : ["panoramica", "lavoro", "materiali", "costi", "economia"].includes(schedaRichiesta ?? "") ? schedaRichiesta! : "panoramica";
  const vistaRichiesta = searchParams.get("vista_lavoro");
  const vistaLavoro = ["lavorazioni", "interventi", "visite", "rapportini", "attivita", "intervento","documenti"].includes(vistaRichiesta ?? "") ? vistaRichiesta! : "interventi";
  const vistaMaterialiRichiesta = searchParams.get("vista_materiali");
  const visteMateriali = MATERIALI_VIEWS.filter((v) => (v.value !== "offerte" && v.value !== "acquisti") || !!permissions.canManagePurchasing).map((v) => ({ ...v, description: "" }));
  const vistaMateriali = visteMateriali.find((v) => v.value === vistaMaterialiRichiesta)?.value ?? "articoli";
  const idMateriali = searchParams.get("intervento_materiali");
  const interventoMateriali = interventiImpianto.find((iv) => iv.id === idMateriali) ?? (!idMateriali && interventiImpianto.length === 1 ? interventiImpianto[0] : undefined);
  const vaiAVistaLavoro = (value: string, apriLavoro = false) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (apriLavoro) next.set("scheda", "lavoro");
      if (value === "interventi") next.delete("vista_lavoro"); else next.set("vista_lavoro", value);
      return next;
    }, { replace: true });
  };
  const vaiAScheda = (v: string) => {
    const next = new URLSearchParams(searchParams);
    next.set("scheda", v);
    setSearchParams(next, { replace: true });
  };

  const interventoAperto = searchParams.get("intervento_manutenzione");
  // Quelle preparate da sole non hanno ancora una data: sono visite lo stesso, da programmare.
  const visiteInArrivo = interventiImpianto.filter((iv) => (iv.data_intervento_prevista || iv.piano_visita_id) && !["risolto", "chiuso", "annullato"].includes(iv.status ?? ""));

  const apriIntervento = (ticketId: string, sezione: "panoramica" | "lavoro" | "materiali" | "costi" | "economia" = "panoramica", vista?: string) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set("intervento_manutenzione", ticketId);
      next.set("ritorno_manutenzione", scheda);
      if (scheda === "lavoro" && vistaLavoro !== "interventi") next.set("ritorno_vista_lavoro", vistaLavoro); else next.delete("ritorno_vista_lavoro");
      if (scheda === "materiali") next.set("ritorno_vista_materiali", vistaMateriali); else next.delete("ritorno_vista_materiali");
      next.set("scheda", sezione);
      for (const chiave of ["vista_lavoro", "vista_materiali", "vista_costi", "vista_economia", "sezione_diario"]) next.delete(chiave);
      if (sezione === "lavoro" && vista) next.set("vista_lavoro", vista);
      if (sezione === "materiali" && vista) next.set("vista_materiali", vista);
      return next;
    });
  };

  /** Se la visita ha già il suo intervento aperto si chiude quello: registrarla qui lo lascerebbe in sospeso. */
  const segnaVisita = (pianoId: string | null) => {
    const aperto = permissions.canEditTickets === false ? undefined
      : visiteInArrivo.find((iv) => iv.piano_visita_id === pianoId && iv.status !== "da_fatturare");
    if (pianoId && aperto) {
      toast.info(t("Questa visita ha già il suo intervento: chiudilo da qui."));
      apriIntervento(aperto.id, "lavoro", "intervento");
      return;
    }
    setSelectedPianoId(pianoId);
    setEsecuzioneOpen(true);
  };
  const chiudiIntervento = () => {
    void queryClient.invalidateQueries({ queryKey: ["attivita-manutenzione"] });
    void queryClient.invalidateQueries({ queryKey: ["interventi-impianto", id] });
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete("intervento_manutenzione");
      const ritorno = next.get("ritorno_manutenzione");
      const ritornoVista = next.get("ritorno_vista_lavoro");
      const ritornoMateriali = next.get("ritorno_vista_materiali");
      next.delete("ritorno_manutenzione");
      next.delete("ritorno_vista_lavoro");
      next.delete("ritorno_vista_materiali");
      next.set("scheda", ["panoramica", "lavoro", "materiali", "costi", "economia"].includes(ritorno ?? "") ? ritorno! : "lavoro");
      for (const chiave of ["vista_lavoro", "vista_materiali", "vista_costi", "vista_economia", "sezione_diario"]) next.delete(chiave);
      if (ritorno === "lavoro" && ["lavorazioni", "visite", "rapportini", "attivita", "intervento","documenti"].includes(ritornoVista ?? "")) next.set("vista_lavoro", ritornoVista!);
      if (ritorno === "materiali" && visteMateriali.some((v) => v.value === ritornoMateriali)) next.set("vista_materiali", ritornoMateriali!);
      return next;
    });
  };
  if (interventoAperto) {
    if (caricaInterventi) return <Skeleton className="h-32" />;
    if (erroreInterventi || !interventiImpianto.some((iv: any) => iv.id === interventoAperto)) return <Alert variant="destructive"><AlertDescription>{t("Intervento non disponibile per questa manutenzione.")} <Button variant="link" onClick={chiudiIntervento}>{t("Torna alla manutenzione")}</Button>{erroreInterventi && <Button variant="link" onClick={() => void ricaricaInterventi()}>{t("Riprova")}</Button>}</AlertDescription></Alert>;
    return <div className="space-y-4"><Button variant="outline" onClick={chiudiIntervento}><ArrowLeft className="mr-2 h-4 w-4" />{t("Torna alla manutenzione")}</Button><Suspense fallback={<Skeleton className="h-48" />}><SchedaIntervento key={`${effectiveCompany?.id}:${interventoAperto}`} id={interventoAperto} onTorna={chiudiIntervento} /></Suspense></div>;
  }
  const selettoreOperativo = (sezione: "lavoro" | "materiali" | "costi" | "economia", vista?: string) => <div className="rounded-lg border bg-white p-4 space-y-3">
    <h3 className="font-semibold">{sezione === "materiali" ? t("Materiali e acquisti dell'intervento") : sezione === "costi" ? t("Costi dell'intervento") : sezione === "economia" ? t("Fatture ed economia dell'intervento") : t("Gestisci un intervento")}</h3>
    <p className="text-sm text-muted-foreground">{t("Seleziona l'intervento: lavorazioni, materiali, documenti e costi restano collegati al lavoro scelto.")}</p>
    {caricaInterventi ? <Skeleton className="h-12" /> : erroreInterventi ? <p role="alert">{t("Non riesco a caricare gli interventi.")} <Button variant="link" onClick={() => void ricaricaInterventi()}>{t("Riprova")}</Button></p> : interventiImpianto.length ? <div className="flex flex-wrap gap-2">{interventiImpianto.map((iv: any) => <Button key={iv.id} variant="outline" onClick={() => apriIntervento(iv.id, sezione, vista)}>{iv.subject}</Button>)}</div> : <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground"><span>{t("Nessun intervento registrato.")}</span><Button size="sm" disabled={permissions.solaLettura || !puoNuovoIntervento || permissions.canEditTickets === false} onClick={() => setNuovoInterventoOpen(true)}>{t("Nuovo intervento")}</Button></div>}
  </div>;

  const aree = [
    { id: "panoramica", label: t("Panoramica"), icon: LayoutDashboard },
    { id: "lavoro", label: t("Lavoro"), icon: Wrench },
    { id: "materiali", label: t("Materiali"), icon: Package },
    ...(permissions.canViewCosts ? [{ id: "costi", label: t("Costi"), icon: Receipt }, { id: "economia", label: t("Economia"), icon: Wallet }] : []),
  ];
  // Da telefono numeri e stato stanno nella prima scheda: nelle altre il contenuto comincia subito sotto la barra.
  const inCima = !telefono || scheda === "panoramica";

  return (
    // Niente p-6 né colonna da 896px: il margine lo dà il layout e la scheda
    // tecnica sta su tre colonne da 1024 (sul telefono era già p-0).
    <div className={cn("space-y-6 max-md:space-y-3", telefono && "eic-workspace")}>
      {telefono && <>
        <TestataScheda titolo={<span className="capitalize">{impianto.tipo_impianto?.replace("_", " ")} {impianto.marca && `— ${impianto.marca}`}</span>} icona={Wrench}
          indietro={{ etichetta: macro ? t("Torna a {nome}", { nome: macro.nome }) : t("Torna alle manutenzioni"), onClick: () => navigate(macro ? `/azienda/ordini/${macro.id}` : "/azienda/manutenzione") }}
          nuovo={{ etichetta: t("Nuovo intervento"), disabled: permissions.solaLettura || permissions.canEditTickets === false, onClick: () => setNuovoInterventoOpen(true) }}
          altre={[
            { etichetta: t("Modifica manutenzione"), icona: Pencil, disabled: permissions.solaLettura, onSelect: apriModificaImpianto },
            { etichetta: t("Segna la visita fatta"), icona: ClipboardCheck, disabled: permissions.solaLettura || errorePiani || piani.length === 0, onSelect: () => segnaVisita(piani[0]?.id ?? null) },
            ...((impianto.customer as { phone?: string | null } | null)?.phone ? [{ etichetta: t("WhatsApp"), icona: MessageCircle, onSelect: () => setContattoCanale("whatsapp") }] : []),
            ...((impianto.customer as { email?: string | null } | null)?.email ? [{ etichetta: t("Email"), icona: Mail, onSelect: () => setContattoCanale("email") }] : []),
            { etichetta: t("Storico interventi"), icona: History, href: `/azienda/impianti/${id}/storico` },
            ...(permissions.canViewOrders ? [{ etichetta: t("Programmazione"), icona: Calendar, href: "/azienda/ordini?tab=programmazione" }] : []),
            { etichetta: impianto.attivo === false ? t("Ripristina manutenzione") : t("Archivia manutenzione"), icona: impianto.attivo === false ? ArchiveRestore : Archive, disabled: permissions.solaLettura, onSelect: () => setArchiviaOpen(true) },
          ]} />
        <Tabs value={scheda} onValueChange={vaiAScheda} className="contents"><div className="eic-barra-fissa !mt-3"><WorkspaceTabs label={t("Aree della manutenzione")} selected={scheda} onCambia={vaiAScheda} items={aree} /></div></Tabs>
      </>}
      {/* ── Testata: in cima c'è tutto quello che serve a capire di che
          manutenzione si parla, senza scorrere di un dito (26/11/2026). Prima
          qui c'erano solo il tipo e il nome del cliente: stato, prossima
          visita, incaricato e canone erano sparsi in fondo alla pagina. ── */}
      <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm max-sm:rounded-xl max-sm:px-3 max-sm:py-2.5">
        {telefono ? <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {impianto.codice && <span className="font-mono font-semibold">{impianto.codice}</span>}<span dir="auto">{clienteNome}</span>{macro && <Link to={`/azienda/ordini/${macro.id}`} className="underline underline-offset-2">{macro.nome}</Link>}
        </p> : <div className="flex flex-wrap items-center gap-3 max-sm:flex-nowrap max-sm:gap-2">
          <Button aria-label={macro ? t("Torna a {nome}", { nome: macro.nome }) : t("Torna alle manutenzioni")} variant="ghost" size="sm" onClick={() => navigate(macro ? `/azienda/ordini/${macro.id}` : "/azienda/manutenzione")} className={cn("-ml-2", !macro && "max-sm:hidden")}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 max-sm:gap-1.5">
              {impianto.codice && (
                <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold tracking-tight text-slate-700">{impianto.codice}</span>
              )}
              <h1 className="min-w-0 text-xl font-bold capitalize max-sm:text-base max-sm:leading-tight">{impianto.tipo_impianto?.replace("_", " ")} {impianto.marca && `— ${impianto.marca}`}</h1>
            </div>
            <p className="mt-0.5 truncate text-sm text-gray-500 max-sm:text-xs">{clienteNome}{macro && <> · <Link to={`/azienda/ordini/${macro.id}`} className="underline-offset-2 hover:underline">{macro.nome}</Link></>}</p>
          </div>
        {/* Barra azioni: secondaria icon-only, CTA che riempie su mobile. */}
        <div className="flex w-full items-center gap-2 sm:w-auto max-sm:w-auto max-sm:shrink-0">
          <Button
            variant="outline"
            size="icon"
            className="shrink-0 tap-compact max-sm:h-8 max-sm:w-8"
            title={impianto.attivo === false ? t("Ripristina manutenzione") : t("Archivia manutenzione")}
            disabled={permissions.solaLettura} onClick={() => setArchiviaOpen(true)}
          >
            {impianto.attivo === false ? <ArchiveRestore className="h-4 w-4" /> : <Archive className="h-4 w-4" />}
          </Button>
          <Button className="flex-1 sm:flex-none gap-2 tap-compact max-sm:h-8 max-sm:w-8 max-sm:flex-none max-sm:p-0" aria-label={t("Modifica manutenzione")} disabled={permissions.solaLettura} onClick={apriModificaImpianto}>
            <Pencil className="h-4 w-4" /> <span className="max-sm:hidden">{t("Modifica")}</span>
          </Button>
        </div>
        </div>}

        {/* La riga che risponde alle quattro domande di sempre. */}
        <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-1 border-t pt-2.5 text-sm max-sm:mt-2 max-sm:gap-x-3 max-sm:pt-2 max-sm:text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold">
            <span className={cn("h-2 w-2 shrink-0 rounded-full", pallinoStato)} aria-hidden="true" />
            {caricamentoPiani ? t("Caricamento ricorrenza…") : errorePiani ? t("Ricorrenza non disponibile") : stato === "senza_piano" ? t("Senza ricorrenza") : etichettaScadenza(pianoPrincipale?.prossima_scadenza ?? null)}
          </span>
          {pianoPrincipale?.prossima_scadenza && (
            <span className="text-muted-foreground">
              {t("Prossima visita:")} <span className="font-medium text-foreground">{format(new Date(pianoPrincipale.prossima_scadenza), "dd MMM yyyy", { locale: dateFnsCampo() })}</span>
            </span>
          )}
          <span className="text-muted-foreground">
            {t("Incaricato:")} <span className="font-medium text-foreground">{incaricato || t("nessuno")}</span>
          </span>
          {contratto && permissions.canViewCosts && (
            <span className="text-muted-foreground">
              {t("Canone:")} <span className="font-medium text-violet-700">{eur(Number(contratto.importo_canone))}</span> {t(FATTURAZIONE[contratto.tipo_fatturazione ?? "annuale"]?.nome ?? "ogni anno")}
            </span>
          )}
        </div>
      </div>

      {impianto.attivo === false && (
        <Alert>
          <Archive className="h-4 w-4" />
          <AlertDescription>
            {t("Questa manutenzione è archiviata: non compare più nell’elenco. Contratto, ricorrenza e interventi restano collegati e si possono ancora consultare.")}
          </AlertDescription>
        </Alert>
      )}

      {telefono ? null : <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-sm" aria-label={t("Azioni rapide")}>
        <Button size="sm" className="gap-2" disabled={permissions.solaLettura || !puoNuovoIntervento || permissions.canEditTickets === false} onClick={() => setNuovoInterventoOpen(true)}>
          <Plus className="h-4 w-4" /> {t("Nuovo intervento")}
        </Button>
        {(impianto.customer as { phone?: string | null } | null)?.phone && <Button size="sm" variant="outline" className="gap-2 text-emerald-700" onClick={() => setContattoCanale("whatsapp")}><MessageCircle className="h-4 w-4" /> {t("WhatsApp")}</Button>}
        {(impianto.customer as { email?: string | null } | null)?.email && <Button size="sm" variant="outline" className="gap-2 text-blue-700" onClick={() => setContattoCanale("email")}><Mail className="h-4 w-4" /> {t("Email")}</Button>}
        <Button size="sm" variant="outline" className="gap-2" disabled={permissions.solaLettura || !azioniManutenzione.programma || errorePiani || piani.length === 0}
          onClick={() => segnaVisita(piani[0]?.id ?? null)}>
          <ClipboardCheck className="h-4 w-4" /> {t("Segna la visita fatta")}
        </Button>
        <Button size="sm" variant="outline" className="gap-2" onClick={() => navigate(`/azienda/impianti/${id}/storico`)}>
          <History className="h-4 w-4" /> {t("Storico interventi")}
        </Button>
        {permissions.canViewOrders && <Button size="sm" variant="outline" className="gap-2" onClick={() => navigate("/azienda/ordini?tab=programmazione")}><Calendar className="h-4 w-4" /> {t("Programmazione")}</Button>}
      </div>}

      {inCima && permissions.canViewCosts && <section aria-label={t("La manutenzione in numeri")} className="eic-riepilogo p-4 max-sm:p-3 sm:p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className="text-sm font-semibold uppercase tracking-wider">{t("La manutenzione in numeri")}</h2><span className="text-xs text-muted-foreground max-sm:hidden">{t("Valori degli interventi, parziali e da verificare")}</span></div>
        <div className="mt-3 grid gap-2 max-sm:mt-2 max-sm:gap-1 sm:grid-cols-3">
          <button type="button" onClick={() => vaiAScheda("economia")} className="rounded-lg border bg-slate-50/70 p-3 text-left transition-colors hover:border-orange-200 hover:bg-orange-50/50 dark:bg-white/5 dark:hover:bg-orange-500/10 max-sm:flex max-sm:items-center max-sm:justify-between max-sm:gap-2 max-sm:px-2.5 max-sm:py-1.5"><span className="block text-xs uppercase text-muted-foreground">{t("Canone contrattuale")}</span><strong className="mt-1 block text-[color:var(--blu)] max-sm:mt-0 max-sm:shrink-0">{comune && !contratto ? t("Compreso") : contratto?.importo_canone != null ? eur(Number(contratto.importo_canone)) : t("Da definire")}</strong><span className="text-xs text-muted-foreground max-sm:hidden">{comune && !contratto ? t("Nel contratto della commessa") : contratto ? t("{valore} · non equivale all'incassato", { valore: t(FATTURAZIONE[contratto.tipo_fatturazione ?? "annuale"]?.nome ?? "ogni anno") }) : t("Nessun contratto collegato")}</span></button>
          <button type="button" onClick={() => vaiAScheda("costi")} className="rounded-lg border bg-slate-50/70 p-3 text-left transition-colors hover:border-orange-200 hover:bg-orange-50/50 dark:bg-white/5 dark:hover:bg-orange-500/10 max-sm:flex max-sm:items-center max-sm:justify-between max-sm:gap-2 max-sm:px-2.5 max-sm:py-1.5"><span className="block text-xs uppercase text-muted-foreground">{t("Costi indicativi interventi")}</span><strong className="mt-1 block text-[color:var(--blu)] max-sm:mt-0 max-sm:shrink-0">{caricaInterventi ? t("Caricamento…") : erroreInterventi ? t("Non disponibili") : costiIndicati ? eur(costoTotale) : t("Da definire")}</strong><span className="text-xs text-muted-foreground max-sm:hidden">{t("Fatture e stime non ancora riconciliate")}</span></button>
          <button type="button" onClick={() => vaiAScheda("economia")} className="rounded-lg border bg-slate-50/70 p-3 text-left transition-colors hover:border-orange-200 hover:bg-orange-50/50 dark:bg-white/5 dark:hover:bg-orange-500/10 max-sm:flex max-sm:items-center max-sm:justify-between max-sm:gap-2 max-sm:px-2.5 max-sm:py-1.5"><span className="block text-xs uppercase text-muted-foreground">{t("Corrispettivi interventi")}</span><strong className="mt-1 block text-[color:var(--blu)] max-sm:mt-0 max-sm:shrink-0">{caricaInterventi ? t("Caricamento…") : erroreInterventi ? t("Non disponibili") : ricaviDaDefinire ? t("Dati incompleti") : eur(incassato + daIncassare)}</strong><span className="text-xs text-muted-foreground max-sm:hidden">{t("Importi indicati, escluso il canone")}</span></button>
        </div>
      </section>}

      {inCima && <section aria-label={t("Stato della manutenzione")} className="grid grid-cols-3 overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-white/15 dark:bg-white/5">
        <button type="button" onClick={() => vaiAVistaLavoro("interventi", true)} className="border-r p-3 text-left max-sm:p-2 hover:bg-orange-50/60 dark:hover:bg-orange-500/10"><span className="block text-xs uppercase text-slate-500 max-sm:text-[11px] max-sm:normal-case">{t("Interventi aperti")}</span><strong className="mt-1 block max-sm:text-sm">{caricaInterventi ? t("Caricamento…") : erroreInterventi ? t("Non disponibili") : String(interventiImpianto.filter((iv) => !["risolto", "chiuso", "annullato"].includes(iv.status ?? "")).length)}</strong></button>
        <button type="button" onClick={() => vaiAScheda("lavoro")} className="border-r p-3 text-left max-sm:p-2 hover:bg-orange-50/60 dark:hover:bg-orange-500/10"><span className="block text-xs uppercase text-slate-500 max-sm:text-[11px] max-sm:normal-case">{t("Prossima visita")}</span><strong className="mt-1 block max-sm:text-sm">{caricamentoPiani ? t("Caricamento…") : errorePiani ? t("Non disponibile") : pianoPrincipale?.prossima_scadenza ? format(new Date(pianoPrincipale.prossima_scadenza), "dd MMM yyyy", { locale: dateFnsCampo() }) : t("Da programmare")}</strong></button>
        <button type="button" onClick={() => vaiAVistaLavoro("attivita", true)} className="p-3 text-left max-sm:p-2 hover:bg-orange-50/60 dark:hover:bg-orange-500/10"><span className="block text-xs uppercase text-slate-500 max-sm:text-[11px] max-sm:normal-case">{t("Attività da fare")}</span><strong className="mt-1 block max-sm:text-sm">{caricaInterventi || (idsInterventi.length > 0 && caricaAttivita) ? t("Caricamento…") : erroreInterventi || (idsInterventi.length > 0 && erroreAttivita) ? t("Non disponibili") : String(attivitaInterventi.filter((task) => task.status !== "completata").length)}</strong></button>
      </section>}

      {/* ── Quattro schede, come la commessa (26/11/2026) ──────────────────
          Prima era un rotolo unico: per sapere se il cliente aveva pagato
          bisognava scorrere fino in fondo, e sul telefono il contratto
          arrivava dopo tre schermate. Ogni scheda risponde a una domanda
          sola: che cos'è · che cosa si fa · che cosa si consuma · quanto vale. */}
      <Tabs value={scheda} onValueChange={vaiAScheda} className="space-y-4 max-sm:space-y-3">
        {telefono ? null : <TabsList aria-label={t("Aree della manutenzione")} className={listaAreeOperative}>
          {aree.map((sc) => {
            const Icona = sc.icon;
            return (
              <TabsTrigger
                key={sc.id}
                value={sc.id}
                className={cn(areaOperativa, "text-slate-500 data-[state=active]:bg-orange-50 data-[state=active]:text-orange-800 data-[state=active]:shadow-sm")}
              >
                <Icona className="h-4 w-4 shrink-0" aria-hidden="true" />
                {sc.label}
              </TabsTrigger>
            );
          })}
        </TabsList>}

        {/* ── Panoramica: che cos'è, di chi è, quando si torna ── */}
        <TabsContent value="panoramica" className="mt-0">
          {interventiImpianto.length > 0 && <div className="mb-4 rounded-xl border bg-white p-4"><div className="flex items-center justify-between gap-3"><h2 className="font-semibold">{t("Interventi recenti")}</h2><Button size="sm" variant="ghost" onClick={() => vaiAVistaLavoro("interventi", true)}>{t("Vedi tutti")}</Button></div><div className="mt-2 divide-y">{interventiImpianto.slice(0, 3).map((iv) => <button key={iv.id} type="button" onClick={() => apriIntervento(iv.id, "panoramica")} className="flex w-full items-center justify-between gap-3 py-2 text-left text-sm hover:text-primary"><span className="min-w-0 truncate font-medium">{iv.subject}</span><span className="shrink-0 text-xs text-muted-foreground">{iv.status === "risolto" || iv.status === "chiuso" ? t("Concluso") : iv.status === "in_lavorazione" ? t("In lavorazione") : t("Aperto")}</span></button>)}</div></div>}
          <div className="flex flex-col md:grid md:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px] gap-4 max-md:gap-3">
            <div className="space-y-4 max-md:space-y-3">
            <Card>
              <CardContent className="p-4 space-y-3">
                <h3 className="flex items-center gap-2 text-sm font-semibold">
                  <Settings className="h-4 w-4 text-muted-foreground" /> {t("Che cosa manuteniamo")}
                </h3>
                <div className="grid grid-cols-2 gap-3 text-sm">
                  {[
                    { label: t("Tipo"), value: impianto.tipo_impianto?.replace("_", " ") },
                    { label: t("Marca"), value: impianto.marca },
                    { label: t("Modello"), value: impianto.modello },
                    { label: t("Matricola"), value: impianto.matricola },
                    { label: t("Data installazione"), value: impianto.data_installazione ? format(new Date(impianto.data_installazione), "dd MMM yyyy", { locale: dateFnsCampo() }) : null },
                    { label: t("Scadenza garanzia"), value: impianto.garanzia_scadenza ? format(new Date(impianto.garanzia_scadenza), "dd MMM yyyy", { locale: dateFnsCampo() }) : null },
                  ].map((f) => f.value && (
                    <div key={f.label}>
                      <div className="text-xs text-muted-foreground">{f.label}</div>
                      <div className="mt-0.5 font-medium capitalize">{f.value}</div>
                    </div>
                  ))}
                </div>
                {garanziaGiorni !== null && (
                  <Badge className={garanziaGiorni < 0 ? "bg-red-100 text-red-800" : garanziaGiorni < 90 ? "bg-yellow-100 text-yellow-800" : "bg-emerald-100 text-emerald-700"}>
                    {garanziaGiorni < 0 ? t("Garanzia scaduta {valore}gg fa", { valore: Math.abs(garanziaGiorni) }) : t("Garanzia valida ancora {garanziaGiorni} giorni", { garanziaGiorni: String(garanziaGiorni ?? "") })}
                  </Badge>
                )}
                {impianto.note_tecniche && (
                  <div className="rounded bg-muted/50 p-3 text-sm text-muted-foreground">{impianto.note_tecniche}</div>
                )}
                <EntityCustomFieldsSection entityType="impianto" entityId={impianto.id} soloSeConfigurati className="border-t pt-3" />
                {/* Foto dell'impianto (targa, matricola, posizione). Le foto di ogni
                    intervento stanno nei rapportini. */}
                {Array.isArray((impianto as { foto_urls?: string[] | null }).foto_urls) &&
                  ((impianto as { foto_urls?: string[] | null }).foto_urls?.length ?? 0) > 0 && (
                    <div className="space-y-2">
                      <h4 className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                        <Camera className="h-3.5 w-3.5" /> {t("Foto")}
                      </h4>
                      <div className="flex flex-wrap gap-2">
                        {(impianto as { foto_urls?: string[] | null }).foto_urls!.map((url, i) => (
                          <a key={i} href={url} target="_blank" rel="noopener noreferrer"
                             className="h-16 w-16 overflow-hidden rounded border transition-opacity hover:opacity-80">
                            <img loading="lazy" src={url} alt={t("Foto {i}", { i: i + 1 })} className="h-full w-full object-cover" />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
              </CardContent>
            </Card>

            </div>
            <div className="space-y-4 max-md:space-y-3">
            {/* Piano di manutenzione */}
            <Card>
              <CardContent className="p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 text-sm font-semibold">
                    <Calendar className="h-4 w-4 text-muted-foreground" /> {t("Ogni quanto si torna")}
                    {piani.length > 0 && <span className="text-muted-foreground">({piani.length})</span>}
                  </h3>
                </div>
                {caricamentoPiani ? (
                  <Skeleton className="h-14" />
                ) : errorePiani ? (
                  <div className="flex items-center justify-between gap-3 text-sm" role="alert">
                    <span>{t("Non riesco a leggere la ricorrenza.")}</span>
                    <Button size="sm" variant="outline" onClick={() => void ricaricaPiani()}>{t("Riprova")}</Button>
                  </div>
                ) : piani.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">{t("Non è ancora stabilito ogni quanto si torna.")}</p>
                ) : (
                  <div className="space-y-2">
                    {piani.map((piano) => (
                      <div key={piano.id} className="rounded-lg border p-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <span className="text-sm font-medium">{piano.titolo}</span>
                            <div className="mt-0.5 text-xs text-muted-foreground">
                              {piano.frequenza_tipo} {t("· Prossima:")} {piano.prossima_scadenza ? format(new Date(piano.prossima_scadenza), "dd MMM yyyy", { locale: dateFnsCampo() }) : "—"}
                              {piano.ultima_esecuzione && t(" · Ultima: {valore}", { valore: format(new Date(piano.ultima_esecuzione), "dd MMM yyyy", { locale: dateFnsCampo() }) })}
                            </div>
                          </div>
                          <Button size="sm" variant="outline" className="h-7 text-xs" disabled={permissions.solaLettura || !azioniManutenzione.programma} onClick={() => segnaVisita(piano.id)}>
                            {t("Esegui")}
                          </Button>
                        </div>
                        {/* Senza la colonna (migrazione non ancora applicata) la scelta non compare. */}
                        {"prepara_intervento" in piano && (!(contratto || comune) || contratto?.stato === "attivo" || comune?.stato === "attivo") && (
                          <label className="mt-2 flex items-center justify-between gap-3 border-t pt-2 text-xs">
                            <span>{t("Prepara l'intervento {n} giorni prima", { n: (piano as { giorni_anticipo?: number }).giorni_anticipo ?? 14 })}</span>
                            <Switch
                              checked={(piano as { prepara_intervento?: boolean }).prepara_intervento === true}
                              disabled={permissions.solaLettura || preparaVisita.isPending}
                              onCheckedChange={(v) => preparaVisita.mutate({ pianoId: piano.id, attiva: v })}
                              aria-label={t("Prepara da solo l'intervento di {titolo}", { titolo: piano.titolo })}
                            />
                          </label>
                        )}
                        {(piano as { prepara_intervento?: boolean }).prepara_intervento && piano.prossima_scadenza && piano.prossima_scadenza < new Date().toLocaleDateString("en-CA") && (
                          <p className="mt-1 text-xs text-amber-700">{t("Questa visita è in ritardo: programmala tu, le prossime si preparano da sole.")}</p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>


              {/* Chi se ne occupa: prima era scritto solo dentro la ricorrenza,
                  e dalla scheda non si capiva di chi fosse il lavoro. */}
              <Card>
                <CardContent className="space-y-2 p-4">
                  <h3 className="flex items-center gap-2 text-sm font-semibold">
                    <Users className="h-4 w-4 text-muted-foreground" /> {t("Chi se ne occupa")}
                  </h3>
                  <p className="text-sm">{incaricato || <span className="text-muted-foreground">{t("Nessuno assegnato")}</span>}</p>
                </CardContent>
              </Card>

            {/* Contratto */}
            <Card>
              <CardContent className="p-4 space-y-3">
                <h3 className="flex items-center gap-2 text-sm font-semibold">
                  <FileText className="h-4 w-4 text-muted-foreground" /> {t("Contratto")}
                </h3>
                {comune && (
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <div className="min-w-0">
                      <p className="font-semibold">{comune.nome_contratto}{STATI_CONTRATTO[comune.stato ?? ""] && <span className="font-normal text-muted-foreground"> · {t(STATI_CONTRATTO[comune.stato!])}</span>}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">{t("Vale per tutte le manutenzioni della commessa")}</p>
                    </div>
                    <Button asChild variant="outline" size="sm" className="shrink-0"><Link to={`/azienda/ordini/${macro!.id}`}>{t("Apri la commessa")}</Link></Button>
                  </div>
                )}
                {!contratto ? !comune && (
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm text-muted-foreground">{t("Nessun contratto")}</p>
                    <Button variant="outline" size="sm" disabled={permissions.solaLettura || permissions.canEditTickets === false} onClick={() => setContrattoAperto("nuovo")}>{t("Aggiungi")}</Button>
                  </div>
                ) : (
                  <div className="space-y-3 text-sm">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold">{contratto.nome_contratto}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {contratto.data_scadenza ? t("Dal {dal} al {al}", { dal: dataIt(contratto.data_inizio), al: dataIt(contratto.data_scadenza) }) : t("Dal {dal}", { dal: dataIt(contratto.data_inizio) })}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        {permissions.canViewCosts && <div className="font-bold">{eur(Number(contratto.importo_canone))} <span className="text-xs font-normal text-muted-foreground">{t(FATTURAZIONE[contratto.tipo_fatturazione ?? "annuale"]?.nome ?? "ogni anno")}</span></div>}
                        {contratto.stato !== "attivo" && <Badge className="bg-slate-100 text-xs text-slate-600">{t(STATI_CONTRATTO[contratto.stato ?? ""] ?? contratto.stato ?? "")}</Badge>}
                      </div>
                    </div>
                    {rinnovo && <p className={cn("text-xs font-medium", rinnovo === "scaduto" ? "text-red-700" : "text-amber-700")}>{rinnovo === "scaduto" ? t("Scaduto il {data}", { data: dataIt(contratto.data_scadenza!) }) : t("Scade il {data}", { data: dataIt(contratto.data_scadenza!) })}</p>}
                    {contratto.note && <p className="rounded bg-muted/50 p-2 text-muted-foreground">{contratto.note}</p>}
                      <div className="flex flex-wrap gap-2">
                        <Button variant="outline" size="sm" className="gap-2" onClick={() => setContrattoPdfOpen(true)}>
                          <FileText className="h-4 w-4" /> {t("Contratto da firmare")}
                        </Button>
                        {conCanoni && rinnovo && permissions.canViewCosts && <Button size="sm" disabled={permissions.solaLettura} onClick={() => setContrattoAperto("rinnova")}>{t("Rinnova")}</Button>}
                        <Button variant="outline" size="sm" className="gap-2" disabled={permissions.solaLettura} onClick={() => setContrattoAperto("modifica")}>
                          <Pencil className="h-4 w-4" /> {t("Modifica")}
                        </Button>
                        <Button variant="outline" size="sm" className="gap-2" disabled={permissions.solaLettura || !permissions.canViewBilling} onClick={() => setFatturaOpen(true)}>
                          <Receipt className="h-4 w-4" /> {t("Fattura canone")}
                        </Button>
                      </div>
                  </div>
                )}
              </CardContent>
            </Card>
            </div>
          </div>
        </TabsContent>

        {/* ── Lavoro: che cosa si fa, chi ci va, che cosa è stato fatto ── */}
        <TabsContent value="lavoro" className="mt-0">
          <div className="space-y-4 max-md:space-y-3">
            <nav aria-label={t("Viste del lavoro")} className={listaVisteOperative}>
              {[
                { id: "lavorazioni", label: t("Lavorazioni") },
                { id: "interventi", label: t("Interventi") },
                { id: "visite", label: t("Visite") },
                { id: "intervento", label: t("Note e richiami") },
                { id: "documenti", label: t("Documenti e foto") },
                { id: "rapportini", label: t("Rapportini") },
                { id: "attivita", label: t("Attività") },
              ].map((voce) => <button key={voce.id} type="button" aria-pressed={vistaLavoro === voce.id} onClick={() => vaiAVistaLavoro(voce.id)}
                className={cn(vistaOperativa, vistaLavoro === voce.id ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-900")}>{voce.label}</button>)}
            </nav>
            {vistaLavoro === "lavorazioni" && effectiveCompany?.id && id && <div className="space-y-3">{(errorePersonaleFasi || erroreSquadreFasi) && <p role="alert" className="text-sm text-amber-700">{t("Alcuni assegnatari non sono disponibili. Ricarica prima di modificare le assegnazioni.")}</p>}<Suspense fallback={<Skeleton className="h-24" />}><LavorazioniManutenzione onReports={()=>vaiAVistaLavoro("rapportini")} key={id} impiantoId={id} companyId={effectiveCompany.id} canEdit={!!permissions.canEditTickets && !permissions.solaLettura && !errorePersonaleFasi && !erroreSquadreFasi && !caricaPersonaleFasi && !caricaSquadreFasi} staff={personaleFasi} squadre={squadreFasi} puoVedereProgrammazione={!!permissions.canViewOrders} /></Suspense></div>}
            <div hidden={vistaLavoro !== "interventi"}>
            {/* Interventi sull'impianto */}
            <Card>
              <CardContent className="p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="flex items-center gap-2 text-sm font-semibold">
                    <Wrench className="h-4 w-4 text-muted-foreground" /> {t("Interventi")}
                    {interventiImpianto.length > 0 && <span className="text-muted-foreground">({interventiImpianto.length})</span>}
                  </h3>
                </div>
                {caricaInterventi ? <Skeleton className="h-16" /> : erroreInterventi ? <p role="alert" className="text-sm">{t("Non riesco a caricare gli interventi.")} <Button variant="link" onClick={() => void ricaricaInterventi()}>{t("Riprova")}</Button></p> : interventiImpianto.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">{t("Nessun intervento registrato.")}</p>
                ) : (
                  <div className="space-y-2">
                    {interventiImpianto.map((iv: any) => (
                      <button key={iv.id} type="button"
                              className="flex w-full items-center justify-between gap-3 rounded-lg border p-3 text-left transition-colors hover:bg-muted/50"
                              onClick={() => apriIntervento(iv.id, "lavoro")}>
                        <div className="flex min-w-0 items-center gap-3">
                          <Wrench className="h-4 w-4 shrink-0 text-orange-500" />
                          <div className="min-w-0">
                            <div className="truncate text-sm font-medium">{iv.subject}</div>
                            <div className="mt-0.5 text-xs text-muted-foreground">
                              {iv.tipo ?? t("supporto")} · {format(new Date(iv.created_at), "dd MMM yyyy", { locale: dateFnsCampo() })}
                              {iv.data_intervento_prevista && t(" · Previsto {valore}", { valore: format(new Date(iv.data_intervento_prevista), "dd MMM yyyy", { locale: dateFnsCampo() }) })}
                            </div>
                          </div>
                        </div>
                        <Badge className={cn("shrink-0 text-[10px]", iv.status === "risolto" ? "bg-emerald-100 text-emerald-700" : iv.status === "in_lavorazione" ? "bg-blue-100 text-blue-700" : "bg-slate-100 text-slate-600")}>
                          {iv.status === "risolto" ? t("Risolto") : iv.status === "in_lavorazione" ? t("In lavorazione") : t("Aperto")}
                        </Badge>
                      </button>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
            </div>
            <div hidden={vistaLavoro !== "visite"}>
            <Card className="mb-4"><CardContent className="space-y-3 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-semibold">{t("Visite programmate")}</h3><p className="text-sm text-muted-foreground">{t("Date pianificate negli interventi collegati alla manutenzione.")}</p></div><Button size="sm" disabled={permissions.solaLettura || !puoNuovoIntervento || permissions.canEditTickets === false} onClick={() => setNuovoInterventoOpen(true)}><Plus className="mr-1 h-4 w-4" />{t("Nuovo intervento")}</Button></div>{caricaInterventi ? <Skeleton className="h-12" /> : erroreInterventi ? <p role="alert" className="text-sm">{t("Non riesco a caricare gli interventi.")} <Button variant="link" onClick={() => void ricaricaInterventi()}>{t("Riprova")}</Button></p> : visiteInArrivo.length === 0 ? <p className="rounded-lg bg-slate-50 p-3 text-sm text-muted-foreground">{t("Nessuna visita programmata negli interventi aperti.")}</p> : visiteInArrivo.map((iv) => <button key={iv.id} type="button" onClick={() => apriIntervento(iv.id, "lavoro", "intervento")} className="flex w-full flex-wrap justify-between gap-2 rounded-lg border p-3 text-left text-sm hover:bg-slate-50"><strong>{iv.subject}</strong><span>{iv.data_intervento_prevista ? format(new Date(iv.data_intervento_prevista), "dd MMM yyyy, HH:mm", { locale: dateFnsCampo() }) : t("Da programmare")}</span></button>)}</CardContent></Card>
            <Card>
              <CardContent className="space-y-2 p-4">
                <h3 className="flex items-center gap-2 text-sm font-semibold">
                  <ClipboardCheck className="h-4 w-4 text-muted-foreground" /> {t("Visite registrate nel piano")}
                  {esecuzioni.length > 0 && <span className="text-muted-foreground">({esecuzioni.length})</span>}
                </h3>
                {caricaEsecuzioni ? <Skeleton className="h-16" /> : erroreEsecuzioni ? <p role="alert" className="text-sm">{t("Non riesco a caricare le visite.")} <Button variant="link" onClick={() => void ricaricaEsecuzioni()}>{t("Riprova")}</Button></p> : esecuzioni.length === 0 ? (
                  <div className="rounded-lg bg-slate-50 p-3 text-sm text-muted-foreground"><p>{t("Nessuna visita registrata.")}</p><p className="mt-1">{t("Le visite completate nel piano appariranno qui; i rapportini restano nella sezione Rapportini.")}</p></div>
                ) : (
                  <div className="space-y-2">
                    {esecuzioni.length > 0 && (
                      <div className="space-y-2 border-t pt-3">
                        <h4 className="text-xs font-medium text-muted-foreground">{t("Visite fatte")}</h4>
                        {esecuzioni.map((e) => (
                          <div key={e.id} className="flex items-start justify-between gap-2 rounded bg-muted/50 p-2.5 text-sm">
                            <div className="min-w-0">
                              <span className="font-medium">{e.piano?.titolo}</span>
                              <span className="ml-2 text-xs text-muted-foreground">{format(new Date(e.data_esecuzione), "dd MMM yyyy", { locale: dateFnsCampo() })}</span>
                              {e.note && <p className="mt-1 whitespace-pre-wrap break-words text-xs text-muted-foreground">{e.note}</p>}
                            </div>
                            <Badge className={cn("text-[10px]", e.esito === "ok" ? "bg-emerald-100 text-emerald-700" : e.esito === "anomalia_rilevata" ? "bg-red-100 text-red-700" : "bg-slate-100 text-slate-600")}>
                              {e.esito === "ok" ? "OK" : e.esito === "anomalia_rilevata" ? t("Anomalia") : t("Rinviata")}
                            </Badge>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </CardContent>
            </Card>
            </div>
            {(vistaLavoro==="intervento" || vistaLavoro==="documenti") && selettoreOperativo("lavoro",vistaLavoro)}
            <div hidden={vistaLavoro !== "rapportini"}>{permissions.canEditTickets && !permissions.solaLettura && <details className="mb-3"><summary className="cursor-pointer text-sm font-medium text-primary">{t("Compila rapportino per intervento")}</summary>{selettoreOperativo("lavoro","rapportini")}</details>}<RapportiniIntervento impiantoId={id} /></div>
            <div hidden={vistaLavoro !== "attivita"}>
              <Card><CardContent className="space-y-3 p-4">
                <h3 className="font-semibold">{t("Attività degli interventi")}</h3>
                <p className="text-sm text-muted-foreground">{t("Apri un'attività per gestirla nell'intervento collegato.")}</p>
                {caricaInterventi || (idsInterventi.length > 0 && caricaAttivita) ? <Skeleton className="h-16" /> : erroreInterventi || (idsInterventi.length > 0 && erroreAttivita) ? <p role="alert" className="text-sm">{t("Non riesco a caricare le attività.")} <Button variant="link" onClick={() => { void ricaricaInterventi(); void ricaricaAttivita(); }}>{t("Riprova")}</Button></p> : attivitaInterventi.length === 0 ? <p className="py-5 text-center text-sm text-muted-foreground">{t("Nessuna attività collegata agli interventi.")}</p> : <div className="space-y-2">{attivitaInterventi.map((task) => <button key={task.id} type="button" onClick={() => task.ticket_id && apriIntervento(task.ticket_id, "lavoro", "attivita")} className="flex w-full items-center justify-between gap-3 rounded-lg border p-3 text-left text-sm hover:bg-slate-50"><span><strong className="block">{task.title}</strong><span className="text-xs text-muted-foreground">{interventiImpianto.find((iv) => iv.id === task.ticket_id)?.subject}</span></span><Badge variant="outline">{task.status === "completata" ? t("Completata") : task.status === "in_attesa" ? t("In attesa") : t("Da fare")}</Badge></button>)}</div>}
              </CardContent></Card>
            </div>
          </div>
        </TabsContent>

        {/* ── Materiali: che cosa è stato consumato ──
            I dati c'erano già dentro i rapportini, ma non li sommava nessuno. */}
        <TabsContent value="materiali" className="mt-0">
          <div className="space-y-4">
          <OrderWorkspaceNav label="Viste dei materiali" views={visteMateriali} value={vistaMateriali} onChange={(value) => setSearchParams((prev) => { const next = new URLSearchParams(prev); if (value === "articoli") next.delete("vista_materiali"); else next.set("vista_materiali", value); return next; }, { replace: true })} />
          {caricaInterventi ? <Skeleton className="h-16" /> : erroreInterventi ? <p role="alert" className="rounded-lg border p-4 text-sm">{t("Non riesco a caricare gli interventi.")} <Button variant="link" onClick={() => void ricaricaInterventi()}>{t("Riprova")}</Button></p> : interventiImpianto.length === 0 ? selettoreOperativo("materiali") : <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-white p-3"><label htmlFor="intervento-materiali" className="text-sm font-medium">{t("Intervento")}</label><select id="intervento-materiali" value={interventoMateriali?.id ?? ""} onChange={(e) => setSearchParams((prev) => { const next = new URLSearchParams(prev); if (e.target.value) next.set("intervento_materiali", e.target.value); else next.delete("intervento_materiali"); return next; }, { replace: true })} className="h-10 min-w-0 flex-1 rounded-md border bg-white px-3 text-sm sm:max-w-lg"><option value="">{t("Seleziona un intervento")}</option>{interventiImpianto.map((iv) => <option key={iv.id} value={iv.id}>{iv.subject}</option>)}</select><span className="text-xs text-muted-foreground">{t("Articoli e documenti sono collegati all'intervento selezionato.")}</span></div>}
          {idMateriali && !caricaInterventi && !erroreInterventi && !interventoMateriali && <p role="alert" className="text-sm text-amber-700">{t("L'intervento selezionato non è disponibile per questa manutenzione.")}</p>}
          {interventoMateriali && effectiveCompany?.id && <Suspense fallback={<Skeleton className="h-24" />}>
            {vistaMateriali === "articoli" && <ArticoliIntervento key={interventoMateriali.id} companyId={effectiveCompany.id} ticketId={interventoMateriali.id} canEdit={!!permissions.canEditTickets && !permissions.solaLettura} />}
            {vistaMateriali === "offerte" && permissions.canManagePurchasing && <OfferteIntervento key={interventoMateriali.id} companyId={effectiveCompany.id} ticketId={interventoMateriali.id} canEdit={!!permissions.canEditTickets && !permissions.solaLettura} />}
            {vistaMateriali === "acquisti" && permissions.canManagePurchasing && <OrdiniIntervento key={interventoMateriali.id} companyId={effectiveCompany.id} ticketId={interventoMateriali.id} orderId={interventoMateriali.order_id ?? null} ticket={interventoMateriali} canEdit={!!permissions.canEditTickets && !permissions.solaLettura} canViewPurchases />}
            {vistaMateriali === "bolle" && (permissions.canViewWarehouse || permissions.canManagePurchasing || permissions.canViewOrders) && <DdtIntervento key={interventoMateriali.id} companyId={effectiveCompany.id} ticketId={interventoMateriali.id} canUpload={!permissions.solaLettura && !!(permissions.canManagePurchasing || permissions.canEditWarehouse || permissions.canEditOrders)} canViewOrders={!!permissions.canViewOrders} />}
            {vistaMateriali === "magazzino" && <div className="rounded-lg border bg-white p-4 text-sm"><p>{t("I materiali dei rapportini non generano automaticamente movimenti di magazzino.")}</p>{permissions.canViewWarehouse && <Button variant="outline" size="sm" className="mt-3" onClick={() => navigate("/azienda/magazzino")}>{t("Apri magazzino")}</Button>}</div>}
          </Suspense>}
          {vistaMateriali === "articoli" && (
          <Card>
            <CardContent className="space-y-3 p-4">
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                <Package className="h-4 w-4 text-muted-foreground" /> {t("Materiali dichiarati nei rapportini · tutta la manutenzione")}
                {righeMateriali.length > 0 && <span className="text-muted-foreground">({righeMateriali.length})</span>}
              </h3>
              {caricaMateriali ? <Skeleton className="h-16" /> : erroreMateriali ? <p role="alert" className="text-sm">{t("Non riesco a caricare i materiali.")} <Button variant="link" onClick={() => void ricaricaMateriali()}>{t("Riprova")}</Button></p> : righeMateriali.length === 0 ? (
                <p className="text-sm text-muted-foreground">{t("Nessun materiale registrato nei rapportini di questa manutenzione.")}</p>
              ) : (
                <div className="space-y-2">
                  {righeMateriali.map((m) => (
                    <div key={m.key} className="flex items-center justify-between gap-3 rounded-lg border p-3 text-sm max-sm:px-3 max-sm:py-2.5">
                      <div className="min-w-0">
                        <div className="truncate font-medium">{m.nome}</div>
                        <div className="mt-0.5 text-xs text-muted-foreground">
                          {m.data ? format(new Date(m.data), "dd MMM yyyy", { locale: dateFnsCampo() }) : "—"}
                        </div>
                      </div>
                      <div className="shrink-0 text-right font-semibold tabular-nums">
                        {m.quantita ?? "—"} <span className="text-xs font-normal text-muted-foreground">{m.unita}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
          )}
          </div>
        </TabsContent>

        {/* ── Soldi: quanto incassiamo, quanto ci costa ──
            Si sommano gli interventi: il conto del singolo esisteva già. */}
        {permissions.canViewCosts && (
          <TabsContent value={scheda === "economia" ? "economia" : "costi"} className="mt-0">
            <div className="space-y-4 max-md:space-y-3">
              {selettoreOperativo(scheda === "economia" ? "economia" : "costi")}
              {scheda === "economia" && permissions.canViewBilling && effectiveCompany?.id && contratto?.id && <Suspense fallback={<Skeleton className="h-24" />}><FattureCanone companyId={effectiveCompany.id} contrattoId={contratto.id} /></Suspense>}
              {caricaInterventi ? <Skeleton className="h-24" /> : erroreInterventi ? <div role="alert" className="rounded-lg border p-4 text-sm">{t("Non riesco a calcolare il riepilogo: interventi non disponibili.")} <Button variant="link" onClick={() => void ricaricaInterventi()}>{t("Riprova")}</Button></div> : <>
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {(scheda === "costi" ? [
                  { label: t("Costi indicativi"), value: costiIndicati ? eur(costoTotale) : t("Da definire"), tone: "text-foreground" },
                  { label: t("Interventi con dati mancanti"), value: String(costiIncompleti), tone: costiIncompleti ? "text-amber-700" : "text-foreground" },
                ] : [
                  { label: t("Segnato come incassato"), value: eur(incassato), tone: "text-emerald-700" },
                  { label: t("Corrispettivi non segnati incassati"), value: eur(daIncassare), tone: daIncassare > 0 ? "text-amber-700" : "text-foreground" },
                  { label: t("Costi indicativi"), value: costiIndicati ? eur(costoTotale) : t("Da definire"), tone: "text-foreground" },
                  { label: t("Differenza parziale"), value: costiIndicati && ricaviDaDefinire === 0 ? eur(margine) : t("Da definire"), tone: costiIndicati && ricaviDaDefinire === 0 ? (margine < 0 ? "text-red-700" : "text-emerald-700") : "text-foreground" },
                ]).map((k) => (
                  <Card key={k.label}>
                    <CardContent className="p-4 max-sm:p-3">
                      <div className="text-xs text-muted-foreground">{k.label}</div>
                      <div className={cn("mt-1 text-xl font-bold tabular-nums max-sm:text-lg", k.tone)}>{k.value}</div>
                    </CardContent>
                  </Card>
                ))}
              </div>

              <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{t("Riepilogo parziale degli interventi: gli importi segnati incassati non sono riconciliati con le fatture. I costi possono includere ore previste; canoni, fatture e incassi del contratto non sono inclusi.")} {costiIncompleti > 0 && t("{n} interventi hanno dati di costo mancanti.", { n: String(costiIncompleti) })} {ricaviDaDefinire > 0 && t("{n} interventi a pagamento non hanno un importo.", { n: String(ricaviDaDefinire) })}</p>
              {scheda === "costi" ? <Card><CardContent className="space-y-2 p-4"><h3 className="font-semibold">{t("Costi indicati per intervento")}</h3><p className="text-sm text-muted-foreground">{t("Apri un intervento per controllare manodopera, materiali e fatture fornitore collegate.")}</p>{interventiSoldi.length === 0 ? <p className="py-4 text-center text-sm text-muted-foreground">{t("Nessun intervento registrato.")}</p> : interventiSoldi.map((iv) => <button key={iv.id} type="button" onClick={() => apriIntervento(iv.id, "costi")} className="flex w-full items-center justify-between gap-3 rounded-lg border p-3 text-left text-sm hover:bg-muted/50"><span>{iv.subject}</span><strong>{iv.ore_effettive != null || iv.durata_ore != null || iv.costo_trasferta != null || iv.costo_materiale != null ? eur(costoIntervento(iv)) : t("Da definire")}</strong></button>)}</CardContent></Card> : <Card>
                <CardContent className="space-y-2 p-4">
                  <h3 className="flex items-center gap-2 text-sm font-semibold">
                    <Receipt className="h-4 w-4 text-muted-foreground" /> {t("Interventi a pagamento")}
                  </h3>
                  {interventiSoldi.filter((iv) => iv.a_pagamento).length === 0 ? (
                    <p className="py-6 text-center text-sm text-muted-foreground">{t("Nessun intervento a pagamento.")}</p>
                  ) : (
                    <div className="space-y-2">
                      {interventiSoldi.filter((iv) => iv.a_pagamento).map((iv) => (
                        <button key={iv.id} type="button"
                                className="flex w-full items-center justify-between gap-3 rounded-lg border p-3 text-left text-sm transition-colors hover:bg-muted/50"
                                onClick={() => apriIntervento(iv.id, "economia")}>
                          <span className="min-w-0 truncate font-medium">{iv.subject}</span>
                          <span className="flex shrink-0 items-center gap-2">
                            <span className="font-semibold tabular-nums">{eur(importoDi(iv))}</span>
                            <Badge className={cn("text-[10px]", iv.pagato ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700")}>
                              {iv.pagato ? t("Pagato") : t("Da incassare")}
                            </Badge>
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>}

              {inGaranzia > 0 && (
                <Card>
                  <CardContent className="p-4">
                    <h3 className="text-sm font-semibold">{t("Quanto ci costa la garanzia")}</h3>
                    <p className="mt-1 text-xl font-bold tabular-nums">{eur(inGaranzia)}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{t("Interventi che nessuno paga: ore, trasferte e materiale a nostro carico.")}</p>
                  </CardContent>
                </Card>
              )}
              </>}
            </div>
          </TabsContent>
        )}
      </Tabs>

      {/* Modifica impianto */}
      <Dialog open={modificaOpen} onOpenChange={setModificaOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("Modifica manutenzione")}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="imp-tipo">{t("Che cosa manuteniamo *")}</Label>
              <Input
                id="imp-tipo"
                value={formImpianto.tipo_impianto}
                onChange={(e) => setFormImpianto((f) => ({ ...f, tipo_impianto: e.target.value }))}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="imp-marca">{t("Marca")}</Label>
                <Input id="imp-marca" value={formImpianto.marca} onChange={(e) => setFormImpianto((f) => ({ ...f, marca: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="imp-modello">{t("Modello")}</Label>
                <Input id="imp-modello" value={formImpianto.modello} onChange={(e) => setFormImpianto((f) => ({ ...f, modello: e.target.value }))} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="imp-matricola">{t("Matricola")}</Label>
              <Input id="imp-matricola" value={formImpianto.matricola} onChange={(e) => setFormImpianto((f) => ({ ...f, matricola: e.target.value }))} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="imp-installazione">{t("Data installazione")}</Label>
                <Input id="imp-installazione" type="date" value={formImpianto.data_installazione} onChange={(e) => setFormImpianto((f) => ({ ...f, data_installazione: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="imp-garanzia">{t("Scadenza garanzia")}</Label>
                <Input id="imp-garanzia" type="date" value={formImpianto.garanzia_scadenza} onChange={(e) => setFormImpianto((f) => ({ ...f, garanzia_scadenza: e.target.value }))} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="imp-note">{t("Note tecniche")}</Label>
              <Textarea id="imp-note" rows={3} value={formImpianto.note_tecniche} onChange={(e) => setFormImpianto((f) => ({ ...f, note_tecniche: e.target.value }))} />
            </div>
          </div>
          <DialogFooter className="flex-col gap-2 sm:flex-row">
            <Button variant="outline" className="w-full sm:w-auto max-sm:hidden" onClick={() => setModificaOpen(false)}>{t("Annulla")}</Button>
            <Button className="w-full sm:w-auto" onClick={() => salvaImpianto.mutate()} disabled={permissions.solaLettura || salvaImpianto.isPending}>
              {salvaImpianto.isPending ? <><Loader2 className="h-4 w-4 mr-2 animate-spin" />{t("Salvataggio...")}</> : t("Salva")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {(contrattoAperto === "modifica" || contrattoAperto === "nuovo") && (
        <ContrattoDialog
          contratto={contrattoAperto === "nuovo" ? null : contratto ?? null}
          clienteId={impianto.customer_id}
          macroId={macro?.clienteId ? macro.id : null}
          cose={[{ id: impianto.id, nome: impianto.tipo_impianto?.replace(/_/g, " ") || t("questa manutenzione") }]}
          onClose={() => setContrattoAperto(null)}
        />
      )}
      {contrattoAperto === "rinnova" && contratto?.data_scadenza && <RinnovaContrattoDialog contratto={contratto} onClose={() => setContrattoAperto(null)} />}
      {/* Il contratto di manutenzione, dal modello di «Contratti e condizioni» (22/12/2026) */}
      {contrattoPdfOpen && contratto && (
        <Suspense fallback={null}>
          <ContrattoDaModelloDialog ambito="manutenzione" onChiudi={() => setContrattoPdfOpen(false)} nomeFile={`Contratto ${contratto.nome_contratto}`}
            {...datiContrattoManutenzione({ contratto, impianto, conImporto: !!permissions.canViewCosts })} />
        </Suspense>
      )}

      {/* Archivia / ripristina impianto */}
      <AlertDialog open={archiviaOpen} onOpenChange={setArchiviaOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {impianto.attivo === false ? t("Ripristinare la manutenzione?") : t("Archiviare la manutenzione?")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {impianto.attivo === false
                ? t("Tornerà nell’elenco insieme alle manutenzioni attive.")
                : t("Esce dall'elenco manutenzione. Contratti, piani e interventi restano collegati e consultabili, e si può ripristinare quando vuoi: per questo non si cancella.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction
              disabled={permissions.solaLettura || cambiaArchiviazione.isPending}
              onClick={(e) => { e.preventDefault(); cambiaArchiviazione.mutate(impianto.attivo === false); }}
            >
              {impianto.attivo === false ? t("Ripristina") : t("Archivia")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Dialog nuovo intervento */}
      <NuovoInterventoDialog
        open={nuovoInterventoOpen && !permissions.solaLettura && permissions.canEditTickets !== false}
        onClose={() => setNuovoInterventoOpen(false)}
        defaultCustomerId={(impianto?.customer as any)?.id}
        defaultCustomerLabel={[(impianto?.customer as any)?.first_name, (impianto?.customer as any)?.last_name].filter(Boolean).join(" ") || undefined}
        defaultImpiantoId={id}
        onSuccess={() => {
          queryClient.invalidateQueries({ queryKey: ["interventi-impianto", id] });
        }}
      />

      {/* Dialog esecuzione */}
      <Dialog open={esecuzioneOpen} onOpenChange={setEsecuzioneOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle><span className="max-sm:hidden">{t("Registra Esecuzione Manutenzione")}</span><span className="sm:hidden">{t("Registra esecuzione")}</span></DialogTitle></DialogHeader>
          <div className="space-y-4 max-sm:space-y-3">
            {piani.length > 1 && (
              <div className="space-y-1.5">
                <Label>{t("Piano")}</Label>
                <Select value={selectedPianoId ?? ""} onValueChange={setSelectedPianoId}>
                  <SelectTrigger aria-label={t("Piano di manutenzione")}><SelectValue placeholder={t("Seleziona piano...")} /></SelectTrigger>
                  <SelectContent>
                    {piani.map((p) => <SelectItem key={p.id} value={p.id}>{p.titolo}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
            {/* Mobile: data ed esito affiancati. */}
            <div className="space-y-4 max-sm:grid max-sm:grid-cols-2 max-sm:gap-3 max-sm:space-y-0">
            <div className="space-y-1.5">
              <Label htmlFor="manutenzione-data-esecuzione">{t("Data")} <span className="max-sm:hidden">{t("esecuzione")}</span> <span className="text-destructive">*</span></Label>
              <Input
                id="manutenzione-data-esecuzione"
                type="date"
                value={esecuzioneForm.data}
                onChange={(e) => setEsecuzioneForm((f) => ({ ...f, data: e.target.value }))}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="manutenzione-esito">{t("Esito")}</Label>
              <Select value={esecuzioneForm.esito} onValueChange={(v) => setEsecuzioneForm((f) => ({ ...f, esito: v }))}>
                <SelectTrigger id="manutenzione-esito"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="ok">{t("OK — Tutto regolare")}</SelectItem>
                  <SelectItem value="anomalia_rilevata">{t("Anomalia rilevata")}</SelectItem>
                  <SelectItem value="rinviata">{t("Rinviata")}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="manutenzione-note-esecuzione">{t("Note")}</Label>
              <Textarea id="manutenzione-note-esecuzione" value={esecuzioneForm.note} onChange={(e) => setEsecuzioneForm((f) => ({ ...f, note: e.target.value }))} rows={2} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" className="max-sm:hidden" onClick={() => setEsecuzioneOpen(false)}>{t("Annulla")}</Button>
            <Button onClick={() => registraEsecuzioneMutation.mutate()} disabled={permissions.solaLettura || registraEsecuzioneMutation.isPending}>
              {registraEsecuzioneMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t("Salva")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Scrivi al cliente dell'impianto: WhatsApp o Email. */}
      <QuickContactSendDialog
        open={contattoCanale !== null}
        onOpenChange={(o) => { if (!o) setContattoCanale(null); }}
        contactId={(impianto.customer as { id?: string } | null)?.id ?? null}
        name={[(impianto.customer as { first_name?: string | null } | null)?.first_name, (impianto.customer as { last_name?: string | null } | null)?.last_name].filter(Boolean).join(" ") || null}
        phone={(impianto.customer as { phone?: string | null } | null)?.phone}
        email={(impianto.customer as { email?: string | null } | null)?.email}
        context={impianto.tipo_impianto ? `Impianto ${impianto.tipo_impianto}` : "Impianto"}
        defaultChannel={contattoCanale ?? "whatsapp"}
      />

      {/* Fattura del canone di manutenzione. */}
      <CreaFatturaAssistenzaDialog
        open={fatturaOpen && !permissions.solaLettura && !!permissions.canViewBilling && !!contratto?.id}
        onOpenChange={setFatturaOpen}
        contrattoId={contratto?.id}
        periodo={canone && { dal: canone.dal, al: canone.al }}
        onCreated={aggiornaContratti}
        customerId={(impianto.customer as { id?: string } | null)?.id ?? null}
        customerName={[(impianto.customer as { first_name?: string | null } | null)?.first_name, (impianto.customer as { last_name?: string | null } | null)?.last_name].filter(Boolean).join(" ") || "Cliente"}
        defaultDescrizione={contratto?.nome_contratto
          ? `Canone manutenzione — ${contratto.nome_contratto}`
          : `Manutenzione ${impianto.tipo_impianto ?? ""}`.trim()}
        defaultImporto={Number(canone?.importo ?? contratto?.importo_canone ?? 0)}
        defaultNota={contratto?.nome_contratto ? `Rif. contratto ${contratto.nome_contratto}` : "Rif. manutenzione"}
      />
    </div>
  );
}
