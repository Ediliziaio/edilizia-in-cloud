import { TabellaASchede } from "@/components/common/TabellaASchede";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Skeleton } from "@/components/ui/skeleton";
import { RefreshCw, AlertTriangle, Copy, Check, Activity, CheckCircle2, XCircle, Clock, Loader2, Inbox } from "lucide-react";
import { cn } from "@/lib/utils";
import { format, parseISO } from "date-fns";
import { toast } from "sonner";
import { useState } from "react";
import { Link } from "react-router-dom";
import { queryKeys } from "@/lib/queryKeys";
import { useModuliLeadMeta } from "@/hooks/useModuliLeadMeta";
import { MetaIntegrationWizard } from "@/components/integrations/MetaIntegrationWizard";
import { RientroLeadCard } from "@/components/integrations/RientroLeadCard";
import type { Integration } from "@/types/integrations";
import { useT, dateFnsCampo } from "@/lib/campo/lingua/LinguaCampo";

/**
 * Impostazioni → Lead Facebook e Instagram: i moduli dei tuoi annunci, quanti contatti sono arrivati, importare quelli
 * passati. La pagina LEGGE da Meta e scrive solo nel CRM: gli annunci e i moduli contatto di Meta non si toccano mai.
 *
 * I numeri vengono da `useModuliLeadMeta`, lo stesso della scheda Facebook del superadmin (Impostazioni → Integrazioni).
 */
export default function FacebookFormsPage() {
  const t = useT();
  const { effectiveCompany, role } = useAuth();
  const companyId = (effectiveCompany as any)?.id;
  const queryClient = useQueryClient();
  const permissions = usePermissions();
  // La pagina si apre con «Integrazioni» (route in companyRoutes.tsx), ma
  // gestiva i moduli lead solo per il ruolo admin: il database (migration
  // 20280921153700, «Permesso integrazioni») accetta da tempo anche chi ha
  // «Modifica» su Integrazioni — qui restava un permesso morto (21/09/2026).
  const canManageMeta = role === "company_admin" || role === "super_admin" || permissions.canEditSettingsIntegrations;
  const [wizardOpen, setWizardOpen] = useState(false);
  const [metaConfigMissing, setMetaConfigMissing] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopyId = (id: string) => {
    navigator.clipboard.writeText(id);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const checkMetaCredentials = async (): Promise<boolean> => {
    try {
      const { data } = await supabase
        .from("platform_settings")
        .select("key, value")
        .eq("key", "meta_app_id")
        .maybeSingle();
      if (!data?.value) {
        setMetaConfigMissing(true);
        toast.error(t("L'integrazione Meta non è ancora configurata dall'amministratore della piattaforma."));
        return false;
      }
      setMetaConfigMissing(false);
      return true;
    } catch {
      return true;
    }
  };

  const handleMetaConnect = async () => {
    if (!canManageMeta) {
      toast.error(t("Per collegare Meta serve il permesso «Integrazioni & Canali» in modifica (o essere amministratore)."));
      return;
    }
    const ok = await checkMetaCredentials();
    if (ok) setWizardOpen(true);
  };

  // Get integration
  const { data: integration, refetch: refetchIntegration } = useQuery({
    queryKey: queryKeys.metaForms.integration(companyId),
    queryFn: async () => {
      if (!companyId) return null;
      const { data } = await supabase
        .from("integrations")
        .select("*")
        .eq("company_id", companyId)
        .eq("provider", "meta")
        .maybeSingle();
      return (data || null) as Integration | null;
    },
    enabled: !!companyId,
  });

  const handleWizardComplete = () => {
    refetchIntegration();
    queryClient.invalidateQueries({ queryKey: queryKeys.metaForms.all });
    setWizardOpen(false);
  };

  const {
    forms, isLoading, leadCounts, leadCountsError, webhookHealth, getPageName, backfillingFormId, importaPassati,
  } = useModuliLeadMeta(companyId, integration?.id);

  const handleBackfill = (formId: string) => {
    // Importare i contatti passati scrive nel CRM: lo fa chi gestisce le integrazioni (il pulsante è spento per gli altri).
    if (!canManageMeta) {
      toast.error(t("Per importare i contatti passati serve il permesso «Integrazioni & Canali» in modifica (o essere amministratore)."));
      return;
    }
    void importaPassati(formId);
  };

  if (!integration) {
    return (
      <div className="space-y-5">
        <Card className="border-dashed">
          <CardContent className="py-14 text-center">
            <div className="h-14 w-14 rounded-full bg-muted flex items-center justify-center mx-auto mb-4">
              <AlertTriangle className="h-7 w-7 text-muted-foreground" />
            </div>
            <h2 className="text-lg font-semibold mb-1">{t("Facebook e Instagram non sono collegati")}</h2>
            <p className="text-sm text-muted-foreground max-w-md mx-auto mb-4">
              {t("Per ricevere i contatti dai moduli dei tuoi annunci devi prima collegare il tuo account Meta da questa pagina.")}
            </p>
            <Button data-guide-id="lead-configura" onClick={handleMetaConnect} disabled={!canManageMeta}>
              {t("Configura Meta")}
            </Button>
            {!canManageMeta && (
              <p className="mt-3 text-xs text-muted-foreground">
                {t("Per collegare Meta serve il permesso «Integrazioni & Canali» in modifica (o essere amministratore).")}
              </p>
            )}
          </CardContent>
        </Card>
        {metaConfigMissing && (
          <Alert variant="destructive" className="max-w-xl">
            <AlertTriangle className="h-4 w-4" />
            <AlertTitle>{t("Configurazione Meta mancante")}</AlertTitle>
            <AlertDescription>
              {t("L'integrazione Meta non è ancora configurata dall'amministratore della piattaforma. Contatta il supporto per abilitare App ID e credenziali.")}
            </AlertDescription>
          </Alert>
        )}
        <MetaIntegrationWizard
          open={wizardOpen}
          onOpenChange={setWizardOpen}
          integration={null}
          onComplete={handleWizardComplete}
        />
      </div>
    );
  }

  const activeFormsCount = forms.filter((f: any) => f.status === "active").length;

  return (
    <div className="space-y-5">
      {/* Riepilogo. Il titolo della pagina lo mette già la testata delle Impostazioni (un solo h1). */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-3">
          <div>
            <p className="text-sm text-muted-foreground">
              {forms.length === 0
                ? t("Nessun modulo collegato")
                : <>
                  <span className="font-medium text-foreground">{activeFormsCount}</span> {t("attivi")}
                  <span className="text-muted-foreground">{" "}{t("su {n}", { n: forms.length })}</span>
                  {webhookHealth && (
                    <> · <span className="font-medium text-foreground">{webhookHealth.recentCount}</span> {t("contatti negli ultimi 7 giorni")}</>
                  )}
                </>
              }
            </p>
          </div>
        </div>
      </div>

      {/* Ricezione dei contatti — border-l-4 dinamico per stato */}
      {webhookHealth && (
        <Card className={cn(
          "overflow-hidden border-l-4 transition-colors",
          webhookHealth.health === "healthy" ? "border-l-emerald-500"
          : webhookHealth.health === "warn" ? "border-l-amber-500"
          : "border-l-slate-300"
        )}>
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center gap-2">
              <Activity className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <h2 data-guide-id="lead-ricezione" className="text-sm font-medium">{t("Ricezione dei contatti")}</h2>
              {webhookHealth.health === "healthy" && (
                <Badge className="ml-auto bg-emerald-600 hover:bg-emerald-600 gap-1">
                  <CheckCircle2 className="h-3 w-3" /> {t("Attiva")}
                </Badge>
              )}
              {webhookHealth.health === "warn" && (
                <Badge data-guide-id="lead-avviso" variant="outline" className="ml-auto gap-1 border-amber-400 text-amber-700 bg-amber-50 dark:bg-amber-950/30">
                  <Clock className="h-3 w-3" /> {t("Nessun contatto da più di 48 ore")}
                </Badge>
              )}
              {webhookHealth.health === "unknown" && (
                <Badge variant="outline" className="ml-auto gap-1 text-muted-foreground">
                  <XCircle className="h-3 w-3" /> {t("Nessun contatto ricevuto")}
                </Badge>
              )}
            </div>
          </CardHeader>
          <CardContent className="pt-0">
            <div data-guide-id="lead-ultimi" className="flex gap-6 text-sm flex-wrap">
              <div>
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{t("Ultimi 7 giorni")}</p>
                <p className="text-lg font-bold tabular-nums">{webhookHealth.recentCount} <span className="text-xs font-normal text-muted-foreground">{t("contatt")}{webhookHealth.recentCount === 1 ? "o" : "i"}</span></p>
              </div>
              <div>
                <p className="text-[10px] uppercase tracking-wide text-muted-foreground">{t("Ultimo contatto")}</p>
                <p className="text-sm font-semibold tabular-nums">
                  {webhookHealth.lastEvent
                    ? format(parseISO(webhookHealth.lastEvent.received_at), "dd MMM HH:mm", { locale: dateFnsCampo() })
                    : "—"}
                </p>
                {webhookHealth.hoursSinceLast !== null && webhookHealth.hoursSinceLast < 48 && (
                  <p className="text-[10px] text-muted-foreground">
                    {webhookHealth.hoursSinceLast < 1
                      ? t("{valore} min fa", { valore: Math.round(webhookHealth.hoursSinceLast * 60) })
                      : t("{valore} ore fa", { valore: Math.round(webhookHealth.hoursSinceLast) })}
                  </p>
                )}
              </div>
              {(webhookHealth.health === "warn" || webhookHealth.health === "unknown") && (
                <div className="flex-1 text-xs self-center rounded px-3 py-2 border bg-muted/40 text-muted-foreground">
                    <>
                      {t("Se ti aspettavi dei contatti, apri")}{" "}
                      <Link data-guide-id="lead-problemi" to="/azienda/impostazioni/integrazioni" className="text-primary underline">
                        {t("Integrazioni → Facebook e Instagram → Risolvi problemi")}
                      </Link>.
                    </>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <h2 data-guide-id="lead-moduli" className="text-lg font-semibold leading-none tracking-tight">{t("Moduli collegati")}</h2>
          <p className="text-sm text-muted-foreground">
            {forms.length} {t("modul")}{forms.length === 1 ? "o" : "i"} {t("collegat")}{forms.length === 1 ? "o" : "i"}
          </p>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-2">
              {[1, 2, 3].map((i) => <Skeleton key={i} className="h-12 w-full" />)}
            </div>
          ) : forms.length === 0 ? (
            <div className="text-center py-10">
              <Inbox className="h-10 w-10 mx-auto mb-3 text-muted-foreground/40" />
              <p className="font-medium">{t("Nessun modulo dei tuoi annunci è collegato")}</p>
              <p className="text-xs text-muted-foreground mt-1 max-w-md mx-auto">
                {t("Completa il collegamento con Meta scegliendo almeno una pagina: i moduli arrivano poi da soli.")}
              </p>
              <Button
                variant="outline"
                size="sm"
                className="mt-4"
                onClick={handleMetaConnect}
                disabled={!canManageMeta}
              >
                {t("Configura integrazione Meta")}
              </Button>
            </div>
          ) : (
            // Da telefono ogni modulo è una scheda (la tabella con sei colonne usciva dallo schermo e il numero dei
            // contatti e il pulsante restavano fuori); da 768 px in su è la tabella di sempre.
            <TabellaASchede come={Table} className="block md:table">
              <TableHeader className="hidden md:table-header-group">
                <TableRow>
                  <TableHead>{t("Modulo")}</TableHead>
                  <TableHead>{t("Pagina")}</TableHead>
                  <TableHead className="text-center">{t("Stato")}</TableHead>
                  <TableHead className="text-right">{t("Contatti ricevuti")}</TableHead>
                  <TableHead>{t("Ultimo contatto")}</TableHead>
                  <TableHead className="text-right">{t("Azioni")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody className="block md:table-row-group">
                {forms.map((form: any) => {
                  const counts = leadCounts[String(form.form_id)];
                  return (
                    <TableRow key={form.id} className="grid grid-cols-2 items-center gap-x-3 gap-y-2 p-3 md:table-row md:p-0">
                      <TableCell className="col-span-2 min-w-0 p-0 font-medium md:max-w-[240px] md:p-4">
                        <p className="truncate" title={form.form_name}>{form.form_name}</p>
                        {/* Il codice che Meta dà al modulo serve a chi lo cerca in Meta: sta chiuso. */}
                        <details className="mt-0.5 text-xs font-normal text-muted-foreground">
                          <summary data-guide-id={forms.length === 1 ? "lead-codice" : undefined} className="cursor-pointer">{t("Codice del modulo in Meta")}</summary>
                          <div className="mt-1 flex items-center gap-1">
                            <span className="font-mono">{form.form_id}</span>
                            <button
                              data-guide-id={forms.length === 1 ? "lead-copia" : undefined}
                              type="button"
                              className="flex h-8 w-8 items-center justify-center rounded hover:bg-muted transition-colors"
                              onClick={() => handleCopyId(form.form_id)}
                              aria-label={t("Copia il codice del modulo {form_name}", { form_name: String(form.form_name ?? "") })}
                              title={t("Copia il codice")}
                            >
                              {copiedId === form.form_id
                                ? <Check className="h-3 w-3 text-emerald-500" />
                                : <Copy className="h-3 w-3 text-muted-foreground" />}
                            </button>
                          </div>
                        </details>
                      </TableCell>
                      <TableCell className="p-0 text-sm text-muted-foreground md:p-4">
                        {getPageName(form.page_asset_id)}
                      </TableCell>
                      <TableCell className="p-0 text-right md:p-4 md:text-center">
                        <Badge variant={form.status === "active" ? "default" : "secondary"}>
                          {form.status === "active" ? t("Attivo") : t("Inattivo")}
                        </Badge>
                      </TableCell>
                      <TableCell className="p-0 font-semibold md:p-4 md:text-right">
                        <span className="mr-1 text-xs font-normal text-muted-foreground md:hidden">{t("Contatti ricevuti:")}</span>{leadCountsError ? "–" : counts?.total || 0}
                      </TableCell>
                      <TableCell className="p-0 text-right text-sm text-muted-foreground md:p-4 md:text-left">
                        <span className="mr-1 text-xs md:hidden">{t("Ultimo:")}</span>{counts?.lastAt
                          ? format(parseISO(counts.lastAt), "dd/MM/yyyy HH:mm", { locale: dateFnsCampo() })
                          : "—"}
                      </TableCell>
                      <TableCell className="col-span-2 p-0 md:p-4 md:text-right">
                        <div className="flex items-center gap-1 md:justify-end">
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-11 w-full text-xs md:h-9 md:w-auto"
                            onClick={() => handleBackfill(form.form_id)}
                            disabled={!canManageMeta || !!backfillingFormId}
                            title={canManageMeta ? t("Porta nel CRM i contatti che questo modulo ha già raccolto") : t("Serve il permesso «Integrazioni & Canali» in modifica")}
                          >
                            {backfillingFormId === form.form_id ? (
                              <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
                            ) : (
                              <RefreshCw className="h-3.5 w-3.5 mr-1" />
                            )}
                            {t("Importa i contatti passati")}
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </TabellaASchede>
          )}
          {leadCountsError && (
            <p className="mt-2 text-xs text-muted-foreground">{t("Non riesco a contare i contatti di ogni modulo: ricarica la pagina tra poco.")}</p>
          )}
        </CardContent>
      </Card>

      {/* Lead che rientrano dopo una chiusura: impostazione dell'integrazione Meta. Sta sotto l'elenco dei moduli
          (è la cosa che si guarda di più) e si apre da sola solo se è già attiva. */}
      <RientroLeadCard
        key={`${integration.rientro_lead_modo ?? "off"}:${integration.rientro_lead_giorni ?? 90}`}
        integration={integration}
        canManage={canManageMeta}
      />

      {metaConfigMissing && (
        <Alert variant="destructive" className="max-w-xl">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>{t("Configurazione Meta mancante")}</AlertTitle>
          <AlertDescription>
            {t("L'integrazione Meta non è ancora configurata dall'amministratore della piattaforma. Contatta il supporto per abilitare App ID e credenziali.")}
          </AlertDescription>
        </Alert>
      )}
      <MetaIntegrationWizard
        open={wizardOpen}
        onOpenChange={setWizardOpen}
        integration={integration || null}
        initialStep="forms"
        onComplete={handleWizardComplete}
      />
    </div>
  );
}
