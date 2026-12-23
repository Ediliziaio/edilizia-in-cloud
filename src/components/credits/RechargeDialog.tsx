/**
 * RechargeDialog — Dialog ricarica wallet generico (Email/AI/WhatsApp).
 *
 * Sostituisce 3 tab di ricarica duplicati nel SettingsCredits originale.
 * Config-driven: ogni wallet ha pacchetti standard + custom amount.
 *
 * Sicurezza:
 *   - importo minimo 5€
 *   - importo massimo 1000€ (anti-typo, evita errori)
 *   - chiamata edge function che redireziona a Stripe Checkout
 */

import { useState } from "react";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/contexts/AuthContext";
import { supabase } from "@/integrations/supabase/client";
import { safeRedirect } from "@/utils/safeRedirect";
import { toast } from "sonner";
import { useQuery } from "@tanstack/react-query";
import { Loader2, CreditCard, Wallet, Bot, MessageSquare, Image as ImageIcon, ArrowRight } from "lucide-react";
import { cn } from "@/lib/utils";
import type { WalletType } from "@/hooks/credits/useWallets";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  walletType: WalletType;
}

interface PackageDef {
  amount: number;
  label?: string; // optional badge
  popular?: boolean;
}

// Pacchetti diversificati: piccolo per try, medio per uso normale, grande per imprese
const PACKAGES: Record<WalletType, PackageDef[]> = {
  email:    [
    { amount: 10 },
    { amount: 25, popular: true, label: "Più scelto" },
    { amount: 50 },
    { amount: 100 },
    // Niente «Risparmia 5%/10%»: si accredita quello che si paga (stripe-webhook, email_credits).
    { amount: 250 },
    { amount: 500 },
  ],
  ai:       [
    { amount: 10 },
    { amount: 25, popular: true, label: "Più scelto" },
    { amount: 50 },
    { amount: 100 },
    { amount: 250 },
    { amount: 500 },
  ],
  whatsapp: [
    { amount: 10 },
    { amount: 25, popular: true, label: "Più scelto" },
    { amount: 50 },
    { amount: 100 },
    { amount: 250 },
    { amount: 500 },
  ],
  render:   [], // gestito separatamente — pacchetti a quantita
};

// Pacchetti Render: caricati da render_credit_packs (gestiti da super-admin).
// In caso di errore/DB vuoto, fallback ai 3 pack di default per non rompere UX.
interface RenderPackage {
  qty: number;
  priceEur: number;
  label?: string;
  popular?: boolean;
}
const RENDER_PACKAGES_FALLBACK: RenderPackage[] = [
  { qty: 10,  priceEur: 9,  label: "Ricarica veloce" },
  { qty: 30,  priceEur: 25, label: "Top-up mensile", popular: true },
  { qty: 100, priceEur: 69, label: "Render Business" },
];

const META: Record<WalletType, { label: string; icon: React.ReactNode; color: string; checkoutType: string }> = {
  // Dal 07/09 il saldo in euro e' uno solo (company_credit_pool): il tipo
  // "email" e' il prodotto Stripe con cui lo si ricarica, ma per chi paga e'
  // il portafoglio crediti di tutta l'azienda — AI, email e WhatsApp insieme.
  email:    { label: "portafoglio crediti", icon: <Wallet className="h-5 w-5" />,        color: "text-blue-600",    checkoutType: "email_credits" },
  ai:       { label: "crediti Agenti AI",   icon: <Bot className="h-5 w-5" />,            color: "text-violet-600",  checkoutType: "ai_credits" },
  whatsapp: { label: "crediti WhatsApp",    icon: <MessageSquare className="h-5 w-5" />,  color: "text-emerald-600", checkoutType: "whatsapp_credits" },
  render:   { label: "crediti Render AI",   icon: <ImageIcon className="h-5 w-5" />,      color: "text-amber-600",   checkoutType: "render_credits" },
};

const PREZZO_EMAIL_AUTOMAZIONI = 0.003;

export function RechargeDialog({ open, onOpenChange, walletType }: Props) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const meta = META[walletType];
  const [customAmount, setCustomAmount] = useState("");
  const [loadingAmount, setLoadingAmount] = useState<number | null>(null);

  // Quante email ci stanno, almeno. Le email costano prezzi diversi: quelle delle automazioni 0,003 €, quelle di
  // servizio il prezzo del piano (get_company_email_quota). Si conta col più alto dei due, così non si promette troppo.
  const { data: quota } = useQuery({
    queryKey: ["company-email-quota", companyId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_company_email_quota" as never, { p_company_id: companyId } as never);
      if (error) throw error;
      return data as { effective_price_eur?: number } | null;
    },
    enabled: walletType === "email" && open && !!companyId,
    staleTime: 30_000,
  });
  const pricePerUnit = Math.max(PREZZO_EMAIL_AUTOMAZIONI, Number(quota?.effective_price_eur) || 0);

  // Pacchetti Render dinamici dal DB (gestiti via super-admin).
  // Se la query fallisce o non torna righe, fallback su array hardcoded.
  const { data: renderPacks } = useQuery({
    queryKey: ["render-credit-packs-active"],
    queryFn: async (): Promise<RenderPackage[]> => {
      const { data, error } = await supabase
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .from("v_active_render_packs" as any)
        .select("sku, label, credits_amount, price_eur, sort_order")
        .order("sort_order", { ascending: true });
      if (error || !data || data.length === 0) return RENDER_PACKAGES_FALLBACK;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const rows = data as any[];
      // Marca come "popular" il pack a sort_order=2 (Top-up mensile) o il primo medio
      const popularSort = 2;
      return rows.map((r) => ({
        qty: Number(r.credits_amount),
        priceEur: Number(r.price_eur),
        label: r.label ?? undefined,
        popular: Number(r.sort_order) === popularSort,
      }));
    },
    enabled: walletType === "render" && open,
    staleTime: 5 * 60 * 1000,
  });
  const RENDER_PACKAGES = renderPacks ?? RENDER_PACKAGES_FALLBACK;

  async function purchase(amount: number) {
    if (!companyId) {
      toast.error(t("Sessione non valida"));
      return;
    }
    if (amount < 5) {
      toast.error(t("Importo minimo: €5"));
      return;
    }
    if (amount > 1000) {
      toast.error(t("Importo massimo: €1.000 per ricarica. Per importi superiori contatta il supporto."));
      return;
    }
    setLoadingAmount(amount);
    try {
      const { data, error } = await supabase.functions.invoke("create-checkout-session", {
        body: { company_id: companyId, type: meta.checkoutType, amount_eur: amount },
      });
      if (error) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        let errBody: any = null;
        try {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const ctx = (error as any).context;
          if (ctx instanceof Response) errBody = await ctx.json();
        } catch { /* ignore */ }
        throw new Error(errBody?.error ?? errBody?.message ?? error.message ?? "Errore");
      }
      if (data?.url) {
        safeRedirect(data.url);
      } else {
        toast.error(data?.error ?? t("Errore creazione sessione di pagamento"));
      }
    } catch (e) {
      toast.error((e as Error).message ?? t("Errore"));
    } finally {
      setLoadingAmount(null);
    }
  }

  /** Per render: pacchetto a quantita fissa, edge function riceve qty non amount_eur */
  async function purchaseRender(qty: number) {
    if (!companyId) { toast.error(t("Sessione non valida")); return; }
    setLoadingAmount(qty);
    try {
      const { data, error } = await supabase.functions.invoke("create-checkout-session", {
        body: { company_id: companyId, type: "render_credits", qty },
      });
      if (error) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        let errBody: any = null;
        try {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const ctx = (error as any).context;
          if (ctx instanceof Response) errBody = await ctx.json();
        } catch { /* ignore */ }
        throw new Error(errBody?.error ?? errBody?.message ?? error.message ?? "Errore");
      }
      if (data?.url) safeRedirect(data.url);
      else toast.error(data?.error ?? t("Errore creazione sessione di pagamento"));
    } catch (e) {
      toast.error((e as Error).message ?? t("Errore"));
    } finally {
      setLoadingAmount(null);
    }
  }

  const packages = PACKAGES[walletType];
  const isRender = walletType === "render";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className={meta.color}>{meta.icon}</span>
            {t("Ricarica {cosa}", { cosa: t(meta.label) })}
          </DialogTitle>
          <DialogDescription>
            {t("Paghi con carta sulla pagina sicura di Stripe. I crediti arrivano pochi secondi dopo e non scadono.")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {/* RENDER: pacchetti speciali a quantita fissa */}
          {isRender && (
            <div>
              <p className="mb-2 text-xs font-semibold text-muted-foreground">
                {t("Pacchetti Render")}
              </p>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {RENDER_PACKAGES.map((pkg) => {
                  const isLoading = loadingAmount === pkg.qty;
                  const pricePerRender = (pkg.priceEur / pkg.qty).toFixed(2);
                  return (
                    <Card
                      key={pkg.qty}
                      className={cn(
                        "cursor-pointer text-center transition-all hover:border-primary hover:shadow-sm",
                        pkg.popular && "border-primary shadow-sm",
                      )}
                      onClick={() => !loadingAmount && purchaseRender(pkg.qty)}
                    >
                      <CardContent className="space-y-2 p-4">
                        {pkg.label && (
                          <p className="text-xs font-medium text-muted-foreground">{pkg.label}</p>
                        )}
                        {pkg.popular && (
                          <Badge className="text-[10px]">{t("Più scelto")}</Badge>
                        )}
                        <p className="text-xl font-semibold text-primary tabular-nums">
                          {pkg.priceEur} €
                        </p>
                        <p className="text-base font-semibold">{t("{qty} render", { qty: String(pkg.qty ?? "") })}</p>
                        <p className="text-[11px] text-muted-foreground">{t("€{pricePerRender} / render", { pricePerRender: String(pricePerRender ?? "") })}</p>
                        <Button
                          size="sm"
                          variant={pkg.popular ? "default" : "outline"} aria-pressed={pkg.popular}
                          className="w-full"
                          disabled={loadingAmount !== null}
                        >
                          {isLoading ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <>{t("Acquista")} <ArrowRight className="ml-1 h-3 w-3" /></>
                          )}
                        </Button>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
              <p className="mt-2 text-[11px] text-muted-foreground">
                {t("Ogni render consuma 1 credito. I crediti non scadono.")}
              </p>
            </div>
          )}

          {/* Pacchetti EUR (email/AI/whatsapp) */}
          {!isRender && (
          <div>
            <p className="mb-2 text-xs font-semibold text-muted-foreground">
              {t("Pacchetti consigliati")}
            </p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {packages.map((pkg) => {
                const estimatedEmails = pricePerUnit ? Math.floor(pkg.amount / pricePerUnit) : 0;
                const isLoading = loadingAmount === pkg.amount;
                return (
                  <Card
                    key={pkg.amount}
                    className={cn(
                      "cursor-pointer text-center transition-all hover:border-primary hover:shadow-sm",
                      pkg.popular && "border-primary shadow-sm",
                    )}
                    onClick={() => !loadingAmount && purchase(pkg.amount)}
                  >
                    <CardContent className="space-y-2 p-3">
                      {pkg.label && (
                        <Badge
                          variant={pkg.popular ? "default" : "outline"}
                          className="text-[10px]"
                        >
                          {t(pkg.label)}
                        </Badge>
                      )}
                      <p className="text-xl font-semibold text-primary tabular-nums">
                        {pkg.amount} €
                      </p>
                      {walletType === "email" && estimatedEmails > 0 && (
                        <p className="text-[10px] text-muted-foreground">{t("almeno {n} email", { n: estimatedEmails.toLocaleString(intlCampo(), { useGrouping: "always" } as Intl.NumberFormatOptions) })}</p>
                      )}
                      <Button
                        size="sm"
                        variant={pkg.popular ? "default" : "outline"} aria-pressed={pkg.popular}
                        className="w-full"
                        disabled={loadingAmount !== null}
                      >
                        {isLoading ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <>
                            {t("Acquista")} <ArrowRight className="ml-1 h-3 w-3" />
                          </>
                        )}
                      </Button>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>
          )}

          {/* Custom amount — non disponibile per render (qty fissa) */}
          {!isRender && (
          <div className="rounded-xl border bg-muted/20 p-3">
            <Label htmlFor="ricarica-importo" className="text-xs font-semibold text-muted-foreground">
              {t("Importo personalizzato")}
            </Label>
            <div className="mt-2 flex items-end gap-2">
              <div className="flex-1">
                <Input
                  id="ricarica-importo"
                  type="number"
                  min="5"
                  max="1000"
                  step="5"
                  placeholder={t("es. 75")}
                  value={customAmount}
                  onChange={(e) => setCustomAmount(e.target.value)}
                  className="text-lg font-semibold"
                />
                <p className="mt-1 text-[10px] text-muted-foreground">{t("Da 5 a 1.000 €")}</p>
              </div>
              <Button
                onClick={() => purchase(Math.round(Number(customAmount) * 100) / 100)}
                disabled={
                  !customAmount ||
                  Number.isNaN(Number(customAmount)) ||
                  Number(customAmount) < 5 ||
                  Number(customAmount) > 1000 ||
                  loadingAmount !== null
                }
              >
                {loadingAmount !== null && Number(customAmount) === loadingAmount ? (
                  <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                ) : (
                  <CreditCard className="mr-1.5 h-4 w-4" />
                )}
                {Number(customAmount) > 0 ? t("Paga {importo}", { importo: `${Number(customAmount).toLocaleString(intlCampo(), { maximumFractionDigits: 2 })} €` }) : t("Paga")}
              </Button>
            </div>
          </div>
          )}
        </div>

        <DialogFooter className="text-xs text-muted-foreground">
          {t("Pagamenti gestiti da Stripe. Non vediamo i dati della tua carta.")}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
