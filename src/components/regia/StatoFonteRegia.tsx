import { CircleHelp, Loader2, LockKeyhole, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

import type { FonteRegia } from "@/lib/regia/sourceStatus";
export type StatoFonte = FonteRegia;

export function StatoFonteRegia({ fonte, onRetry, compact = false }: { fonte: StatoFonte; onRetry?: () => void; compact?: boolean }) {
  const t = useT();
  if (fonte.status === "ready") return null;
  const loading = fonte.status === "loading";
  const denied = fonte.status === "denied";
  const partial = fonte.status === "partial";
  const Icon = loading ? Loader2 : denied ? LockKeyhole : CircleHelp;
  const label = loading ? "Verifica dei dati…" : denied ? "Informazioni non accessibili con questo profilo" : partial ? "Vista parziale: alcune informazioni non sono disponibili" : "Dati non disponibili. Non possiamo verificare questa area.";
  return <div role={loading ? "status" : "note"} className={compact ? "flex items-center gap-2 text-xs text-muted-foreground" : "flex items-start gap-3 rounded-xl border border-dashed bg-muted/30 p-4 text-sm text-muted-foreground"}>
    <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${loading ? "animate-spin" : ""}`} aria-hidden />
    <span className="min-w-0 flex-1">{t(label)}</span>
    {!loading && !denied && onRetry && <Button type="button" size="sm" variant="ghost" className="h-7 shrink-0 gap-1 px-2 text-xs" onClick={onRetry}><RefreshCw className="h-3 w-3" aria-hidden />{t("Riprova")}</Button>}
  </div>;
}
