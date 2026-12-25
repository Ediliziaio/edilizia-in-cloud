import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { Bot, Globe, MessageSquare, TrendingUp, Clock, CreditCard } from "lucide-react";
import type { AICompanyStats } from "@/types/unifiedAgent.types";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

const STAT_CONFIG = [
  {
    key: "agenti_attivi" as const,
    label: "Agenti attivi",
    icon: Bot,
    format: (v: number) => v.toString(),
  },
  {
    key: "conv_totali" as const,
    label: "Conversazioni AI (30gg)",
    icon: MessageSquare,
    format: (v: number) => v.toLocaleString(intlCampo()),
  },
  {
    key: "minuti_totali" as const,
    label: "Minuti voce (30gg)",
    icon: Clock,
    format: (v: number) => `${Math.round(v)} min`,
  },
  {
    key: "chat_totali" as const,
    label: "Chat e sito (30gg)",
    icon: Globe,
    format: (v: number) => v.toLocaleString(intlCampo()),
  },
  {
    key: "tasso_risposta" as const,
    label: "Completate in uscita",
    icon: TrendingUp,
    format: (v: number) => `${Math.round(v)}%`,
  },
  {
    key: "crediti_usati" as const,
    label: "Costo conversazioni",
    icon: CreditCard,
    format: (v: number) =>
      v.toLocaleString(intlCampo(), { style: "currency", currency: "EUR" }),
  },
];

export function AgentiAIStatsBar({ stats }: { /** Senza: la fascia c'è già, coi valori in attesa. */ stats?: AICompanyStats }) {
  const t = useT();
  return (
    <FasciaNumeri className="mb-3">
      {STAT_CONFIG.map(({ key, icon, label, format }) => (
        <Dato key={key} nome={t(label)} icona={icon} inAttesa={!stats} valore={!stats ? null : key === "tasso_risposta" && !stats.conv_totali ? "—" : format(stats[key] ?? 0)} />
      ))}
    </FasciaNumeri>
  );
}
