import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { queryKeys } from "@/lib/queryKeys";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { Plus, Minus, Loader2, Mail, Bot, MessageSquare, Palette, History } from "lucide-react";
import { formatCurrency } from "@/lib/formatters";
import { useAuth } from "@/contexts/AuthContext";
import { cn } from "@/lib/utils";
import { AvvisoScheda } from "./AvvisoScheda";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { Riquadro, SchedaInAttesa } from "./Riquadro";

/**
 * CreditManagerCard — gestione crediti per singola azienda nel tab Abbonamento
 * del SuperAdmin.
 *
 * Mostra il saldo corrente dei 4 wallet (ai_agents, email, whatsapp, render)
 * con bottoni Aggiungi/Deduci per ogni wallet. La mutazione delega all'edge
 * function `admin-adjust-credits` (già esistente) che gestisce il logging in
 * admin_credit_adjustments + il movimento atomico sulla tabella del wallet.
 *
 * Backing store:
 *   - ai_agents / email / whatsapp → balance_eur su ai_credits/email_credits/whatsapp_credits
 *   - render                        → integer balance su render_credits
 *
 * Perché esiste in più del CompanyBillingTab: la tab Abbonamento richiede
 * una gestione crediti inline (masterprompt requirement). Usiamo le stesse
 * RPC dell'altra tab per evitare divergenze.
 */

type WalletKey = "email" | "ai_agents" | "whatsapp" | "render" | "sms";

interface WalletDef {
  key: WalletKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  /** Wallet in EUR (balance_eur) o integer (balance)? */
  kind: "eur" | "integer";
  queryKey: readonly unknown[];
  table: string;
}

interface Props {
  companyId: string;
}

async function getFunctionErrorMessage(error: unknown): Promise<string> {
  const fallback =
    error instanceof Error
      ? error.message
      : "Errore durante l'aggiornamento crediti";
  const context = (error as { context?: unknown } | null)?.context;
  if (context instanceof Response) {
    try {
      const payload = (await context.clone().json()) as {
        error?: string;
        message?: string;
      };
      return payload.error || payload.message || fallback;
    } catch {
      try {
        const text = await context.clone().text();
        return text || fallback;
      } catch {
        return fallback;
      }
    }
  }
  return fallback;
}

export function CreditManagerCard({ companyId }: Props) {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const [adjustDialog, setAdjustDialog] = useState<{
    open: boolean;
    wallet: WalletKey | "";
    direction: "add" | "deduct";
  }>({ open: false, wallet: "", direction: "add" });
  const [adjustAmount, setAdjustAmount] = useState("");
  const [adjustReason, setAdjustReason] = useState("");

  const wallets: WalletDef[] = [
    {
      key: "email",
      label: "Email",
      icon: Mail,
      kind: "eur",
      queryKey: ["company-wallet-balance", companyId, "email"],
      table: "email_credits",
    },
    {
      key: "ai_agents",
      label: "Agenti AI",
      icon: Bot,
      kind: "eur",
      queryKey: ["company-wallet-balance", companyId, "ai_agents"],
      table: "ai_credits",
    },
    {
      key: "whatsapp",
      label: "WhatsApp",
      icon: MessageSquare,
      kind: "eur",
      queryKey: ["company-wallet-balance", companyId, "whatsapp"],
      table: "whatsapp_credits",
    },
    {
      key: "render",
      label: "Render AI",
      icon: Palette,
      kind: "integer",
      queryKey: ["company-wallet-balance", companyId, "render"],
      table: "render_credits",
    },
    {
      key: "sms",
      label: "SMS",
      icon: MessageSquare,
      kind: "eur",
      queryKey: ["company-wallet-balance", companyId, "sms"],
      table: "sms_wallet",
    },
  ];

  // Una query per wallet (staleTime breve — saldi devono aggiornarsi dopo adjust)
  const email = useQuery({
    queryKey: wallets[0].queryKey,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("email_credits")
        .select("balance_eur")
        .eq("company_id", companyId)
        .maybeSingle();
      if (error) throw error;
      return (data as { balance_eur: number } | null)?.balance_eur ?? 0;
    },
    staleTime: 30 * 1000,
  });

  const ai = useQuery({
    queryKey: wallets[1].queryKey,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("ai_credits")
        .select("balance_eur")
        .eq("company_id", companyId)
        .maybeSingle();
      if (error) throw error;
      return (data as { balance_eur: number } | null)?.balance_eur ?? 0;
    },
    staleTime: 30 * 1000,
  });

  const wa = useQuery({
    queryKey: wallets[2].queryKey,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("whatsapp_credits")
        .select("balance_eur")
        .eq("company_id", companyId)
        .maybeSingle();
      if (error) throw error;
      return (data as { balance_eur: number } | null)?.balance_eur ?? 0;
    },
    staleTime: 30 * 1000,
  });

  const render = useQuery({
    queryKey: wallets[3].queryKey,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("render_credits")
        .select("balance")
        .eq("company_id", companyId)
        .maybeSingle();
      if (error) throw error;
      return (data as { balance: number } | null)?.balance ?? 0;
    },
    staleTime: 30 * 1000,
  });

  const sms = useQuery({
    queryKey: wallets[4].queryKey,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("sms_wallet" as never)
        .select("crediti")
        .eq("company_id", companyId)
        .maybeSingle();
      if (error) throw error;
      return Number((data as { crediti?: number } | null)?.crediti ?? 0);
    },
    staleTime: 30_000,
  });
  const balanceByKey: Record<WalletKey, number> = {
    email: email.data ?? 0,
    ai_agents: ai.data ?? 0,
    whatsapp: wa.data ?? 0,
    render: render.data ?? 0,
    sms: sms.data ?? 0,
  };

  // Warning aggregato: anche un solo wallet negativo è un problema
  const negativeWallets = useMemo(
    () =>
      (Object.entries(balanceByKey) as Array<[WalletKey, number]>).filter(
        ([, balance]) => balance < 0,
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [email.data, ai.data, wa.data, render.data, sms.data],
  );
  const lowWallets = useMemo(
    () =>
      (Object.entries(balanceByKey) as Array<[WalletKey, number]>).filter(
        ([key, balance]) => {
          // Soglia "low": < 5 € per EUR wallets, < 10 crediti per render
          if (balance < 0) return false; // negativi gestiti a parte
          if (key === "render") return balance > 0 && balance < 10;
          return balance > 0 && balance < 5;
        },
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [email.data, ai.data, wa.data, render.data, sms.data],
  );

  // Porta allo storico qui sotto e dice con quale filtro guardarlo.
  const scrollToHistory = (walletKey: WalletKey) => {
    const target = document.getElementById("storico-crediti");
    if (!target) return;
    target.scrollIntoView({ behavior: "smooth", block: "start" });
    toast.info(
      walletKey === "ai_agents" ? "Filtra per AI Agents nello storico qui sotto" : `Filtra per ${walletKey} nello storico qui sotto`,
      { duration: 2500 },
    );
  };

  // Mutazione adjust: usa admin-adjust-credits per TUTTI i wallet.
  // - EUR (email/ai_agents/whatsapp) → registra in admin_credit_adjustments
  // - render                          → RPC adjust_render_credits_atomic (FOR UPDATE + ledger audit)
  // FIX P2.1 + P2.2 + P3.3: rimosso il pattern client-side read-modify-write
  // per render (non atomico, nessun audit ledger).
  const adjust = useMutation({
    mutationFn: async () => {
      const amount = parseFloat(adjustAmount);
      if (!amount || amount <= 0) throw new Error("Importo non valido");
      if (!adjustReason.trim()) throw new Error("Motivazione obbligatoria");
      const wallet = adjustDialog.wallet as WalletKey;
      if (adjustDialog.direction === "deduct" && amount > balanceByKey[wallet])
        throw new Error("L’importo supera il saldo disponibile.");
      const signedAmount =
        adjustDialog.direction === "deduct" ? -amount : amount;

      if (wallet === "render") {
        // Render è intero: passa dall'edge function con service role.
        // L'edge function prova la RPC atomica e, se Supabase non l'ha ancora
        // in schema cache, usa il fallback diretto server-side.
        if (!Number.isInteger(amount)) {
          throw new Error("Per render i crediti devono essere interi");
        }
        const { data, error } = await supabase.functions.invoke(
          "admin-adjust-credits",
          {
            body: {
              company_id: companyId,
              service: "render",
              amount: signedAmount,
              reason: adjustReason.trim(),
            },
          },
        );

        if (error || (data as { error?: string } | null)?.error) {
          const message = error
            ? await getFunctionErrorMessage(error)
            : (data as { error?: string } | null)?.error ||
              "Ricarica render non disponibile";
          throw new Error(
            `${message}. Verifica lo storico prima di riprovare.`,
          );
        }

        const payload = data as {
          error?: string;
          balance_before?: number;
          balance_after?: number;
          delta_applied?: number;
          ledger_id?: string | null;
        };
        if (payload?.error) throw new Error(payload.error);
        return {
          balance_before: payload?.balance_before ?? 0,
          balance_after: payload?.balance_after ?? 0,
          wallet: "render" as const,
        };
      }

      // Wallet EUR → edge function (legacy param `amount_eur`)
      const { data, error } = await supabase.functions.invoke(
        "admin-adjust-credits",
        {
          body: {
            company_id: companyId,
            service: wallet,
            amount_eur: signedAmount,
            reason: adjustReason.trim(),
          },
        },
      );
      if (error) throw new Error(await getFunctionErrorMessage(error));
      if ((data as { error?: string })?.error)
        throw new Error((data as { error?: string }).error!);
      return {
        ...(data as { balance_before: number; balance_after: number }),
        wallet,
      };
    },
    onSuccess: (result) => {
      const wallet = result.wallet as WalletKey;
      const w = wallets.find((x) => x.key === wallet)!;
      const fmt = (v: number) =>
        w.kind === "integer" ? String(v) : formatCurrency(v);
      toast.success(
        `Crediti ${w.label} aggiornati: ${fmt(result.balance_before)} → ${fmt(result.balance_after)}`,
      );
      setAdjustDialog({ open: false, wallet: "", direction: "add" });
      setAdjustAmount("");
      setAdjustReason("");
      for (const key of [
        queryKeys.admin.emailCredits(companyId),
        queryKeys.admin.aiCreditsAdmin(companyId),
        queryKeys.admin.waCredits(companyId),
        ["admin-render-credits", companyId],
        ["company-email-quota", companyId],
        ["company-overview-credits", companyId],
      ])
        void queryClient.invalidateQueries({ queryKey: key });
      // Invalida tutte le query dei wallet
      wallets.forEach((x) =>
        queryClient.invalidateQueries({ queryKey: x.queryKey }),
      );
      void queryClient.invalidateQueries({ queryKey: ["admin-credit-transactions-kpi", companyId] });
      // Invalida anche lo storico transazioni (se la view viene letta in parallelo)
      queryClient.invalidateQueries({
        queryKey: ["admin-credit-transactions-unified", companyId],
      });
      queryClient.invalidateQueries({
        queryKey: queryKeys.admin.creditAdjustments(companyId),
      });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const currentWallet = wallets.find((w) => w.key === adjustDialog.wallet);

  const walletQueries = [email, ai, wa, render, sms];
  if (walletQueries.some((query) => query.isLoading)) return <SchedaInAttesa />;
  if (walletQueries.some((query) => query.isError))
    return (
      <AvvisoScheda tono="errore" azione={<Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={() => walletQueries.forEach((query) => void query.refetch())}>Riprova</Button>}>
        Impossibile caricare tutti i saldi. Le rettifiche sono temporaneamente disabilitate.
      </AvvisoScheda>
    );

  const apri = (wallet: WalletKey, direction: "add" | "deduct") => {
    setAdjustDialog({ open: true, wallet, direction });
    setAdjustAmount("");
    setAdjustReason("");
  };
  const nomi = (elenco: [WalletKey, number][]) => elenco.map(([k]) => wallets.find((w) => w.key === k)?.label ?? k).join(", ");

  return (
    <>
      {/* Con il saldo sotto zero l'azienda non può usare il servizio. */}
      {negativeWallets.length > 0 && (
        <AvvisoScheda tono="errore">
          <strong>Saldo negativo</strong> su: {nomi(negativeWallets)}. L'azienda non può usare questi servizi finché non si aggiusta il saldo.
          Probabile bug di doppio addebito da indagare.
        </AvvisoScheda>
      )}
      {negativeWallets.length === 0 && lowWallets.length > 0 && (
        <AvvisoScheda tono="attenzione">Saldo basso su: <strong>{nomi(lowWallets)}</strong>. Considera una ricarica preventiva.</AvvisoScheda>
      )}
      <Riquadro titolo="Gestione Crediti" nota="Render in crediti, gli altri in euro. Ogni rettifica richiede un motivo ed è registrata nello storico.">
        <div className="grid sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
          {wallets.map(({ key, label, icon: Icon, kind }) => {
            const balance = balanceByKey[key];
            const basso = balance > 0 && balance < (kind === "integer" ? 10 : 5);
            return (
              <div key={key} className="flex flex-wrap items-center gap-x-2 gap-y-1.5 border-b border-r px-3 py-2">
                <Icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="text-sm text-muted-foreground">{label}</span>
                <span className={cn("ml-auto font-semibold tabular-nums text-[color:var(--blu)] dark:text-white", balance < 0 && "text-destructive dark:text-destructive", basso && "text-orange-700 dark:text-orange-300", balance === 0 && "text-muted-foreground dark:text-muted-foreground")}>
                  {kind === "integer" ? `${balance} crediti` : formatCurrency(balance)}
                </span>
                <div className="flex w-full items-center gap-1">
                  <Button size="sm" variant="outline" className={cn(BOTTONE_SECONDARIO, "flex-1")} onClick={() => apri(key, "add")}><Plus />Aggiungi</Button>
                  <Button size="sm" variant="outline" className={cn(BOTTONE_SECONDARIO, "flex-1")} disabled={balance <= 0} title={balance <= 0 ? "Saldo già a zero" : "Storna crediti"} onClick={() => apri(key, "deduct")}><Minus />Deduci</Button>
                  <Button variant="ghost" size="icon" className="h-8 w-8" title={`Vedi storico ${label}`} aria-label={`Vedi storico ${label}`} onClick={() => scrollToHistory(key)}><History className="h-3.5 w-3.5" /></Button>
                </div>
              </div>
            );
          })}
        </div>
      </Riquadro>

      {/* Dialog Adjust — FIX P2.4: blocca chiusura durante mutazione in corso */}
      <Dialog
        open={adjustDialog.open}
        onOpenChange={(open) => {
          if (open) return;
          if (adjust.isPending) return; // evita chiusura accidentale durante l'adjust
          setAdjustDialog({ open: false, wallet: "", direction: "add" });
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {adjustDialog.direction === "add" ? "Aggiungi" : "Deduci"} crediti
              — {currentWallet?.label ?? adjustDialog.wallet}
            </DialogTitle>
            <DialogDescription>
              {currentWallet?.kind === "integer"
                ? "Inserisci il numero di crediti (intero) e una motivazione."
                : "Inserisci l'importo in EUR e una motivazione. Il movimento sarà loggato."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>
                {currentWallet?.kind === "integer" ? "Crediti" : "Importo (€)"}
              </Label>
              <Input
                type="number"
                min={currentWallet?.kind === "integer" ? "1" : "0.01"}
                step={currentWallet?.kind === "integer" ? "1" : "0.01"}
                value={adjustAmount}
                onChange={(e) => setAdjustAmount(e.target.value)}
                placeholder={currentWallet?.kind === "integer" ? "10" : "25,00"}
              />
              {/* Quick presets per importi tipici, separati per kind */}
              <div className="flex gap-1.5 flex-wrap">
                {currentWallet?.kind === "integer"
                  ? [10, 25, 50, 100, 500].map((preset) => (
                      <Button
                        key={preset}
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs px-2"
                        onClick={() => setAdjustAmount(String(preset))}
                      >
                        {preset}
                      </Button>
                    ))
                  : [10, 25, 50, 100, 500].map((preset) => (
                      <Button
                        key={preset}
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs px-2"
                        onClick={() => setAdjustAmount(String(preset))}
                      >
                        €{preset}
                      </Button>
                    ))}
              </div>
            </div>
            <div className="space-y-2">
              <Label>Motivazione (obbligatoria)</Label>
              <Input
                value={adjustReason}
                onChange={(e) => setAdjustReason(e.target.value)}
                placeholder="Es: bonus lancio Q2, accordo commerciale, correzione errore"
              />
              {/* Reason presets — categorie tipiche di operazione */}
              <div className="flex gap-1.5 flex-wrap">
                {[
                  "Bonus onboarding",
                  "Rimborso disservizio",
                  "Promo commerciale",
                  "Correzione errore",
                  "Test interno",
                ].map((preset) => (
                  <Button
                    key={preset}
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-6 text-[10px] px-2"
                    onClick={() => setAdjustReason(preset)}
                  >
                    {preset}
                  </Button>
                ))}
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() =>
                setAdjustDialog({ open: false, wallet: "", direction: "add" })
              }
              disabled={adjust.isPending}
            >
              Annulla
            </Button>
            <Button
              onClick={() => adjust.mutate()}
              disabled={
                adjust.isPending || !adjustAmount || !adjustReason.trim()
              }
            >
              {adjust.isPending && (
                <Loader2 className="h-4 w-4 animate-spin mr-1" />
              )}
              Conferma
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
