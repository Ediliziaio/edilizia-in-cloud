import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Loader2, Search, Eye, Bot, MessageCircle, BarChart3, MessageSquare,
  Cpu, Mail, Zap, Percent, Plus, Pencil, Trash2, Flag, Users2, Sparkles,
  AlertCircle,
} from "lucide-react";
import { toast } from "sonner";
import { useCallback, useEffect, useState, useMemo } from "react";
import { cn } from "@/lib/utils";
import {
  accessoEffettivo, CATEGORIE_FUNZIONALITA, eccezioneScaduta as isOverrideExpired, livelloDi, nomeCategoria,
  type AccessoEffettivo, type LivelloAccesso,
} from "@/lib/admin/funzionalitaEffettive";
import { fineGiornata, perInputData } from "@/lib/admin/dataOraLocale";

const ICON_MAP: Record<string, React.ElementType> = {
  Bot, MessageCircle, BarChart3, MessageSquare, Cpu, Mail, Zap,
};

const ICON_OPTIONS = ["Bot", "MessageCircle", "BarChart3", "MessageSquare", "Cpu", "Mail", "Zap"] as const;
// Nell'elenco delle scelte ogni nome compare una volta sola (operativo e operativa sono la stessa voce).
const CATEGORY_OPTIONS = Object.keys(CATEGORIE_FUNZIONALITA)
  .filter((cat, i, tutte) => tutte.findIndex((c) => nomeCategoria(c) === nomeCategoria(cat)) === i);
const NOMI_CATEGORIE = [...new Set(Object.values(CATEGORIE_FUNZIONALITA))];
const NOME_LIVELLO: Record<LivelloAccesso, string> = { enabled: "attiva", preview: "in anteprima", disabled: "non attiva" };
const QUERY_PAGE_SIZE = 500;

async function readCatalogPages<T>(loadPage: (from: number, to: number) =>
  PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const result: T[] = [];
  for (let from = 0; ; from += QUERY_PAGE_SIZE) {
    const { data, error } = await loadPage(from, from + QUERY_PAGE_SIZE - 1);
    if (error) throw error;
    if (!data?.length) return result;
    result.push(...data);
    if (data.length < QUERY_PAGE_SIZE) return result;
  }
}

interface FlagForm {
  id?: string;
  key: string;
  name: string;
  description: string;
  category: string;
  icon: string;
  is_beta: boolean;
  default_value: boolean;
  plans_included: string[];
  price_per_month: string;
  sort_order: number;
}

interface FlagRow {
  id: string;
  key: string;
  name: string;
  icon: string | null;
  category: string;
  description: string | null;
  is_beta: boolean;
  default_value: boolean;
  plans_included: string[] | null;
  price_per_month: number | null;
  sort_order: number;
  supports_preview: boolean;
}

interface CompanyRow {
  id: string;
  name: string;
  subscription_plan_id: string | null;
}

interface PlanRuleRow {
  id: string;
  plan_id: string;
  feature_key: string;
  access_level: string | null;
  is_enabled: boolean | null;
}

/** Quante aziende hanno davvero la funzionalità, e da dove arriva. */
interface Copertura {
  attive: number;
  anteprima: number;
  daEccezione: number;
  daPiano: number;
  daBase: number;
}

interface OverrideRow {
  id: string;
  company_id: string;
  feature_key: string;
  is_enabled: boolean | null;
  access_level: string | null;
  limit_value: number | null;
  price_override: number | null;
  expires_at: string | null;
  updated_at: string | null;
}

interface RolloutPreview {
  flagKey: string;
  pct: number;
  toEnable: string[];
  excludedCount: number;
  excludedWithOverrides: OverrideRow[];
  excludedCustomCount: number;
  includedAccessChanges: number;
}

interface PlanSlugRow {
  id: string;
  name: string;
  slug: string;
}

const EMPTY_FLAG_FORM: FlagForm = {
  key: "",
  name: "",
  description: "",
  category: "core",
  icon: "Zap",
  is_beta: false,
  default_value: false,
  plans_included: [],
  price_per_month: "",
  sort_order: 0,
};

export default function FeatureFlags() {
  const queryClient = useQueryClient();
  const [catalogTime, setCatalogTime] = useState(() => Date.now());
  useEffect(() => {
    const interval = window.setInterval(() => setCatalogTime(Date.now()), 60_000);
    return () => window.clearInterval(interval);
  }, []);
  const [dialogFlagKey, setDialogFlagKey] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [flagsSearch, setFlagsSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [defaultConfirm, setDefaultConfirm] = useState<{ flag: FlagRow; value: boolean } | null>(null);
  const [statusFilter, setStatusFilter] = useState("all");
  const [bulkConfirm, setBulkConfirm] = useState<{ flagKey: string; flagName: string; value: boolean; enableCount: number; disableCount: number } | null>(null);
  const [rolloutPct, setRolloutPct] = useState<number>(0);
  const [rolloutConfirm, setRolloutConfirm] = useState<RolloutPreview | null>(null);
  const [expandedCompany, setExpandedCompany] = useState<string | null>(null);

  // CRUD state
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editingFlag, setEditingFlag] = useState<FlagForm>(EMPTY_FLAG_FORM);
  const [deleteConfirmFlag, setDeleteConfirmFlag] = useState<{ id: string; key: string; name: string; overridesCount: number } | null>(null);

  // Fetch flags
  const { data: flags = [], isLoading: flagsLoading, isError: flagsError, refetch: reloadFlags } = useQuery<FlagRow[]>({
    queryKey: queryKeys.admin.featureFlags,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("platform_feature_flags")
        .select("id, key, name, icon, category, description, is_beta, default_value, plans_included, price_per_month, sort_order, supports_preview")
        .order("sort_order");
      if (error) throw error;
      return (data ?? []) as FlagRow[];
    },
    staleTime: 5 * 60 * 1000,
  });

  const { data: companies = [], isLoading: companiesLoading, isError: companiesError, refetch: reloadCompanies } = useQuery<CompanyRow[]>({
    queryKey: [...queryKeys.admin.ffCompanies, "catalogo-con-piano"],
    queryFn: () => readCatalogPages<CompanyRow>((from, to) => supabase.from("companies")
      .select("id, name, subscription_plan_id").order("name").order("id").range(from, to)),
    staleTime: 10 * 60 * 1000,
  });

  const { data: plans = [], isLoading: plansLoading, isError: plansError, refetch: reloadPlans } = useQuery<PlanSlugRow[]>({
    queryKey: ["admin-plans-slugs"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("subscription_plans")
        .select("id, name, slug")
        .order("position");
      if (error) throw error;
      return (data ?? []) as PlanSlugRow[];
    },
    staleTime: 10 * 60 * 1000,
  });

  // Le impostazioni dei piani vincono su «piani inclusi» e su «attiva di base»:
  // senza leggerle il catalogo racconta una cosa e le aziende ne vedono un'altra.
  const { data: planRules = [], isLoading: planRulesLoading, isError: planRulesError, refetch: reloadPlanRules } = useQuery<PlanRuleRow[]>({
    queryKey: [queryKeys.admin.planFeatureDefaults("")[0], "tutti-i-piani"],
    queryFn: () => readCatalogPages<PlanRuleRow>((from, to) => supabase.from("plan_feature_defaults")
      .select("id, plan_id, feature_key, access_level, is_enabled").order("id").range(from, to)),
    staleTime: 60 * 1000,
  });

  const { data: allOverrides = [], isLoading: overridesLoading, isError: overridesError, refetch: reloadOverrides } = useQuery<OverrideRow[]>({
    queryKey: [...queryKeys.admin.featureOverrides, "catalogo-completo"],
    queryFn: () => readCatalogPages<OverrideRow>((from, to) => supabase.from("company_feature_overrides")
      .select("id, company_id, feature_key, is_enabled, access_level, limit_value, price_override, expires_at, updated_at")
      .order("feature_key").order("company_id").range(from, to)),
    staleTime: 5 * 60 * 1000,
  });

  // Lookup O(1) dell'override completo per (flag, company): serve al controllo
  // tri-stato e ai campi avanzati (limite/prezzo/scadenza) nel dialog per-azienda.
  const overrideByFlagCompany = useMemo(() => {
    const m = new Map<string, OverrideRow>();
    for (const o of allOverrides) m.set(`${o.feature_key}::${o.company_id}`, o);
    return m;
  }, [allOverrides]);

  const pianiPerId = useMemo(() => new Map(plans.map((p) => [p.id, p])), [plans]);
  const nomePiano = useMemo(() => new Map(plans.map((p) => [p.slug, p.name])), [plans]);
  const regolePiano = useMemo(
    () => new Map(planRules.map((regola) => [`${regola.feature_key}::${regola.plan_id}`, regola])),
    [planRules],
  );

  const accessoAzienda = useCallback((flag: FlagRow, company: CompanyRow): AccessoEffettivo => accessoEffettivo({
    flag,
    eccezione: overrideByFlagCompany.get(`${flag.key}::${company.id}`),
    regolaPiano: company.subscription_plan_id ? regolePiano.get(`${flag.key}::${company.subscription_plan_id}`) : null,
    pianoSlug: company.subscription_plan_id ? pianiPerId.get(company.subscription_plan_id)?.slug : null,
    adesso: catalogTime,
  }), [overrideByFlagCompany, regolePiano, pianiPerId, catalogTime]);

  const coperturaPerFlag = useMemo(() => {
    const m = new Map<string, Copertura>();
    for (const flag of flags) {
      const c: Copertura = { attive: 0, anteprima: 0, daEccezione: 0, daPiano: 0, daBase: 0 };
      for (const company of companies) {
        const { livello, fonte } = accessoAzienda(flag, company);
        if (livello === "preview") c.anteprima++;
        if (livello !== "enabled") continue;
        c.attive++;
        if (fonte === "eccezione") c.daEccezione++;
        else if (fonte === "piano") c.daPiano++;
        else c.daBase++;
      }
      m.set(flag.key, c);
    }
    return m;
  }, [flags, companies, accessoAzienda]);

  // «Attiva di base» tocca solo chi non ha né eccezione né piano che decide.
  const aziendeToccateDalBase = (flag: FlagRow) =>
    companies.filter((company) => accessoAzienda(flag, company).fonte === "base").length;

  const overrideCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of allOverrides) counts.set(row.feature_key, (counts.get(row.feature_key) ?? 0) + 1);
    return counts;
  }, [allOverrides]);

  const globalStats = useMemo(() => ({
    totalFlags: flags.length,
    flagsWithOverrides: flags.filter((flag) => overrideCounts.has(flag.key)).length,
    defaultOnCount: flags.filter((flag) => flag.default_value).length,
    betaFlagsCount: flags.filter((flag) => flag.is_beta).length,
    byCategory: flags.reduce((counts, flag) => {
      const nome = nomeCategoria(flag.category);
      counts[nome] = (counts[nome] ?? 0) + 1;
      return counts;
    }, {} as Record<string, number>),
  }), [flags, overrideCounts]);
  const catalogError = flagsError || companiesError || overridesError || plansError || planRulesError;
  const isInitialLoading = flagsLoading || companiesLoading || overridesLoading || plansLoading || planRulesLoading;

  const confirmBulk = (flag: FlagRow, enable: boolean) => {
    setBulkConfirm({
      flagKey: flag.key, flagName: flag.name, value: enable,
      enableCount: companies.length - (coperturaPerFlag.get(flag.key)?.daEccezione ?? 0),
      disableCount: overrideCounts.get(flag.key) ?? 0,
    });
  };

  const enableOverride = (flagKey: string, companyId: string) => {
    const current = overrideByFlagCompany.get(`${flagKey}::${companyId}`);
    return {
      company_id: companyId, feature_key: flagKey, access_level: "enabled" as const, is_enabled: true,
      expires_at: current && !isOverrideExpired(current) ? current.expires_at : null,
    };
  };

  // Svuota le cache per azienda. queryKeys.featureFlags.companyOverrides(undefined)
  // produce ["company-feature-overrides", undefined], che NON combacia con
  // ["company-feature-overrides", "<id>"]: le cache delle singole aziende
  // restavano vecchie. Si invalida il prefisso (solo il primo elemento).
  const invalidaCacheAziende = () => {
    queryClient.invalidateQueries({ queryKey: [queryKeys.featureFlags.companyOverrides(undefined)[0]] });
    queryClient.invalidateQueries({ queryKey: [queryKeys.featureFlags.companyResolved(undefined)[0]] });
    queryClient.invalidateQueries({ queryKey: [queryKeys.admin.companyFeatureOverrides("")[0]] });
  };

  // Toggle default value
  const toggleDefaultMutation = useMutation({
    mutationFn: async ({ flagId, value }: { flagId: string; value: boolean }) => {
      const { error } = await supabase
        .from("platform_feature_flags")
        .update({ default_value: value })
        .eq("id", flagId);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.featureFlags });
      queryClient.invalidateQueries({ queryKey: queryKeys.featureFlags.platform });
      invalidaCacheAziende(); // il default cambia le funzioni risolte di ogni azienda
      toast.success("Default aggiornato");
    },
    onError: () => toast.error("Errore nell'aggiornamento"),
  });

  // Stato accesso per-azienda (tri-stato). access_level è la fonte di verità per
  // resolve_company_feature (is_enabled solo COALESCE di fallback), quindi va sempre
  // scritto. "inherit" = nessun override → l'azienda eredita da piano/default.
  const setAccessMutation = useMutation({
    mutationFn: async ({ companyId, flagKey, level }: { companyId: string; flagKey: string; level: "inherit" | "disabled" | "preview" | "enabled" }) => {
      if (level === "inherit") {
        const { error } = await supabase
          .from("company_feature_overrides")
          .delete()
          .eq("company_id", companyId)
          .eq("feature_key", flagKey);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from("company_feature_overrides")
          .upsert(
            {
              company_id: companyId, feature_key: flagKey, access_level: level, is_enabled: level === "enabled",
              ...(isOverrideExpired(overrideByFlagCompany.get(`${flagKey}::${companyId}`) ?? { expires_at: null })
                ? { expires_at: null } : {}),
            },
            { onConflict: "company_id,feature_key" }
          );
        if (error) throw error;
      }
    },
    onSuccess: async (_, vars) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.featureOverrides });
      invalidaCacheAziende();
      toast.success(vars.level === "inherit" ? "Eccezione rimossa: ora decide il piano" : "Accesso aggiornato");
      const { data: { session } } = await supabase.auth.getSession();
      if (session?.user?.id) {
        await supabase.from("admin_audit_log").insert({
          user_id: session.user.id,
          action: "feature_flag_access",
          target_type: "company",
          target_id: vars.companyId,
          details: { feature: vars.flagKey, access_level: vars.level },
        });
      }
    },
    onError: () => toast.error("Errore nell'aggiornamento"),
  });

  // Campi avanzati dell'override (limite, prezzo override, scadenza). Upsert
  // parziale: merge-duplicates aggiorna solo i campi passati, preserva il resto.
  const setOverrideFieldMutation = useMutation({
    mutationFn: async ({ overrideId, patch }: { overrideId: string; patch: { limit_value?: number | null; price_override?: number | null; expires_at?: string | null } }) => {
      const { data, error } = await supabase
        .from("company_feature_overrides")
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq("id", overrideId)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new Error("L’eccezione non esiste più.");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.featureOverrides });
      invalidaCacheAziende();
      toast.success("Eccezione aggiornata");
    },
    onError: (error) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.featureOverrides });
      toast.error(error instanceof Error ? error.message : "Errore nel salvataggio del campo");
    },
  });

  const bulkOverrideMutation = useMutation({
    mutationFn: async ({ flagKey, enabled }: { flagKey: string; enabled: boolean }) => {
      if (enabled) {
        const rows = companies.map((company) => enableOverride(flagKey, company.id));
        const { error } = await supabase
          .from("company_feature_overrides")
          .upsert(rows, { onConflict: "company_id,feature_key" });
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from("company_feature_overrides")
          .delete()
          .eq("feature_key", flagKey);
        if (error) throw error;
      }
    },
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.featureOverrides });
      invalidaCacheAziende();
      toast.success(vars.enabled ? "Attivata per tutte le aziende" : "Eccezioni rimosse da tutte le aziende");
    },
    onError: () => toast.error("Errore nella modifica di tutte le aziende"),
  });

  const previewRollout = (flagKey: string, pct: number): RolloutPreview => {
    const count = Math.round((pct / 100) * companies.length);
    const sorted = [...companies].sort((a, b) => a.name.localeCompare(b.name, "it") || a.id.localeCompare(b.id));
    const toEnable = sorted.slice(0, count).map((company) => company.id);
    const excluded = sorted.slice(count);
    const overrideFor = (companyId: string) => overrideByFlagCompany.get(`${flagKey}::${companyId}`);
    const level = (override: OverrideRow) => override.access_level ?? (override.is_enabled ? "enabled" : "disabled");
    const excludedWithOverrides = excluded
      .map((company) => overrideFor(company.id))
      .filter((override): override is OverrideRow => override !== undefined);
    return {
      flagKey,
      pct,
      toEnable,
      excludedCount: excluded.length,
      excludedWithOverrides,
      excludedCustomCount: excludedWithOverrides.filter((o) =>
        level(o) !== "enabled" || o.limit_value != null || o.price_override != null || o.expires_at != null,
      ).length,
      includedAccessChanges: toEnable.filter((id) => {
        const override = overrideFor(id);
        return override && level(override) !== "enabled";
      }).length,
    };
  };

  const rolloutMutation = useMutation({
    mutationFn: async ({ flagKey, toEnable, excludedWithOverrides }: RolloutPreview) => {
      const { error } = await supabase.rpc("admin_apply_feature_rollout", {
        p_feature_key: flagKey,
        p_enable: toEnable,
        p_remove: excludedWithOverrides.map((override) => ({ ...override })),
      });
      if (error) throw error;
    },
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.featureOverrides });
      invalidaCacheAziende();
      toast.success(`Rollout applicato al ${vars.pct}% delle aziende`);
      setRolloutConfirm(null);
    },
    onError: (error) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.admin.featureOverrides });
      setRolloutConfirm(null);
      if ("code" in error && error.code === "PGRST202") {
        toast.error("La distribuzione richiede l’aggiornamento del database.");
      } else if ("code" in error && (error.code === "PT409" || error.code === "40001")) {
        toast.error("Le eccezioni sono cambiate. Apri una nuova anteprima.");
      } else {
        toast.error("Impossibile confermare la distribuzione. Verifica gli accessi aggiornati.");
      }
    },
  });

  const saveFlagMutation = useMutation({
    mutationFn: async (form: FlagForm) => {
      interface FlagDbRow {
        key: string;
        name: string;
        description: string | null;
        category: string;
        icon: string | null;
        is_beta: boolean;
        default_value: boolean;
        plans_included: string[];
        price_per_month: number | null;
        sort_order: number;
      }
      const payload: FlagDbRow = {
        key: form.key.trim().toLowerCase().replace(/\s+/g, "_"),
        name: form.name.trim(),
        description: form.description.trim() || null,
        category: form.category,
        icon: form.icon || null,
        is_beta: form.is_beta,
        default_value: form.default_value,
        plans_included: form.plans_included,
        price_per_month: form.price_per_month === "" ? null : Number(form.price_per_month),
        sort_order: form.sort_order,
      };
      if (form.id) {
        const { error } = await supabase
          .from("platform_feature_flags")
          .update(payload as never)
          .eq("id", form.id);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from("platform_feature_flags")
          .insert(payload as never);
        if (error) throw error;
      }
    },
    onSuccess: (_, form) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.featureFlags });
      queryClient.invalidateQueries({ queryKey: queryKeys.featureFlags.platform });
      invalidaCacheAziende();
      setEditDialogOpen(false);
      toast.success(form.id ? "Funzionalità aggiornata" : "Funzionalità creata");
    },
    onError: (err: Error) => toast.error(`Errore: ${err.message}`),
  });

  const deleteFlagMutation = useMutation({
    mutationFn: async ({ id, key }: { id: string; key: string }) => {
      const { error } = await supabase
        .from("platform_feature_flags")
        .delete()
        .eq("id", id);
      if (error) throw error;
      // Le regole dei piani spariscono con la funzionalità, le eccezioni delle aziende no
      // (nessuna chiave esterna): rimaste lì continuerebbero a tenerla accesa.
      const { error: erroreEccezioni } = await supabase
        .from("company_feature_overrides")
        .delete()
        .eq("feature_key", key);
      if (erroreEccezioni) toast.warning("Funzionalità eliminata, ma le eccezioni delle aziende sono rimaste.");
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.featureFlags });
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.featureOverrides });
      queryClient.invalidateQueries({ queryKey: queryKeys.featureFlags.platform });
      invalidaCacheAziende();
      setDeleteConfirmFlag(null);
      toast.success("Funzionalità eliminata");
    },
    onError: (err: Error) => toast.error(`Errore: ${err.message}`),
  });

  const openCreateFlag = () => {
    setEditingFlag({ ...EMPTY_FLAG_FORM, sort_order: (flags?.length || 0) + 1 });
    setEditDialogOpen(true);
  };

  const openEditFlag = (flag: FlagRow) => {
    setEditingFlag({
      id: flag.id,
      key: flag.key,
      name: flag.name,
      description: flag.description || "",
      category: flag.category || "core",
      icon: flag.icon || "Zap",
      is_beta: !!flag.is_beta,
      default_value: !!flag.default_value,
      plans_included: Array.isArray(flag.plans_included) ? flag.plans_included : [],
      price_per_month: flag.price_per_month != null ? String(flag.price_per_month) : "",
      sort_order: flag.sort_order ?? 0,
    });
    setEditDialogOpen(true);
  };

  // Filter flags: category + search
  const filteredFlags = useMemo(() => {
    const q = flagsSearch.trim().toLowerCase();
    return flags.filter((f) => {
      if (categoryFilter !== "all" && nomeCategoria(f.category) !== categoryFilter) return false;
      if (statusFilter === "default" && !f.default_value) return false;
      if (statusFilter === "overrides" && !overrideCounts.has(f.key)) return false;
      if (statusFilter === "beta" && !f.is_beta) return false;
      if (!q) return true;
      return (
        f.name.toLowerCase().includes(q) ||
        f.key.toLowerCase().includes(q) ||
        (f.description ?? "").toLowerCase().includes(q)
      );
    });
  }, [flags, categoryFilter, flagsSearch, statusFilter, overrideCounts]);

  const gruppiFlag = useMemo(() => {
    const nomi = [...new Set([...NOMI_CATEGORIE, ...filteredFlags.map((f) => nomeCategoria(f.category))])];
    return nomi
      .map((nome) => ({ nome, flags: filteredFlags.filter((f) => nomeCategoria(f.category) === nome) }))
      .filter((g) => g.flags.length > 0);
  }, [filteredFlags]);

  // Active dialog flag (per-company)
  const activeDialogFlag = useMemo(
    () => flags.find((f) => f.key === dialogFlagKey) ?? null,
    [flags, dialogFlagKey]
  );
  const filteredDialogCompanies = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return companies;
    return companies.filter((c) => c.name.toLowerCase().includes(q));
  }, [companies, searchTerm]);

  return (
    <div className="space-y-4 md:space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Funzionalità azienda</h1>
          <p className="mt-1 text-sm text-muted-foreground">Organizza il catalogo, le funzioni incluse nei piani e le eccezioni per azienda.</p>
        </div>
        <Button onClick={openCreateFlag} className="self-start sm:self-auto" disabled={flagsLoading || flagsError}>
          <Plus className="h-4 w-4 mr-2" />
          Nuova funzionalità
        </Button>
      </div>

      {/* Global stats KPI */}
      {catalogError && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-card p-4">
        <p className="text-sm">Alcuni dati del catalogo non sono disponibili. Le operazioni sulle aziende sono sospese.</p>
        <Button size="sm" variant="outline" onClick={() => { void reloadFlags(); void reloadCompanies(); void reloadOverrides(); void reloadPlans(); void reloadPlanRules(); }}>Riprova</Button>
      </div>}

      {!catalogError && <StatsRow
        loading={isInitialLoading}
        totalFlags={globalStats.totalFlags}
        flagsWithOverrides={globalStats.flagsWithOverrides}
        defaultOnCount={globalStats.defaultOnCount}
        betaFlagsCount={globalStats.betaFlagsCount}
        overridesCount={allOverrides.length}
        totalCompanies={companies.length}
      />}

      {/* Search + Tabs */}
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <div className="relative w-full sm:max-w-xs">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            aria-label="Cerca funzionalità"
            placeholder="Cerca per nome, chiave o descrizione…"
            value={flagsSearch}
            onChange={(e) => setFlagsSearch(e.target.value)}
            className="pl-9 h-9"
          />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="h-9 sm:w-48" aria-label="Filtra per configurazione"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tutte le configurazioni</SelectItem>
            <SelectItem value="default">Attive di base</SelectItem>
            <SelectItem value="overrides">Con eccezioni</SelectItem>
            <SelectItem value="beta">In sperimentazione</SelectItem>
          </SelectContent>
        </Select>
        <Select value={categoryFilter} onValueChange={setCategoryFilter}>
          <SelectTrigger className="h-9 sm:w-60" aria-label="Filtra per categoria"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tutte le categorie ({globalStats.totalFlags})</SelectItem>
            {[...new Set([...NOMI_CATEGORIE, ...Object.keys(globalStats.byCategory)])]
              .filter((nome) => globalStats.byCategory[nome])
              .map((nome) => <SelectItem key={nome} value={nome}>{nome} ({globalStats.byCategory[nome]})</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {!isInitialLoading && !flagsError && flags.length > 0 && (
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {filteredFlags.length} di {flags.length} funzionalità
        </p>
      )}

      {/* Loading skeleton */}
      {isInitialLoading && (
        <div className="space-y-2">
          {[1, 2, 3, 4, 5, 6].map((i) => <Skeleton key={i} className="h-14 rounded-lg" />)}
        </div>
      )}

      {/* Empty state */}
      {!isInitialLoading && !flagsError && flags.length === 0 && (
        <EmptyState onCreate={openCreateFlag} />
      )}

      {/* No results with active filter */}
      {!isInitialLoading && !flagsError && flags.length > 0 && filteredFlags.length === 0 && (
        <Card>
          <CardContent className="py-12 flex flex-col items-center gap-2 text-center">
            <AlertCircle className="h-8 w-8 text-muted-foreground/40" />
            <p className="text-sm font-medium">Nessuna funzionalità corrisponde ai filtri</p>
            <p className="text-xs text-muted-foreground">
              {flagsSearch && `"${flagsSearch}" in ${categoryFilter === "all" ? "tutte le categorie" : `«${categoryFilter}»`}`}
            </p>
            <Button variant="outline" size="sm" className="mt-2" onClick={() => { setFlagsSearch(""); setCategoryFilter("all"); setStatusFilter("all"); }}>
              Azzera filtri
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Righe compatte raggruppate per categoria: 64 voci si leggono scorrendo poco. */}
      <div className="space-y-5">
        {!isInitialLoading && gruppiFlag.map((g) => (
          <section key={g.nome} className="space-y-2">
            <h2 className="text-sm font-semibold text-muted-foreground">
              {g.nome} <span className="font-normal">· {g.flags.length}</span>
            </h2>
            <ul className="divide-y rounded-lg border bg-card">
              {g.flags.map((flag) => (
                <FlagRiga
                  key={flag.id}
                  flag={flag}
                  nomePiano={nomePiano}
                  totalCompanies={companies.length}
                  copertura={catalogError ? null : coperturaPerFlag.get(flag.key) ?? null}
                  companyActionsDisabled={catalogError}
                  onToggleDefault={(value) => setDefaultConfirm({ flag, value })}
                  toggleDefaultPending={toggleDefaultMutation.isPending}
                  onEdit={() => openEditFlag(flag)}
                  onDelete={() =>
                    setDeleteConfirmFlag({
                      id: flag.id,
                      key: flag.key,
                      name: flag.name,
                      overridesCount: overrideCounts.get(flag.key) ?? 0,
                    })
                  }
                  onManageCompanies={() => {
                    const cur = coperturaPerFlag.get(flag.key)?.daEccezione ?? 0;
                    setRolloutPct(companies.length > 0 ? Math.round((cur / companies.length) * 100) : 0);
                    setDialogFlagKey(flag.key);
                  }}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>

      {/* «Attiva di base» vale subito per le aziende in produzione: si conferma sapendo quante tocca. */}
      <AlertDialog open={!!defaultConfirm} onOpenChange={(open) => { if (!open) setDefaultConfirm(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {defaultConfirm?.value ? "Attivare" : "Disattivare"} di base «{defaultConfirm?.flag.name}»?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {defaultConfirm && (() => {
                const toccate = aziendeToccateDalBase(defaultConfirm.flag);
                return toccate === 0
                  ? "Oggi non cambia niente per nessuna azienda: decidono già il piano o un'eccezione. Varrà per i piani senza una loro impostazione."
                  : <><strong>{toccate}</strong> {toccate === 1 ? "azienda" : "aziende"} su {companies.length} {defaultConfirm.value ? "la riceveranno" : "la perderanno"} subito. Le altre seguono il piano o un'eccezione e non cambiano.</>;
              })()}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction
              disabled={catalogError || toggleDefaultMutation.isPending}
              onClick={() => {
                if (defaultConfirm) toggleDefaultMutation.mutate({ flagId: defaultConfirm.flag.id, value: defaultConfirm.value });
              }}
            >
              {defaultConfirm?.value ? "Attiva di base" : "Disattiva di base"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ====== SINGLE Per-company dialog (before: N Dialog componenti nel loop) ====== */}
      <Dialog
        open={!!dialogFlagKey}
        onOpenChange={(open) => {
          if (!open) {
            setDialogFlagKey(null);
            setSearchTerm("");
            setRolloutPct(0);
            setExpandedCompany(null);
          }
        }}
      >
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Aziende · {activeDialogFlag?.name}</DialogTitle>
            <DialogDescription>
              Imposta un’eccezione per una singola azienda o applica una modifica a più aziende.
            </DialogDescription>
          </DialogHeader>

          {activeDialogFlag && (
            <>
              {/* Rollout slider + input sincronizzati, con preview numerica */}
              <div className="space-y-2 p-3 rounded-lg border bg-muted/30">
                <div className="flex items-center gap-2">
                  <Percent className="h-4 w-4 text-muted-foreground shrink-0" />
                  <span className="text-sm font-medium">Distribuzione graduale</span>
                  <span className="ml-auto text-sm font-bold">{rolloutPct}%</span>
                  <span className="text-xs text-muted-foreground">
                    · {Math.round((rolloutPct / 100) * companies.length)}/{companies.length} az.
                  </span>
                </div>
                <Slider
                  value={[rolloutPct]}
                  min={0}
                  max={100}
                  step={5}
                  onValueChange={(v) => setRolloutPct(v[0] ?? 0)}
                />
                <div className="flex items-center gap-2">
                  <Label htmlFor="feature-rollout-pct" className="text-xs text-muted-foreground">Percentuale</Label>
                  <Input
                    id="feature-rollout-pct"
                    type="number"
                    min={0}
                    max={100}
                    value={rolloutPct}
                    onChange={(e) => setRolloutPct(Math.max(0, Math.min(100, Number(e.target.value))))}
                    className="w-20 h-7 text-sm"
                  />
                  <Button
                    size="sm"
                    className="ml-auto h-7 text-xs"
                    onClick={() => setRolloutConfirm(previewRollout(activeDialogFlag.key, rolloutPct))}
                    disabled={rolloutMutation.isPending || catalogError || companies.length === 0}
                  >
                    Vedi impatto
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => confirmBulk(activeDialogFlag, true)}
                  disabled={bulkOverrideMutation.isPending || catalogError || companies.length === 0}
                >
                  Abilita per tutte
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => confirmBulk(activeDialogFlag, false)}
                  disabled={bulkOverrideMutation.isPending || catalogError || !overrideCounts.has(activeDialogFlag.key)}
                >
                  Rimuovi tutte le eccezioni
                </Button>
                <span className="ml-auto text-xs text-muted-foreground flex items-center">
                  {overrideCounts.get(activeDialogFlag.key) ?? 0} eccezioni salvate
                </span>
              </div>

              <div className="relative">
                <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Cerca azienda..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="pl-9 h-9"
                />
              </div>

              <div className="max-h-72 overflow-y-auto space-y-1 pr-1">
                {filteredDialogCompanies.map((company) => {
                  const ov = overrideByFlagCompany.get(`${activeDialogFlag.key}::${company.id}`);
                  const expired = ov ? isOverrideExpired(ov, catalogTime) : false;
                  const level = ov && !expired ? livelloDi(ov) : "inherit";
                  const effettivo = accessoAzienda(activeDialogFlag, company);
                  const piano = company.subscription_plan_id ? pianiPerId.get(company.subscription_plan_id)?.name : null;
                  const expanded = expandedCompany === company.id;
                  return (
                    <div key={company.id} className="rounded-md border px-3 py-2">
                      <div className="flex items-center gap-2">
                        <div className="min-w-0 flex-1"><p className="truncate text-sm">{company.name}</p>
                          <p className="truncate text-xs text-muted-foreground">
                            {expired && <><span>Eccezione scaduta</span>{" · "}</>}
                            {piano ?? "Nessun piano"}
                            {level === "inherit" && <> · {NOME_LIVELLO[effettivo.livello]} {effettivo.fonte === "piano" ? "dal piano" : "di base"}</>}
                          </p>
                        </div>
                        <Select value={level} onValueChange={(v) => setAccessMutation.mutate({ companyId: company.id, flagKey: activeDialogFlag.key, level: v as "inherit" | "disabled" | "preview" | "enabled" })} disabled={catalogError || setAccessMutation.isPending || rolloutMutation.isPending || bulkOverrideMutation.isPending}>
                          <SelectTrigger aria-label={`Accesso di ${company.name}`} className="h-8 w-[7.5rem] text-xs"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="inherit">Eredita</SelectItem>
                            <SelectItem value="disabled">Disabilitato</SelectItem>
                            {activeDialogFlag.supports_preview && <SelectItem value="preview">Anteprima</SelectItem>}
                            <SelectItem value="enabled">Abilitato</SelectItem>
                          </SelectContent>
                        </Select>
                        <Button type="button" variant="ghost" size="sm" className="h-8 px-2 text-xs" disabled={catalogError || !ov} onClick={() => setExpandedCompany(expanded ? null : company.id)}>Avanzate</Button>
                      </div>
                      {expanded && ov && (
                        <div className="mt-2 grid gap-2 border-t pt-2 sm:grid-cols-3">
                          <div className="grid gap-1">
                            <Label htmlFor={`limit-${ov.id}`} className="text-[11px] text-muted-foreground">Limite</Label>
                            <Input id={`limit-${ov.id}`} type="number" min={0} step={1} className="h-8" key={ov.limit_value ?? "none"} defaultValue={ov.limit_value ?? ""} placeholder="—"
                              onBlur={({ currentTarget: input }) => {
                                const value = input.value === "" ? null : input.valueAsNumber;
                                if (!input.validity.valid) {
                                  input.value = ov.limit_value?.toString() ?? "";
                                  toast.error("Inserisci un limite intero maggiore o uguale a zero.");
                                } else if (value !== ov.limit_value) {
                                  setOverrideFieldMutation.mutate({ overrideId: ov.id, patch: { limit_value: value } });
                                }
                              }} />
                          </div>
                          <div className="grid gap-1">
                            <Label htmlFor={`price-${ov.id}`} className="text-[11px] text-muted-foreground">Prezzo € al mese</Label>
                            <Input id={`price-${ov.id}`} type="number" min={0} step={0.01} className="h-8" key={ov.price_override ?? "none"} defaultValue={ov.price_override ?? ""} placeholder="—"
                              onBlur={({ currentTarget: input }) => {
                                const value = input.value === "" ? null : input.valueAsNumber;
                                if (!input.validity.valid) {
                                  input.value = ov.price_override?.toString() ?? "";
                                  toast.error("Inserisci un prezzo positivo con al massimo due decimali.");
                                } else if (value !== ov.price_override) {
                                  setOverrideFieldMutation.mutate({ overrideId: ov.id, patch: { price_override: value } });
                                }
                              }} />
                          </div>
                          <div className="grid gap-1">
                            <Label htmlFor={`expiry-${ov.id}`} className="text-[11px] text-muted-foreground">Scadenza</Label>
                            {/* Si salva all'uscita dal campo: a ogni tasto l'anno a metà («0002») faceva scadere subito l'eccezione. */}
                            <Input id={`expiry-${ov.id}`} type="date" className="h-8" key={ov.expires_at ?? "none"} min={perInputData(new Date().toISOString())} defaultValue={perInputData(ov.expires_at)}
                              onBlur={({ currentTarget: input }) => {
                                if (input.value === perInputData(ov.expires_at)) return;
                                if (!input.validity.valid) {
                                  input.value = perInputData(ov.expires_at);
                                  toast.error("Scegli una scadenza da oggi in poi.");
                                  return;
                                }
                                setOverrideFieldMutation.mutate({ overrideId: ov.id, patch: { expires_at: input.value ? fineGiornata(input.value) : null } });
                              }} />
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
                {filteredDialogCompanies.length === 0 && (
                  <p className="text-sm text-muted-foreground text-center py-4">Nessuna azienda trovata.</p>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Rollout confirm */}
      <AlertDialog open={!!rolloutConfirm} onOpenChange={(open) => { if (!open && !rolloutMutation.isPending) setRolloutConfirm(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Conferma distribuzione graduale</AlertDialogTitle>
            <AlertDialogDescription>
              {rolloutConfirm && (
                <>
                  La funzione verrà abilitata per <strong>{rolloutConfirm.toEnable.length}</strong> di{" "}
                  <strong>{rolloutConfirm.toEnable.length + rolloutConfirm.excludedCount}</strong> aziende, scelte in ordine alfabetico.
                  <span className="mt-2 block">
                    Per le <strong>{rolloutConfirm.excludedCount}</strong> aziende escluse verranno rimosse{" "}
                    <strong>{rolloutConfirm.excludedWithOverrides.length}</strong> eccezioni già esistenti
                    {rolloutConfirm.excludedCustomCount > 0 && <>, di cui <strong>{rolloutConfirm.excludedCustomCount}</strong> con stato, limiti, prezzi o scadenze personalizzati</>}.
                    Le aziende senza eccezioni seguono le impostazioni del piano.
                  </span>
                  {rolloutConfirm.includedAccessChanges > 0 && (
                    <span className="mt-2 block">
                      <strong>{rolloutConfirm.includedAccessChanges}</strong> aziende incluse, oggi disattivate o in anteprima, passano ad abilitate.
                    </span>
                  )}
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={rolloutMutation.isPending}>Annulla</AlertDialogCancel>
            <AlertDialogAction
              disabled={catalogError || rolloutMutation.isPending || bulkOverrideMutation.isPending}
              onClick={(event) => {
                event.preventDefault();
                if (rolloutConfirm) rolloutMutation.mutate(rolloutConfirm);
              }}
            >
              {rolloutMutation.isPending ? "Applicazione in corso…" : `Applica rollout ${rolloutConfirm?.pct}%`}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Create/Edit Flag dialog */}
      <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingFlag.id ? "Modifica funzionalità" : "Nuova funzionalità"}</DialogTitle>
            <DialogDescription>
              Nome, categoria, prezzo e piani nel catalogo della piattaforma.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-4 py-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="ff-key">Chiave *</Label>
                <Input
                  id="ff-key"
                  placeholder="es. ai_assistant"
                  value={editingFlag.key}
                  onChange={(e) => setEditingFlag({ ...editingFlag, key: e.target.value })}
                  disabled={!!editingFlag.id}
                />
                <p className="text-xs text-muted-foreground">
                  {editingFlag.id ? "Non si cambia: la usa il codice." : "Minuscole e trattini bassi. La usa il codice."}
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ff-name">Nome *</Label>
                <Input
                  id="ff-name"
                  placeholder="es. Assistente AI"
                  value={editingFlag.name}
                  onChange={(e) => setEditingFlag({ ...editingFlag, name: e.target.value })}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ff-desc">Descrizione</Label>
              <Textarea
                id="ff-desc"
                rows={2}
                placeholder="A cosa serve, in una frase"
                value={editingFlag.description}
                onChange={(e) => setEditingFlag({ ...editingFlag, description: e.target.value })}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <Label>Categoria</Label>
                <Select
                  value={editingFlag.category}
                  onValueChange={(v) => setEditingFlag({ ...editingFlag, category: v })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {/* La categoria già salvata resta tra le scelte anche se è un doppione o una chiave nuova. */}
                    {[...CATEGORY_OPTIONS.filter((c) => nomeCategoria(c) !== nomeCategoria(editingFlag.category)), editingFlag.category].map((c) => (
                      <SelectItem key={c} value={c}>{nomeCategoria(c)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Icona</Label>
                <Select
                  value={editingFlag.icon}
                  onValueChange={(v) => setEditingFlag({ ...editingFlag, icon: v })}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {ICON_OPTIONS.map((i) => {
                      const IconComp = ICON_MAP[i] ?? Zap;
                      return (
                        <SelectItem key={i} value={i}>
                          <span className="flex items-center gap-2">
                            <IconComp className="h-3.5 w-3.5" />
                            {i}
                          </span>
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="ff-price">Prezzo (€/mese)</Label>
                <Input
                  id="ff-price"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="vuoto = incluso"
                  value={editingFlag.price_per_month}
                  onChange={(e) => setEditingFlag({ ...editingFlag, price_per_month: e.target.value })}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <Label htmlFor="ff-sort">Ordine</Label>
                <Input
                  id="ff-sort"
                  type="number"
                  min="0"
                  value={editingFlag.sort_order}
                  onChange={(e) => setEditingFlag({ ...editingFlag, sort_order: parseInt(e.target.value) || 0 })}
                />
              </div>
              <div className="flex items-center justify-between pt-6 rounded-md border px-3">
                <Label htmlFor="ff-beta" className="cursor-pointer">Beta</Label>
                <Switch
                  id="ff-beta"
                  checked={editingFlag.is_beta}
                  onCheckedChange={(v) => setEditingFlag({ ...editingFlag, is_beta: v })}
                />
              </div>
              <div className="flex items-center justify-between pt-6 rounded-md border px-3">
                <Label htmlFor="ff-default" className="cursor-pointer">Attiva di base</Label>
                <Switch
                  id="ff-default"
                  checked={editingFlag.default_value}
                  onCheckedChange={(v) => setEditingFlag({ ...editingFlag, default_value: v })}
                />
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t">
              <Label className="text-base font-semibold">Piani inclusi</Label>
              <p className="text-xs text-muted-foreground">
                La spunta vale solo per i piani senza una loro impostazione. Dove è scritto «decide il piano» si cambia dalla scheda del piano.
              </p>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {plans.map((p) => {
                  const checked = editingFlag.plans_included.includes(p.slug);
                  const regola = regolePiano.get(`${editingFlag.key}::${p.id}`);
                  return (
                    <label
                      key={p.id}
                      className="flex items-center gap-2 rounded-md border px-3 py-2 cursor-pointer hover:bg-muted"
                    >
                      <Checkbox
                        checked={checked}
                        onCheckedChange={(v) =>
                          setEditingFlag({
                            ...editingFlag,
                            plans_included: v
                              ? [...editingFlag.plans_included, p.slug]
                              : editingFlag.plans_included.filter((s) => s !== p.slug),
                          })
                        }
                      />
                      <span className="text-sm font-medium">{p.name}</span>
                      {regola && (
                        <a href={`/admin/piani/${p.id}`} target="_blank" rel="noreferrer" className="ml-auto text-right text-xs text-muted-foreground underline-offset-2 hover:underline">
                          decide il piano: {NOME_LIVELLO[livelloDi(regola)]}
                        </a>
                      )}
                    </label>
                  );
                })}
                {plans.length === 0 && (
                  <p className="text-sm text-muted-foreground col-span-2 text-center py-4">
                    Nessun piano configurato.
                  </p>
                )}
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setEditDialogOpen(false)}>Annulla</Button>
            <Button
              onClick={() => saveFlagMutation.mutate(editingFlag)}
              disabled={
                !editingFlag.key.trim() ||
                !editingFlag.name.trim() ||
                saveFlagMutation.isPending
              }
            >
              {saveFlagMutation.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {editingFlag.id ? "Salva modifiche" : "Crea funzionalità"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirm */}
      <AlertDialog open={!!deleteConfirmFlag} onOpenChange={(open) => { if (!open) setDeleteConfirmFlag(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminare «{deleteConfirmFlag?.name}»?</AlertDialogTitle>
            <AlertDialogDescription>
              Questa azione rimuove per sempre la funzionalità <code className="mx-1">{deleteConfirmFlag?.key}</code> dal catalogo
              {(deleteConfirmFlag?.overridesCount ?? 0) > 0 && (
                <> e le sue <strong>{deleteConfirmFlag?.overridesCount}</strong> eccezioni aziendali</>
              )}.
              {" "}Non si può annullare: le parti del gestionale che usano questa chiave risulteranno spente.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => deleteConfirmFlag && deleteFlagMutation.mutate(deleteConfirmFlag)}
            >
              Elimina funzionalità
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Bulk confirm — ora mostra conteggio preciso */}
      <AlertDialog open={!!bulkConfirm} onOpenChange={(open) => { if (!open) setBulkConfirm(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{bulkConfirm?.value ? "Abilitare per tutte le aziende?" : "Rimuovere tutte le eccezioni?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {bulkConfirm?.value
                ? (() => {
                    // «Attiva per tutte» scrive abilitato su ogni azienda: chi è in
                    // anteprima o disattivato viene sovrascritto.
                    const levels = companies.map((c) => {
                      const o = overrideByFlagCompany.get(`${bulkConfirm.flagKey}::${c.id}`);
                      return o ? (o.access_level ?? (o.is_enabled ? "enabled" : "disabled")) : null;
                    });
                    const preview = levels.filter((l) => l === "preview").length;
                    const disabled = levels.filter((l) => l === "disabled").length;
                    return (
                      <>
                        Stai per <strong>attivare</strong> la funzione <strong>{bulkConfirm.flagName}</strong> per <strong>{bulkConfirm.enableCount}</strong> aziende aggiuntive.
                        {(preview > 0 || disabled > 0) && (
                          <span className="mt-2 block">
                            Sovrascrive le impostazioni manuali:
                            {preview > 0 && <> <strong>{preview}</strong> aziende in <strong>anteprima</strong></>}
                            {preview > 0 && disabled > 0 && <> e</>}
                            {disabled > 0 && <> <strong>{disabled}</strong> aziende <strong>disattivate</strong></>}
                            {" "}passano ad abilitato.
                          </span>
                        )}
                      </>
                    );
                  })()
                : <>Stai per <strong>rimuovere</strong> <strong>{bulkConfirm?.disableCount}</strong> impostazioni manuali per la funzione <strong>{bulkConfirm?.flagName}</strong>. Le aziende torneranno a quanto previsto dal loro piano.</>
              }
              {" "}Effetto immediato.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction
              disabled={catalogError || rolloutMutation.isPending || bulkOverrideMutation.isPending}
              onClick={() => {
                if (bulkConfirm) {
                  bulkOverrideMutation.mutate({ flagKey: bulkConfirm.flagKey, enabled: bulkConfirm.value });
                  setBulkConfirm(null);
                }
              }}
              className={bulkConfirm?.value ? "" : "bg-destructive text-destructive-foreground hover:bg-destructive/90"}
            >
              {bulkConfirm?.value ? "Conferma attivazione" : `Rimuovi ${bulkConfirm?.disableCount} eccezioni`}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// =============================================================================
// COMPONENTI ATOMICI
// =============================================================================

function StatsRow({
  loading, totalFlags, flagsWithOverrides, defaultOnCount, betaFlagsCount,
  overridesCount, totalCompanies,
}: {
  loading: boolean;
  totalFlags: number;
  flagsWithOverrides: number;
  defaultOnCount: number;
  betaFlagsCount: number;
  overridesCount: number;
  totalCompanies: number;
}) {
  if (loading) {
    return (
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
        {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-20 rounded-lg" />)}
      </div>
    );
  }
  return (
    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
      <StatPill
        icon={<Flag className="h-4 w-4" />}
        label="Funzionalità"
        value={totalFlags}
        accent="bg-primary/10 text-primary"
      />
      <StatPill
        icon={<Eye className="h-4 w-4" />}
        label="Attive di base"
        value={defaultOnCount}
        subtitle={totalFlags > 0 ? `${Math.round((defaultOnCount / totalFlags) * 100)}% del catalogo` : "—"}
        accent="bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300"
      />
      <StatPill
        icon={<Users2 className="h-4 w-4" />}
        label="Con eccezioni"
        value={flagsWithOverrides}
        subtitle={`${overridesCount} regole salvate`}
        accent="bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300"
      />
      <StatPill
        icon={<Users2 className="h-4 w-4" />}
        label="Aziende"
        value={totalCompanies}
        accent="bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300"
      />
      <StatPill
        icon={<Sparkles className="h-4 w-4" />}
        label="In sperimentazione"
        value={betaFlagsCount}
        accent="bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300"
      />
    </div>
  );
}

function StatPill({
  icon, label, value, subtitle, accent,
}: {
  icon: React.ReactNode;
  label: string;
  value: string | number;
  subtitle?: string;
  accent: string;
}) {
  return (
    <Card>
      <CardContent className="p-3 flex items-start gap-2.5">
        <div className={cn("p-1.5 rounded-lg shrink-0", accent)}>{icon}</div>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] text-muted-foreground uppercase tracking-wide truncate">{label}</p>
          <p className="text-xl font-bold leading-tight mt-0.5">{value}</p>
          {subtitle && <p className="text-[10px] text-muted-foreground mt-0.5 truncate">{subtitle}</p>}
        </div>
      </CardContent>
    </Card>
  );
}

function EmptyState({ onCreate }: { onCreate: () => void }) {
  return (
    <Card>
      <CardContent className="py-16 flex flex-col items-center justify-center text-center gap-4">
        <div className="h-16 w-16 rounded-2xl bg-primary/10 flex items-center justify-center">
          <Flag className="h-8 w-8 text-primary" />
        </div>
        <div className="max-w-sm">
          <h3 className="text-lg font-semibold">Nessuna funzionalità nel catalogo</h3>
          <p className="text-sm text-muted-foreground mt-1">
            Da qui accendi e spegni i moduli per piano, per singola azienda o un po' alla volta.
          </p>
        </div>
        <Button onClick={onCreate}>
          <Plus className="h-4 w-4 mr-2" />
          Crea la prima funzionalità
        </Button>
      </CardContent>
    </Card>
  );
}

function FlagRiga({
  flag, nomePiano, totalCompanies, copertura, companyActionsDisabled,
  onToggleDefault, toggleDefaultPending, onEdit, onDelete, onManageCompanies,
}: {
  flag: FlagRow;
  nomePiano: Map<string, string>;
  totalCompanies: number;
  /** null = dati incompleti: meglio nessun numero che uno sbagliato. */
  copertura: Copertura | null;
  onToggleDefault: (v: boolean) => void;
  toggleDefaultPending: boolean;
  onEdit: () => void;
  onDelete: () => void;
  onManageCompanies: () => void;
  companyActionsDisabled: boolean;
}) {
  const IconComp = (flag.icon && ICON_MAP[flag.icon]) || Zap;
  const pct = copertura && totalCompanies > 0 ? Math.round((copertura.attive / totalCompanies) * 100) : 0;
  const origine = copertura
    ? [
      copertura.daPiano > 0 && `${copertura.daPiano} dal piano`,
      copertura.daBase > 0 && `${copertura.daBase} di base`,
      copertura.daEccezione > 0 && `${copertura.daEccezione} con eccezione`,
      copertura.anteprima > 0 && `${copertura.anteprima} in anteprima`,
    ].filter(Boolean).join(" · ")
    : "";

  return (
    <li className="grid gap-x-5 gap-y-2 px-4 py-2.5 lg:grid-cols-[minmax(0,1fr)_15rem_auto] lg:items-center">
      <div className="flex min-w-0 items-start gap-2.5">
        <IconComp className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="text-sm font-medium">{flag.name}</span>
            <code className="font-mono text-[11px] text-muted-foreground">{flag.key}</code>
            {flag.is_beta && <Badge variant="outline" className="px-1.5 py-0 text-[10px]">Beta</Badge>}
            {flag.price_per_month != null && Number(flag.price_per_month) > 0 && (
              <span className="text-xs text-muted-foreground">
                {Number(flag.price_per_month).toLocaleString("it-IT", { style: "currency", currency: "EUR" })}/mese
              </span>
            )}
          </div>
          {flag.description && <p className="line-clamp-1 text-xs text-muted-foreground" title={flag.description}>{flag.description}</p>}
          {(flag.plans_included?.length ?? 0) > 0 && (
            <p className="text-xs text-muted-foreground">
              Piani inclusi: {flag.plans_included!.map((p) => nomePiano.get(p) ?? `${p} (non esiste più)`).join(", ")}
            </p>
          )}
        </div>
      </div>

      <div className="min-w-0">
        {copertura ? (
          <>
            <p className="text-xs"><span className="font-medium tabular-nums">{copertura.attive} di {totalCompanies}</span> aziende</p>
            <div className="my-1 h-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
              <div className="h-full bg-primary" style={{ width: `${pct}%` }} />
            </div>
            <p className="truncate text-[11px] text-muted-foreground" title={origine}>{origine || "Nessuna azienda la usa"}</p>
          </>
        ) : <p className="text-xs text-muted-foreground">Dati non disponibili</p>}
      </div>

      <div className="flex items-center gap-1">
        <label className="mr-2 flex items-center gap-2 text-xs text-muted-foreground">
          Di base
          <Switch
            checked={!!flag.default_value}
            aria-label={`Attiva di base ${flag.name}`}
            onCheckedChange={onToggleDefault}
            disabled={toggleDefaultPending || companyActionsDisabled}
          />
        </label>
        <Button variant="outline" size="sm" className="h-8" onClick={onManageCompanies} disabled={companyActionsDisabled}>
          Gestisci aziende
        </Button>
        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onEdit} aria-label={`Modifica ${flag.name}`} title="Modifica funzionalità">
          <Pencil className="h-4 w-4" />
        </Button>
        <Button
          variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive"
          onClick={onDelete} aria-label={`Elimina ${flag.name}`} title="Elimina funzionalità" disabled={companyActionsDisabled}
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>
    </li>
  );
}
