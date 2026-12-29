import { NuovoInTestata } from "@/components/orders/TestataScheda";
import {InboundAutomationWebhooks} from '@/components/settings/InboundAutomationWebhooks';
import { useEffect, useState } from "react";
import { useSettingsDraftGuard } from "@/hooks/useSettingsDraftGuard";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useToast } from "@/hooks/use-toast";
import {
  useWebhooks,
  useCreateWebhook,
  useUpdateWebhook,
  useDeleteWebhook,
  useWebhookDeliveries,
  useRetryDelivery,
  useRetryFailedDeliveries,
} from "@/hooks/useWebhooks";
import type { Webhook } from "@/types/webhooks";
import { ETICHETTE_EVENTI_WEBHOOK, WEBHOOK_EVENTS } from "@/types/webhooks";
import { esempioAvviso } from "@/lib/webhookEsempi";
import { controllaIndirizzoWebhook } from "@/lib/webhookIndirizzo";
import { motivoEdge } from "@/lib/edgeFunctionError";
import { supabase } from "@/integrations/supabase/client";
import { formatRelativeTime } from "@/lib/formatters";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription,
} from "@/components/ui/sheet";
import {
  Plus, Globe, Pencil, Trash2, Activity, CheckCircle2,
  XCircle, Clock, RotateCcw, RefreshCw, Zap, Loader2,
  AlertTriangle, Webhook as WebhookIcon, ShieldCheck, Copy,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { userErrorMessage } from "@/lib/userErrorMessage";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { azioneNegata } from "@/lib/authorization/consultazioniAccess";

/** Quanti tentativi falliti di fila bastano per avvisare nella scheda. */
const SOGLIA_AVVISO_ERRORI = 5;

/** Copia e dice com'è andata: senza permesso agli appunti il browser rifiuta in silenzio. */
function useCopia() {
  const t = useT();
  const { toast } = useToast();
  return async (testo: string) => {
    try {
      await navigator.clipboard.writeText(testo);
      toast({ title: t("Copiato") });
    } catch {
      toast({ title: t("Non sono riuscito a copiare. Seleziona il testo e copialo a mano."), variant: "destructive" });
    }
  };
}

function sanitizeLogBody(body: string): string {
  return body
    .replace(/(authorization|api[_-]?key|token|secret|password)("?\s*[:=]\s*"?)[^",\s}]+/gi, "$1$2[redacted]")
    .slice(0, 1200);
}

interface EsitoProva { status: string; http_status: number | null; dettaglio?: string; duration_ms?: number; firmata?: boolean }

// ===== WebhookFormDialog =====
function WebhookFormDialog({
  open,
  onOpenChange,
  webhook,
  companyId,
  canManage,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  webhook: Webhook | null;
  companyId: string;
  canManage: boolean;
}) {
  const t = useT();
  const { toast } = useToast();
  const createMutation = useCreateWebhook(companyId);
  const updateMutation = useUpdateWebhook(companyId);

  const [name, setName] = useState(webhook?.name || "");
  const [url, setUrl] = useState(webhook?.url || "");
  const [secret, setSecret] = useState("");
  const [selectedEvents, setSelectedEvents] = useState<string[]>(webhook?.events || []);
  const [testResult, setTestResult] = useState<EsitoProva | null>(null);
  const copia = useCopia();
  const [testing, setTesting] = useState(false);

  const busy = testing || createMutation.isPending || updateMutation.isPending;
  const dirty = name !== (webhook?.name || "") || url !== (webhook?.url || "") || !!secret ||
    JSON.stringify([...selectedEvents].sort()) !== JSON.stringify([...(webhook?.events || [])].sort());
  const confermaUscita = useSettingsDraftGuard(dirty || busy);

  const allEvents = Object.values(WEBHOOK_EVENTS).flat() as string[];
  const allSelected = allEvents.every((e) => selectedEvents.includes(e));

  const toggleEvent = (event: string) => {
    setSelectedEvents((prev) =>
      prev.includes(event) ? prev.filter((e) => e !== event) : [...prev, event]
    );
  };

  const toggleGroup = (events: readonly string[], enabled: boolean) => {
    setSelectedEvents((prev) => {
      const filtered = prev.filter((e) => !(events as readonly string[]).includes(e));
      return enabled ? [...filtered, ...events] : filtered;
    });
  };

  const generateSecret = () => {
    const arr = new Uint8Array(32);
    crypto.getRandomValues(arr);
    setSecret(Array.from(arr).map((b) => b.toString(16).padStart(2, "0")).join(""));
  };

  const handleTest = async () => {
    if (busy) return;
    if (!canManage) {
      toast({ title: t("Non puoi farlo"), description: t("Per mandare una prova serve il permesso «Integrazioni & Canali» in modifica."), variant: "destructive" });
      return;
    }
    const validatedUrl = controllaIndirizzoWebhook(url);
    if (validatedUrl.ok === false) {
      toast({ title: t("Indirizzo non valido"), description: t(validatedUrl.message), variant: "destructive" });
      return;
    }
    setTesting(true);
    setTestResult(null);
    // Se indirizzo o chiave sono cambiati si prova la bozza, non il webhook salvato: il server, per un webhook
    // già salvato, usa apposta solo il suo indirizzo. Senza riscrivere la chiave la prova parte senza firma.
    const salvato = webhook && validatedUrl.url === webhook.url && !secret.trim() ? webhook : null;
    try {
      const { data, error } = await supabase.functions.invoke("send-webhook", {
        body: {
          webhook_id: salvato?.id ?? null,
          company_id: companyId,
          event_type: "test.ping",
          is_test: true,
          test_url: salvato ? undefined : validatedUrl.url,
          test_secret: salvato ? undefined : secret.trim() || undefined,
        },
      });
      if (error) throw new Error(await motivoEdge(error, t("Invio non riuscito")));
      setTestResult({
        status: data?.status, http_status: data?.http_status ?? null, duration_ms: data?.duration_ms,
        // Di un webhook salvato il browser non sa se la chiave c'è: non lo si dice.
        firmata: salvato ? undefined : !!secret.trim(),
      });
    } catch (e) {
      setTestResult({ status: "failed", http_status: null, dettaglio: e instanceof Error ? e.message : t("Invio non riuscito") });
    }
    setTesting(false);
  };

  const handleSave = async () => {
    if (busy) return;
    if (!canManage) {
      toast({ title: t("Non puoi farlo"), description: t("Per salvare un webhook serve il permesso «Integrazioni & Canali» in modifica."), variant: "destructive" });
      return;
    }
    const trimmedName = name.trim();
    const normalizedEvents = Array.from(new Set(selectedEvents)).filter((event) => allEvents.includes(event));
    if (!trimmedName || !url || normalizedEvents.length === 0) {
      toast({ title: t("Manca qualcosa"), description: t("Scrivi il nome e l'indirizzo e scegli almeno un evento."), variant: "destructive" });
      return;
    }
    if (trimmedName.length < 3 || trimmedName.length > 100) {
      toast({ title: t("Nome non valido"), description: t("Il nome deve avere da 3 a 100 caratteri."), variant: "destructive" });
      return;
    }
    const validatedUrl = controllaIndirizzoWebhook(url);
    if (validatedUrl.ok === false) {
      toast({ title: t("Indirizzo non valido"), description: t(validatedUrl.message), variant: "destructive" });
      return;
    }

    try {
      // Attesa massima e IP consentiti non si scrivono più da qui (non sono comandi di questa pagina). Le colonne restano com'erano.
      const basePayload = {
        name: trimmedName,
        url: validatedUrl.url,
        events: normalizedEvents,
      };

      if (webhook) {
        await updateMutation.mutateAsync({
          id: webhook.id,
          ...basePayload,
          ...(secret.trim() ? { secret: secret.trim() } : {}),
        });
      } else {
        await createMutation.mutateAsync({ ...basePayload, secret: secret.trim() || null });
      }
      toast({ title: webhook ? t("Webhook aggiornato") : t("Webhook creato") });
      onOpenChange(false);
    } catch (e) {
      toast({
        title: t("Non sono riuscito a salvare"),
        description: userErrorMessage(e, t("Non sono riuscito a salvare il webhook. Riprova.")),
        variant: "destructive",
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (next || (!busy && confermaUscita())) onOpenChange(next); }}>
      <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{webhook ? t("Modifica webhook") : t("Nuovo webhook")}</DialogTitle>
          <DialogDescription>
            {t("Scrivi l'indirizzo dell'altro programma che deve ricevere l'avviso e scegli per quali eventi.")}
          </DialogDescription>
        </DialogHeader>

        <fieldset disabled={busy || !canManage} className="min-w-0 space-y-5 py-2">
          {/* Name */}
          <div className="space-y-2">
            <Label htmlFor="webhook-name">{t("Nome *")}</Label>
            <Input id="webhook-name" placeholder={t("Es. Notifica CRM")} value={name} onChange={(e) => setName(e.target.value)} disabled={!canManage} />
          </div>

          {/* URL */}
          <div className="space-y-2">
            <Label htmlFor="webhook-url">{t("Indirizzo a cui mandare l'avviso *")}</Label>
            <div className="flex gap-2">
              <Input id="webhook-url" placeholder="https://…" value={url} onChange={(e) => { setUrl(e.target.value); setTestResult(null); }} className="min-w-0 flex-1" disabled={!canManage} />
              <Button variant="outline" size="sm" onClick={handleTest} disabled={!url || testing || !canManage}>
                {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
                <span className="ml-1">{t("Prova")}</span>
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">{t("La prova parte subito verso l'indirizzo scritto qui, anche se non hai ancora salvato.")}</p>
            {testResult && (
              <div role="status" className={`flex items-start gap-2 text-sm ${testResult.status === "success" ? "text-green-600" : "text-destructive"}`}>
                {testResult.status === "success" ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0" />}
                <div>
                  <p>{testResult.status === "success"
                    ? t("Funziona: l'indirizzo ha risposto {codice} in {ms} ms.", { codice: String(testResult.http_status ?? ""), ms: String(testResult.duration_ms ?? "—") })
                    : testResult.http_status
                      ? t("L'indirizzo ha risposto con un errore ({codice}). Controllalo nell'altro programma.", { codice: String(testResult.http_status) })
                      : testResult.dettaglio ?? t("L'indirizzo non risponde. Controlla che sia scritto bene e raggiungibile da internet.")}</p>
                  {testResult.firmata != null && (
                    <p className="text-xs text-muted-foreground">{testResult.firmata ? t("Prova firmata con la chiave scritta qui sotto.") : t("Prova senza firma.")}</p>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Secret */}
          <div className="space-y-2">
            <Label htmlFor="webhook-secret">{t("Chiave di firma (facoltativa)")}</Label>
            <div className="flex gap-2">
              <Input
                id="webhook-secret"
                placeholder={webhook ? t("Lascia vuoto per tenere la chiave di prima") : t("Chiave di firma")}
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                className="flex-1 font-mono text-sm"
                disabled={!canManage}
              />
              <Button variant="outline" size="sm" onClick={generateSecret} disabled={!canManage}>
                <RefreshCw className="h-4 w-4 mr-1" />{t("Genera")}
              </Button>
              {secret && (
                <Button type="button" variant="outline" size="sm" onClick={() => void copia(secret)}>
                  <Copy className="h-4 w-4 mr-1" />{t("Copia")}
                </Button>
              )}
            </div>
            <p className="text-xs text-muted-foreground">
              {t("Se la imposti, ogni avviso porta una firma (intestazione X-Webhook-Signature) con cui l'altro programma controlla che arriva da noi.")}
              {webhook ? ` ${t("La chiave salvata non si vede più.")}` : ""}
            </p>
            {secret && <p className="text-xs font-medium text-orange-700 dark:text-orange-400">{t("Copiala adesso nell'altro programma: dopo il salvataggio non si vede più.")}</p>}
          </div>

          <Separator />

          {/* Events */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <Label>{t("Eventi *")}</Label>
              <Button variant="ghost" size="sm" onClick={() => toggleGroup(allEvents, !allSelected)} disabled={!canManage}>
                {allSelected ? t("Deseleziona tutti") : t("Seleziona tutti")}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              {t("Appena succede uno di questi fatti, l'avviso parte da solo. Accanto al nome c'è il codice che riceve l'altro programma.")}
            </p>
            {Object.entries(WEBHOOK_EVENTS).map(([group, events]) => {
              const groupSelected = events.filter((e) => selectedEvents.includes(e)).length;
              const allGroupSelected = groupSelected === events.length;
              return (
                <div key={group} className="space-y-2">
                  <div className="flex items-center gap-2">
                    <Checkbox aria-label={t("Tutti gli eventi {group}", { group: t(group) })} checked={allGroupSelected} onCheckedChange={(v) => toggleGroup(events, !!v)} disabled={!canManage} />
                    <span className="font-medium text-sm">{t(group)}</span>
                    <Badge variant="secondary" className="text-xs">{groupSelected}/{events.length}</Badge>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pl-6">
                    {events.map((evt) => (
                      <label key={evt} className="flex min-h-9 cursor-pointer items-start gap-2 py-1">
                        <Checkbox className="mt-0.5" aria-label={t(ETICHETTE_EVENTI_WEBHOOK[evt])} checked={selectedEvents.includes(evt)} onCheckedChange={() => toggleEvent(evt)} disabled={!canManage} />
                        <span className="min-w-0 text-sm">
                          {t(ETICHETTE_EVENTI_WEBHOOK[evt])}
                          <code className="block break-words text-[11px] text-muted-foreground">{evt}</code>
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </fieldset>

        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={() => { if (confermaUscita()) onOpenChange(false); }}>{t("Annulla")}</Button>
          <Button onClick={handleSave} disabled={!canManage || busy || !name.trim() || !url.trim() || selectedEvents.length === 0}>
            {(createMutation.isPending || updateMutation.isPending) && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            {webhook ? t("Salva modifiche") : t("Crea webhook")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ===== Avviso nella scheda =====
/** Usa il contatore che il server tiene già sul webhook: nessuna lettura in più del registro. */
function AvvisoWebhook({ webhook, onToggle, onLogs, canManage, busy }: {
  webhook: Webhook; onToggle: () => void; onLogs: () => void; canManage: boolean; busy: boolean;
}) {
  const t = useT();
  const errori = webhook.consecutive_failures ?? 0;
  const massimo = webhook.max_consecutive_failures ?? 20;
  const fermato = !webhook.is_active && webhook.paused_reason === "too_many_failures";
  if (!fermato && !(webhook.is_active && errori >= SOGLIA_AVVISO_ERRORI)) return null;
  return (
    <div className="flex items-start gap-2 border-b border-destructive/30 bg-destructive/5 px-4 py-3 text-xs dark:bg-destructive/10">
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
      <div className="min-w-0 flex-1">
        <p className="font-medium text-destructive">
          {fermato
            ? t("Fermato da solo dopo {n} tentativi falliti di fila", { n: errori || massimo })
            : t("L'indirizzo non risponde: {n} tentativi falliti di fila", { n: errori })}
        </p>
        <p className="mt-0.5 text-muted-foreground">
          {fermato
            ? t("Quello che succede mentre è fermo non viene inviato. Controlla l'indirizzo con «Prova», poi riattivalo.")
            : t("Continuiamo a riprovare. A {max} tentativi falliti il webhook si ferma da solo.", { max: massimo })}
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button variant="outline" size="sm" className="h-8 text-xs" onClick={onToggle} disabled={!canManage || busy}>
            {fermato ? t("Riattiva") : t("Metti in pausa")}
          </Button>
          <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={onLogs}>{t("Guarda gli invii")}</Button>
        </div>
      </div>
    </div>
  );
}

// ===== DeliveriesSheet =====
function DeliveriesSheet({
  open,
  onOpenChange,
  webhook,
  canManage,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  webhook: Webhook | null;
  canManage: boolean;
}) {
  const t = useT();
  const { data: deliveries = [], isLoading, isError, isSuccess, refetch } = useWebhookDeliveries(open ? webhook?.id ?? null : null, open);
  const retryMutation = useRetryDelivery(webhook?.id ?? null);
  const retryAll = useRetryFailedDeliveries(webhook?.id ?? null);
  const [soloFalliti, setSoloFalliti] = useState(false);
  const { toast } = useToast();
  const [visibleCount, setVisibleCount] = useState(20);
  const copia = useCopia();

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!open) return;
    const timer = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(timer);
  }, [open]);

  // KPI successi/fallimenti su deliveries caricate
  const stats = (() => {
    const success = deliveries.filter((d) => d.status === "success").length;
    const failed = deliveries.filter((d) => d.status === "failed").length;
    const total = deliveries.length;
    const completed = success + failed;
    const successRate = completed > 0 ? Math.round((success / completed) * 100) : null;
    return { success, failed, total, successRate };
  })();

  const falliti = deliveries.filter((d) => d.status === "failed");
  // Un errore di lettura non equivale a un registro senza falliti.
  if (soloFalliti && isSuccess && falliti.length === 0) setSoloFalliti(false);

  const elenco = soloFalliti && falliti.length > 0 ? falliti : deliveries;
  const visibleDeliveries = elenco.slice(0, visibleCount);
  const hasMore = visibleCount < elenco.length;

  const ripetiFalliti = async () => {
    // Dal più vecchio: l'altro programma riceve i fatti nell'ordine in cui sono successi.
    const { inCoda, totale } = await retryAll.mutateAsync(falliti.map((d) => d.id).reverse());
    if (inCoda === totale) toast({ title: t("Rimessi in coda {n} invii", { n: inCoda }) });
    else if (inCoda > 0) toast({ title: t("Rimessi in coda {n} invii su {tot}. Riprova gli altri tra poco.", { n: inCoda, tot: totale }), variant: "destructive" });
    else toast({ title: t("Non sono riuscito a ripetere l'invio"), description: t("Riprova tra poco."), variant: "destructive" });
  };

  const statusConfig: Record<string, { label: string; className: string; icon: typeof CheckCircle2 }> = {
    success:  { label: t("Consegnato"),  className: "text-green-600 bg-green-100 dark:bg-green-950/30 dark:text-green-400",  icon: CheckCircle2 },
    failed:   { label: t("Fallito"),   className: "text-destructive bg-red-100 dark:bg-red-950/30 dark:text-red-400",  icon: XCircle },
    pending:  { label: t("In attesa"), className: "text-yellow-600 bg-yellow-100 dark:bg-yellow-950/30 dark:text-yellow-400", icon: Clock },
    retrying: { label: t("Nuovo tentativo"), className: "text-blue-600 bg-blue-100 dark:bg-blue-950/30 dark:text-blue-400",    icon: RotateCcw },
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-xl overflow-y-auto">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <Activity className="h-5 w-5" />
            {t("Invii —")} {webhook?.name}
          </SheetTitle>
          <SheetDescription>{t("Gli ultimi 100 invii di questo webhook.")} {t("Teniamo il registro per 90 giorni.")}</SheetDescription>
        </SheetHeader>

        {/* KPI statistiche */}
        {!isLoading && !isError && deliveries.length > 0 && (
          <div className="grid grid-cols-3 gap-2 mt-4 p-3 rounded-lg bg-muted/30 border">
            <div>
              <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{t("Invii")}</p>
              <p className="text-lg font-bold tabular-nums">{stats.total}</p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{t("Consegnati")}</p>
              <p className="text-lg font-bold tabular-nums text-emerald-600">{stats.success}</p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{t("Percentuale riuscita")}</p>
              <p className={cn(
                "text-lg font-bold tabular-nums",
                stats.successRate != null && stats.successRate >= 95 ? "text-emerald-600"
                : stats.successRate != null && stats.successRate >= 80 ? "text-orange-600"
                : "text-destructive"
              )}>
                {stats.successRate != null ? `${stats.successRate}%` : "—"}
              </p>
            </div>
          </div>
        )}

        {!isLoading && !isError && falliti.length > 0 && (
          <div className="mt-3 space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm">
                <Checkbox checked={soloFalliti} onCheckedChange={(v) => setSoloFalliti(!!v)} />
                {t("Mostra solo i falliti ({n})", { n: falliti.length })}
              </label>
              <Button variant="outline" size="sm" onClick={() => void ripetiFalliti()} disabled={!canManage || !webhook?.is_active || retryAll.isPending || retryMutation.isPending}>
                {retryAll.isPending ? <Loader2 className="mr-1 h-3 w-3 animate-spin" /> : <RotateCcw className="mr-1 h-3 w-3" />}
                {t("Ripeti tutti i falliti")}
              </Button>
            </div>
            {!webhook?.is_active && <p className="text-xs text-muted-foreground">{t("Per ripetere gli invii riattiva prima il webhook.")}</p>}
          </div>
        )}

        <div className="mt-4 space-y-3">
          {isError ? <Alert variant="destructive"><AlertDescription>{t("Invii non disponibili.")}<Button size="sm" variant="outline" onClick={() => refetch()}>{t("Riprova invii")}</Button></AlertDescription></Alert> : isLoading ? (
            Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-12 w-full rounded-lg" />)
          ) : deliveries.length === 0 ? (
            <div className="text-center py-12">
              <Activity className="h-10 w-10 mx-auto mb-3 text-muted-foreground/40" />
              <p className="font-medium">{t("Nessun invio ancora")}</p>
              <p className="text-xs text-muted-foreground mt-1">{t("Qui compaiono gli eventi aziendali. L'esito della Prova resta nel modulo di configurazione.")}</p>
            </div>
          ) : (
            visibleDeliveries.map((d) => {
              const cfg = statusConfig[d.status] || statusConfig.failed;
              const Icon = cfg.icon;
              return (
                <div key={d.id} className="border rounded-lg p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge variant="outline" className={cfg.className}>
                        <Icon className="h-3 w-3 mr-1" />{d.status === "retrying" ? (d.lease_until && new Date(d.lease_until).getTime() > now ? t("Invio in corso") : t("Nuovo tentativo programmato")) : cfg.label}
                      </Badge>
                      <span className="text-sm font-medium" title={d.event_type}>{ETICHETTE_EVENTI_WEBHOOK[d.event_type] ? t(ETICHETTE_EVENTI_WEBHOOK[d.event_type]) : d.event_type}</span>
                      {d.http_status && <Badge variant="secondary">HTTP {d.http_status}</Badge>}
                      {d.duration_ms != null && <span className="text-xs text-muted-foreground">{t("{duration_ms}ms", { duration_ms: String(d.duration_ms ?? "") })}</span>}
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-muted-foreground">{formatRelativeTime(d.created_at)}</span>
                      {d.status === "failed" && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={async () => {
                            try {
                              await retryMutation.mutateAsync(d.id);
                              toast({ title: t("Invio rimesso in coda") });
                            } catch (e) {
                              toast({
                                title: t("Non sono riuscito a ripetere l'invio"),
                                description: userErrorMessage(e, t("Riprova tra poco.")),
                                variant: "destructive",
                              });
                            }
                          }}
                          disabled={!canManage || !webhook?.is_active || retryMutation.isPending || retryAll.isPending}
                        >
                          {retryMutation.isPending ? (
                            <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                          ) : (
                            <RotateCcw className="h-3 w-3 mr-1" />
                          )}
                          {t("Riprova")}
                        </Button>
                      )}
                    </div>
                  </div>
                  {d.status === "retrying" && d.next_attempt_at && !(d.lease_until && new Date(d.lease_until).getTime() > now) && (
                    <p className="text-xs text-muted-foreground">
                      {t("Tentativi fatti: {n}. Il prossimo alle {ora}.", { n: d.attempt_count, ora: new Date(d.next_attempt_at).toLocaleTimeString(intlCampo(), { hour: "2-digit", minute: "2-digit" }) })}
                    </p>
                  )}
                  {d.response_body && d.status !== "success" && (
                    <pre className="text-xs bg-muted rounded p-2 overflow-auto max-h-24 whitespace-pre-wrap break-all">
                      {sanitizeLogBody(d.response_body)}
                      {d.response_body.length > 1200 ? "\n...[troncato]" : ""}
                    </pre>
                  )}
                  {d.payload && (
                    <details className="text-xs">
                      <summary className="cursor-pointer text-muted-foreground hover:text-foreground">{t("Dati inviati")}</summary>
                      <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-2">{JSON.stringify(d.payload, null, 2)}</pre>
                      <Button variant="ghost" size="sm" className="mt-1 h-8 text-xs" onClick={() => void copia(JSON.stringify(d.payload, null, 2))}>
                        <Copy className="mr-1 h-3 w-3" />{t("Copia")}
                      </Button>
                    </details>
                  )}
                </div>
              );
            })
          )}

          {hasMore && (
            <div className="flex justify-center pt-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setVisibleCount((n) => n + 20)}
              >{t("Carica altri {valore}", { valore: Math.min(20, elenco.length - visibleCount) })}</Button>
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

// ===== Per chi programma l'altro servizio =====
const ESEMPIO_FIRMA = `const attesa = "sha256=" + crypto
  .createHmac("sha256", CHIAVE)
  .update(req.headers["x-webhook-timestamp"] + "." + corpoRicevuto)
  .digest("hex");
const valida = attesa === req.headers["x-webhook-signature-v2"];`;

function GuidaRicezione() {
  const t = useT();
  const copia = useCopia();
  const [evento, setEvento] = useState("contact.created");
  return (
    <details className="rounded-xl border bg-card px-4 py-3 text-sm">
      <summary className="cursor-pointer font-medium">{t("Per chi programma l'altro servizio")}</summary>
      <div className="mt-3 space-y-4">
        <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
          <li>{t("L'avviso è una richiesta POST con dati JSON. Rispondi con un codice 2xx entro 15 secondi.")}</li>
          <li>{t("Se non rispondi, riproviamo dopo 5, 15 e 60 minuti.")}</li>
          <li>{t("Se l'indirizzo continua a non rispondere il webhook si ferma, e chi gestisce le integrazioni riceve una notifica.")}</li>
          <li>{t("Lo stesso avviso può arrivare due volte: usa il campo «id» per scartare i doppioni.")}</li>
        </ul>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="webhook-esempio">{t("Esempio per l'evento")}</Label>
          <select id="webhook-esempio" value={evento} onChange={(e) => setEvento(e.target.value)} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm sm:max-w-sm">
            {Object.entries(WEBHOOK_EVENTS).map(([gruppo, eventi]) => (
              <optgroup key={gruppo} label={t(gruppo)}>
                {eventi.map((e) => <option key={e} value={e}>{t(ETICHETTE_EVENTI_WEBHOOK[e])}</option>)}
              </optgroup>
            ))}
          </select>
        </div>
        {([[t("Cosa ricevi"), esempioAvviso(evento)], [t("Controllo della firma (Node.js)"), ESEMPIO_FIRMA]] as const).map(([titolo, codice]) => (
          <div key={titolo}>
            <div className="flex items-center justify-between gap-2">
              <p className="font-medium">{titolo}</p>
              <Button variant="ghost" size="sm" className="h-8 text-xs" onClick={() => void copia(codice)}><Copy className="mr-1 h-3 w-3" />{t("Copia")}</Button>
            </div>
            <pre dir="ltr" className="overflow-x-auto rounded bg-muted p-3 text-xs">{codice}</pre>
          </div>
        ))}
      </div>
    </details>
  );
}

// ===== SettingsWebhooks (main page) =====
export default function SettingsWebhooks() {
  const t = useT();
  const { effectiveCompany, role } = useAuth();
  const companyId = effectiveCompany?.id;
  const { toast } = useToast();
  const permissions = usePermissions();
  // 13/7/2026: vale anche il permesso "Integrazioni & Canali" (Modifica), non solo il ruolo admin
  const canManageWebhooks = role === "company_admin" || role === "super_admin" || (permissions.canEditSettingsIntegrations && !azioneNegata(permissions, "can_view_settings_integrations.3"));

  const [formOpen, setFormOpen] = useState(false);
  const [editingWebhook, setEditingWebhook] = useState<Webhook | null>(null);
  const [logsWebhook, setLogsWebhook] = useState<Webhook | null>(null);
  const [logsOpen, setLogsOpen] = useState(false);

  const { data: webhooks = [], isLoading, isError, refetch } = useWebhooks(companyId ?? "");
  const deleteMutation = useDeleteWebhook(companyId ?? "");
  const updateMutation = useUpdateWebhook(companyId ?? "");

  if (!companyId) return null;

  const openEdit = (w: Webhook) => { setEditingWebhook(w); setFormOpen(true); };
  const openCreate = () => { setEditingWebhook(null); setFormOpen(true); };
  const openLogs = (w: Webhook) => { setLogsWebhook(w); setLogsOpen(true); };

  const handleDelete = async (id: string) => {
    if (!canManageWebhooks) {
      toast({ title: t("Non puoi farlo"), description: t("Per eliminare un webhook serve il permesso «Integrazioni & Canali» in modifica."), variant: "destructive" });
      return;
    }
    try {
      await deleteMutation.mutateAsync(id);
      toast({ title: t("Webhook eliminato") });
    } catch (e) {
      toast({
        title: t("Non sono riuscito a eliminarlo"),
        description: userErrorMessage(e, t("Riprova tra poco.")),
        variant: "destructive",
      });
    }
  };

  const handleToggleActive = async (w: Webhook) => {
    if (!canManageWebhooks) {
      toast({ title: t("Non puoi farlo"), description: t("Per modificare un webhook serve il permesso «Integrazioni & Canali» in modifica."), variant: "destructive" });
      return;
    }
    try {
      await updateMutation.mutateAsync({ id: w.id, is_active: !w.is_active });
    } catch (e) {
      toast({
        title: t("Non sono riuscito ad aggiornarlo"),
        description: userErrorMessage(e, t("Riprova tra poco.")),
        variant: "destructive",
      });
    }
  };

  const activeCount = webhooks.filter((w) => w.is_active).length;

  return (
    <div className="space-y-5">
      <section className="space-y-4" aria-labelledby="webhook-in-uscita">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <h2 id="webhook-in-uscita" className="text-lg font-semibold">{t("Avvisa un altro programma")}</h2>
          <p className="text-sm text-muted-foreground">
            {t("Quando qui succede qualcosa (un contatto nuovo, una commessa conclusa, un pagamento) il gestionale lo comunica da solo all'indirizzo che scegli.")}
            {webhooks.length > 0 && <> <span className="whitespace-nowrap font-medium text-foreground">{t("Attivi: {n} su {tot}", { n: activeCount, tot: webhooks.length })}</span></>}
          </p>
        </div>
        <NuovoInTestata sempre dati={{ etichetta: t("Crea Webhook"), onClick: openCreate, disabled: !canManageWebhooks || isLoading || isError }}>
          <Button onClick={openCreate} className="h-9 shrink-0 self-start" size="sm" disabled={!canManageWebhooks || isLoading || isError}>
            <Plus className="h-4 w-4 mr-2" />{t("Crea Webhook")}
          </Button>
        </NuovoInTestata>
      </div>

      {!canManageWebhooks && (
        <Alert>
          <ShieldCheck className="h-4 w-4" />
          <AlertDescription>
            {t("Stai solo consultando: per modificare, mandare prove o ripetere invii serve il permesso «Integrazioni & Canali» in modifica (o essere amministratore).")}
          </AlertDescription>
        </Alert>
      )}

      {isError ? <Alert variant="destructive"><AlertDescription className="flex flex-wrap items-center gap-2">{t("Impossibile caricare i webhook. L'elenco non è vuoto: non è disponibile.")}<Button size="sm" variant="outline" onClick={() => refetch()}>{t("Riprova")}</Button></AlertDescription></Alert> : isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-20 w-full rounded-xl" />)}
        </div>
      ) : webhooks.length === 0 ? (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center py-8">
            <WebhookIcon className="mb-2 h-7 w-7 text-muted-foreground" />
            <h3 className="font-semibold">{t("Nessun webhook configurato")}</h3>
            <p className="text-muted-foreground text-sm mb-4 text-center max-w-md">
              {t("Crea un webhook e scegli gli eventi da inviare automaticamente al tuo servizio.")}
            </p>
            <Button variant="outline" onClick={openCreate} disabled={!canManageWebhooks}><Plus className="h-4 w-4 mr-2" />{t("Crea il primo webhook")}</Button>
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="space-y-3">
            {webhooks.map((w) => {
              // Colore border-l: verde se attivo, grigio se spento
              const borderColor = w.is_active ? "border-l-emerald-500" : "border-l-slate-300";
              const hasFailures = (w.consecutive_failures ?? 0) > 0;
              return (
                <Card key={w.id} className={cn("overflow-hidden border-l-4 transition-colors", borderColor)}>
                  <AvvisoWebhook
                    webhook={w}
                    onToggle={() => handleToggleActive(w)}
                    onLogs={() => openLogs(w)}
                    canManage={canManageWebhooks}
                    busy={updateMutation.isPending}
                  />
                  <CardContent className="flex flex-col items-stretch justify-between py-4 gap-3 sm:flex-row sm:items-center sm:gap-4">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className={cn(
                        "h-9 w-9 rounded-lg flex items-center justify-center shrink-0",
                        w.is_active ? "bg-emerald-50 dark:bg-emerald-950/40" : "bg-muted"
                      )}>
                        <Globe className={cn(
                          "h-4 w-4",
                          w.is_active ? "text-emerald-600" : "text-muted-foreground"
                        )} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="font-semibold truncate">{w.name}</h3>
                          {!w.is_active && (
                            <Badge variant="outline" className="text-[10px] text-muted-foreground">{t("In pausa")}</Badge>
                          )}
                          {hasFailures && (
                            <Badge variant="outline" className="text-[10px] border-orange-300 text-orange-700 bg-orange-50">{t("{n} errori", { n: String(w.consecutive_failures ?? "") })}</Badge>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground truncate font-mono">{w.url}</p>
                        <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                          <span className="text-xs text-muted-foreground" title={w.events.map((e) => ETICHETTE_EVENTI_WEBHOOK[e] ? t(ETICHETTE_EVENTI_WEBHOOK[e]) : e).join(", ")}>
                            {w.events.slice(0, 3).map((e) => ETICHETTE_EVENTI_WEBHOOK[e] ? t(ETICHETTE_EVENTI_WEBHOOK[e]) : e).join(", ")}
                            {w.events.length > 3 && ` ${t("e altri {n}", { n: w.events.length - 3 })}`}
                          </span>
                          <span className="text-[10px] text-muted-foreground">{t("Creato {created_at}", { created_at: formatRelativeTime(w.created_at) })}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-1 shrink-0">
                      <Switch
                        checked={w.is_active}
                        aria-label={t("Attiva il webhook {name}", { name: String(w.name ?? "") })}
                        onCheckedChange={() => handleToggleActive(w)}
                        disabled={!canManageWebhooks || updateMutation.isPending}
                      />
                      <Button variant="ghost" size="icon" onClick={() => openLogs(w)} title={t("Invii")} aria-label={t("Invii di {name}", { name: String(w.name ?? "") })} className="h-11 w-11 sm:h-8 sm:w-8">
                        <Activity className="h-4 w-4" />
                      </Button>
                      <Button variant="ghost" size="icon" onClick={() => openEdit(w)} title={t("Modifica")} aria-label={t("Modifica {nome}", { nome: String(w.name ?? "") })} className="h-11 w-11 sm:h-8 sm:w-8" disabled={!canManageWebhooks}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button variant="ghost" size="icon" title={t("Elimina")} aria-label={t("Elimina {nome}", { nome: String(w.name ?? "") })} className="h-11 w-11 sm:h-8 sm:w-8 text-destructive hover:text-destructive hover:bg-destructive/10" disabled={!canManageWebhooks}>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </AlertDialogTrigger>
                        <AlertDialogContent>
                          <AlertDialogHeader>
                            <AlertDialogTitle>{t("Eliminare il webhook «{name}»?", { name: String(w.name ?? "") })}</AlertDialogTitle>
                            <AlertDialogDescription>
                              {t("Sparisce anche il registro dei suoi invii. Non verrà più mandato nessun avviso a")}{" "}
                              <code className="text-xs bg-muted px-1 py-0.5 rounded">{w.url}</code>{t(". Non si può annullare.")}
                            </AlertDialogDescription>
                          </AlertDialogHeader>
                          <AlertDialogFooter>
                            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
                            <AlertDialogAction
                              onClick={() => handleDelete(w.id)}
                              disabled={deleteMutation.isPending}
                              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                            >
                              {deleteMutation.isPending ? (
                                <><Loader2 className="h-4 w-4 mr-2 animate-spin" />{t("Elimino…")}</>
                              ) : t("Elimina")}
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </>
      )}

      <GuidaRicezione />
      </section>

      <InboundAutomationWebhooks companyId={companyId} canManage={canManageWebhooks} />

      {formOpen && <WebhookFormDialog key={editingWebhook?.id ?? "new"} open onOpenChange={setFormOpen} webhook={editingWebhook} companyId={companyId} canManage={canManageWebhooks} />}
      {logsOpen && <DeliveriesSheet key={logsWebhook?.id} open onOpenChange={setLogsOpen} webhook={webhooks.find((w) => w.id === logsWebhook?.id) ?? logsWebhook} canManage={canManageWebhooks} />}
    </div>
  );
}
