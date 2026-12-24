import { MODULI_VENDITA } from "@/lib/moduli-vendita";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { queryKeys } from "@/lib/queryKeys";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { Loader2, SlidersHorizontal, Layers, RotateCcw, Search, Trash2 } from "lucide-react";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { cn } from "@/lib/utils";
import { AvvisoScheda } from "./AvvisoScheda";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { BarraElenco, RICERCA_ELENCO } from "@/components/orders/BarraElenco";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { Riquadro, SchedaInAttesa, TabellaScheda } from "./Riquadro";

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
  beta: "In sperimentazione",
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
const categoryLabel = (category: string) => CATEGORY_LABELS[category] ?? category;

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
  // `planId`/`planSlug` non sono più usati qui: la risoluzione ora è centralizzata
  // nel DB (RPC `resolve_company_features`). Li lasciamo in firma per retrocompat
  // con il chiamante (`CompanySubscriptionTab`) e per eventuali future estensioni.
  void planId;
  void planSlug;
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
    queryKey: queryKeys.featureFlags.companyResolved(companyId),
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

  const isLoading = flagsLoading || overridesLoading || resolvedLoading;

  // JOIN in JS: catalog flags + raw override (per editor) + risolto RPC (per stato effettivo)
  const rows: MergedRow[] = useMemo(() => {
    const overrideByKey = new Map(overrides.map((o) => [o.feature_key, o]));
    const resolvedByKey = new Map(resolved.map((r) => [r.feature_key, r]));
    return flags.map((flag) => {
      const ov = overrideByKey.get(flag.key) ?? null;
      const res = resolvedByKey.get(flag.key) ?? null;

      // Fallback fail-closed se la feature non è ancora nel set risolto (race di
      // caricamento): mostra il default_value del catalogo finché la RPC non arriva.
      const comingSoon = MODULI_VENDITA.some(
        (module) =>
          module.flag === flag.key && module.availability === "coming_soon",
      );
      const effectiveEnabled = !comingSoon && !!res?.is_enabled;
      const effectiveLimit = res?.limit_value ?? null;
      const source: EffectiveSource = res?.source ?? "default";

      return {
        flag,
        available: !!res && !comingSoon,
        comingSoon,
        override: ov,
        effectiveEnabled,
        effectiveLimit,
        source,
      };
    });
  }, [flags, overrides, resolved]);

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

  const activeCount = overrides.length;
  const totalCount = flags.length;
  const enabledCount = rows.filter((row) => row.available && row.effectiveEnabled).length;
  const disabledCount = rows.filter((row) => row.available && !row.effectiveEnabled).length;
  const unavailableCount = rows.filter((row) => !row.available).length;

  const [adesso] = useState(() => Date.now());

  // ── Filtering / search state ─────────────────────────────────────────
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [origine, setOrigine] = useState<"tutte" | "manuali" | "scadenza">("tutte");
  const [resetAllOpen, setResetAllOpen] = useState(false);

  // Counter override scaduti / in scadenza (≤7gg)
  const overrideStats = useMemo(() => {
    const now = adesso;
    const sevenDays = 7 * 24 * 60 * 60 * 1000;
    let expired = 0;
    let expiringSoon = 0;
    overrides.forEach((o) => {
      if (!o.expires_at) return;
      const ts = new Date(o.expires_at).getTime();
      if (ts < now) expired++;
      else if (ts - now < sevenDays) expiringSoon++;
    });
    return { expired, expiringSoon };
  }, [overrides, adesso]);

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
    const now = adesso;
    const sevenDays = 7 * 24 * 60 * 60 * 1000;
    return rows.filter((r) => {
      if (origine === "manuali" && !r.override) return false;
      if (categoryFilter !== "all" && r.flag.category !== categoryFilter)
        return false;
      if (q) {
        const hay =
          `${r.flag.name} ${r.flag.key} ${r.flag.description ?? ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (origine === "scadenza") {
        if (!r.override?.expires_at) return false;
        const ts = new Date(r.override.expires_at).getTime();
        if (ts >= now + sevenDays) return false;
      }
      return true;
    });
  }, [rows, search, categoryFilter, origine, adesso]);

  // Reset bulk: elimina TUTTI gli override per questa azienda + log audit aggregato
  const resetAllMutation = useMutation({
    mutationFn: async () => {
      if (overrides.length === 0) return;
      if (!user?.id) throw new Error("Utente non autenticato");
      const { error } = await supabase
        .from("company_feature_overrides")
        .delete()
        .eq("company_id", companyId);
      if (error) throw error;
      // Audit log aggregato (1 record bulk)
      await supabase.from("company_flag_audit_log").insert({
        company_id: companyId,
        changed_by: user.id,
        field_name: "feature_overrides",
        old_value: {
          bulk: true,
          count: overrides.length,
          keys: overrides.map((o) => o.feature_key),
        } as never,
        new_value: null,
        reason: `Reset bulk di ${overrides.length} override → fallback piano/default`,
      });
    },
    onSuccess: () => {
      invalidateAll();
      toast.success(`${overrides.length} override rimossi`);
      setResetAllOpen(false);
    },
    onError: (e: Error) =>
      toast.error("Errore reset bulk", { description: e.message }),
  });

  const hasActiveFilters =
    !!search ||
    categoryFilter !== "all" ||
    origine !== "tutte";

  if (flagsError || overridesError || resolvedError)
    return (
      <AvvisoScheda tono="errore" azione={
        <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => { void refetchFlags(); void refetchOverrides(); void refetchResolved(); }}>Riprova</Button>
      }>
        <strong>Funzionalità effettive.</strong> Impossibile verificare tutte le funzionalità. Gli interruttori restano disabilitati finché i dati non sono disponibili.
      </AvvisoScheda>
    );

  const scadenza = (r: MergedRow) => {
    if (!r.override?.expires_at) return "—";
    const quando = new Date(r.override.expires_at).getTime();
    const testo = format(quando, "dd/MM/yyyy HH:mm", { locale: it });
    if (quando < adesso) return <span className="font-medium text-destructive">Scaduta il {testo}</span>;
    return <span className={cn(quando - adesso < 7 * 86_400_000 && "font-medium text-orange-700 dark:text-orange-300")}>{testo}</span>;
  };
  const limite = ({ effectiveLimit: n }: MergedRow) => (n == null ? "—" : n === 0 ? "Bloccato" : n === -1 ? "Illimitato" : n.toLocaleString("it-IT"));
  const origineDi = ({ source }: MergedRow) =>
    source === "override" ? <span className="font-medium text-orange-700 dark:text-orange-300">Manuale</span> : source === "default" ? "Impostazione generale" : "Piano";
  const statoDi = (r: MergedRow) =>
    !r.available ? (r.comingSoon ? "In arrivo" : "Non disponibile") : r.effectiveEnabled ? "Attiva" : "Disattiva";
  const nomeDi = (r: MergedRow) => <>{r.flag.name}{r.flag.is_beta && <span className="font-normal text-muted-foreground"> · beta</span>}</>;
  const azioni = (r: MergedRow) => (
    <div className="flex items-center justify-end gap-1">
      <Button variant="ghost" size="icon" className="h-7 w-7" title="Avanzate" aria-label="Avanzate" onClick={() => openEditor(r)} disabled={!r.available}><SlidersHorizontal className="h-3.5 w-3.5" /></Button>
      {r.override && (
        <Button variant="ghost" size="icon" className="h-7 w-7" title="Ripristina" aria-label="Ripristina" disabled={resetMutation.isPending} onClick={() => resetMutation.mutate(r)}><RotateCcw className="h-3.5 w-3.5" /></Button>
      )}
    </div>
  );

  return (
    <>
      <NumeriPagina titolo="Funzionalità" icona={Layers} inAttesa={isLoading} numeri={[
        { nome: "Attive", valore: enabledCount },
        { nome: "Disattive", valore: disabledCount },
        { nome: "In arrivo / non disponibili", valore: unavailableCount },
        { nome: "Nel catalogo", valore: totalCount, spiega: "Tutte le funzionalità del catalogo, tranne il white label che ha la sua sezione" },
        ...(overrideStats.expired > 0 ? [{ nome: "Personalizzazioni scadute", valore: overrideStats.expired, tono: "critico" as const }] : []),
        ...(overrideStats.expiringSoon > 0 ? [{ nome: "In scadenza ≤7gg", valore: overrideStats.expiringSoon, tono: "attenzione" as const }] : []),
      ]} />

      <BarraElenco label="Filtri funzionalità" destra={activeCount > 0 && (
        <Button variant="outline" size="sm" className={cn(BOTTONE_SECONDARIO, "text-destructive hover:text-destructive")} onClick={() => setResetAllOpen(true)} disabled={resetAllMutation.isPending}>
          <Trash2 />Reset tutti ({activeCount})
        </Button>
      )}>
        <div className={RICERCA_ELENCO}>
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Cerca funzionalità" placeholder="Cerca una funzionalità..." value={search} onChange={(e) => setSearch(e.target.value)} className="h-8 pl-8 text-xs" />
        </div>
        {categories.length > 0 && (
          <Select value={categoryFilter} onValueChange={setCategoryFilter}>
            <SelectTrigger aria-label="Categoria" className="h-8 w-40 shrink-0 text-xs max-sm:w-28"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tutte categorie</SelectItem>
              {categories.map((c) => <SelectItem key={c} value={c}>{categoryLabel(c)}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        <Select value={origine} onValueChange={(v) => setOrigine(v as typeof origine)}>
          <SelectTrigger aria-label="Origine" className="h-8 w-40 shrink-0 text-xs max-sm:w-28"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="tutte">Tutte le origini</SelectItem>
            <SelectItem value="manuali">Solo override · {activeCount}</SelectItem>
            <SelectItem value="scadenza">In scadenza o scaduti · {overrideStats.expired + overrideStats.expiringSoon}</SelectItem>
          </SelectContent>
        </Select>
        {hasActiveFilters && (
          <Button variant="ghost" size="sm" className={BOTTONE_SECONDARIO} onClick={() => { setSearch(""); setCategoryFilter("all"); setOrigine("tutte"); }}>Reset filtri</Button>
        )}
      </BarraElenco>

      <Riquadro titolo="Funzionalità effettive" nota={`${activeCount} personalizzazioni manuali`}>
        <p className="border-b px-3 py-1.5 text-xs text-muted-foreground">
          Una modifica manuale prevale sul piano; «Ripristina» torna alle impostazioni del piano. Ogni modifica apre un riepilogo prima del salvataggio.
        </p>
        {isLoading ? <SchedaInAttesa /> : filteredRows.length === 0 ? (
          <p className="px-3 py-3 text-sm text-muted-foreground">
            {hasActiveFilters ? "Nessuna feature corrisponde ai filtri correnti" : "Nessuna feature configurata"}
          </p>
        ) : (
          <TabellaScheda
            righe={filteredRows}
            chiave={(r) => r.flag.key}
            colonne={[
              { nome: "Funzionalità", cella: nomeDi, classe: "max-w-[13rem] truncate font-medium", title: (r) => [r.flag.name, r.flag.key, r.flag.description].filter(Boolean).join(" · ") },
              { nome: "Descrizione", cella: (r) => r.flag.description || "—", classe: "max-w-[10rem] truncate text-muted-foreground 2xl:max-w-[18rem]", title: (r) => r.flag.description ?? undefined, soloComputer: true },
              { nome: "Chiave", cella: (r) => r.flag.key, classe: "max-w-[9rem] truncate text-muted-foreground 2xl:max-w-[14rem]", title: (r) => r.flag.key, soloComputer: true },
              { nome: "Categoria", cella: (r) => (r.flag.category ? categoryLabel(r.flag.category) : "—"), classe: "max-w-[8rem] truncate" },
              { nome: "Stato", cella: (r) => (
                <span className="flex items-center gap-2">
                  <Switch
                    checked={r.effectiveEnabled}
                    disabled={saveMutation.isPending || !r.available}
                    aria-label={`Disponibilità ${r.flag.name}`}
                    onCheckedChange={(checked) => { openEditor(r); setEditorForm((form) => ({ ...form, is_enabled: checked })); }}
                  />
                  <span className="text-muted-foreground">{statoDi(r)}</span>
                </span>
              ) },
              { nome: "Limite", cella: limite, destra: true },
              { nome: "Scadenza", cella: scadenza, destra: true },
              { nome: "Origine", cella: origineDi },
              { nome: "Azioni", cella: azioni, destra: true, classe: "py-0.5" },
            ]}
            telefono={(r) => (
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{nomeDi(r)}</p>
                  {r.flag.description && <p className="text-xs text-muted-foreground">{r.flag.description}</p>}
                  <p className="flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                    <span className={cn(r.effectiveEnabled && "text-emerald-700 dark:text-emerald-400")}>{statoDi(r)}</span>
                    <span>{origineDi(r)}</span>
                    {r.effectiveLimit != null && <span>Limite {limite(r)}</span>}
                    {r.override?.expires_at && scadenza(r)}
                  </p>
                </div>
                {azioni(r)}
              </div>
            )}
          />
        )}
      </Riquadro>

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
                <Label htmlFor="feature-editor-abilitata" className="text-sm">Funzionalità abilitata</Label>
                <p className="text-xs text-muted-foreground">
                  Se spento, la feature viene bloccata per questa azienda anche
                  se inclusa nel piano.
                </p>
              </div>
              <Switch
                id="feature-editor-abilitata"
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
                <p className="text-xs text-muted-foreground">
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
                      className="h-7 px-2 text-xs"
                      onClick={() =>
                        setEditorForm((f) => ({ ...f, limit_value: preset }))
                      }
                    >
                      {preset === "0" ? "0 (bloccato)" : preset}
                    </Button>
                  ))}
                  {editorForm.limit_value && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-xs"
                      onClick={() =>
                        setEditorForm((f) => ({ ...f, limit_value: "" }))
                      }
                    >
                      Togli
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
                <p className="text-xs text-muted-foreground">
                  Registra il prezzo personale della funzionalità. Il
                  salvataggio non genera un addebito e non modifica
                  l’abbonamento Stripe.
                </p>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="feature-editor-scadenza" className="text-xs">Scadenza override (opzionale)</Label>
              <Input
                id="feature-editor-scadenza"
                type="datetime-local"
                value={editorForm.expires_at}
                onChange={(e) =>
                  setEditorForm((f) => ({ ...f, expires_at: e.target.value }))
                }
              />
              <p className="text-xs text-muted-foreground">
                Dopo questa data l&apos;override decade automaticamente
              </p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="feature-editor-motivo" className="text-xs">Motivo / giustificativo</Label>
              <Input
                id="feature-editor-motivo"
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
                    className="h-7 px-2 text-xs"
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
                <span className="text-xs text-muted-foreground self-center">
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
                    className="h-7 px-2 text-xs"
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
                    className="h-7 px-2 text-xs"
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
              <Label htmlFor="feature-editor-note" className="text-xs">Note (interne)</Label>
              <Textarea
                id="feature-editor-note"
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
              Eliminare tutti gli override ({activeCount})?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Tutti gli {activeCount} override locali per{" "}
              <strong>{companyName}</strong> verranno rimossi. Le feature
              torneranno al comportamento del piano (o al default).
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
    </>
  );
}
