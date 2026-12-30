import { FreeMetrics } from "@/components/billing/FreeMetrics";
import { Fragment, useRef, useEffect, useState, useMemo, type ReactNode } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Avviso } from "@/components/admin/ai-shared/Pezzi";
import { modifichePiano, type DatiPiano } from "@/lib/modifichePiano";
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

function Sezione({ titolo, nota, children }: { titolo: string; nota?: string; children: ReactNode }) {
  return <section className="space-y-3"><div><h3 className="text-sm font-semibold">{titolo}</h3>{nota && <p className="text-xs text-muted-foreground">{nota}</p>}</div>{children}</section>;
}
function Campo({ id, nome, aiuto, children }: { id: string; nome: string; aiuto?: string; children: ReactNode }) {
  return <div className="space-y-1"><Label htmlFor={id} className="text-xs">{nome}</Label>{children}{aiuto && <p className="text-xs text-muted-foreground">{aiuto}</p>}</div>;
}
function Interruttore({ id, nome, aiuto, acceso, onCambia }: { id: string; nome: string; aiuto: string; acceso: boolean; onCambia: (v: boolean) => void }) {
  return <div className="flex items-start gap-3"><Switch id={id} checked={acceso} onCheckedChange={onCambia} className="mt-0.5" /><div><Label htmlFor={id} className="cursor-pointer text-sm">{nome}</Label><p className="text-xs text-muted-foreground">{aiuto}</p></div></div>;
}
const STATO_FUNZIONE = { disabled: "spenta", preview: "demo", enabled: "accesa" } as const;
const PESO_FUNZIONE = { disabled: 0, preview: 1, enabled: 2 } as const;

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
  if (!cleanSlug) errors.push("Il codice interno del piano è obbligatorio.");
  if (!Number.isFinite(plan.price_monthly) || plan.price_monthly < 0) errors.push("Il prezzo mensile non può essere negativo.");
  if (!Number.isFinite(plan.price_yearly) || plan.price_yearly < 0) errors.push("Il prezzo annuale non può essere negativo.");
  if (!Number.isInteger(plan.max_orders) || plan.max_orders < -1) errors.push("Il limite ordini deve essere -1 oppure un numero positivo.");
  if (!Number.isInteger(plan.max_users) || plan.max_users < -1) errors.push("Il limite utenti deve essere -1 oppure un numero positivo.");
  if (!Number.isInteger(plan.max_storage_mb) || plan.max_storage_mb < 0) errors.push("Lo spazio non può essere negativo.");
  if (!Number.isInteger(plan.trial_days) || plan.trial_days < 0 || plan.trial_days > 365) errors.push("La prova deve durare tra 0 e 365 giorni.");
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
        .select("id,name,slug,description,price_monthly,price_yearly,max_orders,max_users,max_storage_mb,features,is_active,position,created_at,included_modules,trial_days,produttore_id,is_full_plan")
        .is("produttore_id", null)
        .order("position", { ascending: true });
      if (error) throw error;
      return data;
    },
    staleTime: 2 * 60 * 1000,
  });

  // v8.6.77 — Lista flag piattaforma per il selettore tri-state nel dialog
  const { data: platformFlags = [], isLoading: caricoFlag, isError: erroreFlag } = useQuery({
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
  const { data: existingDefaults = [], isLoading: caricoDefaults, isError: erroreDefaults } = useQuery({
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

  const { data: companyCounts, refetch: rileggiConteggi } = useQuery({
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

  const { data: ricavi, isError: erroreRicavi, refetch: rileggiRicavi } = useQuery({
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

  const planRevenue = useMemo(() => ricavi ?? {}, [ricavi]);
  const funzioniNonLette = erroreFlag || erroreDefaults;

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
        throw new Error("Esiste già un piano con questo codice interno: scegline un altro.");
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
    richiestaPiano.current++;
    setCollegamenti(null);
    setEditingId(null);
    setForm({ ...emptyForm, position: (plans?.length || 0) + 1 });
    setFeaturesText("");
    setDialogOpen(true);
  };

  // Le chiavi di collegamento servono solo durante la modifica. Se non si
  // leggono, non aprire un modulo con valori vuoti che le sovrascriverebbe.
  const richiestaPiano = useRef(0);
  const [collegamenti, setCollegamenti] = useState<Pick<typeof emptyForm, "stripe_product_id" | "stripe_price_monthly_id" | "stripe_price_yearly_id"> | null>(null);
  const openEdit = async (riga: NonNullable<typeof plans>[0]) => {
    const n = ++richiestaPiano.current;
    const { data, error } = await supabase.from("subscription_plans")
      .select("stripe_product_id,stripe_price_monthly_id,stripe_price_yearly_id")
      .eq("id", riga.id).is("produttore_id", null).single();
    if (n !== richiestaPiano.current) return;
    if (error || !data) {
      toast({ title: "Errore", description: "Impossibile leggere i collegamenti del piano. Riprova.", variant: "destructive" });
      return;
    }
    const plan = { ...riga, ...data };
    setCollegamenti({stripe_product_id: data.stripe_product_id ?? "", stripe_price_monthly_id: data.stripe_price_monthly_id ?? "", stripe_price_yearly_id: data.stripe_price_yearly_id ?? ""});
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

  useEffect(() => () => { richiestaPiano.current++; }, [user?.id]);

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

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pianoOriginale = editingId ? (plans as any[] | undefined)?.find((p) => p.id === editingId) ?? null : null;
  // Senza conteggio non si sa: «—», non zero. Un piano assente dall'elenco letto ha davvero zero aziende.
  const aziendeInModifica = editingId && companyCounts ? companyCounts[editingId] ?? 0 : null;
  const pagantiInModifica = editingId && ricavi ? ricavi[editingId]?.payingCompanies ?? 0 : null;
  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);
  const [pendingSave, setPendingSave] = useState<(PlanForm & { id?: string }) | null>(null);

  function differenze(nuovo: PlanForm) {
    if (!pianoOriginale) return [];
    const o = { ...pianoOriginale, ...collegamenti };
    const prima: DatiPiano = {
      ...o, description: o.description || "", trial_days: o.trial_days ?? 31, is_full_plan: o.is_full_plan === true,
      features: Array.isArray(o.features) ? o.features : [], included_modules: Array.isArray(o.included_modules) ? o.included_modules : ALL_MODULES.map((m) => m.key),
      stripe_product_id: o.stripe_product_id || "", stripe_price_monthly_id: o.stripe_price_monthly_id || "", stripe_price_yearly_id: o.stripe_price_yearly_id || "",
    };
    return modifichePiano(prima, { ...nuovo, name: nuovo.name.trim(), description: nuovo.description.trim() }, {
      aziende: aziendeInModifica,
      nomeModulo: (k) => ALL_MODULES.find((m) => m.key === k)?.label ?? k,
      funzioni: platformFlags.map((f) => {
        const a = statoIniziale[f.key] ?? "disabled", b = featureDefaults[f.key] ?? "disabled";
        return { nome: f.name, prima: STATO_FUNZIONE[a], dopo: STATO_FUNZIONE[b], toglie: PESO_FUNZIONE[b] < PESO_FUNZIONE[a] };
      }),
    });
  }
  const modifiche = pendingSave ? differenze(pendingSave) : [];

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

    // Chi ha già il piano (o non si sa se qualcuno ce l'ha) e chi paga su Stripe: prima si legge cosa cambia.
    const cambia = differenze(payload);
    if (editingId && cambia.length > 0 && (aziendeInModifica !== 0 || cambia.some((g) => g.id === "prezzo"))) {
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
      <p><b className="font-medium">Moduli:</b> {moduli.length ? moduli.map((m) => m.label).join(", ") : <span className="text-muted-foreground">nessuno: il piano dà solo vendite, marketing o singole funzioni</span>}</p>
      {features.length > 0 && <p><b className="font-medium">Comprende:</b> {features.join(" · ")}</p>}
    </div>
  );
  const tinta = (attivo: boolean) => (attivo ? "text-emerald-700 dark:text-emerald-400" : "text-muted-foreground");

  return (
    <>
      <ComandiPagina nuovo={{ etichetta: "Nuovo piano", breve: "Piano", onClick: openCreate }} />

      {import.meta.env.VITE_FREE_SIGNUP === "true" && <FreeMetrics />}
      <NumeriPagina titolo="Piani" icona={Package} numeri={[
        { nome: "Attivi", valore: stats.activePlans, dettaglio: `${stats.inactivePlans} ${stats.inactivePlans === 1 ? "disattivo" : "disattivi"} su ${stats.totalPlans}` },
        { nome: "Aziende con accesso", icona: Building2, valore: ricavi || companyCounts ? stats.subscribedCompanies : "—" },
        { nome: "Aziende paganti", icona: Users, valore: ricavi ? stats.payingCompanies : "—" },
        { nome: "Al mese, a listino", icona: TrendingUp, valore: ricavi ? formatCurrency(stats.paidMrr) : "—", spiega: "Aziende paganti per il prezzo del loro piano. In «Ricavi» si contano anche i prezzi personalizzati e gli abbonamenti annuali: può essere diverso", to: "/admin/fatturato" },
      ]} />

      {erroreRicavi && (
        <Avviso critico azioni={<Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => { void rileggiRicavi(); void rileggiConteggi(); }}>Riprova</Button>}>Non so quante aziende hanno ogni piano: i numeri mancanti sono segnati con «—».</Avviso>
      )}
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
                    <span className={tinta(r.plan.is_active)}>{r.plan.is_active ? "Attivo" : "Disattivo"}</span> · {formatCurrency(r.plan.price_yearly)}/anno · {companyCounts || ricavi ? r.usage.assignedCompanies : "—"} aziende · {ricavi ? r.usage.payingCompanies : "—"} paganti
                    {r.usage.complimentaryCompanies > 0 && <> · {r.usage.complimentaryCompanies} non paganti</>} · {ricavi ? formatCurrency(r.usage.paidMrr) : "—"} al mese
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
                  <TableHead className="text-right">Aziende</TableHead>
                  <TableHead className="text-right">Paganti</TableHead>
                  <TableHead className="text-right" title="Accessi attivi che non pagano">Non paganti</TableHead>
                  <TableHead className="text-right" title="Paganti per il prezzo di listino">Entra al mese</TableHead>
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
                        <TableCell className="text-right tabular-nums">{companyCounts || ricavi ? usage.assignedCompanies : "—"}</TableCell>
                        <TableCell className="text-right tabular-nums">{ricavi ? usage.payingCompanies : "—"}</TableCell>
                        <TableCell className={cn("text-right tabular-nums", usage.complimentaryCompanies > 0 && "font-medium text-orange-700 dark:text-orange-300")}>{ricavi ? usage.complimentaryCompanies : "—"}</TableCell>
                        <TableCell className="text-right tabular-nums">{ricavi ? formatCurrency(usage.paidMrr) : "—"}</TableCell>
                        <TableCell className="text-right tabular-nums">{limite(plan.max_orders)}</TableCell>
                        <TableCell className="text-right tabular-nums">{limite(plan.max_users)}</TableCell>
                        <TableCell className="text-right tabular-nums">{spazio(plan.max_storage_mb)}</TableCell>
                        <TableCell>{prova(plan.trial_days)}</TableCell>
                        <TableCell className="text-right tabular-nums" title={moduli.map((m) => m.label).join(", ") || "Nessun modulo"}>{moduli.length}</TableCell>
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

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="flex max-h-[90dvh] max-w-3xl flex-col gap-0 p-0">
          <DialogHeader className="border-b px-4 py-3 text-left sm:px-5">
            <DialogTitle>{editingId ? `Modifica ${pianoOriginale?.name ?? "piano"}` : "Nuovo piano"}</DialogTitle>
            <DialogDescription>
              {!editingId ? "Compare subito tra i piani che si possono assegnare, se è attivo."
                : aziendeInModifica == null ? "Non so quante aziende lo usano: la lettura non è riuscita."
                : aziendeInModifica === 0 ? "Nessuna azienda lo usa adesso."
                : `Lo ${aziendeInModifica === 1 ? "usa 1 azienda" : `usano ${aziendeInModifica} aziende`}${pagantiInModifica == null ? "" : `, ${pagantiInModifica} ${pagantiInModifica === 1 ? "paga" : "pagano"}`}. Prima di salvare vedi cosa cambia per loro.`}
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4 sm:px-5">
            <Sezione titolo="Come si presenta">
              <div className="grid gap-3 sm:grid-cols-2">
                <Campo id="piano-nome" nome="Nome"><Input id="piano-nome" className="h-9" value={form.name} onChange={(e) => handleNameChange(e.target.value)} placeholder="Es. Pro" /></Campo>
                <Campo id="piano-codice" nome="Codice interno" aiuto="Lo usa il programma per riconoscere il piano: meglio non cambiarlo"><Input id="piano-codice" className="h-9" value={form.slug} onChange={(e) => setForm({ ...form, slug: slugifyPlan(e.target.value) })} placeholder="Es. pro" /></Campo>
              </div>
              <Campo id="piano-descrizione" nome="Descrizione"><Textarea id="piano-descrizione" rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></Campo>
              <Campo id="piano-voci" nome="Voci mostrate, una per riga"><Textarea id="piano-voci" value={featuresText} onChange={(e) => setFeaturesText(e.target.value)} placeholder={"Gestione ordini\nSupporto prioritario"} rows={3} /></Campo>
              <div className="grid items-end gap-3 sm:grid-cols-2">
                <Campo id="piano-posizione" nome="Posizione nell'elenco"><Input id="piano-posizione" className="h-9" type="number" min="0" value={form.position} onChange={(e) => setForm({ ...form, position: parseNumberInput(e.target.value, 0) })} /></Campo>
                <Interruttore id="piano-attivo" nome="Si può scegliere" aiuto="Spento: chi ce l'ha lo tiene, gli altri non lo vedono" acceso={form.is_active} onCambia={(v) => setForm({ ...form, is_active: v })} />
              </div>
            </Sezione>

            <Sezione titolo="Prezzo" nota="Chi paga già con Stripe tiene il prezzo del suo abbonamento.">
              <div className="grid gap-3 sm:grid-cols-3">
                <Campo id="piano-mese" nome="Al mese, €"><Input id="piano-mese" className="h-9" type="number" min="0" step="0.01" value={form.price_monthly} onChange={(e) => setForm({ ...form, price_monthly: parseNumberInput(e.target.value, 0) })} /></Campo>
                <Campo id="piano-anno" nome="All'anno, €"><Input id="piano-anno" className="h-9" type="number" min="0" step="0.01" value={form.price_yearly} onChange={(e) => setForm({ ...form, price_yearly: parseNumberInput(e.target.value, 0) })} /></Campo>
                <Campo id="piano-prova" nome="Giorni di prova" aiuto="Per le aziende nuove"><Input id="piano-prova" className="h-9" type="number" min="0" max="365" value={form.trial_days} onChange={(e) => setForm({ ...form, trial_days: parseNumberInput(e.target.value, 0) })} /></Campo>
              </div>
              {(form.stripe_price_monthly_id || form.stripe_price_yearly_id) && (
                <Avviso>Questo piano ha un prezzo registrato su Stripe: chi si abbona paga quello, non il prezzo scritto qui. Se cambi il prezzo, cambialo anche su Stripe.</Avviso>
              )}
              <details>
                <summary className="cursor-pointer text-xs font-medium text-muted-foreground">Collegamento a Stripe{form.stripe_product_id || form.stripe_price_monthly_id || form.stripe_price_yearly_id ? " · collegato" : " · non collegato"}</summary>
                <div className="mt-2 grid gap-3 sm:grid-cols-3">
                  <Campo id="piano-stripe-prodotto" nome="Prodotto"><Input id="piano-stripe-prodotto" className="h-9" value={form.stripe_product_id} onChange={(e) => setForm({ ...form, stripe_product_id: e.target.value })} placeholder="prod_…" /></Campo>
                  <Campo id="piano-stripe-mese" nome="Prezzo mensile"><Input id="piano-stripe-mese" className="h-9" value={form.stripe_price_monthly_id} onChange={(e) => setForm({ ...form, stripe_price_monthly_id: e.target.value })} placeholder="price_…" /></Campo>
                  <Campo id="piano-stripe-anno" nome="Prezzo annuale"><Input id="piano-stripe-anno" className="h-9" value={form.stripe_price_yearly_id} onChange={(e) => setForm({ ...form, stripe_price_yearly_id: e.target.value })} placeholder="price_…" /></Campo>
                </div>
              </details>
            </Sezione>

            <Sezione titolo="Limiti" nota="Valgono da subito per tutte le aziende del piano. -1 vuol dire illimitati.">
              <div className="grid gap-3 sm:grid-cols-3">
                <Campo id="piano-ordini" nome="Ordini"><Input id="piano-ordini" className="h-9" type="number" value={form.max_orders} onChange={(e) => setForm({ ...form, max_orders: parseNumberInput(e.target.value, -1) })} /></Campo>
                <Campo id="piano-utenti" nome="Utenti"><Input id="piano-utenti" className="h-9" type="number" value={form.max_users} onChange={(e) => setForm({ ...form, max_users: parseNumberInput(e.target.value, -1) })} /></Campo>
                <Campo id="piano-spazio" nome="Spazio, MB" aiuto={form.max_storage_mb >= 1024 ? `Sono ${Math.round(form.max_storage_mb / 1024)} GB` : undefined}><Input id="piano-spazio" className="h-9" type="number" value={form.max_storage_mb} onChange={(e) => setForm({ ...form, max_storage_mb: parseNumberInput(e.target.value, 500) })} /></Campo>
              </div>
            </Sezione>

            <Sezione titolo={`Moduli inclusi · ${form.included_modules.length} su ${ALL_MODULES.length}`}>
              <ul className="grid gap-x-6 sm:grid-cols-2">
                {ALL_MODULES.map((mod) => (
                  <li key={mod.key} className="flex items-center justify-between gap-3 border-b py-1.5">
                    <Label htmlFor={`modulo-${mod.key}`} className="flex min-w-0 cursor-pointer items-center gap-2 text-sm font-normal"><mod.icon aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />{mod.label}</Label>
                    <Switch id={`modulo-${mod.key}`} checked={form.included_modules.includes(mod.key)}
                      onCheckedChange={(checked) => setForm({ ...form, included_modules: checked ? [...form.included_modules, mod.key] : form.included_modules.filter((k) => k !== mod.key) })} />
                  </li>
                ))}
              </ul>
              <Interruttore id="piano-completo" nome="Nascondi la scritta DEMO" aiuto="Acceso: il cliente vede tutti i moduli senza scritta. Spento: quelli esclusi restano nel menu con «DEMO», per invogliare a passare a un piano più alto"
                acceso={form.is_full_plan} onCambia={(v) => setForm({ ...form, is_full_plan: v })} />
            </Sezione>

            <Sezione titolo="Funzioni" nota="Spenta: non si vede. Demo: si vede ma non si usa. Accesa: si usa.">
              {funzioniNonLette ? <Avviso critico>Le funzioni del piano non sono state lette. Chiudi e riapri la finestra prima di salvare.</Avviso>
                : platformFlags.length === 0 ? <p className="text-xs text-muted-foreground">Nessuna funzione configurata.</p>
                : [...new Set(platformFlags.map((f) => f.category || "Altro"))].map((categoria) => (
                  <div key={categoria}>
                    <p className="pb-1 text-xs font-semibold text-muted-foreground">{categoria}</p>
                    <ul>
                      {platformFlags.filter((f) => (f.category || "Altro") === categoria).map((flag) => (
                        <li key={flag.key} className="flex items-center justify-between gap-3 border-b py-1.5">
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm" title={flag.name}>{flag.name}{flag.is_beta && <span className="text-xs text-orange-700 dark:text-orange-300"> · in prova</span>}</span>
                            {flag.description && <span className="block truncate text-xs text-muted-foreground" title={flag.description}>{flag.description}</span>}
                          </span>
                          <Select value={featureDefaults[flag.key] ?? "disabled"} onValueChange={(v) => setFeatureDefaults((prev) => ({ ...prev, [flag.key]: v as PlanFeatureAccess }))}>
                            <SelectTrigger aria-label={flag.name} className="h-8 w-28 shrink-0 text-xs"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="disabled">Spenta</SelectItem>
                              <SelectItem value="preview" disabled={!(flag.supports_preview ?? true)}>Demo{flag.supports_preview === false ? " (non c'è: costa a ogni uso)" : ""}</SelectItem>
                              <SelectItem value="enabled">Accesa</SelectItem>
                            </SelectContent>
                          </Select>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
            </Sezione>
          </div>

          <DialogFooter className="border-t px-4 py-3 max-sm:!mx-0 max-sm:!px-4 sm:px-5">
            <Button variant="outline" onClick={() => setDialogOpen(false)}>Annulla</Button>
            {/* finché le funzioni del piano non sono lette, salvare le scriverebbe sbagliate */}
            <Button onClick={handleSave} disabled={saveMutation.isPending || caricoFlag || funzioniNonLette || (!!editingId && caricoDefaults)}>
              {saveMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {editingId ? "Controlla e salva" : "Crea piano"}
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
              {!companyCounts ? " Quante aziende lo usano non è stato letto: chi ce l'ha resta su questo piano finché non lo sposti."
                : (daDisattivare && (companyCounts[daDisattivare.id] ?? 0) > 0)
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

      <AlertDialog open={confirmSaveOpen} onOpenChange={setConfirmSaveOpen}>
        <AlertDialogContent className="flex max-h-[90dvh] max-w-xl flex-col">
          <AlertDialogHeader>
            <AlertDialogTitle>Cosa cambia in «{pianoOriginale?.name}»</AlertDialogTitle>
            <AlertDialogDescription>
              {aziendeInModifica == null ? "Il numero di aziende che lo usano non è stato letto: potrebbero essercene di paganti."
                : aziendeInModifica === 0 ? "Nessuna azienda lo usa adesso."
                : <>Lo {aziendeInModifica === 1 ? "usa" : "usano"} <b className="text-foreground">{aziendeInModifica} {aziendeInModifica === 1 ? "azienda" : "aziende"}</b>{pagantiInModifica != null && <>, <b className="text-foreground">{pagantiInModifica}</b> {pagantiInModifica === 1 ? "paga" : "pagano"}</>}.</>}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="min-h-0 space-y-3 overflow-y-auto text-sm">
            {modifiche.map((g) => (
              <section key={g.id} className="border-t pt-2">
                <h3 className="font-semibold">{g.titolo}</h3>
                <ul className="my-1 space-y-0.5">
                  {g.voci.map((v) => (
                    <li key={v.nome} className="flex flex-wrap justify-between gap-x-4"><span>{v.nome}</span><span className="tabular-nums"><span className="text-muted-foreground">{v.prima}</span> → <b className={cn("font-medium", v.toglie && "text-destructive")}>{v.dopo}</b></span></li>
                  ))}
                </ul>
                <p className="text-xs text-muted-foreground">{g.nota}</p>
              </section>
            ))}
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setPendingSave(null)}>Torna alla modifica</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (pendingSave) saveMutation.mutate(pendingSave); setPendingSave(null); setConfirmSaveOpen(false); }}>Salva</AlertDialogAction>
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
