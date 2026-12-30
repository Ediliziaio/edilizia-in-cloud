import { isMonthTrial, upgradeMessages } from "../../../../shared/freemium";
import { ItalaPlatformConnection } from "@/components/billing/ItalaPlatformConnection";
import { MassiveImportPanel } from "@/components/billing/MassiveImportPanel";
import { StoricoGiaRegistrato } from "@/components/billing/StoricoGiaRegistrato";
import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useBillingMode } from "@/contexts/BillingModeContext";
import { userErrorMessage } from "@/lib/userErrorMessage";
import { toast } from "sonner";
import { format } from "date-fns";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge, badgeVariants } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, } from "@/components/ui/tabs";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Loader2, Plus, Trash2, Star, CheckCircle2, XCircle, RefreshCw, Plug, ScrollText, ExternalLink, AlertTriangle } from "lucide-react";
import { BarraImpostazioni } from "@/components/impostazioni/BarraImpostazioni";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

const PROVIDERS = [
  { value: "fattureincloud", label: "Fatture in Cloud", authType: "oauth", icon: "🇮🇹" },
  { value: "fattura24", label: "Fattura24", authType: "api_key", icon: "📄" },
  { value: "aruba", label: "Aruba Fatturazione", authType: "userpass", icon: "🅰️" },
  { value: "invoicetronic", label: "Invoicetronic", authType: "api_key", icon: "⚡" },
  { value: "itala", label: "Fattura Elettronica API (ITALA)", authType: "itala", icon: "🧾" },
  { value: "acube", label: "A-Cube (SDI) · beta", authType: "userpass", icon: "🧊" },
  { value: "zucchetti", label: "Zucchetti Digital Hub · beta", authType: "zucchetti", icon: "🟧" },
] as const;

/** Le operazioni del registro in parole semplici. */
const OPERAZIONI_REGISTRO: Record<string, string> = {
  import: "Importazione dei documenti",
  fetch_status: "Controllo dello stato di una fattura",
  webhook: "Avviso arrivato dal programma",
  webhook_rejected: "Avviso del programma rifiutato",
  mark_paid: "Invio del saldo di una fattura",
  partial_payment: "Invio di un incasso parziale",
  undo_payment: "Annullamento di un incasso",
};

// Provider che importano anche le fatture RICEVUTE (il "cassetto fiscale" di fatto:
// le fatture del cassetto AdE passano tutte dallo SDI, e questi provider le espongono).
const IMPORTA_RICEVUTE = new Set(["fattureincloud", "aruba", "zucchetti", "itala"]);

// URL di default del web service FatelWeb (Digital Hub prod). L'azienda lo trova
// nel pannello «Accesso Web Services Digital Hub»; può essere digitalhub2/3.
const ZUCCHETTI_URL_DEFAULT = "https://digitalhub2.zucchetti.it/fatelw/services/fatelwV2";

// Istruzioni per-provider: dove l'azienda trova la PROPRIA chiave/token (ognuna
// usa le proprie credenziali, nessuna app a livello piattaforma serve qui).
const PROVIDER_HELP: Record<string, { text: string; link: string; linkLabel: string; warn?: string }> = {
  fattura24: {
    text: "Nel tuo account Fattura24: Configurazione → App e servizi esterni → API (gruppo \"E-commerce e API\") → imposta Attivo su SÌ e premi GENERA, poi incolla qui la Key.",
    link: "https://www.fattura24.com/api/introduzione/",
    linkLabel: "Guida API Fattura24",
  },
  invoicetronic: {
    text: "Registrati su Invoicetronic → Dashboard → API keys → copia la chiave di PRODUZIONE (inizia con ik_live_). La ik_test_ è solo per la sandbox.",
    link: "https://invoicetronic.com/en/docs/prerequisites/",
    linkLabel: "Doc Invoicetronic",
  },
  aruba: {
    text: "Usa le credenziali del tuo account Aruba Fatturazione Elettronica (lo stesso username e password con cui accedi al pannello). EiC legge le fatture EMESSE e RICEVUTE (cassetto SDI) e lo stato SDI — non lo stato di pagamento. Nota: la lista Aruba non include gli importi delle ricevute (sono nell'XML).",
    link: "https://fatturazioneelettronica.aruba.it/apidoc/docs.html",
    linkLabel: "Doc API Aruba",
    warn: "Servono le credenziali di un utente abilitato ai Web Service Aruba: verifica nel pannello Aruba che l'accesso alle API sia attivo.",
  },
  itala: {
    text: "Il servizio centrale di Edilizia in Cloud legge emesse, ricevute e stato SdI per la partita IVA della tua azienda. Non servono chiavi API personali. Per lo storico AdE usa la scheda Recupera da AdE: richiede abilitazione del provider e firma della richiesta.",
    link: "https://www.fattura-elettronica-api.it/documentazione/",
    linkLabel: "Doc ITALA REST 2.0",
  },
  acube: {
    text: "Beta: collega il tuo account A-Cube (acubeapi.com) con email e password. Importa fatture e stato SDI (campo 'marking'). Numero/data/importi sono best-effort, in validazione su account reale.",
    link: "https://docs.acubeapi.com/",
    linkLabel: "Doc A-Cube",
    warn: "Provider in validazione (beta): verifica i dati importati prima di farci affidamento.",
  },
  zucchetti: {
    text: "Usa i dati del pannello «Accesso Web Services Digital Hub» di Zucchetti: URL del servizio, Utente, Password e Company (es. 001). EiC si collega in SOAP e legge le fatture EMESSE e RICEVUTE e lo stato SDI — non lo stato di pagamento.",
    link: "https://www.zucchetti.it/website/cms/prodotto/7373-digital-hub.html",
    linkLabel: "Digital Hub Zucchetti",
    warn: "Provider in validazione (beta): il «Test collegamento» verifica subito le credenziali; l'import delle fatture è in collaudo su account di prova Zucchetti.",
  },
};

/** Il testo di un errore da mostrare: quello che l'errore dice se è già una frase, altrimenti la traduzione. */
const messaggioErrore = (e: unknown, t: (testo: string) => string): string =>
  e instanceof Error && e.message ? e.message : userErrorMessage(e, t("Operazione non riuscita. Riprova tra poco."));

/* ─── Main page ──────────────────────────────────────────────── */
export default function SettingsBilling() {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const { isNative } = useBillingMode();
  const queryClient = useQueryClient();
  const companyId = effectiveCompany?.id;

  // Integrations
  const { data: integrations = [], isLoading, isSuccess: programmiLetti } = useQuery({
    queryKey: ["billing_integrations", companyId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("billing_integrations")
        .select("id, company_id, provider, is_active, is_primary, auto_sync, company_external_id, provider_company_name, provider_vat_number, last_sync_at, last_sync_status, last_sync_error, received_scope_missing, scrittura_incassi_autorizzata, storico_registrato_fino_al, created_at, updated_at, sync_direction")
        .eq("company_id", companyId!)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
    enabled: !!companyId,
  });

  // Sync logs
  const { data: syncLogs = [], isLoading: logsLoading, isError: registroNonLetto } = useQuery({
    queryKey: ["billing_sync_log", companyId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("billing_sync_log")
        .select("id,status,provider,action,error_message,executed_at")
        .eq("company_id", companyId!)
        // Solo i programmi di fatturazione: nel registro finiscono anche gli invii email, e il filtro va
        // nella lettura perché non occupino le 50 righe.
        .in("provider", PROVIDERS.map((p) => p.value))
        .order("executed_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      return data;
    },
    enabled: !!companyId,
  });

  // Add integration form
  const [showAdd, setShowAdd] = useState(false);
  const [newProvider, setNewProvider] = useState("");
  const [newApiKey, setNewApiKey] = useState("");
  const [newUsername, setNewUsername] = useState(""); // Aruba (e futuri provider user/password)
  const [newPassword, setNewPassword] = useState("");
  const [newZucUrl, setNewZucUrl] = useState(ZUCCHETTI_URL_DEFAULT); // Zucchetti: URL servizio
  const [newCompany, setNewCompany] = useState(""); // Zucchetti: company (es. 001)
  const [testing, setTesting] = useState<string | null>(null);
  const [tab, setTab] = useState("integrations");

  // ── OAuth2 Fatture in Cloud: apre il popup di autorizzazione ──────────────
  const connectFic = async () => {
    const { data, error } = await supabase.functions.invoke("billing-connect", {
      body: { action: "get_fic_auth_url", company_id: companyId },
    });
    const res = data as { auth_url?: string; error?: string } | null;
    if (error || !res?.auth_url) {
      // Se manca la configurazione della piattaforma l'azienda non può farci niente: si dice a chi rivolgersi,
      // senza i nomi tecnici dei segreti.
      throw new Error(res?.error || t("Il collegamento con Fatture in Cloud non è pronto: avvisa l'assistenza."));
    }
    const w = 620, h = 760;
    const left = window.screenX + Math.max(0, (window.outerWidth - w) / 2);
    const top = window.screenY + Math.max(0, (window.outerHeight - h) / 2);
    const popup = window.open(res.auth_url, "fic-oauth", `width=${w},height=${h},left=${left},top=${top}`);
    if (!popup) throw new Error(t("Popup bloccato dal browser: abilita i popup per questo sito e riprova."));
    popup.focus();
  };

  // Esito dell'OAuth FIC dalla pagina di callback (postMessage).
  useEffect(() => {
    const handler = (e: MessageEvent) => {
      const d = e.data as { source?: string; status?: string; message?: string; companyName?: string } | null;
      if (!d || d.source !== "fic-oauth") return;
      if (d.status === "ok") {
        toast.success(t("Fatture in Cloud collegato"), {
          description: d.companyName ? t("Account: {companyName}", { companyName: String(d.companyName ?? "") }) : undefined,
        });
        queryClient.invalidateQueries({ queryKey: ["billing_integrations"] });
      } else {
        toast.error(t("Collegamento Fatture in Cloud non riuscito"), { description: d.message || undefined });
      }
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, [queryClient]);

  // Fix #6: Use server-side validation via billing-connect edge function
  const addMutation = useMutation({
    mutationFn: async () => {
      if (newProvider === "fattureincloud") {
        // OAuth2 FIC: apre la finestra di autorizzazione. Il collegamento si
        // completa via postMessage dalla pagina di callback (fic-callback),
        // che scambia il code con il token (azione fic_oauth_callback).
        await connectFic();
        return;
      }
      // API key / bearer / user+password / zucchetti (url+utente+pwd+company) — validate server-side
      const cfg = PROVIDERS.find((p) => p.value === newProvider);
      const authType = cfg?.authType;
      const isUserPass = authType === "userpass";
      const isZucchetti = authType === "zucchetti";
      const action = isUserPass
        ? `configure_${newProvider}`
        : isZucchetti
          ? "configure_zucchetti"
          : "configure_apikey";
      const bodyPayload = isZucchetti
        ? { url: newZucUrl.trim(), utente: newUsername.trim(), password: newPassword, company: newCompany.trim() }
        : isUserPass
          ? (newProvider === "acube"
              ? { email: newUsername.trim(), password: newPassword }
              : { username: newUsername.trim(), password: newPassword })
          : { provider: newProvider, api_key: newApiKey.trim() };
      const { data, error } = await supabase.functions.invoke("billing-connect", {
        body: { action, company_id: companyId, ...bodyPayload },
      });
      if (error) {
        let errBody: any = null;
        try { const ctx = (error as any).context; if (ctx instanceof Response) errBody = await ctx.json(); } catch { /* intentionally ignored */ }
        throw new Error(errBody?.error ?? errBody?.message ?? error.message ?? "Errore");
      }
      if (data?.error) throw new Error(data.error);
    },
    onSuccess: () => {
      if (newProvider === "fattureincloud") {
        toast.info(t("Autorizza nella finestra di Fatture in Cloud"), {
          description: t("Completa l'accesso nel popup: al termine l'integrazione si attiva da sola."),
        });
      } else {
        toast.success(t("Integrazione aggiunta e verificata"));
      }
      setShowAdd(false);
      setNewProvider("");
      setNewApiKey("");
      setNewUsername("");
      setNewPassword("");
      setNewZucUrl(ZUCCHETTI_URL_DEFAULT);
      setNewCompany("");
      queryClient.invalidateQueries({ queryKey: ["billing_integrations"] });
    },
    onError: (e) => toast.error(t("Operazione non riuscita"), { description: messaggioErrore(e, t) }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (provider: string) => {
      const { data, error } = await supabase.functions.invoke("billing-connect", {
        body: { action: "disconnect", provider },
      });
      if (error) {
        let errBody: any = null;
        try { const ctx = (error as any).context; if (ctx instanceof Response) errBody = await ctx.json(); } catch { /* intentionally ignored */ }
        throw new Error(errBody?.error ?? errBody?.message ?? error.message ?? "Errore");
      }
      if (data?.error) throw new Error(data.error);
    },
    onSuccess: () => {
      toast.success(t("Integrazione rimossa"));
      queryClient.invalidateQueries({ queryKey: ["billing_integrations"] });
    },
    onError: (e) => toast.error(t("Operazione non riuscita"), { description: messaggioErrore(e, t) }),
  });

  const setPrimaryMutation = useMutation({
    mutationFn: async (provider: string) => {
      const { data, error } = await supabase.functions.invoke("billing-connect", {
        body: { action: "set_primary", provider },
      });
      if (error) {
        let errBody: any = null;
        try { const ctx = (error as any).context; if (ctx instanceof Response) errBody = await ctx.json(); } catch { /* intentionally ignored */ }
        throw new Error(errBody?.error ?? errBody?.message ?? error.message ?? "Errore");
      }
      if (data?.error) throw new Error(data.error);
    },
    onSuccess: () => {
      toast.success(t("Provider primario aggiornato"));
      queryClient.invalidateQueries({ queryKey: ["billing_integrations"] });
    },
    onError: (e) => toast.error(t("Operazione non riuscita"), { description: messaggioErrore(e, t) }),
  });

  const toggleActiveMutation = useMutation({
    mutationFn: async ({ id, active }: { id: string; active: boolean }) => {
      const { error } = await supabase.from("billing_integrations").update({ is_active: active }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["billing_integrations"] });
    },
    onError: (e) => toast.error(t("Non sono riuscito ad aggiornare lo stato"), { description: messaggioErrore(e, t) }),
  });

  const testConnection = async (integration: any) => {
    setTesting(integration.id);
    try {
      const { data, error } = await supabase.functions.invoke("billing-connect", {
        body: { company_id: companyId, action: "test_connection", provider: integration.provider },
      });
      if (error) {
        let errBody: any = null;
        try { const ctx = (error as any).context; if (ctx instanceof Response) errBody = await ctx.json(); } catch { /* intentionally ignored */ }
        throw new Error(errBody?.error ?? errBody?.message ?? error.message ?? "Errore");
      }
      if (data?.success) {
        toast.success(t("Connessione OK"), { description: t("Provider {provider} funzionante", { provider: String(integration.provider ?? "") }) });
      } else {
        toast.error(t("Test fallito"), { description: data?.error || t("Errore sconosciuto") });
      }
    } catch (e) {
      toast.error(t("Prova non riuscita"), { description: messaggioErrore(e, t) });
    } finally {
      setTesting(null);
    }
  };

  const providerConfig = (p: string) => PROVIDERS.find((pr) => pr.value === p);
  // Itala vive nel riquadro in primo piano (ItalaPlatformConnection), non nella
  // lista dei provider: così non compare due volte quando è collegato.
  const altriProvider = integrations.filter((i: any) => i.provider !== "itala");

  return (
    <div className="space-y-4">
      {/* La scelta «Come fatturi?» sta in cima alla pagina (ComeFatturi). Qui il programma collegato: se oggi si
          fattura con Edilizia in Cloud il collegamento resta, e continua a portare le fatture. */}
      {/* Solo se un programma è davvero collegato: finché non è letto non si dice né sì né no. */}
      {isNative && programmiLetti && integrations.some((i) => i.is_active) && (
        <Alert>
          <AlertDescription className="text-sm">
            {t("Oggi fatturi con Edilizia in Cloud. Il programma collegato qui sotto resta collegato e continua a portare le fatture, ma finché non torni a «Con un altro programma» non le vedrai nell'elenco.")}
          </AlertDescription>
        </Alert>
      )}

      <Tabs value={tab} onValueChange={setTab} className="space-y-3">
        <BarraImpostazioni schede={{
          label: t("Collegamento"),
          voci: [
            { id: "integrations", label: t("Collegamento") },
            { id: "massive", label: t("Recupera da AdE") },
          ],
          scelta: tab,
          onCambia: setTab,
        }} />

        <TabsContent value="massive" className="mt-4">
          <MassiveImportPanel companyId={companyId} italaConnected={integrations.some(i => i.provider === "itala" && i.is_active)} onVaiACollegamento={() => setTab("integrations")} />
        </TabsContent>

        <TabsContent value="integrations" className="space-y-4 mt-4">
          {isMonthTrial(effectiveCompany) ? (
            <Alert><AlertDescription>{t(upgradeMessages.billing_external)}</AlertDescription></Alert>
          ) : <>
          {/* Itala è la via consigliata (un collegamento, nessuna chiave). I provider
              diretti stanno sotto, a scomparsa, per chi ha già un altro gestionale.
              Collegamento e recupero dello storico restano due percorsi distinti. */}
          <ItalaPlatformConnection
            companyId={companyId}
            connected={integrations.some(i => i.provider === "itala" && i.is_active)}
            hasDirect={integrations.some(i => i.provider !== "itala" && i.is_active)}
            onRecuperaStorico={() => setTab("massive")}
            onScollega={() => deleteMutation.mutate("itala")}
          />

          <details className="rounded-xl border bg-card" open={altriProvider.length > 0 || undefined}>
            <summary className="cursor-pointer px-4 py-3 text-sm font-medium">
              {t("Hai già un altro programma di fatturazione? Collegalo")}
            </summary>
            <div className="space-y-4 border-t p-4">
              <p className="text-xs text-muted-foreground">
                {t("Le fatture del cassetto fiscale AdE passano tutte dallo SDI. I provider col bollino")}{" "}
                {/* span, non Badge: Badge è un div e dentro il paragrafo non può stare */}
                <span className={`${badgeVariants({ variant: "secondary" })} bg-emerald-100 text-emerald-800 text-[10px] align-middle`}>{t("Emesse + Ricevute")}</span>{" "}
                {t("portano anche le ricevute (le trovi in")} <strong>{t("Fatturazione → Fatture ricevute")}</strong>{t("); gli altri solo le emesse.")}
              </p>

          {/* Connected providers */}
          {isLoading ? (
            <div className="space-y-2">
              {Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-16 w-full rounded-xl" />)}
            </div>
          ) : altriProvider.length === 0 && !showAdd ? (
            <Card>
              <CardContent className="py-8 text-center text-muted-foreground">
                <Plug className="h-10 w-10 mx-auto mb-3 opacity-40" />
                <p>{t("Nessun programma collegato.")}</p>
                <p className="text-sm">{t("Collegane uno per portare qui le fatture, oppure fattura con Edilizia in Cloud.")}</p>
                <Button className="mt-4" onClick={() => setShowAdd(true)}>
                  <Plus className="h-4 w-4 mr-2" /> {t("Aggiungi provider")}
                </Button>
              </CardContent>
            </Card>
          ) : (
            <>
              {altriProvider.map((integ: any) => {
                const cfg = providerConfig(integ.provider);
                return (
                  <Card key={integ.id} className={!integ.is_active ? "opacity-60" : ""}>
                    <CardHeader className="pb-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <span className="text-2xl">{cfg?.icon || "🔌"}</span>
                          <div>
                            <CardTitle className="text-base flex items-center gap-2">
                              {cfg?.label || integ.provider}
                              {integ.is_primary && (
                                <Badge variant="secondary" className="text-xs"><Star className="h-3 w-3 mr-1" /> {t("Primario")}</Badge>
                              )}
                              {integ.is_active ? (
                                <Badge variant="secondary" className="bg-green-100 text-green-800 text-xs">{t("Attivo")}</Badge>
                              ) : (
                                <Badge variant="secondary" className="text-xs">{t("Disattivato")}</Badge>
                              )}
                              {IMPORTA_RICEVUTE.has(integ.provider) && (
                                <Badge variant="secondary" className="bg-emerald-100 text-emerald-800 text-xs">{t("Emesse + Ricevute")}</Badge>
                              )}
                            </CardTitle>
                            <CardDescription className="text-xs">
                              {integ.company_external_id && t("ID: {company_external_id} · ", { company_external_id: String(integ.company_external_id ?? "") })}
                              {t("Aggiunto {data}", { data: format(new Date(integ.created_at), "dd/MM/yyyy", { locale: dateFnsCampo() }) })}
                            </CardDescription>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Button
                            data-guide-id={altriProvider.length === 1 ? "fatt-test" : undefined}
                            variant="outline"
                            size="sm"
                            onClick={() => testConnection(integ)}
                            disabled={testing === integ.id || !integ.is_active}
                          >
                            {testing === integ.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                            <span className="ml-1.5">{t("Test")}</span>
                          </Button>
                          {!integ.is_primary && integ.is_active && (
                            <Button data-guide-id={altriProvider.length === 1 ? "fatt-primario" : undefined} variant="outline" size="sm" onClick={() => setPrimaryMutation.mutate(integ.provider)}>
                              <Star className="h-4 w-4 mr-1" /> {t("Rendi primario")}
                            </Button>
                          )}
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      {/* Collegato prima del 19/09/2026: il permesso di registrare
                          gli incassi non era stato chiesto, «segna pagata» non
                          arriva a Fatture in Cloud finché non si ricollega. */}
                      {integ.provider === "fattureincloud" && integ.is_active && integ.scrittura_incassi_autorizzata === false && (
                        <div className="flex flex-col gap-2 rounded-md border border-orange-200 bg-orange-50 p-3 text-sm dark:border-orange-900 dark:bg-orange-950/40 sm:flex-row sm:items-center sm:justify-between">
                          <p className="flex items-start gap-2 text-orange-900 dark:text-orange-200">
                            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                            {t("Ricollega Fatture in Cloud per segnare pagate anche lì le fatture che incassi qui.")}
                          </p>
                          <Button
                            data-guide-id="fatt-ricollega"
                            size="sm"
                            variant="outline"
                            className="shrink-0"
                            onClick={() => connectFic().catch((e: unknown) => toast.error(messaggioErrore(e, t)))}
                          >
                            {t("Ricollega")}
                          </Button>
                        </div>
                      )}
                      {integ.is_active && (
                        <StoricoGiaRegistrato
                          integrazioneId={integ.id}
                          finoAl={(integ as { storico_registrato_fino_al?: string | null }).storico_registrato_fino_al ?? null}
                        />
                      )}
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-4">
                          <div className="flex items-center gap-2">
                            <Switch
                              id={`attivo-${integ.id}`}
                              checked={integ.is_active}
                              onCheckedChange={(v) => toggleActiveMutation.mutate({ id: integ.id, active: v })}
                            />
                            <Label htmlFor={`attivo-${integ.id}`} className="text-sm">{t("Attivo")}</Label>
                          </div>
                        </div>
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button data-guide-id={altriProvider.length === 1 ? "fatt-rimuovi" : undefined} variant="ghost" size="sm" className="text-destructive">
                              <Trash2 className="h-4 w-4 mr-1" /> {t("Rimuovi")}
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent data-guide-id={altriProvider.length === 1 ? "fatt-conferma-rimozione" : undefined}>
                            <AlertDialogHeader>
                              <AlertDialogTitle>{t("Rimuovere questa integrazione?")}</AlertDialogTitle>
                              <AlertDialogDescription>{t("Le fatture già sincronizzate non verranno eliminate.")}</AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
                              <AlertDialogAction onClick={() => deleteMutation.mutate(integ.provider)} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">{t("Rimuovi")}</AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}

              {!showAdd && (
                <Button variant="outline" onClick={() => setShowAdd(true)}>
                  <Plus className="h-4 w-4 mr-2" /> {t("Aggiungi provider")}
                </Button>
              )}
            </>
          )}

          {/* Add new */}
          {showAdd && (
            <Card className="border-dashed">
              <CardHeader>
                <CardTitle className="text-base">{t("Nuovo provider")}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <Label>{t("Provider")}</Label>
                  <Select value={newProvider} onValueChange={setNewProvider}>
                    <SelectTrigger data-guide-id="fatt-provider"><SelectValue placeholder={t("Seleziona provider...")} /></SelectTrigger>
                    <SelectContent>
                      {PROVIDERS.filter(p => p.value !== "itala").map((p) => (
                        <SelectItem key={p.value} value={p.value}>
                          {p.icon} {p.label}{IMPORTA_RICEVUTE.has(p.value) ? ` ${t("· Emesse + Ricevute")}` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                {newProvider && newProvider !== "fattureincloud" && (
                  <div className="space-y-2">
                    {PROVIDER_HELP[newProvider] && (
                      <div className="bg-muted/50 rounded-md p-3 text-xs text-muted-foreground space-y-1.5">
                        <p data-guide-id="fatt-chiave" className="font-medium text-foreground">{t("Dove trovo la chiave")}</p>
                        <p>{t(PROVIDER_HELP[newProvider].text)}</p>
                        {PROVIDER_HELP[newProvider].warn && (
                          <p className="text-orange-600">⚠ {t(PROVIDER_HELP[newProvider].warn ?? "")}</p>
                        )}
                        <a
                          href={PROVIDER_HELP[newProvider].link}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-primary hover:underline"
                        >
                          {t(PROVIDER_HELP[newProvider].linkLabel)} <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    )}
                    {providerConfig(newProvider)?.authType === "zucchetti" ? (
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="sm:col-span-2">
                          <Label>{t("URL servizio Digital Hub")}</Label>
                          <Input
                            data-guide-id="fatt-url"
                            type="text"
                            autoComplete="off"
                            value={newZucUrl}
                            onChange={(e) => setNewZucUrl(e.target.value)}
                            placeholder={ZUCCHETTI_URL_DEFAULT}
                          />
                        </div>
                        <div>
                          <Label>{t("Utente")}</Label>
                          <Input
                            type="text"
                            autoComplete="off"
                            value={newUsername}
                            onChange={(e) => setNewUsername(e.target.value)}
                            placeholder={t("Utente del pannello Digital Hub")}
                          />
                        </div>
                        <div>
                          <Label>{t("Password")}</Label>
                          <Input
                            type="password"
                            autoComplete="new-password"
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            placeholder={t("Password Digital Hub")}
                          />
                        </div>
                        <div>
                          <Label>{t("Company")}</Label>
                          <Input
                            type="text"
                            autoComplete="off"
                            value={newCompany}
                            onChange={(e) => setNewCompany(e.target.value)}
                            placeholder={t("es. 001")}
                          />
                        </div>
                      </div>
                    ) : providerConfig(newProvider)?.authType === "userpass" ? (
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <Label>{newProvider === "acube" ? t("Email A-Cube") : t("Username Aruba")}</Label>
                          <Input
                            data-guide-id="fatt-utente"
                            type={newProvider === "acube" ? "email" : "text"}
                            autoComplete="off"
                            value={newUsername}
                            onChange={(e) => setNewUsername(e.target.value)}
                            placeholder={newProvider === "acube" ? t("Email dell'account A-Cube") : t("Username account Aruba FE")}
                          />
                        </div>
                        <div>
                          <Label>{t("Password")}</Label>
                          <Input
                            type="password"
                            autoComplete="new-password"
                            value={newPassword}
                            onChange={(e) => setNewPassword(e.target.value)}
                            aria-label={t("Password provider")}
                            placeholder={newProvider === "acube" ? t("Password account A-Cube") : t("Password account Aruba FE")}
                          />
                        </div>
                      </div>
                    ) : (
                      <div>
                        <Label>{t("API Key")}</Label>
                        <Input
                          data-guide-id="fatt-api-key"
                          type="password"
                          value={newApiKey}
                          onChange={(e) => setNewApiKey(e.target.value)}
                          placeholder={t("Inserisci la chiave API")}
                        />
                      </div>
                    )}
                  </div>
                )}

                {newProvider === "fattureincloud" && (
                  <div className="bg-blue-50 dark:bg-blue-950/40 rounded-md p-3 text-sm text-muted-foreground space-y-1">
                    <p className="font-medium text-foreground">{t("Collegamento con OAuth")}</p>
                    <p>
                      {t("Premi Connetti con OAuth: si apre la finestra di Fatture in Cloud dove autorizzi l'accesso. Al termine torni qui e l'integrazione si attiva da sola — non serve inserire chiavi.")}
                    </p>
                    <p className="text-xs">
                      {t("Le fatture emesse su Fatture in Cloud verranno importate e monitorate in EiC (numero, cliente, importi, stato SDI e pagamento). Quando incassi una fattura qui, viene segnata pagata anche su Fatture in Cloud: per questo il collegamento chiede anche il permesso di modificare le fatture.")}
                    </p>
                  </div>
                )}

                <div className="flex gap-2">
                  <Button
                    data-guide-id={newProvider === "fattureincloud" ? "fatt-oauth" : undefined}
                    onClick={() => addMutation.mutate()}
                    disabled={
                      !newProvider ||
                      (providerConfig(newProvider)?.authType === "zucchetti"
                        ? (!newZucUrl || !newUsername || !newPassword || !newCompany)
                        : providerConfig(newProvider)?.authType === "userpass"
                          ? (!newUsername || !newPassword)
                          : newProvider !== "fattureincloud" && !newApiKey) ||
                      addMutation.isPending
                    }
                  >
                    {addMutation.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                    {newProvider === "fattureincloud" ? t("Connetti con OAuth") : t("Salva")}
                  </Button>
                  <Button variant="outline" onClick={() => { setShowAdd(false); setNewProvider(""); setNewApiKey(""); }}>
                    {t("Annulla")}
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
            </div>
          </details>

          {/* Registro sincronizzazioni: utile all'assistenza, non in primo piano. */}
          <details className="rounded-xl border bg-card">
            <summary data-guide-id="fatt-registro" className="cursor-pointer px-4 py-3 text-sm font-medium flex items-center gap-2">
              <ScrollText className="h-4 w-4 text-muted-foreground" />
              {t("Registro sincronizzazioni")}
            </summary>
            <div className="border-t p-4">
              <p className="mb-3 text-xs text-muted-foreground">{t("Ultime 50 operazioni di sincronizzazione")}</p>
              {logsLoading ? (
                <div className="space-y-2">
                  {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-10 w-full rounded-lg" />)}
                </div>
              ) : registroNonLetto ? (
                <p className="text-center py-8 text-muted-foreground">{t("Non sono riuscito a leggere il registro. Riprova tra poco.")}</p>
              ) : syncLogs.length === 0 ? (
                <p className="text-center py-8 text-muted-foreground">{t("Nessuna sincronizzazione.")}</p>
              ) : (
                <div data-guide-id="fatt-operazioni" className="space-y-2 max-h-[500px] overflow-y-auto">
                  {syncLogs.map((log: any) => (
                    <div key={log.id} className="flex items-center gap-3 p-3 rounded-lg border text-sm">
                      {log.status === "success" ? (
                        <CheckCircle2 className="h-4 w-4 text-green-600 shrink-0" />
                      ) : (
                        <XCircle className="h-4 w-4 text-destructive shrink-0" />
                      )}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <Badge variant="outline" className="text-xs">{providerConfig(log.provider)?.label ?? log.provider}</Badge>
                          <span>{t(OPERAZIONI_REGISTRO[log.action] ?? "Operazione con il programma")}</span>
                          {log.status !== "success" && <span className="text-xs text-destructive">{t("Non riuscita")}</span>}
                        </div>
                        {log.error_message && (
                          <p className="text-xs text-destructive mt-1 truncate">{log.error_message}</p>
                        )}
                      </div>
                      <span className="text-xs text-muted-foreground whitespace-nowrap">
                        {format(new Date(log.executed_at), "dd/MM HH:mm", { locale: dateFnsCampo() })}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </details>
          </>}
        </TabsContent>
      </Tabs>
    </div>
  );
}
