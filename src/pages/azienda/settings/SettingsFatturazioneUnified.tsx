/**
 * SettingsFatturazioneUnified — la pagina Fatturazione delle impostazioni.
 *
 * Una scelta sola, in cima: con cosa fatturi (Edilizia in Cloud o un altro programma). Sotto ci sono soltanto le
 * impostazioni di quel modo. Fino al 22/12/2026 la stessa scelta era scritta due volte, nel riquadro e in una fila di
 * schede, e una terza scheda era Cassa in Cloud: gli scontrini servono a pochi e ora stanno fra le Integrazioni.
 *
 * Le impostazioni dell'altro modo si aprono dai rimandi (`?tab=`): quelle di Edilizia in Cloud in sola lettura, il
 * programma collegato e il recupero delle fatture anche da un collegamento piccolo, perché servono in tutti e due i modi.
 *
 * URL: /azienda/impostazioni/fatturazione?tab=esterna|nativa (senza: quelle del modo scelto)
 * Redirect: /azienda/impostazioni/fatturazione-nativa → ?tab=nativa; ?tab=cassa → Integrazioni
 */
import { BarraInArrivo, BarraInCima } from "@/components/impostazioni/BarraImpostazioni";
import { lazy, Suspense, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Navigate, useSearchParams } from "react-router-dom";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ArrowLeft, ArrowRight, Check, Loader2, Lock, Monitor } from "lucide-react";
import { useBillingMode } from "@/contexts/BillingModeContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useIsMobile } from "@/hooks/use-mobile";
import { confermaNavigazioneImpostazioni } from "@/hooks/useSettingsDraftGuard";
import { ComeFatturi } from "@/components/fatturazione/ComeFatturi";
import { vaiAllaScelta } from "@/lib/fatturazione/sceltaCheFatturi";
import { ARCHIVIO_CASSA, IMPOSTAZIONI_CASSA } from "@/lib/cassaInCloud";
import { ContabilitaInCasa } from "@/components/contabilita/ContabilitaInCasa";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

// Code-split: le due parti sono pesanti. Carico solo quella che si vede.
const SettingsBilling = lazy(() => import("@/pages/azienda/settings/SettingsBilling"));
const ImpostazioniFatturazione = lazy(() => import("@/pages/azienda/fatturazione/ImpostazioniFatturazione"));

const TabFallback = () => (
  <>
    <BarraInArrivo />
    <div className="flex items-center justify-center py-12">
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </div>
  </>
);

const VALID_TABS = new Set(["esterna", "nativa"]);

export default function SettingsFatturazioneUnified() {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const tabParam = params.get("tab") ?? "";
  const { isNative, isChosen, isLoading } = useBillingMode();
  // Senza niente nell'indirizzo si aprono le impostazioni del modo in cui fatturi.
  const delModo = isNative ? "nativa" : "esterna";
  const activeTab = VALID_TABS.has(tabParam) ? tabParam : delModo;
  const altroModo = activeTab !== delModo;
  const permessi = usePermissions();
  const [sceltaAperta, setSceltaAperta] = useState(false);
  const cambiaRef = useRef<HTMLButtonElement>(null);
  // Chi non ha ancora scelto trova la domanda già aperta.
  const mostraScelta = sceltaAperta || !isChosen;
  // Il sistema di fatturazione si imposta solo da computer o tablet (regola
  // dell'utente, 25/09/2026): dal telefono si emettono e si guardano le
  // fatture, ma modalità, programma collegato e configurazione SDI no.
  const isMobile = useIsMobile();

  /** Passa dalle impostazioni di un modo a quelle dell'altro: quello che era scritto e non salvato andrebbe perso. */
  const cambiaVista = (value: "esterna" | null) => { if (confermaNavigazioneImpostazioni()) setTab(value); };

  const setTab = (value: "esterna" | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set("tab", value); else next.delete("tab");
    next.delete("sezione");
    setParams(next, { replace: true });
  };

  // I segnalibri della vecchia scheda. Chi non apre le Integrazioni vede stato ed errori della cassa fra gli scontrini.
  if (tabParam === "cassa") return <Navigate to={permessi.canViewSettingsIntegrations ? IMPOSTAZIONI_CASSA : ARCHIVIO_CASSA} replace />;

  if (isMobile) {
    return (
      <div className="flex items-start gap-3 rounded-xl border bg-card p-3">
        <Monitor className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="min-w-0">
          <p data-guida-mobile="configura" className="text-sm font-medium">{t("Si imposta da computer o tablet")}</p>
          {!isLoading && (
            <p data-guida-mobile="stato" className="mt-0.5 text-xs text-muted-foreground">
              {isChosen
                ? isNative ? t("Oggi fatturi con Edilizia in Cloud.") : t("Oggi fatturi con un altro programma.")
                : t("Non hai ancora scelto come fatturi.")}
            </p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
     <BarraInCima>
      <section className="rounded-xl border bg-card">
        {isChosen && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5">
            <p data-guide-id="fatt-modalita" className="flex min-w-0 items-center gap-2 text-sm font-medium">
              <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              {isNative ? t("Fatturi con Edilizia in Cloud") : t("Fatturi con un altro programma")}
            </p>
            <Button data-guide-id={sceltaAperta ? "fatt-chiudi" : "fatt-cambia"} ref={cambiaRef} type="button" variant="outline" size="sm" className="h-8" aria-expanded={sceltaAperta} aria-controls="scelta-fatturazione" onClick={() => setSceltaAperta((v) => !v)}>
              {sceltaAperta ? t("Chiudi") : t("Cambia")}
            </Button>
            {altroModo ? (
              <Button data-guide-id="fatt-ritorno" type="button" variant="link" size="sm" className="ml-auto h-8 px-0" onClick={() => cambiaVista(null)}>
                <ArrowLeft className="mr-1 h-3.5 w-3.5" />
                {t("Torna alle tue impostazioni")}
              </Button>
            ) : isNative && (
              <Button data-guide-id="fatt-recupero" type="button" variant="link" size="sm" className="ml-auto h-8 px-0" onClick={() => cambiaVista("esterna")}>
                {t("Recupero fatture e programmi collegati")}
              </Button>
            )}
          </div>
        )}
        {isLoading && !isChosen ? (
          <p className="px-4 py-3 text-sm text-muted-foreground" role="status">{t("Caricamento…")}</p>
        ) : (
          <div id="scelta-fatturazione" data-guide-id={!isChosen && mostraScelta ? "fatt-prima-scelta" : undefined} hidden={!mostraScelta} className={isChosen ? "border-t p-4" : "p-4"}>
            {mostraScelta && (
              <ComeFatturi
                onScelta={() => {
                  setSceltaAperta(false);
                  setTab(null);
                  // La card premuta non c'è più: chi usa la tastiera riparte da «Cambia».
                  window.setTimeout(() => cambiaRef.current?.focus(), 0);
                }}
              />
            )}
          </div>
        )}
      </section>

      {isLoading && !tabParam ? <TabFallback /> : activeTab === "esterna" ? (
        <Suspense fallback={<TabFallback />}>
          <SettingsBilling />
        </Suspense>
      ) : (
        <div className="space-y-4">
          {/* Sola lettura se non si fattura con Edilizia in Cloud: la scheda si guarda, e dice come attivarla. */}
          {!isLoading && !isNative && (
            <Alert>
              <Lock className="h-4 w-4" />
              <AlertTitle>{t("Per ora si possono solo guardare")}</AlertTitle>
              <AlertDescription className="space-y-2 text-sm">
                <p>
                  {isChosen
                    ? t("Oggi fatturi con un altro programma, quindi queste impostazioni non servono. Le usi se scegli «Con Edilizia in Cloud».")
                    : t("Non hai ancora scelto come fatturi. Queste impostazioni servono se scegli «Con Edilizia in Cloud».")}
                </p>
                <Button variant="link" size="sm" className="h-auto px-0" onClick={() => { flushSync(() => setSceltaAperta(true)); vaiAllaScelta(); }}>
                  {t("Scegli «Con Edilizia in Cloud»")}
                  <ArrowRight className="ml-1 h-3 w-3" />
                </Button>
              </AlertDescription>
            </Alert>
          )}
          {/* Sola lettura reale anche da tastiera: fieldset disabilitato e inert.
              Il controllo della modalità resta anche nelle funzioni server. */}
          <fieldset disabled={isLoading || !isNative} ref={(element) => { element?.toggleAttribute("inert", isLoading || !isNative); }} className={isLoading || !isNative ? "m-0 min-w-0 border-0 p-0 opacity-70" : "m-0 min-w-0 border-0 p-0"}>
            <Suspense fallback={<TabFallback />}>
              <ImpostazioniFatturazione soloLettura={isLoading || !isNative} />
            </Suspense>
          </fieldset>
        </div>
      )}

      {/* La partita doppia: solo per chi tiene la contabilità in casa (docs/piano-contabilita-un-posto-solo.md). */}
      <ContabilitaInCasa />
     </BarraInCima>
    </div>
  );
}
