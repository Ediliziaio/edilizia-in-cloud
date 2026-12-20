import type { ReactNode } from "react";
import { ShieldAlert } from "lucide-react";
import { useRenderAiAuthorization } from "@/hooks/useRenderAiAuthorization";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/**
 * Render AI: il «nega» del titolare sopra il permesso nativo della rotta.
 * `read` per hub e gallerie, `genera` per le pagine che creano un render o una pianta.
 * Il database e le edge function rifiutano comunque: qui la pagina lo dice prima.
 */
export function RenderAiAzione({ azione, children }: { azione: "read" | "genera"; children: ReactNode }) {
  const t = useT();
  const render = useRenderAiAuthorization();
  if (render[azione]) return <>{children}</>;
  if (render.loading) return <p role="status">{t("Verifica dei permessi…")}</p>;
  return (
    <div role="alert" className="mx-auto mt-8 flex max-w-xl flex-col items-center gap-3 rounded-lg border p-8 text-center">
      <ShieldAlert className="h-10 w-10 text-amber-500" aria-hidden="true" />
      <p className="font-medium">{azione === "genera" ? t("Generazione dei render non consentita") : t("Render non consultabili")}</p>
      <p className="text-sm text-muted-foreground">{t("Il titolare ti ha tolto questa parte dei Render AI. Chiedila a lui se ti serve.")}</p>
    </div>
  );
}
