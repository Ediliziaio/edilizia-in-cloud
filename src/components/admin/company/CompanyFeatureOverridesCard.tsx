import { FeatureBatch } from "./FeatureBatch";
import {
  activitySources,
  runtimeFeatures,
  planLabel,
  readActivity,
  unitFor,
} from "./featureDiagnostics";
import { isDemoCompanyId } from "@/lib/constants/demoCompany";
import { MODULI_VENDITA } from "@/lib/moduli-vendita";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { queryKeys } from "@/lib/queryKeys";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import {
  ShieldAlert,
  Loader2,
  Layers,
  RotateCcw,
  CalendarClock,
  Search,
  Filter,
  AlertTriangle,
  Trash2,
} from "lucide-react";
import { stamp, useLedgerTime } from "./companyLedgerTime";
import { cn } from "@/lib/utils";

/**
 * Editor inline degli override per-azienda per-feature.
 *
 * Sorgente principale: tabella `company_feature_overrides` (esistente).
 * Mostra TUTTE le feature del catalogo (non solo addon), con stato effettivo
 * risolto contro plan_feature_defaults + plans_included[] + default_value.
 *
 * Ogni riga consente:
 *   - Cambio ON/OFF con riepilogo e salvataggio esplicito
 *   - Editor avanzato (limit_value, expires_at, override_reason, price_override)
 *   - Reset override (DELETE → cade sul default del piano)
 *
 * Ogni modifica viene loggata in `company_flag_audit_log` con field_name =
 * `feature_overrides` e un payload con before/after.
 *
 * Differenze vs legacy `SuperAdminCompanyOverrides`:
 *   - Inline (no dialog di ingresso)
 *   - Include TUTTE le feature, non solo `category = addon`
 *   - Mostra la sorgente effettiva (badge) per ciascuna feature
 *   - Supporta `limit_value` e `price_override` oltre a `is_enabled` + `expires_at`
 *   - Audit log automatico (old vs new)
 */

const CATEGORY_LABELS: Record<string, string> = {
  addon: "Componenti aggiuntivi",
  beta: "Altre funzioni",
  analytics: "Analisi",
  marketing: "Marketing",
  verticale: "Settori",
  orders: "Commesse",
  finanza: "Amministrazione",
  productivity: "Produttività",
  modulo_vendita: "Moduli di vendita",
  operativo: "Operatività",
  operativa: "Gestione operativa",
  documents: "Documenti",
  core: "Funzioni principali",
};
const categoryLabel = (category: string) =>
  CATEGORY_LABELS[category] ?? category;

interface Props {
  companyId: string;
  companyName: string;
  planId: string | null;
  planSlug: string | null;
}

interface FeatureFlagRow {
  key: string;
  name: string;
  description: string | null;
  category: string | null;
  is_beta: boolean | null;
  default_value: boolean | null;
  plans_included: string[] | null;
  sort_order: number | null;
}

interface CompanyFeatureOverrideRow {
  id: string;
  company_id: string;
  feature_key: string;
  is_enabled: boolean | null;
  limit_value: number | null;
  expires_at: string | null;
  override_reason: string | null;
  price_override: number | null;
  notes: string | null;
  override_by: string | null;
  set_by: string | null;
  set_by_email: string | null;
  created_at: string | null;
  updated_at: string | null;
}

/** Riga restituita da RPC `resolve_company_features(company_id)` */
interface ResolvedFeatureRow {
  feature_key: string;
  access_level?: string;
  is_enabled: boolean;
  source: "override" | "plan_default" | "plan" | "default";
  limit_value: number | null;
  price_override: number | null;
  expires_at: string | null;
}

type EffectiveSource = "override" | "plan_default" | "plan" | "default";

interface MergedRow {
  flag: FeatureFlagRow;
  override: CompanyFeatureOverrideRow | null;
  /** Stato effettivo risolto via RPC `resolve_company_features` (source of truth DB-side). */
  effectiveEnabled: boolean;
  available: boolean;
  comingSoon: boolean;
  preview: boolean;

  catalogued: boolean;
  /** Limite effettivo (override.limit_value → plan_default.limit_value → null illimitato). */
  effectiveLimit: number | null;
  /** Sorgente dello stato effettivo. */
  source: EffectiveSource;
}

export function CompanyFeatureOverridesCard({
  companyId,
  companyName,
  planId,
  planSlug,
}: Props) {
  const [picked, setPicked] = useState<string[]>([]);
  const [sort, setSort] = useState({ key: "", direction: 1 });
  const [inspectUsage, setInspectUsage] = useState(false);
  const plan = useQuery({
    queryKey: ["admin-feature-plan", planId],
    enabled: !!planId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("plan_feature_defaults")
        .select("feature_key,is_enabled,access_level")
        .eq("plan_id", planId!);
      if (error) throw error;
      return data;
    },
  });
  const { user } = useAuth();
  const queryClient = useQueryClient();

  // 1) Catalogo completo delle feature — serve per name/description/category/BETA
  const {
    data: flags = [],
    isLoading: flagsLoading,
    isError: flagsError,
    refetch: refetchFlags,
  } = useQuery({
    queryKey: ["admin-feature-flags-catalog"] as const,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("platform_feature_flags")
        .select(
          "key, name, description, category, is_beta, default_value, plans_included, sort_order",
        )
        .order("sort_order", { ascending: true, nullsFirst: false });
      if (error) throw error;
      return ((data ?? []) as FeatureFlagRow[]).filter(
        (flag) => flag.key !== "white_label",
      );
    },
    staleTime: 5 * 60 * 1000,
  });

  // 2) Override esistenti per questa azienda — riga raw (editor + toggle preservation)
  const {
    data: overrides = [],
    isLoading: overridesLoading,
    isError: overridesError,
    refetch: refetchOverrides,
  } = useQuery({
    queryKey: queryKeys.admin.companyFeatureOverrides(companyId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("company_feature_overrides")
        .select("*")
        .eq("company_id", companyId);
      if (error) throw error;
      return (data ?? []) as CompanyFeatureOverrideRow[];
    },
    staleTime: 30 * 1000,
  });

  // 3) Stato RISOLTO via RPC — unica sorgente di verità per source/effectiveEnabled/effectiveLimit.
  // Prima facevamo join manuale tra overrides + plan_feature_defaults + plans_included[],
  // duplicando la logica del resolver DB e rischiando drift. Ora deleghiamo al DB.
  const {
    data: resolved = [],
    isLoading: resolvedLoading,
    isError: resolvedError,
    refetch: refetchResolved,
  } = useQuery({
    queryKey: [
      ...queryKeys.featureFlags.companyResolved(companyId),
      "admin-catalog",
    ],
    queryFn: async () => {
      const { data, error } = await supabase.rpc(
        "resolve_company_features" as never,
        {
          p_company_id: companyId,
        } as never,
      );
      if (error) throw error;
      return (data ?? []) as ResolvedFeatureRow[];
    },
    staleTime: 30 * 1000,
  });

  const now = useLedgerTime();
  const isLoading = flagsLoading || overridesLoading || resolvedLoading;

  // JOIN in JS: catalog flags + raw override (per editor) + risolto RPC (per stato effettivo)
  const rows: MergedRow[] = useMemo(() => {
    const overrideByKey = new Map(overrides.map((o) => [o.feature_key, o]));
    const resolvedByKey = new Map(resolved.map((r) => [r.feature_key, r]));
    const catalog = new Map(flags.map((f) => [f.key, f]));
    const all = new Set([
      ...catalog.keys(),
      ...runtimeFeatures,
      ...resolvedByKey.keys(),
      ...overrideByKey.keys(),
      ...MODULI_VENDITA.map((m) => m.flag),
    ]);
    all.delete("white_label");
    return [...all].map((key) => {
      const module = MODULI_VENDITA.find((m) => m.flag === key);
      const flag = catalog.get(key) ?? {
        key,
        name: module?.nome ?? (key === "export_pdf" ? "Esportazione PDF" : key),
        description: module?.tagline ?? null,
        category: module ? "modulo_vendita" : null,
        is_beta: null,
        default_value: null,
        plans_included: null,
        sort_order: null,
      };
      const ov = overrideByKey.get(flag.key) ?? null;
      const res = resolvedByKey.get(flag.key) ?? null;

      const comingSoon = module?.availability === "coming_soon";
      const verified = typeof res?.is_enabled === "boolean";
      const preview =
        !comingSoon && verified && res?.access_level === "preview";
      const effectiveEnabled =
        !comingSoon &&
        !preview &&
        verified &&
        (res?.access_level
          ? res.access_level === "enabled"
          : res?.is_enabled === true);
      const effectiveLimit = res?.limit_value ?? null;
      const source: EffectiveSource = res?.source ?? "default";

      return {
        flag,
        available: verified && !comingSoon,

        preview,
        catalogued: catalog.has(key),
        comingSoon,
        override: ov,
        effectiveEnabled,
        effectiveLimit,
        source,
      };
    });
  }, [flags, overrides, resolved]);

  const usage = useQuery({
    queryKey: ["admin-feature-activity", companyId, flags.map((f) => f.key)],
    enabled: inspectUsage && flags.length > 0,
    staleTime: 60000,
    queryFn: () =>
      readActivity(
        companyId,
        flags.map((f) => f.key),
      ),
  });
  const activity = usage.data;
  const rules = plan.isError ? undefined : plan.data;
  const diagnostics = useMemo(
    () =>
      new Map(
        rows.map((r) => {
          const key = r.flag.key;
          const state = r.comingSoon
            ? "In arrivo"
            : !r.available
              ? "Da verificare"
              : r.preview
                ? "Anteprima"
                : r.effectiveEnabled
                  ? "Attiva"
                  : "Disattiva";
          const base = planLabel(r.flag, rules, planSlug);
          const count = activity?.[key];
          const volume = !(key in activitySources)
            ? "—"
            : count != null
              ? count + " " + unitFor(key, count)
              : !inspectUsage
                ? "Non richiesto"
                : usage.isFetching
                  ? "…"
                  : "Non disponibile";
          const expired =
            r.override?.expires_at && Date.parse(r.override.expires_at) <= now;
          const notes = [
            !r.catalogued ? "Voce assente dal catalogo" : null,
            !r.available && !r.comingSoon
              ? "Stato aziendale non restituito"
              : null,
            expired ? "Personalizzazione scaduta" : null,
            r.source === "override" && !r.override
              ? "Personalizzazione non trovata"
              : null,
            r.available &&
            r.source !== "override" &&
            ((base === "Inclusa" && !r.effectiveEnabled) ||
              (base === "Esclusa" && r.effectiveEnabled))
              ? "Il piano e la configurazione restituita differiscono"
              : null,
            r.effectiveEnabled && r.effectiveLimit === 0
              ? "Funzione attiva con limite zero"
              : null,
            r.flag.is_beta &&
            MODULI_VENDITA.some(
              (m) => m.flag === key && m.availability === "available",
            )
              ? "Modulo disponibile con etichetta Beta nel catalogo"
              : null,
          ].filter(Boolean);
          return [key, { state, base, count, volume, notes }] as const;
        }),
      ),
    [rows, rules, planSlug, activity, inspectUsage, usage.isFetching, now],
  );
  const diagnostic = (r: MergedRow) => diagnostics.get(r.flag.key)!;
  const orderBy = (key: string, label: string) => (
    <button
      type="button"
      onClick={() =>
        setSort({ key, direction: sort.key === key ? -sort.direction : 1 })
      }
    >
      {label}
      {sort.key === key ? (sort.direction === 1 ? " ↑" : " ↓") : ""}
    </button>
  );
  // Helpers per scrittura audit log
  const insertAuditLog = async (args: {
    featureKey: string;
    oldValue: Record<string, unknown> | null;
    newValue: Record<string, unknown> | null;
    reason: string | null;
  }) => {
    if (!user?.id) return;
    await supabase.from("company_flag_audit_log").insert({
      company_id: companyId,
      changed_by: user.id,
      field_name: "feature_overrides",
      old_value: args.oldValue
        ? ({ feature_key: args.featureKey, ...args.oldValue } as never)
        : null,
      new_value: args.newValue
        ? ({ feature_key: args.featureKey, ...args.newValue } as never)
        : null,
      reason: args.reason,
    });
  };

  // Invalidation comune
  const invalidateAll = () => {
    queryClient.invalidateQueries({
      queryKey: queryKeys.admin.companyFeatureOverrides(companyId),
    });
    queryClient.invalidateQueries({
      queryKey: queryKeys.admin.companyFlagAuditLog(companyId),
    });
    queryClient.invalidateQueries({
      queryKey: queryKeys.admin.featureOverrides,
    });
    queryClient.invalidateQueries({ queryKey: ["feature-access"] });
    queryClient.invalidateQueries({
      queryKey: queryKeys.featureFlags.companyResolved(companyId),
    });
    queryClient.invalidateQueries({
      queryKey: queryKeys.featureFlags.companyOverrides(companyId),
    });
    // Lista feature del tab SaaS (stessa tabella, query key diversa).
    queryClient.invalidateQueries({
      queryKey: ["company-feature-overrides", companyId],
    });
  };

  // Reset override: DELETE → cade sul plan_default / plans_included / default_value
  const resetMutation = useMutation({
    mutationFn: async (row: MergedRow) => {
      if (!row.override) return;
      if (!user?.id) throw new Error("Utente non autenticato");
      const { error } = await supabase
        .from("company_feature_overrides")
        .delete()
        .eq("id", row.override.id);
      if (error) throw error;

      await insertAuditLog({
        featureKey: row.flag.key,
        oldValue: {
          is_enabled: row.override.is_enabled,
          limit_value: row.override.limit_value,
          expires_at: row.override.expires_at,
          override_reason: row.override.override_reason,
          price_override: row.override.price_override,
          source: "override",
        },
        newValue: null,
        reason:
          "Reset override → fallback su plan_default/plans_included/default",
      });
    },
    onSuccess: () => {
      invalidateAll();
      toast.success("Override rimosso — fallback sul piano");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Editor avanzato
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorTarget, setEditorTarget] = useState<MergedRow | null>(null);
  const [editorForm, setEditorForm] = useState({
    is_enabled: false,
    limit_value: "",
    expires_at: "",
    override_reason: "",
    price_override: "",
    notes: "",
  });

  const openEditor = (row: MergedRow) => {
    setEditorTarget(row);
    setEditorForm({
      is_enabled: row.override?.is_enabled ?? row.effectiveEnabled,
      limit_value: row.override?.limit_value?.toString() ?? "",
      // HTML datetime-local vuole formato YYYY-MM-DDTHH:mm
      expires_at: row.override?.expires_at
        ? row.override.expires_at.slice(0, 16)
        : "",
      override_reason: row.override?.override_reason ?? "",
      price_override: row.override?.price_override?.toString() ?? "",
      notes: row.override?.notes ?? "",
    });
    setEditorOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!editorTarget) throw new Error("Nessuna feature selezionata");
      if (!user?.id) throw new Error("Utente non autenticato");
      const limit =
        editorForm.limit_value.trim() === ""
          ? null
          : Number(editorForm.limit_value);
      if (
        limit !== null &&
        (!Number.isFinite(limit) || !Number.isInteger(limit) || limit < -1)
      ) {
        throw new Error(
          "Il limite deve essere un intero: -1 senza limite, 0 bloccato, vuoto eredita dal piano",
        );
      }
      const price =
        editorForm.price_override.trim() === ""
          ? null
          : Number(editorForm.price_override);
      if (price !== null && (!Number.isFinite(price) || price < 0)) {
        throw new Error("Il prezzo deve essere un importo non negativo");
      }
      const expires =
        editorForm.expires_at.trim() === ""
          ? null
          : new Date(editorForm.expires_at).toISOString();

      const payload = {
        company_id: companyId,
        feature_key: editorTarget.flag.key,
        is_enabled: editorForm.is_enabled,
        limit_value: limit,
        expires_at: expires,
        override_reason: editorForm.override_reason.trim() || null,
        price_override: price,
        notes: editorForm.notes.trim() || null,
        override_by: user.id,
        set_by: user.id,
        set_by_email: user.email ?? null,
      };
      const { error } = await supabase
        .from("company_feature_overrides")
        .upsert(payload, { onConflict: "company_id,feature_key" });
      if (error) throw error;

      await insertAuditLog({
        featureKey: editorTarget.flag.key,
        oldValue: editorTarget.override
          ? {
              is_enabled: editorTarget.override.is_enabled,
              limit_value: editorTarget.override.limit_value,
              expires_at: editorTarget.override.expires_at,
              override_reason: editorTarget.override.override_reason,
              price_override: editorTarget.override.price_override,
            }
          : {
              is_enabled: editorTarget.effectiveEnabled,
              source: editorTarget.source,
            },
        newValue: {
          is_enabled: editorForm.is_enabled,
          limit_value: limit,
          expires_at: expires,
          override_reason: editorForm.override_reason.trim() || null,
          price_override: price,
        },
        reason:
          editorForm.override_reason.trim() ||
          "Editor avanzato — override salvato da tab Abbonamento",
      });
    },
    onSuccess: () => {
      invalidateAll();
      toast.success("Override salvato");
      setEditorOpen(false);
      setEditorTarget(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const [scope, setScope] = useState("Nel catalogo");
  const [info, setInfo] = useState<MergedRow | null>(null);
  const managed = useMemo(
    () => rows.flatMap((r) => (r.catalogued && r.override ? [r.override] : [])),
    [rows],
  );
  const activeCount = managed.length;
  const totalCount = flags.length;
  const enabledCount = rows.filter(
    (row) => row.catalogued && row.available && row.effectiveEnabled,
  ).length;
  const disabledCount = rows.filter(
    (row) =>
      row.catalogued && row.available && !row.effectiveEnabled && !row.preview,
  ).length;
  const unavailableCount = rows.filter(
    (row) => row.catalogued && !row.available,
  ).length;

  // ── Filtering / search state ─────────────────────────────────────────
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [showOnlyOverridden, setShowOnlyOverridden] = useState(false);
  const [showOnlyExpiring, setShowOnlyExpiring] = useState(false);
  const [resetAllOpen, setResetAllOpen] = useState(false);

  // Counter override scaduti / in scadenza (≤7gg)
  const overrideStats = useMemo(() => {
    const sevenDays = 7 * 24 * 60 * 60 * 1000;
    let expired = 0;
    let expiringSoon = 0;
    managed.forEach((o) => {
      if (!o.expires_at) return;
      const ts = new Date(o.expires_at).getTime();
      if (ts < now) expired++;
      else if (ts - now < sevenDays) expiringSoon++;
    });
    return { expired, expiringSoon };
  }, [managed, now]);

  // Categorie uniche dal catalogo (per il filtro)
  const categories = useMemo(() => {
    const set = new Set<string>();
    flags.forEach((f) => {
      if (f.category) set.add(f.category);
    });
    return Array.from(set).sort();
  }, [flags]);

  // Filtraggio combinato (search + categoria + only-overridden + only-expiring)
  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();

    const sevenDays = 7 * 24 * 60 * 60 * 1000;
    return rows
      .filter((r) => {
        if (
          scope === "Fuori catalogo"
            ? r.catalogued
            : !r.catalogued && !(scope === "Nel catalogo" && q)
        )
          return false;
        const d = diagnostics.get(r.flag.key)!;
        if (scope === "Incluse nel piano" && d.base !== "Inclusa") return false;
        if (scope === "Da controllare" && !d.notes.length) return false;
        if (
          scope === "Attive senza attività" &&
          (!r.effectiveEnabled || d.count !== 0)
        )
          return false;
        if (scope === "Attive" && !r.effectiveEnabled) return false;
        if (
          scope === "Disattive" &&
          (!r.available || r.preview || r.effectiveEnabled)
        )
          return false;
        if (scope === "Anteprima" && !r.preview) return false;
        if (scope === "In arrivo / non disponibili" && r.available)
          return false;

        if (showOnlyOverridden && !r.override) return false;
        if (categoryFilter !== "all" && r.flag.category !== categoryFilter)
          return false;
        if (q) {
          const hay =
            `${r.flag.name} ${r.flag.key} ${r.flag.description ?? ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        if (showOnlyExpiring) {
          if (!r.override?.expires_at) return false;
          const ts = new Date(r.override.expires_at).getTime();
          if (ts >= now + sevenDays) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (!sort.key) return 0;
        const value = (r: MergedRow) => {
          const d = diagnostics.get(r.flag.key)!;
          switch (sort.key) {
            case "state":
              return d.state;
            case "category":
              return categoryLabel(r.flag.category ?? "");
            case "base":
              return d.base;
            case "count":
              return d.count;
            case "end":
              return r.override?.expires_at;
            case "origin":
              return r.source;
            case "limit":
              return r.effectiveLimit;
            default:
              return r.flag.name;
          }
        };
        const x = value(a),
          y = value(b);
        if (x == null || y == null)
          return Number(x == null) - Number(y == null);
        return (
          sort.direction *
          (typeof x === "number" && typeof y === "number"
            ? x - y
            : String(x).localeCompare(String(y), "it", { numeric: true }))
        );
      });
  }, [
    rows,
    sort,
    diagnostics,
    scope,
    now,
    search,
    categoryFilter,
    showOnlyOverridden,
    showOnlyExpiring,
  ]);

  const selectable = filteredRows.filter((r) => r.catalogued && r.available);
  const selected = selectable.filter((r) => picked.includes(r.flag.key));
  const selection = selected.map((r) => ({
    key: r.flag.key,
    name: r.flag.name,
    state: diagnostic(r).state,
    id: r.override?.id ?? null,
    updated: r.override?.updated_at ?? null,
  }));
  // Reset delle sole personalizzazioni del catalogo + log audit aggregato
  const resetAllMutation = useMutation({
    mutationFn: async () => {
      if (managed.length === 0) return;
      if (!user?.id) throw new Error("Utente non autenticato");
      const { error } = await supabase
        .from("company_feature_overrides")
        .delete()
        .eq("company_id", companyId)
        .in(
          "id",
          managed.map((o) => o.id),
        );
      if (error) throw error;
      // Audit log aggregato (1 record bulk)
      await supabase.from("company_flag_audit_log").insert({
        company_id: companyId,
        changed_by: user.id,
        field_name: "feature_overrides",
        old_value: {
          bulk: true,
          count: managed.length,
          keys: managed.map((o) => o.feature_key),
        } as never,
        new_value: null,
        reason: `Reset bulk di ${managed.length} override → fallback piano/default`,
      });
    },
    onSuccess: () => {
      invalidateAll();
      toast.success(`${managed.length} override rimossi`);
      setResetAllOpen(false);
    },
    onError: (e: Error) =>
      toast.error("Errore reset bulk", { description: e.message }),
  });

  const hasActiveFilters =
    scope !== "Nel catalogo" ||
    !!search ||
    categoryFilter !== "all" ||
    showOnlyOverridden ||
    showOnlyExpiring;

  if (flagsError || overridesError || resolvedError)
    return (
      <Card>
        <CardHeader>
          <CardTitle>Funzionalità effettive</CardTitle>
        </CardHeader>
        <CardContent>
          <p role="alert">
            Impossibile verificare tutte le funzionalità. Gli interruttori
            restano disabilitati finché i dati non sono disponibili.
          </p>
          <Button
            variant="outline"
            onClick={() => {
              void refetchFlags();
              void refetchOverrides();
              void refetchResolved();
            }}
          >
            Riprova
          </Button>
        </CardContent>
      </Card>
    );

  return (
    <Card className="lg:col-span-2">
      <CardHeader>
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-amber-600" />
              Funzionalità aziendali
            </CardTitle>
            <CardDescription>
              Configurazione di {companyName} · Apri il nome per vedere
              descrizione, codice e indicazioni del catalogo.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Badge variant="outline" className="gap-1">
              <Layers className="h-3 w-3" />
              {activeCount} personalizzazioni manuali
            </Badge>
            {overrideStats.expired > 0 && (
              <Badge variant="destructive" className="gap-1 text-[10px]">
                <AlertTriangle className="h-3 w-3" />
                {overrideStats.expired} scaduti
              </Badge>
            )}
            {overrideStats.expiringSoon > 0 && (
              <Badge
                variant="outline"
                className="gap-1 text-[10px] bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300 border-amber-300"
              >
                <CalendarClock className="h-3 w-3" />
                {overrideStats.expiringSoon} in scadenza ≤7gg
              </Badge>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {isDemoCompanyId(companyId) && (
          <p className="rounded-md border bg-muted/40 px-3 py-2 text-xs">
            <strong>Ambiente demo.</strong> La tabella mostra la configurazione
            salvata. In questa azienda alcune funzioni sono visibili anche se
            disattivate, grazie all’accesso dimostrativo. Restano validi i
            controlli specifici di ciascun modulo.
          </p>
        )}
        <div
          className="flex flex-wrap gap-1"
          aria-label="Riepilogo funzionalità"
        >
          {Object.entries({
            "Nel catalogo": totalCount,
            Attive: enabledCount,
            "Incluse nel piano": rows.filter(
              (r) => r.catalogued && diagnostic(r).base === "Inclusa",
            ).length,
            "Da controllare": rows.filter(
              (r) => r.catalogued && diagnostic(r).notes.length,
            ).length,
            ...(activity
              ? {
                  "Attive senza attività": rows.filter(
                    (r) =>
                      r.catalogued &&
                      r.effectiveEnabled &&
                      diagnostic(r).count === 0,
                  ).length,
                }
              : {}),
            Disattive: disabledCount,
            Anteprima: rows.filter((r) => r.catalogued && r.preview).length,
            "In arrivo / non disponibili": unavailableCount,
            "Fuori catalogo": rows.length - totalCount,
          }).map(([label, count]) => (
            <Button
              key={label}
              size="sm"
              variant={scope === label ? "default" : "outline"}
              aria-pressed={scope === label}
              onClick={() => {
                setPicked([]);
                setScope(label);
              }}
            >
              <span>{label}</span> {isLoading ? "…" : count}
            </Button>
          ))}
        </div>
        {scope === "Fuori catalogo" && (
          <p className="text-xs text-muted-foreground">
            Moduli del gestionale o impostazioni aziendali senza una voce nel
            catalogo. Solo consultazione.
          </p>
        )}
        <div className="flex flex-wrap gap-2 items-center text-xs text-muted-foreground">
          <Button
            variant="outline"
            size="sm"
            disabled={usage.isFetching}
            onClick={() =>
              inspectUsage ? void usage.refetch() : setInspectUsage(true)
            }
          >
            {usage.isFetching
              ? "Verifica in corso…"
              : inspectUsage
                ? "Aggiorna attività"
                : "Verifica utilizzo · 30 giorni"}
          </Button>
          {inspectUsage
            ? "Record creati negli ultimi 30 giorni. Il trattino indica una funzione senza misurazione."
            : "La colonna Piano mostra la regola di base prima delle personalizzazioni."}
          {plan.isError && (
            <span role="alert">Regole del piano non disponibili</span>
          )}
        </div>
        <FeatureBatch
          companyId={companyId}
          companyName={companyName}
          rows={selection}
          clear={() => setPicked([])}
          refresh={invalidateAll}
        />
        {/* Toolbar: search + filtri + bulk reset */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="relative flex-1 min-w-[180px] max-w-xs">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              aria-label="Cerca funzionalità"
              placeholder="Cerca una funzionalità..."
              value={search}
              onChange={(e) => {
                setPicked([]);
                setSearch(e.target.value);
              }}
              className="pl-8 h-8 text-xs"
            />
          </div>

          {categories.length > 0 && (
            <Select
              value={categoryFilter}
              onValueChange={(v) => {
                setPicked([]);
                setCategoryFilter(v);
              }}
            >
              <SelectTrigger className="w-36 h-8 text-xs">
                <SelectValue placeholder="Categoria" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Tutte categorie</SelectItem>
                {categories.map((c) => (
                  <SelectItem key={c} value={c}>
                    {categoryLabel(c)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}

          <Button
            variant={showOnlyOverridden ? "default" : "outline"}
            size="sm"
            className="h-8 text-xs"
            onClick={() => setShowOnlyOverridden((v) => !v)}
          >
            <Filter className="h-3 w-3 mr-1" />
            Personalizzate
            {showOnlyOverridden && activeCount > 0 && (
              <Badge variant="secondary" className="ml-1.5 h-4 px-1 text-[9px]">
                {activeCount}
              </Badge>
            )}
          </Button>

          {(overrideStats.expiringSoon > 0 || overrideStats.expired > 0) && (
            <Button
              variant={showOnlyExpiring ? "default" : "outline"}
              size="sm"
              className="h-8 text-xs"
              onClick={() => setShowOnlyExpiring((v) => !v)}
            >
              <CalendarClock className="h-3 w-3 mr-1" />
              In scadenza
              {showOnlyExpiring && (
                <Badge
                  variant="secondary"
                  className="ml-1.5 h-4 px-1 text-[9px]"
                >
                  {overrideStats.expired + overrideStats.expiringSoon}
                </Badge>
              )}
            </Button>
          )}

          {hasActiveFilters && (
            <Button
              variant="ghost"
              size="sm"
              className="h-8 text-xs"
              onClick={() => {
                setPicked([]);
                setScope("Nel catalogo");
                setSearch("");
                setCategoryFilter("all");
                setShowOnlyOverridden(false);
                setShowOnlyExpiring(false);
              }}
            >
              Azzera filtri
            </Button>
          )}

          {activeCount > 0 && !selected.length && (
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs ml-auto text-destructive hover:text-destructive"
              onClick={() => setResetAllOpen(true)}
              disabled={resetAllMutation.isPending}
            >
              <Trash2 className="h-3 w-3 mr-1" />
              Ripristina catalogo ({activeCount})
            </Button>
          )}
        </div>

        {isLoading ? (
          <Skeleton className="h-[300px] w-full" />
        ) : filteredRows.length === 0 ? (
          <div className="rounded-md border p-8 text-center text-sm text-muted-foreground">
            {hasActiveFilters
              ? "Nessuna funzionalità corrisponde ai filtri correnti"
              : "Nessuna funzionalità configurata"}
          </div>
        ) : (
          <div className="rounded-md border overflow-x-auto">
            <Table wrapperClassName="max-h-[62dvh]" className="feature-grid">
              <TableHeader>
                <TableRow>
                  <TableHead>
                    <input
                      type="checkbox"
                      aria-label="Seleziona tutte le righe modificabili filtrate"
                      disabled={!selectable.length}
                      checked={
                        !!selected.length &&
                        selected.length === selectable.length
                      }
                      onChange={(e) =>
                        setPicked(
                          e.target.checked
                            ? selectable.map((r) => r.flag.key)
                            : [],
                        )
                      }
                    />
                  </TableHead>
                  <TableHead>{orderBy("name", "Funzionalità")}</TableHead>
                  <TableHead>{orderBy("category", "Categoria")}</TableHead>
                  <TableHead>{orderBy("state", "Stato")}</TableHead>
                  <TableHead>{orderBy("base", "Piano")}</TableHead>
                  <TableHead>{orderBy("count", "Attività · 30 g")}</TableHead>
                  <TableHead className="text-right">
                    {orderBy("limit", "Limite")}
                  </TableHead>
                  <TableHead>{orderBy("end", "Scadenza")}</TableHead>
                  <TableHead>{orderBy("origin", "Origine")}</TableHead>
                  <TableHead className="w-[200px] text-right">Azioni</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredRows.map((row) => {
                  const {
                    flag,
                    override,
                    effectiveEnabled,
                    effectiveLimit,
                    source,
                    available,
                  } = row;
                  const limitLabel =
                    effectiveLimit != null
                      ? effectiveLimit === 0
                        ? "bloccato"
                        : effectiveLimit === -1
                          ? "Illimitato"
                          : effectiveLimit.toString()
                      : "—";
                  const expiresLabel = stamp(override?.expires_at);
                  const isExpired =
                    override?.expires_at &&
                    Date.parse(override.expires_at) <= now;
                  const { state, base, volume, notes } = diagnostic(row);
                  // Highlight visivo: rosso per scaduti, ambra per in-scadenza
                  const isExpiringSoon =
                    override?.expires_at &&
                    !isExpired &&
                    new Date(override.expires_at).getTime() - now <
                      7 * 24 * 60 * 60 * 1000;
                  return (
                    <TableRow
                      key={flag.key}
                      className={cn(
                        isExpired && "bg-destructive/5",
                        isExpiringSoon && "bg-amber-50/50 dark:bg-amber-950/20",
                      )}
                    >
                      <TableCell>
                        <input
                          type="checkbox"
                          aria-label={"Seleziona " + flag.name}
                          disabled={!row.catalogued || !available}
                          checked={picked.includes(flag.key)}
                          onChange={(e) =>
                            setPicked(
                              e.target.checked
                                ? [...picked, flag.key]
                                : picked.filter((k) => k !== flag.key),
                            )
                          }
                        />
                      </TableCell>
                      <TableCell>
                        <button
                          type="button"
                          className="block max-w-[280px] truncate text-left font-medium hover:underline"
                          title={
                            notes.join(" · ") || flag.description || flag.key
                          }
                          onClick={() => setInfo(row)}
                        >
                          {flag.name}
                          {notes.length > 0 && (
                            <span aria-hidden="true" className="text-amber-600">
                              {" "}
                              •
                            </span>
                          )}
                        </button>
                      </TableCell>
                      <TableCell>
                        {flag.category ? categoryLabel(flag.category) : "—"}
                      </TableCell>
                      <TableCell>
                        <div className="flex gap-2 items-center">
                          <Switch
                            checked={effectiveEnabled}
                            disabled={
                              saveMutation.isPending ||
                              !available ||
                              !row.catalogued
                            }
                            aria-label={`Disponibilità ${flag.name}`}
                            onCheckedChange={(checked) => {
                              openEditor(row);
                              setEditorForm((form) => ({
                                ...form,
                                is_enabled: checked,
                              }));
                            }}
                          />
                          <span data-feature={state}>{state}</span>
                        </div>
                      </TableCell>
                      <TableCell>{base}</TableCell>
                      <TableCell>{volume}</TableCell>{" "}
                      <TableCell className="text-right">
                        {available ? limitLabel : "—"}
                      </TableCell>
                      <TableCell
                        className={isExpired ? "text-destructive" : ""}
                      >
                        {isExpired ? "Scaduta · " : ""}
                        {expiresLabel}
                      </TableCell>
                      <TableCell>
                        {!available
                          ? "—"
                          : source === "override"
                            ? "Manuale"
                            : source === "default"
                              ? "Generale"
                              : "Piano"}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openEditor(row)}
                            disabled={!available || !row.catalogued}
                          >
                            Avanzate
                          </Button>
                          {override && row.catalogued && (
                            <Button
                              variant="ghost"
                              size="sm"
                              disabled={resetMutation.isPending}
                              onClick={() => resetMutation.mutate(row)}
                            >
                              <RotateCcw className="h-3 w-3 mr-1" /> Reset
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>

      <Dialog
        open={!!info}
        onOpenChange={(v) => {
          if (!v) setInfo(null);
        }}
      >
        {info && (
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{info.flag.name}</DialogTitle>
              <DialogDescription>
                {info.flag.description || "Descrizione non disponibile"}
              </DialogDescription>
            </DialogHeader>
            <code className="text-xs break-all">{info.flag.key}</code>
            <div className="space-y-2 text-sm">
              <strong>Perché risulta così?</strong>
              <p>
                Piano {planSlug ?? "—"} · {diagnostic(info).base}. Impostazione
                generale{" "}
                {info.flag.default_value == null
                  ? "non specificata"
                  : info.flag.default_value
                    ? "attiva"
                    : "disattivata"}
                .
              </p>
              <p>
                {diagnostic(info).state} ·{" "}
                {info.comingSoon
                  ? "Modulo in arrivo"
                  : !info.available
                    ? "Verifica necessaria"
                    : info.source === "override"
                      ? "Personalizzazione aziendale"
                      : info.source === "default"
                        ? "Impostazione generale"
                        : "Regola del piano"}
                .
              </p>
              {info.override?.expires_at && (
                <p>
                  Scadenza personalizzazione · {stamp(info.override.expires_at)}
                </p>
              )}
              {diagnostic(info).notes.map((note) => (
                <p key={note} className="text-amber-700">
                  {note}
                </p>
              ))}
              {info.flag.key === "preventivi_analisi_costi" && (
                <p>
                  Per consultare l’analisi servono anche i permessi su costi e
                  margini.
                </p>
              )}
              <p>
                Lo stato riguarda l’azienda. I permessi del singolo utente si
                verificano nella scheda Team.
              </p>
            </div>
            {info.flag.is_beta && (
              <p className="text-sm">
                Il catalogo riporta ancora Beta. Questa etichetta è indipendente
                dall’attivazione per l’azienda.
              </p>
            )}
            {info.override?.override_reason && (
              <p className="text-sm">{info.override.override_reason}</p>
            )}
          </DialogContent>
        )}
      </Dialog>
      {/* Editor avanzato */}
      <Dialog
        open={editorOpen}
        onOpenChange={(open) => {
          setEditorOpen(open);
          if (!open) setEditorTarget(null);
        }}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editorTarget?.flag.name ?? "Feature"} — override per{" "}
              {companyName}
            </DialogTitle>
            <DialogDescription>
              Personalizza disponibilità, limite e scadenza per questa azienda.
              Le modifiche personali prevalgono sul piano. I campi vuoti
              ereditano il valore del piano.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <p className="rounded-md border p-3 text-sm" role="status">
              Dopo il salvataggio:{" "}
              {editorForm.is_enabled
                ? "funzionalità disponibile"
                : "funzionalità bloccata"}{" "}
              per {companyName}.
            </p>
            <div className="flex items-center justify-between gap-4 rounded-md border p-3">
              <div>
                <Label className="text-sm">Funzionalità abilitata</Label>
                <p className="text-xs text-muted-foreground">
                  Se spento, la feature viene bloccata per questa azienda anche
                  se inclusa nel piano.
                </p>
              </div>
              <Switch
                checked={editorForm.is_enabled}
                onCheckedChange={(v) =>
                  setEditorForm((f) => ({ ...f, is_enabled: v }))
                }
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="feature-editor-limit" className="text-xs">
                  Limite personalizzato
                </Label>
                <Input
                  id="feature-editor-limit"
                  type="number"
                  min={-1}
                  step="1"
                  placeholder="vuoto = piano"
                  value={editorForm.limit_value}
                  onChange={(e) =>
                    setEditorForm((f) => ({
                      ...f,
                      limit_value: e.target.value,
                    }))
                  }
                />
                <p className="text-[0.65rem] text-muted-foreground">
                  -1 = illimitato, 0 = bloccato, vuoto = eredita dal piano
                </p>
                {/* Preset limiti tipici */}
                <div className="flex gap-1 flex-wrap">
                  {["10", "50", "100", "1000", "0"].map((preset) => (
                    <Button
                      key={preset}
                      type="button"
                      size="sm"
                      variant="outline"
                      className="h-5 text-[9px] px-1.5"
                      onClick={() =>
                        setEditorForm((f) => ({ ...f, limit_value: preset }))
                      }
                    >
                      {preset === "0" ? "🔒 0" : preset}
                    </Button>
                  ))}
                  {editorForm.limit_value && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-5 text-[9px] px-1.5"
                      onClick={() =>
                        setEditorForm((f) => ({ ...f, limit_value: "" }))
                      }
                    >
                      ∞
                    </Button>
                  )}
                </div>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="feature-editor-price" className="text-xs">
                  Prezzo personalizzato (EUR/mese)
                </Label>
                <Input
                  id="feature-editor-price"
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="vuoto = piano"
                  value={editorForm.price_override}
                  onChange={(e) =>
                    setEditorForm((f) => ({
                      ...f,
                      price_override: e.target.value,
                    }))
                  }
                />
                <p className="text-[0.65rem] text-muted-foreground">
                  Registra il prezzo personale della funzionalità. Il
                  salvataggio non genera un addebito e non modifica
                  l’abbonamento Stripe.
                </p>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Scadenza override (opzionale)</Label>
              <Input
                type="datetime-local"
                value={editorForm.expires_at}
                onChange={(e) =>
                  setEditorForm((f) => ({ ...f, expires_at: e.target.value }))
                }
              />
              <p className="text-[0.65rem] text-muted-foreground">
                Dopo questa data l&apos;override decade automaticamente
              </p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Motivo / giustificativo</Label>
              <Input
                value={editorForm.override_reason}
                onChange={(e) =>
                  setEditorForm((f) => ({
                    ...f,
                    override_reason: e.target.value,
                  }))
                }
                placeholder="Es: cliente VIP, trial esteso, promo Q2"
              />
              {/* Preset motivi tipici */}
              <div className="flex gap-1.5 flex-wrap mt-1">
                {[
                  "Cliente VIP",
                  "Trial esteso",
                  "Demo evento",
                  "Partner strategico",
                  "Referral senior",
                ].map((preset) => (
                  <Button
                    key={preset}
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-6 text-[10px] px-2"
                    onClick={() =>
                      setEditorForm((f) => ({ ...f, override_reason: preset }))
                    }
                  >
                    {preset}
                  </Button>
                ))}
              </div>
              {/* Preset scadenza rapida */}
              <div className="flex gap-1.5 flex-wrap mt-2">
                <span className="text-[10px] text-muted-foreground self-center">
                  Scadenza rapida:
                </span>
                {[
                  { label: "+7gg", days: 7 },
                  { label: "+30gg", days: 30 },
                  { label: "+90gg", days: 90 },
                  { label: "Fine anno", days: 0, useEndOfYear: true },
                ].map((preset) => (
                  <Button
                    key={preset.label}
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-6 text-[10px] px-2"
                    onClick={() => {
                      const target = preset.useEndOfYear
                        ? new Date(new Date().getFullYear(), 11, 31, 23, 59)
                        : new Date(
                            Date.now() + preset.days * 24 * 60 * 60 * 1000,
                          );
                      const localISO = new Date(
                        target.getTime() - target.getTimezoneOffset() * 60_000,
                      )
                        .toISOString()
                        .slice(0, 16);
                      setEditorForm((f) => ({ ...f, expires_at: localISO }));
                    }}
                  >
                    {preset.label}
                  </Button>
                ))}
                {editorForm.expires_at && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-6 text-[10px] px-2"
                    onClick={() =>
                      setEditorForm((f) => ({ ...f, expires_at: "" }))
                    }
                  >
                    Rimuovi scadenza
                  </Button>
                )}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Note (interne)</Label>
              <Textarea
                value={editorForm.notes}
                onChange={(e) =>
                  setEditorForm((f) => ({ ...f, notes: e.target.value }))
                }
                placeholder="Note operative riservate al team SuperAdmin"
                rows={2}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditorOpen(false)}>
              Annulla
            </Button>
            <Button
              onClick={() => saveMutation.mutate()}
              disabled={saveMutation.isPending}
            >
              {saveMutation.isPending && (
                <Loader2 className="h-4 w-4 animate-spin mr-1" />
              )}
              Salva override
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Conferma reset bulk */}
      <AlertDialog open={resetAllOpen} onOpenChange={setResetAllOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Ripristinare le funzionalità del catalogo ({activeCount})?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Le {activeCount} personalizzazioni del catalogo di{" "}
              <strong>{companyName}</strong> verranno rimosse anche per le righe
              nascoste dai filtri. Marchio e voci fuori catalogo restano
              invariati. Le funzionalità torneranno al comportamento del piano
              (o al default).
              <br />
              <strong className="text-foreground">
                Operazione irreversibile.
              </strong>
              <br />
              <span className="text-xs text-muted-foreground">
                Verrà loggato un evento aggregato in audit log con la lista
                delle keys rimosse.
              </span>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={resetAllMutation.isPending}>
              Annulla
            </AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive hover:bg-destructive/90"
              disabled={resetAllMutation.isPending}
              onClick={() => resetAllMutation.mutate()}
            >
              {resetAllMutation.isPending && (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              )}
              <Trash2 className="h-4 w-4 mr-2" />
              Reset {activeCount} override
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
