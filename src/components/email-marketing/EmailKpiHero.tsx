/**
 * EmailKpiHero — riga di KPI "headline" per le statistiche email.
 *
 * Mostra le 4 metriche che contano davvero per chi fa email marketing:
 * Inviate, Tasso di consegna, Tasso di apertura, Tasso di clic — ognuna con
 * il valore percentuale grande, il conteggio assoluto al passaggio del mouse e un badge
 * benchmark (ottimo/buono/da migliorare) basato su medie di settore.
 */
import { ContenutoNumero } from "@/components/ui/riquadro-numero";
import { Badge } from "@/components/ui/badge";
import { Send, MailCheck, MailOpen, MousePointerClick, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

interface Stats {
  sent: number;
  delivered: number;
  opened: number;
  clicked: number;
}

interface Props {
  stats: Stats;
}

type Tier = "great" | "good" | "low" | "none";

const TIER_BADGE: Record<Exclude<Tier, "none">, { label: string; className: string }> = {
  great: { label: "Ottimo", className: "bg-emerald-100 text-emerald-700 border-emerald-200" },
  good: { label: "Buono", className: "bg-sky-100 text-sky-700 border-sky-200" },
  low: { label: "Da migliorare", className: "bg-amber-100 text-amber-700 border-amber-200" },
};

/** Soglie benchmark di settore (B2B/edilizia, prudenziali). */
function tierFor(metric: "delivery" | "open" | "click", pct: number, base: number): Tier {
  if (base === 0) return "none";
  if (metric === "delivery") return pct >= 95 ? "great" : pct >= 90 ? "good" : "low";
  if (metric === "open") return pct >= 25 ? "great" : pct >= 15 ? "good" : "low";
  return pct >= 3 ? "great" : pct >= 1.5 ? "good" : "low"; // click
}

export function EmailKpiHero({ stats }: Props) {
  const t = useT();
  const { sent, delivered, opened, clicked } = stats;
  const pct = (n: number, d: number) => (d > 0 ? (n / d) * 100 : 0);

  const deliveryPct = pct(delivered, sent);
  const openPct = pct(opened, delivered);
  const clickPct = pct(clicked, delivered);

  const riquadri: { icona: LucideIcon; label: string; big: string; sub: string; tier: Tier; arancio?: boolean }[] = [
    { icona: Send, label: t("Email inviate"), big: sent.toLocaleString(intlCampo()), sub: t("totale nel periodo"), tier: "none" },
    {
      icona: MailCheck, arancio: true, label: t("Tasso di consegna"), big: `${deliveryPct.toFixed(1)}%`,
      sub: t("{delivered} consegnate", { delivered: delivered.toLocaleString(intlCampo()) }), tier: tierFor("delivery", deliveryPct, sent),
    },
    {
      icona: MailOpen, label: t("Tasso di apertura"), big: `${openPct.toFixed(1)}%`,
      sub: t("{opened} aperture", { opened: opened.toLocaleString(intlCampo()) }), tier: tierFor("open", openPct, delivered),
    },
    {
      icona: MousePointerClick, arancio: true, label: t("Tasso di clic"), big: `${clickPct.toFixed(1)}%`,
      sub: t("{clicked} click", { clicked: clicked.toLocaleString(intlCampo()) }), tier: tierFor("click", clickPct, delivered),
    },
  ];

  return (
    // Gli stessi riquadri di Centralino e Agenti AI. Il giudizio sta a destra della cifra; sul
    // telefono restano nome e cifra. Il conteggio è nel titolo: in riga non ci stava.
    <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
      {riquadri.map((r) => (
        <div key={r.label} title={r.sub} className="eic-numero" data-colore={r.arancio ? "arancio" : undefined}>
          <ContenutoNumero icon={r.icona} valore={r.big} etichetta={r.label} />
          {r.tier !== "none" && (
            <Badge variant="outline" className={cn("ml-auto shrink-0 self-start text-[10px] max-md:hidden", TIER_BADGE[r.tier].className)}>
              {t(TIER_BADGE[r.tier].label)}
            </Badge>
          )}
        </div>
      ))}
    </div>
  );
}
