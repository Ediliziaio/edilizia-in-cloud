import { PlanPrices } from "@/components/admin/plan/PlanPrices";
import { portfolio, cents, planEconomics, localPlanCost } from "@/lib/admin/planPrices";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { FreeMetrics } from "@/components/billing/FreeMetrics";
import { Fragment, useEffect, useState, useMemo } from "react";
import { RigaRiepilogo } from "@/components/admin/fatturato/AreaUI";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useToast } from "@/hooks/use-toast";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Plus,
  Edit,
  Loader2,
  Package,
  Users,
  HardDrive,
  ClipboardList,
  Euro,
  RefreshCw,
  AlertCircle,
  Building2,
  TrendingUp,
  ExternalLink,
  Trash2,
} from "lucide-react";
import { formatCurrency } from "@/lib/formatters";
import { ALL_MODULES } from "@/lib/adminConstants";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { AccessDenied } from "@/components/admin/AccessDenied";
import {
  ADMIN_REVENUE_COMPANY_SELECT,
  applyPlanPriceOverride,
  getCompanyMonthlyRevenue,
  isRevenueEligibleCompany,
} from "@/lib/adminRevenue";
import { DeletePlanDialog } from "@/components/admin/plan/DeletePlanDialog";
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
  included_modules: ALL_MODULES.map((m) => m.key),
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
  if (!Number.isInteger(plan.max_orders) || plan.max_orders < -1)
    errors.push("Il limite ordini deve essere -1 oppure un numero positivo.");
  if (!Number.isInteger(plan.max_users) || plan.max_users < -1)
    errors.push("Il limite utenti deve essere -1 oppure un numero positivo.");
  if (!Number.isInteger(plan.max_storage_mb) || plan.max_storage_mb < 0) errors.push("Lo storage non può essere negativo.");
  if (!Number.isInteger(plan.trial_days) || plan.trial_days < 0 || plan.trial_days > 365)
    errors.push("Il trial deve essere compreso tra 0 e 365 giorni.");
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
  const [cards, setCards] = useState(false);
  const emptyPrices = { month: "0", year: "0", cost: "" };
  const [prices, setPrices] = useState(emptyPrices);
  const monthly = cents(prices.month),
    annual = cents(prices.year);
  const [filterFlags, setFilterFlags] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const db = import.meta.env.DEV && location.hostname === "127.0.0.1";
  const costs = useQuery<Record<string, number>>({
    queryKey: ["admin-plan-costs", user?.id],
    enabled: db && saPermissions.can_manage_plans,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const result = await fetch("/__plan_costs", { headers: { "x-plan-costs": "local" } });
      if (!result.ok) throw Error();
      return result.json();
    },
  });
  const unitFor = (id: string) => (db ? (costs.data?.[id] ?? null) : localPlanCost(user?.id, id).read());
  const [busy, setBusy] = useState(false);
  const [savedCost, setSavedCost] = useState<number | null>(null);
  const costValue = cents(prices.cost);
  const invalidCost = prices.cost.trim() !== "" && costValue === null;
  async function persistCost(id: string, amount: number | null, owner: string | undefined, standalone = false) {
    setBusy(true);
    try {
      if (db) {
        const result = await fetch("/__plan_costs", {
          method: "POST",
          headers: { "x-plan-costs": "local", "Content-Type": "application/json" },
          body: JSON.stringify({ id, amount, previous: savedCost }),
        });
        if (!result.ok)
          throw Error(result.status === 409 ? "Costo modificato altrove. Riapri il piano." : "Database locale non disponibile.");
      } else localPlanCost(owner, id).write(amount);
      setSavedCost(amount);
      if (standalone)
        toast({ title: amount === null ? "Costo rimosso" : "Costo salvato", description: "Prezzi e impostazioni invariati." });
    } catch (e) {
      toast({ variant: "destructive", title: "Costo non salvato", description: e instanceof Error ? e.message : "Riprova" });
    } finally {
      if (db) await costs.refetch();
      setBusy(false);
    }
  }
  const [deleteTarget, setDeleteTarget] = useState<DeletePlanTarget | null>(null);
  // disattivare un piano è una scelta per tutte le sue aziende: si conferma
  const [daDisattivare, setDaDisattivare] = useState<{ id: string; name: string } | null>(null);
  const [form, setForm] = useState<PlanForm>(emptyForm);
  const [featuresText, setFeaturesText] = useState("");
  // v8.6.77 — tri-state per ogni feature flag (disabled / preview / enabled)
  type PlanFeatureAccess = "disabled" | "preview" | "enabled";
  const [featureEdits, setFeatureDefaults] = useState<Record<string, PlanFeatureAccess>>({});

  const {
    data: plans,
    isLoading,
    isError,
    refetch,
  } = useQuery({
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
      return (data ?? []) as (PlanForm & { id: string })[];
    },
    staleTime: 2 * 60 * 1000,
  });

  // v8.6.77 — Lista flag piattaforma per il selettore tri-state nel dialog
  const {
    data: platformFlags = [],
    isError: flagsError,
    isLoading: flagsLoading,
  } = useQuery({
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
  const {
    data: existingDefaults = [],
    isError: defaultsError,
    isLoading: caricoDefaults,
  } = useQuery({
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
  const slugInModifica = editingId
    ? ((plans as Array<{ id: string; slug: string | null }> | undefined)?.find((p) => p.id === editingId)?.slug ?? null)
    : null;
  // Keep unsaved choices when the server refreshes the plan defaults.
  const statoIniziale = useMemo(() => {
    const map: Record<string, PlanFeatureAccess> = {};
    platformFlags.forEach((f) => {
      const dalPiano = !!slugInModifica && (f.plans_included ?? []).includes(slugInModifica);
      map[f.key] = dalPiano || f.default_value ? "enabled" : "disabled";
    });
    existingDefaults.forEach((d) => {
      map[d.feature_key] = d.access_level ?? (d.is_enabled ? "enabled" : "disabled");
    });
    return map;
  }, [existingDefaults, platformFlags, slugInModifica]);
  const conRiga = new Set(existingDefaults.map((d) => d.feature_key));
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

  const {
    data: planRevenue = {},
    isError: revenueError,
    isLoading: revenueLoading,
  } = useQuery({
    queryKey: ["admin-plan-paid-revenue"],
    queryFn: async () => {
      const { data, error, count } = await supabase
        .from("companies")
        .select(ADMIN_REVENUE_COMPANY_SELECT, { count: "exact" })
        .eq("is_platform_admin_company", false)
        .is("deleted_at", null)
        .not("subscription_plan_id", "is", null);
      if (error) throw error;
      if (count !== data?.length) throw Error("Ricavi incompleti");
      const usage: Record<string, PlanUsageStats> = {};
      for (const row of applyPlanPriceOverride(data ?? [])) {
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
    if (!plans)
      return { totalPlans: 0, activePlans: 0, inactivePlans: 0, subscribedCompanies: 0, payingCompanies: 0, paidMrr: 0 };
    const activePlans = plans.filter((p) => p.is_active).length;
    const inactivePlans = plans.length - activePlans;

    const usageRows = plans.map((p) => planRevenue[p.id] ?? emptyUsage);
    const subscribedCompanies = usageRows.reduce((sum, row) => sum + row.accessCompanies, 0);
    const payingCompanies = usageRows.reduce((sum, row) => sum + row.payingCompanies, 0);
    const paidMrr = usageRows.reduce((sum, row) => sum + row.paidMrr, 0);
    return { totalPlans: plans.length, activePlans, inactivePlans, subscribedCompanies, payingCompanies, paidMrr };
  }, [plans, planRevenue]);

  const totals = portfolio((plans ?? []).map((p) => ({ ...(planRevenue[p.id] ?? emptyUsage), unit: unitFor(p.id) })));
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

      let savedId = plan.id;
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
          savedId = planId;
          await syncPlanFeatureDefaults(planId);
        }
      }

      // v8.6.77 — In edit: sync feature_defaults dopo update piano
      if (editingId) {
        await syncPlanFeatureDefaults(editingId);
      }
      if (savedId && costValue !== savedCost && !invalidCost) await persistCost(savedId, costValue, user?.id);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["subscription-plans"] });
      queryClient.invalidateQueries({ queryKey: ["admin-plan-usage"] });
      queryClient.invalidateQueries({ queryKey: ["admin-plan-paid-revenue"] });
      queryClient.invalidateQueries({ queryKey: ["admin-plan-detail", editingId] });
      queryClient.invalidateQueries({ queryKey: ["admin-plan-feature-defaults", editingId] });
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
    setSavedCost(null);
    setPrices(emptyPrices);
    setForm({ ...emptyForm, position: (plans?.length || 0) + 1 });
    setFeaturesText("");
    setFilterFlags("");
    setDialogOpen(true);
  };

  const openEdit = (plan: NonNullable<typeof plans>[0]) => {
    setFeatureDefaults({});
    setEditingId(plan.id);
    const stored = unitFor(plan.id);
    setSavedCost(stored);
    setPrices({
      month: String(plan.price_monthly).replace(".", ","),
      year: String(plan.price_yearly).replace(".", ","),
      cost: stored === null ? "" : (stored / 100).toFixed(2).replace(".", ","),
    });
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
      included_modules: Array.isArray(plan.included_modules)
        ? (plan.included_modules as string[])
        : ALL_MODULES.map((m) => m.key),
      stripe_product_id: plan.stripe_product_id || "",
      stripe_price_monthly_id: plan.stripe_price_monthly_id || "",
      stripe_price_yearly_id: plan.stripe_price_yearly_id || "",
    });
    setFeaturesText(features.join("\n"));
    setFilterFlags("");
    setDialogOpen(true);
  };

  // Auto-open edit dialog from ?edit=<id>
  useEffect(() => {
    if (db && costs.isLoading) return;
    const editId = searchParams.get("edit");
    if (editId && plans?.length && !dialogOpen) {
      const target = plans.find((p) => p.id === editId);
      if (target) {
        const frame = requestAnimationFrame(() => {
          openEdit(target);
          setSearchParams(
            (prev) => {
              const next = new URLSearchParams(prev);
              next.delete("edit");
              return next;
            },
            { replace: true },
          );
        });
        return () => cancelAnimationFrame(frame);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plans, searchParams, dialogOpen, costs.isLoading]);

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
    if (invalidCost || monthly === null || annual === null) return;
    const priced = { ...form, price_monthly: monthly / 100, price_yearly: annual / 100 };

    const cleanSlug = slugifyPlan(form.slug || form.name);
    const validationErrors = validatePlanForm(priced, cleanSlug);
    if (validationErrors.length > 0) {
      toast({
        title: "Controlla i dati del piano",
        description: validationErrors[0],
        variant: "destructive",
      });
      return;
    }
    const features = featuresText
      .split("\n")
      .map((f) => f.trim())
      .filter(Boolean);
    const payload = { ...priced, slug: cleanSlug, features, id: editingId || undefined };

    // If editing an existing plan with active companies, show confirmation
    const usageCount = editingId ? (companyCounts?.[editingId] ?? 0) : 0;
    if (
      editingId &&
      (usageCount > 0 ||
        !companyCounts ||
        priced.price_monthly !== form.price_monthly ||
        priced.price_yearly !== form.price_yearly)
    ) {
      setPendingSave(payload);
      setConfirmSaveOpen(true);
    } else {
      saveMutation.mutate(payload);
    }
  };

  // `displayLimit` è la versione con glifo ∞ usata nelle card; la variante
  // "Illimitati" testuale era duplicata e non referenziata — rimossa per
  // restare in linea con §8 (no dead code).
  const displayLimit = (val: number) => (val === -1 ? "∞ Illimitati" : val.toString());
  const displayStorage = (mb: number) => (mb >= 1024 ? `${Math.round(mb / 1024)} GB` : `${mb} MB`);

  if (!saPermissions.can_manage_plans) return <AccessDenied />;

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="space-y-6">
        <h1 className="text-2xl font-bold text-foreground">Piani Tariffari</h1>
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription className="flex items-center justify-between">
            <span>Errore nel caricamento dei piani tariffari.</span>
            <Button variant="outline" size="sm" onClick={() => refetch()}>
              <RefreshCw className="h-3 w-3 mr-1" />
              Riprova
            </Button>
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  return (
    <div className="space-y-4 md:space-y-6">
      {/* Titolo e sottotitolo li dà già l'hub Fatturato (unico punto d'accesso): qui solo le azioni. */}
      <div className="flex items-center justify-between gap-2">
        <Button variant="outline" size="sm" onClick={() => setCards(!cards)}>
          {cards ? "Mostra tabella" : "Schede e azioni avanzate"}
        </Button>
        <Button onClick={openCreate} className="flex-1 sm:flex-none">
          <Plus className="h-4 w-4 mr-2" />
          Nuovo piano
        </Button>
      </div>

      {import.meta.env.VITE_FREE_SIGNUP === "true" && <FreeMetrics />}
      {/* Numeri che contano, densi anche da telefono. */}
      {revenueError ? (
        <p role="alert">Ricavi per piano non disponibili. Riprova con Aggiorna.</p>
      ) : revenueLoading ? (
        <p>Caricamento ricavi…</p>
      ) : (
        <RigaRiepilogo
          voci={[
            {
              etichetta: "Piani attivi",
              icona: Package,
              valore: stats.activePlans,
              dettaglio: `Disattivati · ${stats.inactivePlans} su ${stats.totalPlans}`,
            },
            { etichetta: "Attive o in prova", icona: Building2, valore: stats.subscribedCompanies },
            { etichetta: "Aziende paganti", icona: Users, valore: stats.payingCompanies, tono: "buono" },
            { etichetta: "MRR pagante", icona: TrendingUp, valore: formatCurrency(stats.paidMrr), tono: "buono" },
          ]}
        />
      )}
      {db && costs.isError ? (
        <Button onClick={() => costs.refetch()}>Costi non disponibili · Riprova</Button>
      ) : db && costs.isLoading ? (
        <p>Caricamento costi…</p>
      ) : !revenueError && !revenueLoading && plans?.length ? (
        <section className="rounded-xl border bg-card p-4 space-y-2">
          <h3 className="text-sm font-semibold">Totali mensili · {db ? "PostgreSQL locale" : "Questo browser"}</h3>
          <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs text-muted-foreground">
            {[
              ["Ricavi ricorrenti", formatCurrency(totals.revenue / 100)],
              [totals.missing ? "Costi parziali" : "Costi stimati", formatCurrency(totals.cost / 100)],
              ["Margine stimato", totals.margin === null ? "—" : formatCurrency(totals.margin / 100)],
              [
                "Margine sui ricavi",
                totals.percent === null ? "—" : totals.percent.toLocaleString("it-IT", { maximumFractionDigits: 2 }) + "%",
              ],
            ].map(([label, value], i) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd
                  className={
                    "text-lg font-semibold tabular-nums " +
                    (i < 2 || totals.margin === null
                      ? "text-foreground"
                      : totals.margin < 0
                        ? "text-red-700"
                        : "text-emerald-700")
                  }
                >
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          {!!totals.missing && (
            <p className="text-xs text-amber-700">
              Per calcolare il margine completa i costi di {totals.missing} piani con aziende attive o in prova.
            </p>
          )}
        </section>
      ) : null}
      {!cards && plans?.length ? (
        <div className="overflow-auto rounded-lg border bg-card">
          <p className="text-xs px-3 py-2 text-muted-foreground">
            Stima mensile · Ricavi da abbonamenti paganti. Costo unitario × aziende attive o in prova. Margine % sui ricavi.
          </p>
          <table className="w-full whitespace-nowrap text-left text-xs tabular-nums [&_td]:px-2 [&_td]:py-2 [&_th]:p-2">
            <thead className="bg-muted text-muted-foreground">
              <tr>
                {[
                  "Piano",
                  "Stato",
                  "Mensile",
                  "Annuale",
                  "Attive o in prova",
                  "Paganti",
                  "Ricavi MRR",
                  "€/azienda",
                  "Costi",
                  "Margine €",
                  "Margine %",
                  "Utenti",
                  "Ordini",
                  "Azioni",
                ].map((h) => (
                  <th className={h === "Piano" ? "sticky left-0 bg-muted" : ""} key={h}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y">
              {[...plans]
                .sort((a, b) => Number(b.is_active) - Number(a.is_active))
                .map((plan) => {
                  const u = planRevenue[plan.id] ?? emptyUsage;
                  const ready = !revenueError && !revenueLoading;
                  const unit = unitFor(plan.id);
                  const eco = planEconomics(u.paidMrr, u.accessCompanies, unit);
                  const tone =
                    !ready || eco.margin === null || eco.margin === 0
                      ? "text-muted-foreground"
                      : eco.margin < 0
                        ? "text-red-700"
                        : "text-emerald-700";
                  return (
                    <tr key={plan.id} className="hover:bg-muted/40">
                      <td className="sticky left-0 bg-card font-semibold max-w-48 truncate" title={plan.name}>
                        {plan.name}
                      </td>
                      <td className={plan.is_active ? "text-emerald-700" : "text-muted-foreground"}>
                        {plan.is_active ? "Attivo" : "Disattivato"}
                      </td>
                      <td>{formatCurrency(plan.price_monthly)}</td>
                      <td>{formatCurrency(plan.price_yearly)}</td>
                      <td>{ready ? u.accessCompanies : "—"}</td>
                      <td>{ready ? u.payingCompanies : "—"}</td>
                      <td className="font-semibold">{ready ? formatCurrency(u.paidMrr) : "—"}</td>
                      <td>
                        <button
                          className="text-primary underline-offset-2 hover:underline"
                          aria-label={"Costo mensile " + plan.name}
                          disabled={busy || (db && costs.isLoading)}
                          onClick={() => openEdit(plan)}
                        >
                          {unit === null ? "Imposta" : formatCurrency(unit / 100)}
                        </button>
                      </td>
                      <td>{!ready || eco.cost === null ? "—" : formatCurrency(eco.cost / 100)}</td>
                      <td className={tone + " font-semibold"}>
                        {!ready || eco.margin === null ? "—" : formatCurrency(eco.margin / 100)}
                      </td>
                      <td className={tone}>
                        {!ready || eco.percent === null
                          ? "—"
                          : eco.percent.toLocaleString("it-IT", { maximumFractionDigits: 2 }) + "%"}
                      </td>
                      <td>{displayLimit(plan.max_users)}</td>
                      <td>{displayLimit(plan.max_orders)}</td>
                      <td>
                        <Button size="sm" variant="ghost" onClick={() => navigate("/admin/piani/" + plan.id)}>
                          Dettaglio
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy || (db && costs.isLoading)}
                          onClick={() => openEdit(plan)}
                        >
                          Modifica
                        </Button>
                      </td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {plans?.length === 0 && (
            <Card className="col-span-full">
              <CardContent className="flex flex-col items-center justify-center gap-3 py-12 text-center">
                <Package className="h-10 w-10 text-muted-foreground" />
                <div>
                  <h2 className="font-semibold">Nessun piano configurato</h2>
                  <p className="text-sm text-muted-foreground">Crea il primo piano tariffario per abilitarlo in piattaforma.</p>
                </div>
                <Button onClick={openCreate}>
                  <Plus className="h-4 w-4 mr-2" />
                  Nuovo Piano
                </Button>
              </CardContent>
            </Card>
          )}
          {/* Attivi prima, disattivati dopo sotto un'intestazione propria. */}
          {[...(plans ?? [])]
            .sort((a, b) => Number(!!b.is_active) - Number(!!a.is_active))
            .map((plan, idx, ordinati) => {
              const primoDisattivo = !plan.is_active && (idx === 0 || ordinati[idx - 1]?.is_active);
              const features = Array.isArray(plan.features) ? (plan.features as string[]) : [];
              const usage: PlanUsageStats = {
                ...emptyUsage,
                assignedCompanies: companyCounts?.[plan.id] ?? 0,
                ...(planRevenue[plan.id] ?? {}),
              };
              return (
                <Fragment key={plan.id}>
                  {primoDisattivo && (
                    <h2 className="col-span-full pt-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Piani disattivati
                    </h2>
                  )}
                  <Card className={`relative ${!plan.is_active ? "opacity-60" : ""}`}>
                    <CardHeader>
                      <div className="flex items-center justify-between">
                        <CardTitle className="text-xl">{plan.name}</CardTitle>
                        <Badge variant={plan.is_active ? "default" : "secondary"}>
                          {plan.is_active ? "Attivo" : "Disattivo"}
                        </Badge>
                        {plan.price_monthly === 0 && (
                          <Badge variant="outline" className="border-green-500 text-green-600">
                            Gratis
                          </Badge>
                        )}
                      </div>
                      <CardDescription>{plan.description || plan.slug}</CardDescription>
                      {usage.assignedCompanies > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1.5">
                          <Badge variant="secondary" className="w-fit gap-1">
                            <Building2 className="h-3 w-3" />
                            {usage.assignedCompanies} assegnate
                          </Badge>
                          <Badge variant={usage.payingCompanies > 0 ? "default" : "outline"} className="w-fit gap-1">
                            <Users className="h-3 w-3" />
                            {usage.payingCompanies} paganti
                          </Badge>
                          {usage.complimentaryCompanies > 0 && (
                            <Badge variant="outline" className="w-fit text-amber-700 border-amber-300">
                              {usage.complimentaryCompanies} accessi non paganti
                            </Badge>
                          )}
                        </div>
                      )}
                    </CardHeader>
                    <CardContent className="space-y-4">
                      {/* Prices */}
                      <div className="flex items-baseline gap-1">
                        <Euro className="h-4 w-4 text-muted-foreground" />
                        <span className="text-3xl font-bold">{formatCurrency(plan.price_monthly)}</span>
                        <span className="text-muted-foreground">/mese</span>
                      </div>
                      <p className="text-sm text-muted-foreground">{formatCurrency(plan.price_yearly)}/anno</p>
                      {usage.assignedCompanies > 0 && (
                        <p className="text-xs text-muted-foreground">
                          MRR pagante del piano:{" "}
                          <span className="font-medium text-foreground">{formatCurrency(usage.paidMrr)}</span>
                        </p>
                      )}

                      {/* Limits */}
                      <div className="space-y-2 pt-2 border-t">
                        <div className="flex items-center gap-2 text-sm">
                          <ClipboardList className="h-4 w-4 text-muted-foreground" />
                          <span>{displayLimit(plan.max_orders)} ordini</span>
                        </div>
                        <div className="flex items-center gap-2 text-sm">
                          <Users className="h-4 w-4 text-muted-foreground" />
                          <span>{displayLimit(plan.max_users)} utenti</span>
                        </div>
                        <div className="flex items-center gap-2 text-sm">
                          <HardDrive className="h-4 w-4 text-muted-foreground" />
                          <span>{displayStorage(plan.max_storage_mb)} storage</span>
                        </div>
                        <div className="flex items-center gap-2 text-sm">
                          <RefreshCw className="h-4 w-4 text-muted-foreground" />
                          <span>
                            {(plan.trial_days ?? 31) === 0 ? "Per sempre (no scadenza)" : `${plan.trial_days ?? 31} giorni trial`}
                          </span>
                        </div>
                      </div>

                      {/* Included Modules — mostriamo SOLO gli inclusi: la lista
                    completa con outline faceva sembrare inclusi anche i moduli
                    esclusi (es. piano Marketing con zero moduli core). */}
                      <div className="flex flex-wrap gap-1.5 pt-2 border-t">
                        {(() => {
                          const modules = plan.included_modules as string[] | null;
                          const inclusi = ALL_MODULES.filter((mod) => Array.isArray(modules) && modules.includes(mod.key));
                          if (inclusi.length === 0) {
                            return (
                              <span className="text-xs text-muted-foreground italic">
                                Nessun modulo core — piano solo CRM/Marketing/feature
                              </span>
                            );
                          }
                          return inclusi.map((mod) => (
                            <Badge key={mod.key} variant="default" className="text-xs gap-1">
                              <mod.icon className="h-3 w-3" />
                              {mod.label}
                            </Badge>
                          ));
                        })()}
                      </div>

                      {/* Features */}
                      {features.length > 0 && (
                        <div className="space-y-1 pt-2 border-t">
                          {features.map((f, i) => (
                            <p key={i} className="text-sm flex items-center gap-2">
                              <span className="text-primary">✓</span> {f}
                            </p>
                          ))}
                        </div>
                      )}

                      {/* Actions */}
                      <div className="flex gap-2 pt-2 border-t flex-wrap">
                        <Button
                          variant="default"
                          size="sm"
                          className="flex-1 min-w-[110px]"
                          onClick={() => navigate(`/admin/piani/${plan.id}`)}
                        >
                          <ExternalLink className="h-3 w-3 mr-1" />
                          Dettaglio
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="flex-1 min-w-[110px]"
                          disabled={busy || (db && costs.isLoading)}
                          onClick={() => openEdit(plan)}
                        >
                          <Edit className="h-3 w-3 mr-1" />
                          Modifica
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="flex-1 min-w-[110px]"
                          disabled={toggleActiveMutation.isPending}
                          onClick={() =>
                            plan.is_active
                              ? setDaDisattivare({ id: plan.id, name: plan.name })
                              : toggleActiveMutation.mutate({ id: plan.id, is_active: true })
                          }
                        >
                          {plan.is_active ? "Disattiva" : "Attiva"}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="flex-1 min-w-[110px] border-destructive/30 text-destructive hover:bg-destructive hover:text-destructive-foreground"
                          onClick={() => setDeleteTarget({ id: plan.id, name: plan.name, slug: plan.slug })}
                        >
                          <Trash2 className="h-3 w-3 mr-1" />
                          Elimina
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                </Fragment>
              );
            })}
        </div>
      )}

      {/* Dialog Create/Edit */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="flex flex-col max-w-3xl sm:w-[94vw] h-[min(760px,92dvh)] overflow-hidden gap-0 p-0">
          <DialogHeader className="px-5 py-4 pr-12 text-left">
            <DialogTitle>{editingId ? "Modifica piano" : "Nuovo piano"}</DialogTitle>
            <DialogDescription className="truncate">
              {form.name || "Configura il piano"} · {monthly === null ? "—" : formatCurrency(monthly / 100)}/mese ·{" "}
              {annual === null ? "—" : formatCurrency(annual / 100)}/anno · {form.is_active ? "Attivo" : "Disattivato"}
            </DialogDescription>
          </DialogHeader>
          <Tabs defaultValue={editingId ? "prices" : "base"} className="min-h-0 flex flex-col flex-1">
            <TabsList className="mx-2 grid grid-cols-5 shrink-0 [&>button]:px-1 [&>button]:text-xs">
              <TabsTrigger value="base">Piano</TabsTrigger>
              <TabsTrigger value="prices">Prezzi{monthly === null || annual === null ? " !" : ""}</TabsTrigger>
              <TabsTrigger value="modules">Moduli</TabsTrigger>
              <TabsTrigger value="flags">Funzioni</TabsTrigger>
              <TabsTrigger value="stripe">Stripe</TabsTrigger>
            </TabsList>
            <TabsContent value="prices" className="min-h-0 overflow-y-auto flex-1 p-5 space-y-4">
              <PlanPrices value={prices} change={setPrices} />
              {editingId && (
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>
                    {savedCost === null
                      ? "Costo non impostato"
                      : "Salvato · " + formatCurrency(savedCost / 100) + " per azienda/mese"}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={
                      busy || (db && !costs.isSuccess) || invalidCost || savedCost === costValue || saveMutation.isPending
                    }
                    onClick={() => persistCost(editingId, costValue, user?.id, true)}
                  >
                    {costValue === null && !invalidCost ? "Rimuovi costo" : "Salva solo costo"}
                  </Button>
                </div>
              )}
              <div className="grid sm:grid-cols-3 gap-3 items-center border-t pt-3">
                <div className="space-y-2">
                  <Label>Giorni di prova</Label>
                  <Input
                    aria-label="Giorni di prova"
                    type="number"
                    min="0"
                    max="365"
                    value={form.trial_days}
                    onChange={(e) => setForm({ ...form, trial_days: parseNumberInput(e.target.value, 0) })}
                  />
                </div>
                <p className="text-xs text-muted-foreground sm:col-span-2">
                  I prezzi sono di listino. Verifica separatamente le tariffe Stripe e gli abbonamenti esistenti.
                </p>
              </div>
            </TabsContent>
            <TabsContent value="base" className="min-h-0 overflow-y-auto flex-1 p-5 space-y-4">
              {" "}
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label>Nome *</Label>
                  <Input
                    aria-label="Nome *"
                    value={form.name}
                    onChange={(e) => handleNameChange(e.target.value)}
                    placeholder="Es. Pro"
                  />
                </div>
                <div className="space-y-2">
                  <Label>Codice piano *</Label>
                  <Input
                    aria-label="Codice piano *"
                    value={form.slug}
                    onChange={(e) => setForm({ ...form, slug: slugifyPlan(e.target.value) })}
                    placeholder="Es. pro"
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label>Descrizione</Label>
                <Textarea
                  aria-label="Descrizione"
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Descrizione del piano"
                />
              </div>
              <div className="rounded-lg border bg-muted/30 p-3">
                <p className="text-xs mb-2 text-muted-foreground">
                  Limiti di utilizzo · Inserisci −1 per ordini o utenti illimitati
                </p>{" "}
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-2">
                    <Label>Ordini</Label>
                    <Input
                      aria-label="Ordini"
                      type="number"
                      value={form.max_orders}
                      onChange={(e) => setForm({ ...form, max_orders: parseNumberInput(e.target.value, -1) })}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Utenti</Label>
                    <Input
                      aria-label="Utenti"
                      type="number"
                      value={form.max_users}
                      onChange={(e) => setForm({ ...form, max_users: parseNumberInput(e.target.value, -1) })}
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Spazio (MB)</Label>
                    <Input
                      aria-label="Spazio (MB)"
                      type="number"
                      value={form.max_storage_mb}
                      onChange={(e) => setForm({ ...form, max_storage_mb: parseNumberInput(e.target.value, 500) })}
                    />
                  </div>
                </div>
              </div>{" "}
              <div className="space-y-2">
                <Label>Caratteristiche nella pagina prezzi · una per riga</Label>
                <Textarea
                  aria-label="Caratteristiche nella pagina prezzi · una per riga"
                  value={featuresText}
                  onChange={(e) => setFeaturesText(e.target.value)}
                  placeholder={"Gestione ordini\nSupporto prioritario\nReport avanzati"}
                  rows={4}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label>Posizione</Label>
                  <Input
                    aria-label="Posizione"
                    type="number"
                    min="0"
                    value={form.position}
                    onChange={(e) => setForm({ ...form, position: parseNumberInput(e.target.value, 0) })}
                  />
                </div>
                <div className="flex items-center gap-3 pt-6">
                  <Switch checked={form.is_active} onCheckedChange={(checked) => setForm({ ...form, is_active: checked })} />
                  <Label>Piano attivo</Label>
                </div>
              </div>
            </TabsContent>
            <TabsContent value="modules" className="min-h-0 overflow-y-auto flex-1 p-5 space-y-4">
              {" "}
              <div className="rounded-lg border bg-muted/30 p-3">
                <div className="flex items-start gap-3">
                  <Switch
                    checked={form.is_full_plan}
                    onCheckedChange={(checked) => setForm({ ...form, is_full_plan: checked })}
                  />
                  <div className="space-y-1">
                    <Label className="text-sm font-semibold cursor-pointer">Piano completo</Label>
                    <p className="text-xs text-muted-foreground">
                      Se attivo, tutti i moduli principali appaiono senza etichetta Demo. Altrimenti i moduli esclusi sono
                      indicati come Demo.{" "}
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
                        aria-label={mod.label}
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
            </TabsContent>
            <TabsContent value="flags" className="min-h-0 overflow-y-auto flex-1 p-5 space-y-4">
              {" "}
              <div className="space-y-3 pt-2 border-t">
                <div>
                  <Label className="text-base font-semibold">Accesso alle funzioni</Label>
                  <p className="text-xs text-muted-foreground mt-1">
                    Per ogni funzione: <strong>Off</strong> nascosta · <strong>Demo</strong> solo anteprima · <strong>On</strong>{" "}
                    uso pieno.
                  </p>
                </div>
                <Input
                  type="search"
                  aria-label="Cerca funzione"
                  placeholder="Cerca nome, categoria o codice…"
                  value={filterFlags}
                  onChange={(e) => setFilterFlags(e.target.value)}
                />
                {platformFlags.length === 0 ? (
                  <p className="text-xs text-muted-foreground">Nessun flag piattaforma configurato.</p>
                ) : (
                  <div className="space-y-2  rounded-lg border p-2">
                    {(() => {
                      // Raggruppa per categoria per leggibilità
                      const byCategory: Record<string, typeof platformFlags> = {};
                      platformFlags
                        .filter((f) =>
                          [f.name, f.category, f.key].join(" ").toLowerCase().includes(filterFlags.trim().toLowerCase()),
                        )
                        .forEach((f) => {
                          const cat = f.category || "Altro";
                          if (!byCategory[cat]) byCategory[cat] = [];
                          byCategory[cat].push(f);
                        });
                      if (!Object.keys(byCategory).length) return <p className="p-3 text-sm">Nessuna funzione trovata.</p>;
                      return Object.entries(byCategory).map(([cat, flags]) => (
                        <div key={cat} className="space-y-1">
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground px-2 pt-2">
                            {cat}
                          </p>
                          {flags.map((flag) => {
                            const current = featureDefaults[flag.key] ?? "disabled";
                            const supportsPreview = flag.supports_preview ?? true;
                            return (
                              <div
                                key={flag.key}
                                className="flex items-center justify-between max-sm:flex-col max-sm:items-stretch gap-3 rounded-md px-2 py-1.5 hover:bg-muted/50"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2">
                                    <span className="text-sm font-medium truncate">{flag.name}</span>
                                    {flag.is_beta && (
                                      <Badge variant="outline" className="text-[9px] h-4 px-1 text-amber-600 border-amber-300">
                                        BETA
                                      </Badge>
                                    )}
                                  </div>
                                  {flag.description && (
                                    <p className="text-xs text-muted-foreground truncate">{flag.description}</p>
                                  )}
                                </div>
                                <div className="inline-flex rounded-md border bg-background p-0.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => setFeatureDefaults((prev) => ({ ...prev, [flag.key]: "disabled" }))}
                                    className={`px-2 py-0.5 text-[11px] rounded-sm transition-colors ${
                                      current === "disabled"
                                        ? "bg-slate-200 text-slate-900 font-medium"
                                        : "text-muted-foreground hover:text-foreground"
                                    }`}
                                  >
                                    Off
                                  </button>
                                  <button
                                    type="button"
                                    disabled={!supportsPreview}
                                    title={
                                      !supportsPreview
                                        ? "Questa funzione consuma API a pagamento — niente demo gratis"
                                        : "Modalità demo: UI visibile ma azioni bloccate"
                                    }
                                    onClick={() => setFeatureDefaults((prev) => ({ ...prev, [flag.key]: "preview" }))}
                                    className={`px-2 py-0.5 text-[11px] rounded-sm transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                                      current === "preview"
                                        ? "bg-amber-200 text-amber-900 font-medium"
                                        : "text-muted-foreground hover:text-foreground"
                                    }`}
                                  >
                                    Demo
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setFeatureDefaults((prev) => ({ ...prev, [flag.key]: "enabled" }))}
                                    className={`px-2 py-0.5 text-[11px] rounded-sm transition-colors ${
                                      current === "enabled"
                                        ? "bg-emerald-200 text-emerald-900 font-medium"
                                        : "text-muted-foreground hover:text-foreground"
                                    }`}
                                  >
                                    On
                                  </button>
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
            </TabsContent>
            <TabsContent value="stripe" className="min-h-0 overflow-y-auto flex-1 p-5 space-y-4">
              <h3 className="font-semibold">Collegamento Stripe</h3>
              <p className="text-sm text-muted-foreground">Identificativi opzionali del prodotto e dei due prezzi.</p>{" "}
              <div className="grid gap-4 mt-3">
                <div className="space-y-2">
                  <Label>Stripe Product ID</Label>
                  <Input
                    aria-label="Stripe Product ID"
                    value={form.stripe_product_id}
                    onChange={(e) => setForm({ ...form, stripe_product_id: e.target.value })}
                    placeholder="prod_..."
                  />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label>Stripe Price Monthly ID</Label>
                    <Input
                      aria-label="Stripe Price Monthly ID"
                      value={form.stripe_price_monthly_id}
                      onChange={(e) => setForm({ ...form, stripe_price_monthly_id: e.target.value })}
                      placeholder="price_..."
                    />
                  </div>
                  <div className="space-y-2">
                    <Label>Stripe Price Yearly ID</Label>
                    <Input
                      aria-label="Stripe Price Yearly ID"
                      value={form.stripe_price_yearly_id}
                      onChange={(e) => setForm({ ...form, stripe_price_yearly_id: e.target.value })}
                      placeholder="price_..."
                    />
                  </div>
                </div>
              </div>
            </TabsContent>
          </Tabs>
          {(flagsError || (editingId && defaultsError)) && (
            <p role="alert" className="px-5 text-sm text-destructive">
              Funzioni non disponibili. Riapri il piano per riprovare.
            </p>
          )}
          <DialogFooter className="flex-row justify-end gap-2 shrink-0 border-t p-4">
            <Button variant="outline" onClick={() => setDialogOpen(false)}>
              Annulla
            </Button>
            {/* finché le funzionalità del piano non sono lette, salvare le scriverebbe sbagliate */}
            <Button
              onClick={handleSave}
              disabled={
                monthly === null ||
                busy ||
                invalidCost ||
                annual === null ||
                saveMutation.isPending ||
                flagsLoading ||
                flagsError ||
                (!!editingId && (caricoDefaults || defaultsError))
              }
            >
              {saveMutation.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {editingId ? "Salva Modifiche" : "Crea Piano"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={!!daDisattivare}
        onOpenChange={(o) => {
          if (!o) setDaDisattivare(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Disattivare il piano «{daDisattivare?.name}»?</AlertDialogTitle>
            <AlertDialogDescription>
              Non si potrà più scegliere per le aziende nuove né per i cambi di piano.
              {daDisattivare && (companyCounts?.[daDisattivare.id] ?? 0) > 0
                ? ` Le ${companyCounts?.[daDisattivare.id]} aziende che lo usano oggi restano su questo piano finché non le sposti.`
                : " Nessuna azienda lo usa oggi."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (daDisattivare) toggleActiveMutation.mutate({ id: daDisattivare.id, is_active: false });
                setDaDisattivare(null);
              }}
            >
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
              {editingId && companyCounts
                ? "Aziende associate: " + (companyCounts[editingId] ?? 0)
                : "Numero di aziende non disponibile."}
              {pendingSave && (
                <>
                  <br />
                  Mensile · {formatCurrency(form.price_monthly)} → {formatCurrency(pendingSave.price_monthly)}
                  <br />
                  Annuale · {formatCurrency(form.price_yearly)} → {formatCurrency(pendingSave.price_yearly)}
                </>
              )}
              <br />
              Controlla anche limiti e accessi prima di confermare.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setPendingSave(null)}>Annulla</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (pendingSave) saveMutation.mutate(pendingSave);
                setPendingSave(null);
                setConfirmSaveOpen(false);
              }}
            >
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
    </div>
  );
}
