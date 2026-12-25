import { useMemo, useState, type ReactNode } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeFunctionError";
import { queryKeys } from "@/lib/queryKeys";
import { NumeriPagina } from "@/components/admin/NumeriPagina";
import { AvvisoArancio } from "@/components/admin/settings/AvvisoArancio";
import {
  Card, CardContent, CardDescription, CardHeader, CardTitle,
} from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  Tooltip, TooltipContent, TooltipProvider, TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Server, Wrench, Info, ExternalLink, Bot,
  Activity, ShieldCheck, Webhook, Mail, Cpu, FileText,
  Globe, AlertCircle, Copy, Check,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";

// ─── Tipi ────────────────────────────────────────────────

interface PlatformStats {
  totalCompanies: number;
  totalUsers: number;
  totalOrders: number;
  // Campi opzionali: potrebbero non essere restituiti dalla edge function
  activeCompanies?: number;
  trialCompanies?: number;
  suspendedCompanies?: number;
  churnedCompanies?: number;
  monthRevenue?: number;
  mrr?: number;
}

// ─── Numeri ──────────────────────────────────────────────

function NumeriPiattaforma({ stats, inAttesa, errore }: { stats: PlatformStats | undefined; inAttesa: boolean; errore: boolean }) {
  const fmt = (n?: number) => (n ?? 0).toLocaleString("it-IT");
  const attive = stats?.totalCompanies && stats.activeCompanies
    ? `${Math.round((stats.activeCompanies / stats.totalCompanies) * 100)}% attive` : undefined;

  return (
    <NumeriPagina titolo="Piattaforma" icona={Server} inAttesa={inAttesa} errore={errore} numeri={[
      { nome: "Aziende", valore: fmt(stats?.totalCompanies), dettaglio: attive },
      { nome: "Attive", valore: fmt(stats?.activeCompanies) },
      ...(stats?.trialCompanies !== undefined ? [{ nome: "In trial", valore: fmt(stats.trialCompanies) }] : []),
      { nome: "Sospese", valore: fmt(stats?.suspendedCompanies), tono: (stats?.suspendedCompanies ?? 0) > 0 ? "attenzione" as const : undefined },
      ...(stats?.churnedCompanies ? [{ nome: "Churn", valore: fmt(stats.churnedCompanies) }] : []),
      { nome: "Utenti", valore: fmt(stats?.totalUsers) },
      { nome: "Ordini", valore: fmt(stats?.totalOrders) },
      {
        nome: "MRR", spiega: "Ricavo mensile ricorrente",
        valore: stats?.mrr === undefined ? "—"
          : stats.mrr.toLocaleString("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0, useGrouping: "always" }),
      },
    ]} />
  );
}

/** Un dato per riga: nome a sinistra, valore a destra. */
function Voce({ nome, children }: { nome: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-t py-2 text-sm first:border-t-0">
      <dt className="text-muted-foreground">{nome}</dt>
      <dd className="min-w-0 truncate font-medium tabular-nums">{children}</dd>
    </div>
  );
}

// ─── Maintenance ─────────────────────────────────────────

function MaintenanceCard({
  settings, isLoading, onToggle, isSaving,
}: {
  settings: Record<string, { value: string }> | undefined;
  isLoading: boolean;
  onToggle: (value: boolean) => void;
  isSaving: boolean;
}) {
  const isActive = settings?.["maintenance_mode"]?.value === "true";

  return (
    <>
      {isActive && (
        <AvvisoArancio icona={Wrench} titolo="Segnale di manutenzione acceso">
          È un promemoria per il team: le aziende continuano a usare il gestionale. Per avvisarle pubblica un{" "}
          <Link to="/admin/annunci" className="font-medium underline">annuncio di manutenzione</Link>.
        </AvvisoArancio>
      )}
      <Card>
        <CardContent className="flex items-center justify-between gap-3 !p-3">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-sm font-semibold"><Wrench className="h-4 w-4" />Segnale di manutenzione</p>
            <p className="text-xs text-muted-foreground">
              Vale solo per il team: mostra «Manutenzione» nel menu del superadmin. Non blocca e non avvisa le aziende.
            </p>
          </div>
          <Switch
            aria-label="Segnale di manutenzione"
            checked={isActive}
            onCheckedChange={(v) => onToggle(v)}
            disabled={isSaving || isLoading}
          />
        </CardContent>
      </Card>
    </>
  );
}

// ─── SiteUrl con validazione + prefill ───────────────────

/** Valida URL: deve essere http(s) valido, senza trailing slash, dominio reale */
function validateSiteUrl(raw: string): { ok: boolean; error?: string; normalized?: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: "URL vuoto" };

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { ok: false, error: "URL non valido (es. https://app.example.com)" };
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    return { ok: false, error: "Solo http:// o https://" };
  }
  if (!url.hostname.includes(".") && url.hostname !== "localhost") {
    return { ok: false, error: "Dominio non valido" };
  }
  // Normalizza: rimuove trailing slash
  const normalized = url.origin + (url.pathname === "/" ? "" : url.pathname.replace(/\/$/, ""));
  return { ok: true, normalized };
}

function SiteUrlCard({
  settings, isLoading, onSave, isSaving,
}: {
  settings: Record<string, { value: string; masked?: string }> | undefined;
  isLoading: boolean;
  onSave: (updates: Record<string, string>) => void;
  isSaving: boolean;
}) {
  const current = settings?.["site_url"]?.value ?? "";
  // `null` = campo non toccato: mostra l'indirizzo salvato.
  const [bozza, setBozza] = useState<string | null>(null);
  const value = bozza ?? current;
  const [copied, setCopied] = useState(false);

  const validation = useMemo(() => validateSiteUrl(value), [value]);
  const isDirty = value.trim() !== current.trim() && value.trim() !== "";

  const handleSave = () => {
    if (!validation.ok || !validation.normalized) return;
    onSave({ site_url: validation.normalized });
  };

  const handleCopy = async () => {
    if (!current) return;
    try {
      await navigator.clipboard.writeText(current);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Impossibile copiare");
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Globe className="h-4 w-4" />URL Applicazione</CardTitle>
        <CardDescription className="flex items-center gap-1">
          URL pubblico dell'app
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Info className="h-3.5 w-3.5 text-muted-foreground cursor-help" />
              </TooltipTrigger>
              <TooltipContent className="max-w-xs">
                URL pubblico dell'applicazione, usato per generare link inviti admin e link
                firma offerte nelle email. Senza trailing slash.
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="space-y-2">
          <div className="flex gap-2">
            <Input
              aria-label="URL Applicazione"
              placeholder="https://app.example.com"
              value={value}
              onChange={(e) => setBozza(e.target.value)}
              className={cn(
                value && !validation.ok && "border-destructive focus-visible:ring-destructive"
              )}
              disabled={isLoading}
            />
            {current && (
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={handleCopy}
                title="Copia URL attuale"
                aria-label="Copia URL attuale"
              >
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              </Button>
            )}
          </div>
          {value && !validation.ok && validation.error && (
            <p className="text-xs text-destructive flex items-center gap-1">
              <AlertCircle className="h-3 w-3" /> {validation.error}
            </p>
          )}
          {validation.ok && validation.normalized && validation.normalized !== value && (
            <p className="text-xs text-muted-foreground">
              Sarà salvato come: <code className="font-mono">{validation.normalized}</code>
            </p>
          )}
          {current && (
            <p className="text-xs text-muted-foreground">
              Attuale: <code className="font-mono">{current}</code>
            </p>
          )}
        </div>
        <div className="flex gap-2">
          <Button
            onClick={handleSave}
            disabled={isSaving || !validation.ok || !isDirty}
          >
            {isSaving ? "Salvataggio..." : "Salva"}
          </Button>
          {isDirty && (
            <Button variant="ghost" onClick={() => setBozza(null)} disabled={isSaving}>
              Annulla
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

// ─── System Status ───────────────────────────────────────

function SystemStatusCard() {
  const { data: health, isLoading } = useQuery({
    queryKey: ["platform-health-check"],
    queryFn: async () => {
      const started = performance.now();
      // Ping leggero su tabella companies (RLS limiterà i risultati ma la query gira)
      const { error, count } = await supabase
        .from("companies")
        .select("id", { count: "exact", head: true });
      const latency = Math.round(performance.now() - started);
      return {
        db: !error,
        latency,
        count: count ?? null,
        error: error?.message,
      };
    },
    staleTime: 30 * 1000,
    refetchInterval: 60 * 1000,
  });

  const statusLabel =
    isLoading ? "Controllo..."
    : health?.db ? "Operativo"
    : "Errore";

  const latencyLabel = health?.latency
    ? health.latency < 200 ? "veloce"
    : health.latency < 500 ? "nella norma"
    : "lenta"
    : "";

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Activity className="h-4 w-4" />Stato sistema</CardTitle>
        <CardDescription>Salute connessione Supabase in tempo reale</CardDescription>
      </CardHeader>
      <CardContent>
        <dl>
          <Voce nome="Database"><span className={cn(health && !health.db && "text-destructive")}>{statusLabel}</span></Voce>
          <Voce nome="Latenza">{isLoading ? "..." : health?.latency ? `${health.latency}ms ${latencyLabel}` : "—"}</Voce>
          <Voce nome="RLS">attivo</Voce>
        </dl>
        {health?.error && (
          <Alert variant="destructive" className="mt-3">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription className="text-xs">{health.error}</AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  );
}

// ─── Quick Links ─────────────────────────────────────────

const QUICK_LINKS: Array<{
  to: string;
  icon: LucideIcon;
  label: string;
  desc: string;
}> = [
  {
    to: "/admin/impostazioni/audit",
    icon: FileText,
    label: "Registro attività",
    desc: "Cronologia delle azioni dei super admin",
  },
  {
    to: "/admin/ai?section=monitor",
    icon: Cpu,
    label: "Utilizzo AI",
    desc: "Utilizzo e costi dei modelli AI",
  },
  {
    to: "/admin/impostazioni/integrazioni",
    icon: Server,
    label: "Integrazioni",
    desc: "API keys e provider esterni",
  },
  {
    to: "/admin/impostazioni/api-mcp",
    icon: Bot,
    label: "API & MCP",
    desc: "Collega Claude e agenti AI alla piattaforma",
  },
  {
    to: "/admin/impostazioni/webhooks",
    icon: Webhook,
    label: "Webhook",
    desc: "Indirizzi esterni da avvisare",
  },
  {
    to: "/admin/impostazioni/email",
    icon: Mail,
    label: "Email",
    desc: "Mittente, dominio, modelli e consegna",
  },
  {
    to: "/admin/impostazioni/sicurezza",
    icon: ShieldCheck,
    label: "Sicurezza",
    desc: "2FA, sessioni, password",
  },
];

function QuickLinksCard() {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><ExternalLink className="h-4 w-4" />Accesso rapido</CardTitle>
        <CardDescription>Sezioni amministrative frequenti</CardDescription>
      </CardHeader>
      <CardContent className="!p-0">
        {QUICK_LINKS.map(({ to, icon: Icona, label, desc }) => (
          <Link key={to} to={to} className="flex items-center gap-3 border-t px-3 py-2 text-sm transition-colors hover:bg-muted/50">
            <Icona aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
            <span className="w-32 shrink-0 font-medium">{label}</span>
            <span className="min-w-0 truncate text-xs text-muted-foreground">{desc}</span>
          </Link>
        ))}
      </CardContent>
    </Card>
  );
}

// ─── Platform Info footer ────────────────────────────────

function PlatformInfoCard() {
  // Versione: prefer env var, fallback hardcoded
  const version =
    (import.meta.env.VITE_APP_VERSION as string | undefined) ?? "1.0.0";
  const commit =
    (import.meta.env.VITE_COMMIT_SHA as string | undefined)?.slice(0, 7) ?? null;
  const env = (import.meta.env.MODE as string) ?? "development";

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Server className="h-4 w-4" />Informazioni piattaforma</CardTitle>
        <CardDescription>Versione e configurazione ambiente</CardDescription>
      </CardHeader>
      <CardContent>
        <dl>
          <Voce nome="Versione">v{version}</Voce>
          <Voce nome="Commit">{commit ?? "—"}</Voce>
          <Voce nome="Ambiente"><span className="capitalize">{env}</span></Voce>
        </dl>
      </CardContent>
    </Card>
  );
}

// ─── Page ────────────────────────────────────────────────

export default function PlatformInfoTab() {
  const queryClient = useQueryClient();

  const { data: stats, isLoading, isError } = useQuery({
    queryKey: queryKeys.admin.platformStats,
    queryFn: async () => {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await supabase.functions.invoke("manage-super-admins", {
        body: { action: "stats" },
        headers: { Authorization: `Bearer ${session?.access_token}` },
      });
      if (res.error) throw new Error(await edgeErrorMessage(res.error, res.error.message));
      return res.data as PlatformStats;
    },
    staleTime: 5 * 60 * 1000,
  });

  const { data: settings, isLoading: settingsLoading } = useQuery({
    queryKey: queryKeys.admin.platformSettings,
    queryFn: async () => {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await supabase.functions.invoke("manage-super-admins", {
        body: { action: "get-settings" },
        headers: { Authorization: `Bearer ${session?.access_token}` },
      });
      if (res.error) throw new Error(await edgeErrorMessage(res.error, res.error.message));
      return res.data?.settings as Record<string, { value: string; masked?: string }> | undefined;
    },
    staleTime: 60 * 1000,
  });

  const saveMutation = useMutation({
    mutationFn: async (updates: Record<string, string>) => {
      const { data: { session } } = await supabase.auth.getSession();
      const res = await supabase.functions.invoke("manage-super-admins", {
        body: { action: "update-settings", settings: updates },
        headers: { Authorization: `Bearer ${session?.access_token}` },
      });
      if (res.error) throw new Error(await edgeErrorMessage(res.error, res.error.message));
      return res.data;
    },
    onSuccess: () => {
      toast.success("Configurazione salvata");
      queryClient.invalidateQueries({ queryKey: queryKeys.admin.platformSettings });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  return (
    <>
      <NumeriPiattaforma stats={stats} inAttesa={isLoading} errore={isError} />

      {/* Da xl due colonne: a sinistra cosa si cambia (manutenzione, indirizzo), a destra lo stato dei servizi. */}
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3 xl:grid-cols-2">
        <div className="min-w-0 space-y-3">
          <MaintenanceCard
            settings={settings}
            isLoading={settingsLoading}
            onToggle={(v) => saveMutation.mutate({ maintenance_mode: v ? "true" : "false" })}
            isSaving={saveMutation.isPending}
          />
          <SiteUrlCard
            settings={settings}
            isLoading={settingsLoading}
            onSave={(updates) => saveMutation.mutate(updates)}
            isSaving={saveMutation.isPending}
          />
          <PlatformInfoCard />
        </div>
        <div className="min-w-0 space-y-3">
          <SystemStatusCard />
          <QuickLinksCard />
        </div>
      </div>
    </>
  );
}
