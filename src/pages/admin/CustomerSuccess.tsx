import { misureProve, oreAlPrimoPasso } from "@/lib/customer-os/proveAvvio";
import { progressForCompany } from "@/lib/customer-os/csQuality";
import { isDemoCompanyId } from "@/lib/constants/demoCompany";
import { useState, useMemo } from "react";
import { Link } from "react-router-dom";
import { formatDistanceToNow } from "date-fns";
import { it } from "date-fns/locale";
import { PianificaRichiamo } from "@/components/admin/company/PianificaRichiamo";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { useAuth } from "@/contexts/AuthContext";
import { CampoRicerca } from "@/components/admin/CampoRicerca";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { ElencoTabella, TestoLungo } from "@/components/admin/ai-shared/ElencoTabella";
import { Avviso, Riquadro, Stato } from "@/components/admin/ai-shared/Pezzi";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { BarraElenco, VisteElenco } from "@/components/orders/BarraElenco";
import { AccantoPagina, ComandiPagina } from "@/components/shared/PaginaAzienda";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Label } from "@/components/ui/label";
import { CheckCircle2, Copy, Eye, GripVertical, ListChecks, Loader2, Pencil, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import {
  DndContext, closestCenter, KeyboardSensor, PointerSensor,
  useSensor, useSensors, DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove, SortableContext, sortableKeyboardCoordinates,
  useSortable, verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";

// ============================================================================
// Types
// ============================================================================

interface Template {
  id: string;
  name: string;
  description: string | null;
  is_default: boolean;
  created_at: string;
}

interface Step {
  id: string;
  template_id: string;
  title: string;
  description: string | null;
  sort_order: number;
  is_required: boolean;
  auto_check_key: string | null;
}

interface TemplateStats {
  id: string;
  assigned: number;   // Aziende che hanno questo template
  completed: number;  // Aziende che l'hanno completato
}

interface StepCompletionCount {
  step_id: string;
  completions: number;
}

/**
 * Catalogo auto-check keys — allineato 1:1 al motore useOnboardingAutoComplete.
 * BUGFIX: prima elencava chiavi che il motore NON riconosceva (has_customers,
 * has_orders, …) → ogni step "auto" configurato dall'admin restava manuale per
 * sempre, mentre l'anteprima prometteva l'automatismo. Ora ogni chiave qui
 * sotto ha un check reale nel motore; le vecchie chiavi restano valide come
 * alias (LEGACY_KEY_ALIASES) per gli step già salvati.
 */
const AUTO_CHECK_KEYS = [
  { value: "has_company_profile", label: "Profilo azienda completo", hint: "companies.vat_number + name valorizzati" },
  { value: "has_first_customer", label: "Ha almeno un cliente", hint: "customers.count > 0" },
  { value: "has_first_order", label: "Ha creato la prima commessa", hint: "orders.count > 0" },
  { value: "has_team_member", label: "Ha invitato il team", hint: "dipendente attivo o altro utente con permessi" },
  { value: "has_first_quote", label: "Ha creato un preventivo", hint: "quotes.count > 0" },
  { value: "has_billing_config", label: "Ha configurato la fatturazione", hint: "companies.billing_mode_set_at valorizzato" },
  { value: "has_logo", label: "Ha caricato il logo", hint: "companies.logo_url IS NOT NULL" },
  { value: "has_subscription", label: "Ha piano attivo", hint: "companies.status = 'active'" },
  { value: "has_payment_method", label: "Ha metodo di pagamento", hint: "companies.stripe_customer_id IS NOT NULL" },
  { value: "has_invoice", label: "Ha emesso la prima fattura", hint: "invoices.count > 0" },
  { value: "has_supplier", label: "Ha almeno un fornitore", hint: "suppliers.count > 0" },
  { value: "has_appointment", label: "Ha creato un appuntamento", hint: "appointments.count > 0" },
  { value: "has_first_report", label: "Ha un rapportino di cantiere", hint: "campo_rapportini.count > 0" },
] as const;

// Alias legacy → chiave canonica (step salvati prima dell'allineamento col motore)
const LEGACY_KEY_ALIASES: Record<string, string> = {
  has_customers: "has_first_customer",
  has_orders: "has_first_order",
  has_staff: "has_team_member",
  has_quote: "has_first_quote",
};
const canonicalAutoKey = (k: string | null | undefined): string | null =>
  k ? (LEGACY_KEY_ALIASES[k] ?? k) : null;

// ============================================================================
// Page
// ============================================================================

export default function AdminOnboardingConfig() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const [showProgress, setShowProgress] = useState(true);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const [showNewTemplate, setShowNewTemplate] = useState(false);
  const [editTemplate, setEditTemplate] = useState<Template | null>(null);
  const [duplicateSource, setDuplicateSource] = useState<Template | null>(null);
  const [deleteTemplateTarget, setDeleteTemplateTarget] = useState<Template | null>(null);
  const [deleteStepTarget, setDeleteStepTarget] = useState<Step | null>(null);
  const [editStep, setEditStep] = useState<Step | null>(null);
  const [previewTemplate, setPreviewTemplate] = useState<Template | null>(null);
  const [search, setSearch] = useState("");

  // DnD sensors — hook al top-level (non condizionale) per Rules of Hooks
  const dndSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // ─── Queries ────────────────────────────────────────────

  const { data: templates = [], isLoading: loadingTemplates, isError: templatesError, refetch: refetchTemplates } = useQuery({
    queryKey: queryKeys.admin.onboardingTemplates,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("onboarding_templates" as never)
        .select("id, name, description, is_default, created_at")
        .order("created_at", { ascending: true });
      if (error) throw error;
      return (data || []) as unknown as Template[];
    },
    staleTime: 5 * 60 * 1000,
  });

  const { data: steps = [], isLoading: loadingSteps } = useQuery({
    queryKey: queryKeys.admin.onboardingSteps(selectedTemplateId),
    enabled: !!selectedTemplateId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("onboarding_steps" as never)
        .select("id, template_id, title, description, sort_order, is_required, auto_check_key")
        .eq("template_id", selectedTemplateId as never)
        .order("sort_order", { ascending: true });
      if (error) throw error;
      return (data || []) as unknown as Step[];
    },
    staleTime: 5 * 60 * 1000,
  });

  // Stats aggregate: quante aziende usano ciascun template
  // Conteggi fatti dal DB (head:true, nessuna riga scaricata): per ogni
  // template quante aziende lo hanno e quante lo hanno finito. Prima si
  // scaricavano fino a 10.000 righe per contarle nel browser.
  const templateIds = templates.map((t) => t.id);
  const { data: templateStats = [] } = useQuery({
    queryKey: ["admin-onboarding-template-stats", templateIds],
    enabled: templateIds.length > 0,
    queryFn: async () => {
      const results = await Promise.all(
        templateIds.map(async (id) => {
          const [assignedRes, completedRes] = await Promise.all([
            supabase
              .from("company_onboarding" as never)
              .select("template_id", { count: "exact", head: true })
              .eq("template_id", id as never),
            supabase
              .from("company_onboarding" as never)
              .select("template_id", { count: "exact", head: true })
              .eq("template_id", id as never)
              .eq("status", "completed" as never),
          ]);
          if (assignedRes.error) throw assignedRes.error;
          if (completedRes.error) throw completedRes.error;
          return { id, assigned: assignedRes.count ?? 0, completed: completedRes.count ?? 0 };
        }),
      );
      return results.filter((r) => r.assigned > 0) as TemplateStats[];
    },
    staleTime: 2 * 60 * 1000,
  });

  // Stats step-level per il template selezionato: un conteggio head:true per
  // passo (pochi passi per template) invece di scaricare fino a 50.000 righe.
  const { data: stepCompletions = [] } = useQuery({
    queryKey: ["admin-onboarding-step-completions", selectedTemplateId, steps.map((s) => s.id)],
    enabled: !!selectedTemplateId && steps.length > 0,
    queryFn: async () => {
      const results = await Promise.all(
        steps.map(async (st) => {
          const { count, error } = await supabase
            .from("company_onboarding_completions" as never)
            .select("step_id", { count: "exact", head: true })
            .eq("step_id", st.id as never);
          if (error) throw error;
          return { step_id: st.id, completions: count ?? 0 };
        }),
      );
      return results.filter((r) => r.completions > 0) as StepCompletionCount[];
    },
    staleTime: 2 * 60 * 1000,
  });

  const progress = useQuery({
    queryKey: ["admin-onboarding-progress", templateIds, steps.map(st => [st.id, st.is_required])],
    enabled: showProgress,
    staleTime: 60_000,
    queryFn: async () => {
      const [assignments, definitions, completions, companies] = await Promise.all([
        supabase.from("company_onboarding").select("company_id,template_id,status,started_at", { count: "exact" }),
        supabase.from("onboarding_steps").select("id,template_id,is_required,title", { count: "exact" }),
        supabase.from("company_onboarding_completions").select("company_id,step_id,completed_at", { count: "exact" }),
        supabase.from("companies").select("id,name,status", { count: "exact" }).eq("is_platform_admin_company", false),
      ]);
      for (const result of [assignments, definitions, completions, companies]) {
        if (result.error) throw result.error;
        if (result.data?.length !== result.count) throw new Error("Dati incompleti");
      }
      const names = new Map(companies.data?.map(c => [c.id, c]));
      const byCompany = new Map<string, NonNullable<typeof completions.data>>();
      for (const item of completions.data ?? []) {
        const list = byCompany.get(item.company_id) ?? [];
        list.push(item);
        byCompany.set(item.company_id, list);
      }
      return (assignments.data ?? []).flatMap(a => {
        const company = names.get(a.company_id);
        if (!company || isDemoCompanyId(company.id) || !["active", "trial"].includes(company.status)) return [];
        const all = (definitions.data ?? []).filter(st => st.template_id === a.template_id);
        const ids = new Set(all.map(st => st.id));
        const required = all.filter(st => st.is_required);
        const done = (byCompany.get(a.company_id) ?? []).filter(c => ids.has(c.step_id));
        const state = progressForCompany(required.map(st => st.id), done, a.started_at, a.status);
        const pending = required.filter(st => !done.some(c => c.step_id === st.id));
        const label = a.status === "completed" ? "Chiuso" : a.status !== "in_progress" ? a.status
          : !required.length ? "Verifica modello" : state.ready ? "Requisiti completati" : state.stalled ? "Fermo da 7+ giorni" : "In corso";
        return [{ ...a, ...state, label, prova: company.status === "trial",
          primoPassoOre: oreAlPrimoPasso(a.started_at, done), mancanti: pending.map(st => st.title), name: company.name, total: required.length, pending: pending.map(st => st.title).join(" · ") }];
      }).sort((a,b) => Number(b.stalled) - Number(a.stalled) || a.name.localeCompare(b.name, "it"));
    },
  });

  const [soloProve, setSoloProve] = useState(false);
  const prove = misureProve(progress.data ?? []);
  const visibili = (progress.data ?? []).filter(r => !soloProve || r.prova);

  // Lookup maps
  const statsById = useMemo(() => {
    const m = new Map<string, TemplateStats>();
    templateStats.forEach(s => m.set(s.id, s));
    return m;
  }, [templateStats]);

  const completionsByStep = useMemo(() => {
    const m = new Map<string, number>();
    stepCompletions.forEach(c => m.set(c.step_id, c.completions));
    return m;
  }, [stepCompletions]);

  const selectedTemplate = useMemo(
    () => templates.find(t => t.id === selectedTemplateId) ?? null,
    [templates, selectedTemplateId],
  );

  // Filter
  const filteredTemplates = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return templates;
    return templates.filter((t) =>
      t.name.toLowerCase().includes(q) ||
      (t.description ?? "").toLowerCase().includes(q)
    );
  }, [templates, search]);

  // Global KPI
  const globalStats = useMemo(() => {
    const totalTemplates = templates.length;
    const defaultSet = templates.some(t => t.is_default);
    const totalAssignments = templateStats.reduce((s, r) => s + r.assigned, 0);
    const totalCompleted = templateStats.reduce((s, r) => s + r.completed, 0);
    const completionRate = totalAssignments > 0 ? Math.round((totalCompleted / totalAssignments) * 100) : null;
    return { totalTemplates, defaultSet, totalAssignments, totalCompleted, completionRate };
  }, [templates, templateStats]);

  // ─── Mutations ──────────────────────────────────────────

  const createTemplate = useMutation({
    mutationFn: async (payload: {
      name: string;
      description: string | null;
      cloneFromId?: string;
      seedSteps?: Array<Omit<Step, "id" | "template_id">>;
    }) => {
      if (payload.cloneFromId) {
        const { data, error } = await supabase.rpc("duplica_modello_onboarding", {
          p_origine: payload.cloneFromId,
          p_nome: payload.name,
          p_descrizione: payload.description,
        });
        if (error) throw error;
        return data;
      }

      const { data: inserted, error } = await supabase
        .from("onboarding_templates" as never)
        .insert({
          name: payload.name,
          description: payload.description,
          is_default: templates.length === 0,
          created_by: user!.id,
        } as never)
        .select("id")
        .single();
      if (error) throw error;
      const newTemplateId = (inserted as { id: string }).id;

      // Seed steps dal prefab library (mutuamente esclusivo con cloneFromId)
      if (payload.seedSteps && payload.seedSteps.length > 0) {
        const rows = payload.seedSteps.map((s, i) => ({
          template_id: newTemplateId,
          title: s.title,
          description: s.description,
          sort_order: i,
          is_required: s.is_required,
          auto_check_key: s.auto_check_key,
        }));
        const { error: insertErr } = await supabase
          .from("onboarding_steps" as never)
          .insert(rows as never);
        if (insertErr) throw insertErr;
      }
      return newTemplateId;
    },
    onSuccess: (newId) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.onboardingTemplates });
      // anche le stats (assegnati/completati): prima restavano stantie dopo
      // create/update/delete/set-default del template
      queryClient.invalidateQueries({ queryKey: ["admin-onboarding-template-stats"] });
      setShowNewTemplate(false);
      setDuplicateSource(null);
      setSelectedTemplateId(newId);
      toast.success("Modello creato");
    },
    onError: (err: Error) => toast.error(err.message || "Modello non creato"),
  });

  const updateTemplate = useMutation({
    mutationFn: async (payload: { id: string; name: string; description: string | null }) => {
      const { error } = await supabase
        .from("onboarding_templates" as never)
        .update({ name: payload.name, description: payload.description } as never)
        .eq("id", payload.id as never);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.onboardingTemplates });
      // anche le stats (assegnati/completati): prima restavano stantie dopo
      // create/update/delete/set-default del template
      queryClient.invalidateQueries({ queryKey: ["admin-onboarding-template-stats"] });
      setEditTemplate(null);
      toast.success("Modello aggiornato");
    },
    onError: (err: Error) => toast.error(err.message || "Errore aggiornamento"),
  });

  const deleteTemplate = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from("onboarding_templates" as never)
        .delete()
        .eq("id", id as never);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.onboardingTemplates });
      // anche le stats (assegnati/completati): prima restavano stantie dopo
      // create/update/delete/set-default del template
      queryClient.invalidateQueries({ queryKey: ["admin-onboarding-template-stats"] });
      if (selectedTemplateId === deleteTemplateTarget?.id) setSelectedTemplateId(null);
      setDeleteTemplateTarget(null);
      toast.success("Modello eliminato");
    },
    onError: (err: Error) => toast.error(err.message || "Errore eliminazione"),
  });

  const setDefault = useMutation({
    mutationFn: async (id: string) => {
      // Non atomico ma accettabile: target attivato per ultimo
      const { error: clearErr } = await supabase
        .from("onboarding_templates" as never)
        .update({ is_default: false } as never)
        .neq("id", id as never);
      if (clearErr) throw clearErr;
      const { error: setErr } = await supabase
        .from("onboarding_templates" as never)
        .update({ is_default: true } as never)
        .eq("id", id as never);
      if (setErr) throw setErr;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.onboardingTemplates });
      // anche le stats (assegnati/completati): prima restavano stantie dopo
      // create/update/delete/set-default del template
      queryClient.invalidateQueries({ queryKey: ["admin-onboarding-template-stats"] });
      toast.success("Modello predefinito aggiornato");
    },
    onError: (err: Error) => toast.error(err.message || "Errore"),
  });

  const addStep = useMutation({
    mutationFn: async (payload: Omit<Step, "id" | "template_id">) => {
      if (!selectedTemplateId) throw new Error("Nessun modello selezionato");
      const { error } = await supabase
        .from("onboarding_steps" as never)
        .insert({
          template_id: selectedTemplateId,
          title: payload.title,
          description: payload.description,
          sort_order: payload.sort_order,
          is_required: payload.is_required,
          auto_check_key: payload.auto_check_key,
        } as never);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.onboardingSteps(selectedTemplateId) });
      toast.success("Passo aggiunto");
    },
    onError: (err: Error) => toast.error(err.message || "Passo non aggiunto"),
  });

  const updateStep = useMutation({
    mutationFn: async (payload: { id: string; title: string; description: string | null; is_required: boolean; auto_check_key: string | null }) => {
      const { error } = await supabase
        .from("onboarding_steps" as never)
        .update({
          title: payload.title,
          description: payload.description,
          is_required: payload.is_required,
          auto_check_key: payload.auto_check_key,
        } as never)
        .eq("id", payload.id as never);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.onboardingSteps(selectedTemplateId) });
      setEditStep(null);
      toast.success("Passo aggiornato");
    },
    onError: (err: Error) => toast.error(err.message || "Errore aggiornamento"),
  });

  const deleteStep = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from("onboarding_steps" as never)
        .delete()
        .eq("id", id as never);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.onboardingSteps(selectedTemplateId) });
      setDeleteStepTarget(null);
      toast.success("Passo eliminato");
    },
    onError: (err: Error) => toast.error(err.message || "Errore eliminazione"),
  });

  // Reorder steps (atomic via Promise.all di UPDATE individuali)
  const reorderSteps = useMutation({
    mutationFn: async (orderedIds: string[]) => {
      const updates = orderedIds.map((id, index) =>
        supabase
          .from("onboarding_steps" as never)
          .update({ sort_order: index } as never)
          .eq("id", id as never)
      );
      const results = await Promise.all(updates);
      const firstErr = results.find((r) => r.error);
      if (firstErr?.error) throw firstErr.error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.onboardingSteps(selectedTemplateId) });
    },
    onError: (err: Error) => toast.error(err.message || "Errore riordino"),
  });

  // ─── Handlers ───────────────────────────────────────────

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = steps.findIndex(s => s.id === active.id);
    const newIndex = steps.findIndex(s => s.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;

    const reordered = arrayMove(steps, oldIndex, newIndex);
    // Optimistic update
    queryClient.setQueryData(
      queryKeys.admin.onboardingSteps(selectedTemplateId),
      reordered.map((s, i) => ({ ...s, sort_order: i })),
    );
    reorderSteps.mutate(reordered.map(s => s.id));
  };

  // ─── Render ─────────────────────────────────────────────

  return (
    <>
      <ComandiPagina nuovo={{ etichetta: "Nuovo modello", breve: "Nuovo", onClick: () => setShowNewTemplate(true) }} />
      <AccantoPagina>
        <VisteElenco<string> label="Sezioni avvio clienti" valore={showProgress ? "avanzamento" : "modelli"} onCambia={(id) => setShowProgress(id === "avanzamento")}
          viste={[{ id: "avanzamento", nome: "Aziende" }, { id: "modelli", nome: "Modelli" }]} />
      </AccantoPagina>

      <NumeriPagina titolo="Avvio" inAttesa={loadingTemplates} numeri={[
        { nome: "Modelli", valore: globalStats.totalTemplates, spiega: globalStats.defaultSet ? "1 modello predefinito" : "Nessun modello predefinito", tono: !globalStats.defaultSet && globalStats.totalTemplates > 0 ? "attenzione" : "neutro" },
        { nome: "Aziende in percorso", valore: globalStats.totalAssignments, spiega: "Aziende con un percorso di avvio" },
        { nome: "Percorsi completati", valore: globalStats.totalCompleted },
        { nome: "Completamento", valore: globalStats.completionRate !== null ? `${globalStats.completionRate}%` : "—", spiega: globalStats.totalAssignments > 0 ? `${globalStats.totalCompleted} su ${globalStats.totalAssignments}` : "Nessun percorso assegnato" },
      ]} />

      {showProgress && progress.isSuccess && (
        <section className="space-y-2" aria-label="Prove in corso">
          <NumeriPagina titolo="Prove in corso" numeri={[
            { nome: "Percorsi in prova", valore: prove.totale, spiega: "Solo aziende in prova con un modello assegnato" },
            { nome: "Requisiti raggiunti", valore: prove.requisiti, spiega: "Tutti i passi obbligatori completati" },
            { nome: "Fermi da 7 giorni", valore: prove.ferme, tono: prove.ferme ? "attenzione" : "neutro" },
            { nome: "Primo passo", valore: prove.mediana === null ? "—" : prove.mediana.toLocaleString("it-IT", { maximumFractionDigits: 1 }) + " h",
              spiega: "Tempo mediano dall’avvio su " + prove.campione + " percorsi con orari validi" },
          ]} />
          {prove.ferme > 0 && <details className="text-sm">
            <summary className="cursor-pointer">Prove ferme da ricontattare · prima quelle senza orario del primo passo</summary>
            <ul className="space-y-2 py-2">{(progress.data ?? []).filter(r => r.prova && r.stalled)
              .sort((a,b) => Number(a.primoPassoOre !== null) - Number(b.primoPassoOre !== null) || b.remaining - a.remaining)
              .slice(0,5).map(r => <li key={r.company_id}>
                <Link className="underline" to={`/admin/aziende/${r.company_id}?tab=onboarding`}>{r.name}</Link>
                {" · "}{r.primoPassoOre === null ? "Primo passo senza orario valido" : "Avvio interrotto"} · {r.mancanti[0] ?? "Verifica percorso"}
                <PianificaRichiamo azienda={r.company_id} nome={r.name} motivo={r.pending && `Avvio da completare: ${r.pending}`} />
              </li>)}</ul>
          </details>}
          {prove.ostacoli.length > 0 && <p className="text-sm">Passi mancanti più frequenti nelle prove ferme · {prove.ostacoli.map(o => o.titolo + " (" + o.numero + ")").join(" · ")}</p>}
          <Button size="sm" variant="outline" aria-pressed={soloProve} onClick={() => setSoloProve(v => !v)}>
            {soloProve ? "Mostra anche le aziende attive" : "Mostra solo le prove"}
          </Button>
        </section>
      )}
      {showProgress ? (
        <Riquadro pieno titolo="Avanzamento aziende"
          nota={progress.data ? `${progress.data.length} aziende attive e in prova, demo escluse · ${progress.data.filter(r => r.ready).length} con requisiti completati da chiudere · ${progress.data.filter(r => r.stalled).length} ferme da almeno 7 giorni` : "Aziende attive e in prova, demo escluse"}>
          {progress.isError ? (
            <Avviso critico className="m-3" azioni={<Button variant="outline" size="sm" onClick={() => void progress.refetch()}>Riprova</Button>}>Dati incompleti.</Avviso>
          ) : !progress.data ? <Skeleton className="m-3 h-24" /> : !visibili.length ? (
            <StatoVuoto icona={ListChecks} titolo={soloProve ? "Nessuna prova con percorso assegnato" : "Nessuna azienda con un percorso di avvio"} />
          ) : (
            <ElencoTabella nome="Avanzamento aziende" righe={visibili} chiave={(r) => r.company_id} comandi={(r) => <PianificaRichiamo azienda={r.company_id} nome={r.name} motivo={r.pending && `Avvio da completare: ${r.pending}`} />} colonne={[
              { titolo: "Azienda", cella: (r) => <Link to={`/admin/aziende/${r.company_id}?tab=onboarding`} className="hover:underline">{r.name}{r.prova ? " · Prova" : ""}</Link>, classe: "max-w-64 truncate", suggerimento: (r) => r.name },
              ...(templates.length > 1 ? [{ titolo: "Modello", cella: (r: NonNullable<typeof progress.data>[number]) => templates.find(t => t.id === r.template_id)?.name ?? "—", classe: "max-w-56 truncate" }] : []),
              { titolo: "Iniziato", numero: true, cella: (r) => r.started_at ? formatDistanceToNow(new Date(r.started_at), { addSuffix: true, locale: it }) : "—" },
              { titolo: "Obbligatori", numero: true, cella: (r) => r.total ? (r.total - r.remaining) + "/" + r.total : "—" },
              { titolo: "Stato", telefono: "destra", cella: (r) => <Stato tono={r.stalled ? "attenzione" : r.ready ? "buono" : "neutro"}>{r.label}</Stato> },
              { titolo: "Da completare", telefono: "intera", cella: (r) => <TestoLungo testo={r.pending} className="text-xs text-muted-foreground md:max-w-40 xl:max-w-64 2xl:max-w-2xl" /> },
            ]} />
          )}
        </Riquadro>
      ) : (
        <>
          {templatesError && (
            <Avviso critico azioni={<Button variant="outline" size="sm" onClick={() => void refetchTemplates()}>Riprova</Button>}>Impossibile caricare i modelli.</Avviso>
          )}
          {loadingTemplates && <Skeleton className="h-40 rounded-lg" />}
          {!loadingTemplates && !templatesError && templates.length === 0 && (
            <Card>
              <StatoVuoto icona={ListChecks} titolo="Nessun modello di avvio" testo="I modelli guidano le nuove aziende nei passi iniziali: caricare il logo, importare i clienti, creare il primo ordine."
                azione={<Button size="sm" variant="outline" onClick={() => setShowNewTemplate(true)}>Crea il primo modello</Button>} />
            </Card>
          )}
          {templates.length > 0 && (
            <>
              <BarraElenco label="Filtra i modelli">
                <CampoRicerca etichetta="Cerca modello" placeholder="Cerca modello…" valore={search} onCambia={setSearch} />
              </BarraElenco>
              <Card className="overflow-hidden">
                {filteredTemplates.length === 0 ? (
                  <StatoVuoto icona={ListChecks} titolo={`Nessun modello corrisponde a «${search}».`} azione={<Button variant="outline" size="sm" onClick={() => setSearch("")}>Azzera ricerca</Button>} />
                ) : (
                  <ElencoTabella nome="Modelli di avvio" righe={filteredTemplates} chiave={(t) => t.id} scelta={selectedTemplateId} onRiga={(t) => setSelectedTemplateId(t.id)}
                    colonne={[
                      { titolo: "Modello", cella: (t) => <button type="button" className="max-w-full truncate text-left hover:underline" aria-pressed={selectedTemplateId === t.id} onClick={() => setSelectedTemplateId(t.id)}>{t.name}</button>, classe: "max-w-72 truncate" },
                      { titolo: "Descrizione", telefono: "intera", cella: (t) => <TestoLungo testo={t.description} className="text-xs text-muted-foreground md:max-w-48 xl:max-w-xl" /> },
                      { titolo: "Aziende", numero: true, cella: (t) => statsById.get(t.id)?.assigned ?? "—" },
                      { titolo: "Percorsi chiusi", numero: true, cella: (t) => statsById.get(t.id)?.completed ?? "—" },
                      { titolo: "Predefinito", telefono: "destra", cella: (t) => t.is_default
                        ? <Stato tono="buono">Predefinito</Stato>
                        : <Button variant="ghost" size="sm" className="-ml-2 h-7 px-2 text-xs" disabled={setDefault.isPending} onClick={() => setDefault.mutate(t.id)}>Rendi predefinito</Button> },
                    ]}
                    comandi={(t) => <>
                      <Button variant="ghost" size="icon" className="h-7 w-7" title="Anteprima" aria-label={`Anteprima di ${t.name}`} onClick={() => setPreviewTemplate(t)}><Eye /></Button>
                      <Button variant="ghost" size="icon" className="h-7 w-7" title="Duplica" aria-label={`Duplica ${t.name}`} onClick={() => setDuplicateSource(t)}><Copy /></Button>
                      <Button variant="ghost" size="icon" className="h-7 w-7" title="Modifica" aria-label={`Modifica ${t.name}`} onClick={() => setEditTemplate(t)}><Pencil /></Button>
                      <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:text-destructive" title="Elimina" aria-label={`Elimina ${t.name}`} onClick={() => setDeleteTemplateTarget(t)}><Trash2 /></Button>
                    </>} />
                )}
              </Card>
              {selectedTemplate ? (
                <StepsEditor
                  template={selectedTemplate}
                  steps={steps}
                  loading={loadingSteps}
                  completionsByStep={completionsByStep}
                  sensorsSetup={dndSensors}
                  onClose={() => setSelectedTemplateId(null)}
                  onDragEnd={handleDragEnd}
                  onAddStep={(payload) => addStep.mutate(payload)}
                  addingStep={addStep.isPending}
                  onEditStep={(s) => setEditStep(s)}
                  onDeleteStep={(s) => setDeleteStepTarget(s)}
                  onToggleRequired={(s, val) =>
                    updateStep.mutate({
                      id: s.id,
                      title: s.title,
                      description: s.description,
                      is_required: val,
                      auto_check_key: s.auto_check_key,
                    })
                  }
                />
              ) : <p className="text-xs text-muted-foreground">Tocca un modello per vederne e cambiarne i passi.</p>}
            </>
          )}
        </>
      )}

      {showNewTemplate && (
        <NewTemplateDialog
          open={showNewTemplate}
          onOpenChange={setShowNewTemplate}
          onCreate={(payload) => createTemplate.mutate(payload)}
          creating={createTemplate.isPending}
        />
      )}

      {duplicateSource && (
        <DuplicateTemplateDialog
          key={duplicateSource.id}
          source={duplicateSource}
          open={!!duplicateSource}
          onOpenChange={(open) => !open && setDuplicateSource(null)}
          onDuplicate={(name) =>
            createTemplate.mutate({
              name,
              description: duplicateSource.description
                ? `${duplicateSource.description} (copia)`
                : "Copia di " + duplicateSource.name,
              cloneFromId: duplicateSource.id,
            })
          }
          creating={createTemplate.isPending}
        />
      )}

      {editTemplate && (
        <EditTemplateDialog
          key={editTemplate.id}
          template={editTemplate}
          open={!!editTemplate}
          onOpenChange={(open) => !open && setEditTemplate(null)}
          onSave={(payload) => updateTemplate.mutate(payload)}
          saving={updateTemplate.isPending}
        />
      )}

      {editStep && (
        <EditStepDialog
          key={editStep.id}
          step={editStep}
          open={!!editStep}
          onOpenChange={(open) => !open && setEditStep(null)}
          onSave={(payload) => updateStep.mutate(payload)}
          saving={updateStep.isPending}
        />
      )}

      {previewTemplate && (
        <PreviewDialog
          template={previewTemplate}
          templateId={previewTemplate.id}
          open={!!previewTemplate}
          onOpenChange={(open) => !open && setPreviewTemplate(null)}
        />
      )}

      {/* Confirm delete template */}
      <AlertDialog
        open={!!deleteTemplateTarget}
        onOpenChange={(open) => !open && setDeleteTemplateTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminare "{deleteTemplateTarget?.name}"?</AlertDialogTitle>
            <AlertDialogDescription>
              Il modello e tutti i suoi passi vengono eliminati per sempre.
              {deleteTemplateTarget && statsById.get(deleteTemplateTarget.id)?.assigned ? (
                <> <strong>{statsById.get(deleteTemplateTarget.id)?.assigned}</strong> aziende lo stanno seguendo.</>
              ) : null}
                          </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => deleteTemplateTarget && deleteTemplate.mutate(deleteTemplateTarget.id)}
            >
              Elimina modello
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Confirm delete step */}
      <AlertDialog
        open={!!deleteStepTarget}
        onOpenChange={(open) => !open && setDeleteStepTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminare il passo «{deleteStepTarget?.title}»?</AlertDialogTitle>
            <AlertDialogDescription>
              Le aziende che seguono questo modello non lo vedranno più.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => deleteStepTarget && deleteStep.mutate(deleteStepTarget.id)}
            >
              Elimina passo
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

// ============================================================================
// Subcomponenti
// ============================================================================

// --- Steps editor ------------------------------------------------------------

function StepsEditor({
  template, steps, loading, completionsByStep,
  sensorsSetup, onClose, onDragEnd, onAddStep, addingStep,
  onEditStep, onDeleteStep, onToggleRequired,
}: {
  template: Template;
  steps: Step[];
  loading: boolean;
  completionsByStep: Map<string, number>;
  sensorsSetup: ReturnType<typeof useSensors>;
  onClose: () => void;
  onDragEnd: (e: DragEndEvent) => void;
  onAddStep: (p: Omit<Step, "id" | "template_id">) => void;
  addingStep: boolean;
  onEditStep: (s: Step) => void;
  onDeleteStep: (s: Step) => void;
  onToggleRequired: (s: Step, val: boolean) => void;
}) {
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newAutoKey, setNewAutoKey] = useState<string>("__none__");
  const [newRequired, setNewRequired] = useState(false);

  const canAdd = newTitle.trim().length > 0 && !addingStep;

  function handleAdd() {
    if (!canAdd) return;
    onAddStep({
      title: newTitle.trim(),
      description: newDesc.trim() || null,
      sort_order: steps.length,
      is_required: newRequired,
      auto_check_key: newAutoKey && newAutoKey !== "__none__" ? newAutoKey : null,
    });
    setNewTitle("");
    setNewDesc("");
    setNewAutoKey("__none__");
    setNewRequired(false);
  }

  return (
    <Riquadro pieno titolo={<>Passi di «{template.name}»</>} nota={`${steps.length} passi · ${steps.filter(s => s.is_required).length} obbligatori · trascina per cambiare l’ordine`}
      azioni={<Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Chiudi i passi" title="Chiudi" onClick={onClose}><X /></Button>}>
      {loading ? <Skeleton className="m-3 h-24" /> : steps.length === 0 ? (
        <p className="px-4 py-6 text-center text-sm text-muted-foreground">Nessun passo. Aggiungine uno qui sotto.</p>
      ) : (
        <DndContext sensors={sensorsSetup} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
          <SortableContext items={steps.map(s => s.id)} strategy={verticalListSortingStrategy}>
            <div aria-hidden="true" className={cn(RIGA_PASSO, "hidden py-2 text-xs font-medium text-muted-foreground md:grid")}>
              <span /><span>N.</span><span>Passo</span><span>Come si completa</span><span className="text-right">Completato da</span><span>Obbligatorio</span><span />
            </div>
            <ol aria-label="Passi del modello" className="divide-y border-t">
              {steps.map((step, i) => (
                <SortableStepRow
                  key={step.id}
                  step={step}
                  index={i}
                  completions={completionsByStep.get(step.id) ?? 0}
                  onEdit={() => onEditStep(step)}
                  onDelete={() => onDeleteStep(step)}
                  onToggleRequired={(val) => onToggleRequired(step, val)}
                />
              ))}
            </ol>
          </SortableContext>
        </DndContext>
      )}

      <form className="flex flex-wrap items-end gap-3 border-t bg-muted/20 p-3 sm:px-4" onSubmit={(e) => { e.preventDefault(); handleAdd(); }}>
        <div className="min-w-0 flex-[2_1_14rem]">
          <Label htmlFor="nuovo-passo-titolo" className="text-xs">Nuovo passo *</Label>
          <Input id="nuovo-passo-titolo" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="Es. Importa i tuoi clienti" className="h-8 text-xs" />
        </div>
        <div className="min-w-0 flex-[2_1_14rem]">
          <Label htmlFor="nuovo-passo-descrizione" className="text-xs">Descrizione</Label>
          <Input id="nuovo-passo-descrizione" value={newDesc} onChange={(e) => setNewDesc(e.target.value)} placeholder="Facoltativa: cosa deve fare l’utente" className="h-8 text-xs" />
        </div>
        <div className="min-w-0 flex-[1_1_13rem]">
          <Label htmlFor="nuovo-passo-verifica" className="text-xs">Come si completa</Label>
          <Select value={newAutoKey} onValueChange={setNewAutoKey}>
            <SelectTrigger id="nuovo-passo-verifica" className="h-8 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="__none__">Lo segna l’utente</SelectItem>
              {AUTO_CHECK_KEYS.map(k => <SelectItem key={k.value} value={k.value} title={k.hint}>{k.label}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="flex h-8 items-center gap-2" title="Blocca chi non lo completa">
          <Switch id="new-step-required" checked={newRequired} onCheckedChange={setNewRequired} />
          <Label htmlFor="new-step-required" className="cursor-pointer text-xs">Obbligatorio</Label>
        </div>
        <Button type="submit" variant="outline" size="sm" className="h-8" disabled={!canAdd}>
          {addingStep && <Loader2 className="animate-spin" />}Aggiungi
        </Button>
      </form>
    </Riquadro>
  );
}

/** Le stesse colonne per l'intestazione e per ogni passo; da telefono il passo va su due righe. */
const RIGA_PASSO = "items-center gap-x-3 px-3 sm:px-4 md:grid-cols-[1rem_1.25rem_minmax(0,1fr)_minmax(0,13rem)_6.5rem_5.5rem_3.75rem]";

function SortableStepRow({
  step, index, completions,
  onEdit, onDelete, onToggleRequired,
}: {
  step: Step;
  index: number;
  completions: number;
  onEdit: () => void;
  onDelete: () => void;
  onToggleRequired: (val: boolean) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: step.id });
  const autoKeyMeta = AUTO_CHECK_KEYS.find(k => k.value === canonicalAutoKey(step.auto_check_key));

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(RIGA_PASSO, "relative flex flex-wrap gap-y-1 bg-card py-2 text-xs md:grid", isDragging && "z-10 opacity-60 shadow-lg")}
    >
      <button
        type="button"
        className="shrink-0 cursor-grab touch-none text-muted-foreground hover:text-foreground active:cursor-grabbing"
        aria-label={`Trascina per riordinare: ${step.title}`}
        {...attributes}
        {...listeners}
      >
        <GripVertical className="h-4 w-4" />
      </button>
      <span className="tabular-nums text-muted-foreground">{index + 1}</span>
      <p className="min-w-0 flex-1 text-sm md:truncate" title={step.description ?? undefined}>
        <span className="font-medium">{step.title}</span>
        {step.description && <span className="ml-2 text-xs text-muted-foreground max-md:ml-0 max-md:block">{step.description}</span>}
      </p>
      <span aria-hidden="true" className="basis-full md:hidden" />
      <span className="min-w-0 truncate max-md:ml-14 max-md:flex-1" title={autoKeyMeta?.hint}>{autoKeyMeta ? autoKeyMeta.label : <span className="text-muted-foreground">Lo segna l’utente</span>}</span>
      <span className={cn("tabular-nums md:text-right", !completions && "max-md:hidden")}>{completions || "—"}<span className="md:hidden"> completati</span></span>
      <span className="flex items-center gap-1.5">
        <Switch checked={step.is_required} onCheckedChange={onToggleRequired} className="scale-75" aria-label={`Obbligatorio: ${step.title}`} />
        <span className="text-muted-foreground md:hidden">{step.is_required ? "obbligatorio" : "facoltativo"}</span>
      </span>
      <span className="flex justify-end">
        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={onEdit} title="Modifica" aria-label={`Modifica ${step.title}`}><Pencil /></Button>
        <Button variant="ghost" size="icon" className="h-7 w-7 text-destructive hover:text-destructive" onClick={onDelete} title="Elimina" aria-label={`Elimina ${step.title}`}><Trash2 /></Button>
      </span>
    </li>
  );
}

// --- Dialogs -----------------------------------------------------------------

// ─── Library di template prebuilt per quick-start ─────────────────────────

type LibraryTemplate = {
  id: string;
  name: string;
  description: string;
  sector: string;
  steps: Array<Omit<Step, "id" | "template_id" | "sort_order">>;
};

const TEMPLATE_LIBRARY: LibraryTemplate[] = [
  {
    id: "serramenti_standard",
    name: "Onboarding Serramenti",
    description: "5 step per aziende di serramenti: setup, catalogo, primo cliente, preventivo, ordine",
    sector: "Serramenti",
    steps: [
      { title: "Carica il logo aziendale", description: "Personalizza l'aspetto del gestionale con il tuo brand.", is_required: false, auto_check_key: "has_logo" },
      { title: "Importa il listino dei fornitori", description: "Importa articoli serramenti da Excel o PDF per usarli nei preventivi.", is_required: true, auto_check_key: null },
      { title: "Aggiungi il primo cliente", description: "Manualmente o importando da Excel.", is_required: true, auto_check_key: "has_customers" },
      { title: "Crea il primo preventivo", description: "Usa il builder preventivi con il tuo catalogo.", is_required: false, auto_check_key: "has_quote" },
      { title: "Genera il primo ordine", description: "Converti il preventivo in ordine di produzione.", is_required: true, auto_check_key: "has_orders" },
    ],
  },
  {
    id: "fotovoltaico_completo",
    name: "Onboarding Fotovoltaico",
    description: "6 step completi per installatori fotovoltaici: GSE, sopralluogo, progettazione, ordine materiale, installazione",
    sector: "Fotovoltaico",
    steps: [
      { title: "Carica il logo aziendale", description: "Brand personalizzato sui documenti.", is_required: false, auto_check_key: "has_logo" },
      { title: "Configura la tua prima sede operativa", description: "Per geolocalizzare gli interventi.", is_required: true, auto_check_key: null },
      { title: "Aggiungi i primi dipendenti / tecnici", description: "Staff che gestirà cantieri e sopralluoghi.", is_required: true, auto_check_key: "has_staff" },
      { title: "Aggiungi il primo cliente", description: "Cliente finale per il quale attivare il progetto.", is_required: true, auto_check_key: "has_customers" },
      { title: "Crea il primo ordine fotovoltaico", description: "Moduli, inverter, accumulo, progettazione.", is_required: true, auto_check_key: "has_orders" },
      { title: "Attiva un fornitore principale", description: "Per tracciare acquisti e ODA.", is_required: false, auto_check_key: "has_supplier" },
    ],
  },
  {
    id: "bagni_ristrutturazioni",
    name: "Onboarding Bagni/Ristrutturazioni",
    description: "5 step per aziende di ristrutturazioni: setup, clienti, preventivo, ordine, fatturazione",
    sector: "Ristrutturazioni",
    steps: [
      { title: "Imposta la tua azienda (P.IVA, PEC, SDI)", description: "Per emettere fatture elettroniche.", is_required: true, auto_check_key: null },
      { title: "Importa il tuo elenco clienti", description: "Con nome, email, telefono e indirizzo.", is_required: true, auto_check_key: "has_customers" },
      { title: "Configura il metodo di pagamento", description: "Stripe o bonifico per ricevere pagamenti.", is_required: true, auto_check_key: "has_payment_method" },
      { title: "Crea il primo preventivo completo", description: "Con misurazioni, materiali e manodopera.", is_required: false, auto_check_key: "has_quote" },
      { title: "Emetti la prima fattura", description: "A fine lavori o per acconto.", is_required: false, auto_check_key: "has_invoice" },
    ],
  },
  {
    id: "generico_base",
    name: "Onboarding Generico (Base)",
    description: "4 step minimi universali per qualsiasi tipo di azienda",
    sector: "Generico",
    steps: [
      { title: "Carica il logo", description: "Personalizza il gestionale.", is_required: false, auto_check_key: "has_logo" },
      { title: "Aggiungi almeno un cliente", description: "Manualmente o via import.", is_required: true, auto_check_key: "has_customers" },
      { title: "Crea il primo ordine", description: "Anche vuoto, solo per iniziare.", is_required: true, auto_check_key: "has_orders" },
      { title: "Configura il metodo di pagamento", description: "Per incassare online.", is_required: false, auto_check_key: "has_payment_method" },
    ],
  },
  {
    id: "completo_premium",
    name: "Onboarding Completo Premium",
    description: "10 step per aziende che sfruttano tutte le feature (CRM, ordini, fatture, fornitori, calendario)",
    sector: "Premium",
    steps: [
      { title: "Carica il logo aziendale", description: "Brand identity.", is_required: false, auto_check_key: "has_logo" },
      { title: "Configura sede e dati fiscali", description: "P.IVA, PEC, indirizzo.", is_required: true, auto_check_key: null },
      { title: "Aggiungi primo dipendente", description: "Staff con accesso al gestionale.", is_required: false, auto_check_key: "has_staff" },
      { title: "Configura il metodo di pagamento", description: "Per ricevere incassi.", is_required: true, auto_check_key: "has_payment_method" },
      { title: "Importa il listino prodotti/servizi", description: "Da usare nei preventivi.", is_required: true, auto_check_key: null },
      { title: "Aggiungi primo fornitore", description: "Per tracciare acquisti.", is_required: false, auto_check_key: "has_supplier" },
      { title: "Aggiungi i primi 10 clienti", description: "Import Excel o manuale.", is_required: true, auto_check_key: "has_customers" },
      { title: "Crea il primo preventivo", description: "Con listino e cliente.", is_required: true, auto_check_key: "has_quote" },
      { title: "Pianifica il primo appuntamento", description: "Sopralluogo o consegna.", is_required: false, auto_check_key: "has_appointment" },
      { title: "Emetti la prima fattura", description: "A fine cliclo.", is_required: false, auto_check_key: "has_invoice" },
    ],
  },
];

function NewTemplateDialog({
  open, onOpenChange, onCreate, creating,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreate: (p: {
    name: string;
    description: string | null;
    seedSteps?: Array<Omit<Step, "id" | "template_id">>;
  }) => void;
  creating: boolean;
}) {
  const [tab, setTab] = useState<"library" | "custom">("library");
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [selectedLib, setSelectedLib] = useState<LibraryTemplate | null>(null);

  const handleCreateCustom = () => {
    onCreate({ name: name.trim(), description: desc.trim() || null });
  };

  const handleCreateFromLibrary = () => {
    if (!selectedLib) return;
    onCreate({
      name: selectedLib.name,
      description: selectedLib.description,
      seedSteps: selectedLib.steps.map((s) => ({
        ...s,
        sort_order: 0,  // Il parent ignora e usa l'index della map
      })) as Array<Omit<Step, "id" | "template_id">>,
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Nuovo modello di avvio</DialogTitle>
          <DialogDescription>Scegli un modello già pronto per settore o parti da zero.</DialogDescription>
        </DialogHeader>

        <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="library">Modelli pronti ({TEMPLATE_LIBRARY.length})</TabsTrigger>
            <TabsTrigger value="custom">Parti da zero</TabsTrigger>
          </TabsList>

          <TabsContent value="library" className="mt-4 space-y-3">
            <p className="text-xs text-muted-foreground">
              Potrai cambiare ogni passo dopo la creazione.
            </p>
            <div className="grid gap-3 md:grid-cols-2">
              {TEMPLATE_LIBRARY.map((lib) => {
                const isSelected = selectedLib?.id === lib.id;
                return (
                  <button
                    key={lib.id}
                    type="button"
                    onClick={() => setSelectedLib(lib)}
                    className={cn(
                      "rounded-lg border p-3 text-left transition-colors",
                      isSelected ? "border-orange-300 bg-orange-50 dark:bg-orange-950/40" : "hover:border-orange-200 hover:bg-muted/40",
                    )}
                    aria-pressed={isSelected}
                  >
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-sm truncate">{lib.name}</span>
                          <span className="shrink-0 text-xs text-muted-foreground">{lib.sector}</span>
                        </div>
                        <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{lib.description}</p>
                      </div>
                      {isSelected && <CheckCircle2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" />}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {lib.steps.length} passi · {lib.steps.filter(s => s.is_required).length} obbligatori · {lib.steps.filter(s => s.auto_check_key).length} si completano da soli
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Preview step selezionati */}
            {selectedLib && (
              <div className="rounded-lg border bg-muted/30 p-3 space-y-2">
                <p className="text-xs font-semibold">Passi del modello</p>
                <ol className="space-y-1 text-xs text-muted-foreground">
                  {selectedLib.steps.map((s, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <span className="w-4 shrink-0 tabular-nums">{i + 1}.</span>
                      <div className="flex-1">
                        <span className="font-medium text-foreground">{s.title}</span>
                        {s.is_required && (
                          <Stato tono="attenzione" className="ml-2">obbligatorio</Stato>
                        )}
                        {s.auto_check_key && (
                          <Stato tono="spento" className="ml-2">si completa da solo</Stato>
                        )}
                      </div>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </TabsContent>

          <TabsContent value="custom" className="mt-4 space-y-4">
            <p className="text-xs text-muted-foreground">
              Crea un modello vuoto e aggiungi i passi uno per uno.
            </p>
            <div>
              <Label>Nome *</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Es. Onboarding serramenti" />
            </div>
            <div>
              <Label>Descrizione</Label>
              <Textarea
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                placeholder="A chi è rivolto, quanto dura, cosa include…"
                rows={3}
              />
            </div>
          </TabsContent>
        </Tabs>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annulla</Button>
          {tab === "library" ? (
            <Button onClick={handleCreateFromLibrary} disabled={!selectedLib || creating}>
              {creating && <Loader2 className="animate-spin" />}
              {selectedLib ? `Usa "${selectedLib.name}"` : "Seleziona un modello"}
            </Button>
          ) : (
            <Button onClick={handleCreateCustom} disabled={!name.trim() || creating}>
              {creating && <Loader2 className="animate-spin" />}
              Crea modello
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function DuplicateTemplateDialog({
  source, open, onOpenChange, onDuplicate, creating,
}: {
  source: Template;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDuplicate: (name: string) => void;
  creating: boolean;
}) {
  const [name, setName] = useState(`${source.name} (copia)`);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Duplica "{source.name}"</DialogTitle>
          <DialogDescription>
            Verrà creato un nuovo modello con tutti i passi dell'originale.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 pt-2">
          <div>
            <Label>Nome del nuovo modello *</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annulla</Button>
          <Button
            onClick={() => onDuplicate(name.trim())}
            disabled={!name.trim() || creating}
          >
            {creating && <Loader2 className="animate-spin" />}
            Duplica
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditTemplateDialog({
  template, open, onOpenChange, onSave, saving,
}: {
  template: Template;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (p: { id: string; name: string; description: string | null }) => void;
  saving: boolean;
}) {
  const [name, setName] = useState(template.name);
  const [desc, setDesc] = useState(template.description ?? "");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Modifica modello</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 pt-2">
          <div>
            <Label>Nome *</Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <Label>Descrizione</Label>
            <Textarea value={desc} onChange={(e) => setDesc(e.target.value)} rows={3} />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annulla</Button>
          <Button
            onClick={() => onSave({ id: template.id, name: name.trim(), description: desc.trim() || null })}
            disabled={!name.trim() || saving}
          >
            {saving && <Loader2 className="animate-spin" />}
            Salva
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EditStepDialog({
  step, open, onOpenChange, onSave, saving,
}: {
  step: Step;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (p: { id: string; title: string; description: string | null; is_required: boolean; auto_check_key: string | null }) => void;
  saving: boolean;
}) {
  const [title, setTitle] = useState(step.title);
  const [desc, setDesc] = useState(step.description ?? "");
  const [required, setRequired] = useState(step.is_required);
  // normalizza gli alias legacy: prima uno step col template seeded
  // (has_company_profile) o con chiave legacy mostrava il Select vuoto e il
  // salvataggio sostituiva la chiave funzionante con una a caso del catalogo.
  const [autoKey, setAutoKey] = useState<string>(canonicalAutoKey(step.auto_check_key) ?? "__none__");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Modifica passo</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 pt-2">
          <div>
            <Label>Titolo *</Label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div>
            <Label>Descrizione</Label>
            <Textarea value={desc} onChange={(e) => setDesc(e.target.value)} rows={3} />
          </div>
          <div>
            <Label>Come si completa</Label>
            <Select value={autoKey} onValueChange={setAutoKey}>
              <SelectTrigger className="h-9 text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Lo segna l’utente</SelectItem>
                {AUTO_CHECK_KEYS.map(k => (
                  <SelectItem key={k.value} value={k.value}>{k.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center gap-2">
            <Switch id="edit-step-required" checked={required} onCheckedChange={setRequired} />
            <Label htmlFor="edit-step-required" className="cursor-pointer text-sm">Passo obbligatorio</Label>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Annulla</Button>
          <Button
            onClick={() => onSave({
              id: step.id,
              title: title.trim(),
              description: desc.trim() || null,
              is_required: required,
              auto_check_key: autoKey && autoKey !== "__none__" ? autoKey : null,
            })}
            disabled={!title.trim() || saving}
          >
            {saving && <Loader2 className="animate-spin" />}
            Salva
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Preview — mostra come vedrà il template l'utente finale (checklist)
function PreviewDialog({
  template, templateId, open, onOpenChange,
}: {
  template: Template;
  templateId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { data: steps = [], isLoading } = useQuery({
    queryKey: ["admin-onboarding-preview-steps", templateId],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("onboarding_steps" as never)
        .select("id, title, description, is_required, auto_check_key, sort_order")
        .eq("template_id", templateId as never)
        .order("sort_order");
      if (error) throw error;
      return (data || []) as unknown as Step[];
    },
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Anteprima: {template.name}</DialogTitle>
          <DialogDescription>
            Come appare il percorso all'azienda cliente.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {isLoading && <Skeleton className="h-32 rounded-md" />}

          {!isLoading && steps.length === 0 && (
            <p className="py-6 text-center text-sm text-muted-foreground">Questo modello non ha ancora passi.</p>
          )}

          {!isLoading && steps.length > 0 && (
            <div className="rounded-lg border divide-y">
              {steps.map((s, i) => (
                <div key={s.id} className="p-3 flex items-start gap-3">
                  <span className="w-4 shrink-0 text-sm tabular-nums text-muted-foreground">{i + 1}.</span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-medium text-sm">{s.title}</span>
                      {s.is_required && <Stato tono="attenzione">obbligatorio</Stato>}
                    </div>
                    {s.description && (
                      <p className="text-xs text-muted-foreground mt-1">{s.description}</p>
                    )}
                    {s.auto_check_key && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        Si completa da solo: {AUTO_CHECK_KEYS.find(k => k.value === canonicalAutoKey(s.auto_check_key))?.label ?? s.auto_check_key}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {!isLoading && steps.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {steps.length} passi · {steps.filter(s => s.is_required).length} obbligatori · {steps.filter(s => s.auto_check_key).length} si completano da soli
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Chiudi</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
