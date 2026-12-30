/**
 * UnifiedAutoTopupCard — Ricarica automatica UNICA per tutti i servizi.
 *
 * Una sola regola ("sotto €X ricarica €Y") applicata a email, AI e WhatsApp:
 * il salvataggio scrive la stessa configurazione su company_auto_topup per
 * tutti i wallet ricaricabili. Il cron auto-topup-trigger controlla ogni
 * wallet e ricarica quello che scende sotto la soglia.
 *
 * 09/10/2026 (revisione impostazioni): SOLO accessibilità e bozza, nessuna regola cambiata (tetti, righe scritte,
 * frasi e stato della carta sono come prima): il titolo è un titolo di secondo livello e non contiene più badge e
 * interruttore; l'interruttore ha un nome; soglia e importo sono collegati alle loro etichette e i valori pronti
 * dicono cosa sono e se sono scelti; le modifiche non salvate non si perdono uscendo (useSettingsDraftGuard); un
 * errore dice il motivo invece di «Errore: » più il testo del database.
 */

import { useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { restrictedColumns } from "@/integrations/supabase/columnAccess";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useStartCardSetup } from "@/hooks/useBilling";
import { useSettingsDraftGuard } from "@/hooks/useSettingsDraftGuard";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Loader2, Zap, AlertCircle, CreditCard, CheckCircle2, Clock } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { formatEur } from "@/modules/ai-agents/lib/creditCalculator";
import { MessaggioPerUtente, motivoDelRifiuto } from "@/lib/impostazioni/erroriPerUtente";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

/** Wallet coperti dalla regola unica (render usa pacchetti, escluso). */
// Dal 07/09/2026 il credito e' UNO SOLO (company_credit_pool): basta una riga
// di ricarica per azienda. Prima erano tre — una per borsellino — e con i saldi
// a zero partivano tutte insieme: tre addebiti da 25 EUR nello stesso minuto.
// La riga si chiama ancora "email" perche' e' quella che l'automatismo legge.
const RIGA_UNICA = "email";

const THRESHOLD_PRESETS = [5, 10, 20];
const AMOUNT_PRESETS = [10, 25, 50, 100];

interface TopupRow {
  wallet_type: string;
  enabled: boolean;
  threshold_eur: number;
  topup_amount_eur: number;
  stripe_payment_method_id?: string | null;
  has_payment_method?: boolean;
  last_topup_at: string | null;
}

interface Props {
  /** Apre il dialog di ricarica manuale (per salvare la carta su Stripe). */
  onRecharge?: () => void;
}

export function UnifiedAutoTopupCard({ onRecharge }: Props) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const queryClient = useQueryClient();

  const { data: rows, isLoading, isError, refetch } = useQuery({
    queryKey: ["auto-topup-unified", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .from("company_auto_topup" as any)
        .select(restrictedColumns
          ? "wallet_type, enabled, threshold_eur, topup_amount_eur, has_payment_method, last_topup_at"
          : "wallet_type, enabled, threshold_eur, topup_amount_eur, stripe_payment_method_id, last_topup_at")
        .eq("company_id", companyId!)
        .eq("wallet_type", RIGA_UNICA);
      if (error) throw error;
      // `as unknown` di mezzo: con due .eq() il client non riesce a
      // inferire il tipo della riga e restituisce un SelectQueryError.
      return (data ?? []) as unknown as TopupRow[];
    },
  });

  const [enabled, setEnabled] = useState(true);
  const [threshold, setThreshold] = useState("5");
  const [amount, setAmount] = useState("25");
  const [dirty, setDirty] = useState(false);

  // Riga canonica: email (tutte vengono scritte identiche al salvataggio)
  const canonical = rows?.[0] ?? null;
  const hasCard = (rows ?? []).some((r) => r.has_payment_method ?? !!r.stripe_payment_method_id);
  const lastTopup = (rows ?? [])
    .map((r) => r.last_topup_at)
    .filter(Boolean)
    .sort()
    .pop() ?? null;

  useEffect(() => {
    if (canonical) {
      setEnabled(canonical.enabled);
      setThreshold(String(canonical.threshold_eur));
      setAmount(String(canonical.topup_amount_eur));
      setDirty(false);
    } else if (rows) {
      // Nessuna regola salvata vuol dire spenta: l'interruttore non può dire il contrario.
      setEnabled(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, canonical?.enabled, canonical?.threshold_eur, canonical?.topup_amount_eur]);

  const thr = Number(threshold) || 0;
  const amt = Number(amount) || 0;
  // Un campo vuoto diventava in silenzio 5 o 25 €: su una carta non si indovina.
  const valoriGiusti = !enabled || (thr >= 1 && amt >= 5 && amt <= 1000);
  const { mutate: aggiungiCarta, isPending: aggiuntaInCorso } = useStartCardSetup();

  const save = useMutation({
    mutationFn: async () => {
      if (!companyId) throw new Error(t("Azienda non disponibile"));
      if (enabled && !hasCard) {
        throw new MessaggioPerUtente(t("Aggiungi prima una carta (con una ricarica o l'abbonamento): senza carta l'auto-ricarica non può partire."));
      }
      const base = {
        company_id: companyId,
        enabled,
        threshold_eur: thr,
        topup_amount_eur: amt,
      };
      const { error } = await supabase
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .from("company_auto_topup" as any)
        .upsert(
          // Una riga sola: ricrearne tre farebbe tornare il triplo addebito.
          [{ ...base, wallet_type: RIGA_UNICA }],
          { onConflict: "company_id,wallet_type" },
        );
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("Ricarica automatica salvata"));
      setDirty(false);
      queryClient.invalidateQueries({ queryKey: ["auto-topup-unified", companyId] });
    },
    onError: (e: Error) => toast.error(t("Ricarica automatica non salvata"), { description: motivoDelRifiuto(e, t("Riprova tra poco.")) }),
  });

  // Soglia e importo scritti e non salvati non si perdono uscendo dalla pagina senza accorgersene.
  useSettingsDraftGuard(dirty || save.isPending);

  if (isError) {
    return (
      <Card>
        <CardContent role="alert" className="flex flex-wrap items-center justify-between gap-2 p-4 text-sm">
          {t("Non riusciamo a leggere la ricarica automatica.")}
          <Button size="sm" variant="outline" onClick={() => void refetch()}>{t("Riprova")}</Button>
        </CardContent>
      </Card>
    );
  }

  const onField = (setter: (v: string) => void) => (v: string) => {
    setter(v);
    setDirty(true);
  };

  return (
    <Card>
      <CardHeader className="pb-2">
        {/* Badge e interruttore stanno accanto al titolo, non dentro: un titolo non deve contenere comandi. */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-semibold leading-none tracking-tight">
            <Zap className={cn("h-4 w-4", enabled && hasCard ? "text-emerald-600" : "text-muted-foreground")} aria-hidden="true" />
            {t("Ricarica automatica")}
          </h2>
          <div className="flex items-center gap-2">
            {/* Accesa ma senza carta non può partire: «Attiva» faceva credere di essere coperti. */}
            <Badge variant={canonical?.enabled && hasCard ? "default" : "outline"} className={canonical?.enabled && !hasCard ? "border-amber-400 bg-amber-50 text-amber-800" : undefined}>
              {!canonical?.enabled ? t("Disattivata") : hasCard ? t("Attiva") : t("Manca la carta")}
            </Badge>
            <Switch
              aria-label={t("Ricarica automatica")}
              checked={enabled}
              onCheckedChange={(v) => { setEnabled(v); setDirty(true); }}
              disabled={isLoading}
            />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          {t("Una sola regola per il credito di email, AI e WhatsApp.")}
        </p>
      </CardHeader>

      <CardContent className="space-y-3">
        {enabled && (
          <>
            <p className="text-sm">
              {hasCard
                ? t("Quando il saldo scende sotto {soglia}, ricarichiamo {importo} dalla carta salvata.", { soglia: formatEur(thr), importo: formatEur(amt) })
                : t("Quando ci sarà una carta: sotto {soglia} ricarichiamo {importo}.", { soglia: formatEur(thr), importo: formatEur(amt) })}
            </p>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {/* Soglia */}
              <div>
                <Label htmlFor="auto-topup-soglia" className="text-xs">{t("Ricarica quando il saldo è sotto (€)")}</Label>
                <div className="mt-1 flex items-center gap-2">
                  <Input
                    id="auto-topup-soglia"
                    type="number"
                    inputMode="decimal"
                    min="1"
                    step="1"
                    className="w-24"
                    value={threshold}
                    onChange={(e) => onField(setThreshold)(e.target.value)}
                  />
                  <div className="flex gap-1">
                    {THRESHOLD_PRESETS.map((p) => (
                      <button
                        key={p}
                        type="button"
                        aria-label={t("€{p} di soglia", { p: String(p ?? "") })}
                        aria-pressed={thr === p}
                        onClick={() => onField(setThreshold)(String(p))}
                        className={cn(
                          "rounded-md border px-2 py-1 text-xs transition-colors",
                          thr === p
                            ? "border-primary bg-primary/10 text-primary"
                            : "border-input text-muted-foreground hover:bg-muted",
                        )}
                      >
                        {p} €
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Importo */}
              <div>
                <Label htmlFor="auto-topup-importo" className="text-xs">{t("Importo da ricaricare (€)")}</Label>
                <div className="mt-1 flex items-center gap-2">
                  <Input
                    id="auto-topup-importo"
                    type="number"
                    inputMode="decimal"
                    min="5"
                    step="5"
                    className="w-24"
                    value={amount}
                    onChange={(e) => onField(setAmount)(e.target.value)}
                  />
                  <div className="flex gap-1">
                    {AMOUNT_PRESETS.map((p) => (
                      <button
                        key={p}
                        type="button"
                        aria-label={t("€{p} da ricaricare", { p: String(p ?? "") })}
                        aria-pressed={amt === p}
                        onClick={() => onField(setAmount)(String(p))}
                        className={cn(
                          "rounded-md border px-2 py-1 text-xs transition-colors",
                          amt === p
                            ? "border-primary bg-primary/10 text-primary"
                            : "border-input text-muted-foreground hover:bg-muted",
                        )}
                      >
                        {p} €
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Stato carta */}
            {hasCard ? (
              <div className="flex items-center gap-2 rounded-md bg-emerald-50 p-2 text-xs text-emerald-800">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span>{t("Carta collegata — le ricariche partono in automatico.")}</span>
                {lastTopup && (
                  <span className="ml-auto flex items-center gap-1 text-emerald-700">
                    <Clock className="h-3 w-3" />
                    {t("Ultima: {data}", { data: new Intl.DateTimeFormat(intlCampo(), { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(lastTopup)) })}
                  </span>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <p className="min-w-0 basis-full sm:flex-1 sm:basis-0">
                  <AlertCircle className="mr-1.5 inline h-4 w-4 text-amber-600" />
                  {t("Senza una carta salvata non parte. Puoi aggiungerla senza pagare, oppure con la prima ricarica.")}
                </p>
                <Button size="sm" variant="outline" className="gap-1.5" onClick={() => aggiungiCarta()} disabled={aggiuntaInCorso}>
                  {aggiuntaInCorso ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CreditCard className="h-3.5 w-3.5" />} {t("Aggiungi carta")}
                </Button>
                {onRecharge && <Button size="sm" variant="ghost" onClick={onRecharge}>{t("Ricarica e salva carta")}</Button>}
              </div>
            )}
          </>
        )}

        {!enabled && (
          <p className="text-sm text-muted-foreground">
            {t("Spenta: quando il saldo arriva a zero, email e WhatsApp a consumo si fermano.")}
          </p>
        )}

        {!valoriGiusti && <p role="alert" className="text-xs text-destructive">{t("La soglia parte da 1 €; la ricarica va da 5 a 1.000 €.")}</p>}
        {dirty && (
          <Button onClick={() => save.mutate()} disabled={save.isPending || !valoriGiusti} size="sm">
            {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {t("Salva per tutti i servizi")}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
