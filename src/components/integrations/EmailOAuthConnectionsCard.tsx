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
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { AvvisoDaSistemare, EtichettaStato } from "@/components/settings/SchedaCollegamento";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertCircle, CheckCircle2, ChevronDown, ChevronRight, Inbox, Loader2, Mail, RefreshCw, Server, Settings, XCircle,
} from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { emailSyncPending } from "@/lib/email/syncPending";
import { cn } from "@/lib/utils";
import { ImapCustomDialog, type CasellaDaRicollegare } from "./ImapCustomDialog";
import { EmailSignatureEditor } from "./EmailSignatureEditor";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import type { JSX } from "react";
import { GoogleEmailPrivacyNotice } from "./GoogleEmailPrivacyNotice";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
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

const PROVIDER_LABEL: Record<string, { name: string; Icon: (props: { className?: string }) => JSX.Element }> = {
  gmail: { name: "Gmail", Icon: GmailIcon },
  outlook: { name: "Outlook", Icon: OutlookIcon },
  imap: { name: "Altra casella email", Icon: ImapIcon },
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
  const [daScollegare, setDaScollegare] = useState<OAuthConnectionMeta | null>(null);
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

  const { data: connections = [], isLoading, isError, refetch } = useQuery({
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
      sessionStorage.removeItem("email_oauth_attesa"); // qui si collega una casella nuova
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
      if (error) {
        // Se anche una sola casella non si legge la funzione risponde «errore», ma nel corpo dice quale,
        // e la posta delle altre è arrivata lo stesso.
        const corpo = await (error as { context?: { json?: () => Promise<unknown> } }).context?.json?.().catch((): null => null);
        if (Array.isArray((corpo as { errors?: unknown } | null)?.errors)) return corpo;
        throw new Error(error.message);
      }
      return data;
    },
    onSuccess: (data) => {
      for (const chiave of ["email-oauth-connections", "email-client-connections", "email-threads", "email-folder-counts"]) {
        void qc.invalidateQueries({ queryKey: [chiave] });
      }
      const esito = data as { errors?: { connection_id: string }[]; connections_checked?: number } | null;
      const nonLette = esito?.errors ?? [];
      if (nonLette.length > 0 || esito?.connections_checked === 0) {
        const nomi = connections.filter((c) => nonLette.some((e) => e.connection_id === c.id)).map((c) => c.email_address);
        toast.warning(t("Non siamo riusciti a leggere la posta"), {
          description: [nomi.join(", "), t("Se continua, ricollega la casella.")].filter(Boolean).join(" — "),
        });
        return;
      }
      const stored = typeof data === "object" && data && "emails_stored" in data
        ? Number((data as { emails_stored?: number }).emails_stored ?? 0)
        : null;
      const pending = emailSyncPending(data);
      const notify = pending ? toast.info : toast.success;
      notify(pending ? t("Recupero email in corso") : t("Email aggiornate"), {
        description: pending ? t("La pagina disponibile è salvata. Il recupero delle altre email prosegue nei prossimi giri.") : stored == null ? t("Aggiorno la lista email.") : stored === 0 ? t("Nessuna email nuova.") : t("Email nuove: {n}", { n: stored }),
      });
    },
    onError: (e) => toast.error(t("Aggiornamento non riuscito"), {
      description: dettaglioTecnico(e) ?? t("Riprova tra qualche minuto: nel frattempo le email si aggiornano comunque da sole."),
    }),
  });

  if (!canRead) return null;

  const postaUrl = window.location.pathname.startsWith("/admin/") ? "/admin/email" : "/azienda/email";

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader className="pb-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1 basis-72 space-y-1.5">
              <CardTitle className="flex items-center gap-2 text-base"><Mail className="h-4 w-4" /> {t("Le mie email collegate")}</CardTitle>
              <CardDescription>
                {t("Leggi e invii la tua posta senza uscire dal programma. Le caselle sono visibili solo a te, non ai colleghi.")}
              </CardDescription>
            </div>
            {connections.length > 0 && (
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => forceSync.mutate()} disabled={!canSync || forceSync.isPending} variant="outline" className="gap-2">
                  <RefreshCw className={cn("h-4 w-4", forceSync.isPending && "animate-spin")} />
                  {t("Controlla adesso")}
                </Button>
                <Button asChild className="gap-2">
                  <Link to={postaUrl}><Inbox className="h-4 w-4" /> {t("Apri la posta")}</Link>
                </Button>
              </div>
            )}
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {isLoading ? (
            <Skeleton className="h-20 w-full" />
          ) : isError ? (
            <AvvisoDaSistemare
              titolo={t("Non riusciamo a leggere le tue caselle in questo momento.")}
              azione={<Button variant="outline" onClick={() => void refetch()}>{t("Riprova")}</Button>}
            />
          ) : connections.length === 0 ? (
            <div className="rounded-lg border border-dashed px-4 py-6 text-center">
              <p className="text-sm font-medium">{t("Nessuna casella ancora collegata")}</p>
              <p className="mt-1 text-sm text-muted-foreground">{t("Scegli qui sotto dove hai la posta: ci vuole un minuto.")}</p>
            </div>
          ) : connections.map((c) => {
            const provider = PROVIDER_LABEL[c.provider];
            const ProviderIcon = provider.Icon;
            // Una casella appena collegata non ha ancora un controllo: si conta da quando è stata aggiunta.
            const riferimento = new Date(c.last_synced_at ?? c.created_at).getTime();
            const ferma = c.status === "active"
              && (!Number.isFinite(riferimento) || adesso - riferimento > Math.max(60, (c.poll_interval_minutes || 15) * 3) * 60_000);
            const ultimo = c.last_synced_at
              ? new Date(c.last_synced_at).toLocaleString(intlCampo(), { hour: "2-digit", minute: "2-digit", day: "numeric", month: "long" })
              : null;
            const ricollega = () => {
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
            };
            const erroreRecente = c.status === "active" && !ferma && (c.consecutive_errors > 0 || !!c.last_sync_error);
            const haFirma = !!(c.signature_text?.trim() || c.signature_html?.trim());
            return (
              <section key={c.id} aria-label={c.email_address} className="space-y-3 rounded-lg border p-4">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
                  <div className="flex min-w-0 flex-1 basis-64 items-start gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-lg border bg-white text-slate-700"><ProviderIcon className="h-5 w-5" /></span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <h3 className="min-w-0 break-all text-sm font-semibold">{c.email_address}</h3>
                        {c.status !== "active"
                          ? <EtichettaStato tono="attenzione">{t("Da ricollegare")}</EtichettaStato>
                          : ferma
                            ? <EtichettaStato tono="attenzione">{t("Posta ferma")}</EtichettaStato>
                            : erroreRecente
                              ? <EtichettaStato tono="attenzione">{t("Da verificare")}</EtichettaStato>
                              : <EtichettaStato tono="attivo">{t("Collegata")}</EtichettaStato>}
                      </div>
                      <p className="text-sm text-muted-foreground">
                        {c.provider === "imap" ? (c.provider_label || t("Altra casella email")) : provider.name}
                        {!ferma && !erroreRecente && ultimo && <> · {t("Ultimo controllo:")} {ultimo}</>}
                      </p>
                    </div>
                  </div>
                  <Button variant="ghost" className="text-muted-foreground" onClick={() => setDaScollegare(c)} disabled={!canUpdate || disconnect.isPending}>
                    {t("Scollega")}
                  </Button>
                </div>

                {ferma && (
                  <AvvisoDaSistemare
                    azione={<Button variant="outline" disabled={!canUpdate || connecting !== null} onClick={ricollega}>{t("Ricollega")}</Button>}
                    titolo={ultimo ? t("La posta è ferma al {data}", { data: ultimo }) : t("La posta non è ancora arrivata")}
                  >
                    {t("Premi «Controlla adesso». Se resta ferma, ricollega la casella.")}
                  </AvvisoDaSistemare>
                )}
                {erroreRecente && (
                  <AvvisoDaSistemare titolo={t("L'ultimo controllo non è riuscito")}>
                    {t("Riproviamo da soli. Se continua, ricollega la casella.")}
                  </AvvisoDaSistemare>
                )}

                  {/* Una casella che smette di funzionare non si vede: la posta
                      semplicemente non arriva più. Due Gmail sono rimaste ferme
                      da giugno a settembre senza che nessuno se ne accorgesse,
                      e l'unico modo per rimetterle in piedi era cancellarle e
                      rifarle. Qui c'è il motivo in italiano e il pulsante. */}
                  {c.status !== "active" && (
                    <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 dark:border-amber-800 dark:bg-amber-950/30">
                      <p className="text-sm font-medium text-amber-900 dark:text-amber-200">
                        {c.provider === "imap"
                          ? t("Il server rifiuta le credenziali: di solito è la password, cambiata o scaduta.")
                          : t("{servizio} non autorizza più Edilizia in Cloud a usare questa casella.", { servizio: c.provider === "outlook" ? "Microsoft" : "Google" })}
                      </p>
                      <p className="mt-0.5 text-sm text-amber-900/90 dark:text-amber-300/80">
                        {t("Finché resta così non arriva posta nuova e non si può inviare da questo indirizzo.")}
                      </p>
                      <Button
                        size="sm"
                        className="mt-3 h-auto min-h-9 max-w-full gap-1.5 whitespace-normal break-all"
                        disabled={connecting !== null}
                        onClick={ricollega}
                      >
                        {connecting !== null && c.provider !== "imap" ? (
                          <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                        ) : (
                          <RefreshCw className="h-4 w-4 shrink-0" />
                        )}
                        {t("Ricollega")} {c.email_address}
                      </Button>
                    </div>
                  )}

                  {/* Ancora da scrivere: si apre da sola, o nessuno la trova. */}
                  <Collapsible defaultOpen={!haFirma}>
                    <CollapsibleTrigger className="group flex min-h-9 items-center gap-1.5 rounded-md text-sm font-medium hover:underline">
                      <ChevronRight className="h-4 w-4 transition-transform group-data-[state=open]:rotate-90" />
                      {t("Firma in fondo alle email")}
                      <span className="font-normal text-muted-foreground">{haFirma ? t("(impostata)") : t("(da scrivere)")}</span>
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
              </section>
            );
          })}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-4">
          <CardTitle className="text-base">{connections.length > 0 ? t("Aggiungi un'altra casella") : t("Collega una casella")}</CardTitle>
          <CardDescription>{t("«Altra casella email» va bene per Aruba, Libero, iCloud, Register e tutte le altre.")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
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
                Gmail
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
                Outlook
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
          <p className="text-xs text-muted-foreground">{t("Per tutte le caselle: le funzioni AI attive possono leggere le email per proporti risposte e attività.")}</p>
          <GoogleEmailPrivacyNotice />
        </CardContent>
      </Card>

      <AlertDialog open={!!daScollegare} onOpenChange={(aperto) => { if (!aperto) setDaScollegare(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Scollegare {nome}?", { nome: daScollegare?.email_address ?? "" })}</AlertDialogTitle>
            <AlertDialogDescription>{t("Qui non arriverà più posta nuova da questa casella e la firma scritta qui si cancella. Le email già arrivate restano.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (daScollegare) disconnect.mutate(daScollegare.id); }}>{t("Scollega")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <ImapCustomDialog
        open={imapDialogOpen}
        onOpenChange={(v) => {
          setImapDialogOpen(v);
          if (!v) setImapDaRicollegare(null);
        }}
        daRicollegare={imapDaRicollegare}
      />
    </div>
  );
}

export default EmailOAuthConnectionsCard;
