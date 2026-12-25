/** Pezzi in comune tra le schede del programma referral. */
import type { ReactNode } from "react";
import { Stato } from "@/components/admin/ai-shared/Pezzi";
import type { Referrer } from "@/pages/admin/ReferralDashboard";
import { STATO_REFERENZA } from "./stati";

/** Il nome del partner, che apre la sua scheda. */
export function NomePartner({ partner, onApri }: { partner: Referrer | undefined; onApri: (r: Referrer) => void }): ReactNode {
  if (!partner) return "—";
  return <button type="button" title="Apri la scheda del partner" className="tap-compact text-left font-medium underline-offset-2 hover:underline" onClick={() => onApri(partner)}>{partner.name}</button>;
}

export function StatoReferenza({ stato, frode }: { stato: string | null; frode?: string | null }): ReactNode {
  if (frode === "blocked") return <Stato tono="critico">Bloccato</Stato>;
  if (frode === "review") return <Stato tono="attenzione">In verifica</Stato>;
  if (!stato) return "—";
  const tono = stato === "paying" || stato === "approved" ? "buono" : stato === "rejected" || stato === "expired" ? "spento" : "neutro";
  return <Stato tono={tono}>{STATO_REFERENZA[stato] || stato}</Stato>;
}
