import { cn } from "@/lib/utils";

/** Pezzi condivisi dalla scheda «Deliverability»: stato, provider e salute di una casella, etichette, barra. */

/* ───────────────────────── stato casella ───────────────────────── */

export type SenderTone = "active" | "warming" | "paused" | "error" | "untested";

const SENDER_STATUS_META: Record<SenderTone, { label: string; dot: string }> = {
  active: { label: "Attiva", dot: "bg-emerald-500" },
  warming: { label: "Warm-up", dot: "bg-orange-500" },
  paused: { label: "In pausa", dot: "bg-slate-400" },
  error: { label: "Errore", dot: "bg-red-500" },
  untested: { label: "Non testata", dot: "bg-muted-foreground/50" },
};

/** Normalizza lo `status` della casella (DB) nel tono di stato visivo. */
export function senderTone(status: string, connectionStatus?: string | null): SenderTone {
  if (status === "error") return "error";
  if (connectionStatus === "error") return "error";
  if (status === "active") return "active";
  if (status === "warming") return "warming";
  if (status === "paused" || status === "disabled") return "paused";
  return "untested";
}

/** Pallino e nome dello stato. */
export function StatusDot({ tone }: { tone: SenderTone }) {
  const meta = SENDER_STATUS_META[tone];
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden="true" className={cn("h-2 w-2 shrink-0 rounded-full", meta.dot)} />{meta.label}
    </span>
  );
}

/* ───────────────────────── provider badge ───────────────────────── */

const PROVIDER: Record<string, string> = {
  smtp: "SMTP", google: "Google", gmail: "Gmail · OAuth", outlook: "Outlook", elastic_email: "Elastic Email",
  ses: "Amazon SES", resend: "Resend", sendgrid: "SendGrid", brevo: "Brevo",
};

/** Per SMTP prova a riconoscere Google/Outlook dall'host: più leggibile del generico «SMTP». */
function providerKey(provider: string, host?: string | null): string {
  if (provider === "smtp" && host) {
    const h = host.toLowerCase();
    if (h.includes("gmail") || h.includes("google")) return "google";
    if (h.includes("office365") || h.includes("outlook") || h.includes("microsoft")) return "outlook";
  }
  return provider;
}

/** Il nome di chi spedisce per la casella. */
export const nomeProvider = (provider: string, host?: string | null) => PROVIDER[providerKey(provider, host)] ?? provider;

/* ───────────────────────── salute reputazione ───────────────────────── */

export type Health = "ok" | "attenzione" | "a rischio";

const SALUTE: Record<Health, string> = { ok: "text-foreground", attenzione: "font-medium text-orange-700 dark:text-orange-300", "a rischio": "font-medium text-destructive" };

export const NomeSalute = ({ health }: { health: Health }) => <span className={SALUTE[health]}>{health}</span>;

/* ───────────────────────── label / heat-bar ───────────────────────── */

/** Etichetta piccola sopra a un campo. */
export function FieldLabel({ children, className }: { children: React.ReactNode; className?: string }) {
  return <span className={cn("text-[11px] font-medium text-muted-foreground", className)}>{children}</span>;
}

export function HeatBar({ pct, className, indicatorClassName, height = "h-1.5" }: { pct: number; className?: string; indicatorClassName?: string; height?: string }) {
  return (
    <div className={cn("w-full overflow-hidden rounded-full bg-muted", height, className)}>
      <div
        className={cn("h-full rounded-full transition-all", indicatorClassName ?? "bg-primary")}
        style={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
      />
    </div>
  );
}
