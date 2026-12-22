/**
 * WalletCard — un saldo nel riquadro «Saldo per servizio».
 *
 * Il credito in euro qui è quello che può usare l'AI: la quota inclusa nel piano più il ricaricato (che da solo
 * sta nel riquadro in alto). I render sono un conteggio, coi loro pacchetti.
 */

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatEur } from "@/modules/ai-agents/lib/creditCalculator";
import { cn } from "@/lib/utils";
import {
  AlertTriangle, Bot,
  MessageSquare, Image as ImageIcon, Plus, TrendingDown, Zap,
} from "lucide-react";
import type { Wallet } from "@/hooks/credits/useWallets";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  wallet: Wallet;
  /** Soglia EUR sotto cui mostrare badge "Saldo basso" (default 5€) */
  lowBalanceThreshold?: number;
  /** Click su "Ricarica" — apre dialog di acquisto */
  onRecharge?: () => void;
}

const ICONS: Record<Wallet["type"], React.ReactNode> = {
  email:    <Bot className="h-4 w-4" />,
  ai:       <Bot className="h-4 w-4" />,
  whatsapp: <MessageSquare className="h-4 w-4" />,
  render:   <ImageIcon className="h-4 w-4" />,
};

const COLORS: Record<Wallet["type"], string> = {
  email: "text-violet-600",
  ai: "text-violet-600",
  whatsapp: "text-emerald-600",
  render: "text-amber-600",
};

function formatBalance(w: Wallet, amount: number): string {
  if (w.currency === "count") return `${amount.toLocaleString(intlCampo())} render`;
  return formatEur(amount);
}

export function WalletCard({
  wallet,
  lowBalanceThreshold = 5,
  onRecharge,
}: Props) {
  const t = useT();
  // Due borsellini: l'omaggio del mese (scade) e la ricarica (resta).
  // Il saldo grande e' la somma — e' quello che il cliente puo' spendere.
  const freeBalance = wallet.freeBalance ?? 0;
  const freeGranted = wallet.freeGranted ?? 0;
  const hasFree = wallet.currency === "eur" && freeGranted > 0;
  const totalBalance = wallet.balance + (wallet.currency === "eur" ? freeBalance : 0);

  const roundingDifference = hasFree && Math.abs(
    Number(totalBalance.toFixed(2)) - Number(freeBalance.toFixed(2)) - Number(wallet.balance.toFixed(2))
  ) > 0.005;

  const lowBalance =
    wallet.currency === "eur" &&
    totalBalance > 0 &&
    totalBalance < lowBalanceThreshold;

  return (
    <Card className="flex flex-col">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center justify-between text-sm font-medium">
          <span className={cn("flex items-center gap-2", COLORS[wallet.type])}>
            {ICONS[wallet.type]}
            <span className="text-foreground">{wallet.type === "email" ? t("Disponibile per l'AI") : t(wallet.label)}</span>
          </span>
          {wallet.blocked && (
            <Badge variant="destructive" className="gap-0.5 text-[10px]">
              <AlertTriangle className="h-2.5 w-2.5" />
              {wallet.welcomeAI && freeBalance > 0 ? t("Verifica saldo e limiti dei servizi") : t("Bloccato")}
            </Badge>
          )}
          {!wallet.blocked && lowBalance && (
            <Badge
              variant="outline"
              className="gap-0.5 border-amber-400 bg-amber-50 text-[10px] text-amber-700"
            >
              <TrendingDown className="h-2.5 w-2.5" />
              {t("Basso")}
            </Badge>
          )}
        </CardTitle>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col gap-3">
        {/* Saldo principale */}
        <p
          className={cn(
            "text-lg font-semibold tabular-nums",
            wallet.blocked && "text-destructive",
          )}
        >
          {formatBalance(wallet, totalBalance)}
        </p>

        {/* Da dove viene il saldo: l'omaggio scade a fine mese, la ricarica no. */}
        {hasFree && (
          <div className="space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1 text-muted-foreground">
                <Zap className="h-3 w-3 text-violet-600" />
                {wallet.welcomeAI ? t("Benvenuto AI") : t("Inclusi nel piano")}
              </span>
              <span className="tabular-nums font-medium">{t("{freeBalance} di {freeGranted}", { freeBalance: formatEur(freeBalance), freeGranted: formatEur(freeGranted) })}</span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1 text-muted-foreground">
                <Plus className="h-3 w-3 text-emerald-600" />
                {t("Ricariche e bonus (restano)")}
              </span>
              <span className="tabular-nums font-medium">{formatEur(wallet.balance)}</span>
            </div>
            {roundingDifference && (
              <details className="pt-1 text-[11px] text-muted-foreground">
                <summary>{t("Perché la somma differisce di un centesimo?")}</summary>
                <p>{t("Il totale è calcolato prima di arrotondare i singoli saldi ai centesimi.")}</p>
                <p>{t("Dettaglio a sei decimali: {freeBalance} inclusi + {balance} ricaricati = {totalBalance} disponibili.", { freeBalance: formatEur(freeBalance, 6), balance: formatEur(wallet.balance, 6), totalBalance: formatEur(totalBalance, 6) })}</p>
              </details>
            )}
            <p className="text-muted-foreground">
              {wallet.welcomeAI
                ? t("Solo per l’AI. Il residuo resta disponibile nel piano Free e non si rinnova.")
                : t("Si usano per primi e il 1° del mese tornano alla quota del piano: quelli avanzati non si accumulano.")}
            </p>
          </div>
        )}

        {wallet.currency === "count" && (
          <p className="text-xs text-muted-foreground">
            {t("Usati {usati} · Acquistati {acquistati}", { usati: wallet.spent.toLocaleString(intlCampo()), acquistati: wallet.recharged.toLocaleString(intlCampo()) })}
          </p>
        )}

        {onRecharge && (
          <Button size="sm" variant="outline" className="mt-auto w-full" onClick={onRecharge} disabled={!wallet.rechargeable}>
            <Zap className="mr-1.5 h-3.5 w-3.5" />
            {wallet.rechargeable ? t("Ricarica") : t("In arrivo")}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
