import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { scordaQrDopoAccesso, segnaQrDopoAccesso } from "@/lib/qr/dopoAccesso";
import { resolvePublicQr, type PublicQrResolution } from "@/lib/qr/publicQr";
import { AlertCircle, Loader2, QrCode, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";

// v8.6.43 — SECURITY: validazione scheme prima del redirect.
// Senza questo check, un destination_url come `javascript:alert(1)` o
// `data:text/html,...` apre vettori XSS sul dominio dell'app. La
// `normalizeDestinationUrl` nel form di creazione blocca questi schemi
// in input, ma un valore già esistente / iniettato via API può bypassare.
// Allowlist: http://, https://, mailto:, tel:, percorsi assoluti (/...) interni.
const ALLOWED_PROTOCOLS = new Set(["http:", "https:", "mailto:", "tel:"]);

function isSafeRedirect(destination: string): boolean {
  if (!destination) return false;
  const trimmed = destination.trim();
  // Path assoluto interno
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return true;
  try {
    const url = new URL(trimmed);
    return ALLOWED_PROTOCOLS.has(url.protocol);
  } catch {
    return false;
  }
}

function buildRedirectUrl(destination: string) {
  // Path interni: lasciali tali per il SPA router
  if (destination.startsWith("/")) return destination;
  return destination;
}

export default function DynamicQrRedirect() {
  const { token } = useParams();
  const navigate = useNavigate();
  const [state, setState] = useState<
    "loading" | "redirecting" | "not-found" | "blocked"
  >("loading");
  const [message, setMessage] = useState("Verifico il QR...");

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();

    async function resolveQr() {
      if (!token) {
        setState("not-found");
        setMessage("QR non valido.");
        return;
      }

      scordaQrDopoAccesso();
      let result: PublicQrResolution | null = null;
      try {
        result = await resolvePublicQr(
          token,
          {
            userAgent: navigator.userAgent,
            referrer: document.referrer || null,
            language: navigator.language,
            platform: navigator.platform,
          },
          controller.signal,
        );
      } catch {
        /* A missing/network response is unavailable, never a permissive fallback. */
      }
      if (cancelled) return;
      if (result && !result.available && "login_required" in result && result.login_required) {
        segnaQrDopoAccesso(token);
        navigate("/login", { replace: true });
        return;
      }
      if (
        !result?.available ||
        typeof result.name !== "string" ||
        typeof result.destination_url !== "string"
      ) {
        setState("not-found");
        setMessage("Questo QR non esiste, è privato, disattivato o scaduto.");
        return;
      }
      const qr = result;
      // Keep client scheme validation as defense in depth after the bounded
      // server resolution and its atomic native scan log.
      if (!isSafeRedirect(qr.destination_url)) {
        setState("blocked");
        setMessage("Destinazione del QR non valida o non sicura.");
        return;
      }
      if (cancelled) return;
      setState("redirecting");
      setMessage(`Apro ${qr.name}...`);
      window.location.assign(buildRedirectUrl(qr.destination_url));
    }

    void resolveQr();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [token, navigate]);

  return (
    <main className="min-h-screen bg-background flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-xl border bg-card p-6 text-center shadow-sm">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-lg bg-primary/10">
          {state === "loading" || state === "redirecting" ? (
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
          ) : state === "blocked" ? (
            <ShieldCheck className="h-6 w-6 text-amber-600" />
          ) : (
            <AlertCircle className="h-6 w-6 text-destructive" />
          )}
        </div>
        <h1 className="text-xl font-semibold">
          {state === "loading" || state === "redirecting"
            ? "QR EdiliziaInCloud"
            : "QR non disponibile"}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">{message}</p>
        {(state === "blocked" || state === "not-found") && (
          <div className="mt-5 flex justify-center">
            <Button asChild variant="outline">
              <Link to="/">
                <QrCode className="mr-2 h-4 w-4" />
                Torna al sito
              </Link>
            </Button>
          </div>
        )}
      </div>
    </main>
  );
}
