import { useNativeEmailAction } from "@/hooks/useNativeEmailAction";
/**
 * EmailOAuthConnectionsCard — GAP 7b
 *
 * Card personale per connettere Gmail / Outlook / IMAP:
 *   - Connettere Gmail / Outlook con OAuth (chiama email-oauth-start → redirect)
 *   - Vedere solo le connessioni attive dell'utente corrente
 *   - Disconnettere account (delete row)
 *   - Pollare manualmente (force sync)
 *
 * Multi-account supportato per utente. Se due utenti collegano la stessa
 * casella, ognuno vede e gestisce solo la propria connessione.
 */
import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertCircle, ArrowRight, CheckCircle2, ChevronDown, ChevronRight, Inbox, Loader2, Mail, Plug, RefreshCw, Server, Settings, Sparkles, Trash2, XCircle,
} from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { emailSyncPending } from "@/lib/email/syncPending";
import { cn } from "@/lib/utils";
import { ImapCustomDialog, type CasellaDaRicollegare } from "./ImapCustomDialog";
import { EmailSignatureEditor } from "./EmailSignatureEditor";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import type { JSX } from "react";
import { spiegaErroreCasella } from "@/lib/email/spiegaErroreCasella";
import { GoogleEmailPrivacyNotice } from "./GoogleEmailPrivacyNotice";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";

// Brand SVG icons per Gmail / Outlook / IMAP (no extra deps)
function GmailIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
      <path d="M24 5.457v13.909c0 .904-.732 1.636-1.636 1.636h-3.819V11.73L12 16.64l-6.545-4.91v9.273H1.636A1.636 1.636 0 0 1 0 19.366V5.457c0-2.023 2.309-3.178 3.927-1.964L5.455 4.64 12 9.548l6.545-4.91 1.528-1.145C21.69 2.28 24 3.434 24 5.457z" fill="#EA4335"/>
      <path d="M5.455 4.64L12 9.548V11.73L5.455 4.64z" fill="#FBBC04"/>
      <path d="M18.546 4.64v7.092L12 16.642V9.548l6.546-4.91z" fill="#34A853"/>
      <path d="M5.455 11.73L12 16.64V9.548L5.455 4.64v7.09z" fill="#4285F4"/>
    </svg>
  );
}

function OutlookIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
      <path d="M0 4.5v15c0 .276.224.5.5.5h13c.276 0 .5-.224.5-.5V18l8.5-2.5c.276-.083.5-.337.5-.625v-5.75c0-.288-.224-.542-.5-.625L14 6V4.5c0-.276-.224-.5-.5-.5H.5C.224 4 0 4.224 0 4.5z" fill="#0078D4"/>
      <circle cx="7" cy="12" r="3.5" fill="#fff"/>
      <text x="7" y="13.5" fontSize="4" fontWeight="bold" textAnchor="middle" fill="#0078D4">O</text>
    </svg>
  );
}

function ImapIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="3" y="6" width="18" height="13" rx="2" />
      <path d="M3 8l9 7 9-7" />
    </svg>
  );
}

interface OAuthConnectionMeta {
  id: string;
  provider: "gmail" | "outlook" | "imap";
  email_address: string;
  status: "active" | "expired" | "revoked" | "error";
  last_synced_at: string | null;
  last_sync_error: string | null;
  consecutive_errors: number;
  emails_fetched_total: number;
  poll_interval_minutes: number;
  expires_at: string | null;
  created_at: string;
  // 2026-05-27 — firma email personale (migration 20270527050000)
  signature_html?: string | null;
  signature_text?: string | null;
  // Servono a rimettere in piedi una casella IMAP senza ricrearla da zero.
  imap_host?: string | null;
  imap_port?: number | null;
  imap_secure?: boolean | null;
  imap_username?: string | null;
  smtp_host?: string | null;
  smtp_port?: number | null;
  smtp_secure?: boolean | null;
  provider_label?: string | null;
}

interface DiagnosticResult {
  ready: boolean;
  checklist: Record<string, { configured?: boolean; reachable?: boolean; ok?: boolean; preview?: string | null; error?: string; latency_ms?: number; count?: number; missing?: string[] }>;
  missing_steps: string[];
  next_action: string | null;
}

const PROVIDER_LABEL: Record<string, { name: string; color: string; Icon: (props: { className?: string }) => JSX.Element }> = {
  gmail: { name: "Gmail (Google)", color: "bg-rose-100 text-rose-700 border-rose-300", Icon: GmailIcon },
  outlook: { name: "Outlook (Microsoft)", color: "bg-blue-100 text-blue-700 border-blue-300", Icon: OutlookIcon },
  imap: { name: "IMAP/SMTP", color: "bg-violet-100 text-violet-700 border-violet-300", Icon: ImapIcon },
};

const STATUS_BADGE: Record<string, { label: string; color: string; icon: typeof CheckCircle2 }> = {
  active:  { label: "Collegata",     color: "bg-emerald-100 text-emerald-700 border-emerald-300", icon: CheckCircle2 },
  expired: { label: "Scaduto",    color: "bg-amber-100 text-amber-700 border-amber-300", icon: AlertCircle },
  revoked: { label: "Revocato",   color: "bg-slate-100 text-slate-700 border-slate-300", icon: XCircle },
  error:   { label: "Errore",     color: "bg-rose-100 text-rose-700 border-rose-300", icon: AlertCircle },
};

export function EmailOAuthConnectionsCard() {
  const t = useT();
  const qc = useQueryClient();
  const [adesso, setAdesso] = useState(Date.now);
  useEffect(() => {
    const intervallo = window.setInterval(() => setAdesso(Date.now()), 60_000);
    return () => window.clearInterval(intervallo);
  }, []);
  const { effectiveCompany, user, userRoles } = useAuth();
  const userId = user?.id ?? null;
  const canRead = useNativeEmailAction("email_caselle.1");
  const canConnect = useNativeEmailAction("email_caselle.2");
  const canUpdate = useNativeEmailAction("email_caselle.3");
  const canSync = useNativeEmailAction("email_operativa.9");
  // La diagnostica della configurazione (chiavi, webhook, secrets) serve a chi
  // gestisce la piattaforma, non a chi collega la sua casella: il 25/09/2026 un
  // cliente ha letto «Setup OAuth non completo · INBOUND_EMAIL_SECRET» e ha
  // pensato che Gmail non funzionasse. Ai clienti solo frasi semplici.
  const isSuperAdmin = userRoles?.includes("super_admin") ?? false;
  const dettaglioTecnico = (e: unknown) => (isSuperAdmin ? (messaggioErrore(e)) : undefined);
  const [connecting, setConnecting] = useState<"gmail" | "outlook" | null>(null);
  const [diagOpen, setDiagOpen] = useState(false);
  const [imapDialogOpen, setImapDialogOpen] = useState(false);
  const [imapDaRicollegare, setImapDaRicollegare] = useState<CasellaDaRicollegare | null>(null);

  // 🆕 Diagnostica setup OAuth (mostra cosa manca SE non tutto è configurato)
  const { data: diag, refetch: refetchDiag } = useQuery({
    queryKey: ["email-oauth-diagnostic", effectiveCompany?.id],
    enabled: !!effectiveCompany?.id,
    staleTime: 60_000,
    queryFn: async (): Promise<DiagnosticResult | null> => {
      const { data, error } = await supabase.functions.invoke<DiagnosticResult>(
        "email-oauth-diagnostic",
      );
      if (error) return null;
      return data ?? null;
    },
    retry: 0,
  });

  const { data: connections = [], isLoading } = useQuery({
    queryKey: ["email-oauth-connections", effectiveCompany?.id, userId],
    enabled: canRead && !!effectiveCompany?.id && !!userId,
    queryFn: async (): Promise<OAuthConnectionMeta[]> => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const q = (supabase as any)
        .from("v_email_oauth_connections_meta")
        .select("id, provider, email_address, status, last_synced_at, last_sync_error, consecutive_errors, emails_fetched_total, poll_interval_minutes, expires_at, created_at, user_id, signature_html, signature_text, imap_host, imap_port, imap_secure, imap_username, smtp_host, smtp_port, smtp_secure, provider_label")
        .eq("company_id", effectiveCompany!.id)
        .eq("user_id", userId);
      let { data, error } = await q.order("created_at", { ascending: false });
      // Fallback se signature_* non esiste ancora (migration pending)
      if (error && (error as { code?: string }).code === "42703") {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const retry = await (supabase as any)
          .from("v_email_oauth_connections_meta")
          .select("id, provider, email_address, status, last_synced_at, last_sync_error, consecutive_errors, emails_fetched_total, poll_interval_minutes, expires_at, created_at, user_id")
          .eq("company_id", effectiveCompany!.id)
          .eq("user_id", userId)
          .order("created_at", { ascending: false });
        data = retry.data;
        error = retry.error;
      }
      if (error) throw error;
      return (data ?? []) as OAuthConnectionMeta[];
    },
  });

  const startOAuth = useMutation({
    mutationFn: async (provider: "gmail" | "outlook") => {
      if (!canRead || !(canConnect || canUpdate)) throw new Error(t("Operazione email non autorizzata."));
      if (!effectiveCompany?.id) {
        throw new Error("Azienda attiva non disponibile");
      }
      setConnecting(provider);
      // Callback path dinamico: se siamo in /admin/* usa l'admin callback,
      // altrimenti quello azienda. Evita "context jumping" del routing dopo
      // il return da Google/Microsoft.
      const isAdminContext = window.location.pathname.startsWith("/admin/");
      const callbackPath = isAdminContext
        ? "/admin/impostazioni/integrazioni/email-callback"
        : "/azienda/impostazioni/integrazioni/email-callback";
      const redirectUri = `${window.location.origin}${callbackPath}`;
      const { data, error } = await supabase.functions.invoke<{ auth_url: string; state: string; error?: string }>(
        "email-oauth-start",
        { body: { provider, redirect_uri: redirectUri, company_id: effectiveCompany.id } },
      );
      if (error || !data?.auth_url) {
        throw new Error(data?.error ?? error?.message ?? t("Errore nell'avvio OAuth"));
      }
      // Salva state in sessionStorage per re-check lato callback
      sessionStorage.setItem("oauth_state", data.state);
      sessionStorage.setItem("oauth_provider", provider);
      sessionStorage.setItem("email_oauth_return_to", `${window.location.pathname}${window.location.search}`);
      // Redirect a Google/Microsoft
      window.location.href = data.auth_url;
    },
    onError: (e) => {
      setConnecting(null);
      console.error("[email-oauth-start]", e);
      toast.error(t("Non siamo riusciti ad aprire il collegamento"), {
        description: dettaglioTecnico(e) ?? t("Riprova tra qualche minuto; se succede ancora, scrivici e lo sistemiamo noi."),
      });
    },
  });

  const disconnect = useMutation({
    mutationFn: async (id: string) => {
      if (!canUpdate) throw new Error(t("Operazione email non autorizzata."));
      if (!effectiveCompany?.id || !userId) {
        throw new Error("Sessione utente non disponibile");
      }
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { error } = await (supabase as any)
        .from("email_oauth_connections")
        .delete()
        .eq("id", id)
        .eq("company_id", effectiveCompany!.id)
        .eq("user_id", userId);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("Connessione rimossa"));
      void qc.invalidateQueries({ queryKey: ["email-oauth-connections"] });
    },
    onError: (e) => toast.error(t("Non siamo riusciti a scollegare la casella"), {
      description: dettaglioTecnico(e) ?? t("Riprova tra qualche minuto."),
    }),
  });

  const forceSync = useMutation({
    mutationFn: async () => {
      if (!canSync) throw new Error(t("Operazione email non autorizzata."));
      const { data, error } = await supabase.functions.invoke("email-poll-inbox", {
        body: { source: "manual_force" },
      });
      if (error) throw new Error(error.message);
      return data;
    },
    onSuccess: (data) => {
      const stored = typeof data === "object" && data && "emails_stored" in data
        ? Number((data as { emails_stored?: number }).emails_stored ?? 0)
        : null;
      const pending = emailSyncPending(data);
      const notify = pending ? toast.info : toast.success;
      notify(pending ? t("Recupero email in corso") : t("Email aggiornate"), {
        description: pending ? t("La pagina disponibile è salvata. Il recupero delle altre email prosegue nei prossimi giri.") : stored == null ? t("Aggiorno la lista email.") : t("{stored} nuove email salvate nel client personale.", { stored: String(stored ?? "") }),
      });
      void qc.invalidateQueries({ queryKey: ["email-oauth-connections"] });
      void qc.invalidateQueries({ queryKey: ["email-client-connections"] });
      void qc.invalidateQueries({ queryKey: ["email-threads"] });
      void qc.invalidateQueries({ queryKey: ["email-folder-counts"] });
    },
    onError: (e) => toast.error(t("Aggiornamento non riuscito"), {
      description: dettaglioTecnico(e) ?? t("Riprova tra qualche minuto: nel frattempo le email si aggiornano comunque da sole."),
    }),
  });

  if (!canRead) return null;

  return (
    <Card className="border-violet-200 dark:border-violet-900">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Mail className="h-4 w-4 text-violet-600" />
          {t("Le mie email collegate")}
        </CardTitle>
        <CardDescription className="text-xs">
          {t("Collega il tuo Gmail, Outlook o un'altra casella (Aruba, Libero, iCloud…): le connessioni sono visibili solo a te. Se un collega collega la stessa casella, avrà una connessione separata sul suo utente.")}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {/* Hero AI: cosa fa l'AI con le tue email */}
        <div className="rounded-lg border border-orange-200 bg-gradient-to-br from-orange-50/60 via-amber-50/40 to-white p-3">
          <div className="flex items-start gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-orange-500 to-eic-amber-strong shadow-sm">
              <Sparkles className="h-4 w-4 text-white" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900">{t("Cosa fa l'AI con le tue email")}</p>
              <ul className="mt-1 grid gap-0.5 text-[11px] text-slate-600 sm:grid-cols-2">
                <li className="flex items-start gap-1">
                  <span className="text-emerald-600">✓</span>
                  <span>{t("Triage automatico ticket (priorità + categoria)")}</span>
                </li>
                <li className="flex items-start gap-1">
                  <span className="text-emerald-600">✓</span>
                  <span>{t("Bozze risposta intelligenti")}</span>
                </li>
                <li className="flex items-start gap-1">
                  <span className="text-emerald-600">✓</span>
                  <span>{t("Riepiloghi thread lunghi")}</span>
                </li>
                <li className="flex items-start gap-1">
                  <span className="text-emerald-600">✓</span>
                  <span>{t("Task & azioni operative")}</span>
                </li>
              </ul>
            </div>
          </div>
        </div>

        {/* 🆕 Setup diagnostic — visibile solo SE setup non completo */}
        {isSuperAdmin && diag && !diag.ready && (
          <div className="rounded-lg border border-amber-300 bg-amber-50/50 dark:bg-amber-950/20 dark:border-amber-900 p-3 space-y-2">
            <button
              type="button"
              onClick={() => setDiagOpen(!diagOpen)}
              className="w-full flex items-center justify-between gap-2 text-left"
            >
              <div className="flex items-center gap-2 min-w-0">
                <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-amber-800 dark:text-amber-200">
                    {t(diag.missing_steps.length === 1 ? "Setup OAuth non completo · {n} step mancante" : "Setup OAuth non completo · {n} steps mancante", { n: diag.missing_steps.length })}
                  </p>
                  <p className="text-xs text-amber-700 dark:text-amber-300 truncate">
                    {diag.next_action ?? t("Vedi dettagli")}
                  </p>
                </div>
              </div>
              {diagOpen ? <ChevronDown className="h-4 w-4 text-amber-600" /> : <ChevronRight className="h-4 w-4 text-amber-600" />}
            </button>
            {diagOpen && (
              <div className="space-y-1.5 pt-2 border-t border-amber-200 dark:border-amber-900">
                {Object.entries(diag.checklist).map(([key, val]) => {
                  const ok = val.configured ?? val.reachable ?? val.ok ?? false;
                  return (
                    <div key={key} className="flex items-start gap-2 text-xs">
                      {ok ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 mt-0.5 shrink-0" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5 text-rose-600 mt-0.5 shrink-0" />
                      )}
                      <div className="flex-1 min-w-0">
                        <code className="bg-background px-1 rounded text-[10px]">{key}</code>
                        {val.preview ? <span className="ml-1 text-muted-foreground">({val.preview})</span> : null}
                        {val.latency_ms != null ? <span className="ml-1 text-muted-foreground">{t("({latency_ms}ms)", { latency_ms: String(val.latency_ms ?? "") })}</span> : null}
                        {val.error ? (
                          <p className="text-[10px] text-amber-700 dark:text-amber-300 mt-0.5">{val.error}</p>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
                <div className="pt-2 flex items-center justify-between">
                  <p className="text-[10px] text-muted-foreground">
                    {t("Vedi")} <code className="bg-background px-1 rounded">scripts/SETUP-EMAIL-OAUTH.md</code> {t("per la guida completa")}
                  </p>
                  <button
                    type="button"
                    onClick={() => refetchDiag()}
                    className="text-[10px] text-primary hover:underline inline-flex items-center gap-1"
                  >
                    <RefreshCw className="h-3 w-3" />
                    {t("Re-check")}
                  </button>
                </div>
                <div className="pt-2 border-t border-amber-200 dark:border-amber-900">
                  <p className="text-[11px] text-amber-700 dark:text-amber-300">
                    {t("💡 Nel frattempo puoi comunque collegare la tua casella usando")}{" "}
                    <button
                      type="button"
                      disabled={!canConnect} onClick={() => setImapDialogOpen(true)}
                      className="underline font-medium hover:text-amber-900"
                    >
                      {t("Altro provider (IMAP)")}
                    </button>{" "}
                    {t("— funziona con Aruba, Libero, iCloud, Yahoo, Register e qualsiasi server custom senza bisogno di OAuth.")}
                  </p>
                </div>
              </div>
            )}
          </div>
        )}

        {isSuperAdmin && diag?.ready && (
          <div className="rounded-lg border border-emerald-300 bg-emerald-50/30 dark:bg-emerald-950/10 dark:border-emerald-900 p-2 flex items-center gap-2">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
            <p className="text-xs text-emerald-800 dark:text-emerald-300">
              {t("Setup OAuth completo. Pronto per connettere account.")}
            </p>
            <button
              type="button"
              onClick={() => setDiagOpen(!diagOpen)}
              className="ml-auto text-[10px] text-muted-foreground hover:text-foreground inline-flex items-center gap-1"
            >
              <Settings className="h-3 w-3" />
              {t("Diagnostica")}
            </button>
          </div>
        )}

        <GoogleEmailPrivacyNotice />

        {/* Bottoni connect — disabilita i provider OAuth con secrets mancanti.
            IMAP è sempre disponibile perché usa pgsodium, niente env var. */}
        {(() => {
          const diagUnavailable = diag == null;
          const gmailReady = diagUnavailable || (
            diag.checklist?.google_oauth_client_id?.configured !== false
            && diag.checklist?.google_oauth_client_secret?.configured !== false
          );
          const outlookReady = diagUnavailable || (
            diag.checklist?.ms_oauth_client_id?.configured !== false
            && diag.checklist?.ms_oauth_client_secret?.configured !== false
          );
          const nonAttivo = (servizio: string) =>
            t("Il collegamento con {servizio} non è ancora attivo. Intanto puoi usare «Altra casella email», oppure scriverci.", { servizio });
          const gmailTitle = gmailReady
            ? undefined
            : isSuperAdmin
              ? "OAuth Google non configurato — impostare GOOGLE_OAUTH_CLIENT_ID/SECRET"
              : nonAttivo("Gmail");
          const outlookTitle = outlookReady
            ? undefined
            : isSuperAdmin
              ? "OAuth Microsoft non configurato — impostare MS_OAUTH_CLIENT_ID/SECRET"
              : nonAttivo("Outlook");
          return (
            <div className="flex flex-wrap gap-2">
              <Button
                onClick={() => {
                  if (!gmailReady) {
                    toast.error(t("Gmail non ancora disponibile"), { description: gmailTitle });
                    return;
                  }
                  startOAuth.mutate("gmail");
                }}
                disabled={!canConnect || !!connecting || !gmailReady}
                variant="outline"
                className="gap-2"
                title={gmailTitle}
              >
                {connecting === "gmail" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <GmailIcon className="h-4 w-4" />
                )}
                {t("Connetti Gmail")}
              </Button>
              <Button
                onClick={() => {
                  if (!outlookReady) {
                    toast.error(t("Outlook non ancora disponibile"), { description: outlookTitle });
                    return;
                  }
                  startOAuth.mutate("outlook");
                }}
                disabled={!canConnect || !!connecting || !outlookReady}
                variant="outline"
                className="gap-2"
                title={outlookTitle}
              >
                {connecting === "outlook" ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <OutlookIcon className="h-4 w-4" />
                )}
                {t("Connetti Outlook")}
              </Button>
              <Button
                disabled={!canConnect} onClick={() => setImapDialogOpen(true)}
                variant={!gmailReady && !outlookReady ? "default" : "outline"}
                className="gap-2"
                title={t("Per Aruba, Libero, iCloud, Yahoo, Register e le altre caselle — sempre disponibile")}
              >
                <Server className="h-4 w-4" />
                {t("Altra casella email")}
              </Button>
            </div>
          );
        })()}
        {connections.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/50 dark:bg-emerald-950/10 dark:border-emerald-900 p-2.5">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            <div className="text-xs text-emerald-800 dark:text-emerald-300 flex-1">
              <strong>{connections.length}</strong> {connections.length === 1 ? t("casella connessa") : t("caselle connesse")} ·{" "}
              <span className="text-emerald-700 dark:text-emerald-400">{t("l'AI legge le tue email per supporto, triage e bozze")}</span>
            </div>
            <Button
              asChild
              size="sm"
              variant="default"
              className="gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              <Link to={typeof window !== "undefined" && window.location.pathname.startsWith("/admin/") ? "/admin/email" : "/azienda/email"}>
                <Inbox className="h-3.5 w-3.5" />
                {t("Apri inbox")}
                <ArrowRight className="h-3 w-3" />
              </Link>
            </Button>
            <Button
              onClick={() => forceSync.mutate()}
              disabled={!canSync || forceSync.isPending}
              variant="ghost"
              size="sm"
              className="gap-1.5"
              title={t("Controlla subito se ci sono email nuove")}
            >
              {forceSync.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              {t("Sync ora")}
            </Button>
          </div>
        )}

        {/* Lista connessioni */}
        {isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : connections.length === 0 ? (
          <div className="rounded-lg border-2 border-dashed border-violet-200 bg-violet-50/30 dark:bg-violet-950/10 dark:border-violet-900 py-6 px-4 text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-white border border-violet-200 shadow-sm">
              <Plug className="h-6 w-6 text-violet-600" />
            </div>
            <p className="text-sm font-medium text-slate-900">{t("Nessuna casella ancora collegata")}</p>
            <p className="text-xs mt-1 text-slate-600 max-w-md mx-auto">
              {t("Collega Gmail, Outlook o un'altra casella:")} <strong>{t("solo tu vedrai le tue email")}</strong>{t(". L'AI Silvio ti aiuterà a smistarle, rispondere e creare attività.")}
            </p>
            <div className="mt-4 flex flex-wrap gap-2 justify-center text-[10px] text-slate-500">
              <span className="rounded-full border border-rose-200 bg-white px-2 py-0.5">Gmail</span>
              <span className="rounded-full border border-blue-200 bg-white px-2 py-0.5">Outlook</span>
              <span className="rounded-full border border-violet-200 bg-white px-2 py-0.5">{t("Aruba/Libero/iCloud")}</span>
              <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5">{t("Altre caselle")}</span>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            {connections.map((c) => {
              const provider = PROVIDER_LABEL[c.provider];
              const ultimaSincronizzazione = c.last_synced_at ? new Date(c.last_synced_at).getTime() : NaN;
              const ricezioneDaVerificare = c.status === "active" && (
                !Number.isFinite(ultimaSincronizzazione) || adesso - ultimaSincronizzazione > Math.max(60, (c.poll_interval_minutes || 15) * 3) * 60_000
              );
              const status = STATUS_BADGE[c.status];
              const StatusIcon = status.icon;
              const ProviderIcon = provider.Icon;
              return (
                <div key={c.id} className="rounded-lg border p-3 space-y-2">
                  <div className="flex items-start gap-3">
                    <ProviderIcon className="h-6 w-6 shrink-0 mt-0.5" />
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-medium truncate">{c.email_address}</span>
                        <Badge variant="outline" className={cn("text-[10px] gap-1", provider.color)}>
                          <ProviderIcon className="h-3 w-3" />
                          {provider.name}
                        </Badge>
                        <Badge variant="outline" className={cn("text-[10px] gap-1", status.color)}>
                          <StatusIcon className="h-2.5 w-2.5" />
                          {t(status.label)}
                        </Badge>
                        {ricezioneDaVerificare && <Badge variant="outline" className="border-amber-300 bg-amber-50 text-[10px] text-amber-800 dark:bg-amber-950 dark:text-amber-200">{t("Ricezione da verificare")}</Badge>}
                        {(c.signature_html?.trim() || c.signature_text?.trim()) && (
                          <Badge variant="outline" className="text-[10px] gap-1 border-emerald-200 bg-emerald-50 text-emerald-700">
                            <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-500" />
                            {t("Firma attiva")}
                          </Badge>
                        )}
                      </div>
                      <div className="text-[11px] text-muted-foreground space-x-2">
                        <span>{t("{emails_fetched_total} email totali", { emails_fetched_total: String(c.emails_fetched_total ?? "") })}</span>
                        <span>·</span>
                        <span>
                          {t("Ultimo controllo:")} {c.last_synced_at
                            ? new Date(c.last_synced_at).toLocaleString("it-IT", { hour: "2-digit", minute: "2-digit", day: "2-digit", month: "short" })
                            : t("mai")}
                        </span>
                        <span>·</span>
                        <span>{t("controllo ogni {poll_interval_minutes} min", { poll_interval_minutes: String(c.poll_interval_minutes ?? "") })}</span>
                      </div>
                      {c.status === "active" && (
                        <p className="text-[10px] text-muted-foreground">
                          {t("Collegata indica che la casella è abilitata. Verifica la data dell’ultimo controllo per sapere se la ricezione è aggiornata.")}
                        </p>
                      )}
                      {c.last_sync_error && c.status === "active" && (
                        <p
                          className="text-[10px] text-amber-700 dark:text-amber-500"
                          title={spiegaErroreCasella(c.last_sync_error, c.provider)}
                        >
                          {t("Ultimo tentativo non riuscito, ci riproviamo da soli")}
                          {c.consecutive_errors >= 3 ? ` ${t("({consecutive_errors} di fila)", { consecutive_errors: String(c.consecutive_errors ?? "") })}` : ""}
                        </p>
                      )}
                    </div>
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={() => {
                        if (confirm(t("Disconnettere {email_address}? L'AI non leggerà più le email da questo account.", { email_address: String(c.email_address ?? "") }))) {
                          disconnect.mutate(c.id);
                        }
                      }}
                      disabled={!canUpdate || disconnect.isPending}
                      title={t("Disconnetti")}
                    >
                      <Trash2 className="h-4 w-4 text-rose-500" />
                    </Button>
                  </div>

                  {/* Una casella che smette di funzionare non si vede: la posta
                      semplicemente non arriva più. Due Gmail sono rimaste ferme
                      da giugno a settembre senza che nessuno se ne accorgesse,
                      e l'unico modo per rimetterle in piedi era cancellarle e
                      rifarle. Qui c'è il motivo in italiano e il pulsante. */}
                  {c.status !== "active" && (
                    <div className="rounded-md border border-amber-300 bg-amber-50 p-2.5 dark:border-amber-700/60 dark:bg-amber-950/30">
                      <p className="text-[11px] font-medium text-amber-900 dark:text-amber-200">
                        {c.provider === "imap"
                          ? t("Il server rifiuta le credenziali: di solito è la password, cambiata o scaduta.")
                          : t("{servizio} non autorizza più Edilizia in Cloud a usare questa casella.", { servizio: c.provider === "outlook" ? "Microsoft" : "Google" })}
                      </p>
                      <p className="mt-0.5 text-[10px] text-amber-800/80 dark:text-amber-300/80">
                        {t("Finché resta così non arriva posta nuova e non si può inviare da questo indirizzo.")}
                      </p>
                      <Button
                        size="sm"
                        className="mt-2 h-7 gap-1.5 text-[11px]"
                        disabled={!canUpdate || connecting !== null}
                        onClick={() => {
                          if (c.provider === "imap") {
                            setImapDaRicollegare({
                              id: c.id,
                              email_address: c.email_address,
                              imap_host: c.imap_host,
                              imap_port: c.imap_port,
                              imap_secure: c.imap_secure,
                              imap_username: c.imap_username,
                              smtp_host: c.smtp_host,
                              smtp_port: c.smtp_port,
                              smtp_secure: c.smtp_secure,
                              provider_label: c.provider_label,
                            });
                            setImapDialogOpen(true);
                          } else {
                            startOAuth.mutate(c.provider as "gmail" | "outlook");
                          }
                        }}
                      >
                        {connecting !== null && c.provider !== "imap" ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <RefreshCw className="h-3 w-3" />
                        )}
                        {t("Ricollega")} {c.email_address}
                      </Button>
                    </div>
                  )}

                  {/* 2026-05-27: collapsible firma email per ogni account */}
                  <Collapsible>
                    <CollapsibleTrigger className="flex items-center gap-1 text-[11px] text-muted-foreground hover:text-foreground transition-colors w-full justify-start group">
                      <ChevronRight className="h-3 w-3 transition-transform group-data-[state=open]:rotate-90" />
                      <span className="font-medium">{t("Firma email personale")}</span>
                      {(c.signature_text?.trim() || c.signature_html?.trim()) && (
                        <span className="text-[10px] text-emerald-700 ml-1">{t("(impostata)")}</span>
                      )}
                    </CollapsibleTrigger>
                    <CollapsibleContent className="mt-2">
                      <EmailSignatureEditor
                        connectionId={c.id}
                        initialHtml={c.signature_html}
                        initialText={c.signature_text}
                        emailAddress={c.email_address}
                      />
                    </CollapsibleContent>
                  </Collapsible>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
      <ImapCustomDialog
        open={imapDialogOpen}
        onOpenChange={(v) => {
          setImapDialogOpen(v);
          if (!v) setImapDaRicollegare(null);
        }}
        daRicollegare={imapDaRicollegare}
      />
    </Card>
  );
}

export default EmailOAuthConnectionsCard;
