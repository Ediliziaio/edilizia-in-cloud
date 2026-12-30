import { diagnosticaPagina } from "../../../supabase/functions/_shared/diagnosticaPagina";
import React from "react";
import { chunkRecoveryState, MAX_CHUNK_RELOADS, reserveChunkRecovery, navigateChunkRecovery, isChunkRecoveryCurrent, releaseChunkRecovery, resetChunkRecovery, type ChunkRecoveryAttempt } from "@/lib/chunkRecovery";
import { AlertTriangle, RefreshCw, Home, LifeBuoy, CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { logger } from "@/utils/logger";
import { captureVelocityError } from "@/lib/velocity/sentry";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** I testi del riquadro d'errore nella lingua di chi guarda: la classe non può usare gli hook. */
function ConLingua({ children }: { children: (t: ReturnType<typeof useT>) => React.ReactNode }) {
  const t = useT();
  return <>{children(t)}</>;
}

interface Props {
  children: React.ReactNode;
  /** Titolo mostrato nel fallback (default: "Qualcosa è andato storto") */
  title?: string;
  /** Componente custom da mostrare al posto del fallback predefinito */
  fallback?: React.ReactNode;
  /**
   * Quando cambia, un errore mostrato si toglie e si riprova (i layout passano
   * la pagina aperta). Senza, dopo il crash di una pagina anche tutte le altre
   * mostravano l'errore finché non si ricaricava (Ener Italia, 25/09/2026). Non
   * rimonta i figli quando non c'è errore: una `key` staccherebbe il telefono.
   */
  resetKey?: unknown;
}

interface State {
  hasError: boolean;
  error: Error | null;
  componentStack: string | null;
  /** Stato invio ticket assistenza super-admin */
  shareArea: boolean;
  reference: string | null;
  ticketState: "idle" | "submitting" | "success" | "saved" | "error";
}

/**
 * ErrorBoundary — cattura i crash di qualsiasi componente figlio
 * e mostra un'interfaccia di recupero invece di un'app completamente bianca.
 * Invia gli errori alla tabella system_health_metrics per osservabilità centralizzata.
 */
export class ErrorBoundary extends React.Component<Props, State> {
  private chunkReloadScheduled = false;
  private chunkReloadTimer: number | undefined;
  private chunkCleanupTimer: number | undefined;
  private chunkRecoveryGeneration = 0;
  private chunkReservation: ChunkRecoveryAttempt | null = null;

  constructor(props: Props) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
      componentStack: null,
      shareArea: false,
      reference: null,
      ticketState: "idle",
    };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      error,
      componentStack: null,
      shareArea: true,
      reference: null,
      ticketState: "idle",
    };
  }

  componentDidUpdate(prevProps: Props, prevState: State) {
    // Solo un errore già mostrato: se è la pagina nuova a rompersi, resta
    // l'errore e non si riprova in giro.
    if (prevState.hasError && this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.handleReset();
    }
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    logger.error("[ErrorBoundary] Errore catturato:", error.message);

    // Velocity — Sentry con velocity_area="error_boundary" + componentStack.
    // captureVelocityError è no-op se Sentry non è inizializzato (DSN vuota).
    captureVelocityError("error_boundary", error, {
      componentStack: errorInfo.componentStack?.slice(0, 2000) ?? null,
      url: typeof window !== "undefined" ? window.location.href : null,
    });

    // Salva componentStack in state per inclusion nel ticket
    this.setState({ componentStack: errorInfo.componentStack?.slice(0, 1500) ?? null });

    // componentDidCatch avviene dopo il commit: render() può essere scartato.
    if (!this.props.fallback && this.isChunkError(error)) this.scheduleChunkReload();

    // Report to system_health_metrics for centralized observability
    this.reportError(error, errorInfo).catch(() => {
      // Silent fail — error reporting should never block UX
    });
  }

  private invioInCorso = false;
  private diagnostic = (include = this.state.shareArea) =>
    diagnosticaPagina(this.state.error?.name, include ? window.location.pathname : null,
      this.state.error?.message, [this.state.error?.stack, this.state.componentStack].join("\n"));

  handleSendTicket = async () => {
    if (this.invioInCorso || !["idle", "error"].includes(this.state.ticketState)) return;
    this.invioInCorso = true;
    const diagnostic = this.diagnostic();
    const currentError = this.state.error;
    this.setState({ ticketState: "submitting" });

    try {
      const { data: session } = await supabase.auth.getSession();
      const token = session.session?.access_token;
      const url = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/send-error-ticket`;
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (token) headers["Authorization"] = `Bearer ${token}`;

      const res = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify(diagnostic),
      });

      const result = res.ok ? await res.json() : null;
      if (result?.ok !== true || typeof result.ticket_id !== "string" || !result.ticket_id.trim()) {
        throw new Error("ticket_unconfirmed");
      }
      if (currentError !== this.state.error) return;
      this.setState({ reference: result.ticket_id, ticketState: result.emailed === true ? "success" : "saved" });
    } catch {
      if (currentError !== this.state.error) return;
      this.setState({
        ticketState: "error",
      });
    } finally {
      this.invioInCorso = false;
    }
  };

  private async reportError(error: Error, errorInfo: React.ErrorInfo) {
    try {
      if (import.meta.env.DEV) return;
      // Il crash può avvenire proprio prima del login. Non inviare INSERT anon
      // destinate a fallire; il reporter Sentry indipendente è chiamato sopra.
      const { data } = await supabase.auth.getSession();
      if (!data.session?.user?.id) return;
      const dati = diagnosticaPagina(error.name, window.location.pathname, error.message, [error.stack, errorInfo.componentStack].join("\n"));
      const { error: reportError } = await supabase.from("system_health_metrics").insert({
        metric_type: "client_error",
        function_name: "ErrorBoundary",
        error_message: `${dati.error_name}: ${dati.error_message}`,
        metadata: {
          url: dati.url,
          stack: dati.stack,
          timestamp: new Date().toISOString(),
        },
      });
      if (reportError && import.meta.env.DEV) logger.warn('[ErrorBoundary] Telemetria non salvata');
    } catch {
      // Silent — never let error reporting cause more errors
    }
  }

  handleReset = () => {
    this.cancelChunkReload();
    this.setState({
      hasError: false,
      error: null,
      componentStack: null,
      shareArea: false,
      reference: null,
      ticketState: "idle",
    });
  };

  handleGoHome = () => {
    this.cancelChunkReload();
    this.setState({
      hasError: false,
      error: null,
      componentStack: null,
      shareArea: false,
      reference: null,
      ticketState: "idle",
    });
    window.location.href = "/";
  };

  componentWillUnmount() {
    this.cancelChunkReload();
  }

  private cancelChunkReload() {
    this.chunkRecoveryGeneration++;
    if (this.chunkReloadTimer !== undefined) window.clearTimeout(this.chunkReloadTimer);
    if (this.chunkCleanupTimer !== undefined) window.clearTimeout(this.chunkCleanupTimer);
    this.chunkReloadTimer = undefined;
    this.chunkCleanupTimer = undefined;
    this.chunkReloadScheduled = false;
    if (this.chunkReservation) releaseChunkRecovery(this.chunkReservation);
    this.chunkReservation = null;
  }

  private scheduleChunkReload() {
    const state = chunkRecoveryState();
    if (this.chunkReloadScheduled || state.count >= MAX_CHUNK_RELOADS) return;
    this.chunkReloadScheduled = true;
    const generation = this.chunkRecoveryGeneration;
    this.chunkReloadTimer = window.setTimeout(() => {
      this.chunkReloadTimer = undefined;
      if (generation === this.chunkRecoveryGeneration) this.triggerChunkReload();
    }, [1500, 5000, 12000][Math.min(state.count, 2)]);
  }

  private triggerChunkReload() {
    const reservation = reserveChunkRecovery();
    if (!reservation) return;
    this.chunkReservation = reservation;
    const generation = this.chunkRecoveryGeneration;
    const current = () => generation === this.chunkRecoveryGeneration && this.chunkReservation === reservation && isChunkRecoveryCurrent(reservation);
    let reloadStarted = false;
    const doReload = () => {
      if (!current() || reloadStarted) return;
      reloadStarted = true;
      if (this.chunkCleanupTimer !== undefined) window.clearTimeout(this.chunkCleanupTimer);
      this.chunkCleanupTimer = undefined;
      navigateChunkRecovery(reservation, "_cb");
    };
    // La pulizia SW/cache è best effort: non può impedire il recupero.
    this.chunkCleanupTimer = window.setTimeout(doReload, 1500);
    Promise.resolve().then(async () => {
      if (!current()) return;
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        if (!current()) return;
        await Promise.all(regs.map(r => r.unregister()));
        if (!current()) return;
        if (typeof caches !== 'undefined') {
          const keys = await caches.keys();
          if (!current()) return;
          await Promise.all(keys.map(k => caches.delete(k)));
        }
      }
    }).then(doReload, doReload);
  }

  private isChunkError(error: Error | null): boolean {
    if (!error) return false;
    return (
      error.name === "ChunkLoadError" ||
      error.message.includes("Failed to fetch dynamically imported module") ||
      error.message.includes("Importing a module script failed") ||
      error.message.includes("Unable to preload CSS") ||
      /Loading chunk \d+ failed/.test(error.message)
    );
  }

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return <>{this.props.fallback}</>;
      }

      // ChunkLoadError = new deploy, old chunk hashes gone → auto-reload.
      // v8.6.102 — il vecchio codice era a "1 reload allowed" via sessionStorage
      // boolean: se il reload NON risolveva (Cloudflare CDN ancora serve chunk
      // vecchi) → deadlock infinito su "Aggiornamento in corso…".
      // Ora: counter con TTL 5min + bottone manuale dopo 3 tentativi falliti.
      if (this.isChunkError(this.state.error)) {
        const attemptInfo = chunkRecoveryState();
        const MAX_AUTO_ATTEMPTS = MAX_CHUNK_RELOADS;
        const tooManyAttempts = attemptInfo.count >= MAX_AUTO_ATTEMPTS;

        // Disponibile anche quando la navigazione automatica viene annullata.
        const ricarica = (t: ReturnType<typeof useT>) => (
            <button
              type="button"
              onClick={() => {
                this.cancelChunkReload();
                if (resetChunkRecovery()) this.triggerChunkReload();
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 text-sm font-medium"
            >
              <RefreshCw className="h-4 w-4" /> {t("Ricarica adesso")}
            </button>
        );

        // Auto-reload SOLO se sotto la soglia, con backoff crescente: i chunk
        // mancano tipicamente per la finestra di propagazione del deploy
        // (secondi); reload immediati bruciano i 3 tentativi dentro la
        // finestra e portano al blocco manuale senza motivo.
        if (!tooManyAttempts) {
          return (
            <ConLingua>{(t) => (
            <div className="flex flex-col items-center justify-center min-h-[400px] p-8 text-center">
              <div className="p-4 rounded-full bg-blue-50 mb-4">
                <RefreshCw className="h-10 w-10 text-blue-500 animate-spin" />
              </div>
              <h2 className="text-xl font-semibold mb-2">{t("Aggiornamento in corso…")}</h2>
              <p className="text-muted-foreground text-sm mb-6 max-w-md">
                {t("Tentativo {n} di {max}. La pagina si ricaricherà automaticamente tra pochi secondi.", { n: attemptInfo.count + 1, max: MAX_AUTO_ATTEMPTS })}
              </p>
              {ricarica(t)}
            </div>
            )}</ConLingua>
          );
        }

        // Dopo 3 tentativi: bottone manuale + reset sessionStorage al click
        return (
          <ConLingua>{(t) => (
          <div className="flex flex-col items-center justify-center min-h-[400px] p-8 text-center">
            <div className="p-4 rounded-full bg-amber-50 mb-4">
              <AlertTriangle className="h-10 w-10 text-amber-500" />
            </div>
            <h2 className="text-xl font-semibold mb-2">{t("Aggiornamento richiesto")}</h2>
            <p className="text-muted-foreground text-sm mb-6 max-w-md">
              {t("Non è stato possibile aprire la pagina. Verifica la connessione e riprova.")}
            </p>
            {ricarica(t)}
          </div>
          )}</ConLingua>
        );
      }

      const title = this.props.title;

      return (
        <ConLingua>{(t) => (
        <div className="flex flex-col items-center justify-center min-h-[400px] p-8 text-center">
          <div className="p-4 rounded-full bg-destructive/10 mb-4">
            <AlertTriangle className="h-10 w-10 text-destructive" />
          </div>

          <h2 className="text-xl font-semibold text-foreground mb-2">{title ?? t("Qualcosa è andato storto")}</h2>

          <p className="text-muted-foreground text-sm mb-1 max-w-md">
            {t("Si è verificato un errore inatteso in questa sezione. Puoi riprovare o tornare alla home.")}
          </p>

          {/* 2026-05-27: mostro il messaggio di errore SEMPRE (anche in prod
              non solo DEV). Senza dettagli l'utente non può segnalare il vero
              problema. La INSERT policy su system_health_metrics ora permette
              il logging server-side, ma serve anche feedback immediato a
              schermo. Sanitizzo a 300 char + nessun stack trace esposto. */}
          {this.state.error && (
            <details className="mt-3 max-w-lg w-full">
              <summary className="text-xs text-muted-foreground cursor-pointer hover:text-foreground select-none">
                {t("Dettagli tecnici per assistenza")}
              </summary>
              <p className="text-xs text-destructive/70 font-mono bg-destructive/5 border border-destructive/20 rounded px-3 py-2 mt-2 break-all text-left">
                <strong>{this.state.error.name}</strong>: {this.state.error.message.substring(0, 300)}
              </p>
            </details>
          )}

          <div className="flex gap-3 mt-6 flex-wrap justify-center">
            <Button onClick={this.handleReset} size="sm">
              <RefreshCw className="h-4 w-4 mr-2" />
              {t("Riprova")}
            </Button>
            <Button variant="outline" size="sm" onClick={this.handleGoHome}>
              <Home className="h-4 w-4 mr-2" />
              {t("Vai alla home")}
            </Button>
          </div>

          <div className="mt-6 pt-6 border-t border-border w-full max-w-md">
            {this.state.ticketState === "success" || this.state.ticketState === "saved" ? (
              <div className="flex items-center justify-center gap-2 text-emerald-600 text-sm font-medium">
                <CheckCircle2 className="h-5 w-5" />
                <span>{this.state.ticketState === "success"
                  ? t("Richiesta ricevuta. Notifica email inviata.")
                  : t("Richiesta ricevuta. Invio dell’email non confermato. Non serve reinviare la richiesta.")}
                  <small className="block break-all">{t("Riferimento")} {this.state.reference}</small></span>
              </div>
            ) : (
              <>
                <p className="text-xs text-muted-foreground mb-3 text-center">
                  {t("Invia una segnalazione tecnica all’assistenza. Il sistema proverà anche ad avvisare il team via email.")}
                </p>
                <div className="mb-3 rounded-md border p-3 text-left text-xs space-y-2">
                  <strong>{t("Dati condivisi con il team")}</strong>
                  <p>{this.diagnostic().error_name} · {this.diagnostic().error_message}</p>
                  {this.diagnostic().stack && <pre className="whitespace-pre-wrap break-all">{this.diagnostic().stack}</pre>}
                  <p>{t("La notifica contiene solo i dettagli tecnici mostrati qui e il numero della segnalazione.")}</p>
                  {this.diagnostic(true).url !== "Non condivisa" && (
                    <label className="flex items-center gap-2">
                      <input type="checkbox" checked={this.state.shareArea}
                        disabled={this.state.ticketState === "submitting"}
                        onChange={event => this.setState({ shareArea: event.target.checked })} />
                      {t("Includi la sezione")} {this.diagnostic(true).url}
                    </label>
                  )}
                </div>
                <Button
                  onClick={this.handleSendTicket}
                  disabled={this.state.ticketState === "submitting"}
                  size="sm"
                  className="w-full bg-gradient-to-r from-orange-500 to-eic-amber-strong hover:from-orange-600 hover:to-amber-600 text-white"
                >
                  {this.state.ticketState === "submitting" ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      {t("Invio in corso…")}
                    </>
                  ) : (
                    <>
                      <LifeBuoy className="h-4 w-4 mr-2" />
                      {t("Invia ticket assistenza al super admin")}
                    </>
                  )}
                </Button>
                {this.state.ticketState === "error" && (
                  <p className="text-xs text-destructive mt-2 text-center">
                    {t("Registrazione della richiesta non confermata. Contatta l’assistenza via WhatsApp.")}
                  </p>
                )}
              </>
            )}
          </div>
        </div>
        )}</ConLingua>
      );
    }

    return <>{this.props.children}</>;
  }
}
