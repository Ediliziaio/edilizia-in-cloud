import { NuovoInTestata } from "@/components/orders/TestataScheda";
import { useFeatureFlags } from "@/hooks/useFeatureFlags";
import { commercialRpc } from "@/lib/commercial/api";
import { CommercialPolicyForm } from "@/components/commercial/CommercialResourcePolicyEditor";
import { useCompanyStaffUsers } from "@/hooks/useCompanyStaffUsers";
import type { CommercialPolicy } from "@/lib/commercial/access";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { Plus, Loader2, MoreHorizontal, Trash2, Pencil, ArrowLeft, Copy, ChevronUp, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { PipelineStagesConfig } from "./PipelineStagesConfig";
import { usePermissions } from "@/hooks/usePermissions";
import { useSettingsDraftGuard, confermaNavigazioneImpostazioni } from "@/hooks/useSettingsDraftGuard";
import { AvvisoSolaLettura } from "@/components/common/AvvisoSolaLettura";
import { AUTO_STATUS_OPTIONS } from "@/types/opportunities";
import { SezioneImpostazione } from "@/components/impostazioni/SezioneImpostazione";
import { ScelteNonLette } from "@/components/impostazioni/ScelteNonLette";
import { MessaggioPerUtente, motivoDelRifiuto } from "@/lib/impostazioni/erroriPerUtente";
import { ancoraCollegata, calendariCheUsano, vedeTutteLeOpportunita } from "@/lib/impostazioni/pipelineInUso";
import { COMMERCIAL_WORKFLOW_TEMPLATES } from "@/lib/orders/commercialWorkflowModels";
import { format } from "date-fns";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

type PipelineRow = {
  id: string;
  name: string;
  position: number;
  updated_at: string;
  marketing_pipeline_stages?: { id: string; name: string; position: number; auto_status: string | null }[] | null;
};

interface CreateStage {
  id: string;
  name: string;
  auto_status: string | null;
}

type PipelineTemplate = {
  id: string;
  label: string;
  description: string;
  defaultName: string;
  stages: { name: string; auto_status: string | null }[];
};

// Prefisso del value quando si sceglie "copia da una pipeline esistente"
// invece di uno dei modelli fissi qui sotto: nel Select condividono lo stesso
// campo, e questo distingue le due provenienze senza una select separata.
const PREFISSO_SEQUENZA_ESISTENTE = "esistente:";

// Modelli di partenza per la creazione di una pipeline. Il primo e' quello
// applicato all'apertura del dialog, quindi resta il comportamento storico.
// Le fasi restano completamente modificabili dopo aver scelto il modello.
//
// Sui nomi: NON possono ripetersi dentro lo stesso modello, la create li
// rifiuta (hasDuplicateNames). Sugli auto_status: "abandoned" e non "lost"
// per le squalifiche (fuori zona, non qualificato) — sono lead che non sono
// mai diventati trattative, contarli come persi sporca il tasso di chiusura.
const PIPELINE_TEMPLATES: PipelineTemplate[] = [
  // The existing three templates stay first: no change to defaults or saved pipelines.
  {
    id: "standard",
    label: "Pipeline standard",
    description: "Il percorso classico dal lead alla chiusura.",
    defaultName: "Pipeline Vendita",
    stages: [
      { name: "Nuovo Lead", auto_status: null },
      { name: "Contattato", auto_status: null },
      { name: "Qualificato", auto_status: null },
      { name: "Proposta", auto_status: null },
      { name: "Negoziazione", auto_status: null },
      { name: "Chiuso Vinto", auto_status: "won" },
      { name: "Chiuso Perso", auto_status: "lost" },
    ],
  },
  {
    id: "vendita-edile",
    label: "Vendita edile (completa)",
    description: "Copre i casi reali del commerciale: mancate risposte, richiami, fuori zona.",
    defaultName: "Vendita Edile",
    stages: [
      { name: "Da Contattare", auto_status: null },
      { name: "Non Risponde", auto_status: null },
      { name: "Da Richiamare più Avanti", auto_status: null },
      { name: "Appuntamento Fissato", auto_status: null },
      { name: "In Trattativa", auto_status: null },
      { name: "Contratto Firmato", auto_status: "won" },
      { name: "Contratto Perso", auto_status: "lost" },
      { name: "Fuori Zona", auto_status: "abandoned" },
      { name: "N° Sbagliato", auto_status: "abandoned" },
      { name: "Non Qualificato", auto_status: "abandoned" },
    ],
  },
  {
    id: "sopralluogo-preventivo",
    label: "Sopralluogo e preventivo",
    description: "Per chi vende su misura: il preventivo parte solo dopo il sopralluogo.",
    defaultName: "Sopralluoghi e Preventivi",
    stages: [
      { name: "Richiesta Ricevuta", auto_status: null },
      { name: "Sopralluogo da Fissare", auto_status: null },
      { name: "Sopralluogo Fissato", auto_status: null },
      { name: "Preventivo da Inviare", auto_status: null },
      { name: "Preventivo Inviato", auto_status: null },
      { name: "Preventivo Accettato", auto_status: "won" },
      { name: "Preventivo Rifiutato", auto_status: "lost" },
    ],
  },
  ...COMMERCIAL_WORKFLOW_TEMPLATES,
];

function buildStagesFromTemplate(template: PipelineTemplate): CreateStage[] {
  const stamp = Date.now();
  return template.stages.map((stage, idx) => ({
    id: `s-${idx}-${stamp}`,
    name: stage.name,
    auto_status: stage.auto_status,
  }));
}

// Stessa forma di buildStagesFromTemplate, ma le fasi vengono da una sequenza
// già esistente dell'azienda invece che da un modello fisso: sono ID e nomi
// NUOVI (la sequenza copiata resta intatta, qui si copiano solo nome e
// auto_status di ogni fase, nell'ordine in cui stanno già).
function buildStagesFromExistingPipeline(pipeline: PipelineRow): CreateStage[] {
  const stamp = Date.now();
  const fasi = [...(pipeline.marketing_pipeline_stages ?? [])].sort((a, b) => a.position - b.position);
  return fasi.map((stage, idx) => ({
    id: `s-${idx}-${stamp}`,
    name: stage.name,
    auto_status: stage.auto_status,
  }));
}

class PipelineInUseError extends Error {
  constructor(public readonly count: number) {
    // Il conteggio non filtra per stato: un'opportunita' archiviata resta
    // collegata alla sequenza. Il messaggio diceva "spostale o archiviale" e
    // mandava in un vicolo cieco chi provava ad archiviare.
    super(
      count === 1
        ? "Questa pipeline ha 1 opportunità collegata. Spostala in un'altra pipeline o eliminala: archiviarla non basta, resta collegata."
        : `Questa pipeline ha ${count} opportunità collegate. Spostale in un'altra pipeline o eliminale: archiviarle non basta, restano collegate.`
    );
    this.name = "PipelineInUseError";
  }
}

function normalizeName(value: string) {
  return value.trim().replace(/\s+/g, " ");
}

/** «1 fase», «2 fasi»: prima una pipeline con una sola fase diceva «1 fasi». */
const fasi = (n: number, tr: (testo: string, valori?: Record<string, string | number>) => string) => tr(n === 1 ? "{n} fase" : "{n} fasi", { n });

function hasDuplicateNames(values: string[]) {
  const seen = new Set<string>();
  for (const value of values) {
    const normalized = normalizeName(value).toLowerCase();
    if (!normalized) continue;
    if (seen.has(normalized)) return true;
    seen.add(normalized);
  }
  return false;
}

/** Una pipeline nuova la vedono tutti, finché non si sceglie altro. */
const PER_TUTTI: CommercialPolicy = { mode: "company", grants: [], protect_values: false };

export function PipelinesConfig() {
  const tr = useT();
  const { effectiveCompany } = useAuth();
  // Crea/rinomina/elimina solo con «Personalizzazione» in modifica: è la
  // stessa regola del database (policy «Permesso personalizzazione»).
  const permissions = usePermissions();
  const puoModificare = !permissions.isLoading && permissions.canEditSettingsCustomization;
  const companyId = effectiveCompany?.id;
  const accessiAvanzati = useFeatureFlags().isFeatureEnabled("crm_advanced_access");
  const advanced = accessiAvanzati&&permissions.isAdmin;
  const staff = useCompanyStaffUsers(companyId);
  const [createPolicy,setCreatePolicy] = useState<CommercialPolicy>(PER_TUTTI);
  // Nelle aziende Demo l'interfaccia dà per accese tutte le funzioni, il server no: per creare decide il server,
  // altrimenti la richiesta degli accessi avanzati viene respinta («Non hai i permessi»).
  const sulServer = {queryKey:["commercial-feature",companyId,"crm_advanced_access"],queryFn:()=>commercialRpc<boolean>("commercial_feature_enabled",{p_company_id:companyId,p_feature_key:"crm_advanced_access"})};
  const {data: accesaSulServer} = useQuery({...sulServer,enabled:!!companyId&&advanced});
  const {data: accessTeams=[]} = useQuery({queryKey:["commercial-teams",companyId],enabled:!!companyId&&advanced,queryFn:async()=>{const {data,error}=await supabase.from("teams").select("id,name").eq("company_id",companyId!);if(error)throw error;return data??[];}});
  const queryClient = useQueryClient();
  const motivo = (e: unknown) => tr(motivoDelRifiuto(e, tr("Operazione non riuscita. Riprova.")));
  /** In fondo all'elenco: le posizioni salvate possono avere buchi, quindi non basta contare le pipeline. */
  const ultimaPosizione = () => pipelines.reduce((max, p) => Math.max(max, p.position + 1), 0);
  /** Le fasi non sono entrate: la pipeline appena creata, vuota, non deve restare nell'elenco. */
  const togliVuota = async (id: string) => { await supabase.from("marketing_pipelines").delete().eq("id", id).eq("company_id", companyId!); };

  const [selectedPipelineId, setSelectedPipelineId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [createStages, setCreateStages] = useState<CreateStage[]>([]);
  const [templateId, setTemplateId] = useState(PIPELINE_TEMPLATES[0].id);
  // L'ultimo nome proposto in automatico (da un modello o da una sequenza da
  // copiare): applyTemplate lo sovrascrive solo se l'utente non ha ancora
  // scritto un nome suo, o non ha toccato l'ultimo suggerito.
  const [lastSuggestedName, setLastSuggestedName] = useState(PIPELINE_TEMPLATES[0].defaultName);
  const [editName, setEditName] = useState("");
  const [editId, setEditId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const validCreateStages = createStages.filter((stage) => normalizeName(stage.name));
  const createHasDuplicateStages = hasDuplicateNames(createStages.map((stage) => stage.name));
  const activeTemplate = PIPELINE_TEMPLATES.find((t) => t.id === templateId);
  const chiudiCreate = (open: boolean) => { if (!busy && (open || conferma())) setCreateOpen(open); };
  const chiudiEdit = (open: boolean) => { if (!busy && (open || conferma())) setEditOpen(open); };

  const { data: pipelineLette, isLoading, isError, refetch } = useQuery({
    queryKey: queryKeys.pipelinesConfig.list(companyId),
    queryFn: async () => {
      if (!companyId) return [];
      const { data, error } = await supabase
        .from("marketing_pipelines")
        .select("*, marketing_pipeline_stages(id, name, position, auto_status)")
        .eq("company_id", companyId)
        .order("position");
      if (error) throw error;
      return data as PipelineRow[];
    },
    enabled: !!companyId,
  });
  const pipelines = pipelineLette ?? [];

  const conferma = useSettingsDraftGuard(
    (createOpen && (!!newName || createPolicy !== PER_TUTTI || JSON.stringify(createStages.map(({ name, auto_status }) => ({ name, auto_status }))) !== JSON.stringify(PIPELINE_TEMPLATES[0].stages))) ||
    (editOpen && editName !== (pipelines.find(p => p.id === editId)?.name ?? "")),
  );
  const copyingFromPipelineId = templateId.startsWith(PREFISSO_SEQUENZA_ESISTENTE)
    ? templateId.slice(PREFISSO_SEQUENZA_ESISTENTE.length)
    : null;
  const copyingFromPipeline = copyingFromPipelineId ? pipelines.find((p) => p.id === copyingFromPipelineId) : undefined;
  // Le altre sequenze dell'azienda, da proporre come punto di partenza: solo
  // quelle con almeno una fase (una sequenza vuota non copierebbe niente).
  const pipelineCopiabili = pipelines.filter((p) => (p.marketing_pipeline_stages?.length ?? 0) > 0);

  // Le sequenze si leggono in due punti con chiavi query diverse (Impostazioni e
  // pagina Opportunità): invalido ENTRAMBE, così duplica/riordino/rinomina si
  // vedono anche nel selettore della pagina Opportunità.
  const invalidaPipeline = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.pipelinesConfig.list(companyId) });
    queryClient.invalidateQueries({ queryKey: queryKeys.pipelines.list(companyId) });
    queryClient.invalidateQueries({ queryKey: queryKeys.marketingContacts.all });
    queryClient.invalidateQueries({ queryKey: queryKeys.opportunities.all });
    queryClient.invalidateQueries({ queryKey: ["bulk-opp-pipelines", companyId] });
    queryClient.invalidateQueries({ queryKey: ["bulk-opp-stages"] });
    // Il riquadro «Chi può vedere e fare cosa» ha il suo elenco.
    queryClient.invalidateQueries({ queryKey: ["commercial-inventory", companyId] });
  };

  function openCreateDialog() {
    if (!puoModificare || busy || isError) return;
    setTemplateId(PIPELINE_TEMPLATES[0].id);
    setNewName("");
    setLastSuggestedName(PIPELINE_TEMPLATES[0].defaultName);
    setCreateStages(buildStagesFromTemplate(PIPELINE_TEMPLATES[0]));
    // Annullata una pipeline riservata, la successiva non deve nascere riservata.
    setCreatePolicy(PER_TUTTI);
    setCreateOpen(true);
  }

  // Il nome digitato dall'utente non va mai perso: lo sostituisco solo se il
  // campo è vuoto o è rimasto uguale all'ULTIMO suggerimento automatico (da un
  // modello o da una sequenza copiata) — se l'ha corretto, resta il suo.
  function suggerisciNome(suggerito: string) {
    setNewName((prev) => {
      const current = normalizeName(prev);
      const isUntouched = !current || current === normalizeName(lastSuggestedName);
      return isUntouched ? suggerito : prev;
    });
    setLastSuggestedName(suggerito);
  }

  function applyTemplate(id: string) {
    setTemplateId(id);
    if (id.startsWith(PREFISSO_SEQUENZA_ESISTENTE)) {
      const pipelineId = id.slice(PREFISSO_SEQUENZA_ESISTENTE.length);
      const pipeline = pipelines.find((p) => p.id === pipelineId);
      if (!pipeline) return;
      setCreateStages(buildStagesFromExistingPipeline(pipeline));
      suggerisciNome(`${pipeline.name} (copia)`);
      return;
    }
    const template = PIPELINE_TEMPLATES.find((t) => t.id === id);
    if (!template) return;
    setCreateStages(buildStagesFromTemplate(template));
    suggerisciNome(template.defaultName);
  }

  function handleAddCreateStage() {
    setCreateStages((prev) => [...prev, { id: `s-${Date.now()}`, name: tr("Nuova fase"), auto_status: null }]);
  }

  function handleUpdateCreateStage(id: string, name: string) {
    setCreateStages((prev) => prev.map((s) => (s.id === id ? { ...s, name } : s)));
  }

  function handleRemoveCreateStage(id: string) {
    setCreateStages((prev) => prev.filter((s) => s.id !== id));
  }

  const createPipeline = useMutation({
    mutationFn: async ({ name, stages }: { name: string; stages: CreateStage[] }) => {
      if (!puoModificare || isError) throw new MessaggioPerUtente(tr("Modifica non consentita"));
      if (!companyId) throw new MessaggioPerUtente(tr("Azienda non disponibile. Ricarica la pagina e riprova."));
      const cleanName = normalizeName(name);
      const cleanStages = stages
        .map((stage) => ({ ...stage, name: normalizeName(stage.name) }))
        .filter((stage) => stage.name);

      if (!cleanName) throw new MessaggioPerUtente(tr("Inserisci il nome della pipeline."));
      if (cleanStages.length === 0) throw new MessaggioPerUtente(tr("Aggiungi almeno una fase valida."));
      if (hasDuplicateNames(cleanStages.map((stage) => stage.name))) {
        throw new MessaggioPerUtente(tr("Le fasi non possono avere nomi duplicati."));
      }
      if (pipelines.some((pipeline) => normalizeName(pipeline.name).toLowerCase() === cleanName.toLowerCase())) {
        throw new MessaggioPerUtente(tr("Esiste già una pipeline con questo nome."));
      }

      if(advanced&&await queryClient.fetchQuery(sulServer)){await commercialRpc("commercial_create_pipeline",{p_company_id:companyId,p_name:cleanName,p_stages:cleanStages.map(({name,auto_status})=>({name,auto_status})),p_config:createPolicy});return;}

      const { data: pipeline, error: pipelineError } = await supabase
        .from("marketing_pipelines")
        .insert({ company_id: companyId, name: cleanName, position: ultimaPosizione() })
        .select("id")
        .single();
      if (pipelineError) throw pipelineError;

      if (cleanStages.length > 0) {
        const stagesToInsert = cleanStages.map((s, idx) => ({
          pipeline_id: pipeline.id,
          company_id: companyId,
          name: s.name,
          position: idx,
          auto_status: s.auto_status,
        }));
        const { error: stagesError } = await supabase.from("marketing_pipeline_stages").insert(stagesToInsert);
        if (stagesError) {
          await togliVuota(pipeline.id);
          throw stagesError;
        }
      }
    },
    onSuccess: () => {
      invalidaPipeline();
      setCreateOpen(false);
      setNewName("");
      setCreateStages([]);
      setCreatePolicy(PER_TUTTI);
      toast.success(tr("Pipeline creata con le fasi"));
    },
    onError: (e: unknown) => toast.error(motivo(e)),
  });

  const updatePipeline = useMutation({
    mutationFn: async ({ id, name }: { id: string; name: string }) => {
      if (!puoModificare || isError) throw new MessaggioPerUtente(tr("Modifica non consentita"));
      if (!companyId) throw new MessaggioPerUtente(tr("Azienda non disponibile. Ricarica la pagina e riprova."));
      const cleanName = normalizeName(name);
      if (!cleanName) throw new MessaggioPerUtente(tr("Inserisci il nome della pipeline."));
      if (pipelines.some((pipeline) => pipeline.id !== id && normalizeName(pipeline.name).toLowerCase() === cleanName.toLowerCase())) {
        throw new MessaggioPerUtente(tr("Esiste già una pipeline con questo nome."));
      }

      const { error } = await supabase.from("marketing_pipelines").update({ name: cleanName }).eq("id", id).eq("company_id", companyId).select("id").single();
      if (error) throw error;
    },
    onSuccess: () => {
      invalidaPipeline();
      setEditOpen(false);
      toast.success(tr("Pipeline aggiornata"));
    },
    onError: (e: unknown) => toast.error(motivo(e)),
  });

  const deletePipeline = useMutation({
    mutationFn: async (id: string) => {
      if (!puoModificare || isError) throw new MessaggioPerUtente(tr("Modifica non consentita"));
      if (!companyId) throw new MessaggioPerUtente(tr("Azienda non disponibile. Ricarica la pagina e riprova."));
      const { count, error: countError } = await supabase
        .from("marketing_opportunities")
        .select("id", { count: "exact", head: true })
        .eq("company_id", companyId)
        .eq("pipeline_id", id);
      if (countError) throw countError;
      if ((count ?? 0) > 0) throw new PipelineInUseError(count ?? 0);
      if (!vedeTutteLeOpportunita(permissions, accessiAvanzati)) {
        throw new MessaggioPerUtente(tr("Non vedi tutte le opportunità dell'azienda: potrebbero essercene di collegate. Falla eliminare a un amministratore."));
      }
      const calendari = await calendariCheUsano(companyId, "booking_pipeline_id", id);
      if (calendari.length > 0) {
        throw new MessaggioPerUtente(tr("Le prenotazioni di «{nomi}» arrivano in questa pipeline: scegline un'altra nel calendario, poi riprova.", { nomi: calendari.join("», «") }));
      }

      const { error } = await supabase.from("marketing_pipelines").delete().eq("id", id).eq("company_id", companyId).select("id").single();
      if (error) throw error;
    },
    onSuccess: () => {
      invalidaPipeline();
      setDeleteOpen(false);
      setDeleteId(null);
      toast.success(tr("Pipeline eliminata"));
    },
    onError: (e: unknown) => {
      toast.error(e instanceof PipelineInUseError
        ? (e.count === 1
          ? tr("Questa pipeline ha 1 opportunità collegata. Spostala in un'altra pipeline o eliminala: archiviarla non basta, resta collegata.")
          : tr("Questa pipeline ha {count} opportunità collegate. Spostale in un'altra pipeline o eliminale: archiviarle non basta, restano collegate.", { count: e.count }))
        : ancoraCollegata(e) ? tr("Qualcosa usa ancora questa pipeline, per esempio un calendario di prenotazione: scollegala lì e riprova.") : motivo(e));
    },
  });

  // Duplica una sequenza: nuova pipeline «Nome (copia)» in fondo + copia FEDELE
  // di tutte le fasi (anche i campi non mostrati in lista: probabilità, durate,
  // playbook…). La duplicata nasce senza opportunità collegate.
  const duplicatePipeline = useMutation({
    mutationFn: async (source: PipelineRow) => {
      if (!puoModificare || isError) throw new MessaggioPerUtente(tr("Modifica non consentita"));
      if (!companyId) throw new MessaggioPerUtente(tr("Azienda non disponibile. Ricarica la pagina e riprova."));
      const base = normalizeName(source.name);
      const esistenti = new Set(pipelines.map((p) => normalizeName(p.name).toLowerCase()));
      let nome = `${base} (copia)`;
      for (let n = 2; esistenti.has(nome.toLowerCase()); n++) nome = `${base} (copia ${n})`;

      const { data: nuova, error: pErr } = await supabase
        .from("marketing_pipelines")
        .insert({ company_id: companyId, name: nome, position: ultimaPosizione() })
        .select("id")
        .single();
      if (pErr) throw pErr;

      // Fasi complete dalla sorgente (la lista ne carica solo 4 campi).
      const { data: fasi, error: fErr } = await supabase
        .from("marketing_pipeline_stages")
        .select("name, position, auto_status, show_in_reports, win_probability, expected_duration_days, stalled_threshold_days, playbook")
        .eq("pipeline_id", source.id)
        .eq("company_id", companyId)
        .order("position");
      if (fErr) {
        await togliVuota(nuova.id);
        throw fErr;
      }

      const righe = (fasi ?? []).map((s, idx) => ({
        pipeline_id: nuova.id,
        company_id: companyId,
        name: s.name,
        position: idx,
        auto_status: s.auto_status,
        show_in_reports: s.show_in_reports,
        win_probability: s.win_probability,
        expected_duration_days: s.expected_duration_days,
        stalled_threshold_days: s.stalled_threshold_days,
        playbook: s.playbook,
      }));
      if (righe.length > 0) {
        const { error: sErr } = await supabase.from("marketing_pipeline_stages").insert(righe);
        if (sErr) {
          await togliVuota(nuova.id);
          throw sErr;
        }
      }
    },
    onSuccess: () => { invalidaPipeline(); toast.success(tr("Pipeline duplicata")); },
    onError: (e: unknown) => toast.error(motivo(e)),
  });

  // Riordina: sposta una sequenza su/giù e NORMALIZZA le posizioni a 0..n-1
  // (robusto anche se le position avessero buchi o duplicati). L'ordine vale sia
  // qui sia nel selettore delle Opportunità.
  const reorderPipeline = useMutation({
    mutationFn: async ({ id, direzione }: { id: string; direzione: -1 | 1 }) => {
      if (!puoModificare || isError) throw new MessaggioPerUtente(tr("Modifica non consentita"));
      if (!companyId) throw new MessaggioPerUtente(tr("Azienda non disponibile. Ricarica la pagina e riprova."));
      const ordinate = [...pipelines].sort((a, b) => a.position - b.position || a.name.localeCompare(b.name));
      const idx = ordinate.findIndex((p) => p.id === id);
      const target = idx + direzione;
      if (idx < 0 || target < 0 || target >= ordinate.length) return;
      const nuovo = [...ordinate];
      [nuovo[idx], nuovo[target]] = [nuovo[target], nuovo[idx]];
      for (let i = 0; i < nuovo.length; i++) {
        if (nuovo[i].position === i) continue; // già a posto
        const { error } = await supabase
          .from("marketing_pipelines")
          .update({ position: i })
          .eq("id", nuovo[i].id)
          .eq("company_id", companyId).select("id").single();
        if (error) throw error;
      }
    },
    onSuccess: () => invalidaPipeline(),
    onError: (e: unknown) => { invalidaPipeline(); toast.error(motivo(e)); },
  });

  const busy = createPipeline.isPending || updatePipeline.isPending || deletePipeline.isPending || duplicatePipeline.isPending || reorderPipeline.isPending;
  useSettingsDraftGuard(busy);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  // Se fallisce solo una rilettura la pagina resta: sotto può esserci l'editor delle fasi con una bozza.
  if (isError && !pipelineLette) return <ScelteNonLette onRiprova={() => void refetch()} />;
  const nonRiletto = isError && <ScelteNonLette bozzaTenuta onRiprova={() => void refetch()} />;

  if (selectedPipelineId) {
    const pipeline = pipelines.find((p) => p.id === selectedPipelineId);
    return (
      <div className="space-y-4">
        {nonRiletto}
        <Button variant="ghost" size="sm" className="gap-2 max-md:h-11" onClick={() => { if (confermaNavigazioneImpostazioni()) setSelectedPipelineId(null); }}>
          <ArrowLeft className="h-4 w-4" /> {tr("Torna alle pipeline")}
        </Button>
        <PipelineStagesConfig pipelineId={selectedPipelineId} pipelineName={pipeline?.name || ""} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {nonRiletto}
      {!puoModificare && (
        <AvvisoSolaLettura>
          {tr("Sola lettura: per creare o modificare le pipeline serve il permesso «Modifica» su Personalizzazione.")}
        </AvvisoSolaLettura>
      )}
      <SezioneImpostazione
        id="pipeline"
        titolo={tr("Le tue pipeline")}
        // La prima per posizione è quella che si apre in Opportunità (marketingOpportunities.ts).
        descrizione={pipelines.length > 1 ? tr("La prima pipeline dell'elenco è quella che si apre in Opportunità.") : undefined}
        azione={puoModificare && (
          <NuovoInTestata sempre dati={{ etichetta: tr("Nuova pipeline"), onClick: openCreateDialog, disabled: busy }}>
            <Button size="sm" disabled={busy} onClick={openCreateDialog} className="max-md:h-11">
              <Plus className="mr-1.5 h-4 w-4" /> {tr("Nuova pipeline")}
            </Button>
          </NuovoInTestata>
        )}
      >
          {pipelines.length === 0 ? (
            <p className="px-4 py-3 text-sm text-muted-foreground">{tr("Nessuna pipeline creata")}</p>
          ) : (
            <>
              {pipelines.map((p, idx) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 px-4 py-2 transition-colors hover:bg-muted/40"
                >
                  <button type="button" disabled={busy} className="min-h-9 min-w-0 flex-1 text-left hover:text-primary focus-visible:outline focus-visible:outline-2 max-md:min-h-11" onClick={() => setSelectedPipelineId(p.id)} aria-label={tr("Apri fasi di {name}", { name: String(p.name ?? "") })}>
                    <p className="break-words font-medium text-sm">{p.name}</p>
                    <p className="text-xs text-muted-foreground">{tr("{valore} · Aggiornata {valore2}", { valore: fasi(p.marketing_pipeline_stages?.length || 0, tr), valore2: format(new Date(p.updated_at), "dd MMM yyyy", { locale: dateFnsCampo() }) })}</p>
                  </button>
                  {puoModificare && (
                  <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                    {pipelines.length > 1 && (
                      <div className="flex items-center">
                        <Button
                          variant="ghost" size="icon" className="h-9 w-9 max-md:h-11 max-md:w-11" aria-label={tr("Sposta «{name}» più in alto", { name: String(p.name ?? "") })}
                          disabled={idx === 0 || busy}
                          onClick={() => reorderPipeline.mutate({ id: p.id, direzione: -1 })}
                        >
                          <ChevronUp className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost" size="icon" className="h-9 w-9 max-md:h-11 max-md:w-11" aria-label={tr("Sposta «{name}» più in basso", { name: String(p.name ?? "") })}
                          disabled={idx === pipelines.length - 1 || busy}
                          onClick={() => reorderPipeline.mutate({ id: p.id, direzione: 1 })}
                        >
                          <ChevronDown className="h-4 w-4" />
                        </Button>
                      </div>
                    )}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" disabled={busy} aria-label={tr("Azioni {name}", { name: String(p.name ?? "") })} className="h-9 w-9 max-md:h-11 max-md:w-11">
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={(e) => { e.stopPropagation(); setEditId(p.id); setEditName(p.name); setEditOpen(true); }}>
                          <Pencil className="h-4 w-4 mr-2" /> {tr("Rinomina")}
                        </DropdownMenuItem>
                        <DropdownMenuItem disabled={duplicatePipeline.isPending} onClick={(e) => { e.stopPropagation(); duplicatePipeline.mutate(p); }}>
                          <Copy className="h-4 w-4 mr-2" /> {tr("Duplica")}
                        </DropdownMenuItem>
                        <DropdownMenuItem className="text-destructive" onClick={(e) => { e.stopPropagation(); setDeleteId(p.id); setDeleteOpen(true); }}>
                          <Trash2 className="h-4 w-4 mr-2" /> {tr("Elimina")}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                  )}
                </div>
              ))}
            </>
          )}
      </SezioneImpostazione>

      {/* Create Dialog with default stages */}
      <Dialog open={createOpen} onOpenChange={chiudiCreate}>
        <DialogContent className="max-w-md max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{tr("Nuova pipeline")}</DialogTitle>
            <DialogDescription>{tr("Scegli da dove partire, dai un nome alla pipeline e controlla le sue fasi.")}</DialogDescription>
          </DialogHeader>
          <fieldset disabled={busy} className="m-0 min-w-0 space-y-4 border-0 p-0">
            <div>
              <label htmlFor="pipeline-template" className="text-sm font-medium">{tr("Parti da un modello")}</label>
              <Select value={templateId} onValueChange={applyTemplate}>
                <SelectTrigger id="pipeline-template" className="mt-1 max-md:h-11">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectLabel>{tr("Modelli pronti")}</SelectLabel>
                    {PIPELINE_TEMPLATES.map((t) => (
                      <SelectItem key={t.id} value={t.id}>{tr(t.label)}</SelectItem>
                    ))}
                  </SelectGroup>
                  {pipelineCopiabili.length > 0 && (
                    <>
                      <SelectSeparator />
                      <SelectGroup>
                        <SelectLabel>{tr("Copia una pipeline esistente")}</SelectLabel>
                        {pipelineCopiabili.map((p) => (
                          <SelectItem key={p.id} value={`${PREFISSO_SEQUENZA_ESISTENTE}${p.id}`}>
                            {p.name} ({fasi(p.marketing_pipeline_stages?.length ?? 0, tr)})
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </>
                  )}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground mt-1">
                {copyingFromPipeline
                  ? tr("Fasi copiate da «{name}»: stessi nomi e stesso esito (vinta/persa/abbandonata), una pipeline nuova e indipendente.", { name: String(copyingFromPipeline.name ?? "") })
                  : activeTemplate ? tr(activeTemplate.description) : undefined}{" "}
                {tr("Puoi modificare, aggiungere o eliminare le fasi qui sotto.")}
              </p>
            </div>
            <div>
              <label htmlFor="pipeline-name" className="text-sm font-medium">{tr("Nome della pipeline")}</label>
              <Input
                id="pipeline-name"
                placeholder={tr("Es: Pipeline Vendita")}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                autoFocus
                className="mt-1 max-md:h-11"
                maxLength={100}
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-2">
                <p className="text-sm font-medium">{tr("Fasi della pipeline")}</p>
                <Button variant="outline" size="sm" onClick={handleAddCreateStage} type="button" className="max-md:h-11">
                  <Plus className="mr-1 h-3 w-3" /> {tr("Aggiungi")}
                </Button>
              </div>
              <div className="space-y-2">
                {createStages.map((stage, idx) => (
                  <div key={stage.id} className="grid grid-cols-[20px_minmax(0,1fr)_32px] items-center gap-2 sm:flex">
                    <span className="text-xs text-muted-foreground w-5 text-center">{idx + 1}</span>
                    <Input
                      value={stage.name}
                      onChange={(e) => handleUpdateCreateStage(stage.id, e.target.value)}
                      aria-label={tr("Nome fase {idx}", { idx: idx + 1 })} className="h-9 min-w-0 text-sm flex-1 max-md:h-11"
                      maxLength={100}
                    />
                    <Select
                      value={stage.auto_status || "none"}
                      onValueChange={(v) => setCreateStages((prev) => prev.map((s) => s.id === stage.id ? { ...s, auto_status: v === "none" ? null : v } : s))}
                    >
                      <SelectTrigger
                        aria-label={tr("Esito fase {idx}", { idx: idx + 1 })} className="col-start-2 row-start-2 h-9 text-xs sm:w-[120px] max-md:h-11"
                        title={tr(AUTO_STATUS_OPTIONS.find((o) => o.value === (stage.auto_status || "none"))?.hint ?? "")}
                      >
                        <SelectValue placeholder={tr("Stato")} />
                      </SelectTrigger>
                      <SelectContent>
                        {AUTO_STATUS_OPTIONS.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value} title={tr(opt.hint)}>{tr(opt.label)}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {createStages.length > 1 && (
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label={tr("Elimina fase {idx}", { idx: idx + 1 })} className="col-start-3 row-start-1 h-8 w-8 text-destructive max-md:h-11 max-md:w-11"
                        onClick={() => handleRemoveCreateStage(stage.id)}
                        type="button"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                ))}
                {createStages.length === 0 && (
                  <p className="text-xs text-muted-foreground text-center py-2">{tr("Nessuna fase. Aggiungi almeno una fase.")}</p>
                )}
                {createHasDuplicateStages && (
                  <p className="text-xs text-destructive pt-1">
                    {tr("Ci sono due fasi con lo stesso nome. Rinominane una per poter creare la pipeline.")}
                  </p>
                )}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                {tr("Il menu a destra è lo stato che prende l'opportunità in quella fase. Per chi non è mai diventato trattativa (fuori zona, numero sbagliato) usa «Abbandonata»: non abbassa il tasso di chiusura.")}
              </p>
            </div>
          </fieldset>
          {advanced&&accesaSulServer&&<CommercialPolicyForm value={createPolicy} onChange={setCreatePolicy} disabled={busy} users={(staff.data??[]).map(u=>({id:u.id,name:[u.first_name,u.last_name].filter(Boolean).join(" ")||u.email||u.id}))} teams={accessTeams}/>}
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => chiudiCreate(false)} className="max-md:h-11">{tr("Annulla")}</Button>
            <Button
              onClick={() => createPipeline.mutate({
                name: newName,
                stages: validCreateStages,
              })}
              disabled={!normalizeName(newName) || validCreateStages.length === 0 || createHasDuplicateStages || createPipeline.isPending}
              className="max-md:h-11"
            >
              {createPipeline.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} {tr("Crea")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit Dialog */}
      <Dialog open={editOpen} onOpenChange={chiudiEdit}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{tr("Rinomina pipeline")}</DialogTitle>
            <DialogDescription>{tr("Il nuovo nome compare anche nel selettore della pagina Opportunità.")}</DialogDescription>
          </DialogHeader>
          <Input aria-label={tr("Nome della pipeline")} disabled={busy} value={editName} onChange={(e) => setEditName(e.target.value)} autoFocus maxLength={100} className="max-md:h-11" />
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => chiudiEdit(false)} className="max-md:h-11">{tr("Annulla")}</Button>
            <Button onClick={() => editId && updatePipeline.mutate({ id: editId, name: editName })} disabled={!editName.trim() || updatePipeline.isPending} className="max-md:h-11">
              {tr("Salva")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Dialog */}
      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("Eliminare questa pipeline?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {tr("L'eliminazione è consentita solo se non ci sono opportunità collegate, nemmeno archiviate. Le fasi verranno rimosse insieme alla pipeline.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("Annulla")}</AlertDialogCancel>
            <AlertDialogAction disabled={busy} className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={(e) => { e.preventDefault(); if (deleteId) deletePipeline.mutate(deleteId); }}>
              {tr("Elimina")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
