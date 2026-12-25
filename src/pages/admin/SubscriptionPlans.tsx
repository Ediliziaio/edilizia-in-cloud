import { FreeMetrics } from "@/components/billing/FreeMetrics";
import { Fragment, useEffect, useState, useMemo } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Plus, Edit, Loader2, Package, Users, RefreshCw, AlertCircle, Building2, TrendingUp, ExternalLink, Trash2, MoreHorizontal, Power, ChevronRight } from "lucide-react";
import { formatCurrency } from "@/lib/formatters";
import { ALL_MODULES } from "@/lib/adminConstants";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { AccessDenied } from "@/components/admin/AccessDenied";
import { getCompanyMonthlyRevenue, isRevenueEligibleCompany } from "@/lib/adminRevenue";
import { DeletePlanDialog } from "@/components/admin/plan/DeletePlanDialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";

interface PlanForm {
  name: string;
  slug: string;
  description: string;
  price_monthly: number;
  price_yearly: number;
  max_orders: number;
  trial_days: number;
  max_users: number;
  max_storage_mb: number;
  features: string[];
  is_active: boolean;
  is_full_plan: boolean;
  position: number;
  included_modules: string[];
  stripe_product_id: string;
  stripe_price_monthly_id: string;
  stripe_price_yearly_id: string;
}

const emptyForm: PlanForm = {
  name: "",
  slug: "",
  description: "",
  price_monthly: 0,
  price_yearly: 0,
  max_orders: -1,
  trial_days: 31,
  max_users: -1,
  max_storage_mb: 10240,
  features: [],
  is_active: true,
  // Default false: la sidebar mostra DEMO sui moduli non inclusi.
  // Switch su true SOLO per piani che danno accesso a TUTTI i 7 moduli core
  // (es. starter/pro/enterprise). Per piani parziali (scopri/render/free)
  // tenere false così il cliente vede DEMO sui moduli non inclusi.
  is_full_plan: false,
  position: 0,
  included_modules: ALL_MODULES.map(m => m.key),
  stripe_product_id: "",
  stripe_price_monthly_id: "",
  stripe_price_yearly_id: "",
};

interface PlanUsageStats {
  assignedCompanies: number;
  accessCompanies: number;
  payingCompanies: number;
  complimentaryCompanies: number;
  paidMrr: number;
}

interface DeletePlanTarget {
  id: string;
  name: string;
  slug: string | null;
}

const emptyUsage: PlanUsageStats = {
  assignedCompanies: 0,
  accessCompanies: 0,
  payingCompanies: 0,
  complimentaryCompanies: 0,
  paidMrr: 0,
};

function slugifyPlan(value: string) {
  return value
    .toLowerCase()
    .trim()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function parseNumberInput(value: string, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function validatePlanForm(plan: PlanForm, cleanSlug: string): string[] {
  const errors: string[] = [];
  if (!plan.name.trim()) errors.push("Il nome del piano è obbligatorio.");
  if (!cleanSlug) errors.push("Lo slug del piano è obbligatorio.");
  if (!Number.isFinite(plan.price_monthly) || plan.price_monthly < 0) errors.push("Il prezzo mensile non può essere negativo.");
  if (!Number.isFinite(plan.price_yearly) || plan.price_yearly < 0) errors.push("Il prezzo annuale non può essere negativo.");
  if (!Number.isInteger(plan.max_orders) || plan.max_orders < -1) errors.push("Il limite ordini deve essere -1 oppure un numero positivo.");
  if (!Number.isInteger(plan.max_users) || plan.max_users < -1) errors.push("Il limite utenti deve essere -1 oppure un numero positivo.");
  if (!Number.isInteger(plan.max_storage_mb) || plan.max_storage_mb < 0) errors.push("Lo storage non può essere negativo.");
  if (!Number.isInteger(plan.trial_days) || plan.trial_days < 0 || plan.trial_days > 365) errors.push("Il trial deve essere compreso tra 0 e 365 giorni.");
  if (!Number.isInteger(plan.position) || plan.position < 0) errors.push("La posizione deve essere un numero positivo.");
  // NB: zero moduli inclusi è una configurazione legittima (es. piano
  // "Marketing": solo CRM/feature, tutto il gestionale core nascosto).
  return errors;
}

export default function SubscriptionPlans() {
  const { permissions: saPermissions } = useSuperAdminPermissions();
  const { user } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeletePlanTarget | null>(null);
  // disattivare un piano è una scelta per tutte le sue aziende: si conferma
  const [daDisattivare, setDaDisattivare] = useState<{ id: string; name: string } | null>(null);
  const [form, setForm] = useState<PlanForm>(emptyForm);
  const [featuresText, setFeaturesText] = useState("");
  const [aperti, setAperti] = useState<ReadonlySet<string>>(new Set());
  // v8.6.77 — tri-state per ogni feature flag (disabled / preview / enabled)
  type PlanFeatureAccess = "disabled" | "preview" | "enabled";
  const [featureEdits, setFeatureDefaults] = useState<Record<string, PlanFeatureAccess>>({});

  const { data: plans, isLoading, isError, refetch } = useQuery({
    queryKey: ["subscription-plans"],
    queryFn: async () => {
      // Solo piani GLOBALI (produttore_id null): i piani ad hoc dei produttori si
      // gestiscono dalla scheda del produttore. produttore_id non è nei tipi generati → cast.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data, error } = await (supabase as any)
        .from("subscription_plans")
        .select("*")
        .is("produttore_id", null)
        .order("position", { ascending: true });
      if (error) throw error;
      return data;
    },
    staleTime: 2 * 60 * 1000,
  });

  // v8.6.77 — Lista flag piattaforma per il selettore tri-state nel dialog
  const { data: platformFlags = [] } = useQuery({
    queryKey: ["platform-feature-flags-all"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("platform_feature_flags")
        .select("key, name, description, category, is_beta, supports_preview, sort_order, default_value, plans_included")
        .order("category", { ascending: true })
        .order("sort_order", { ascending: true });
      if (error) throw error;
      return data as Array<{
        key: string;
        name: string;
        description: string | null;
        category: string | null;
        is_beta: boolean | null;
        supports_preview: boolean | null;
        sort_order: number | null;
        default_value: boolean | null;
        plans_included: string[] | null;
      }>;
    },
    staleTime: 10 * 60 * 1000,
  });

  // v8.6.77 — Defaults attuali per il piano in editing
  const { data: existingDefaults = [], isLoading: caricoDefaults } = useQuery({
    queryKey: ["plan-feature-defaults", editingId],
    queryFn: async () => {
      if (!editingId) return [];
      const { data, error } = await supabase
        .from("plan_feature_defaults")
        .select("feature_key, is_enabled, access_level")
        .eq("plan_id", editingId);
      if (error) throw error;
      return data as Array<{ feature_key: string; is_enabled: boolean; access_level: PlanFeatureAccess | null }>;
    },
    enabled: !!editingId && dialogOpen,
  });

  // Lo stato di partenza è quello VERO del piano, con la regola di
  // resolve_company_feature: riga del piano → slug in plans_included →
  // default_value del flag. Prima tutto ciò che non aveva una riga partiva
  // «spento», e salvando (anche solo per cambiare il prezzo) si spegnevano
  // funzioni accese da plans_included a tutte le aziende del piano.
  const slugInModifica = editingId ? (plans as Array<{ id: string; slug: string | null }> | undefined)?.find((p) => p.id === editingId)?.slug ?? null : null;
  // Keep unsaved choices when the server refreshes the plan defaults.
  const statoIniziale = useMemo(() => {
    const map: Record<string, PlanFeatureAccess> = {};
    platformFlags.forEach(f => {
      const dalPiano = !!slugInModifica && (f.plans_included ?? []).includes(slugInModifica);
      map[f.key] = dalPiano || f.default_value ? "enabled" : "disabled";
    });
    existingDefaults.forEach(d => {
      map[d.feature_key] = d.access_level ?? (d.is_enabled ? "enabled" : "disabled");
    });
    return map;
  }, [existingDefaults, platformFlags, slugInModifica]);
  const conRiga = new Set(existingDefaults.map(d => d.feature_key));
  const featureDefaults = { ...statoIniziale, ...featureEdits };

  const { data: companyCounts } = useQuery({
    queryKey: ["admin-plan-usage"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_plan_company_counts");
      if (error) throw error;
      const counts: Record<string, number> = {};
      data?.forEach((row: { subscription_plan_id: string; company_count: number }) => {
        counts[row.subscription_plan_id] = row.company_count;
      });
      return counts;
    },
    staleTime: 5 * 60 * 1000,
  });

  const { data: planRevenue = {} } = useQuery({
    queryKey: ["admin-plan-paid-revenue"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("companies")
        .select("id, status, payment_method, stripe_customer_id, stripe_subscription_status, is_platform_admin_company, subscription_plan_id, subscription_plans:subscription_plan_id(id, name, price_monthly, price_yearly)")
        .eq("is_platform_admin_company", false)
        .not("subscription_plan_id", "is", null)
        .limit(5000);
      if (error) throw error;

      const usage: Record<string, PlanUsageStats> = {};
      for (const row of data ?? []) {
        const planId = row.subscription_plan_id;
        if (!planId) continue;
        usage[planId] = usage[planId] ?? { ...emptyUsage };
        usage[planId].assignedCompanies += 1;
        if (row.status === "active" || row.status === "trial") {
          usage[planId].accessCompanies += 1;
        }
        if (isRevenueEligibleCompany(row)) {
          usage[planId].payingCompanies += 1;
          usage[planId].paidMrr += getCompanyMonthlyRevenue(row);
        } else if (row.status === "active" && getCompanyMonthlyRevenue(row) > 0) {
          usage[planId].complimentaryCompanies += 1;
        }
      }
      return usage;
    },
    staleTime: 5 * 60 * 1000,
  });

  const stats = useMemo(() => {
    if (!plans) return { totalPlans: 0, activePlans: 0, inactivePlans: 0, subscribedCompanies: 0, payingCompanies: 0, paidMrr: 0 };
    const activePlans = plans.filter((p: any) => p.is_active).length;
    const inactivePlans = plans.length - activePlans;
    const counts = companyCounts || {};
    const usageRows = Object.values(planRevenue);
    const subscribedCompanies = usageRows.length > 0
      ? usageRows.reduce((sum, row) => sum + row.accessCompanies, 0)
      : Object.values(counts).reduce((s, n) => s + n, 0);
    const payingCompanies = usageRows.reduce((sum, row) => sum + row.payingCompanies, 0);
    const paidMrr = usageRows.reduce((sum, row) => sum + row.paidMrr, 0);
    return { totalPlans: plans.length, activePlans, inactivePlans, subscribedCompanies, payingCompanies, paidMrr };
  }, [plans, companyCounts, planRevenue]);

  const saveMutation = useMutation({
    mutationFn: async (plan: PlanForm & { id?: string }) => {
      if (!saPermissions.can_manage_plans) throw new Error("Non hai i permessi per gestire i piani");
      const cleanName = plan.name.trim();
      const cleanSlug = slugifyPlan(plan.slug || plan.name);
      const validationErrors = validatePlanForm(plan, cleanSlug);
      if (validationErrors.length > 0) throw new Error(validationErrors.join(" "));

      let duplicateSlugQuery = supabase
        .from("subscription_plans")
        .select("id", { count: "exact", head: true })
        .eq("slug", cleanSlug);
      if (plan.id) duplicateSlugQuery = duplicateSlugQuery.neq("id", plan.id);
      const { count: duplicateCount, error: duplicateError } = await duplicateSlugQuery;
      if (duplicateError) throw duplicateError;
      if ((duplicateCount ?? 0) > 0) {
        throw new Error("Esiste già un piano con questo slug. Usa uno slug univoco.");
      }
      // Shape del record da persistere su subscription_plans.
      // Manteniamo il tipo esplicito per evitare `any` e allinearci alla
      // colonna SQL (features JSONB array, included_modules text[] — entrambi
      // accettano string[] lato supabase-js via cast implicito).
      interface PlanDbRow {
        name: string;
        slug: string;
        description: string | null;
        price_monthly: number;
        price_yearly: number;
        max_orders: number;
        trial_days: number;
        max_users: number;
        max_storage_mb: number;
        features: string[];
        is_active: boolean;
        is_full_plan: boolean;
        position: number;
        included_modules: string[];
        stripe_product_id: string | null;
        stripe_price_monthly_id: string | null;
        stripe_price_yearly_id: string | null;
      }
      const payload: PlanDbRow = {
        name: cleanName,
        slug: cleanSlug,
        description: plan.description.trim() || null,
        price_monthly: plan.price_monthly,
        price_yearly: plan.price_yearly,
        max_orders: plan.max_orders,
        trial_days: plan.trial_days,
        max_users: plan.max_users,
        max_storage_mb: plan.max_storage_mb,
        features: plan.features,
        is_active: plan.is_active,
        is_full_plan: plan.is_full_plan,
        position: plan.position,
        included_modules: plan.included_modules,
        stripe_product_id: plan.stripe_product_id || null,
        stripe_price_monthly_id: plan.stripe_price_monthly_id || null,
        stripe_price_yearly_id: plan.stripe_price_yearly_id || null,
      };

      if (plan.id) {
        // Cast su `never`: il tipo generato di supabase-js per update()
        // è unione discriminata di tutte le tabelle → qui specializziamo al
        // nostro payload senza ricorrere ad `any`.
        const { error } = await supabase
          .from("subscription_plans")
          .update(payload as never)
          .eq("id", plan.id);
        if (error) throw error;
        if (user?.id) {
          await supabase.from("admin_audit_log").insert({
            user_id: user.id,
            action: "subscription_plan_update",
            target_type: "subscription_plan",
            target_id: plan.id,
            details: {
              plan_name: cleanName,
              slug: cleanSlug,
              price_monthly: payload.price_monthly,
              price_yearly: payload.price_yearly,
              max_orders: payload.max_orders,
              max_users: payload.max_users,
              max_storage_mb: payload.max_storage_mb,
              trial_days: payload.trial_days,
              included_modules_count: payload.included_modules.length,
              is_full_plan: payload.is_full_plan,
              source: "admin_plans_list",
            },
          });
        }
      } else {
        const { data: created, error } = await supabase
          .from("subscription_plans")
          .insert(payload as never)
          .select("id")
          .single();
        if (error) throw error;
        if (user?.id && created?.id) {
          await supabase.from("admin_audit_log").insert({
            user_id: user.id,
            action: "subscription_plan_create",
            target_type: "subscription_plan",
            target_id: created.id,
            details: {
              plan_name: cleanName,
              slug: cleanSlug,
              price_monthly: payload.price_monthly,
              price_yearly: payload.price_yearly,
              max_orders: payload.max_orders,
              max_users: payload.max_users,
              max_storage_mb: payload.max_storage_mb,
              trial_days: payload.trial_days,
              included_modules_count: payload.included_modules.length,
              is_full_plan: payload.is_full_plan,
              source: "admin_plans_list",
            },
          });
        }
        // v8.6.77 — Salva feature_defaults per il nuovo piano
        if (created?.id) {
          const planId = created.id as string;
          await syncPlanFeatureDefaults(planId);
        }
      }

      // v8.6.77 — In edit: sync feature_defaults dopo update piano
      if (editingId) {
        await syncPlanFeatureDefaults(editingId);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["subscription-plans"] });
      queryClient.invalidateQueries({ queryKey: ["admin-plan-usage"] });
      queryClient.invalidateQueries({ queryKey: ["admin-plan-paid-revenue"] });
      queryClient.invalidateQueries({ queryKey: ["admin-plan-detail", editingId] });
      setDialogOpen(false);
      toast({ title: editingId ? "Piano aggiornato" : "Piano creato" });
    },
    onError: (error) => {
      toast({ title: "Errore", description: error.message, variant: "destructive" });
    },
  });

  // Scrive in plan_feature_defaults solo le funzioni cambiate nel dialog o che
  // avevano già una riga: le altre restano decise da plans_included e dal
  // valore predefinito del flag (scriverle «congelava» lo stato di oggi).
  // is_enabled lo allinea il trigger DB all'access_level.
  async function syncPlanFeatureDefaults(planId: string) {
    const rows = Object.entries(featureDefaults)
      .filter(([feature_key, access_level]) => conRiga.has(feature_key) || statoIniziale[feature_key] !== access_level)
      .map(([feature_key, access_level]) => ({
        plan_id: planId,
        feature_key,
        access_level,
        is_enabled: access_level === "enabled",
      }));
    if (rows.length === 0) return;
    const { error } = await supabase
      .from("plan_feature_defaults")
      .upsert(rows as never, { onConflict: "plan_id,feature_key" } as never);
    // prima finiva in console e il messaggio diceva «Piano aggiornato»
    if (error) throw new Error(`Piano salvato, ma le funzionalità no: ${error.message}`);
  }

  const toggleActiveMutation = useMutation({
    mutationFn: async ({ id, is_active }: { id: string; is_active: boolean }) => {
      if (!saPermissions.can_manage_plans) throw new Error("Non hai i permessi per gestire i piani");
      const { error } = await supabase.from("subscription_plans").update({ is_active }).eq("id", id);
      if (error) throw error;
      if (user?.id) {
        await supabase.from("admin_audit_log").insert({
          user_id: user.id,
          action: is_active ? "subscription_plan_activate" : "subscription_plan_deactivate",
          target_type: "subscription_plan",
          target_id: id,
          details: { is_active, source: "admin_plans_list" },
        });
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["subscription-plans"] });
      queryClient.invalidateQueries({ queryKey: ["admin-plan-paid-revenue"] });
      queryClient.invalidateQueries({ queryKey: ["admin-plan-detail"] });
      toast({ title: "Stato aggiornato" });
    },
    onError: (error) => {
      toast({ title: "Errore", description: error.message, variant: "destructive" });
    },
  });

  const openCreate = () => {
    setFeatureDefaults({});
    setEditingId(null);
    setForm({ ...emptyForm, position: (plans?.length || 0) + 1 });
    setFeaturesText("");
    setDialogOpen(true);
  };

  const openEdit = (plan: NonNullable<typeof plans>[0]) => {
    setFeatureDefaults({});
    setEditingId(plan.id);
    const features = Array.isArray(plan.features) ? (plan.features as string[]) : [];
    setForm({
      name: plan.name,
      slug: plan.slug,
      description: plan.description || "",
      price_monthly: plan.price_monthly,
      price_yearly: plan.price_yearly,
      max_orders: plan.max_orders,
      trial_days: plan.trial_days ?? 31,
      max_users: plan.max_users,
      max_storage_mb: plan.max_storage_mb,
      features,
      is_active: plan.is_active,
      // is_full_plan può essere mancante in DB pre-migration → default false
      // (sidebar mostra DEMO sui moduli non inclusi; safer default).
      is_full_plan: (plan as { is_full_plan?: boolean }).is_full_plan === true,
      position: plan.position,
      included_modules: Array.isArray(plan.included_modules) ? (plan.included_modules as string[]) : ALL_MODULES.map(m => m.key),
      stripe_product_id: plan.stripe_product_id || "",
      stripe_price_monthly_id: plan.stripe_price_monthly_id || "",
      stripe_price_yearly_id: plan.stripe_price_yearly_id || "",
    });
    setFeaturesText(features.join("\n"));
    setDialogOpen(true);
  };

  // Auto-open edit dialog from ?edit=<id>
  useEffect(() => {
    const editId = searchParams.get("edit");
    if (editId && plans?.length && !dialogOpen) {
      const target = plans.find((p: any) => p.id === editId);
      if (target) {
        const frame = requestAnimationFrame(() => {
          openEdit(target);
          setSearchParams((prev) => {
            const next = new URLSearchParams(prev);
            next.delete("edit");
            return next;
          }, { replace: true });
        });
        return () => cancelAnimationFrame(frame);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plans, searchParams, dialogOpen]);

  const handleNameChange = (name: string) => {
    setForm((prev) => {
      const previousAutoSlug = slugifyPlan(prev.name);
      const shouldRefreshSlug = !editingId && (!prev.slug || prev.slug === previousAutoSlug);
      return {
        ...prev,
        name,
        slug: shouldRefreshSlug ? slugifyPlan(name) : prev.slug,
      };
    });
  };

  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);
  const [pendingSave, setPendingSave] = useState<(PlanForm & { id?: string }) | null>(null);

  const handleSave = () => {
    const cleanSlug = slugifyPlan(form.slug || form.name);
    const validationErrors = validatePlanForm(form, cleanSlug);
    if (validationErrors.length > 0) {
      toast({
        title: "Controlla i dati del piano",
        description: validationErrors[0],
        variant: "destructive",
      });
      return;
    }
    const features = featuresText.split("\n").map((f) => f.trim()).filter(Boolean);
    const payload = { ...form, slug: cleanSlug, features, id: editingId || undefined };

    // If editing an existing plan with active companies, show confirmation
    const usageCount = editingId ? (companyCounts?.[editingId] ?? 0) : 0;
    if (editingId && usageCount > 0) {
      setPendingSave(payload);
      setConfirmSaveOpen(true);
    } else {
      saveMutation.mutate(payload);
    }
  };

  const limite = (val: number) => (val === -1 ? "Illimitati" : val.toLocaleString("it-IT"));
  const spazio = (mb: number) => mb >= 1024 ? `${Math.round(mb / 1024)} GB` : `${mb} MB`;
  const prova = (giorni: number | null) => ((giorni ?? 31) === 0 ? "Per sempre" : `${giorni ?? 31} giorni`);

  if (!saPermissions.can_manage_plans) return <AccessDenied />;

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (isError) return (
    <div role="alert" className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
      <AlertCircle className="h-4 w-4 shrink-0" /><span className="flex-1">Errore nel caricamento dei piani tariffari.</span>
      <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => refetch()}><RefreshCw />Riprova</Button>
    </div>
  );

  // Attivi prima, disattivati dopo sotto un'intestazione propria.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const righe = [...((plans ?? []) as any[])].sort((a, b) => Number(!!b.is_active) - Number(!!a.is_active)).map((plan) => {
    const usage: PlanUsageStats = { ...emptyUsage, assignedCompanies: companyCounts?.[plan.id] ?? 0, ...(planRevenue[plan.id] ?? {}) };
    // Solo i moduli inclusi: elencare anche gli altri li faceva sembrare compresi.
    const moduli = ALL_MODULES.filter((mod) => Array.isArray(plan.included_modules) && plan.included_modules.includes(mod.key));
    const features = Array.isArray(plan.features) ? (plan.features as string[]) : [];
    return { plan, usage, moduli, features };
  });
  const primoDisattivo = righe.find(({ plan }) => !plan.is_active)?.plan.id;
  type Riga = (typeof righe)[number];

  const menu = ({ plan }: Riga) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="h-8 w-8" aria-label={`Azioni sul piano ${plan.name}`}><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => navigate(`/admin/piani/${plan.id}`)}><ExternalLink className="mr-2 h-4 w-4" />Dettaglio</DropdownMenuItem>
        <DropdownMenuItem onClick={() => openEdit(plan)}><Edit className="mr-2 h-4 w-4" />Modifica</DropdownMenuItem>
        <DropdownMenuItem disabled={toggleActiveMutation.isPending} onClick={() => plan.is_active
          ? setDaDisattivare({ id: plan.id, name: plan.name })
          : toggleActiveMutation.mutate({ id: plan.id, is_active: true })}>
          <Power className="mr-2 h-4 w-4" />{plan.is_active ? "Disattiva" : "Attiva"}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setDeleteTarget({ id: plan.id, name: plan.name, slug: plan.slug })}><Trash2 className="mr-2 h-4 w-4" />Elimina</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
  /** Ciò che non sta in una colonna: descrizione, moduli e voci del piano. */
  const dentro = ({ plan, moduli, features }: Riga) => (
    <div className="space-y-1.5 whitespace-normal text-sm">
      <p className="text-muted-foreground">{plan.description || plan.slug}</p>
      <p><b className="font-medium">Moduli:</b> {moduli.length ? moduli.map((m) => m.label).join(", ") : <span className="text-muted-foreground">nessun modulo core — piano solo CRM/Marketing/feature</span>}</p>
      {features.length > 0 && <p><b className="font-medium">Comprende:</b> {features.join(" · ")}</p>}
    </div>
  );
  const tinta = (attivo: boolean) => (attivo ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground");

  return (
    <>
      <ComandiPagina nuovo={{ etichetta: "Nuovo piano", breve: "Piano", onClick: openCreate }} />

      {import.meta.env.VITE_FREE_SIGNUP === "true" && <FreeMetrics />}
      <NumeriPagina titolo="Piani" icona={Package} numeri={[
        { nome: "Attivi", valore: stats.activePlans, dettaglio: `${stats.inactivePlans} disattivi su ${stats.totalPlans}` },
        { nome: "Aziende con accesso", icona: Building2, valore: stats.subscribedCompanies },
        { nome: "Aziende paganti", icona: Users, valore: stats.payingCompanies },
        { nome: "MRR pagante", icona: TrendingUp, valore: formatCurrency(stats.paidMrr) },
      ]} />

      <Card className="overflow-hidden"><CardContent className="p-0">
        {righe.length === 0 ? (
          <StatoVuoto icona={Package} titolo="Nessun piano configurato" testo="Crea il primo piano tariffario per abilitarlo in piattaforma."
            azione={<Button variant="outline" size="sm" onClick={openCreate}><Plus className="mr-1 h-4 w-4" />Nuovo piano</Button>} />
        ) : (
          <>
            <ul className="divide-y md:hidden">
              {righe.map((r) => (
                <li key={r.plan.id} className="space-y-1 px-3 py-2.5">
                  <div className="flex items-center gap-2">
                    <button type="button" className="min-w-0 flex-1 truncate text-left text-sm font-semibold" onClick={() => navigate(`/admin/piani/${r.plan.id}`)}>{r.plan.name}</button>
                    <span className="shrink-0 text-sm font-semibold tabular-nums">{formatCurrency(r.plan.price_monthly)}<span className="font-normal text-muted-foreground">/mese</span></span>
                    {menu(r)}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    <span className={tinta(r.plan.is_active)}>{r.plan.is_active ? "Attivo" : "Disattivo"}</span> · {formatCurrency(r.plan.price_yearly)}/anno · {r.usage.assignedCompanies} assegnate · {r.usage.payingCompanies} paganti
                    {r.usage.complimentaryCompanies > 0 && <> · {r.usage.complimentaryCompanies} accessi non paganti</>} · MRR {formatCurrency(r.usage.paidMrr)}
                  </p>
                  <p className="text-xs text-muted-foreground">Ordini {limite(r.plan.max_orders).toLowerCase()} · utenti {limite(r.plan.max_users).toLowerCase()} · {spazio(r.plan.max_storage_mb)} · prova {prova(r.plan.trial_days).toLowerCase()}</p>
                  <details className="text-xs"><summary className="cursor-pointer py-1 text-muted-foreground">Moduli e contenuto</summary>{dentro(r)}</details>
                </li>
              ))}
            </ul>
            <Table wrapperClassName="hidden md:block" className="[&_td]:px-2 [&_th]:px-2">
              <TableHeader>
                <TableRow className="whitespace-nowrap">
                  <TableHead>Piano</TableHead>
                  <TableHead>Stato</TableHead>
                  <TableHead className="text-right">Al mese</TableHead>
                  <TableHead className="text-right">All'anno</TableHead>
                  <TableHead className="text-right">Assegnate</TableHead>
                  <TableHead className="text-right">Paganti</TableHead>
                  <TableHead className="text-right" title="Accessi attivi che non pagano">Non paganti</TableHead>
                  <TableHead className="text-right">MRR pagante</TableHead>
                  <TableHead className="text-right">Ordini</TableHead>
                  <TableHead className="text-right">Utenti</TableHead>
                  <TableHead className="text-right">Spazio</TableHead>
                  <TableHead>Prova</TableHead>
                  <TableHead className="text-right">Moduli</TableHead>
                  <TableHead><span className="sr-only">Azioni</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {righe.map((r) => {
                  const { plan, usage, moduli } = r;
                  const aperto = aperti.has(plan.id);
                  return (
                    <Fragment key={plan.id}>
                      {plan.id === primoDisattivo && <TableRow className="bg-muted/40 hover:bg-muted/40"><TableCell colSpan={14} className="py-1.5 text-xs font-semibold">Piani disattivati</TableCell></TableRow>}
                      <TableRow className="whitespace-nowrap">
                        <TableCell className="py-1.5">
                          <span className="flex items-center gap-1">
                            <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0" aria-expanded={aperto} aria-label={`Moduli e contenuto del piano ${plan.name}`}
                              onClick={() => setAperti((s) => { const n = new Set(s); if (!n.delete(plan.id)) n.add(plan.id); return n; })}>
                              <ChevronRight className={cn("h-4 w-4 transition-transform", aperto && "rotate-90")} />
                            </Button>
                            <button type="button" className="max-w-48 truncate font-medium hover:underline" title={plan.name} onClick={() => navigate(`/admin/piani/${plan.id}`)}>{plan.name}</button>
                          </span>
                        </TableCell>
                        <TableCell className={tinta(plan.is_active)}>{plan.is_active ? "Attivo" : "Disattivo"}</TableCell>
                        <TableCell className="text-right font-medium tabular-nums">{plan.price_monthly === 0 ? "Gratis" : formatCurrency(plan.price_monthly)}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatCurrency(plan.price_yearly)}</TableCell>
                        <TableCell className="text-right tabular-nums">{usage.assignedCompanies}</TableCell>
                        <TableCell className="text-right tabular-nums">{usage.payingCompanies}</TableCell>
                        <TableCell className={cn("text-right tabular-nums", usage.complimentaryCompanies > 0 && "font-medium text-orange-700 dark:text-orange-300")}>{usage.complimentaryCompanies}</TableCell>
                        <TableCell className="text-right tabular-nums">{formatCurrency(usage.paidMrr)}</TableCell>
                        <TableCell className="text-right tabular-nums">{limite(plan.max_orders)}</TableCell>
                        <TableCell className="text-right tabular-nums">{limite(plan.max_users)}</TableCell>
                        <TableCell className="text-right tabular-nums">{spazio(plan.max_storage_mb)}</TableCell>
                        <TableCell>{prova(plan.trial_days)}</TableCell>
                        <TableCell className="text-right tabular-nums" title={moduli.map((m) => m.label).join(", ") || "Nessun modulo core"}>{moduli.length}</TableCell>
                        <TableCell className="py-1 text-right">{menu(r)}</TableCell>
                      </TableRow>
                      {aperto && <TableRow className="hover:bg-transparent"><TableCell colSpan={14} className="bg-muted/20 pl-12">{dentro(r)}</TableCell></TableRow>}
                    </Fragment>
                  );
                })}
              </TableBody>
            </Table>
          </>
        )}
      </CardContent></Card>

      {/* Dialog Create/Edit */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingId ? "Modifica Piano" : "Nuovo Piano"}</DialogTitle>
            <DialogDescription>Configura i dettagli del piano tariffario</DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Nome *</Label>
                <Input value={form.name} onChange={(e) => handleNameChange(e.target.value)} placeholder="Es. Pro" />
              </div>
              <div className="space-y-2">
                <Label>Slug *</Label>
                <Input value={form.slug} onChange={(e) => setForm({ ...form, slug: slugifyPlan(e.target.value) })} placeholder="Es. pro" />
              </div>
            </div>

            <div className="space-y-2">
              <Label>Descrizione</Label>
              <Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Descrizione del piano" />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Prezzo Mensile (€)</Label>
                <Input type="number" min="0" step="0.01" value={form.price_monthly} onChange={(e) => setForm({ ...form, price_monthly: parseNumberInput(e.target.value, 0) })} />
              </div>
              <div className="space-y-2">
                <Label>Prezzo Annuale (€)</Label>
                <Input type="number" min="0" step="0.01" value={form.price_yearly} onChange={(e) => setForm({ ...form, price_yearly: parseNumberInput(e.target.value, 0) })} />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-2">
                <Label>Max Ordini (-1 = illimitati)</Label>
                <Input type="number" value={form.max_orders} onChange={(e) => setForm({ ...form, max_orders: parseNumberInput(e.target.value, -1) })} />
              </div>
              <div className="space-y-2">
                <Label>Max Utenti (-1 = illimitati)</Label>
                <Input type="number" value={form.max_users} onChange={(e) => setForm({ ...form, max_users: parseNumberInput(e.target.value, -1) })} />
              </div>
              <div className="space-y-2">
                <Label>Max Storage (MB)</Label>
                <Input type="number" value={form.max_storage_mb} onChange={(e) => setForm({ ...form, max_storage_mb: parseNumberInput(e.target.value, 500) })} />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-2">
                <Label>Giorni di Trial</Label>
                <Input type="number" min="0" max="365" value={form.trial_days} onChange={(e) => setForm({ ...form, trial_days: parseNumberInput(e.target.value, 0) })} />
                <p className="text-xs text-muted-foreground">Giorni di prova gratuita per nuove aziende</p>
              </div>
            </div>

            <div className="space-y-2">
              <Label>Features (una per riga)</Label>
              <Textarea value={featuresText} onChange={(e) => setFeaturesText(e.target.value)} placeholder={"Gestione ordini\nSupporto prioritario\nReport avanzati"} rows={4} />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Posizione</Label>
                <Input type="number" min="0" value={form.position} onChange={(e) => setForm({ ...form, position: parseNumberInput(e.target.value, 0) })} />
              </div>
              <div className="flex items-center gap-3 pt-6">
                <Switch checked={form.is_active} onCheckedChange={(checked) => setForm({ ...form, is_active: checked })} />
                <Label>Piano attivo</Label>
              </div>
            </div>

            <div className="rounded-lg border bg-muted/30 p-3">
              <div className="flex items-start gap-3">
                <Switch
                  checked={form.is_full_plan}
                  onCheckedChange={(checked) => setForm({ ...form, is_full_plan: checked })}
                />
                <div className="space-y-1">
                  <Label className="text-sm font-semibold cursor-pointer">
                    Piano completo (full plan)
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Attivo → la sidebar del cliente mostra tutti i moduli core <strong>senza badge DEMO</strong> (consigliato per starter / pro / enterprise).
                    Disattivo → i moduli NON in &quot;Moduli inclusi&quot; sotto appaiono con badge <strong>DEMO</strong> (consigliato per scopri / pacchetti / piani parziali → upselling).
                  </p>
                </div>
              </div>
            </div>

            {/* Moduli inclusi */}
            <div className="space-y-3 pt-2 border-t">
              <Label className="text-base font-semibold">Moduli inclusi nel piano</Label>
              <div className="grid gap-3 sm:grid-cols-2">
                {ALL_MODULES.map((mod) => (
                  <div key={mod.key} className="flex items-center justify-between rounded-lg border p-3">
                    <div className="flex items-center gap-2">
                      <mod.icon className="h-4 w-4 text-muted-foreground" />
                      <span className="text-sm font-medium">{mod.label}</span>
                    </div>
                    <Switch
                      checked={form.included_modules.includes(mod.key)}
                      onCheckedChange={(checked) => {
                        setForm({
                          ...form,
                          included_modules: checked
                            ? [...form.included_modules, mod.key]
                            : form.included_modules.filter((k) => k !== mod.key),
                        });
                      }}
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* v8.6.77 — Feature flags granulari con tri-state.
                Per ogni feature: Off (disabled) | Demo (preview UI bloccata) | On (enabled).
                Una company sottoscrivendo questo piano eredita questi defaults
                (sovrascrivibili poi da override per singola company). */}
            <div className="space-y-3 pt-2 border-t">
              <div>
                <Label className="text-base font-semibold">Funzioni del piano (tri-state)</Label>
                <p className="text-xs text-muted-foreground mt-1">
                  Per ogni funzione: <strong>Off</strong> nascosta · <strong>Demo</strong> UI demo
                  con click bloccato · <strong>On</strong> uso pieno.
                </p>
              </div>
              {platformFlags.length === 0 ? (
                <p className="text-xs text-muted-foreground">Nessun flag piattaforma configurato.</p>
              ) : (
                <div className="space-y-2 max-h-96 overflow-y-auto rounded-lg border p-2">
                  {(() => {
                    // Raggruppa per categoria per leggibilità
                    const byCategory: Record<string, typeof platformFlags> = {};
                    platformFlags.forEach(f => {
                      const cat = f.category || "Altro";
                      if (!byCategory[cat]) byCategory[cat] = [];
                      byCategory[cat].push(f);
                    });
                    return Object.entries(byCategory).map(([cat, flags]) => (
                      <div key={cat} className="space-y-1">
                        <p className="text-xs font-semibold px-2 pt-2">
                          {cat}
                        </p>
                        {flags.map((flag) => {
                          const current = featureDefaults[flag.key] ?? "disabled";
                          const supportsPreview = flag.supports_preview ?? true;
                          return (
                            <div key={flag.key} className="flex items-center justify-between gap-3 rounded-md px-2 py-1.5 hover:bg-muted/50">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2">
                                  <span className="text-sm font-medium truncate">{flag.name}</span>
                                  {flag.is_beta && <Badge variant="outline" className="text-[9px] h-4 px-1 text-orange-600 border-orange-300">BETA</Badge>}
                                </div>
                                {flag.description && <p className="text-xs text-muted-foreground truncate">{flag.description}</p>}
                              </div>
                              <div className="inline-flex rounded-md border bg-background p-0.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => setFeatureDefaults(prev => ({ ...prev, [flag.key]: "disabled" }))}
                                  className={`px-2 py-0.5 text-[11px] rounded-sm transition-colors ${
                                    current === "disabled" ? "bg-slate-200 text-slate-900 font-medium" : "text-muted-foreground hover:text-foreground"
                                  }`}
                                >Off</button>
                                <button
                                  type="button"
                                  disabled={!supportsPreview}
                                  title={!supportsPreview ? "Questa funzione consuma API a pagamento — niente demo gratis" : "Modalità demo: UI visibile ma azioni bloccate"}
                                  onClick={() => setFeatureDefaults(prev => ({ ...prev, [flag.key]: "preview" }))}
                                  className={`px-2 py-0.5 text-[11px] rounded-sm transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                                    current === "preview" ? "bg-orange-100 font-medium text-orange-800" : "text-muted-foreground hover:text-foreground"
                                  }`}
                                >Demo</button>
                                <button
                                  type="button"
                                  onClick={() => setFeatureDefaults(prev => ({ ...prev, [flag.key]: "enabled" }))}
                                  className={`px-2 py-0.5 text-[11px] rounded-sm transition-colors ${
                                    current === "enabled" ? "bg-emerald-200 text-emerald-900 font-medium" : "text-muted-foreground hover:text-foreground"
                                  }`}
                                >On</button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ));
                  })()}
                </div>
              )}
            </div>

            {/* Stripe IDs - hidden for now but editable */}
            <details className="pt-2">
              <summary className="text-sm text-muted-foreground cursor-pointer">Configurazione Stripe (opzionale)</summary>
              <div className="grid gap-4 mt-3">
                <div className="space-y-2">
                  <Label>Stripe Product ID</Label>
                  <Input value={form.stripe_product_id} onChange={(e) => setForm({ ...form, stripe_product_id: e.target.value })} placeholder="prod_..." />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Stripe Price Monthly ID</Label>
                    <Input value={form.stripe_price_monthly_id} onChange={(e) => setForm({ ...form, stripe_price_monthly_id: e.target.value })} placeholder="price_..." />
                  </div>
                  <div className="space-y-2">
                    <Label>Stripe Price Yearly ID</Label>
                    <Input value={form.stripe_price_yearly_id} onChange={(e) => setForm({ ...form, stripe_price_yearly_id: e.target.value })} placeholder="price_..." />
                  </div>
                </div>
              </div>
            </details>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)}>Annulla</Button>
            {/* finché le funzionalità del piano non sono lette, salvare le scriverebbe sbagliate */}
            <Button onClick={handleSave} disabled={saveMutation.isPending || (!!editingId && caricoDefaults)}>
              {saveMutation.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {editingId ? "Salva Modifiche" : "Crea Piano"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!daDisattivare} onOpenChange={(o) => { if (!o) setDaDisattivare(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disattivare il piano «{daDisattivare?.name}»?</AlertDialogTitle>
            <AlertDialogDescription>
              Non si potrà più scegliere per le aziende nuove né per i cambi di piano.
              {(daDisattivare && (companyCounts?.[daDisattivare.id] ?? 0) > 0)
                ? ` Le ${companyCounts?.[daDisattivare.id]} aziende che lo usano oggi restano su questo piano finché non le sposti.`
                : " Nessuna azienda lo usa oggi."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (daDisattivare) toggleActiveMutation.mutate({ id: daDisattivare.id, is_active: false }); setDaDisattivare(null); }}>
              Disattiva
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Confirm save for plan with active companies */}
      <AlertDialog open={confirmSaveOpen} onOpenChange={setConfirmSaveOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Conferma modifica piano</AlertDialogTitle>
            <AlertDialogDescription>
              Questo piano è attualmente usato da{" "}
              <strong>{editingId ? (companyCounts?.[editingId] ?? 0) : 0} aziende</strong>.
              Le modifiche ai limiti e ai prezzi avranno effetto immediato su tutte.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setPendingSave(null)}>Annulla</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (pendingSave) saveMutation.mutate(pendingSave); setPendingSave(null); setConfirmSaveOpen(false); }}>
              Conferma modifica
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <DeletePlanDialog
        open={!!deleteTarget}
        plan={deleteTarget}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      />
    </>
  );
}
