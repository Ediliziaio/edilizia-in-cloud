/**
 * GbpOAuthCallbackPage — pagina di atterraggio dopo Google Business Profile OAuth.
 *
 * 2026-05-27: identico pattern a CalendarOAuthCallbackPage. Necessario perché
 * il gateway Supabase forza Content-Type:text/plain + CSP:sandbox su edge
 * function con verify_jwt=false → l'HTML che la edge function serviva veniva
 * mostrato come testo grezzo (script inline bloccato dal CSP) → window.opener.
 * postMessage non veniva mai eseguito → il parent restava bloccato in
 * "Connessione in corso..." (problema identico a quello già risolto per
 * Google Calendar).
 *
 * Flow:
 *   1. Edge function gbp-oauth?action=callback fa 302 redirect a:
 *      https://app.ediliziaincloud.com/azienda/impostazioni/integrazioni/gbp-callback?status=ok|error&message=...
 *   2. Questa pagina riceve i query param, fa postMessage al parent (window.opener)
 *      su multiple trusted origins, poi window.close().
 *   3. Il parent (GbpConnectionCard) riceve il messaggio e invalida la query.
 *
 * Il payload deve matchare il listener: { source: "gbp-oauth", status, message }.
 */
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CheckCircle2, XCircle, Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const TRUSTED_ORIGINS = [
  "https://app.ediliziaincloud.com",
  "https://www.app.ediliziaincloud.com",
];

function postResultToOpener(source: string, status: "ok" | "error", message: string | null) {
  if (!window.opener) return;
  const payload = { source, status, message };
  const origins = [...TRUSTED_ORIGINS, window.location.origin];
  for (const origin of origins) {
    try {
      window.opener.postMessage(payload, origin);
    } catch {
      // origin non valido, ignora
    }
  }
}

export default function GbpOAuthCallbackPage() {
  const t = useT();
  const [searchParams] = useSearchParams();
  const status: "ok" | "error" = searchParams.get("status") === "ok" ? "ok" : "error";
  const message = searchParams.get("message");
  // Google Drive torna qui con ?servizio=google-drive: stessa finestra che si chiude da sola.
  const drive = searchParams.get("servizio") === "google-drive";
  const [closing, setClosing] = useState(false);

  useEffect(() => {
    postResultToOpener(drive ? "google-drive" : "gbp-oauth", status, message);
    const handle = setTimeout(() => {
      setClosing(true);
      try { window.close(); } catch { /* fallthrough */ }
    }, 800);
    return () => clearTimeout(handle);
  }, [drive, status, message]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-blue-50 via-white to-orange-50 p-6">
      <div className="w-full max-w-md rounded-3xl border border-blue-100 bg-white p-8 text-center shadow-xl">
        {status === "ok" ? (
          <>
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100">
              <CheckCircle2 className="h-7 w-7 text-emerald-600" />
            </div>
            <h1 className="text-xl font-semibold text-slate-900">{drive ? t("Google Drive collegato") : t("Google Business Profile collegato")}</h1>
            <p className="mt-2 text-sm text-slate-600">
              {t("Tutto fatto. Puoi chiudere questa finestra — l'app si aggiorna da sola.")}
            </p>
          </>
        ) : (
          <>
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-rose-100">
              <XCircle className="h-7 w-7 text-rose-600" />
            </div>
            <h1 className="text-xl font-semibold text-slate-900">{t("Collegamento non riuscito")}</h1>
            <p className="mt-2 text-sm text-slate-600">
              {message
                ? t("Errore: {message}", { message: String(message ?? "") })
                : t("Si è verificato un problema con il collegamento. Riprova dalle impostazioni.")}
            </p>
          </>
        )}

        <div className="mt-6 flex items-center justify-center gap-2 text-xs text-slate-500">
          {closing ? (
            <>
              <Loader2 className="h-3 w-3 animate-spin" />
              {t("Chiudo la finestra…")}
            </>
          ) : (
            <>{t("Chiusura automatica in corso…")}</>
          )}
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="mt-4 rounded-xl"
          onClick={() => {
            try { window.close(); } catch { /* ignore */ }
            window.location.href = "/azienda/impostazioni/integrazioni";
          }}
        >
          <X className="mr-1 h-3.5 w-3.5" />
          {t("Chiudi finestra")}
        </Button>
      </div>
    </div>
  );
}
