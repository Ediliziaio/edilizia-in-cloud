import { NuovoInTestata } from "@/components/orders/TestataScheda";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { ErroreChiave, useApiKeys, useAutoriChiavi, useRevokeApiKey, useRotateApiKey } from "@/hooks/useApiKeys";
import { usePausaCollegamenti } from "@/components/integrations/PausaCollegamentiAi";
import { API_SCOPE_GROUPS, PERMESSI_SENSIBILI, PERMESSI_SENZA_EFFETTO } from "@/types/apiKeys";
import type { ApiKey } from "@/types/apiKeys";
import { FINESTRA_CON_CHIAVE, giorniAllaScadenza, statoChiave, type StatoChiave } from "@/lib/apiKeyStato";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { Plus, Key, Trash2, Loader2, AlertTriangle, ShieldAlert, Search, RotateCcw, PauseCircle } from "lucide-react";
import { formatRelativeTime, formatDate } from "@/lib/formatters";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { userErrorMessage } from "@/lib/userErrorMessage";
import { ApiDocsTab } from "@/components/api/ApiDocsTab";
import { ApiUsageChart } from "@/components/api/ApiUsageChart";
import { ChiavePronta, NuovaChiaveDialog } from "@/components/api/NuovaChiaveDialog";
import { BarraImpostazioni } from "@/components/impostazioni/BarraImpostazioni";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { azioneNegata } from "@/lib/authorization/consultazioniAccess";

/** Nome in italiano di un permesso (`contacts:read` → «Leggi contatti»); se non lo conosciamo resta com'è. */
const ETICHETTE_PERMESSI = new Map<string, string>(
  API_SCOPE_GROUPS.flatMap((g) => g.scopes.map((sc) => [sc.id, sc.label] as [string, string])),
);
const etichettaPermesso = (id: string) => ETICHETTE_PERMESSI.get(id) ?? id;

const SCHEDE = ["chiavi", "utilizzo", "guida"];

const BORDO: Record<StatoChiave, string> = {
  scaduta: "border-l-red-500",
  ferma: "border-l-red-500",
  in_scadenza: "border-l-orange-400",
  mai_usata: "border-l-orange-400",
  attiva: "border-l-emerald-500",
};
const ETICHETTA_STATO: Record<StatoChiave, string> = {
  scaduta: "Scaduta",
  ferma: "Ferma",
  in_scadenza: "Sta per scadere",
  mai_usata: "Mai usata",
  attiva: "Attiva",
};
const COLORE_STATO: Record<StatoChiave, string> = {
  scaduta: "border-destructive text-destructive",
  ferma: "border-destructive text-destructive",
  in_scadenza: "border-orange-400 text-orange-700 dark:text-orange-400",
  mai_usata: "border-orange-400 text-orange-700 dark:text-orange-400",
  attiva: "border-emerald-400 text-emerald-700 dark:text-emerald-400",
};

function PermessiChiave({ scopes }: { scopes: string[] }) {
  const t = useT();
  const [tutti, setTutti] = useState(false);
  // I permessi che nessuno strumento controlla non si elencano: farebbero credere a un accesso che non c'è.
  const veri = [...scopes.filter((s) => !PERMESSI_SENZA_EFFETTO.has(s))]
    .sort((a, b) => Number(PERMESSI_SENSIBILI.has(b)) - Number(PERMESSI_SENSIBILI.has(a)));
  return (
    <div className="flex flex-wrap items-center gap-1">
      {(tutti ? veri : veri.slice(0, 4)).map((s) => (
        <Badge
          key={s}
          variant="outline"
          className={cn("text-xs font-normal", PERMESSI_SENSIBILI.has(s) && "border-orange-400 text-orange-700 dark:text-orange-400")}
        >
          {t(etichettaPermesso(s))}
        </Badge>
      ))}
      {veri.length > 4 && (
        <button type="button" className="px-1 text-xs text-primary underline" onClick={() => setTutti(!tutti)}>
          {tutti ? t("Mostra meno") : `+${veri.length - 4}`}
        </button>
      )}
    </div>
  );
}

// ---- PAGINA PRINCIPALE ----
export default function SettingsApiKeys() {
  const t = useT();
  const { effectiveCompany, role } = useAuth();
  const companyId = effectiveCompany?.id as string;
  const revokeMutation = useRevokeApiKey(companyId);
  const rotateMutation = useRotateApiKey(companyId);
  const { data: apiKeys = [], isLoading, isError, refetch } = useApiKeys(companyId);
  const [formOpen, setFormOpen] = useState(false);
  const [revokedOpen, setRevokedOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | StatoChiave>("all");
  const [rotatedKey, setRotatedKey] = useState<{ rawKey: string; name: string; vecchiaAncoraAttiva: boolean } | null>(null);
  const [params, setParams] = useSearchParams();
  const scheda = SCHEDE.includes(params.get("scheda") ?? "") ? params.get("scheda")! : "chiavi";
  const { data: inPausa = false } = usePausaCollegamenti(companyId ?? null, "azienda");
  const permissions = usePermissions();
  // Il server accetta solo le chiavi create da un amministratore (`mcp_authorize_principal`): chi ha il solo permesso
  // «Integrazioni & Canali» ne otterrebbe una che non risponde mai. Revocare invece può.
  const puoCreare = role === "company_admin" || role === "super_admin";
  const puoRevocare = puoCreare || (permissions.canEditSettingsIntegrations && !azioneNegata(permissions, "can_view_settings_integrations.4"));

  const activeKeys = apiKeys.filter((k) => k.is_active && !k.revoked_at);
  const revokedKeys = apiKeys.filter((k) => !k.is_active || !!k.revoked_at);

  const idAutori = useMemo(() => apiKeys.filter((k) => k.is_active && k.created_by).map((k) => k.created_by!), [apiKeys]);
  const { data: autori = {} } = useAutoriChiavi(companyId, idAutori);
  const autoreDi = (key: ApiKey) => (key.created_by ? autori[key.created_by] : undefined);
  const stato = (key: ApiKey) => statoChiave(key, { autore: autoreDi(key), inPausa });
  const quante = (s: StatoChiave) => activeKeys.filter((k) => stato(k) === s).length;

  const funzionanti = activeKeys.length - quante("scaduta") - quante("ferma");

  // Con una chiave sola la ricerca non si vede: un filtro rimasto impostato la nasconderebbe senza modo di toglierlo.
  const filtrabile = activeKeys.length > 1;
  const filteredActiveKeys = activeKeys.filter((key) => {
    if (!filtrabile) return true;
    const testo = [key.name, key.key_prefix, ...(key.scopes ?? []).flatMap((s) => [s, etichettaPermesso(s), t(etichettaPermesso(s))])]
      .join(" ").toLowerCase();
    return testo.includes(searchTerm.trim().toLowerCase()) && (statusFilter === "all" || stato(key) === statusFilter);
  });

  const conteggi: { n: number; testo: string; classe: string }[] = [
    { n: quante("ferma"), testo: quante("ferma") === 1 ? t("1 ferma") : t("{n} ferme", { n: quante("ferma") }), classe: "text-destructive" },
    { n: quante("scaduta"), testo: quante("scaduta") === 1 ? t("1 scaduta") : t("{n} scadute", { n: quante("scaduta") }), classe: "text-destructive" },
    { n: quante("in_scadenza"), testo: t("{n} in scadenza", { n: quante("in_scadenza") }), classe: "text-orange-700 dark:text-orange-400" },
    { n: quante("mai_usata"), testo: quante("mai_usata") === 1 ? t("1 mai usata") : t("{n} mai usate", { n: quante("mai_usata") }), classe: "text-orange-700 dark:text-orange-400" },
  ].filter((c) => c.n > 0);

  const handleRevoke = async (keyId: string) => {
    if (!puoRevocare) {
      toast.error(t("Per revocare una chiave serve il permesso «Integrazioni & Canali» in modifica."));
      return;
    }
    try {
      await revokeMutation.mutateAsync(keyId);
      toast.success(t("Chiave revocata"));
    } catch (e) {
      toast.error(e instanceof ErroreChiave ? t(e.message) : userErrorMessage(e, t("Non sono riuscito a revocare la chiave. Riprova.")));
    }
  };

  const handleRotate = async (key: ApiKey) => {
    if (!puoCreare) {
      toast.error(t("Solo un amministratore può creare o sostituire una chiave."));
      return;
    }
    try {
      const result = await rotateMutation.mutateAsync(key);
      setRotatedKey(result);
    } catch (e) {
      toast.error(e instanceof ErroreChiave ? t(e.message) : userErrorMessage(e, t("Non sono riuscito a sostituire la chiave. Riprova.")));
    }
  };

  const cambiaScheda = (v: string) => setParams((p) => { p.set("scheda", v); return p; }, { replace: true });

  return (
    <div className="space-y-3">
      <Tabs
        value={scheda}
        onValueChange={cambiaScheda}
        className="space-y-3"
      >
        <BarraImpostazioni schede={{
          label: t("Chiavi di accesso"),
          voci: [
            { id: "chiavi", label: t("Chiavi") },
            { id: "utilizzo", label: t("Utilizzo") },
            { id: "guida", label: t("Come si usa") },
          ],
          scelta: scheda,
          onCambia: cambiaScheda,
        }} />
      {/* Il titolo della pagina lo mette già la testata delle Impostazioni (un solo h1): qui una riga con i numeri e l'azione. */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          {isLoading || isError ? "" : funzionanti === 1 ? t("1 chiave attiva") : t("{n} chiavi attive", { n: funzionanti })}
          {conteggi.map((c) => <span key={c.testo}> · <span className={c.classe}>{c.testo}</span></span>)}
          {revokedKeys.length > 0 && (
            <> · <span className="text-muted-foreground">{revokedKeys.length === 1 ? t("1 revocata") : t("{n} revocate", { n: revokedKeys.length })}</span></>
          )}
        </p>
        <NuovoInTestata sempre dati={{ etichetta: t("Nuova chiave"), onClick: () => setFormOpen(true), disabled: !puoCreare }}>
          <Button onClick={() => setFormOpen(true)} className="gap-2 h-9" size="sm" disabled={!puoCreare}>
            <Plus className="h-4 w-4" /> {t("Nuova chiave")}
          </Button>
        </NuovoInTestata>
      </div>

        <TabsContent value="chiavi" className="space-y-4">
          <div className="rounded-lg border bg-card px-4 py-3">
            <p className="text-sm">
              {t("Una chiave permette a Claude Code, Claude Desktop o a un programma di accedere ai dati dell'azienda al posto tuo: scegli tu cosa può leggere e cosa può modificare. Creane una per ogni uso e revocala quando non serve più.")}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {t("Claude sul sito e ChatGPT non usano le chiavi: si collegano da")}{" "}
              <Link to="/azienda/impostazioni/integrazioni" className="text-primary underline">{t("Integrazioni")}</Link>.
            </p>
            <details className="mt-2 text-xs text-muted-foreground">
              <summary className="cursor-pointer py-1 font-medium text-foreground">{t("Come tenerla al sicuro")}</summary>
              <ul className="mt-1 list-disc list-inside space-y-0.5">
                <li>{t("Non scriverla in un file condiviso, in un messaggio o in un documento.")}</li>
                <li>{t("Se pensi che l'abbiano vista altri, revocala e creane una nuova.")}</li>
                <li>{t("Ogni chiave ha un limite di richieste al minuto e al giorno: lo vedi su ciascuna.")}</li>
              </ul>
            </details>
          </div>

          {!puoCreare && (
            <Alert>
              <ShieldAlert className="h-4 w-4" />
              <AlertDescription>
                {t("Solo un amministratore può creare o sostituire una chiave: il server non accetta quelle create da altri.")}
                {puoRevocare && ` ${t("Tu puoi revocare quelle che ci sono.")}`}
              </AlertDescription>
            </Alert>
          )}

          {inPausa && (
            <Alert variant="destructive">
              <PauseCircle className="h-4 w-4" />
              <AlertDescription>
                {t("I collegamenti dell'azienda sono in pausa: nessuna chiave risponde. Si riaccendono da")}{" "}
                <Link to="/azienda/impostazioni/da-approvare" className="underline">{t("Da approvare")}</Link>.
              </AlertDescription>
            </Alert>
          )}

          {isLoading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : isError ? (
            <div role="alert" className="rounded-lg border p-6 text-center text-sm">
              <p>{t("Non riesco a leggere le chiavi. Quelle che usi continuano a funzionare.")}</p>
              <Button variant="outline" size="sm" className="mt-3" onClick={() => refetch()}>{t("Riprova")}</Button>
            </div>
          ) : (
            <>
              {filtrabile && <div className="flex flex-col gap-2 sm:flex-row">
                <div className="relative flex-1">
                  <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                  <Input
                    value={searchTerm}
                    onChange={(event) => setSearchTerm(event.target.value)}
                    placeholder={t("Cerca per nome o per cosa può fare…")}
                    aria-label={t("Cerca una chiave")}
                    className="pl-9"
                  />
                </div>
                <Select value={statusFilter} onValueChange={(value) => setStatusFilter(value as typeof statusFilter)}>
                  <SelectTrigger className="w-full sm:w-48" aria-label={t("Filtra per stato")}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("Tutti gli stati")}</SelectItem>
                    {(Object.keys(ETICHETTA_STATO) as StatoChiave[]).map((s) => (
                      <SelectItem key={s} value={s}>{t(ETICHETTA_STATO[s])}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>}

              {/* Active keys */}
              {activeKeys.length === 0 ? (
                <Card>
                  <CardContent className="py-12">
                    <div className="flex flex-col items-center text-center gap-3">
                      <div className="p-3 rounded-full bg-muted">
                        <Key className="h-8 w-8 text-muted-foreground" />
                      </div>
                      <div>
                        <p className="font-medium">{t("Nessuna chiave attiva")}</p>
                        <p className="text-sm text-muted-foreground">{t("Creane una per collegare Claude Code, Claude Desktop o un programma ai dati dell'azienda.")}</p>
                      </div>
                      <Button variant="outline" size="sm" onClick={() => setParams({ scheda: "guida" }, { replace: true })}>
                        {t("Come si usa")}
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ) : filteredActiveKeys.length === 0 ? (
                <Card>
                  <CardContent className="py-10 text-center">
                    <Search className="h-8 w-8 mx-auto text-muted-foreground/50 mb-2" />
                    <p className="font-medium">{t("Nessuna chiave corrisponde ai filtri")}</p>
                    <p className="text-sm text-muted-foreground">{t("Cambia la ricerca o il filtro per stato.")}</p>
                  </CardContent>
                </Card>
              ) : (
                <div className="space-y-3">
                  {filteredActiveKeys.map((key) => {
                    const s = stato(key);
                    const giorni = giorniAllaScadenza(key.expires_at);
                    const autore = autoreDi(key);
                    return (
                      <Card key={key.id} className={cn("overflow-hidden border-l-4", BORDO[s])}>
                        <CardContent className="py-4">
                          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                            <div className="min-w-0 flex-1 space-y-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="min-w-0 break-words font-medium">{key.name}</p>
                                <Badge variant="outline" className={cn("text-xs", COLORE_STATO[s])}>{t(ETICHETTA_STATO[s])}</Badge>
                                <code className="font-mono text-xs text-muted-foreground">{key.key_prefix}…</code>
                              </div>
                              {s === "ferma" && !inPausa && (
                                <p className="flex items-start gap-1 text-xs text-destructive">
                                  <AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />
                                  {t("Non risponde più: {nome}, che l'ha creata, non ha più accesso. Sostituiscila.", { nome: autore?.nome ?? "" })}
                                </p>
                              )}
                              <PermessiChiave scopes={key.scopes ?? []} />
                              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                                {key.last_used_at
                                  ? <span>{t("Usata {quando}", { quando: formatRelativeTime(key.last_used_at) })}</span>
                                  : s !== "mai_usata" && <span>{t("Mai usata")}</span>}
                                {key.expires_at ? (
                                  <span className={s === "scaduta" ? "text-destructive" : s === "in_scadenza" ? "text-orange-700 dark:text-orange-400" : ""}>
                                    {s === "scaduta"
                                      ? t("Scaduta il: {data}", { data: formatDate(key.expires_at) })
                                      : s === "in_scadenza"
                                        ? giorni === 1 ? t("Scade entro domani") : t("Scade tra {n} giorni", { n: giorni ?? 0 })
                                        : t("Scade: {data}", { data: formatDate(key.expires_at) })}
                                  </span>
                                ) : <span>{t("Non scade mai")}</span>}
                                <span>
                                  {t("Creata {created_at}", { created_at: formatRelativeTime(key.created_at) })}
                                  {autore?.nome && ` · ${autore.nome}`}
                                </span>
                                <span>{t("Limite: {rate_limit_per_minute} richieste al minuto, {rate_limit_per_day} al giorno", { rate_limit_per_minute: key.rate_limit_per_minute.toLocaleString(intlCampo()), rate_limit_per_day: key.rate_limit_per_day.toLocaleString(intlCampo()) })}</span>
                                {(key.scopes ?? []).some((x) => PERMESSI_SENSIBILI.has(x)) && (
                                  <span>{t("Al massimo {n} invii o azioni delicate al giorno", { n: key.sensitive_actions_per_day.toLocaleString(intlCampo()) })}</span>
                                )}
                              </div>
                            </div>

                            <div className="flex shrink-0 gap-2">
                            <AlertDialog>
                              <AlertDialogTrigger asChild>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="gap-1.5"
                                  disabled={!puoCreare || rotateMutation.isPending}
                                >
                                  {rotateMutation.isPending && rotateMutation.variables?.id === key.id ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <RotateCcw className="h-3.5 w-3.5" />
                                  )}
                                  {t("Sostituisci")}
                                </Button>
                              </AlertDialogTrigger>
                              <AlertDialogContent>
                                <AlertDialogHeader>
                                  <AlertDialogTitle>{t("Sostituire la chiave?")}</AlertDialogTitle>
                                  <AlertDialogDescription>
                                    {t("Creo una chiave nuova con gli stessi permessi, la stessa durata e gli stessi limiti, e revoco {nome}: dove la usi smette subito di funzionare finché non metti la nuova.", { nome: key.name })}
                                  </AlertDialogDescription>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                  <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
                                  <AlertDialogAction onClick={() => handleRotate(key)} disabled={rotateMutation.isPending}>
                                    {rotateMutation.isPending ? t("Sostituzione…") : t("Sostituisci la chiave")}
                                  </AlertDialogAction>
                                </AlertDialogFooter>
                              </AlertDialogContent>
                            </AlertDialog>

                            <AlertDialog>
                              <AlertDialogTrigger asChild>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  className="text-destructive hover:text-destructive hover:bg-destructive/10 gap-1.5 shrink-0"
                                  disabled={!puoRevocare || revokeMutation.isPending}
                                >
                                  {revokeMutation.isPending && revokeMutation.variables === key.id ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <Trash2 className="h-3.5 w-3.5" />
                                  )}
                                  {t("Revoca")}
                                </Button>
                              </AlertDialogTrigger>
                              <AlertDialogContent>
                                <AlertDialogHeader>
                                  <AlertDialogTitle>{t("Revocare la chiave?")}</AlertDialogTitle>
                                  <AlertDialogDescription>
                                    {t("La chiave {nome} ({prefisso}…) smette subito di funzionare. Non si può annullare.", { nome: key.name, prefisso: key.key_prefix })}
                                  </AlertDialogDescription>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                  <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
                                  <AlertDialogAction
                                    onClick={() => handleRevoke(key.id)}
                                    disabled={revokeMutation.isPending}
                                    className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                                  >
                                    {revokeMutation.isPending ? (
                                      <>
                                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                        {t("Revoca in corso…")}
                                      </>
                                    ) : (
                                      t("Sì, revoca")
                                    )}
                                  </AlertDialogAction>
                                </AlertDialogFooter>
                              </AlertDialogContent>
                            </AlertDialog>
                            </div>
                          </div>
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              )}

              {/* Revoked keys */}
              {revokedKeys.length > 0 && (
                <div className="mt-6">
                  <button
                    type="button"
                    aria-expanded={revokedOpen}
                    onClick={() => setRevokedOpen(!revokedOpen)}
                    className="text-sm text-muted-foreground hover:text-foreground transition-colors"
                  >
                    {t("Chiavi revocate ({n})", { n: revokedKeys.length })} {revokedOpen ? "▾" : "▸"}
                  </button>
                  {revokedOpen && (
                    <div className="mt-2 space-y-2">
                      {revokedKeys.map((key) => (
                        <Card key={key.id} className="opacity-60">
                          <CardContent className="py-3">
                            <div className="flex items-center justify-between">
                              <div>
                                <div className="flex items-center gap-2">
                                  <p className="text-sm font-medium">{key.name}</p>
                                  <Badge variant="outline" className="text-xs">{t("Revocata")}</Badge>
                                </div>
                                <code className="text-xs text-muted-foreground font-mono">{key.key_prefix}...</code>
                                {key.revoked_at && (
                                  <p className="text-xs text-muted-foreground mt-1">{t("Revocata {revoked_at}", { revoked_at: formatRelativeTime(key.revoked_at) })}</p>
                                )}
                              </div>
                            </div>
                          </CardContent>
                        </Card>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </TabsContent>

        <TabsContent value="utilizzo" className="space-y-4">
          {companyId && <ApiUsageChart companyId={companyId} keys={apiKeys} />}
        </TabsContent>

        <TabsContent value="guida">
          <ApiDocsTab />
        </TabsContent>
      </Tabs>

      {companyId && <NuovaChiaveDialog open={formOpen} onOpenChange={setFormOpen} companyId={companyId} />}
      <Dialog open={!!rotatedKey} onOpenChange={(open) => !open && setRotatedKey(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg" {...FINESTRA_CON_CHIAVE}>
          <DialogHeader>
            <DialogTitle>{t("Nuova chiave pronta")}</DialogTitle>
            <DialogDescription>{rotatedKey?.name}</DialogDescription>
          </DialogHeader>
          {rotatedKey && (
            <ChiavePronta
              chiave={rotatedKey.rawKey}
              avviso={rotatedKey.vecchiaAncoraAttiva
                ? t("Attenzione: la chiave vecchia è ancora attiva. Revocala tu dall'elenco.")
                : t("La chiave vecchia è stata revocata: aggiorna subito dove la usavi.")}
              onFine={() => setRotatedKey(null)}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
