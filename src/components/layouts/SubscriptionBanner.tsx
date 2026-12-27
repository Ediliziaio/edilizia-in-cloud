/**
 * SubscriptionBanner — v8.6.87
 *
 * Banner sticky in alto che notifica stati critici dell'abbonamento:
 *   - trial (con countdown + warning ultimi 3gg + expired)
 *   - past_due (pagamento fallito, solo per company_admin) → CTA aggiorna metodo via Stripe Portal
 *   - cancellation_pending (sub cancellata, attiva fino X) → CTA riattiva
 *   - suspended → CTA contatta supporto
 *   - expired → CTA rinnova
 *   - dati di fatturazione mancanti → CTA compila l'anagrafica (23/09/2026)
 *
 * Tutte le CTA portano a destinazioni concrete (no bottoni morti).
 */
import { useNavigate } from "react-router-dom";
import { useSubscriptionLimits } from "@/hooks/useSubscriptionLimits";
import { useAuth } from "@/contexts/AuthContext";
import { useOpenBillingPortal } from "@/hooks/useBilling";
import { useBillingActivationGate } from "@/hooks/useBillingActivationGate";
import { useSospensioneAutomatica } from "@/hooks/useSospensioneAutomatica";
import { pagamentoNonRiuscito } from "@/lib/paymentStatus";
import { useState } from "react";
import { AlertTriangle, Clock, XCircle, CreditCard, Loader2, Building2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle,
} from "@/components/ui/sheet";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type Traduci = ReturnType<typeof useT>;

type BannerVariant = "info" | "warning" | "danger";

interface BannerConfig {
  variant: BannerVariant;
  icon: React.ReactNode;
  message: string;
  /** Su mobile l'avviso e' un popup: serve un titolo corto e il resto sotto. */
  titolo: string;
  dettaglio: string;
  ctaLabel?: string;
  ctaAction?: "upgrade" | "portal" | "support" | "renew" | "dati";
  /**
   * Il testo del popup sul telefono, dove l'abbonamento non si attiva, non si
   * paga e non si rinnova (regola dell'utente, 25/09/2026: «solo da desktop»).
   */
  dettaglioMobile?: string;
}

/** Sul telefono piano, pagamento e rinnovo non si toccano: resta l'avviso. */
const AZIONI_SOLO_DA_COMPUTER = new Set<BannerConfig["ctaAction"]>(["upgrade", "renew", "portal"]);

/**
 * Anagrafica incompleta: la fattura dell'abbonamento non si può emettere. Prima
 * questo mancante chiudeva fuori tutta l'azienda (vedi useBillingActivationGate);
 * ora è un avviso, e lo vede solo chi può compilarla.
 */
const bannerDatiFatturazione = (t: Traduci): BannerConfig => ({
  variant: "warning",
  icon: <Building2 className="h-4 w-4 shrink-0" />,
  message: t("Mancano i dati di fatturazione dell'azienda (ragione sociale, P.IVA, sede legale): servono per la fattura."),
  titolo: t("Mancano i dati di fatturazione"),
  dettaglio: t("Ragione sociale, partita IVA e sede legale servono per emettere la fattura dell'abbonamento."),
  ctaLabel: t("Completa"),
  ctaAction: "dati",
});

export function SubscriptionBanner() {
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const t = useT();
  const { isImpersonating, effectiveCompany } = useAuth();
  const { companyStatus, trialDaysLeft, trialExpired } = useSubscriptionLimits({ includeUsageCounts: false });
  const { needsBillingData, canManage } = useBillingActivationGate();
  const openPortal = useOpenBillingPortal();
  // Il pagamento fallito lo vede solo l'amministratore dell'azienda: operai,
  // tecnici e ufficio non possono farci niente.
  const stato: string = canManage && pagamentoNonRiuscito(effectiveCompany) ? "past_due" : companyStatus;
  const sospensioneAttiva = useSospensioneAutomatica(stato === "past_due" && !!effectiveCompany && !isImpersonating);

  if (isImpersonating) return null;
  if (!effectiveCompany) return null;

  // Lo stato dell'abbonamento viene prima: un pagamento fallito conta più
  // dell'anagrafica da completare.
  const config =
    resolveBannerConfig(stato, trialDaysLeft, trialExpired, sospensioneAttiva, t) ??
    (needsBillingData && canManage ? bannerDatiFatturazione(t) : null);
  if (!config) return null;

  const handleCta = () => {
    switch (config.ctaAction) {
      case "upgrade":
      case "renew":
        navigate("/azienda/impostazioni/abbonamento");
        break;
      case "portal":
        openPortal.mutate();
        break;
      case "support":
        navigate("/azienda/assistenza");
        break;
      case "dati":
        navigate("/azienda/impostazioni/profilo");
        break;
    }
  };

  const styles: Record<BannerVariant, { bg: string; text: string; btn: string }> = {
    info: {
      bg: "bg-blue-500/10 border-blue-500/30",
      text: "text-blue-700 dark:text-blue-400",
      btn: "bg-blue-600 hover:bg-blue-700 text-white border-blue-600",
    },
    warning: {
      bg: "bg-orange-500/10 border-orange-500/30",
      text: "text-orange-700 dark:text-orange-400",
      btn: "bg-orange-600 hover:bg-orange-700 text-white border-orange-600",
    },
    danger: {
      // Errore pagamento: barra ROSSA PIENA + testo bianco grassetto (massima evidenza, desktop+mobile).
      bg: "bg-destructive border-destructive",
      text: "text-destructive-foreground font-bold",
      btn: "bg-white hover:bg-white/90 text-destructive border-white",
    },
  };
  const s = styles[config.variant];

  // Su mobile niente fascia fissa: si prendeva 137 px su 812 in OGNI pagina,
  // cioe' un sesto dello schermo, prima ancora del contenuto. Diventa un
  // popup che sale dal basso una volta per sessione. Lo stato puramente
  // informativo (prova in corso con giorni davanti) su mobile non si mostra
  // affatto: e' consultabile in Impostazioni → Abbonamento.
  if (isMobile) {
    if (config.variant === "info") return null;
    const configMobile: BannerConfig = AZIONI_SOLO_DA_COMPUTER.has(config.ctaAction)
      ? { ...config, ctaLabel: undefined, ctaAction: undefined, dettaglio: config.dettaglioMobile ?? config.dettaglio }
      : config;
    return (
      <AvvisoAbbonamentoMobile
        key={`${effectiveCompany.id}:${config.titolo}`}
        config={configMobile}
        chiave={`${effectiveCompany.id}:${config.titolo}`}
        onCta={handleCta}
        inCorso={openPortal.isPending && config.ctaAction === "portal"}
      />
    );
  }

  return (
    <div className={`px-4 py-2.5 flex items-center justify-between gap-3 border-b flex-wrap ${s.bg}`}>
      <div className={`flex items-center gap-2 min-w-0 ${s.text}`}>
        {config.icon}
        <span className="text-sm font-semibold">{config.message}</span>
      </div>
      {config.ctaLabel && config.ctaAction && (
        <Button
          size="sm"
          onClick={handleCta}
          disabled={openPortal.isPending}
          className={`text-xs h-7 shrink-0 ${s.btn}`}
        >
          {openPortal.isPending && config.ctaAction === "portal" ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin mr-1" />
          ) : null}
          {config.ctaLabel}
        </Button>
      )}
    </div>
  );
}

/**
 * L'avviso su mobile: un pannello dal basso, una volta per sessione e per
 * stato. Chiuso con «Più tardi» non torna finché non si riapre l'app; se lo
 * stato cambia (da «pagamento non riuscito» a «sospeso») torna, perche' e' un
 * avviso diverso.
 */
function AvvisoAbbonamentoMobile({
  config, chiave, onCta, inCorso,
}: {
  config: BannerConfig;
  chiave: string;
  onCta: () => void;
  inCorso: boolean;
}) {
  const t = useT();
  const storageKey = `avviso-abbonamento-visto:${chiave}`;
  // Letto una volta al montaggio; se lo stato cambia il genitore rimonta il
  // componente (key = chiave), quindi il nuovo avviso riparte da capo.
  const [aperto, setAperto] = useState(() => {
    try { return sessionStorage.getItem(storageKey) !== "1"; } catch { return true; }
  });

  const chiudi = () => {
    try { sessionStorage.setItem(storageKey, "1"); } catch { /* storage bloccato */ }
    setAperto(false);
  };

  const grave = config.variant === "danger";

  return (
    <Sheet open={aperto} onOpenChange={(o) => { if (!o) chiudi(); }}>
      {/* I pannelli dal basso sul telefono sono pagine intere: per due righe di avviso è troppo, resta alto quanto il testo. */}
      <SheetContent side="bottom" className="rounded-t-2xl px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] max-sm:top-auto max-sm:h-auto max-sm:rounded-t-2xl max-sm:px-5 max-sm:pt-5" closeButtonClassName="max-sm:top-4">
        <SheetHeader className="text-left space-y-2">
          <div className={`flex items-center gap-2 ${grave ? "text-destructive" : "text-orange-600"}`}>
            {config.icon}
            <SheetTitle className={grave ? "text-destructive" : "text-orange-700"}>{config.titolo}</SheetTitle>
          </div>
          <SheetDescription className="text-sm leading-relaxed">{config.dettaglio}</SheetDescription>
        </SheetHeader>
        <div className="mt-5 flex gap-2">
          {config.ctaLabel && config.ctaAction ? (
            <Button variant="outline" className="h-11" onClick={chiudi}>{t("Più tardi")}</Button>
          ) : (
            <Button variant="outline" className="h-11 flex-1" onClick={chiudi}>{t("Ho capito")}</Button>
          )}
          {config.ctaLabel && config.ctaAction && (
            <Button
              className={`h-11 flex-1 ${grave ? "bg-destructive hover:bg-destructive/90 text-destructive-foreground" : ""}`}
              onClick={() => { chiudi(); onCta(); }}
              disabled={inCorso}
            >
              {inCorso ? <Loader2 className="h-4 w-4 animate-spin mr-1.5" /> : null}
              {config.ctaLabel}
            </Button>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function resolveBannerConfig(
  status: string,
  trialDaysLeft: number | null,
  trialExpired: boolean,
  sospensioneAttiva: boolean,
  t: Traduci,
): BannerConfig | null {
  if (status === "trial") {
    if (trialExpired) {
      return {
        variant: "danger",
        icon: <XCircle className="h-4 w-4 shrink-0" />,
        message: t("Il periodo di prova è scaduto. Attiva un piano per continuare."),
        titolo: t("Periodo di prova scaduto"),
        dettaglio: t("Attiva un piano per continuare a usare la piattaforma."),
        dettaglioMobile: t("Il piano si attiva dal computer."),
        ctaLabel: t("Attiva piano"),
        ctaAction: "upgrade",
      };
    }
    if (trialDaysLeft !== null && trialDaysLeft <= 3) {
      return {
        variant: "warning",
        icon: <AlertTriangle className="h-4 w-4 shrink-0" />,
        message: t(trialDaysLeft === 1 ? "Il tuo periodo di prova scade tra {n} giorno." : "Il tuo periodo di prova scade tra {n} giorni.", { n: trialDaysLeft }),
        titolo: t("La prova sta per finire"),
        dettaglio: t(trialDaysLeft === 1 ? "Scade tra {n} giorno: scegli un piano per non perdere l'accesso." : "Scade tra {n} giorni: scegli un piano per non perdere l'accesso.", { n: trialDaysLeft }),
        dettaglioMobile: t(trialDaysLeft === 1 ? "Scade tra {n} giorno: il piano si sceglie dal computer." : "Scade tra {n} giorni: il piano si sceglie dal computer.", { n: trialDaysLeft }),
        ctaLabel: t("Attiva piano"),
        ctaAction: "upgrade",
      };
    }
    return {
      variant: "info",
      icon: <Clock className="h-4 w-4 shrink-0" />,
      message: t("Stai usando il piano di prova. Rimangono {n} giorni.", { n: trialDaysLeft ?? "?" }),
      titolo: t("Piano di prova"),
      dettaglio: t("Rimangono {n} giorni.", { n: trialDaysLeft ?? "?" }),
      ctaLabel: t("Scegli un piano"),
      ctaAction: "upgrade",
    };
  }
  if (status === "past_due") {
    // Si parla di sospensione solo se è accesa davvero.
    return {
      variant: "danger",
      icon: <CreditCard className="h-4 w-4 shrink-0" />,
      message: sospensioneAttiva
        ? t("Errore pagamento — pagamento non riuscito. Aggiorna il metodo entro 7 giorni per evitare la sospensione.")
        : t("Errore pagamento — pagamento non riuscito. Aggiorna il metodo di pagamento."),
      titolo: t("Pagamento non riuscito"),
      dettaglio: sospensioneAttiva
        ? t("Aggiorna il metodo di pagamento entro 7 giorni per evitare la sospensione.")
        : t("Aggiorna il metodo di pagamento per saldare l'abbonamento."),
      dettaglioMobile: sospensioneAttiva
        ? t("Aggiorna il metodo di pagamento dal computer entro 7 giorni per evitare la sospensione.")
        : t("Aggiorna il metodo di pagamento dal computer per saldare l'abbonamento."),
      ctaLabel: t("Aggiorna pagamento"),
      ctaAction: "portal",
    };
  }
  if (status === "suspended") {
    return {
      variant: "danger",
      icon: <AlertTriangle className="h-4 w-4 shrink-0" />,
      message: t("Errore pagamento — abbonamento sospeso. Email, WhatsApp, AI, render e firma sono disattivati: rinnova per riattivarli."),
      titolo: t("Abbonamento sospeso"),
      dettaglio: t("Email, WhatsApp, AI, render e firma sono disattivati. Rinnova per riattivarli."),
      dettaglioMobile: t("Email, WhatsApp, AI, render e firma sono disattivati. L'abbonamento si rinnova dal computer."),
      ctaLabel: t("Rinnova"),
      ctaAction: "renew",
    };
  }
  if (status === "expired" || status === "canceled") {
    return {
      variant: "danger",
      icon: <XCircle className="h-4 w-4 shrink-0" />,
      message: t("Errore pagamento — abbonamento scaduto. Rinnova per riattivare la piattaforma."),
      titolo: t("Abbonamento scaduto"),
      dettaglio: t("Rinnova per riattivare la piattaforma."),
      dettaglioMobile: t("L'abbonamento si rinnova dal computer."),
      ctaLabel: t("Rinnova"),
      ctaAction: "renew",
    };
  }
  if (status === "cancellation_pending") {
    return {
      variant: "warning",
      icon: <Clock className="h-4 w-4 shrink-0" />,
      message: t("Abbonamento in cancellazione. Continuerà ad essere attivo fino alla data di scadenza."),
      titolo: t("Abbonamento in cancellazione"),
      dettaglio: t("Resta attivo fino alla data di scadenza."),
      dettaglioMobile: t("Resta attivo fino alla data di scadenza; si riattiva dal computer."),
      ctaLabel: t("Riattiva"),
      ctaAction: "portal",
    };
  }
  return null;
}
