import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Link } from "react-router-dom";
import { CheckCircle2, Mail, Ban, RefreshCw } from "lucide-react";
import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";
import { Avviso } from "@/components/admin/ai-shared/Pezzi";
import { GIORNI_TOLLERANZA, nomeSollecito } from "@/lib/adminInsoluti";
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
  { day: 0, label: "Primo avviso", subject: "Il tuo abbonamento è scaduto", description: "Parte appena Stripe segnala che il pagamento non è riuscito." },
  { day: 3, label: "Secondo avviso", subject: "Rinnova il tuo abbonamento — accesso a rischio", description: "Se dopo 3 giorni non ha ancora pagato." },
  { day: 7, label: "Ultimo avviso", subject: "Ultimo avviso: account verrà sospeso tra 7 giorni", description: "Se dopo 7 giorni non ha ancora pagato." },
  { day: GIORNI_TOLLERANZA, label: "Sospensione", subject: "", description: `Solo se la sospensione automatica è accesa: il controllo di ogni notte sospende chi non paga da ${GIORNI_TOLLERANZA} giorni, contati dall'ultimo tentativo di addebito.`, isAction: true },
];

const TRIAL_SEQUENCE = [
  { key: "trial_expiring_3d", quando: "3 giorni prima", label: "Prova in scadenza", subject: "Il tuo trial scade tra 3 giorni", description: "Alle aziende in prova, per invitarle a scegliere un piano." },
  { key: "trial_expired_email", quando: "Alla scadenza", label: "Prova finita", subject: "Il tuo periodo di prova è terminato", description: "Alle aziende la cui prova è finita senza un piano." },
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
  sent: { nome: "Mandato", classe: "text-emerald-700 dark:text-emerald-400" },
  failed: { nome: "Non riuscito", classe: "font-medium text-destructive" },
  skipped: { nome: "Saltato", classe: "text-muted-foreground" },
};

// ─── Main Page ────────────────────────────────────────────

export default function AdminDunningConfig() {
  const { permissions } = useSuperAdminPermissions();
  const qc = useQueryClient();
  const { data: stats, isLoading: statsLoading, isError: statsError } = useDunningStats();
  const [conferma, setConferma] = useState(false);
  const { data: attempts = [], isLoading: attemptsLoading, isError: attemptsError, refetch: rileggiAttempts } = useDunningAttempts();
  const { data: settings, isLoading: settingsLoading, isError: settingsError, refetch: rileggiSettings } = useDunningSettings();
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
        throw new Error("Non salvato: il tuo accesso non può cambiare queste impostazioni.");
      }
    },
    onSuccess: () => {
      toast.success("Impostazioni salvate");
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
      toast.success(`Solleciti: ${data.emails_sent ?? 0} email mandate`);
      void qc.invalidateQueries({ queryKey: ["admin", "dunning-attempts"] });
      void qc.invalidateQueries({ queryKey: ["admin", "dunning-stats"] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const permanentFails = attempts.filter((a) => a.permanently_failed);

  // Guard DOPO tutti gli hooks (Rules of Hooks)
  if (!permissions.billing_write) return <AccessDenied />;

  const passi = [
    ...DUNNING_SEQUENCE.map((s) => ({ chiave: String(s.day), gruppo: "Chi non paga l'abbonamento", quando: s.day === 0 ? "Subito" : `Dopo ${s.day} giorni`, nome: s.label, oggetto: s.subject || null, cosa: s.description, azione: !!s.isAction })),
    ...TRIAL_SEQUENCE.map((s) => ({ chiave: s.key, gruppo: "Chi è in prova", quando: s.quando, nome: s.label, oggetto: s.subject as string | null, cosa: s.description, azione: false })),
  ];
  const riprova = (rileggi: () => void) => <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={rileggi}>Riprova</Button>;

  return (
    <>
      <ComandiPagina azioni={
        <Button onClick={() => setConferma(true)} disabled={triggerDunning.isPending} variant="outline" size="sm" className={BOTTONE_SECONDARIO}>
          <RefreshCw className={triggerDunning.isPending ? "animate-spin" : ""} />Manda ora
        </Button>
      } />

      <NumeriPagina titolo="Ultimi 7 giorni" icona={Mail} inAttesa={statsLoading} errore={statsError} numeri={[
        { nome: "Email inviate", valore: stats?.sent ?? "—" },
        { nome: "Non riuscite", valore: stats?.failed ?? "—", tono: (stats?.failed ?? 0) > 0 ? "critico" : undefined },
        { nome: "Abbandonate", valore: stats?.permanent ?? "—", tono: (stats?.permanent ?? 0) > 0 ? "critico" : undefined, spiega: "Email che il sistema ha smesso di riprovare" },
        { nome: "Tentativi in tutto", valore: stats?.total ?? "—" },
      ]} />

      {permanentFails.length > 0 && (
        <Avviso critico>{permanentFails.length === 1 ? "Un'email non è mai partita" : `${permanentFails.length} email non sono mai partite`}: il sistema ha smesso di riprovare. Senti tu l'azienda, qui sotto trovi quale.</Avviso>
      )}

      <Card className="overflow-hidden"><CardContent className="p-0">
        <h2 className="border-b px-3 py-2 text-sm font-semibold">Cosa parte da solo</h2>
        <ElencoTabella nome="Cosa parte da solo" righe={passi} chiave={(p) => p.chiave} gruppo={(p) => ({ nome: p.gruppo })}
          colonne={[
            { titolo: "Passo", cella: (p) => <span className={cn("inline-flex items-center gap-2 font-medium", p.azione && "text-destructive")}>{p.azione ? <Ban aria-hidden="true" className="h-4 w-4 shrink-0" /> : <Mail aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />}{p.nome}</span> },
            { titolo: "Quando", telefono: "destra", cella: (p) => p.quando },
            { titolo: "Cosa succede", telefono: "intera", classe: "max-w-[26rem] truncate text-muted-foreground", suggerimento: (p) => p.cosa, cella: (p) => p.cosa },
            { titolo: "Oggetto dell'email", telefono: "intera", classe: "max-w-80 truncate", suggerimento: (p) => p.oggetto, cella: (p) => p.oggetto ?? "—" },
          ]} />
        <p className="border-t px-3 py-2 text-xs text-muted-foreground">I testi di queste email sono fissi: quelli in <Link className="underline underline-offset-2" to="/admin/dunning-templates">Modelli di recupero</Link> valgono solo per le procedure automatiche.</p>
      </CardContent></Card>

      <Card className="overflow-hidden"><CardContent className="p-0">
        <h2 className="border-b px-3 py-2 text-sm font-semibold">Solleciti mandati <span className="font-normal text-muted-foreground">· gli ultimi 100</span></h2>
        {attemptsLoading ? (
          <div className="space-y-2 p-3">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
        ) : attemptsError ? (
          <div role="alert" className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm text-destructive">I solleciti mandati non sono stati letti.{riprova(() => void rileggiAttempts())}</div>
        ) : attempts.length === 0 ? (
          <StatoVuoto icona={CheckCircle2} titolo="Nessun sollecito mandato finora" />
        ) : (
          <ElencoTabella nome="Solleciti mandati" righe={attempts} chiave={(a) => a.id}
            colonne={[
              { titolo: "Azienda", classe: "max-w-64 truncate", suggerimento: (a) => a.companies?.name, cella: (a) => <Link className="font-medium hover:underline" to={`/admin/aziende/${a.company_id}`}>{a.companies?.name ?? "Azienda non trovata"}</Link> },
              { titolo: "Esito", telefono: "destra", cella: (a) => { const stato = a.permanently_failed ? { nome: "Abbandonato", classe: "font-medium text-destructive" } : STATI[a.status] ?? { nome: a.status, classe: undefined }; return <span className={stato.classe}>{stato.nome}</span>; } },
              { titolo: "Sollecito", cella: (a) => nomeSollecito(a.dunning_day) },
              { titolo: "Quando", cella: (a) => (a.sent_at ? format(new Date(a.sent_at), "d MMM yyyy, HH:mm", { locale: it }) : "—") },
              { titolo: "Email", classe: "max-w-56 truncate text-muted-foreground", suggerimento: (a) => a.companies?.email, cella: (a) => a.companies?.email || "—" },
              { titolo: "Riprove", numero: true, cella: (a) => a.retry_count || "—" },
              { titolo: "Errore", telefono: "intera", classe: "max-w-64 truncate", suggerimento: (a) => a.error_message, cella: (a) => (a.error_message ? <span className="text-destructive">{a.error_message}</span> : "—") },
            ]} />
        )}
      </CardContent></Card>

      <Card><CardContent className="space-y-3 p-3">
        <h2 className="text-sm font-semibold">Impostazioni</h2>
        <Avviso>Oggi questi valori si salvano ma nessun automatismo li legge: solleciti e sospensione seguono i tempi scritti sopra. Cambiarli qui non cambia nulla per i clienti.</Avviso>
        {settingsLoading ? <Skeleton className="h-16 w-full" />
          : settingsError ? <Avviso critico azioni={riprova(() => void rileggiSettings())}>Le impostazioni non sono state lette.</Avviso>
          : (
            <div className="grid items-end gap-3 sm:grid-cols-[repeat(3,minmax(0,14rem))_auto] sm:justify-start">
              {([
                ["dunning_grace_days", "Giorni prima della sospensione", settings?.graceDays, 7, 30],
                ["dunning_max_retries", "Riprove per ogni email", settings?.maxRetries, 1, 5],
                ["dunning_retry_delay_hours", "Ore tra una riprova e l'altra", settings?.retryDelayHours, 1, 24],
              ] as const).map(([chiave, nome, valore, min, max]) => (
                <div key={chiave} className="space-y-1">
                  <Label htmlFor={chiave} className="text-xs">{nome}</Label>
                  <Input id={chiave} type="number" min={min} max={max} className="h-9" value={settingsForm[chiave] ?? valore ?? ""}
                    onChange={(e) => setSettingsForm((p) => ({ ...p, [chiave]: e.target.value }))} />
                </div>
              ))}
              <Button variant="outline" className="h-9" onClick={() => saveSettings.mutate(settingsForm)} disabled={saveSettings.isPending || Object.keys(settingsForm).length === 0}>
                {saveSettings.isPending ? "Salvo…" : "Salva"}
              </Button>
            </div>
          )}
      </CardContent></Card>

      <AlertDialog open={conferma} onOpenChange={setConferma}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Mandare adesso i solleciti?</AlertDialogTitle>
            <AlertDialogDescription>
              Partono email vere: a chi non ha pagato e a chi ha la prova in scadenza o finita, se il loro sollecito è dovuto oggi. Di solito lo fa da solo ogni giorno, serve solo se quel giro è saltato.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annulla</AlertDialogCancel>
            <AlertDialogAction onClick={() => triggerDunning.mutate()}>Manda i solleciti</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
