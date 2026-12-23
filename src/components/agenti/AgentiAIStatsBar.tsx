import { ContenutoNumero } from "@/components/ui/riquadro-numero";
import { Bot, MessageSquare, TrendingUp, Clock, CreditCard } from "lucide-react";
import type { AICompanyStats } from "@/types/unifiedAgent.types";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

// Sei numeri con lo stesso riquadro del Centralino; solo blu e arancione del marchio.
const STAT_CONFIG = [
  {
    key: "agenti_attivi" as const,
    colore: "blu",
    label: "Agenti attivi",
    icon: Bot,
    format: (v: number) => v.toString(),
  },
  {
    key: "conv_totali" as const,
    colore: "arancio",
    label: "Conversazioni AI (30gg)",
    icon: MessageSquare,
    format: (v: number) => v.toLocaleString(intlCampo()),
  },
  {
    key: "minuti_totali" as const,
    colore: "blu",
    label: "Minuti voce (30gg)",
    icon: Clock,
    format: (v: number) => `${Math.round(v)} min`,
  },
  {
    key: "chat_totali" as const,
    colore: "arancio",
    label: "Chat e sito (30gg)",
    icon: MessageSquare,
    format: (v: number) => v.toLocaleString(intlCampo()),
  },
  {
    key: "tasso_risposta" as const,
    colore: "blu",
    label: "Completate in uscita",
    icon: TrendingUp,
    format: (v: number) => `${Math.round(v)}%`,
  },
  {
    key: "crediti_usati" as const,
    colore: "arancio",
    label: "Costo conversazioni",
    icon: CreditCard,
    format: (v: number) =>
      v.toLocaleString(intlCampo(), { style: "currency", currency: "EUR" }),
  },
];

export function AgentiAIStatsBar({ stats }: { stats: AICompanyStats }) {
  const t = useT();
  return (
    <div className="grid grid-cols-2 gap-2 pb-3 sm:grid-cols-3 xl:grid-cols-6 md:gap-3">
      {STAT_CONFIG.map(({ key, colore, icon, label, format }) => (
        <div key={key} className="eic-numero" data-colore={colore}>
          <ContenutoNumero icon={icon} etichetta={t(label)}
            valore={key === "tasso_risposta" && !stats.conv_totali ? "—" : format(stats[key] ?? 0)} />
        </div>
      ))}
    </div>
  );
}
