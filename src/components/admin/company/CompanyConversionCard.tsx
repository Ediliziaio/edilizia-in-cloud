import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { cn } from "@/lib/utils";
import { CreditCard, CalendarPlus, ArrowUpRight } from "lucide-react";
import { differenceInDays } from "date-fns";

interface CompanyConversionCardProps {
  trialEndsAt: string | null;
  onboardingPct: number;
  paymentMethod: string;
  onExtendTrial?: (days: number) => void;
  isExtendingTrial?: boolean;
}

export function CompanyConversionCard({
  trialEndsAt, onboardingPct, paymentMethod, onExtendTrial, isExtendingTrial,
}: CompanyConversionCardProps) {
  const daysLeft = trialEndsAt ? differenceInDays(new Date(trialEndsAt), new Date()) : null;
  const hasPayment = paymentMethod !== "none" && paymentMethod !== "";

  return (
    <Card>
      <CardContent className="flex flex-wrap items-center gap-x-6 gap-y-2 p-3 text-sm">
        <h2 className="font-semibold">Conversione Trial</h2>
        {daysLeft !== null && (
          <span className={cn("font-medium", daysLeft <= 3 ? "text-destructive" : daysLeft <= 7 && "text-orange-700 dark:text-orange-300")}>
            {daysLeft > 0 ? `${daysLeft} giorni rimasti` : "Scaduto"}
          </span>
        )}
        <span className="flex items-center gap-2">
          <span className="text-muted-foreground">Onboarding</span>
          <Progress value={onboardingPct} className="h-1.5 w-24" />
          <span className="font-semibold tabular-nums">{onboardingPct}%</span>
        </span>
        <span>
          <span className="text-muted-foreground">Metodo pagamento</span>{" "}
          <span className={cn("font-medium", !hasPayment && "text-destructive")}>{hasPayment ? "Configurato" : "Mancante"}</span>
        </span>
        <div className="flex flex-wrap gap-2 sm:ml-auto">
          {onExtendTrial && daysLeft !== null && daysLeft <= 7 && (
            <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO} onClick={() => onExtendTrial(7)} disabled={isExtendingTrial}><CalendarPlus />Estendi 7gg</Button>
          )}
          {!hasPayment && <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO}><CreditCard />Genera checkout</Button>}
          <Button size="sm" variant="outline" className={BOTTONE_SECONDARIO}><ArrowUpRight />Proponi upgrade</Button>
        </div>
      </CardContent>
    </Card>
  );
}
