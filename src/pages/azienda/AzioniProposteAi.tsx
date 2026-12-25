/**
 * AzioniProposteAi — pagina dedicata full-screen per gestire le azioni
 * proposte da Silvio + 18 personas che richiedono OK utente.
 *
 * Differenza vs Sheet del badge in header:
 *   - più spazio per drill-down + filtri
 *   - link permanente bookmark-able (es. da email notifica)
 *   - layout consistente col resto della /azienda
 *
 * MP-AIE-03 — chiude il GAP "i componenti UI esistono ma non sono mai mountati".
 */
import { useIsMobile } from "@/hooks/use-mobile";
import { TestataScheda } from "@/components/orders/TestataScheda";
import { Sparkles } from "lucide-react";
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { ActionProposalsList } from "@/components/ai/ActionProposals/ActionProposalsList";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export default function AzioniProposteAi() {
  const t = useT();
  const telefono = useIsMobile();
  return (
    <div className="p-4 max-md:space-y-3 max-md:p-0 md:p-6 max-w-screen-xl mx-auto space-y-4">
      {telefono ? <TestataScheda titolo={t("Azioni proposte da AI")} icona={Sparkles} /> : <div className="flex items-start gap-3">
        <div className="shrink-0 h-10 w-10 rounded-lg bg-orange-50 dark:bg-orange-500/15 flex items-center justify-center">
          <Sparkles className="h-5 w-5 text-orange-600 dark:text-orange-300" />
        </div>
        <div>
          <h1 className="text-2xl font-bold">{t("Azioni proposte da AI")}</h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            {t("Silvio e le personas AI propongono azioni che richiedono il tuo OK. Approva o rifiuta dal pannello qui sotto. Le azioni rifiutate alimentano il self-learning loop per migliorare i prossimi suggerimenti.")}
          </p>
        </div>
      </div>}

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium">{t("Come funzionano")}</CardTitle>
          <CardDescription className="text-xs">
            {t("Quando l'AI propone un'azione marcata come")} <strong>yellow</strong> {t("(rischio medio) o")} <strong>red</strong> {t("(rischio alto) — ad esempio inviare un'email a un cliente o modificare una fattura — non viene eseguita immediatamente. Viene creata una proposta che vedi qui, con TTL (es. 60 minuti). Se confermi entro il TTL, viene applicata. Se ignori o rifiuti, l'AI impara dal tuo feedback.")}
          </CardDescription>
        </CardHeader>
      </Card>

      <ActionProposalsList />
    </div>
  );
}
