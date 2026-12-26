import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { AlertTriangle, UserMinus, ShieldAlert } from "lucide-react";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

interface StatsData {
  sent: number;
  delivered: number;
  opened: number;
  clicked: number;
  bounced: number;
  unsubscribed: number;
  spam: number;
}

interface CampaignStatsCardsProps {
  stats: StatsData;
}

/**
 * CampaignStatsCards — salute della deliverability: bounce, disiscrizioni e
 * segnalazioni spam come TASSO (non solo conteggio), con colore che vira al
 * rosso quando supera le soglie di rischio (oltre quelle Gmail/Outlook
 * iniziano a penalizzare il mittente).
 */
export function CampaignStatsCards({ stats }: CampaignStatsCardsProps) {
  const t = useT();
  const pct = (n: number, d: number) => (d > 0 ? (n / d) * 100 : 0);
  const bouncePct = pct(stats.bounced, stats.sent);
  const unsubPct = pct(stats.unsubscribed, stats.delivered);
  const spamPct = pct(stats.spam, stats.delivered);

  const cards = [
    {
      label: t("Bounce (respinte)"),
      icon: AlertTriangle,
      count: stats.bounced,
      rate: bouncePct,
      warn: bouncePct >= 5, // >5% bounce = problema serio
      hint: t("Indirizzi non validi"),
    },
    {
      label: t("Disiscrizioni"),
      icon: UserMinus,
      count: stats.unsubscribed,
      rate: unsubPct,
      warn: unsubPct >= 1, // >1% unsub = contenuto/frequenza da rivedere
      hint: t("Chi ha annullato l'iscrizione"),
    },
    {
      label: t("Segnalazioni spam"),
      icon: ShieldAlert,
      count: stats.spam,
      rate: spamPct,
      warn: spamPct >= 0.1, // >0.1% spam = soglia critica provider
      hint: t("Marcate come spam"),
    },
  ];

  return (
    <FasciaNumeri>
      {cards.map((c) => (
        <Dato key={c.label} nome={c.label} valore={`${c.rate.toFixed(2)}%`} extra={c.count.toLocaleString(intlCampo())} icona={c.icon} spiega={c.hint}
          tono={c.warn && c.count > 0 ? "urgente" : undefined} />
      ))}
    </FasciaNumeri>
  );
}
