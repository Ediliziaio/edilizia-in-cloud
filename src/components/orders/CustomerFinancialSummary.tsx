import { formatCurrency } from "@/lib/formatters";
import { quotaBonificoParlante, ritenutaSuLordo, IVA_SCORPORO_BANCA, type BonusLine } from "@/lib/orders/bonusFiscali";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Euro, Building2 } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface CustomerFinancialSummaryProps {
  totalAmount: number;
  vatRate: number;
  paymentType: string;
  /**
   * Gli importi con la regola della scheda commessa (public.cliente_rate_commesse): totale con le
   * varianti approvate, pagato dagli incassi, da pagare dal residuo delle rate.
   */
  regola: { totale: number; pagato: number; daPagare: number; finanziamento: number };
  hasBuildingBonus?: boolean;
  bonusLines?: BonusLine[];
}

export function CustomerFinancialSummary({
  totalAmount,
  vatRate,
  paymentType,
  regola,
  hasBuildingBonus,
  bonusLines,
}: CustomerFinancialSummaryProps) {
  const t = useT();
  const vatAmount = totalAmount * (vatRate / 100);
  const totalWithVat = totalAmount + vatAmount;
  const lordoParlante = hasBuildingBonus ? totalWithVat * quotaBonificoParlante(bonusLines) : 0;
  
  // Le varianti approvate cambiano il totale: si mostra quello aggiornato quando è diverso.
  const totaleAggiornato = paymentType === 'standard' && regola.totale > 0
    && Math.abs(regola.totale - totalWithVat) >= 0.01 ? regola.totale : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Euro className="h-5 w-5" />
          {t("Riepilogo Economico")}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex justify-between">
          <span className="text-muted-foreground">{t("Imponibile")}</span>
          <span className="font-medium">{formatCurrency(totalAmount)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">{t("IVA ({n}%)", { n: vatRate })}</span>
          <span>{formatCurrency(vatAmount)}</span>
        </div>
        <div className="flex justify-between text-primary font-semibold">
          <span>{t("Totale con IVA")}</span>
          <span>{formatCurrency(totalWithVat)}</span>
        </div>
        {lordoParlante > 0 && (() => {
          // Scorporo al 22% convenzionale come fa la banca (circolare AdE
          // 40/E/2010): qui era gia' corretto, ora passa dalla funzione unica.
          const bankTaxableBase = lordoParlante / (1 + IVA_SCORPORO_BANCA);
          const bankWithholding = ritenutaSuLordo(lordoParlante);
          return (
            <div className="mt-2 p-2 rounded bg-card border border-orange-200 space-y-1">
              <p className="text-xs font-medium text-orange-800 dark:text-orange-300 flex items-center gap-1">
                <Building2 className="h-3 w-3" />
                {t("Ritenuta Bonus Edilizio")}
              </p>
              <div className="flex justify-between text-xs">
                <span className="text-orange-800 dark:text-orange-300">{t("Imponibile bancario (÷ 1.22)")}</span>
                <span className="text-orange-800 dark:text-orange-300">{formatCurrency(bankTaxableBase)}</span>
              </div>
              <div className="flex justify-between text-xs font-semibold">
                <span className="text-orange-800 dark:text-orange-300">{t("Ritenuta 11%")}</span>
                <span className="text-orange-800 dark:text-orange-300">{formatCurrency(bankWithholding)}</span>
              </div>
              <p className="text-[10px] text-orange-800 dark:text-orange-300">
                {t("Importo trattenuto dalla banca — recuperabile in dichiarazione")}
              </p>
            </div>
          );
        })()}

        <div className="pt-3 border-t space-y-2">
          {totaleAggiornato != null && (
            <div className="flex justify-between">
              <span className="text-muted-foreground">{t("Totale con i lavori extra approvati")}</span>
              <span className="font-medium">{formatCurrency(totaleAggiornato)}</span>
            </div>
          )}
          {regola.pagato > 0 && (
            <div className="flex justify-between">
              <span className="text-muted-foreground">{t("Già pagato")}</span>
              <span className="text-primary">- {formatCurrency(regola.pagato)}</span>
            </div>
          )}
          {paymentType !== 'standard' && regola.finanziamento > 0 && (
            <div className="flex justify-between">
              <span className="text-muted-foreground">{t("Finanziamento")}</span>
              <span>{formatCurrency(regola.finanziamento)}</span>
            </div>
          )}
          <div className="flex justify-between font-bold text-lg">
            <span>{t("Da pagare")}</span>
            <span className={regola.daPagare > 0 ? undefined : "text-muted-foreground"}>{formatCurrency(regola.daPagare)}</span>
          </div>
          {paymentType !== 'standard' && (
            <p className="text-sm text-muted-foreground">
              {t("Pagamento tramite finanziaria")}
            </p>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
