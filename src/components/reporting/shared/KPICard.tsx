import type { LucideIcon } from "lucide-react";
import { Dato } from "@/components/shared/FasciaNumeri";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export type ColorKey = "green" | "yellow" | "red" | "blue";

export const colorStyles: Record<ColorKey, { bg: string; icon: string; val: string }> = {
  green: { bg: "bg-green-50 dark:bg-green-950/30", icon: "bg-green-100 text-green-600 dark:bg-green-900/50 dark:text-green-400", val: "text-green-700 dark:text-green-400" },
  yellow: { bg: "bg-amber-50 dark:bg-amber-950/30", icon: "bg-amber-100 text-amber-600 dark:bg-amber-900/50 dark:text-amber-400", val: "text-amber-700 dark:text-amber-400" },
  red: { bg: "bg-red-50 dark:bg-red-950/30", icon: "bg-red-100 text-red-600 dark:bg-red-900/50 dark:text-red-400", val: "text-red-700 dark:text-red-400" },
  blue: { bg: "bg-blue-50 dark:bg-blue-950/30", icon: "bg-blue-100 text-blue-600 dark:bg-blue-900/50 dark:text-blue-400", val: "text-blue-700 dark:text-blue-400" },
};

interface KPICardProps {
  title: string;
  value: string;
  subtitle?: string;
  icon: LucideIcon;
  colorKey: ColorKey;
  benchmark?: string;
  isLoading?: boolean;
  /** Confronto con il periodo precedente: «buona» colora di verde, «cattiva» di rosso, null neutro. */
  variazione?: { testo: string; buona: boolean | null } | null;
}

/** Una voce della fascia dei report: sotto la cifra la variazione, dietro la «i» da dove viene e il riferimento di settore. */
export function KPICard({ title, value, subtitle, icon, colorKey, benchmark, isLoading, variazione }: KPICardProps) {
  const t = useT();
  return (
    <Dato nome={title} valore={value} icona={icon} inAttesa={isLoading}
      tono={value === "—" ? undefined : colorKey === "red" ? "urgente" : colorKey === "yellow" ? "fare" : undefined}
      info={(subtitle || benchmark) && <>{subtitle}{benchmark && <span className="block">{t("Benchmark: {benchmark}", { benchmark })}</span>}</>}
      nota={variazione
        ? <span className={variazione.buona === null ? undefined : variazione.buona ? "text-emerald-800 dark:text-emerald-300" : "text-red-800 dark:text-red-300"}>{variazione.testo}</span>
        : <>{"\u00a0"}</>} />
  );
}
