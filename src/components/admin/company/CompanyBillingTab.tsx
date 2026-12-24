import { useMemo, useState, type ReactNode } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { escapeCsvCell } from "@/lib/csvExport";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

import { toast } from "sonner";
import { format } from "date-fns";
import { it } from "date-fns/locale";
import { Bot, MessageSquare, Phone, Loader2, Download, RotateCcw, Search, X } from "lucide-react";
import { CreditManagerCard } from "./CreditManagerCard";
import { CreditTransactionsTable } from "./CreditTransactionsTable";
import { PagineScheda, Riquadro, SchedaInAttesa, TabellaScheda } from "./Riquadro";
import { BOTTONE_NUOVO, BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { useSettingsDraftGuard } from "@/hooks/useSettingsDraftGuard";
import { useAuth } from "@/contexts/AuthContext";
import { formatCurrency } from "@/lib/formatters";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { BarraElenco, RICERCA_ELENCO } from "@/components/orders/BarraElenco";
import { cn } from "@/lib/utils";

const SERVICES = [
  { key: "ai_agents", label: "Agenti AI", icon: Bot },
  { key: "whatsapp", label: "WhatsApp", icon: MessageSquare },
  { key: "sms", label: "SMS", icon: MessageSquare },
  { key: "phone_numbers", label: "Numeri di Telefono", icon: Phone },
] as const;

const CREDIT_SERVICES = ["email", "ai_agents", "whatsapp", "sms"] as const;
type CreditService = (typeof CREDIT_SERVICES)[number];

interface BillingOverride {
  id: string;
  company_id: string;
  service: string;
  is_enabled: boolean;
  is_free: boolean;
  price_per_unit_eur: number | null;
  markup_multiplier: number | null;
  monthly_fee_eur: number | null;
  custom_notes: string | null;
  custom_max_orders: number | null;
  updated_at: string;
}

interface AdjustDialog {
  open: boolean;
  service: CreditService | "";
  direction: "add" | "deduct";
}

const PAGE_SIZE = 50;

/** Da computer i servizi stanno in tabella: stesse colonne per l'intestazione e per ogni riga. */
const COLONNE_SERVIZI = "xl:grid-cols-[minmax(12rem,1.6fr)_4.5rem_4.5rem_7rem_7rem_7rem_minmax(8rem,1fr)_9.5rem]";

const NOMI_SERVIZIO: Record<string, string> = { email: "Email", ai_agents: "Agenti AI", whatsapp: "WhatsApp", render: "Render", sms: "SMS" };

async function getFunctionErrorMessage(error: unknown): Promise<string> {
  const fallback =
    error instanceof Error
      ? error.message
      : "Errore durante l'aggiornamento crediti";
  const context = (error as { context?: unknown } | null)?.context;
  if (context instanceof Response) {
    try {
      const payload = (await context.clone().json()) as {
        error?: string;
        message?: string;
      };
      return payload.error || payload.message || fallback;
    } catch {
      try {
        const text = await context.clone().text();
        return text || fallback;
      } catch {
        return fallback;
      }
    }
  }
  return fallback;
}

/**
 * Form locale per un singolo Service Control.
 *
 * FIX critici applicati:
 * - INPUT CONTROLLATI: prima usava `defaultValue` (uncontrolled) → quando
 *   l'override cambiava per refetch, l'input non si aggiornava (mostrava
 *   sempre il valore al primo mount). Ora `value` con sync via useEffect.
 * - DEBOUNCE: prima ogni onBlur scatenava upsert separato, e cambiare
 *   4 campi in sequenza generava 4 mutation in race. Ora 1 useState locale
 *   con bottone "Salva" + indicatore "modificato" — esplicito, niente race.
 * - DEFAULT VISIBILE: prima placeholder "Default" non diceva quale.
 *   Ora se override null, l'input mostra il default come hint inline.
 * - RESET: bottone per cancellare l'override per quel servizio (DELETE row).
 */
export function ServiceControlRow({
  service,
  label,
  icon: Icon,
  override,
  planDefaults,
  onSave,
  onReset,
  isSaving,
  isResetting,
}: {
  service: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  override: BillingOverride | null;
  planDefaults: {
    price_per_unit_eur: number | null;
    markup_multiplier: number | null;
    monthly_fee_eur: number | null;
  };
  onSave: (payload: Partial<BillingOverride> & { service: string }) => void;
  onReset: () => void;
  isSaving: boolean;
  isResetting: boolean;
}) {
  const [isEnabled, setIsEnabled] = useState(override?.is_enabled ?? true);
  const [isFree, setIsFree] = useState(override?.is_free ?? false);
  const [price, setPrice] = useState(
    override?.price_per_unit_eur?.toString() ?? "",
  );
  const [markup, setMarkup] = useState(
    override?.markup_multiplier?.toString() ?? "",
  );
  const [fee, setFee] = useState(override?.monthly_fee_eur?.toString() ?? "");
  const [notes, setNotes] = useState(override?.custom_notes ?? "");

  // Detect "dirty" (l'utente ha modificato qualcosa)
  const isDirty =
    isEnabled !== (override?.is_enabled ?? true) ||
    isFree !== (override?.is_free ?? false) ||
    price !== (override?.price_per_unit_eur?.toString() ?? "") ||
    markup !== (override?.markup_multiplier?.toString() ?? "") ||
    fee !== (override?.monthly_fee_eur?.toString() ?? "") ||
    notes !== (override?.custom_notes ?? "");

  useSettingsDraftGuard(isDirty);

  const parseNumber = (s: string): number | null => {
    if (!s.trim()) return null;
    const n = parseFloat(s);
    return Number.isFinite(n) ? n : null;
  };

  const handleSave = () => {
    if (
      [price, fee].some(
        (v) => v.trim() && (!Number.isFinite(Number(v)) || Number(v) < 0),
      ) ||
      (markup.trim() &&
        (!Number.isFinite(Number(markup)) || Number(markup) < 1))
    ) {
      toast.error(
        "Inserisci importi validi e non negativi; il moltiplicatore deve essere almeno 1.",
      );
      return;
    }
    onSave({
      service,
      is_enabled: isEnabled,
      is_free: isFree,
      price_per_unit_eur: parseNumber(price),
      markup_multiplier: parseNumber(markup),
      monthly_fee_eur: parseNumber(fee),
      custom_notes: notes.trim() || null,
    });
  };

  // Toggle rapido: applica immediatamente solo per is_enabled / is_free
  // (operazioni "binary" senza ambiguità — meritano scrittura immediata)
  const toggleEnabled = (checked: boolean) => {
    setIsEnabled(checked);
  };
  const toggleFree = (checked: boolean) => {
    setIsFree(checked);
  };

  const importo = (nome: string, valore: string, cambia: (v: string) => void, base: number | null, step: string, min: string) => (
    <Input
      type="number"
      step={step}
      min={min}
      aria-label={`${nome} · ${label}`}
      placeholder={base != null ? `Default ${base}` : "Default"}
      value={valore}
      onChange={(e) => cambia(e.target.value)}
      className="h-8 w-full text-xs"
    />
  );
  const campo = (nome: string, contenuto: ReactNode) => (
    <label className="min-w-0 space-y-1">
      <span className="text-xs text-muted-foreground xl:hidden">{nome}</span>
      {contenuto}
    </label>
  );

  return (
    <div role="group" aria-label={label} className={cn("grid grid-cols-2 items-center gap-x-3 gap-y-2 px-3 py-2 md:grid-cols-4", COLONNE_SERVIZI, isDirty && "bg-orange-50 dark:bg-orange-950/40")}>
      <div className="col-span-2 flex min-w-0 items-center gap-2 text-sm xl:col-span-1">
        <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
        <span className="font-medium">{label}</span>
        <span className="truncate text-xs">
          {!isEnabled && <span className="text-destructive">Disabilitato</span>}
          {isFree && <span className="text-emerald-700 dark:text-emerald-400">{!isEnabled && " · "}Gratuito</span>}
          {override && <span className="text-orange-700 dark:text-orange-300" title="Tariffe diverse dal piano">{(!isEnabled || isFree) && " · "}Personalizzato</span>}
        </span>
      </div>
      <label className="flex items-center gap-2 text-xs text-muted-foreground"><Switch checked={isEnabled} onCheckedChange={toggleEnabled} disabled={isSaving} aria-label={`Abilitato · ${label}`} /><span className="xl:hidden">Abilitato</span></label>
      <label className="flex items-center gap-2 text-xs text-muted-foreground"><Switch checked={isFree} onCheckedChange={toggleFree} disabled={isSaving} aria-label={`Gratuito · ${label}`} /><span className="xl:hidden">Gratuito</span></label>
      {campo("Prezzo unitario (€)", importo("Prezzo unitario (€)", price, setPrice, planDefaults.price_per_unit_eur, "0.0001", "0"))}
      {campo("Markup (×)", importo("Markup (×)", markup, setMarkup, planDefaults.markup_multiplier, "0.1", "1"))}
      {campo("Fee mensile (€)", importo("Fee mensile (€)", fee, setFee, planDefaults.monthly_fee_eur, "1", "0"))}
      {campo("Note interne", <Input aria-label={`Note interne · ${label}`} placeholder="—" value={notes} onChange={(e) => setNotes(e.target.value)} className="h-8 w-full text-xs" />)}
      <div className="col-span-2 flex items-center gap-2 md:col-span-4 xl:col-span-1 xl:justify-end">
        {isDirty && (
          <>
            <span className="text-xs text-orange-700 xl:sr-only dark:text-orange-300">Modifiche non salvate</span>
            <Button size="sm" onClick={handleSave} disabled={isSaving} className={BOTTONE_NUOVO}>
              {isSaving && <Loader2 className="animate-spin" />}Salva modifiche
            </Button>
          </>
        )}
        {override && !isDirty && (
          <Button size="sm" variant="outline" onClick={onReset} disabled={isResetting} className={cn(BOTTONE_SECONDARIO, "text-destructive hover:text-destructive")}>
            {isResetting ? <Loader2 className="animate-spin" /> : <RotateCcw />}Rimuovi override
          </Button>
        )}
      </div>
    </div>
  );
}

export function CompanyBillingTab({ companyId }: { companyId: string }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { permissions } = useSuperAdminPermissions();
  const [adjustDialog, setAdjustDialog] = useState<AdjustDialog>({
    open: false,
    service: "",
    direction: "add",
  });
  const [adjustAmount, setAdjustAmount] = useState("");
  const [adjustReason, setAdjustReason] = useState("");
  const [adjustmentsPage, setAdjustmentsPage] = useState(0);
  const [rowVersions, setRowVersions] = useState<Record<string, number>>({});
  const [limiteScritto, setCustomMaxOrders] = useState<string | null>(null);

  // Filtri storico aggiustamenti (nuovi)
  const [adjustmentsServiceFilter, setAdjustmentsServiceFilter] =
    useState<string>("all");
  const [adjustmentsSearch, setAdjustmentsSearch] = useState("");

  // Plan pricing override
  const { data: planOverride, refetch: refetchOverride } = useQuery({
    queryKey: ["company-plan-override", companyId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("company_billing_overrides" as never)
        .select("*")
        .eq("company_id" as never, companyId as never)
        .eq("service" as never, "plan" as never)
        .maybeSingle();
      if (error) throw new Error(await getFunctionErrorMessage(error));
      return data as {
        custom_plan_price_eur: number | null;
        override_notes: string | null;
        override_expires_at: string | null;
      } | null;
    },
    enabled: !!companyId && permissions.pricing_override,
  });

  // Finché non si scrive, i campi mostrano quello che è salvato.
  const [prezzoScritto, setOverridePrice] = useState<string | null>(null);
  const [noteScritte, setOverrideNotes] = useState<string | null>(null);
  const [scadenzaScritta, setOverrideExpiry] = useState<string | null>(null);
  const overridePrice = prezzoScritto ?? planOverride?.custom_plan_price_eur?.toString() ?? "";
  const overrideNotes = noteScritte ?? planOverride?.override_notes ?? "";
  // Il database ha un timestamptz, il campo data vuole solo YYYY-MM-DD.
  const overrideExpiry = scadenzaScritta ?? planOverride?.override_expires_at?.slice(0, 10) ?? "";

  const saveOverrideMutation = useMutation({
    mutationFn: async () => {
      // FIX TIMEZONE: fine-giornata in ORA LOCALE (niente "Z"): salvando
      // 23:59:59 UTC, il badge (formattato in locale IT, UTC+1/+2) mostrava
      // il giorno DOPO quello inserito, mentre l'input mostrava quello giusto.
      const expiryIso = overrideExpiry
        ? new Date(`${overrideExpiry}T23:59:59.999`).toISOString()
        : null;
      const priceNum = overridePrice ? Number(overridePrice) : null;
      if (priceNum != null && (!Number.isFinite(priceNum) || priceNum < 0)) {
        throw new Error("Prezzo non valido");
      }
      const { error } = await supabase
        .from("company_billing_overrides" as never)
        .upsert(
          {
            company_id: companyId,
            service: "plan",
            custom_plan_price_eur: priceNum,
            override_notes: overrideNotes || null,
            override_expires_at: expiryIso,
            is_enabled: true,
            updated_at: new Date().toISOString(),
          } as never,
          { onConflict: "company_id,service" } as never,
        );
      if (error) throw new Error(await getFunctionErrorMessage(error));
    },
    onSuccess: () => {
      toast.success("Override prezzo salvato");
      // FIX: invalidation completa (prima solo refetchOverride)
      void refetchOverride();
      queryClient.invalidateQueries({
        queryKey: queryKeys.companyDetail.detail(companyId),
      });
      queryClient.invalidateQueries({
        queryKey: queryKeys.admin.companiesFull,
      });
      // MRR di Panoramica/Abbonamento (prezzo effettivo con override)
      queryClient.invalidateQueries({
        queryKey: ["company-plan-price-override", companyId],
      });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Mutation per RIMUOVERE l'override prezzo piano (delete row 'plan')
  const removeOverrideMutation = useMutation({
    mutationFn: async () => {
      const { error } = await supabase
        .from("company_billing_overrides" as never)
        .delete()
        .eq("company_id", companyId)
        .eq("service" as never, "plan" as never);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      toast.success("Override prezzo rimosso");
      setOverridePrice("");
      setOverrideNotes("");
      setOverrideExpiry("");
      void refetchOverride();
      queryClient.invalidateQueries({
        queryKey: queryKeys.companyDetail.detail(companyId),
      });
      queryClient.invalidateQueries({
        queryKey: queryKeys.admin.companiesFull,
      });
      queryClient.invalidateQueries({
        queryKey: ["company-plan-price-override", companyId],
      });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Fetch overrides
  const { data: overrides, isLoading: overridesLoading } = useQuery({
    queryKey: queryKeys.billingOverrides.byCompany(companyId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("company_billing_overrides" as never)
        .select("*")
        .eq("company_id", companyId);
      if (error) throw error;
      return (data ?? []) as unknown as BillingOverride[];
    },
  });

  // Fetch global limits override row (service = '_limits')
  const { data: limitsOverride } = useQuery({
    queryKey: [...queryKeys.billingOverrides.byCompany(companyId), "_limits"],
    queryFn: async () => {
      const { data } = await supabase
        .from("company_billing_overrides" as never)
        .select("custom_max_orders")
        .eq("company_id", companyId)
        .eq("service" as never, "_limits")
        .maybeSingle();
      return data as { custom_max_orders: number | null } | null;
    },
  });

  const customMaxOrders = limiteScritto ?? limitsOverride?.custom_max_orders?.toString() ?? "";

  // Save custom_max_orders limit override
  // FIX: validazione parseInt — accetta anche "-1" (illimitato) ma non NaN
  const saveLimitsOverride = useMutation({
    mutationFn: async (maxOrders: number | null) => {
      if (
        maxOrders !== null &&
        (!Number.isFinite(maxOrders) || !Number.isInteger(maxOrders))
      ) {
        throw new Error("Limite ordini deve essere intero (-1 = illimitato)");
      }
      if (maxOrders !== null && maxOrders < -1) {
        throw new Error("Limite ordini non può essere < -1");
      }
      const { error } = await supabase
        .from("company_billing_overrides" as never)
        .upsert(
          {
            company_id: companyId,
            service: "_limits",
            custom_max_orders: maxOrders,
            updated_at: new Date().toISOString(),
            updated_by: user?.id,
          } as never,
          { onConflict: "company_id,service" },
        );
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({
        queryKey: [
          ...queryKeys.billingOverrides.byCompany(companyId),
          "_limits",
        ],
      });
      toast.success("Limite ordini personalizzato salvato");
    },
    onError: (e: Error) => toast.error("Errore: " + e.message),
  });

  // Reset override per servizio (DELETE riga billing_overrides)
  const removeServiceOverrideMutation = useMutation({
    mutationFn: async (service: string) => {
      const { error } = await supabase
        .from("company_billing_overrides" as never)
        .delete()
        .eq("company_id", companyId)
        .eq("service" as never, service as never);
      if (error) throw error;
    },
    onSuccess: async (_data, service) => {
      await queryClient.invalidateQueries({
        queryKey: queryKeys.billingOverrides.byCompany(companyId),
      });
      setRowVersions((current) => ({
        ...current,
        [service]: (current[service] ?? 0) + 1,
      }));
      toast.success(`Override ${service} rimosso`);
    },
    onError: (e: Error) => toast.error("Errore reset: " + e.message),
  });

  // Fetch credit balances
  const { data: emailCredits } = useQuery({
    queryKey: queryKeys.admin.emailCredits(companyId),
    queryFn: async () => {
      const { data } = await supabase
        .from("email_credits")
        .select("balance_eur")
        .eq("company_id", companyId)
        .maybeSingle();
      return data;
    },
  });

  const { data: aiCredits } = useQuery({
    queryKey: queryKeys.admin.aiCreditsAdmin(companyId),
    queryFn: async () => {
      const { data } = await supabase
        .from("ai_credits" as never)
        .select("balance_eur")
        .eq("company_id", companyId)
        .maybeSingle();
      return data as { balance_eur: number } | null;
    },
  });

  const { data: waCredits } = useQuery({
    queryKey: queryKeys.admin.waCredits(companyId),
    queryFn: async () => {
      const { data } = await supabase
        .from("whatsapp_credits" as never)
        .select("balance_eur")
        .eq("company_id", companyId)
        .maybeSingle();
      return data as { balance_eur: number } | null;
    },
  });

  // SMS usa un wallet separato (sms_wallet.crediti = saldo EUR). Il saldo
  // disponibile è crediti − crediti_riservati (riservati = invii in corso).
  const { data: smsWallet } = useQuery({
    queryKey: queryKeys.admin.smsWallet(companyId),
    queryFn: async () => {
      const { data } = await supabase
        .from("sms_wallet" as never)
        .select("crediti, crediti_riservati")
        .eq("company_id", companyId)
        .maybeSingle();
      return data as { crediti: number; crediti_riservati: number } | null;
    },
  });

  // Fetch adjustments history with pagination
  const { data: adjustments, isLoading: adjustmentsLoading } = useQuery({
    queryKey: [
      ...queryKeys.admin.creditAdjustments(companyId),
      adjustmentsPage,
      adjustmentsServiceFilter,
    ],
    queryFn: async () => {
      // count SEMPRE "exact": con "planned" sulle pagine >0 Supabase ritorna
      // count=null → total=0 → adjustmentsTotalPages=1 → l'intero controllo di
      // paginazione spariva (impossibile tornare indietro o avanzare). La
      // tabella per-azienda è piccola, il costo del count esatto è trascurabile.
      let q = supabase
        .from("admin_credit_adjustments" as never)
        .select("*", { count: "exact" })
        .eq("company_id", companyId)
        .order("created_at", { ascending: false })
        .range(
          adjustmentsPage * PAGE_SIZE,
          (adjustmentsPage + 1) * PAGE_SIZE - 1,
        );
      if (adjustmentsServiceFilter !== "all") {
        q = q.eq("service" as never, adjustmentsServiceFilter as never);
      }
      const { data, error, count } = await q;
      if (error) throw error;
      return {
        rows: (data ?? []) as unknown as Array<{
          id: string;
          service: string;
          amount_eur: number;
          reason: string;
          created_by: string;
          created_at: string;
        }>,
        total: count ?? 0,
      };
    },
  });

  // FIX: search client-side dentro la pagina corrente
  const filteredAdjustments = useMemo(() => {
    const q = adjustmentsSearch.trim().toLowerCase();
    if (!q) return adjustments?.rows ?? [];
    return (adjustments?.rows ?? []).filter(
      (a) =>
        (a.reason ?? "").toLowerCase().includes(q) ||
        (a.service ?? "").toLowerCase().includes(q),
    );
  }, [adjustments?.rows, adjustmentsSearch]);

  // FIX: pagination corretta usando count (non length === PAGE_SIZE che dà falso positivo)
  const adjustmentsTotal = adjustments?.total ?? 0;
  const adjustmentsTotalPages = Math.max(
    1,
    Math.ceil(adjustmentsTotal / PAGE_SIZE),
  );

  // Upsert override
  const upsertOverride = useMutation({
    mutationFn: async (
      payload: Partial<BillingOverride> & { service: string },
    ) => {
      const { error } = await supabase
        .from("company_billing_overrides" as never)
        .upsert(
          {
            company_id: companyId,
            ...payload,
            updated_at: new Date().toISOString(),
            updated_by: user?.id,
          } as never,
          { onConflict: "company_id,service" },
        );
      if (error) throw error;
    },
    onSuccess: async (_data, payload) => {
      await queryClient.invalidateQueries({
        queryKey: queryKeys.billingOverrides.byCompany(companyId),
      });
      setRowVersions((current) => ({
        ...current,
        [payload.service]: (current[payload.service] ?? 0) + 1,
      }));
      toast.success("Impostazioni del servizio salvate");
    },
    onError: (e: Error) => toast.error("Errore: " + e.message),
  });

  // Adjust credits via edge function
  const adjustCredits = useMutation({
    mutationFn: async () => {
      const amount = parseFloat(adjustAmount);
      if (!amount || amount <= 0) throw new Error("Importo non valido");
      if (!adjustReason.trim()) throw new Error("Motivazione obbligatoria");
      if (!adjustDialog.service) throw new Error("Servizio non selezionato");

      const finalAmount =
        adjustDialog.direction === "deduct" ? -amount : amount;

      const { data, error } = await supabase.functions.invoke(
        "admin-adjust-credits",
        {
          body: {
            company_id: companyId,
            service: adjustDialog.service,
            amount_eur: finalAmount,
            reason: adjustReason.trim(),
          },
        },
      );
      if (error) throw new Error(await getFunctionErrorMessage(error));
      if (data?.error) throw new Error(data.error);
      return data;
    },
    onSuccess: (data) => {
      toast.success(
        `Crediti aggiornati: ${formatCurrency(data.balance_before)} → ${formatCurrency(data.balance_after)}`,
      );
      setAdjustDialog({ open: false, service: "", direction: "add" });
      setAdjustAmount("");
      setAdjustReason("");
      // FIX: reset alla prima pagina per vedere il nuovo record + invalidate complete
      setAdjustmentsPage(0);
      queryClient.invalidateQueries({
        queryKey: queryKeys.admin.emailCredits(companyId),
      });
      queryClient.invalidateQueries({
        queryKey: queryKeys.admin.aiCreditsAdmin(companyId),
      });
      queryClient.invalidateQueries({
        queryKey: queryKeys.admin.waCredits(companyId),
      });
      queryClient.invalidateQueries({
        queryKey: queryKeys.admin.smsWallet(companyId),
      });
      queryClient.invalidateQueries({
        queryKey: queryKeys.admin.creditAdjustments(companyId),
      });
      // Anche storico transazioni unificato (se montato)
      queryClient.invalidateQueries({
        queryKey: ["admin-credit-transactions-unified", companyId],
      });
      queryClient.invalidateQueries({
        queryKey: ["admin-credit-transactions-kpi", companyId],
      });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // FIX: getOverride memoizzato (Map by service) per evitare Array.find ad ogni render
  const overrideByService = useMemo(() => {
    const map = new Map<string, BillingOverride>();
    (overrides ?? []).forEach((o) => map.set(o.service, o));
    return map;
  }, [overrides]);

  // Saldo SMS disponibile = crediti − riservati
  const smsBalance =
    (smsWallet?.crediti ?? 0) - (smsWallet?.crediti_riservati ?? 0);

  const getBalance = (service: string) => {
    if (service === "email") return emailCredits?.balance_eur ?? 0;
    if (service === "ai_agents") return aiCredits?.balance_eur ?? 0;
    if (service === "whatsapp") return waCredits?.balance_eur ?? 0;
    if (service === "sms") return smsBalance;
    return 0;
  };

  // Saldo totale crediti (email + ai + whatsapp + sms)
  const totalCreditsBalance =
    (emailCredits?.balance_eur ?? 0) +
    (aiCredits?.balance_eur ?? 0) +
    (waCredits?.balance_eur ?? 0) +
    smsBalance;

  // Allarme: saldo negativo su qualsiasi servizio
  const hasNegativeBalance = CREDIT_SERVICES.some((s) => getBalance(s) < 0);

  // Export CSV degli aggiustamenti correnti (filtrati)
  const handleExportAdjustmentsCsv = () => {
    if (filteredAdjustments.length === 0) return;
    const escape = (v: string | number | null | undefined) =>
      escapeCsvCell(v, ",");
    const headers = [
      "Data",
      "Servizio",
      "Importo (EUR)",
      "Motivazione",
      "Creato da",
    ];
    const rows = filteredAdjustments.map((a) =>
      [
        escape(format(new Date(a.created_at), "yyyy-MM-dd HH:mm")),
        escape(a.service),
        escape(a.amount_eur.toFixed(4)),
        escape(a.reason),
        escape(a.created_by),
      ].join(","),
    );
    const csv = [headers.join(","), ...rows].join("\r\n");
    const blob = new Blob(["\uFEFF" + csv], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `credit-adjustments-${companyId.slice(0, 8)}-${format(new Date(), "yyyy-MM-dd")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Esportati ${filteredAdjustments.length} aggiustamenti`);
  };

  if (overridesLoading) return <SchedaInAttesa />;

  type Aggiustamento = (typeof filteredAdjustments)[number];
  const quando = (a: Aggiustamento) => format(new Date(a.created_at), "dd/MM/yy HH:mm", { locale: it });
  const importoAggiustamento = (a: Aggiustamento) => (
    <span className={a.amount_eur >= 0 ? "text-emerald-700 dark:text-emerald-400" : "text-destructive"}>{a.amount_eur >= 0 ? "+" : ""}{formatCurrency(a.amount_eur)}</span>
  );

  return (
    <div className="space-y-3">
      <CreditManagerCard companyId={companyId} />

      <Riquadro titolo="Controllo Servizi" nota="Interruttori e tariffe si applicano insieme con «Salva modifiche». Le quote email si gestiscono in «Quote email».">
        <div aria-hidden="true" className={cn("hidden gap-x-3 border-b px-3 py-2 text-xs font-medium text-muted-foreground xl:grid", COLONNE_SERVIZI)}>
          <span>Servizio</span><span>Abilitato</span><span>Gratuito</span><span>Prezzo unitario (€)</span><span>Markup (×)</span><span>Fee mensile (€)</span><span>Note interne</span><span />
        </div>
        <div className="divide-y">
          {SERVICES.map(({ key, label, icon }) => (
            <ServiceControlRow
              key={`${key}:${rowVersions[key] ?? 0}`}
              service={key}
              label={label}
              icon={icon}
              override={overrideByService.get(key) ?? null}
              planDefaults={{
                price_per_unit_eur: null, // TODO: caricare default dal piano se serve
                markup_multiplier: null,
                monthly_fee_eur: null,
              }}
              onSave={(payload) => upsertOverride.mutate(payload)}
              onReset={() => removeServiceOverrideMutation.mutate(key)}
              isSaving={upsertOverride.isPending}
              isResetting={removeServiceOverrideMutation.isPending && removeServiceOverrideMutation.variables === key}
            />
          ))}
        </div>
      </Riquadro>

      <div className="grid items-start gap-3 lg:grid-cols-2">
        {permissions.pricing_override && (
          <Riquadro
            titolo="Override Prezzo Piano"
            nota={planOverride?.custom_plan_price_eur != null && (
              <span className="text-orange-700 dark:text-orange-300">
                Attivo: {formatCurrency(planOverride.custom_plan_price_eur)}/mese
                {planOverride.override_expires_at && ` · scade il ${format(new Date(planOverride.override_expires_at), "dd/MM/yyyy", { locale: it })}`}
              </span>
            )}
            destra={planOverride?.custom_plan_price_eur != null && (
              <Button variant="outline" size="sm" className={cn(BOTTONE_SECONDARIO, "text-destructive hover:text-destructive")} disabled={removeOverrideMutation.isPending} onClick={() => removeOverrideMutation.mutate()}>
                {removeOverrideMutation.isPending ? <Loader2 className="animate-spin" /> : <X />}Rimuovi override
              </Button>
            )}
          >
            <div className="grid grid-cols-2 gap-3 p-3">
              <div className="space-y-1">
                <Label htmlFor="override-prezzo" className="text-xs">Prezzo mensile personalizzato (€)</Label>
                <Input id="override-prezzo" type="number" min="0" step="0.01" value={overridePrice} onChange={(e) => setOverridePrice(e.target.value)} placeholder={planOverride?.custom_plan_price_eur?.toString() ?? "Es. 49.00"} className="h-8 text-xs" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="override-scadenza" className="text-xs">Scadenza override</Label>
                <Input id="override-scadenza" type="date" value={overrideExpiry} onChange={(e) => setOverrideExpiry(e.target.value)} min={new Date().toLocaleDateString("en-CA")} className="h-8 text-xs" />
              </div>
              <div className="col-span-2 space-y-1">
                <Label htmlFor="override-note" className="text-xs">Note interne</Label>
                <Textarea id="override-note" value={overrideNotes} onChange={(e) => setOverrideNotes(e.target.value)} placeholder="Es: Deal commerciale Q1 2025 — accordo con CEO" rows={2} className="text-xs" />
              </div>
              <Button size="sm" className={cn(BOTTONE_NUOVO, "justify-self-start")} onClick={() => saveOverrideMutation.mutate()} disabled={saveOverrideMutation.isPending || !overridePrice.trim()}>
                {saveOverrideMutation.isPending && <Loader2 className="animate-spin" />}Salva Override
              </Button>
            </div>
          </Riquadro>
        )}

        <Riquadro titolo="Override Limiti di Piano">
          <div className="space-y-2 p-3">
            <Label htmlFor="limite-ordini" className="text-xs">Limite ordini personalizzato <span className="text-muted-foreground">(vuoto = piano)</span></Label>
            <div className="flex flex-wrap items-center gap-2">
              <Input id="limite-ordini" type="number" min="-1" step="1" placeholder="Es: 500 (-1 = ∞)" value={customMaxOrders} onChange={(e) => setCustomMaxOrders(e.target.value)} className="h-8 w-44 text-xs" />
              <Button
                size="sm"
                className={BOTTONE_NUOVO}
                disabled={saveLimitsOverride.isPending}
                onClick={() => {
                  // FIX: parseInt safe — rifiuta valori non numerici e NaN
                  const trimmed = customMaxOrders.trim();
                  if (!trimmed) {
                    saveLimitsOverride.mutate(null);
                    return;
                  }
                  const val = parseInt(trimmed, 10);
                  if (!Number.isFinite(val) || isNaN(val)) {
                    toast.error("Inserisci un numero intero valido");
                    return;
                  }
                  saveLimitsOverride.mutate(val);
                }}
              >
                {saveLimitsOverride.isPending && <Loader2 className="animate-spin" />}Salva
              </Button>
              {customMaxOrders && (
                <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} disabled={saveLimitsOverride.isPending} onClick={() => { setCustomMaxOrders(""); saveLimitsOverride.mutate(null); }}>
                  <X />Rimuovi
                </Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">Sovrascrive il limite ordini del piano. Imposta a <code>-1</code> per illimitato.</p>
          </div>
        </Riquadro>
      </div>

      <CreditTransactionsTable companyId={companyId} />

      <BarraElenco label="Filtri aggiustamenti" destra={filteredAdjustments.length > 0 && (
        <Button variant="outline" size="sm" onClick={handleExportAdjustmentsCsv} className={cn(BOTTONE_SECONDARIO, "max-sm:hidden")}><Download />CSV</Button>
      )}>
        <div className={RICERCA_ELENCO}>
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input aria-label="Cerca negli aggiustamenti" placeholder="Cerca motivo o servizio..." value={adjustmentsSearch} onChange={(e) => setAdjustmentsSearch(e.target.value)} className="h-8 pl-8 text-xs" />
        </div>
        <Select value={adjustmentsServiceFilter} onValueChange={(v) => { setAdjustmentsServiceFilter(v); setAdjustmentsPage(0); }}>
          <SelectTrigger aria-label="Servizio" className="h-8 w-36 shrink-0 text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tutti i servizi</SelectItem>
            {Object.entries(NOMI_SERVIZIO).map(([id, nome]) => <SelectItem key={id} value={id}>{nome}</SelectItem>)}
          </SelectContent>
        </Select>
        {(adjustmentsSearch || adjustmentsServiceFilter !== "all") && (
          <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => { setAdjustmentsSearch(""); setAdjustmentsServiceFilter("all"); setAdjustmentsPage(0); }}><X className="mr-1 h-3 w-3" />Azzera</Button>
        )}
      </BarraElenco>
      <Riquadro titolo="Storico Aggiustamenti" nota={adjustmentsTotal || undefined}>
        {adjustmentsLoading ? <SchedaInAttesa /> : !adjustments || adjustmentsTotal === 0 ? (
          <p className="p-3 text-sm text-muted-foreground">Nessun aggiustamento registrato.</p>
        ) : filteredAdjustments.length === 0 ? (
          <p className="p-3 text-sm text-muted-foreground">Nessun aggiustamento corrisponde a "{adjustmentsSearch}".</p>
        ) : (
          <TabellaScheda
            nome="Storico aggiustamenti"
            righe={filteredAdjustments}
            chiave={(a) => a.id}
            colonne={[
              { nome: "Data", cella: quando, classe: "text-muted-foreground tabular-nums" },
              { nome: "Servizio", cella: (a) => NOMI_SERVIZIO[a.service] ?? a.service },
              { nome: "Importo", cella: importoAggiustamento, destra: true, classe: "font-medium" },
              { nome: "Motivazione", cella: (a) => a.reason, title: (a) => a.reason, classe: "max-w-[20rem] truncate xl:max-w-[36rem]" },
            ]}
            telefono={(a) => (
              <>
                <p className="flex justify-between gap-2 font-medium"><span>{NOMI_SERVIZIO[a.service] ?? a.service}</span><span className="tabular-nums">{importoAggiustamento(a)}</span></p>
                <p className="text-xs text-muted-foreground">{quando(a)} · {a.reason}</p>
              </>
            )}
          />
        )}
        {adjustmentsTotalPages > 1 && (
          <PagineScheda
            testo={adjustmentsSearch ? `${filteredAdjustments.length} di ${adjustments?.rows.length ?? 0} (filtrate)` : `${adjustmentsTotal} aggiustamenti`}
            pagina={adjustmentsPage} pagine={adjustmentsTotalPages} onCambia={setAdjustmentsPage}
          />
        )}
      </Riquadro>

      {/* Adjust Dialog */}
      <Dialog
        open={adjustDialog.open}
        onOpenChange={(open) => {
          if (!open && adjustCredits.isPending) return; // blocca chiusura durante mutation
          if (!open)
            setAdjustDialog({ open: false, service: "", direction: "add" });
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {adjustDialog.direction === "add" ? "Aggiungi" : "Deduci"} Crediti
              — {adjustDialog.service}
            </DialogTitle>
            <DialogDescription>
              Inserisci l'importo e una motivazione obbligatoria.
              {adjustDialog.direction === "deduct" && (
                <span className="mt-1 block text-xs text-orange-700 dark:text-orange-300">
                  Il saldo non potrà scendere sotto 0 €.
                </span>
              )}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Importo (€)</Label>
              <Input
                type="number"
                min="0.01"
                step="0.01"
                value={adjustAmount}
                onChange={(e) => setAdjustAmount(e.target.value)}
                placeholder="0.00"
              />
              <div className="flex gap-1.5 flex-wrap">
                {[10, 25, 50, 100, 500].map((preset) => (
                  <Button
                    key={preset}
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 text-xs px-2"
                    onClick={() => setAdjustAmount(String(preset))}
                  >
                    €{preset}
                  </Button>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <Label>Motivazione *</Label>
              <Textarea
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                placeholder="Es: Bonus onboarding, Rimborso per disservizio..."
                rows={3}
              />
              <div className="flex gap-1.5 flex-wrap">
                {[
                  "Bonus onboarding",
                  "Rimborso disservizio",
                  "Promo commerciale",
                  "Compensazione errore fatturazione",
                ].map((reason) => (
                  <Button
                    key={reason}
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-6 text-[10px] px-2"
                    onClick={() => setAdjustReason(reason)}
                  >
                    {reason}
                  </Button>
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              disabled={adjustCredits.isPending}
              onClick={() =>
                setAdjustDialog({ open: false, service: "", direction: "add" })
              }
            >
              Annulla
            </Button>
            <Button
              onClick={() => adjustCredits.mutate()}
              disabled={
                adjustCredits.isPending || !adjustAmount || !adjustReason.trim()
              }
            >
              {adjustCredits.isPending && (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              )}
              Conferma
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
