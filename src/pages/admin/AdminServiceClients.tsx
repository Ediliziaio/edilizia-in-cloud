/**
 * AdminServiceClients — Clienti-Servizio (Fase 2 della feature "Prodotti & Servizi").
 *
 * Gestisce public.aedix_service_clients: le relazioni RICORRENTI cliente ↔ servizio
 * (es. le aziende clienti di Marketing Edile a provvigione mensile). Il cliente può
 * essere collegato a un contatto CRM o a un'azienda piattaforma (o solo un nome).
 * Due schede: «Clienti e contratti» (una riga per cliente, coi suoi contratti e
 * quanto deve) e «Risultati marketing» (la console di lead, vendite e spesa).
 * I conti stanno in contiServizi.ts.
 */
import { useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { filtriRicercaContatti, filtriRicercaParole } from "@/lib/ricerca/ricercaContatti";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";

import { Users, Plus, Trash2, Loader2, Building2, UserRound, Link2, CalendarCheck } from "lucide-react";
import { HeroAurora } from "@/components/admin/HeroAurora";
import { ServiceBillingsDialog, type ContrattoIncassi } from "@/components/admin/settings/ServiceBillingsDialog";
import { ChiusuraMeseDialog } from "@/components/admin/settings/ChiusuraMeseDialog";
import { RegistroPagamenti } from "@/components/admin/settings/RegistroPagamenti";
import { eur, giornoAnno, oggiLocale } from "@/components/admin/settings/formatoServizi";
import { leggiTutto } from "@/components/admin/settings/letturaServizi";
import { contiPerContratto, daProporreNelMese, incassatoNelMese, mesiDaRegistrare, ricorrenteMese, scadenzaRinnovata, sommaConti, unaTantum, type EventoCliente, type IncassoRegistro, type Pagamento } from "@/components/admin/settings/contiServizi";
import { ClientiMarketingPanel, type PeriodoConsole } from "@/components/admin/clienti-marketing/ClientiMarketingPanel";
import { ReportClienteMarketing } from "@/components/admin/clienti-marketing/ReportClienteMarketing";
import { ScaglioniEditor } from "@/components/admin/clienti-marketing/ScaglioniEditor";
import { useClientiMarketing } from "@/components/admin/clienti-marketing/useClientiMarketing";
import {
  SCAGLIONI_STANDARD, meseChiave, meseLeggibile, normalizzaScaglioni, righeDaScaglioni, scaglioniDaRighe, totaliMese, variazione, type RigaScaglione,
} from "@/components/admin/clienti-marketing/provvigioni";
import { Skeleton } from "@/components/ui/skeleton";
import { PLATFORM_ADMIN_COMPANY_ID } from "@/lib/adminConstants";
import { messaggioErrore } from "@/lib/messaggioErrore";

interface ProductLineLite { id: string; nome: string; colore: string | null; }
interface PackageLite { id: string; nome: string; prezzo: number; product_line_id: string; }
interface ServiceClient {
  id: string;
  product_line_id: string;
  package_id: string | null;
  contact_id: string | null;
  company_id: string | null;
  cliente_nome: string;
  commerciale: string | null;
  billing_model: string;
  importo: number;
  provvigione_pct: number | null;
  ricorrenza: string;
  stato: string;
  data_inizio: string;
  data_fine: string | null;
  scadenza: string | null;
  note: string | null;
  /** scaglioni progressivi [{da, a, pct}] sul venduto mensile; null = righe a % fissa */
  provvigione_scaglioni: unknown;
}
interface CommLine { id?: string; etichetta: string; base: string; percentuale: number; }

const COMM_BASE = [
  { value: "fatturato", label: "Fatturato cliente" },
  { value: "incassato", label: "Incassato cliente" },
];

const BILLING = [
  { value: "retainer_fisso", label: "Retainer fisso" },
  { value: "provvigione", label: "Provvigione %" },
  { value: "performance", label: "Performance" },
  { value: "una_tantum", label: "Una-tantum" },
];
const RICORRENZE = [
  { value: "mensile", label: "Mensile" },
  { value: "annuale", label: "Annuale" },
  { value: "una_tantum", label: "Una-tantum" },
];

type Draft = Partial<ServiceClient>;
const EMPTY: Draft = { billing_model: "retainer_fisso", ricorrenza: "mensile", stato: "attivo", importo: 0, data_inizio: oggiLocale() };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const sb = () => supabase as any;

export default function AdminServiceClients() {
  const qc = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [clientQuery, setClientQuery] = useState("");
  const [billClient, setBillClient] = useState<ContrattoIncassi | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ServiceClient | null>(null);
  const [chiudiTarget, setChiudiTarget] = useState<ServiceClient | null>(null);
  const [commLines, setCommLines] = useState<CommLine[]>([]);
  // Le righe di provvigione del contratto aperto: finché non sono arrivate non si
  // può salvare, perché il salvataggio le sostituisce tutte.
  const [righePronte, setRighePronte] = useState<"si" | "leggo" | "errore">("si");
  const contrattoAperto = useRef<string | null>(null);
  // Provvigione a scaglioni progressivi (Marketing Edile) al posto delle righe a % fissa.
  const [usaScaglioni, setUsaScaglioni] = useState(false);
  const [righeScaglioni, setRigheScaglioni] = useState<RigaScaglione[]>([]);
  const [chiusuraOpen, setChiusuraOpen] = useState(false);
  const [oggi] = useState(() => new Date());
  const meseOggi = meseChiave(oggi);
  const [mese, setMese] = useState(meseOggi);
  // Vista a giorni/intervallo scelta in cima alla console (null = il mese intero).
  const [periodo, setPeriodo] = useState<PeriodoConsole | null>(null);
  // ?report=<cliente-servizio>: il report del mese da stampare, al posto della
  // console; ?scheda=<cliente-servizio>: la scheda completa del cliente.
  const [searchParams, setSearchParams] = useSearchParams();
  const reportId = searchParams.get("report");
  const schedaId = searchParams.get("scheda");
  // Scheda e report di un cliente vivono nella console: aprirli porta lì.
  const vista = searchParams.get("vista") === "marketing" || schedaId || reportId ? "marketing" : "contratti";
  const vaiA = (parametri: Record<string, string> = {}) => setSearchParams({ vista: "marketing", ...parametri });
  const riepilogo = useClientiMarketing(mese, vista === "marketing", periodo);
  const totali = useMemo(() => totaliMese(riepilogo.data ?? [], !periodo && mese === meseOggi), [riepilogo.data, periodo, mese, meseOggi]);
  const isEdit = !!draft.id;
  const currentMonth = meseOggi.slice(0, 7);

  const { data: lines = [] } = useQuery({
    queryKey: ["admin", "product-lines-lite"],
    queryFn: async (): Promise<ProductLineLite[]> => {
      const { data, error } = await sb().from("aedix_product_lines").select("id,nome,colore").order("ordine");
      if (error) throw error; return (data ?? []) as ProductLineLite[];
    },
  });

  const { data: packages = [] } = useQuery({
    enabled: !!draft.product_line_id && dialogOpen,
    queryKey: ["admin", "packages-of-line", draft.product_line_id],
    queryFn: async (): Promise<PackageLite[]> => {
      const { data, error } = await sb().from("aedix_product_packages").select("id,nome,prezzo,product_line_id").eq("product_line_id", draft.product_line_id).eq("attivo", true).order("ordine");
      if (error) throw error; return (data ?? []) as PackageLite[];
    },
  });

  const { data: rows = [], isLoading, isError, isLoadingError, refetch } = useQuery({
    queryKey: ["admin", "service-clients"],
    queryFn: () => leggiTutto<ServiceClient>("aedix_service_clients", "*"),
  });

  // Incassi reali (aedix_service_billings) aggregati per cliente-servizio.
  const { data: billings, isLoading: incassiInLettura, isError: incassiInErrore, isLoadingError: incassiMancanti, refetch: rileggiIncassi } = useQuery({
    queryKey: ["admin", "service-billings-all"],
    queryFn: () => leggiTutto<IncassoRegistro>("aedix_service_billings", "id,service_client_id,periodo,importo_dovuto,importo_incassato,data_incasso,provvigione_pct,provvigione_importo,provvigione_stato"),
  });

  // Ogni pagamento con la sua data: lo scrive il database quando cambia l'incassato.
  const { data: pagamenti, isError: pagamentiInErrore, isLoadingError: pagamentiMancanti, refetch: rileggiPagamenti } = useQuery({
    queryKey: ["admin", "service-payments"],
    queryFn: () => leggiTutto<Pagamento>("aedix_service_payments", "billing_id,importo,data"),
  });
  const { data: eventi = [], isLoading: eventiInLettura, isError: eventiInErrore, isLoadingError: eventiMancanti, refetch: rileggiEventi } = useQuery({
    queryKey: ["admin", "service-followups"],
    queryFn: () => leggiTutto<EventoCliente>("aedix_service_followups", "id,contact_id,tipo,giorno,incassi,da,fino,importo,canale,promessa_data,nota,created_at"),
  });
  const incassiConPagamenti = useMemo(() => {
    const perMese = new Map<string, Pagamento[]>();
    for (const p of pagamenti ?? []) perMese.set(p.billing_id, [...(perMese.get(p.billing_id) ?? []), p]);
    return (billings ?? []).map((b) => ({ ...b, pagamenti: perMese.get(b.id) }));
  }, [billings, pagamenti]);

  const conti = useMemo(() => contiPerContratto(billings ?? [], currentMonth), [billings, currentMonth]);

  // Ricerca cliente: aziende piattaforma + contatti CRM
  const { data: clientResults = [], isFetching: cercoClienti, isError: ricercaFallita } = useQuery({
    enabled: clientQuery.trim().length >= 2,
    queryKey: ["admin", "client-search", clientQuery],
    queryFn: async (): Promise<{ kind: "company" | "contact"; id: string; label: string }[]> => {
      let aziende = sb().from("companies").select("id,name");
      for (const filtro of filtriRicercaParole(clientQuery, ["name"])) aziende = aziende.or(filtro);
      let contatti = sb().from("marketing_contacts").select("id,first_name,last_name,company_name").is("deleted_at", null);
      for (const filtro of filtriRicercaContatti(clientQuery)) contatti = contatti.or(filtro);
      const [comp, cont] = await Promise.all([aziende.limit(6), contatti.limit(6)]);
      if (comp.error ?? cont.error) throw comp.error ?? cont.error;
      const out: { kind: "company" | "contact"; id: string; label: string }[] = [];
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const c of (comp.data ?? []) as any[]) out.push({ kind: "company", id: c.id, label: c.name });
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const c of (cont.data ?? []) as any[]) out.push({ kind: "contact", id: c.id, label: [c.first_name, c.last_name].filter(Boolean).join(" ") || c.company_name || "Contatto" });
      return out;
    },
  });

  // L'identita' del cliente-servizio e' SEMPRE un contatto CRM (contact_id e'
  // NOT NULL dal 31/08/2026): e' cio' che permette di sommare gli acquisti
  // ripetuti della stessa persona. Se scegli un'azienda di Edilizia in Cloud,
  // il contatto corrispondente viene trovato o creato al volo, e l'azienda
  // resta agganciata come attributo.
  const selezionaCliente = async (c: { kind: "company" | "contact"; id: string; label: string }) => {
    setClientQuery("");
    if (c.kind === "contact") {
      setDraft((d) => ({ ...d, cliente_nome: c.label, contact_id: c.id, company_id: null }));
      return;
    }
    const { data: esistente, error: erroreRicerca } = await sb()
      .from("marketing_contacts")
      .select("id")
      .eq("company_id", PLATFORM_ADMIN_COMPANY_ID)
      .ilike("company_name", c.label)
      .limit(1)
      .maybeSingle();
    // Senza risposta non si sa se c'è già: crearlo adesso farebbe un doppione.
    if (erroreRicerca) { toast.error("Non riesco a cercare il contatto di questa azienda", { description: messaggioErrore(erroreRicerca) }); return; }
    let contactId = (esistente as { id: string } | null)?.id ?? null;
    if (!contactId) {
      const { data: creato, error } = await sb()
        .from("marketing_contacts")
        // first_name è obbligatorio a database: per un'azienda vale il suo nome.
        .insert({ company_id: PLATFORM_ADMIN_COMPANY_ID, first_name: c.label, company_name: c.label, source_channel: "cliente_servizio" })
        .select("id")
        .single();
      if (error) { toast.error("Non riesco a creare il contatto per questa azienda", { description: error.message }); return; }
      contactId = (creato as { id: string }).id;
    }
    setDraft((d) => ({ ...d, cliente_nome: c.label, contact_id: contactId, company_id: c.id }));
  };

  const aggiornaTutto = () => {
    for (const queryKey of [["admin", "service-clients"], ["admin", "service-billings-all"], ["admin", "service-payments"], ["admin", "service-followups"], ["admin", "service-billings"], ["admin", "commission-lines"], ["admin", "servizi-fatturato"], ["admin-fatturato-snapshot"], ["clienti-marketing"], ["chiusura-mese"]]) {
      void qc.invalidateQueries({ queryKey });
    }
  };
  const save = useMutation({
    mutationFn: async (d: Draft) => {
      // contact_id e' l'identita' del cliente ed e' NOT NULL a database: meglio
      // fermarsi qui con un messaggio chiaro che far fallire l'insert.
      if (!d.contact_id) throw new Error("Collega il cliente a un contatto (o a un'azienda) prima di salvare");
      if ((Number(d.importo) || 0) < 0) throw new Error("L'importo non può essere negativo");
      if (!d.data_inizio) throw new Error("Scegli da quando parte il contratto");
      const scadenza = unaTantum({ billing_model: d.billing_model ?? "", ricorrenza: d.ricorrenza ?? null }) ? null : d.scadenza || null;
      if (scadenza && scadenza < d.data_inizio) throw new Error("La scadenza viene prima dell'inizio del contratto");
      const isProv = d.billing_model === "provvigione";
      const scaglioni = isProv && usaScaglioni ? scaglioniDaRighe(righeScaglioni) : [];
      if (isProv && usaScaglioni && !scaglioni.length) throw new Error("Compila almeno uno scaglione (oltre, fino a, %) oppure usa la tabella standard");
      // Una riga conta solo se ha una % > 0 (le righe vuote/incomplete si scartano).
      const activeLines = scaglioni.length ? [] : commLines.filter((l) => Number(l.percentuale) > 0);
      const payload = {
        product_line_id: d.product_line_id, package_id: d.package_id ?? null,
        contact_id: d.contact_id ?? null, company_id: d.company_id ?? null, cliente_nome: d.cliente_nome,
        commerciale: d.commerciale?.trim() || null,
        billing_model: d.billing_model, importo: Number(d.importo) || 0,
        // provvigione_pct legacy = prima riga o primo scaglione (compat. letture vecchie);
        // le righe reali stanno in aedix_service_commission_lines, gli scaglioni qui sotto.
        provvigione_pct: isProv ? (scaglioni[0] ? scaglioni[0].pct : activeLines[0] ? Number(activeLines[0].percentuale) || 0 : null) : null,
        provvigione_scaglioni: scaglioni.length ? scaglioni : null,
        ricorrenza: d.ricorrenza, stato: d.stato, data_inizio: d.data_inizio, scadenza,
        data_fine: d.stato === "cessato" ? d.data_fine ?? oggiLocale() : null,
        note: d.note ?? null, updated_at: new Date().toISOString(),
      };
      const t = sb().from("aedix_service_clients");
      let clientId = d.id;
      if (d.id) {
        const { error } = await t.update(payload).eq("id", d.id);
        if (error) throw error;
        // Era l'unico contratto di quel contatto: è lo stesso cliente col contatto giusto, e lo storico lo segue.
        const prima = rows.find((r) => r.id === d.id)?.contact_id;
        if (prima && prima !== d.contact_id && !rows.some((r) => r.id !== d.id && r.contact_id === prima)) {
          const { error: erroreStorico } = await sb().from("aedix_service_followups").update({ contact_id: d.contact_id }).eq("contact_id", prima);
          if (erroreStorico) throw erroreStorico;
        }
      } else {
        const { data, error } = await t.insert(payload).select("id").single();
        if (error) throw error;
        clientId = (data as { id: string }).id;
        // Se dopo falliscono le provvigioni, un secondo «Crea» aggiorna questo contratto invece di farne un altro.
        setDraft((x) => ({ ...x, id: clientId }));
      }
      // Sostituzione integrale delle righe provvigione: prima entrano le nuove, poi
      // escono le vecchie, così un errore a metà non lascia il contratto senza.
      if (clientId) {
        let vecchie = sb().from("aedix_service_commission_lines").delete().eq("service_client_id", clientId);
        if (isProv && activeLines.length) {
          const { data: nuove, error } = await sb().from("aedix_service_commission_lines").insert(
            activeLines.map((l, i) => ({ service_client_id: clientId, etichetta: l.etichetta.trim() || null, base: l.base, percentuale: Number(l.percentuale) || 0, ordine: i, attivo: true }))
          ).select("id");
          if (error) throw error;
          vecchie = vecchie.not("id", "in", `(${(nuove as { id: string }[]).map((n) => n.id).join(",")})`);
        }
        const { error: erroreRighe } = await vecchie;
        if (erroreRighe) throw erroreRighe;
      }
    },
    onSuccess: (_, d) => { aggiornaTutto(); toast.success(d.id ? "Contratto aggiornato" : "Contratto creato"); setDialogOpen(false); },
    onError: (e: unknown) => toast.error("Errore nel salvataggio", { description: messaggioErrore(e) }),
  });
  const del = useMutation({
    mutationFn: async (id: string) => {
      // Il database cancella anche gli incassi del contratto: si ricontrolla
      // adesso, perché l'elenco a schermo può essere vecchio.
      const { count, error: erroreConteggio } = await sb().from("aedix_service_billings").select("id", { count: "exact", head: true }).eq("service_client_id", id);
      if (erroreConteggio) throw erroreConteggio;
      if (count) throw new Error("Questo contratto ha incassi registrati: chiudilo invece di eliminarlo, così restano nel fatturato.");
      const { error } = await sb().from("aedix_service_clients").delete().eq("id", id); if (error) throw error; },
    onSuccess: () => { aggiornaTutto(); toast.success("Eliminato"); setDeleteTarget(null); },
    onError: (e: unknown) => toast.error("Errore", { description: messaggioErrore(e) }),
  });
  // Pausa, riapertura e chiusura dal menu del contratto.
  const setStato = useMutation({
    mutationFn: async ({ id, stato }: { id: string; stato: string }) => {
      const { error } = await sb().from("aedix_service_clients").update({ stato, data_fine: stato === "cessato" ? oggiLocale() : null, updated_at: new Date().toISOString() }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_, { stato }) => {
      aggiornaTutto(); setChiudiTarget(null);
      toast.success(stato === "cessato" ? "Contratto chiuso" : stato === "pausa" ? "Contratto in pausa" : "Contratto attivo");
    },
    onError: (e: unknown) => toast.error("Errore", { description: messaggioErrore(e) }),
  });
  const rinnova = useMutation({
    mutationFn: async ({ id, scadenza }: { id: string; scadenza: string; prima?: string }) => {
      const { error } = await sb().from("aedix_service_clients").update({ scadenza, updated_at: new Date().toISOString() }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: (_, { id, scadenza, prima }) => {
      aggiornaTutto();
      toast.success(prima ? `Rinnovato fino al ${giornoAnno(scadenza)}` : "Rinnovo annullato", prima ? { style: { pointerEvents: "auto" }, duration: 10_000, action: { label: "Annulla", onClick: () => rinnova.mutate({ id, scadenza: prima }) } } : undefined);
    },
    onError: (e: unknown) => toast.error("Scadenza non cambiata", { description: messaggioErrore(e) }),
  });

  const openNew = () => {
    contrattoAperto.current = null; setRighePronte("si");
    setDraft(EMPTY); setClientQuery(""); setCommLines([{ etichetta: "", base: "fatturato", percentuale: 0 }]);
    setUsaScaglioni(false); setRigheScaglioni(righeDaScaglioni(SCAGLIONI_STANDARD));
    setDialogOpen(true);
  };
  /**
   * Un secondo servizio allo stesso cliente (marketing oggi, consulenza
   * domani): contratto nuovo, stesso contatto e stessa azienda, così
   * provvigioni e scadenze restano separate ma il cliente resta uno.
   */
  const nuovoServizioPer = (serviceClientId: string) => {
    const r = rows.find((x) => x.id === serviceClientId);
    if (!r) { toast.error("Cliente non trovato: ricarica la pagina"); return; }
    contrattoAperto.current = null; setRighePronte("si");
    setDraft({ ...EMPTY, cliente_nome: r.cliente_nome, contact_id: r.contact_id, company_id: r.company_id, commerciale: r.commerciale });
    setClientQuery(""); setCommLines([{ etichetta: "", base: "fatturato", percentuale: 0 }]);
    setUsaScaglioni(false); setRigheScaglioni(righeDaScaglioni(SCAGLIONI_STANDARD));
    setDialogOpen(true);
  };
  const openEdit = async (r: ServiceClient) => {
    // Reset SUBITO commLines: evita di mostrare le righe del cliente precedente
    // finché la query asincrona del nuovo cliente non risolve.
    const scaglioni = normalizzaScaglioni(r.provvigione_scaglioni);
    setUsaScaglioni(scaglioni.length > 0);
    setRigheScaglioni(righeDaScaglioni(scaglioni.length ? scaglioni : SCAGLIONI_STANDARD));
    setDraft({ ...r }); setClientQuery(""); setCommLines([]); setDialogOpen(true);
    contrattoAperto.current = r.id; setRighePronte("si");
    if (r.billing_model === "provvigione") {
      setRighePronte("leggo");
      try {
        const { data, error } = await sb().from("aedix_service_commission_lines").select("*").eq("service_client_id", r.id).order("ordine");
        if (error) throw error;
        // Nel frattempo può essere stato aperto un altro contratto.
        if (contrattoAperto.current !== r.id) return;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const loaded = ((data ?? []) as any[]).map((l) => ({ id: l.id as string, etichetta: (l.etichetta ?? "") as string, base: (l.base ?? "fatturato") as string, percentuale: Number(l.percentuale) || 0 }));
        setCommLines(loaded.length ? loaded : [{ etichetta: "", base: "fatturato", percentuale: 0 }]);
        setRighePronte("si");
      } catch (e) {
        if (contrattoAperto.current !== r.id) return;
        toast.error("Impossibile caricare le provvigioni", { description: messaggioErrore(e) });
        setRighePronte("errore");
      }
    }
  };

  const kpi = useMemo(() => {
    const attivi = rows.filter((r) => r.stato === "attivo");
    return {
      clienti: new Set(attivi.map((r) => r.contact_id ?? r.id)).size,
      ricorrente: attivi.reduce((t, r) => t + ricorrenteMese(r), 0),
      ...sommaConti([...conti.values()]),
    };
  }, [rows, conti]);

  /** Contratti attivi che questo mese aspettano ancora di essere registrati. */
  const daRegistrare = useMemo(() => {
    if (!billings) return 0;
    const perContratto = new Map<string, IncassoRegistro[]>();
    for (const b of billings) perContratto.set(b.service_client_id, [...(perContratto.get(b.service_client_id) ?? []), b]);
    const periodo = `${currentMonth}-01`;
    // Stessa regola della chiusura, arretrati compresi: il numero è quello che si troverà aperto.
    return rows.filter((r) => {
      const mesi = (perContratto.get(r.id) ?? []).map((b) => b.periodo);
      return r.stato === "attivo" && !mesi.includes(periodo) && daProporreNelMese(r, periodo, mesi);
    }).length;
  }, [rows, billings, currentMonth]);

  const mesiPersi = chiudiTarget ? mesiDaRegistrare(chiudiTarget, (billings ?? []).filter((b) => b.service_client_id === chiudiTarget.id).map((b) => b.periodo), currentMonth).length : 0;
  const canSave = righePronte === "si" && !!draft.contact_id && !!draft.cliente_nome?.trim() && !!draft.product_line_id && !!draft.billing_model;
  const apriDaConsole = (serviceClientId: string, cosa: "modifica" | "incassi") => {
    const r = rows.find((x) => x.id === serviceClientId);
    if (!r) { toast.error("Contratto non trovato: ricarica la pagina"); return; }
    if (cosa === "modifica") void openEdit(r);
    else setBillClient(r);
  };
  const deltaLead = variazione(totali.lead, totali.leadPrec);
  const kpiMarketing = [
    { l: "Clienti seguiti", v: String(totali.clienti) },
    { l: periodo ? "Lead nel periodo" : "Lead del mese", v: `${totali.lead.toLocaleString("it-IT")}${deltaLead == null ? "" : ` (${deltaLead > 0 ? "+" : ""}${deltaLead}%)`}` },
    { l: "Appuntamenti", v: totali.appuntamenti.toLocaleString("it-IT") },
    { l: "Vendite chiuse", v: `${totali.vinte.toLocaleString("it-IT")} · ${eur(totali.valoreVinto)}` },
    { l: "Spesa ads", v: eur(totali.spesa) },
    { l: "Provvigioni stimate", v: eur(totali.provvigioni) },
  ];

  if (reportId) {
    const cliente = riepilogo.data?.find((r) => r.service_client_id === reportId);
    return (
      <div className="space-y-5">
        {riepilogo.isLoading ? (
          <Skeleton className="mx-auto h-[70vh] max-w-3xl rounded-xl" />
        ) : !cliente ? (
          <div className="flex flex-col items-center gap-3 rounded-xl border py-14 text-center">
            <p className="text-sm text-muted-foreground">Cliente marketing non trovato.</p>
            <Button variant="outline" size="sm" onClick={() => vaiA()}>Torna alla console</Button>
          </div>
        ) : (
          <ReportClienteMarketing c={cliente} mese={mese} meseLeggibile={meseLeggibile(mese)} meseOggi={meseOggi} oggi={oggi} onMese={setMese} onChiudi={() => vaiA()} />
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Il blu delle altre pagine admin, ma in una fascia sola: qui conta il registro sotto. */}
      <header className="relative overflow-hidden rounded-xl bg-eic-navy-deep text-white">
        <HeroAurora />
        <div className="relative z-10 flex flex-wrap items-center gap-x-5 gap-y-3 px-3 py-3 sm:px-5 sm:py-4">
        {/* Da telefono il titolo è già nella barra in alto. */}
        <div className="flex items-center gap-3 max-md:sr-only">
          <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-orange-500 to-eic-amber"><Users className="h-5 w-5" /></span>
          <h1 className="text-lg font-semibold">Clienti Servizi</h1>
        </div>
        <dl className="flex items-baseline gap-x-5 max-sm:w-full max-sm:gap-x-2 max-sm:justify-between md:border-l md:border-white/15 md:pl-5">
          {[
            { l: "Da incassare", v: billings ? eur(kpi.daIncassare) : "—", nota: kpi.inRitardo > 0 ? `${eur(kpi.inRitardo)} in ritardo` : "" },
            { l: "Incassato nel mese", v: pagamenti ? eur(incassatoNelMese(pagamenti, currentMonth)) : "—", nota: "" },
            { l: "Ricorrente al mese", v: isLoading || isError ? "—" : eur(Math.round(kpi.ricorrente)), nota: "" },
            { l: "Clienti attivi", v: isLoading || isError ? "—" : String(kpi.clienti), nota: "" },
          ].map((k) => (
            <div key={k.l} className={k.l === "Clienti attivi" ? "max-xl:hidden" : undefined}>
              <dt title={k.l === "Incassato nel mese" ? "Tutti i pagamenti entrati in questo mese, anche per mesi precedenti" : undefined} className="whitespace-nowrap text-[11px] leading-tight text-blue-50/75 sm:text-xs">{k.l}</dt>
              <dd className="mt-0.5 text-base font-semibold leading-tight tabular-nums sm:text-lg">{k.v}{k.nota && <span className="ml-2 rounded-full bg-orange-500/25 px-2 py-0.5 text-[11px] font-medium text-orange-100 whitespace-nowrap align-middle max-lg:hidden">{k.nota}</span>}</dd>
            </div>
          ))}
        </dl>
        <div className="flex items-center gap-2 max-sm:w-full sm:ml-auto">
          <Button variant="outline" size="sm" onClick={() => setChiusuraOpen(true)} className="gap-1.5 !border-white/25 !bg-white/10 !text-white hover:!bg-white/20 max-sm:flex-1" title={daRegistrare ? `${daRegistrare === 1 ? "Un contratto" : `${daRegistrare} contratti`} da registrare` : undefined}>
            <CalendarCheck className="h-4 w-4" /> Chiudi {daRegistrare ? meseLeggibile(currentMonth).split(" ")[0].toLowerCase() : "il mese"}
            {daRegistrare > 0 && <span className="rounded-full bg-white px-1.5 text-[11px] font-semibold tabular-nums text-eic-navy-deep">{daRegistrare}<span className="sr-only"> da registrare</span></span>}
          </Button>
          <Button size="sm" onClick={openNew} className="gap-1.5 max-sm:flex-1"><Plus className="h-4 w-4" /> Nuovo contratto</Button>
        </div>
        </div>
      </header>

      <div className="flex gap-5 border-b">
        {([["contratti", "Pagamenti e contratti"], ["marketing", "Risultati marketing"]] as const).map(([v, label]) => (
          <button
            key={v}
            type="button"
            aria-pressed={vista === v}
            onClick={() => (v === "marketing" ? vaiA() : setSearchParams({}))}
            className={`-mb-px border-b-2 pb-2 pt-1 text-sm transition-colors ${vista === v ? "border-primary font-semibold text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
          >
            {label}
          </button>
        ))}
      </div>

      {vista === "marketing" ? (<>
        {!schedaId && totali.clienti > 0 && (
          <dl className="grid grid-cols-3 gap-x-4 gap-y-2 rounded-xl border px-4 py-3 lg:grid-cols-6">
            {kpiMarketing.map((k) => (
              <div key={k.l} className="min-w-0">
                <dt className="truncate text-[11px] text-muted-foreground">{k.l}</dt>
                <dd className="truncate text-base font-semibold tabular-nums">{k.v}</dd>
              </div>
            ))}
          </dl>
        )}
        <ClientiMarketingPanel
          mese={mese}
          meseOggi={meseOggi}
          oggi={oggi}
          periodo={periodo}
          onPeriodo={setPeriodo}
          schedaId={schedaId}
          onScheda={(id) => vaiA(id ? { scheda: id } : {})}
          onNuovoServizio={nuovoServizioPer}
          onMese={(m) => { setMese(m); setPeriodo(null); }}
          righe={riepilogo.data ?? []}
          isLoading={riepilogo.isLoading}
          isError={riepilogo.isError}
          isFetching={riepilogo.isFetching}
          refetch={() => void riepilogo.refetch()}
          onModifica={(id) => apriDaConsole(id, "modifica")}
          onIncassi={(id) => apriDaConsole(id, "incassi")}
          onReport={(id) => vaiA({ report: id })}
          onVaiAiContratti={() => setSearchParams({})}
        />
      </>) : (
        <RegistroPagamenti<ServiceClient>
          contratti={rows}
          incassi={incassiConPagamenti}
          eventi={eventi}
          meseCorrente={currentMonth}
          onFatto={aggiornaTutto}
          conti={conti}
          servizi={lines}
          isLoading={isLoading || incassiInLettura || eventiInLettura}
          isError={isLoadingError || incassiMancanti || pagamentiMancanti || eventiMancanti}
          nonAggiornato={isError || incassiInErrore || pagamentiInErrore || eventiInErrore}
          onRiprova={() => { void refetch(); void rileggiIncassi(); void rileggiPagamenti(); void rileggiEventi(); }}
          onNuovo={openNew}
          onNuovoServizio={nuovoServizioPer}
          onModifica={(r) => void openEdit(r)}
          onIncassi={setBillClient}
          onStato={(r, stato) => setStato.mutate({ id: r.id, stato })}
          onChiudi={setChiudiTarget}
          onElimina={setDeleteTarget}
          onRinnova={(r) => { if (r.scadenza && !(rinnova.isPending && rinnova.variables?.id === r.id)) rinnova.mutate({ id: r.id, scadenza: scadenzaRinnovata(r.scadenza, oggiLocale()), prima: r.scadenza }); }}
        />
      )}

      {/* Le finestre stanno fuori dal ramo della vista: la scheda contratto e
          l'eliminazione si aprono anche dalla console clienti marketing. */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{isEdit ? "Modifica contratto" : "Nuovo contratto"}</DialogTitle>
            <DialogDescription>Collega un cliente a un servizio e definisci il modello di incasso ricorrente.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 py-1">
            <div className="grid gap-1.5">
              <Label htmlFor="contratto-campo-1">Cliente *</Label>
              <Input id="contratto-campo-1" value={draft.cliente_nome ?? ""} readOnly={!!draft.contact_id} title={draft.contact_id ? "Per cambiare cliente premi «cambia»" : undefined} className={draft.contact_id ? "bg-muted/50" : ""} onChange={(e) => { setDraft((d) => ({ ...d, cliente_nome: e.target.value })); setClientQuery(e.target.value); }} placeholder="Cerca un'azienda o un contatto" />
              {!draft.contact_id && <p className="text-[11px] text-muted-foreground">Scegli il cliente dall'elenco dei risultati: serve a sommare tutti i suoi contratti.</p>}
              {(draft.company_id || draft.contact_id) && (
                <span className="inline-flex w-fit items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                  <Link2 className="h-3 w-3" /> collegato {draft.company_id ? "ad azienda + contatto" : "a contatto"}
                  <button type="button" className="ml-1 underline" onClick={() => setDraft((d) => ({ ...d, company_id: null, contact_id: null, cliente_nome: "" }))}>cambia</button>
                </span>
              )}
              {clientQuery.trim().length >= 2 && !cercoClienti && !draft.contact_id && (ricercaFallita || clientResults.length === 0) && (
                <p className="text-xs text-muted-foreground">{ricercaFallita ? "La ricerca non è riuscita: riprova a scrivere." : "Nessuna azienda o contatto con questo nome: crealo prima nel CRM."}</p>
              )}
              {clientQuery.trim().length >= 2 && clientResults.length > 0 && !draft.company_id && !draft.contact_id && (
                <div className="max-h-40 overflow-y-auto rounded-lg border">
                  {clientResults.map((c) => (
                    <button key={`${c.kind}-${c.id}`} type="button"
                      onClick={() => { void selezionaCliente(c); }}
                      className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-muted">
                      {c.kind === "company" ? <Building2 className="h-3.5 w-3.5 text-muted-foreground" /> : <UserRound className="h-3.5 w-3.5 text-muted-foreground" />}
                      {c.label} <span className="ml-auto text-[10px] uppercase text-muted-foreground">{c.kind === "company" ? "azienda" : "contatto"}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="contratto-campo-2">Servizio *</Label>
                <Select value={draft.product_line_id} onValueChange={(v) => setDraft((d) => ({ ...d, product_line_id: v, package_id: null }))}>
                  <SelectTrigger id="contratto-campo-2"><SelectValue placeholder="Scegli…" /></SelectTrigger>
                  <SelectContent>{lines.map((l) => <SelectItem key={l.id} value={l.id}>{l.nome}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="contratto-campo-3">Pacchetto</Label>
                <Select value={draft.package_id ?? "none"} onValueChange={(v) => setDraft((d) => ({ ...d, package_id: v === "none" ? null : v }))} disabled={!draft.product_line_id}>
                  <SelectTrigger id="contratto-campo-3"><SelectValue placeholder="—" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">— nessuno —</SelectItem>
                    {packages.map((p) => <SelectItem key={p.id} value={p.id}>{p.nome} · {eur(p.prezzo)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="contratto-campo-4">Modello</Label>
                <Select value={draft.billing_model} onValueChange={(v) => setDraft((d) => ({ ...d, billing_model: v, ricorrenza: v === "una_tantum" ? "una_tantum" : d.ricorrenza === "una_tantum" ? "mensile" : d.ricorrenza }))}>
                  <SelectTrigger id="contratto-campo-4"><SelectValue /></SelectTrigger>
                  <SelectContent>{BILLING.map((b) => <SelectItem key={b.value} value={b.value}>{b.label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="contratto-campo-5">Ricorrenza</Label>
                <Select value={draft.ricorrenza} disabled={draft.billing_model === "una_tantum"} onValueChange={(v) => setDraft((d) => ({ ...d, ricorrenza: v }))}>
                  <SelectTrigger id="contratto-campo-5"><SelectValue /></SelectTrigger>
                  <SelectContent>{RICORRENZE.map((r) => <SelectItem key={r.value} value={r.value}>{r.label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="contratto-campo-6">{draft.billing_model === "provvigione" ? "Importo medio €/mese (stima)" : "Importo €"}</Label>
                <Input id="contratto-campo-6" type="number" value={draft.importo ?? 0} onChange={(e) => setDraft((d) => ({ ...d, importo: Number(e.target.value) }))} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="contratto-campo-7">Stato</Label>
                <Select value={draft.stato} onValueChange={(v) => setDraft((d) => ({ ...d, stato: v }))}>
                  <SelectTrigger id="contratto-campo-7"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value="attivo">Attivo</SelectItem><SelectItem value="pausa">In pausa</SelectItem><SelectItem value="cessato">Chiuso</SelectItem></SelectContent>
                </Select>
              </div>
            </div>

            {draft.billing_model === "provvigione" && (
              <div className="inline-flex w-fit rounded-lg border p-0.5 text-xs">
                {([[true, "A scaglioni progressivi"], [false, "Percentuale fissa"]] as const).map(([v, label]) => (
                  <button key={String(v)} type="button" aria-pressed={usaScaglioni === v} onClick={() => setUsaScaglioni(v)}
                    className={`rounded-md px-2.5 py-1 transition-colors ${usaScaglioni === v ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}>
                    {label}
                  </button>
                ))}
              </div>
            )}
            {draft.billing_model === "provvigione" && usaScaglioni && (
              <ScaglioniEditor righe={righeScaglioni} onChange={setRigheScaglioni} />
            )}
            {draft.billing_model === "provvigione" && righePronte === "leggo" && <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Leggo le provvigioni…</p>}
            {draft.billing_model === "provvigione" && righePronte === "errore" && <p className="text-xs text-destructive">Non riesco a leggere le provvigioni di questo contratto: chiudi e riapri per modificarlo.</p>}
            {draft.billing_model === "provvigione" && !usaScaglioni && righePronte === "si" && (
              <div className="grid gap-2 rounded-lg border border-dashed p-3">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Provvigioni — % sul fatturato/incassato mensile del cliente (una o più)</div>
                {commLines.map((l, i) => (
                  <div key={i} className="grid grid-cols-[minmax(0,1fr)_6.5rem_4rem_auto] items-center gap-2">
                    <Input value={l.etichetta} onChange={(e) => setCommLines((cs) => cs.map((c, j) => (j === i ? { ...c, etichetta: e.target.value } : c)))} placeholder={i === 0 ? "Etichetta (es. Fatturato)" : "Etichetta (es. Prodotto B)"} className="h-9 min-w-0" />
                    <Select value={l.base} onValueChange={(v) => setCommLines((cs) => cs.map((c, j) => (j === i ? { ...c, base: v } : c)))}>
                      <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                      <SelectContent>{COMM_BASE.map((b) => <SelectItem key={b.value} value={b.value}>{b.label}</SelectItem>)}</SelectContent>
                    </Select>
                    <div className="relative">
                      <Input type="number" value={l.percentuale} onChange={(e) => setCommLines((cs) => cs.map((c, j) => (j === i ? { ...c, percentuale: Number(e.target.value) } : c)))} className="h-9 pr-5" aria-label="Percentuale" />
                      <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">%</span>
                    </div>
                    <Button variant="ghost" size="icon" className="h-9 w-9 text-muted-foreground hover:text-destructive" onClick={() => setCommLines((cs) => cs.filter((_, j) => j !== i))} aria-label="Rimuovi riga"><Trash2 className="h-4 w-4" /></Button>
                  </div>
                ))}
                <Button variant="outline" size="sm" className="w-fit gap-1.5" onClick={() => setCommLines((cs) => [...cs, { etichetta: "", base: "fatturato", percentuale: 0 }])}><Plus className="h-3.5 w-3.5" /> Aggiungi provvigione</Button>
                <p className="text-[11px] text-muted-foreground">Ogni mese, nel registro incassi, inserisci la base (fatturato/incassato del cliente) e il sistema calcola la provvigione dovuta.</p>
              </div>
            )}

            <div className="grid grid-cols-2 gap-x-3 gap-y-4">
              <div className="grid gap-1.5">
                <Label htmlFor="contratto-campo-8">Dal</Label>
                <Input id="contratto-campo-8" type="date" value={draft.data_inizio ?? ""} onChange={(e) => setDraft((d) => ({ ...d, data_inizio: e.target.value }))} />
              </div>
              {!unaTantum({ billing_model: draft.billing_model ?? "", ricorrenza: draft.ricorrenza ?? null }) && (
                <div className="grid gap-1.5">
                  <Label htmlFor="contratto-campo-11">Scade il (facoltativo)</Label>
                  <Input id="contratto-campo-11" type="date" min={draft.data_inizio || undefined} value={draft.scadenza ?? ""} onChange={(e) => setDraft((d) => ({ ...d, scadenza: e.target.value || null }))} />
                </div>
              )}
              <div className="grid gap-1.5 last:odd:col-span-2">
              <Label htmlFor="contratto-campo-9">Commerciale</Label>
              <Input id="contratto-campo-9" value={draft.commerciale ?? ""} onChange={(e) => setDraft((d) => ({ ...d, commerciale: e.target.value }))} placeholder="Chi ha portato il cliente" />
              </div>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="contratto-campo-10">Note</Label>
              <Textarea id="contratto-campo-10" rows={2} value={draft.note ?? ""} onChange={(e) => setDraft((d) => ({ ...d, note: e.target.value }))} placeholder="Note (opzionale)" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>Annulla</Button>
            <Button disabled={!canSave || save.isPending} onClick={() => save.mutate(draft)} className="gap-2">
              {save.isPending && <Loader2 className="h-4 w-4 animate-spin" />}{isEdit ? "Salva" : "Crea"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(v) => { if (!v) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminare il contratto di {deleteTarget?.cliente_nome}?</AlertDialogTitle>
            <AlertDialogDescription>
              Il contratto non ha incassi registrati e verrà eliminato per sempre. Il cliente resta nel CRM.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={del.isPending}
              onClick={(e) => { e.preventDefault(); if (deleteTarget) del.mutate(deleteTarget.id); }}
            >
              {del.isPending ? "Eliminazione…" : "Elimina"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!chiudiTarget} onOpenChange={(v) => { if (!v) setChiudiTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Chiudere il contratto di {chiudiTarget?.cliente_nome}?</AlertDialogTitle>
            <AlertDialogDescription>
              Da oggi non entra più nella chiusura del mese. Gli incassi registrati restano, e quello che manca resta da incassare. Puoi riaprirlo.
              {mesiPersi > 0 && <span className="mt-2 block font-medium text-orange-800 dark:text-orange-300">Attenzione: {mesiPersi === 1 ? "un mese non è mai stato registrato" : `${mesiPersi} mesi non sono mai stati registrati`}. Dopo la chiusura non si vedranno più: se il cliente deve ancora pagarli, registrali prima.</span>}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction disabled={setStato.isPending} onClick={(e) => { e.preventDefault(); if (chiudiTarget) setStato.mutate({ id: chiudiTarget.id, stato: "cessato" }); }}>
              Chiudi il contratto
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ServiceBillingsDialog client={billClient} open={!!billClient} onOpenChange={(v) => { if (!v) setBillClient(null); }} />

      <ChiusuraMeseDialog
        open={chiusuraOpen}
        onOpenChange={setChiusuraOpen}
        nomiServizi={new Map(lines.map((l) => [l.id, l.nome]))}
      />
    </div>
  );
}
