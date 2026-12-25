import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { cn } from "@/lib/utils";
import { CreditCard, CalendarPlus } from "lucide-react";
import { differenceInDays } from "date-fns";

interface CompanyConversionCardProps {
  trialEndsAt: string | null;
  onboardingPct: number;
  paymentMethod: string;
  onExtendTrial?: (days: number) => void;
  isExtendingTrial?: boolean;
  onNavigateToTab?: (tab: string) => void;
}

export function CompanyConversionCard({
  trialEndsAt, onboardingPct, paymentMethod, onExtendTrial, isExtendingTrial, onNavigateToTab,
}: CompanyConversionCardProps) {
  const daysLeft = trialEndsAt ? differenceInDays(new Date(trialEndsAt), new Date()) : null;
  const finita = !!trialEndsAt && new Date(trialEndsAt) < new Date();
  const hasPayment = paymentMethod !== "none" && paymentMethod !== "";

  return (
    <Card>
      <CardContent className="flex flex-wrap items-center gap-x-6 gap-y-2 p-3 text-sm">
        <h2 className="font-semibold">Prova</h2>
        {daysLeft !== null && (
          <span className={cn("font-medium", daysLeft <= 3 ? "text-destructive" : daysLeft <= 7 && "text-orange-700 dark:text-orange-300")}>
            {finita ? "Finita" : daysLeft === 0 ? "Finisce oggi" : daysLeft === 1 ? "1 giorno rimasto" : `${daysLeft} giorni rimasti`}
          </span>
        )}
        <span className="flex items-center gap-2">
          <span className="text-muted-foreground">Avvio</span>
          <Progress value={onboardingPct} className="h-1.5 w-24" />
          <span className="font-semibold tabular-nums">{onboardingPct}%</span>
        </span>
        <span>
          <span className="text-muted-foreground">Metodo di pagamento</span>{" "}
          <span className={cn("font-medium", !hasPayment && "text-destructive")}>{hasPayment ? "C’è" : "Manca"}</span>
        </span>
        <div className="flex flex-wrap gap-2 sm:ml-auto">
          {onExtendTrial && daysLeft !== null && daysLeft <= 7 && (
            <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => onExtendTrial(7)} disabled={isExtendingTrial}><CalendarPlus />Allunga di 7 giorni</Button>
          )}
          {onNavigateToTab && <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => onNavigateToTab("abbonamento")}><CreditCard />Piano e pagamento</Button>}
        </div>
      </CardContent>
    </Card>
  );
}
