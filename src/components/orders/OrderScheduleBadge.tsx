import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useOrderScheduleHealth } from "@/hooks/useOrderScheduleHealth";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/**
 * Badge semaforo tempi della commessa (Fase C rapportini):
 * - in_linea → verde "In linea"
 * - in_anticipo → azzurro "In anticipo (+Ngg)"
 * - in_ritardo → rosso "In ritardo di Ngg — {fase critica}"
 * Non renderizza nulla se la commessa non ha fasi datate (non_configurato).
 * Tooltip con le fasi problematiche (reale sotto l'atteso a oggi).
 */
interface OrderScheduleBadgeProps {
  /** Senza date sulla commessa la testata dice «Da pianificare»: accanto, «In linea» o «In anticipo» la contraddicono. */
  soloRitardo?: boolean;
  orderId: string;
  className?: string;
}

export function OrderScheduleBadge({ orderId, className, soloRitardo }: OrderScheduleBadgeProps) {
  const t = useT();
  const { data: health } = useOrderScheduleHealth(orderId);

  if (!health || health.stato === "non_configurato" || (soloRitardo && health.stato !== "in_ritardo")) return null;

  const giorni = Math.round(Math.abs(Number(health.giorni_scarto ?? 0)));

  let label: string;
  let tone: string;
  if (health.stato === "in_ritardo") {
    label = health.fase_critica ? t("Sotto il previsto — {fase}", { fase: health.fase_critica }) : t("Sotto il previsto");
    tone = "border-red-300 bg-red-50 text-red-700";
  } else if (health.stato === "in_anticipo") {
    label = t("In anticipo (+{giorni}gg)", { giorni });
    tone = "border-sky-300 bg-sky-50 text-sky-700";
  } else {
    label = t("In linea");
    tone = "border-emerald-300 bg-emerald-50 text-emerald-700";
  }

  const badge = (
    // Sta in una colonna stretta: il testo va a capo, non esce sopra quella accanto. Dove lo spazio è una riga sola
    // (`truncate` da chi lo usa) si accorcia: intero resta nel titolo e nel suggerimento.
    <Badge variant="outline" title={label} className={cn("max-w-full gap-1 whitespace-normal rounded-md text-left leading-snug", tone, className)}>
      {label}
    </Badge>
  );

  // Fasi problematiche: avanzamento reale sotto quello atteso a oggi
  const problematiche = health.fasi.filter((f) => Number(f.delta_pct) < 0);
  if (problematiche.length === 0) return badge;

  return (
    <Tooltip>
      <TooltipTrigger asChild>{badge}</TooltipTrigger>
      <TooltipContent className="max-w-xs">
        <p className="mb-1 font-semibold">{t("Fasi indietro rispetto al previsto")}</p>
        <p className="mb-1 text-xs">{t("Scostamento equivalente a {giorni} giorni di lavoro previsto. Il ritardo di calendario è mostrato nel cronoprogramma.", { giorni })}</p>
        <ul className="space-y-0.5">
          {problematiche.map((f) => (
            <li key={f.id} className="text-xs">
              {t("{fase}: reale {reale}% vs atteso {atteso}%", { fase: f.name, reale: Math.round(Number(f.actual_pct)), atteso: Math.round(Number(f.expected_pct)) })}
            </li>
          ))}
        </ul>
      </TooltipContent>
    </Tooltip>
  );
}
