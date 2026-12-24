import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AlertTriangle, CheckCircle2, Mail, Ban, RefreshCw } from "lucide-react";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { AccessDenied } from "@/components/admin/AccessDenied";
import { toast } from "sonner";
import { format } from "date-fns";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { StatoVuoto } from "@/components/admin/fatturato/AreaUI";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { cn } from "@/lib/utils";
import { it } from "date-fns/locale";

// ─── Types ────────────────────────────────────────────────

interface DunningStep {
  day: number;
  label: string;
  subject: string;
  description: string;
  isAction?: boolean;
}

interface DunningAttempt {
  id: string;
  company_id: string;
  dunning_day: string;
  status: string;
  sent_at: string | null;
  retry_count: number;
  permanently_failed: boolean;
  error_message: string | null;
  companies?: { name: string; email: string } | null;
}

// ─── Constants ────────────────────────────────────────────

const DUNNING_SEQUENCE: DunningStep[] = [
  {
    day: 0,
    label: "Primo avviso",
    subject: "Il tuo abbonamento è scaduto",
    description: "Email soft: abbonamento scaduto, invito a rinnovare. Triggered immediatamente da Stripe payment_failed.",
  },
  {
    day: 3,
    label: "Urgenza",
    subject: "Rinnova il tuo abbonamento — accesso a rischio",
    description: "Email urgente: accesso sospeso a breve se non si rinnova entro 11 giorni.",
  },
  {
    day: 7,
    label: "Ultimo avviso",
    subject: "Ultimo avviso: account verrà sospeso tra 7 giorni",
    description: "Email critica: sospensione imminente in 7 giorni.",
  },
  {
    day: 14,
    label: "Sospensione automatica",
    subject: "Account sospeso",
    description: "Account sospeso automaticamente. Super admin notificato.",
    isAction: true,
  },
];

const TRIAL_SEQUENCE = [
  {
    key: "trial_expiring_3d",
    quando: "3 giorni prima della scadenza",
    label: "Trial in scadenza",
    subject: "Il tuo trial scade tra 3 giorni",
    description: "Reminder upsell per trial in scadenza.",
  },
  {
    key: "trial_expired_email",
    quando: "Alla scadenza",
    label: "Trial scaduto",
    subject: "Il tuo periodo di prova è terminato",
    description: "Invito a scegliere un piano. Trigger: cron giornaliero.",
  },
];

// ─── Hooks ────────────────────────────────────────────────

function useDunningAttempts() {
  return useQuery({
    queryKey: ["admin", "dunning-attempts"],
    queryFn: async (): Promise<DunningAttempt[]> => {
      const { data, error } = await (supabase
        .from("dunning_attempts" as never)
        .select("*, companies(name, email)")
        .order("sent_at", { ascending: false })
        .limit(100) as unknown as Promise<{ data: DunningAttempt[] | null; error: { message: string } | null }>);
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    refetchInterval: 60_000,
    staleTime: 30_000,
  });
}

function useDunningStats() {
  return useQuery({
    queryKey: ["admin", "dunning-stats"],
    queryFn: async () => {
      const sevenDaysAgo = new Date(Date.now() - 7 * 86400000).toISOString();
      const { data, error } = await (supabase
        .from("dunning_attempts" as never)
        .select("status, permanently_failed")
        .gte("sent_at" as never, sevenDaysAgo) as unknown as Promise<{
          data: Array<{ status: string; permanently_failed: boolean }> | null;
          error: { message: string } | null;
        }>);
      if (error) throw new Error(error.message);
      const rows = data ?? [];
      return {
        total: rows.length,
        sent: rows.filter((r) => r.status === "sent").length,
        failed: rows.filter((r) => r.status === "failed").length,
        permanent: rows.filter((r) => r.permanently_failed).length,
      };
    },
    staleTime: 60_000,
  });
}

function useDunningSettings() {
  return useQuery({
    queryKey: ["admin", "dunning-settings"],
    queryFn: async () => {
      const keys = ["dunning_grace_days", "dunning_max_retries", "dunning_retry_delay_hours"];
      const { data, error } = await supabase
        .from("platform_settings")
        .select("key, value")
        .in("key", keys);
      if (error) throw new Error(error.message);
      const map: Record<string, string> = {};
      for (const row of data ?? []) {
        const r = row as { key: string; value: string };
        map[r.key] = r.value;
      }
      return {
        graceDays: map["dunning_grace_days"] ?? "14",
        maxRetries: map["dunning_max_retries"] ?? "3",
        retryDelayHours: map["dunning_retry_delay_hours"] ?? "2",
      };
    },
    staleTime: 60_000,
  });
}

const STATI: Record<string, { nome: string; classe?: string }> = {
  sent: { nome: "Inviato", classe: "text-emerald-700 dark:text-emerald-400" },
  failed: { nome: "Fallito", classe: "font-medium text-destructive" },
  skipped: { nome: "Saltato", classe: "text-muted-foreground" },
};

// ─── Main Page ────────────────────────────────────────────

export default function AdminDunningConfig() {
  const { permissions } = useSuperAdminPermissions();
  const qc = useQueryClient();
  const { data: stats } = useDunningStats();
  const { data: attempts = [], isLoading: attemptsLoading } = useDunningAttempts();
  const { data: settings, isLoading: settingsLoading } = useDunningSettings();
  const [settingsForm, setSettingsForm] = useState<Record<string, string>>({});

  const saveSettings = useMutation({
    mutationFn: async (updates: Record<string, string>) => {
      // platform_settings ha solo colonne: key, value, updated_at, updated_by
      const rows = Object.entries(updates).map(([key, value]) => ({
        key,
        value,
        updated_at: new Date().toISOString(),
      }));
      const { data, error } = await supabase
        .from("platform_settings")
        .upsert(rows, { onConflict: "key" })
        .select("key");
      if (error) throw new Error(error.message);
      if (!data || data.length === 0) {
        throw new Error("Salvataggio bloccato (0 righe). Verifica di essere super_admin.");
      }
    },
    onSuccess: () => {
      toast.success("Parametri dunning salvati");
      setSettingsForm({});
      void qc.invalidateQueries({ queryKey: ["admin", "dunning-settings"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const triggerDunning = useMutation({
    mutationFn: async () => {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/process-dunning`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session?.access_token ?? ""}`,
          },
          body: JSON.stringify({ triggered_by: "manual_admin" }),
        }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({})) as { error?: string };
        throw new Error(err.error ?? `HTTP ${res.status}`);
      }
      return res.json() as Promise<{ emails_sent?: number; processed?: number }>;
    },
    onSuccess: (data) => {
      toast.success(`Dunning eseguito: ${data.emails_sent ?? 0} email inviate`);
      void qc.invalidateQueries({ queryKey: ["admin", "dunning-attempts"] });
      void qc.invalidateQueries({ queryKey: ["admin", "dunning-stats"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const permanentFails = attempts.filter((a) => a.permanently_failed);

  // Guard DOPO tutti gli hooks (Rules of Hooks)
  if (!permissions.billing_write) return <AccessDenied />;

  const passi = [
    ...DUNNING_SEQUENCE.map((s) => ({
      chiave: String(s.day), quando: `Giorno ${s.day}`, nome: s.label, oggetto: s.isAction ? null : s.subject, cosa: s.description,
      nota: s.day === 0 ? "Parte da payment_failed" : s.isAction ? "Azione automatica" : null, azione: s.isAction,
    })),
    ...TRIAL_SEQUENCE.map((s) => ({ chiave: s.key, quando: s.quando, nome: s.label, oggetto: s.subject as string | null, cosa: s.description, nota: null as string | null, azione: false })),
  ];

  return (
    <>
      <ComandiPagina azioni={
        <Button onClick={() => triggerDunning.mutate()} disabled={triggerDunning.isPending} variant="outline" size="sm" className={BOTTONE_SECONDARIO}>
          <RefreshCw className={triggerDunning.isPending ? "animate-spin" : ""} />Esegui ora
        </Button>
      } />

      <NumeriPagina titolo="Ultimi 7 giorni" icona={Mail} numeri={[
        { nome: "Email inviate", valore: stats?.sent ?? "—" },
        { nome: "Fallite", valore: stats?.failed ?? "—", tono: (stats?.failed ?? 0) > 0 ? "critico" : undefined },
        { nome: "Definitivamente fallite", valore: stats?.permanent ?? "—", tono: (stats?.permanent ?? 0) > 0 ? "critico" : undefined },
        { nome: "Tentativi in tutto", valore: stats?.total ?? "—" },
      ]} />

      {permanentFails.length > 0 && (
        <p role="alert" className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{permanentFails.length} email fallite definitivamente — verifica il provider email e risolvi manualmente.</span>
        </p>
      )}

      <Card><CardContent className="p-3">
        <h2 className="mb-2 text-sm font-semibold">Parametri</h2>
        {settingsLoading ? <Skeleton className="h-16 w-full" /> : (
          <div className="grid items-start gap-3 sm:grid-cols-[repeat(3,minmax(0,14rem))_auto] sm:justify-start">
                <div className="space-y-1">
                  <Label htmlFor="grazia" className="text-xs">Giorni grazia (sospensione)</Label>
                  <Input id="grazia" type="number" min={7} max={30} className="h-9"
                    value={settingsForm["dunning_grace_days"] ?? settings?.graceDays ?? "14"}
                    onChange={(e) => setSettingsForm((p) => ({ ...p, dunning_grace_days: e.target.value }))} />
                  <p className="text-xs text-muted-foreground">Default: 14 giorni</p>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="tentativi" className="text-xs">Tentativi massimi per email</Label>
                  <Input id="tentativi" type="number" min={1} max={5} className="h-9"
                    value={settingsForm["dunning_max_retries"] ?? settings?.maxRetries ?? "3"}
                    onChange={(e) => setSettingsForm((p) => ({ ...p, dunning_max_retries: e.target.value }))} />
                  <p className="text-xs text-muted-foreground">Default: 3</p>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="ore-retry" className="text-xs">Ore tra retry</Label>
                  <Input id="ore-retry" type="number" min={1} max={24} className="h-9"
                    value={settingsForm["dunning_retry_delay_hours"] ?? settings?.retryDelayHours ?? "2"}
                    onChange={(e) => setSettingsForm((p) => ({ ...p, dunning_retry_delay_hours: e.target.value }))} />
                  <p className="text-xs text-muted-foreground">Default: 2 ore</p>
                </div>
            <Button variant="outline" className="h-9 sm:mt-[22px]"
              onClick={() => {
                if (Object.keys(settingsForm).length === 0) return;
                saveSettings.mutate(settingsForm);
              }}
              disabled={saveSettings.isPending || Object.keys(settingsForm).length === 0}>
              {saveSettings.isPending ? "Salvataggio..." : "Salva parametri"}
            </Button>
          </div>
        )}
      </CardContent></Card>

      <Card className="overflow-hidden"><CardContent className="p-0">
        <h2 className="border-b px-3 py-2 text-sm font-semibold" title="Avviata da Stripe (invoice.payment_failed) e dal cron giornaliero">Sequenza dei solleciti
          <span className="font-normal text-muted-foreground max-md:hidden"> · parte da Stripe (invoice.payment_failed) e dal cron giornaliero</span>
        </h2>
        <Table>
          <TableHeader>
            <TableRow className="whitespace-nowrap">
              <TableHead>Quando</TableHead>
              <TableHead>Passo</TableHead>
              <TableHead>Oggetto dell'email</TableHead>
              <TableHead>Cosa succede</TableHead>
              <TableHead>Note</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {passi.map((p) => (
              <TableRow key={p.chiave} className="whitespace-nowrap">
                <TableCell>{p.quando}</TableCell>
                <TableCell className={cn("font-medium", p.azione && "text-destructive")}><span className="flex items-center gap-2">{p.azione ? <Ban className="h-4 w-4" /> : <Mail className="h-4 w-4 text-muted-foreground" />}{p.nome}</span></TableCell>
                <TableCell className="max-w-80 truncate" title={p.oggetto ?? undefined}>{p.oggetto ?? "—"}</TableCell>
                <TableCell className="max-w-96 truncate text-muted-foreground" title={p.cosa}>{p.cosa}</TableCell>
                <TableCell className="text-muted-foreground">{p.nota ?? "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent></Card>

      <Card className="overflow-hidden"><CardContent className="p-0">
        <h2 className="border-b px-3 py-2 text-sm font-semibold">Ultimi 100 tentativi <span className="font-normal text-muted-foreground">· si aggiorna ogni minuto</span></h2>
        {attemptsLoading ? (
          <div className="space-y-2 p-3">{[1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
        ) : attempts.length === 0 ? (
          <StatoVuoto icona={CheckCircle2} titolo="Nessun tentativo registrato" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="whitespace-nowrap">
                <TableHead>Azienda</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead>Stato</TableHead>
                <TableHead>Inviato</TableHead>
                <TableHead className="text-right">Tentativi</TableHead>
                <TableHead>Errore</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {attempts.map((a) => {
                const stato = a.permanently_failed ? { nome: "Fallito definitivo", classe: "font-medium text-destructive" } : STATI[a.status] ?? { nome: a.status };
                const nome = a.companies?.name ?? a.company_id.slice(0, 8);
                return (
                  <TableRow key={a.id} className="whitespace-nowrap">
                    <TableCell className="max-w-64 truncate font-medium" title={nome}>{nome}</TableCell>
                    <TableCell className="max-w-56 truncate text-muted-foreground" title={a.companies?.email}>{a.companies?.email || "—"}</TableCell>
                    <TableCell>{a.dunning_day}</TableCell>
                    <TableCell className={stato.classe}>{stato.nome}</TableCell>
                    <TableCell>{a.sent_at ? format(new Date(a.sent_at), "dd/MM HH:mm", { locale: it }) : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{a.retry_count > 0 ? a.retry_count : "—"}</TableCell>
                    <TableCell className={cn("max-w-64 truncate", a.error_message && "text-destructive")} title={a.error_message ?? undefined}>{a.error_message ?? "—"}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent></Card>
    </>
  );
}
