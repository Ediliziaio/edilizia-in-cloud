import { useAuth } from "@/contexts/AuthContext";
import { FreePlans } from "@/components/billing/FreePlans";
import { isNativeFree } from "../../../shared/freemium";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Lock, Mail, ArrowRight, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import { AddonWhatsAppOfferta } from "@/components/billing/AddonWhatsAppOfferta";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/**
 * UpgradePage — fallback mostrato da `FeatureRoute` quando l'utente tenta
 * di accedere a una sezione non disponibile con il piano corrente (o con
 * override `is_enabled=false`).
 *
 * Riceve `deniedFeature` via `location.state` (settato da `<Navigate>` in
 * `FeatureRoute`). Mostra piano corrente, feature negata e CTA verso
 * abbonamento/commerciale. Volutamente minimale.
 *
 * WhatsApp Business è un add-on che si compra da soli: al posto del
 * "contatta il commerciale" c'è l'offerta con il pagamento. Si arriva qui
 * anche al ritorno da Stripe (`?addon=whatsapp&pagamento=ok|annullato`).
 */
export default function UpgradePage() {
  const t = useT();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { currentPlan } = useSubscriptionLimits({ includeUsageCounts: false });

  const deniedFeature = (location.state as { deniedFeature?: string } | null)?.deniedFeature;
  const planName = currentPlan?.name ?? t("Piano corrente");
  const addonWhatsApp = deniedFeature === "whatsapp" || searchParams.get("addon") === "whatsapp";
  const pagamento = searchParams.get("pagamento");

  const { effectiveCompany } = useAuth();
  if (!addonWhatsApp && isNativeFree(effectiveCompany) && import.meta.env.VITE_FREE_SANDBOX === "true") return <FreePlans />;
  if (addonWhatsApp) {
    return (
      <div className="max-w-xl mx-auto py-8">
        <Card>
          <CardHeader>
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-full bg-emerald-500/10 flex items-center justify-center">
                <MessageCircle className="h-5 w-5 text-emerald-600" />
              </div>
              <div>
                <CardTitle>WhatsApp Business</CardTitle>
                <CardDescription>
                  {t("Piano attivo:")} <strong>{planName}</strong>
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {pagamento === "annullato" && (
              <p className="text-sm text-muted-foreground">{t("Pagamento annullato: nessun addebito.")}</p>
            )}
            <AddonWhatsAppOfferta
              inAttesaDiAttivazione={pagamento === "ok"}
              onAttivo={() => navigate("/azienda/whatsapp", { replace: true })}
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="max-w-2xl mx-auto py-8">
      <Card>
        <CardHeader>
          <div className="flex items-center gap-3 mb-2">
            <div className="h-10 w-10 rounded-full bg-warning/10 flex items-center justify-center">
              <Lock className="h-5 w-5 text-warning" />
            </div>
            <div>
              <CardTitle>{t("Funzionalità non inclusa")}</CardTitle>
              <CardDescription>
                {t("Piano attivo:")} <strong>{planName}</strong>
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {deniedFeature ? (
            <p className="text-sm text-muted-foreground">
              {t("La sezione richiesta ({sezione}) non è attiva sul tuo piano o è stata disabilitata per la tua azienda.", { sezione: "\u0000" }).split("\u0000").map((pezzo, i) => (
                <span key={i}>{i > 0 && <code className="px-1.5 py-0.5 rounded bg-muted text-foreground">{deniedFeature}</code>}{pezzo}</span>
              ))}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              {t("La sezione richiesta non è attualmente disponibile per la tua azienda.")}
            </p>
          )}

          <p className="text-sm text-muted-foreground">
            {t("Contatta il commerciale per attivare la funzionalità, oppure consulta i piani disponibili dalla sezione abbonamento.")}
          </p>

          <div className="flex flex-col sm:flex-row gap-2 pt-2">
            <Button asChild variant="default">
              <Link to="/azienda/impostazioni/abbonamento">
                {t("Vedi piani e abbonamento")}
                <ArrowRight className="ml-2 h-4 w-4" />
              </Link>
            </Button>
            <Button asChild variant="outline">
              <a href="mailto:commerciale@ediliziaincloud.com?subject=Richiesta%20attivazione%20funzionalità">
                <Mail className="mr-2 h-4 w-4" />
                {t("Contatta commerciale")}
              </a>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
