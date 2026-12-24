import { Stato } from "@/components/admin/ai-shared/Pezzi";
import type { TonoNumero } from "@/components/admin/NumeriPagina";

/** Formatta l'ultimo accesso in italiano + il tono della parola. */
function formatLastAccess(iso: string | null | undefined, nowMs: number): { label: string; tono: TonoNumero } {
  if (!iso) return { label: "Mai entrato", tono: "spento" };
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return { label: "—", tono: "spento" };
  const days = Math.floor((nowMs - t) / 86_400_000);
  let when: string;
  if (days <= 0) when = "oggi";
  else if (days === 1) when = "ieri";
  else if (days < 30) when = `${days} giorni fa`;
  else if (days < 60) when = "1 mese fa";
  else when = `${Math.floor(days / 30)} mesi fa`;
  if (days >= 30) return { label: `Inattivo · ${when}`, tono: "attenzione" };
  if (days <= 7) return { label: `Attivo · ${when}`, tono: "buono" };
  return { label: `Visto ${when}`, tono: "spento" };
}

/** L'ultima attività sul portale, negli elenchi di produttori e studi. */
export function LastAccessBadge({ lastSeen, nowMs, loading }: {
  lastSeen: string | null | undefined;
  nowMs: number;
  loading?: boolean;
}) {
  const { label, tono } = loading ? { label: "…", tono: "spento" as const } : formatLastAccess(lastSeen, nowMs);
  return <Stato tono={tono} title="Ultima attività sul portale (sessioni / login)">{label}</Stato>;
}
