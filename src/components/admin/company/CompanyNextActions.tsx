import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { Lightbulb, AlertTriangle, Clock, CreditCard, ListChecks, UserX } from "lucide-react";
import { differenceInDays } from "date-fns";

interface CompanyNextActionsProps {
  status: string;
  trialEndsAt: string | null;
  /** null quando non si sa: allora non si consiglia niente sull'avvio. */
  onboardingPct: number | null;
  daysSinceLastOrder: number | null;
  paymentMethod: string;
  onNavigateToTab?: (tab: string) => void;
}

interface Action {
  icon: typeof Lightbulb;
  message: string;
  priority: "high" | "medium" | "low";
  /** Scheda dell'azienda dove si risolve. */
  tab: string;
}

export function getNextActions({
  status,
  trialEndsAt,
  onboardingPct,
  daysSinceLastOrder,
  paymentMethod,
}: CompanyNextActionsProps): Action[] {
  const actions: Action[] = [];
  const hasPayment = paymentMethod !== "none" && paymentMethod !== "";

  // Trial expiring soon
  if (status === "trial" && trialEndsAt) {
    const fine = new Date(trialEndsAt);
    const daysLeft = differenceInDays(fine, new Date());
    if (fine.getTime() < Date.now()) {
      actions.push({ icon: AlertTriangle, message: "Prova finita: proponi un piano o allungala", priority: "high", tab: "abbonamento" });
    } else if (daysLeft <= 7) {
      const quando = daysLeft === 0 ? "oggi" : daysLeft === 1 ? "tra 1 giorno" : `tra ${daysLeft} giorni`;
      actions.push({ icon: daysLeft <= 3 ? AlertTriangle : Clock, message: `La prova finisce ${quando}: proponi un piano`, priority: daysLeft <= 3 ? "high" : "medium", tab: "abbonamento" });
    }
  }

  // Onboarding incomplete
  if (onboardingPct !== null && onboardingPct < 100) {
    const prio = onboardingPct < 40 ? "high" : "medium";
    actions.push({
      icon: ListChecks,
      message: `Avvio fermo al ${onboardingPct}%: aiutala a partire`,
      priority: prio,
      tab: "onboarding",
    });
  }

  // No payment method
  if (!hasPayment && (status === "trial" || status === "active")) {
    actions.push({
      icon: CreditCard,
      message: "Manca il metodo di pagamento",
      priority: "medium",
      tab: "abbonamento",
    });
  }

  // Inactive
  if (
    daysSinceLastOrder !== null &&
    daysSinceLastOrder > 14 &&
    status === "active"
  ) {
    actions.push({
      icon: UserX,
      message: `Nessuna commessa nuova da ${daysSinceLastOrder} giorni: sentila`,
      tab: "note",
      priority: daysSinceLastOrder > 30 ? "high" : "medium",
    });
  }

  // Expired
  if (status === "expired") {
    actions.push({
      icon: AlertTriangle,
      message: "Scaduta: contattala per riattivarla",
      priority: "high",
      tab: "abbonamento",
    });
  }

  return actions.sort((a, b) => {
    const p = { high: 0, medium: 1, low: 2 };
    return p[a.priority] - p[b.priority];
  });
}

const COLORE: Record<Action["priority"], string> = {
  high: "text-destructive",
  medium: "text-orange-600 dark:text-orange-400",
  low: "text-muted-foreground",
};

export function CompanyNextActions(props: CompanyNextActionsProps) {
  const actions = getNextActions(props);
  if (actions.length === 0) return null;

  return (
    <Card>
      <CardContent className="flex flex-wrap items-center gap-x-5 gap-y-1.5 px-3 py-2 text-sm">
        <h2 className="flex items-center gap-1.5 font-semibold">
          <Lightbulb className="h-4 w-4 text-orange-600" />Azioni suggerite <span className="font-normal text-muted-foreground">({actions.length})</span>
        </h2>
        {actions.map(({ icon: Icon, message, priority, tab }) => (
          <span key={message} className="flex items-center gap-1.5">
            <Icon className={cn("h-4 w-4 shrink-0", COLORE[priority])} />
            {props.onNavigateToTab ? (
              <button type="button" className="text-left underline-offset-4 hover:underline" onClick={() => props.onNavigateToTab?.(tab)}>{message}</button>
            ) : message}
          </span>
        ))}
      </CardContent>
    </Card>
  );
}
