import type { ReactNode } from "react";
import { Dato } from "@/components/shared/FasciaNumeri";

export type KPITone = "blue" | "green" | "red" | "neutral";

interface KPIBoxProps {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: KPITone;
  /** Valore pieno o spiegazione mostrati passando sopra il numero. */
  valueTitle?: string;
  /** Breve spiegazione del termine (EBIT, BEP…) passando sopra l'etichetta. */
  spiegazione?: string;
}

/** Una voce della StrisciaNumeri. */
export function KPIBox({ label, value, sub, tone = "neutral", valueTitle, spiegazione }: KPIBoxProps) {
  return <Dato nome={label} valore={value} nota={sub} tono={tone === "red" ? "urgente" : undefined}
    spiega={[valueTitle, spiegazione].filter(Boolean).join(" · ") || undefined} />;
}
