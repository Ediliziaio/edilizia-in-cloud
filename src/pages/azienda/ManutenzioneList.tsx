import { istanteRoma } from "@/lib/manutenzione/agenda";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { leggiPagine } from "@/lib/manutenzione/storico";
import { queryKeys } from "@/lib/queryKeys";
import { RICERCA_BARRA } from "@/components/orders/TestataScheda";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  Settings, AlertCircle, Plus, Search, List, Columns3, ClipboardList, FileText,
  AlertTriangle, CheckCircle2, CircleDashed,
} from "lucide-react";
import { addDays, format } from "date-fns";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { NuovoImpiantoWizard } from "@/components/manutenzione/NuovoImpiantoWizard";
import { PortaNelleCommesse } from "@/components/manutenzione/PortaNelleCommesse";
import { useImpostazioniCommesseGenerali } from "@/hooks/useCommesseGenerali";
import { useAggiornaManutenzioniCommesse } from "@/hooks/useManutenzioniNelleCommesse";
import { CanoniDaFatturare } from "@/components/manutenzione/CanoniDaFatturare";
import { useCanoniDaFatturare } from "@/hooks/useContrattoManutenzione";
import { canoneAllAnno, dataIt, FATTURAZIONE, statoRinnovo, type ContrattoManutenzione } from "@/lib/manutenzione/contratto";
import { ExportButton } from "@/components/shared/ExportButton";
import { ManutenzionePipeline, type ImpiantoStato } from "@/components/manutenzione/ManutenzionePipeline";
import { ImpiantiTable } from "@/components/manutenzione/ImpiantiTable";
import { statoManutenzione, type StatoManutenzione } from "@/lib/manutenzione/statoManutenzione";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

type ProfileSummary = { first_name: string | null; last_name: string | null };

type ImpiantoCliente = {
  id: string;
  codice: string | null;
  tipo_impianto: string;
  marca: string | null;
  modello: string | null;
  garanzia_scadenza: string | null;
  data_installazione: string | null;
  customer: ProfileSummary | null;
};

type ContrattoConCliente = ContrattoManutenzione & {
  customer: ProfileSummary | null;
  impianto: { tipo_impianto: string | null; marca: string | null; modello: string | null } | null;
};

/** Piano con quel che serve per pianificare/completare + il legame all'impianto. */
type PianoAttivo = {
  id: string;
  impianto_id: string | null;
  titolo: string;
  frequenza_tipo: string;
  frequenza_giorni: number | null;
  prossima_scadenza: string | null;
  ultima_esecuzione: string | null;
  tecnico_preferito: string | null;
  impianto: { customer_id: string } | null;
  contratto: { nome_contratto: string } | null;
};

/** `incorporata`: dentro Assistenza (scheda «Manutenzioni»); `actionsSlot`: dove
 *  teletrasportare i pulsanti, sulla riga delle due schede. */
export default function ManutenzioneList({ incorporata = false, actionsSlot = null }: { incorporata?: boolean; actionsSlot?: HTMLElement | null } = {}) {
  const t = useT();
  const { effectiveCompany, user } = useAuth();
  const permissions = usePermissions();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [wizardOpen, setWizardOpen] = useState(false);
  const { modelli } = useImpostazioniCommesseGenerali();
  const nelleCommesse = modelli.includes("manutenzione");
  const aggiornaCommesse = useAggiornaManutenzioniCommesse();
  const operazioniCompletamento = useRef(new Map<string, string>());
  const [search, setSearch] = useState("");
  // Pillola attiva (per STATO, non per tipo): "all" · "urgenti" (scadenza
  // imminente = scadute o in scadenza) · "in_regola" · "senza_piano" · "__contratti__".
  const [pill, setPill] = useState("all");
  const [vista, setVista] = useState<"tabella" | "kanban">("tabella");
  const cambiaVista = (v: "tabella" | "kanban") => {
    setVista(v);

  };
  // Selezione righe (come l'assistenza): l'Esporta segue la selezione.
  const [selezionati, setSelezionati] = useState<Set<string>>(new Set());
  const toggleUno = (id: string) => setSelezionati((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const soloMie = permissions.onlyAssignedWork && user?.id;

  const { data: impianti = [], isLoading: loadingImpianti, isError: impiantiError } = useQuery({
    queryKey: ["impianti", effectiveCompany?.id, permissions.onlyAssignedWork, user?.id],
    queryFn: async () => {
      if (!effectiveCompany?.id) return [];
      let query = supabase
        .from("impianti_cliente")
        .select(soloMie
          ? "id, codice, tipo_impianto, marca, modello, garanzia_scadenza, data_installazione, customer:profiles!impianti_cliente_customer_id_fkey(first_name, last_name), piani:piani_manutenzione!piani_manutenzione_impianto_company_fkey!inner(tecnico_preferito)"
          : "id, codice, tipo_impianto, marca, modello, garanzia_scadenza, data_installazione, customer:profiles!impianti_cliente_customer_id_fkey(first_name, last_name)")
        .eq("company_id", effectiveCompany.id)
        .eq("attivo", true)
        .order("created_at", { ascending: false });
      if (soloMie) query = query.eq("piani.tecnico_preferito", soloMie);
      query.order("id");
      return await leggiPagine((da,a)=>query.range(da,a)) as unknown as ImpiantoCliente[];
    },
    enabled: !!effectiveCompany?.id,
  });

  const { data: contratti = [], isLoading: loadingContratti, isError: contrattiError } = useQuery({
    queryKey: ["contratti-manutenzione", effectiveCompany?.id, permissions.onlyAssignedWork, user?.id],
    queryFn: async () => {
      if (!effectiveCompany?.id) return [];
      let query = supabase
        .from("contratti_manutenzione")
        .select(soloMie
          ? "*, impianto:impianti_cliente(tipo_impianto, marca, modello), customer:profiles!contratti_manutenzione_customer_id_fkey(first_name, last_name), piani:piani_manutenzione!inner(tecnico_preferito)"
          : "*, impianto:impianti_cliente(tipo_impianto, marca, modello), customer:profiles!contratti_manutenzione_customer_id_fkey(first_name, last_name)")
        .eq("company_id", effectiveCompany.id)
        .order("created_at", { ascending: false });
      if (soloMie) query = query.eq("piani.tecnico_preferito", user!.id);
      query.order("id");
      return await leggiPagine((da,a)=>query.range(da,a)) as unknown as ContrattoConCliente[];
    },
    enabled: !!effectiveCompany?.id,
  });

  // I canoni maturati ci sono solo dove il database li conosce: la colonna del contratto lo dice.
  const { data: canoni = [] } = useCanoniDaFatturare(null, !!permissions.canViewBilling && !soloMie && contratti.some((c) => "visite_comprese" in c));

  // Tutti i piani attivi: servono a dare a ogni impianto la sua prossima
  // manutenzione (e quindi lo stato del kanban), non solo quelli in scadenza.
  const { data: piani = [], isLoading: loadingPiani, isError: pianiError } = useQuery({
    queryKey: ["piani-attivi", effectiveCompany?.id, permissions.onlyAssignedWork, user?.id],
    queryFn: async () => {
      if (!effectiveCompany?.id) return [];
      let query = supabase
        .from("piani_manutenzione")
        .select("id, impianto_id, titolo, frequenza_tipo, frequenza_giorni, prossima_scadenza, ultima_esecuzione, tecnico_preferito, impianto:impianti_cliente!piani_manutenzione_impianto_company_fkey(customer_id), contratto:contratti_manutenzione(nome_contratto)")
        .eq("company_id", effectiveCompany.id)
        .eq("attivo", true)
        .order("prossima_scadenza", { ascending: true });
      if (soloMie) query = query.eq("tecnico_preferito", user!.id);
      query.order("id");
      return await leggiPagine((da,a)=>query.range(da,a)) as unknown as PianoAttivo[];
    },
    enabled: !!effectiveCompany?.id,
  });

  // Per ogni impianto: il piano con la scadenza più vicina (se c'è).
  const pianoPerImpianto = useMemo(() => {
    const m = new Map<string, PianoAttivo>();
    for (const p of piani) {
      const imp = p.impianto_id;
      if (!imp) continue;
      const cur = m.get(imp);
      if (!cur || (p.prossima_scadenza ?? "9999") < (cur.prossima_scadenza ?? "9999")) m.set(imp, p);
    }
    return m;
  }, [piani]);

  // Nome del tecnico assegnato (sta sul piano, non sull'impianto): risolvo gli
  // id in nomi, come fa l'assistenza con l'assegnatario.
  const tecnicoIds = useMemo(
    () => [...new Set(piani.map((p) => p.tecnico_preferito).filter(Boolean))] as string[],
    [piani],
  );
  const { data: tecnici = {} } = useQuery({
    queryKey: ["manutenzione-tecnici", effectiveCompany?.id, tecnicoIds],
    enabled: !!effectiveCompany?.id && tecnicoIds.length > 0,
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const { data, error } = await supabase.from("profiles").select("id, first_name, last_name").in("id", tecnicoIds);
      if (error) throw error;
      const m: Record<string, string> = {};
      (data ?? []).forEach((p) => { m[p.id] = [p.first_name, p.last_name].filter(Boolean).join(" ") || "Tecnico"; });
      return m;
    },
  });

  const [visita, setVisita] = useState<{piano:PianoAttivo; data:string; tecnico:string} | null>(null);
  const [orizzonte, setOrizzonte] = useState(30);
  const puoPianificare = permissions.canEditTickets && !permissions.solaLettura;
  const {data: visite=[],isError: erroreVisite} = useQuery({
    queryKey:["visite-pianificate",effectiveCompany?.id,user?.id,permissions.onlyAssignedWork],
    enabled:!!effectiveCompany?.id && permissions.canViewTickets,
    queryFn:()=>leggiPagine((da,a)=>{
      let q=supabase.from("tickets").select("id,piano_visita_id,data_intervento_prevista,assigned_to")
        .eq("company_id",effectiveCompany!.id).not("piano_visita_id","is",null)
        .not("status","in","(risolto,chiuso,annullato,preventivo_rifiutato,da_fatturare)").order("id");
      if(soloMie) q=q.eq("assigned_to",soloMie);
      return q.range(da,a);
    })
  });
  const staff = useQuery({
    queryKey:["visita-staff",effectiveCompany?.id,user?.id],
    enabled:!!visita && !!effectiveCompany?.id && !!puoPianificare,
    queryFn:async()=>{
      const ids=await leggiPagine((da,a)=>supabase.from("staff_permissions").select("user_id")
        .eq("company_id",effectiveCompany!.id).order("user_id").range(da,a));
      const nomi:Record<string,string>={};
      for(let i=0;i<ids.length;i+=100){
        const {data,error}=await supabase.from("profiles").select("id,first_name,last_name").eq("company_id",effectiveCompany!.id).in("id",ids.slice(i,i+100).map(p=>p.user_id));
        if(error) throw error;
        for(const p of data) nomi[p.id]=[p.first_name,p.last_name].filter(Boolean).join(" ")||t("Tecnico");
      }
      return nomi;
    }
  });
  const pianificaMutation = useMutation({
    mutationFn: async () => {
      if(!visita || !effectiveCompany || !puoPianificare) throw new Error(t("Verifica il piano e i permessi"));
      const quando=new Date(istanteRoma(visita.data) ?? NaN);
      if(!Number.isFinite(quando.getTime()) || quando.getTime()<=Date.now()) throw new Error(t("Scegli una data e ora future valide e univoche in Italia"));
      const {data,error}=await supabase.rpc("pianifica_visita",{
        p_azienda:effectiveCompany.id,p_piano:visita.piano.id,p_tecnico:visita.tecnico||null,
        p_data:quando.toISOString(),p_scadenza:visita.piano.prossima_scadenza,
      });
      if(error || !data) throw new Error(t("Visita non confermata. Controlla il piano e riprova."));
      return data;
    },
    onSuccess: (id) => {
      setVisita(null);
      for(const key of ["storico-rapportini-impianto","interventi-impianto","visite-pianificate","cal-manutenzioni"])
        void queryClient.invalidateQueries({queryKey:[key]});
      void queryClient.invalidateQueries({queryKey:queryKeys.companyTickets.all});
      navigate("/azienda/assistenza/"+id);
    },
    onError: (err:Error)=>toast.error(err.message),
  });

  const completaMutation = useMutation({
    mutationFn: async (piano: PianoAttivo) => {
      if (permissions.solaLettura) throw new Error(t("Modalità di sola lettura"));
      if (!piano.impianto_id || !effectiveCompany?.id) throw new Error(t("Manutenzione non disponibile"));
      const todayIso = format(new Date(), "yyyy-MM-dd");
      const chiave = JSON.stringify([piano.id, todayIso, piano.ultima_esecuzione, piano.prossima_scadenza]);
      const operazione = operazioniCompletamento.current.get(chiave) ?? crypto.randomUUID();
      operazioniCompletamento.current.set(chiave, operazione);
      const { error } = await supabase.rpc("manutenzione_registra_esecuzione", {
        p_piano_id: piano.id,
        p_impianto_id: piano.impianto_id,
        p_operazione: operazione,
        p_data: todayIso,
        p_note: "Manutenzione completata dalla lista",
        p_da_elenco: true,
        p_ultima_attesa: piano.ultima_esecuzione,
        p_scadenza_attesa: piano.prossima_scadenza,
      });
      if (error) throw error;
      operazioniCompletamento.current.delete(chiave);
    },
    onSuccess: (_, piano) => {
      toast.success(t("Manutenzione completata"));
      queryClient.invalidateQueries({ queryKey: ["piani-impianto", piano.impianto_id] });
      queryClient.invalidateQueries({ queryKey: ["esecuzioni-impianto", piano.impianto_id] });
      queryClient.invalidateQueries({ queryKey: ["cal-manutenzioni", effectiveCompany?.id] });
      queryClient.invalidateQueries({ queryKey: ["piani-attivi", effectiveCompany?.id] });
    },
    onError: (err: Error) => toast.error(err.message || t("Completamento non riuscito")),
  });

  // ── Impianti arricchiti con lo stato + filtri ────────────────────────────
  const q = search.trim().toLowerCase();
  const nomeCliente = (c: ProfileSummary | null) => [c?.first_name, c?.last_name].filter(Boolean).join(" ").toLowerCase();

  const impiantiConStato = useMemo<ImpiantoStato[]>(() => impianti.map((im) => {
    const piano = pianoPerImpianto.get(im.id) ?? null;
    const stato = statoManutenzione(piano?.prossima_scadenza ?? null, !!piano);
    // Priorità = urgenza derivata dallo stato (l'impianto non ne ha una propria).
    const priorita = stato === "scaduta" ? "alta" : stato === "in_scadenza" ? "media" : stato === "in_regola" ? "bassa" : null;
    const tecnicoId = piano?.tecnico_preferito ?? null;
    return {
      id: im.id,
      codice: im.codice,
      tipo_impianto: im.tipo_impianto,
      marca: im.marca,
      modello: im.modello,
      garanzia_scadenza: im.garanzia_scadenza,
      data_installazione: im.data_installazione,
      customer: im.customer,
      stato,
      prossimaScadenza: piano?.prossima_scadenza ?? null,
      prossimoPianoId: piano?.id ?? null,
      contrattoNome: piano?.contratto?.nome_contratto ?? null,
      tecnicoId,
      tecnicoNome: tecnicoId ? (tecnici[tecnicoId] ?? null) : null,
      priorita,
    };
  }), [impianti, pianoPerImpianto, tecnici]);

  const impiantiFiltrati = useMemo(() => impiantiConStato.filter((im) => {
    if (pill === "urgenti" && !(im.stato === "scaduta" || im.stato === "in_scadenza")) return false;
    if (pill === "in_regola" && im.stato !== "in_regola") return false;
    if (pill === "senza_piano" && im.stato !== "senza_piano") return false;
    if (!q) return true;
    return `${im.codice ?? ""} ${im.tipo_impianto} ${im.marca ?? ""} ${im.modello ?? ""} ${nomeCliente(im.customer)}`.toLowerCase().includes(q);
  }), [impiantiConStato, pill, q]);

  const contrattiFiltrati = useMemo(() => contratti.filter((c) => {
    if (!q) return true;
    return `${c.nome_contratto} ${c.impianto?.tipo_impianto ?? ""} ${nomeCliente(c.customer)}`.toLowerCase().includes(q);
  }), [contratti, q]);

  // Conteggi per stato — per le pillole e i KPI.
  const contaStato = useMemo(() => {
    const c: Record<StatoManutenzione, number> = { scaduta: 0, in_scadenza: 0, in_regola: 0, senza_piano: 0 };
    impiantiConStato.forEach((im) => { c[im.stato] += 1; });
    return c;
  }, [impiantiConStato]);
  const nScaduteInScadenza = contaStato.scaduta + contaStato.in_scadenza;
  const mrr = contratti.reduce((somma, c) => somma + canoneAllAnno(c) / 12, 0);

  // Selezione "tutti": sugli impianti visibili (filtrati).
  const tutteSelezionate = impiantiFiltrati.length > 0 && impiantiFiltrati.every((im) => selezionati.has(im.id));
  const toggleTutti = () => setSelezionati((prev) => {
    if (impiantiFiltrati.every((im) => prev.has(im.id))) {
      const next = new Set(prev);
      impiantiFiltrati.forEach((im) => next.delete(im.id));
      return next;
    }
    return new Set([...prev, ...impiantiFiltrati.map((im) => im.id)]);
  });
  const impiantiDaEsportare = selezionati.size > 0
    ? impiantiConStato.filter((im) => selezionati.has(im.id))
    : impiantiFiltrati;

  const openImpianto = (id: string) => navigate(`/azienda/manutenzione/impianto/${id}`);
  const oggi=format(new Date(),"yyyy-MM-dd");
  const limite=format(addDays(new Date(),orizzonte),"yyyy-MM-dd");
  const visibili=new Map(impiantiFiltrati.map(im=>[im.id,im]));
  const scadenze=piani.filter(p=>p.impianto_id && visibili.has(p.impianto_id) && (!orizzonte || (p.prossima_scadenza && p.prossima_scadenza<=limite)));
  const prepara=(piano:PianoAttivo)=>{
    if(!puoPianificare) return;
    const esistente=visite.find(v=>v.piano_visita_id===piano.id);
    if(esistente) return navigate("/azienda/assistenza/"+esistente.id);
    setVisita({piano,tecnico:piano.tecnico_preferito||"",data:piano.prossima_scadenza && piano.prossima_scadenza>oggi ? piano.prossima_scadenza+"T09:00":""});
  };
  const pianificaImpianto = (impiantoId: string) => {
    if (permissions.solaLettura) return;
    const piano = pianoPerImpianto.get(impiantoId);
    if (piano) prepara(piano);
  };
  const completaImpianto = (impiantoId: string) => {
    if (permissions.solaLettura) return;
    const piano = pianoPerImpianto.get(impiantoId);
    if (!piano || erroreVisite) return;
    if (puoPianificare && visite.some(v=>v.piano_visita_id===piano.id)) return prepara(piano);
    if (window.confirm(t("Confermi che la visita è stata eseguita? La prossima scadenza verrà aggiornata."))) completaMutation.mutate(piano);
  };
  const busy = pianificaMutation.isPending || completaMutation.isPending;

  const mostraContratti = pill === "__contratti__";

  const azioni = (
    <>
      <div className="hidden sm:contents">
        <ExportButton
          getData={() => impiantiDaEsportare.map((im) => ({
            codice: im.codice || "",
            tipo: im.tipo_impianto?.replace("_", " ") || "",
            marca: im.marca || "",
            modello: im.modello || "",
            cliente: [im.customer?.first_name, im.customer?.last_name].filter(Boolean).join(" "),
            stato: im.stato,
            prossima_manutenzione: im.prossimaScadenza ? new Date(im.prossimaScadenza).toLocaleDateString("it-IT") : "",
            garanzia: im.garanzia_scadenza ? new Date(im.garanzia_scadenza).toLocaleDateString("it-IT") : "",
          }))}
          columns={[
            { key: "tipo", label: "Tipo" },
            { key: "marca", label: "Marca" },
            { key: "modello", label: "Modello" },
            { key: "cliente", label: "Cliente" },
            { key: "stato", label: "Stato" },
            { key: "prossima_manutenzione", label: "Prossima manutenzione" },
            { key: "garanzia", label: "Scadenza garanzia" },
          ]}
          filename="impianti-manutenzione"
        />
      </div>
      <Button
        disabled={permissions.solaLettura}
        onClick={() => { if (!permissions.solaLettura) setWizardOpen(true); }}
        className="bg-gradient-to-r from-orange-500 to-eic-amber-strong text-white shadow-sm hover:from-orange-600 hover:to-amber-600 max-sm:h-9 max-sm:w-9 max-sm:rounded-full max-sm:p-0"
        aria-label={t("Nuova manutenzione")}
      >
        <Plus className="mr-2 h-4 w-4 max-sm:mr-0" />
        <span className="hidden sm:inline">{t("Nuova manutenzione")}</span>
      </Button>
    </>
  );

  return (
    <div className="space-y-6 max-sm:space-y-3">
      {/* Azioni: sulla riga delle schede (portal) o, da soli, con la testata. */}
      {incorporata && actionsSlot ? (
        createPortal(azioni, actionsSlot)
      ) : (
        <div className={incorporata ? "flex items-center justify-end gap-2" : "testata-pagina rounded-2xl border border-slate-200 bg-gradient-to-br from-white via-white to-orange-50/40 px-4 py-5 shadow-sm sm:px-6"}>
          <div className={incorporata ? "flex items-center gap-2" : "flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4"}>
            {!incorporata && (
              <div className="flex min-w-0 items-start gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-eic-amber text-white shadow-[0_4px_12px_rgba(249,115,22,0.3)]">
                  <Settings className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h1 className="text-2xl font-bold tracking-tight">{t("Manutenzione")}</h1>
                  <p className="text-sm text-muted-foreground">{t("Le manutenzioni dei tuoi clienti: contratti, scadenze e interventi.")}</p>
                </div>
              </div>
            )}
            <div className="flex items-center gap-2">{azioni}</div>
          </div>
        </div>
      )}

      {/* Pill in alto — per STATO (come le pill dell'assistenza): Tutti ·
          Scadenza imminente · In regola · Senza piano · Contratti. */}
      <div className="flex gap-1 overflow-x-auto rounded-2xl border border-slate-200 bg-white p-2 shadow-sm max-lg:rounded-none max-lg:border-0 max-lg:bg-transparent max-lg:p-0 max-lg:shadow-none max-lg:[scrollbar-width:none]">
        {[
          { value: "all", label: t("Tutti"), icon: ClipboardList, n: impianti.length },
          { value: "urgenti", label: t("Scadenza imminente"), icon: AlertTriangle, n: nScaduteInScadenza },
          { value: "in_regola", label: t("In regola"), icon: CheckCircle2, n: contaStato.in_regola },
          { value: "senza_piano", label: t("Senza ricorrenza"), icon: CircleDashed, n: contaStato.senza_piano },
          { value: "__contratti__", label: t("Contratti"), icon: FileText, n: contratti.length },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = pill === tab.value;
          return (
            <button
              key={tab.value}
              aria-pressed={active}
              onClick={() => setPill(tab.value)}
              className={cn(
                "tap-compact flex shrink-0 items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-medium transition-all whitespace-nowrap max-lg:h-8 max-lg:rounded-full max-lg:border max-lg:px-3 max-lg:py-0 max-lg:text-xs",
                active ? "bg-orange-50 text-orange-700 shadow-sm ring-1 ring-orange-100" : "text-muted-foreground hover:bg-slate-50 hover:text-slate-900",
              )}
            >
              <Icon className="h-4 w-4" />
              {tab.label}
              <span className={cn("ml-0.5 rounded-full px-1.5 text-[11px] font-semibold tabular-nums", active ? "bg-orange-100 text-orange-700" : "bg-slate-100 text-slate-500")}>{tab.n}</span>
            </button>
          );
        })}
      </div>

      {/* Riepilogo condiviso; i contratti e i canoni restano disponibili sotto. Fino a 1024 non c'è:
          ripeteva le stesse quattro scelte delle pillole qui sopra (stessi numeri, stesso filtro). */}
      <div className="max-lg:hidden">
      <OperationalSummary compatto fascia label={t("Riepilogo manutenzioni")} title={t("Manutenzioni e scadenze")} icon={ClipboardList} error={impiantiError || contrattiError || pianiError} note={t("Manutenzioni e ricorrenze accessibili al tuo utente.")}>
        <OperationalSummaryMetric label={t("Manutenzioni")} value={impianti.length} isLoading={loadingImpianti || loadingPiani} onClick={() => setPill("all")} active={pill === "all"} />
        <OperationalSummaryMetric label={t("Scadenza imminente")} value={nScaduteInScadenza} tone={nScaduteInScadenza > 0 ? "amber" : undefined} isLoading={loadingImpianti || loadingContratti || loadingPiani} onClick={() => setPill("urgenti")} active={pill === "urgenti"} hint={t("Scadute o in scadenza")} />
        <OperationalSummaryMetric label={t("In regola")} value={contaStato.in_regola} isLoading={loadingImpianti || loadingPiani} onClick={() => setPill("in_regola")} active={pill === "in_regola"} />
        <OperationalSummaryMetric label={t("Senza ricorrenza")} value={contaStato.senza_piano} isLoading={loadingImpianti || loadingPiani} onClick={() => setPill("senza_piano")} active={pill === "senza_piano"} />
      </OperationalSummary>
      </div>
      {permissions.canViewCosts && !(impiantiError || contrattiError || pianiError) && <details className="rounded-xl border bg-background p-3 text-sm"><summary className="cursor-pointer font-medium">{t("Contratti e canoni")}</summary><div className="mt-3 grid grid-cols-2 gap-3"><div><p className="text-muted-foreground">{t("Contratti attivi")}</p><p className="font-semibold">{loadingContratti ? t("Caricamento…") : contratti.filter(c => c.stato === "attivo").length}</p></div><div><p className="text-muted-foreground">{t("Canoni al mese")}</p><p className="font-semibold">{loadingContratti ? t("Caricamento…") : `${mrr.toLocaleString(intlCampo(), { maximumFractionDigits: 0, useGrouping: true })} €`}</p></div></div></details>}

      {(impiantiError || contrattiError || pianiError) && (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>{t("Errore nel caricamento. Riprova.")}</AlertDescription>
        </Alert>
      )}

      <PortaNelleCommesse attivo={nelleCommesse && !permissions.solaLettura && !!permissions.canEditOrders} />

      {/* Toolbar: ricerca + (per gli impianti) filtro stato e toggle vista */}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <div className={cn(RICERCA_BARRA, "max-sm:w-full")}>
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label={mostraContratti ? t("Cerca contratti di manutenzione") : t("Cerca manutenzioni per cliente, tipo o codice")}
            placeholder={mostraContratti ? t("Cerca un contratto…") : t("Cerca per cliente, tipo o codice…")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-8 bg-white pl-8 text-xs"
          />
        </div>
        {/* Toggle elenco/kanban: solo da tablet in su. Su telefono la vista è
            sempre l'elenco compatto, come le assistenze (la pipeline è desktop). */}
        {!mostraContratti && (
          <ToggleGroup type="single" value={vista} onValueChange={(v) => v && cambiaVista(v as "tabella" | "kanban")} className="hidden shrink-0 lg:flex">
            <ToggleGroupItem value="tabella" aria-label={t("Vista elenco")} className="px-3"><List className="h-4 w-4" /></ToggleGroupItem>
            <ToggleGroupItem value="kanban" aria-label={t("Vista kanban")} className="px-3"><Columns3 className="h-4 w-4" /></ToggleGroupItem>
          </ToggleGroup>
        )}
      </div>

      {/* Barra selezione (desktop): l'Esporta in alto segue la selezione. */}
      {selezionati.size > 0 && !mostraContratti && (
        <div className="hidden items-center justify-between gap-2 rounded-xl border border-orange-200 bg-orange-50/60 px-4 py-2 text-sm sm:flex">
          <span className="font-medium text-orange-800">{t("{size} manutenzioni selezionate · l'Esporta scarica solo queste", { size: String(selezionati.size ?? "") })}</span>
          <Button variant="ghost" size="sm" className="h-8" onClick={() => setSelezionati(new Set())}>{t("Deseleziona")}</Button>
        </div>
      )}

      {!mostraContratti && !loadingPiani && !pianiError && !!piani.length && <section className="rounded-xl border bg-background p-3 sm:p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">{t("Scadenze dei piani")} · {scadenze.length}</h2>
          <select className="h-11 rounded-md border bg-background px-2 text-sm" aria-label={t("Orizzonte scadenze")} value={orizzonte} onChange={e=>setOrizzonte(Number(e.target.value))}>
            {[7,30,60,90].map(n=><option key={n} value={n}>{t("Scadute e prossimi")} {n} {t("giorni")}</option>)}
            <option value={0}>{t("Tutti i piani")}</option>
          </select>
        </div>
        {erroreVisite && <p role="alert">{t("Visite non disponibili. Aggiorna prima di pianificare.")}</p>}
        {!scadenze.length && <p className="text-sm text-muted-foreground">{t("Nessuna scadenza per i filtri selezionati.")}</p>}
        <div className="mt-2 max-h-80 divide-y overflow-auto">
          {scadenze.map(p=>{
            const v=visite.find(v=>v.piano_visita_id===p.id);
            const im=visibili.get(p.impianto_id!);
            return <div key={p.id} className="flex flex-wrap items-center gap-2 py-3 text-sm">
              <div className="min-w-[140px] flex-1 break-words"><strong>{p.titolo}</strong>
                <p className="text-muted-foreground">{[im?.customer?.first_name,im?.customer?.last_name,im?.codice].filter(Boolean).join(" ")}</p>
                <span className={p.prossima_scadenza && p.prossima_scadenza<oggi?"font-medium text-red-700":""}>
                  {p.prossima_scadenza ? (p.prossima_scadenza<oggi?t("Scaduta il"):t("Scadenza"))+" "+p.prossima_scadenza.split("-").reverse().join("/") : t("Senza scadenza")}
                </span>
                {v?.data_intervento_prevista && <p className="text-blue-700">{t("Visita")} · {new Date(v.data_intervento_prevista).toLocaleString("it-IT",{dateStyle:"short",timeStyle:"short"})}</p>}
              </div>
              {v ? <Button variant="outline" className="h-11" onClick={()=>navigate("/azienda/assistenza/"+v.id)}>{t("Apri visita")}</Button> :
                puoPianificare && <Button className="h-11" disabled={busy||erroreVisite} onClick={()=>prepara(p)}>{t("Pianifica")}</Button>}
            </div>;
          })}
        </div>
      </section>}
      <Dialog open={!!visita} onOpenChange={v=>{if(!v&&!pianificaMutation.isPending)setVisita(null)}}>
        {visita && <DialogContent className="max-h-[92dvh] w-[calc(100vw-1.5rem)] max-w-lg overflow-y-auto rounded-xl">
          <DialogTitle>{t("Pianifica visita")}</DialogTitle>
          <DialogDescription>{visita.piano.titolo} · {t("La scadenza cambia solo quando registri l’esecuzione.")}</DialogDescription>
          <label className="min-w-0 text-sm">{t("Data e ora locale")}
            <input type="datetime-local" className="mt-1 block h-11 w-full min-w-0 rounded-md border bg-background px-2" value={visita.data} onChange={e=>setVisita({...visita,data:e.target.value})}/>
          </label>
          <label className="min-w-0 text-sm">{t("Tecnico")}
            <select className="mt-1 block h-11 w-full rounded-md border bg-background px-2" value={visita.tecnico} onChange={e=>setVisita({...visita,tecnico:e.target.value})}>
              <option value="">{t("Da assegnare")}</option>
              {Object.entries({...tecnici,...staff.data}).map(([id,n])=><option key={id} value={id}>{n}</option>)}
            </select>
          </label>
          {staff.isError && <p role="alert">{t("Elenco tecnici incompleto.")}</p>}
          {visita.tecnico && visita.data && visite.some(v=>v.assigned_to===visita.tecnico && v.data_intervento_prevista && Date.parse(v.data_intervento_prevista)===Date.parse(istanteRoma(visita.data) ?? "")) &&
            <p role="alert" className="text-amber-800">{t("Il tecnico ha già una visita a quest’ora.")}</p>}
          <Button className="h-11" disabled={busy||!visita.data} onClick={()=>pianificaMutation.mutate()}>{t("Conferma e apri intervento")}</Button>
        </DialogContent>}
      </Dialog>
      {/* Contenuto */}
      {mostraContratti ? (
        loadingContratti ? (
          <div className="space-y-3">{[1, 2].map((n) => <Skeleton key={n} className="h-16 rounded-lg" />)}</div>
        ) : contrattiFiltrati.length === 0 ? (
          <div className="rounded-2xl border border-dashed py-12 text-center text-sm text-muted-foreground">
            {q ? t("Nessun contratto con questa ricerca") : t("Nessun contratto attivo")}
          </div>
        ) : (
          <div className="space-y-2">
            {!q && canoni.length > 0 && (
              <section aria-label={t("Canoni da fatturare")} className="overflow-hidden rounded-lg border bg-white">
                <h2 className="border-b px-4 py-2 text-sm font-semibold max-sm:px-3">{t("Canoni da fatturare")}</h2>
                <CanoniDaFatturare canoni={canoni} conCliente primi={5} />
              </section>
            )}
            {contrattiFiltrati.map((c) => {
              const rinnovo = statoRinnovo(c, oggi);
              const dove = c.commessa_generale_id ? `/azienda/ordini/${c.commessa_generale_id}` : c.impianto_id ? `/azienda/manutenzione/impianto/${c.impianto_id}` : null;
              const riga = (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate font-semibold max-sm:text-[13px]">{c.nome_contratto}</span>
                      {c.stato !== "attivo" && <Badge className={cn("text-xs", c.stato === "sospeso" ? "bg-yellow-100 text-yellow-800" : "bg-slate-100 text-slate-600")}>{t(c.stato === "sospeso" ? "Sospeso" : "Cessato")}</Badge>}
                      {rinnovo && <span className={cn("shrink-0 text-xs font-medium", rinnovo === "scaduto" ? "text-red-700" : "text-amber-700")}>{rinnovo === "scaduto" ? t("Scaduto il {data}", { data: dataIt(c.data_scadenza!) }) : t("Scade il {data}", { data: dataIt(c.data_scadenza!) })}</span>}
                    </span>
                    <span className="mt-0.5 block truncate text-sm text-muted-foreground max-sm:text-[11px]">
                      {[[c.customer?.first_name, c.customer?.last_name].filter(Boolean).join(" "),
                        c.commessa_generale_id ? t("Tutta la commessa") : [c.impianto?.tipo_impianto?.replace(/_/g, " "), c.impianto?.marca].filter(Boolean).join(" ")].filter(Boolean).join(" · ") || "—"}
                    </span>
                  </span>
                  {permissions.canViewCosts && <span className="shrink-0 text-right">
                    <span className="block font-bold text-blue-900 max-sm:text-[13px]">{Number(c.importo_canone).toLocaleString(intlCampo(), { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: true })} €</span>
                    <span className="block text-xs text-muted-foreground">{t(FATTURAZIONE[c.tipo_fatturazione ?? "annuale"]?.nome ?? "ogni anno")}</span>
                  </span>}
                </>
              );
              const classe = "flex items-start gap-3 rounded-lg border bg-white px-4 py-3 max-sm:px-3 max-sm:py-2.5";
              return dove ? <Link key={c.id} to={dove} className={cn(classe, "hover:bg-muted/50")}>{riga}</Link> : <div key={c.id} className={classe}>{riga}</div>;
            })}
          </div>
        )
      ) : loadingImpianti ? (
        <div className="space-y-3">{[1, 2, 3].map((n) => <Skeleton key={n} className="h-16 rounded-lg" />)}</div>
      ) : impiantiFiltrati.length === 0 ? (
        <div className="rounded-2xl border border-dashed py-12 text-center text-sm text-muted-foreground">
          {q || pill !== "all" ? t("Nessuna manutenzione con questi filtri") : (
            <div className="space-y-3">
              <p>{t("Nessuna manutenzione registrata")}</p>
              <Button size="sm" className="gap-2" disabled={permissions.solaLettura} onClick={() => setWizardOpen(true)}><Plus className="h-4 w-4" /> {t("Aggiungi una manutenzione")}</Button>
            </div>
          )}
        </div>
      ) : (
        <>
          {/* Kanban: solo desktop (come la pipeline dell'assistenza). */}
          {vista === "kanban" && (
            <div className="hidden lg:block">
              <ManutenzionePipeline
                impianti={impiantiFiltrati}
                onOpen={openImpianto}
                onPianifica={pianificaImpianto}
                onCompleta={completaImpianto}
                busy={busy}
                solaLettura={!puoPianificare}
              />
            </div>
          )}
          {/* Elenco: sempre su telefono; su desktop quando la vista è «tabella». */}
          <div className={vista === "kanban" ? "lg:hidden" : undefined}>
            <ImpiantiTable
              impianti={impiantiFiltrati}
              onOpen={openImpianto}
              selezionati={selezionati}
              onToggle={toggleUno}
              onToggleTutti={toggleTutti}
              tutteSelezionate={tutteSelezionate}
            />
          </div>
        </>
      )}

      <NuovoImpiantoWizard
        open={wizardOpen && !permissions.solaLettura}
        onClose={() => setWizardOpen(false)}
        companyId={effectiveCompany?.id ?? ""}
        nelleCommesse={nelleCommesse}
        onSuccess={() => {
          if (nelleCommesse) aggiornaCommesse();
          queryClient.invalidateQueries({ queryKey: ["impianti", effectiveCompany?.id] });
          queryClient.invalidateQueries({ queryKey: ["contratti-manutenzione", effectiveCompany?.id] });
          queryClient.invalidateQueries({ queryKey: ["piani-attivi", effectiveCompany?.id] });
        }}
      />
    </div>
  );
}
