import { useSettingsDraftGuard } from "@/hooks/useSettingsDraftGuard";
/**
 * SuperAdmin → CompanyDetail → "Email" tab.
 *
 * GHL-style per-company email control center. From here a super_admin can:
 *   • See the company's active plan and the monthly email quota + overage price
 *     included by that plan.
 *   • See current-month usage, remaining quota, and wallet balance (email_credits).
 *   • Override the monthly limit (cap) and the overage price for that specific company.
 *   • Flag the company as "Email gratuite" (no wallet deduction even when over quota).
 *   • Browse the most recent email delivery log entries filtered to this company.
 *
 * Data sources (single source of truth):
 *   - RPC `get_company_email_quota(company_id)`  → limit / price / usage / wallet
 *   - RPC `get_company_email_usage_breakdown(company_id, months)` → monthly trend
 *   - Table `email_delivery_log`                 → recent per-recipient log
 *   - Table `company_billing_overrides`          → override write target (service='email')
 */
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { AvvisoScheda } from "./AvvisoScheda";
import { ElencoDati, Riquadro, SchedaInAttesa, TabellaScheda } from "./Riquadro";
import { STATI_EMAIL, emailNonArrivata } from "./etichette";
import { BOTTONE_NUOVO, BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Progress } from "@/components/ui/progress";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { Mail, CheckCircle2, XCircle, Loader2, Save, RefreshCw, Trash2 } from "lucide-react";

type EmailQuota = {
  company_id: string;
  plan_id: string | null;
  plan_name: string | null;
  plan_slug: string | null;
  plan_limit: number | null;
  plan_price_eur: number | null;
  override_limit: number | null;
  override_price_eur: number | null;
  is_free: boolean;
  effective_limit: number;
  effective_price_eur: number;
  sent_this_month: number;
  remaining: number;
  over_quota: boolean;
  wallet_balance_eur: number;
  wallet_sends_blocked: boolean;
  computed_at: string;
};

type UsageBreakdown = {
  per_month: Array<{
    month: string;
    total: number;
    delivered: number;
    failed: number;
    charged_eur: number;
  }> | null;
  per_stream_current_month: Array<{
    stream: string;
    total: number;
    charged_eur: number;
  }> | null;
};

interface Props {
  companyId: string;
  companyName: string;
}

const fmtEur = (n: number | null | undefined) =>
  `€${Number(n ?? 0).toLocaleString("it-IT", {
    minimumFractionDigits: 4,
    maximumFractionDigits: 4,
  })}`;

const fmtEurShort = (n: number | null | undefined) =>
  `€${Number(n ?? 0).toLocaleString("it-IT", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const fmtInt = (n: number | null | undefined) =>
  Number(n ?? 0).toLocaleString("it-IT");

const fmtLimit = (n: number | null | undefined) =>
  n === -1 ? "Illimitato" : n == null ? "—" : fmtInt(n);

export function CompanyEmailTab({ companyId, companyName }: Props) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const confirm = useConfirm();

  // ── Quota via RPC ─────────────────────────────────────────────────────────
  const {
    data: quota,
    isLoading: quotaLoading,
    refetch: refetchQuota,
  } = useQuery<EmailQuota>({
    queryKey: ["company-email-quota", companyId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc(
        "get_company_email_quota" as never,
        { p_company_id: companyId } as never,
      );
      if (error) throw error;
      return data as EmailQuota;
    },
    staleTime: 30_000,
  });

  // ── Usage breakdown (last 3 months + per-stream current month) ───────────
  const { data: breakdown } = useQuery<UsageBreakdown>({
    queryKey: ["company-email-usage-breakdown", companyId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc(
        "get_company_email_usage_breakdown" as never,
        { p_company_id: companyId, p_months: 3 } as never,
      );
      if (error) throw error;
      return (data ?? {
        per_month: [],
        per_stream_current_month: [],
      }) as UsageBreakdown;
    },
    staleTime: 60_000,
  });

  // ── Custom sender domain (Sprint 7) ──────────────────────────────────────
  const { data: domainData, refetch: refetchDomain } = useQuery({
    queryKey: ["company-email-domain", companyId],
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke(
        "manage-email-domain",
        {
          body: { action: "get_status", company_id: companyId },
        },
      );
      if (error) throw error;
      return data as {
        domain: null | {
          id: string;
          domain: string;
          from_email: string;
          from_name: string | null;
          ee_spf_verified: boolean;
          ee_dkim_verified: boolean;
          ee_tracking_verified: boolean;
          sg_cname_1_valid: boolean;
          sg_cname_2_valid: boolean;
          sg_cname_3_valid: boolean;
          is_verified: boolean;
          is_active: boolean;
          verified_at: string | null;
        };
      };
    },
    staleTime: 30_000,
  });

  const reverifyDomainMutation = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke(
        "manage-email-domain",
        {
          body: { action: "verify_domain", company_id: companyId },
        },
      );
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      toast.success("Verifica DNS rilanciata");
      refetchDomain();
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : "Errore sconosciuto";
      toast.error("Errore verifica dominio", { description: msg });
    },
  });

  const toggleDomainActiveMutation = useMutation({
    mutationFn: async (active: boolean) => {
      const { error } = await supabase
        .from("company_email_domains")
        .update({ is_active: active })
        .eq("company_id", companyId);
      if (error) throw error;
    },
    onSuccess: (_, active) => {
      toast.success(
        active ? "Dominio custom riattivato" : "Dominio custom disattivato",
      );
      refetchDomain();
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : "Errore sconosciuto";
      toast.error("Errore aggiornamento stato", { description: msg });
    },
  });

  const removeDomainMutation = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.functions.invoke(
        "manage-email-domain",
        {
          body: { action: "remove_domain", company_id: companyId },
        },
      );
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      toast.success("Dominio custom rimosso");
      refetchDomain();
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : "Errore sconosciuto";
      toast.error("Errore rimozione dominio", { description: msg });
    },
  });

  // ── Delivery log (last 20 for this company) ──────────────────────────────
  const { data: recentLog = [], isLoading: logLoading } = useQuery({
    queryKey: ["company-email-delivery-log", companyId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("email_delivery_log")
        .select(
          "id, recipient, subject, status, provider, template_type, sent_at, error_message",
        )
        .eq("company_id", companyId)
        .order("sent_at", { ascending: false })
        .limit(20);
      if (error) throw error;
      return data ?? [];
    },
    staleTime: 30_000,
  });

  // ── Local form state (prefilled from quota) ──────────────────────────────
  const [isFree, setIsFree] = useState(false);
  const [customLimit, setCustomLimit] = useState<string>("");
  const [customPrice, setCustomPrice] = useState<string>("");
  const [saving, setSaving] = useState(false);
  const [baseline, setBaseline] = useState<EmailQuota | null>(null);
  const dirty =
    !!baseline &&
    (isFree !== baseline.is_free ||
      customLimit !==
        (baseline.override_limit == null
          ? ""
          : String(baseline.override_limit)) ||
      customPrice !==
        (baseline.override_price_eur == null
          ? ""
          : String(baseline.override_price_eur)));
  useSettingsDraftGuard(dirty || saving);

  // Il modulo si riempie una volta per azienda (e di nuovo dopo un salvataggio): un refetch non tocca la bozza.
  if (quota && baseline?.company_id !== companyId) {
    setBaseline({ ...quota, company_id: companyId });
    setIsFree(quota.is_free);
    setCustomLimit(quota.override_limit == null ? "" : String(quota.override_limit));
    setCustomPrice(quota.override_price_eur == null ? "" : String(quota.override_price_eur));
  }

  // ── Mutation: upsert override into company_billing_overrides ─────────────
  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!user?.id) throw new Error("Utente non autenticato");
      const parsedLimit =
        customLimit.trim() === "" ? null : parseInt(customLimit, 10);
      if (parsedLimit != null && Number.isNaN(parsedLimit)) {
        throw new Error("Limite mensile non valido");
      }
      const parsedPrice =
        customPrice.trim() === "" ? null : Number(customPrice);
      if (
        parsedPrice != null &&
        (!Number.isFinite(parsedPrice) || parsedPrice < 0)
      ) {
        throw new Error("Prezzo per email non valido");
      }

      const payload: Record<string, unknown> = {
        company_id: companyId,
        service: "email",
        is_enabled: true,
        is_free: isFree,
        custom_monthly_email_limit: parsedLimit,
        price_per_unit_eur: parsedPrice,
        updated_by: user.id,
        updated_at: new Date().toISOString(),
      };

      const { error } = await supabase
        .from("company_billing_overrides" as never)
        .upsert(
          payload as never,
          {
            onConflict: "company_id,service",
          } as never,
        );
      if (error) throw error;

      // Audit trail
      await supabase.from("company_flag_audit_log").insert({
        company_id: companyId,
        changed_by: user.id,
        field_name: "email_overrides",
        new_value: {
          is_free: isFree,
          custom_monthly_email_limit: parsedLimit,
          price_per_unit_eur: parsedPrice,
        },
        reason: "Override email da SuperAdmin (CompanyEmailTab)",
      });
    },
    onMutate: () => setSaving(true),
    onSuccess: async () => {
      toast.success("Override email salvato");
      await queryClient.invalidateQueries({
        queryKey: ["company-email-quota", companyId],
      });
      setBaseline(null);
      queryClient.invalidateQueries({
        queryKey: ["company-email-usage-breakdown", companyId],
      });
      // La mutation scrive anche su company_flag_audit_log: aggiorna il tab
      // Audit e la card override-audit senza aspettare il prossimo remount.
      queryClient.invalidateQueries({ queryKey: ["audit-log", companyId] });
      queryClient.invalidateQueries({
        queryKey: ["admin-company-flag-audit-log", companyId],
      });
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : "Errore sconosciuto";
      toast.error("Errore nel salvataggio", { description: msg });
    },
    onSettled: () => setSaving(false),
  });

  const resetMutation = useMutation({
    mutationFn: async () => {
      const { error } = await supabase
        .from("company_billing_overrides" as never)
        .delete()
        .eq("company_id", companyId)
        .eq("service" as never, "email");
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Override rimosso — l'azienda torna al piano standard");
      refetchQuota();
      queryClient.invalidateQueries({
        queryKey: ["company-email-quota", companyId],
      });
    },
    onError: (err: unknown) => {
      const msg = err instanceof Error ? err.message : "Errore sconosciuto";
      toast.error("Errore rimozione override", { description: msg });
    },
  });

  if (quotaLoading) return <SchedaInAttesa />;
  if (!quota) return <AvvisoScheda tono="errore">Impossibile caricare la quota email per questa azienda.</AvvisoScheda>;

  const hasActiveOverride =
    quota.override_limit != null ||
    quota.override_price_eur != null ||
    quota.is_free;

  const usagePct =
    quota.effective_limit === -1
      ? 0
      : quota.effective_limit > 0
        ? Math.min(100, (quota.sent_this_month / quota.effective_limit) * 100)
        : 0;

  const dominio = domainData?.domain;
  type Consegna = (typeof recentLog)[number];
  const quando = (r: Consegna) => new Date(r.sent_at).toLocaleString("it-IT", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const stato = (r: Consegna) => (
    <span className={emailNonArrivata(r.status) ? "font-medium text-destructive" : undefined} title={r.error_message ?? undefined}>{STATI_EMAIL[r.status] ?? r.status}</span>
  );
  type Mese = NonNullable<UsageBreakdown["per_month"]>[number];
  const mese = (m: Mese) => new Date(m.month).toLocaleDateString("it-IT", { month: "long", year: "numeric" });

  return (
    <div className="space-y-3">
      <NumeriPagina titolo="Email" icona={Mail} numeri={[
        { nome: "Piano attuale", valore: quota.plan_name ?? "Nessuno" },
        { nome: "Limite al mese", valore: fmtLimit(quota.effective_limit) },
        { nome: "Prezzo oltre quota", valore: quota.is_free ? "Gratis" : `${fmtEur(quota.effective_price_eur)}/email` },
        { nome: "Inviate questo mese", valore: fmtInt(quota.sent_this_month), tono: usagePct >= 90 ? "critico" : usagePct >= 70 ? "attenzione" : "neutro" },
        { nome: "Saldo wallet", valore: `${fmtEurShort(quota.wallet_balance_eur)}${quota.wallet_sends_blocked ? " · bloccato" : ""}`, tono: quota.wallet_sends_blocked ? "critico" : "neutro" },
      ]} />

      <div className="grid items-start gap-3 lg:grid-cols-2">
        <Riquadro titolo="Utilizzo mese corrente" destra={quota.over_quota && quota.effective_limit > 0 && !quota.is_free && (
          <span className="text-xs font-medium text-destructive">Oltre quota — addebito attivo</span>
        )}>
          <div className="space-y-2 p-3">
            <p className="text-sm">
              <strong className="tabular-nums">{fmtInt(quota.sent_this_month)}</strong>
              {quota.effective_limit !== 0 && ` / ${quota.effective_limit === -1 ? "∞" : fmtInt(quota.effective_limit)}`} email inviate
            </p>
            {quota.effective_limit > 0 && (
              <Progress value={usagePct} className="h-2" indicatorClassName={usagePct >= 90 ? "bg-destructive" : usagePct >= 70 ? "bg-orange-500" : undefined} />
            )}
            <p className="text-xs text-muted-foreground">
              {quota.is_free ? (
                "Invii gratuiti per concessione aziendale: nessun addebito sul wallet."
              ) : quota.effective_limit === -1 ? (
                "Piano con email transazionali illimitate."
              ) : quota.effective_limit === 0 ? (
                <>Nessuna email inclusa nella quota mensile. Gli invii sono a consumo: <strong>{fmtEur(quota.effective_price_eur)}</strong> per email. Il piano gratuito o regalato non rende automaticamente gratuiti i consumi.</>
              ) : quota.over_quota ? (
                <>Quota esaurita. Ogni ulteriore email costa <strong>{fmtEur(quota.effective_price_eur)}</strong> e viene addebitata sul wallet.</>
              ) : (
                <>Restano <strong>{fmtInt(quota.remaining)}</strong> email gratuite questo mese.</>
              )}
            </p>
          </div>
          {!!breakdown?.per_stream_current_month?.length && (
            <ElencoDati className="border-t px-3 py-1" dati={breakdown.per_stream_current_month.map((s) => [
              s.stream === "transactional" ? "Transazionali" : s.stream === "marketing" ? "Marketing" : s.stream,
              <span key="v" className="tabular-nums">{fmtInt(s.total)} <span className="text-xs font-normal text-muted-foreground">{fmtEurShort(s.charged_eur)} addebitati</span></span>,
            ] as const)} />
          )}
        </Riquadro>

        <Riquadro titolo="Override SuperAdmin" nota={hasActiveOverride && <span className="text-orange-700 dark:text-orange-300">Attivi per {companyName}</span>}>
          <div className="space-y-3 p-3">
            <label className="flex items-center justify-between gap-3 text-sm">
              <span>
                <span className="font-medium">Email gratuite</span>
                <span className="block text-xs text-muted-foreground">Nessun addebito anche al superamento della quota (utile per demo / trial).</span>
              </span>
              <Switch checked={isFree} onCheckedChange={setIsFree} aria-label="Email gratuite" />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor="email-limite" className="text-xs">Limite mensile custom <span className="font-normal text-muted-foreground">(default: {fmtLimit(quota.plan_limit)})</span></Label>
                <Input id="email-limite" type="number" placeholder={quota.plan_limit != null ? String(quota.plan_limit) : "500"} value={customLimit} onChange={(e) => setCustomLimit(e.target.value)} className="h-8 text-xs" />
                <p className="text-xs text-muted-foreground">-1 = illimitato. Vuoto = usa piano.</p>
              </div>
              <div className="space-y-1">
                <Label htmlFor="email-prezzo" className="text-xs">Prezzo per email oltre quota <span className="font-normal text-muted-foreground">(default: {fmtEur(quota.plan_price_eur)})</span></Label>
                <Input id="email-prezzo" type="number" step="0.0001" placeholder={quota.plan_price_eur != null ? String(quota.plan_price_eur) : "0.0015"} value={customPrice} onChange={(e) => setCustomPrice(e.target.value)} className="h-8 text-xs" />
                <p className="text-xs text-muted-foreground">EUR per email addebitata dopo la quota. Vuoto = usa piano.</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <p className="min-w-0 flex-1 basis-60 text-xs text-muted-foreground">Le modifiche si applicano dopo «Salva override» e vengono registrate nello storico.</p>
              <Button variant="outline" size="sm" className={cn(BOTTONE_SECONDARIO, "text-destructive hover:text-destructive")} onClick={() => resetMutation.mutate()} disabled={!hasActiveOverride || resetMutation.isPending || saving}>
                {resetMutation.isPending && <Loader2 className="animate-spin" />}Rimuovi override
              </Button>
              <Button size="sm" className={BOTTONE_NUOVO} onClick={() => saveMutation.mutate()} disabled={saving}>
                {saving ? <Loader2 className="animate-spin" /> : <Save />}{saving ? "Salvataggio…" : "Salva override"}
              </Button>
            </div>
          </div>
        </Riquadro>
      </div>

      <Riquadro
        titolo="Dominio email custom"
        nota={dominio && (dominio.is_verified && dominio.is_active
          ? <span className="text-emerald-700 dark:text-emerald-400">Attivo</span>
          : dominio.is_verified ? "Verificato, disattivato" : <span className="text-orange-700 dark:text-orange-300">Verifica DNS pendente</span>)}
        destra={dominio && <>
          <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => reverifyDomainMutation.mutate()} disabled={reverifyDomainMutation.isPending}>
            <RefreshCw className={cn(reverifyDomainMutation.isPending && "animate-spin")} />Verifica DNS di nuovo
          </Button>
          <Button
            variant="outline"
            size="sm"
            className={cn(BOTTONE_SECONDARIO, "text-destructive hover:text-destructive")}
            onClick={async () => {
              if (
                await confirm({
                  title: "Rimuovere il dominio email?",
                  description:
                    "Il dominio verrà scollegato e l'azienda non potrà più inviare email da questo dominio finché non lo riconfigura e verifica i DNS.",
                  confirmLabel: "Rimuovi",
                  variant: "destructive",
                })
              ) {
                removeDomainMutation.mutate();
              }
            }}
            disabled={removeDomainMutation.isPending}
          >
            <Trash2 />Rimuovi
          </Button>
        </>}
      >
        {!dominio ? (
          <p className="p-3 text-sm text-muted-foreground">
            Nessun dominio custom configurato. L'azienda può registrarne uno dalla sezione <em>Impostazioni → Dominio Email</em> del proprio portale:
            dopo la verifica dei record DNS su Elastic Email + SendGrid invierà dal proprio dominio (es. noreply@tuaazienda.it).
          </p>
        ) : (
          <div className="grid gap-x-6 px-3 py-1 lg:grid-cols-2">
            <ElencoDati className="min-w-0" dati={[
              ["Dominio", dominio.domain],
              ["Mittente", dominio.from_name ? `${dominio.from_name} <${dominio.from_email}@${dominio.domain}>` : `${dominio.from_email}@${dominio.domain}`],
              [
                <label key="n" htmlFor="dominio-attivo">Dominio attivo{!dominio.is_verified && <span className="text-xs"> (attivabile solo dopo la verifica DNS completa)</span>}</label>,
                <Switch key="v" id="dominio-attivo" checked={dominio.is_active} onCheckedChange={(v) => toggleDomainActiveMutation.mutate(v)} disabled={!dominio.is_verified || toggleDomainActiveMutation.isPending} />,
              ],
            ]} />
            <ul className="grid grid-cols-2 content-start gap-x-4 gap-y-1.5 py-2 text-sm sm:grid-cols-3 max-lg:border-t">
              {([
                ["EE SPF", dominio.ee_spf_verified],
                ["EE DKIM", dominio.ee_dkim_verified],
                ["EE Track", dominio.ee_tracking_verified],
                ["SG CNAME 1", dominio.sg_cname_1_valid],
                ["SG CNAME 2", dominio.sg_cname_2_valid],
                ["SG CNAME 3", dominio.sg_cname_3_valid],
              ] as [string, boolean][]).map(([nome, ok]) => (
                <li key={nome} className="flex items-center gap-1.5">
                  {ok ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" aria-label="Verificato" /> : <XCircle className="h-3.5 w-3.5 text-orange-600" aria-label="Da verificare" />}{nome}
                </li>
              ))}
            </ul>
          </div>
        )}
      </Riquadro>

      {!!breakdown?.per_month?.length && (
        <Riquadro titolo="Storico ultimi 3 mesi">
          <TabellaScheda
            nome="Email per mese"
            righe={breakdown.per_month}
            chiave={(m) => m.month}
            colonne={[
              { nome: "Mese", cella: mese, classe: "font-medium" },
              { nome: "Inviate", cella: (m) => fmtInt(m.total), destra: true },
              { nome: "Consegnate", cella: (m) => fmtInt(m.delivered), destra: true },
              { nome: "Fallite", cella: (m) => <span className={cn(m.failed > 0 && "text-destructive")}>{fmtInt(m.failed)}</span>, destra: true },
              { nome: "Addebitato", cella: (m) => fmtEurShort(m.charged_eur), destra: true, classe: "font-medium" },
            ]}
            telefono={(m) => (
              <>
                <p className="flex justify-between gap-2 font-medium"><span>{mese(m)}</span><span className="tabular-nums">{fmtEurShort(m.charged_eur)}</span></p>
                <p className="text-xs text-muted-foreground">{fmtInt(m.total)} inviate · {fmtInt(m.delivered)} consegnate · {fmtInt(m.failed)} fallite</p>
              </>
            )}
          />
        </Riquadro>
      )}

      <Riquadro titolo="Ultime consegne" nota="Ultimi 20 invii email per questa azienda, di qualsiasi tipo">
        {logLoading ? <SchedaInAttesa /> : recentLog.length === 0 ? (
          <p className="p-3 text-sm text-muted-foreground">Nessuna email registrata per questa azienda.</p>
        ) : (
          <TabellaScheda
            nome="Ultime consegne email"
            righe={recentLog}
            chiave={(r) => r.id}
            colonne={[
              { nome: "Quando", cella: quando, classe: "text-muted-foreground tabular-nums" },
              { nome: "Destinatario", cella: (r) => r.recipient, title: (r) => r.recipient, classe: "max-w-[14rem] truncate" },
              { nome: "Oggetto", cella: (r) => r.subject ?? "—", title: (r) => r.subject ?? undefined, classe: "max-w-[14rem] truncate font-medium xl:max-w-[30rem]" },
              { nome: "Template", cella: (r) => r.template_type ?? "—", title: (r) => r.template_type ?? undefined, classe: "max-w-[10rem] truncate text-muted-foreground" },
              { nome: "Stato", cella: stato },
            ]}
            telefono={(r) => (
              <>
                <p className="flex justify-between gap-2"><span className="min-w-0 truncate font-medium">{r.subject ?? "—"}</span><span className="shrink-0 text-xs">{stato(r)}</span></p>
                <p className="truncate text-xs text-muted-foreground">{r.recipient} · {quando(r)}{r.template_type && ` · ${r.template_type}`}</p>
              </>
            )}
          />
        )}
      </Riquadro>
    </div>
  );
}
