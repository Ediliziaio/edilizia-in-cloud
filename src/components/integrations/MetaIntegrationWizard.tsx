import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import type { Integration, MetaWizardStep } from "@/types/integrations";
import { useEffect, useRef, useState } from "react";
import { useIsMutating, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Check, Loader2, ScrollText } from "lucide-react";
import { useMetaIntegration } from "@/hooks/useMetaIntegration";
import { queryKeys } from "@/lib/queryKeys";
import { cn } from "@/lib/utils";
import { OAuthStep } from "./steps/OAuthStep";
import { AdAccountSelectionStep } from "./steps/AdAccountSelectionStep";
import { PageSelectionStep } from "./steps/PageSelectionStep";
import { FormListStep } from "./steps/FormListStep";
import { FieldMappingStep, type AzioniMappatura } from "./steps/FieldMappingStep";
import { ActivationStep } from "./steps/ActivationStep";
import type { ProvaInviata } from "./leadDiProva";
import { IntegrationLogsPanel } from "./IntegrationLogsPanel";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface MetaIntegrationWizardProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  integration: Integration | null;
  onComplete: () => void;
  /** Fase iniziale quando già connessi: "forms" dal menu "Moduli lead",
   *  "oauth" dal Risolvi problemi (ri-consenso permessi). Senza indicazione si
   *  apre sui moduli, o sulle pagine se c'è ancora da scegliere. Se non
   *  connessi si parte sempre dall'OAuth. */
  initialStep?: MetaWizardStep;
  /** Se true, all'apertura mostra subito la conferma di disconnessione
   *  (usato dal menu "Disconnetti" della card, che prima navigava altrove). */
  openDisconnect?: boolean;
}

/** Le fasi che si aprono con un clic. Il login con Facebook («Aggiorna permessi») e la mappatura di un modulo ne restano fuori. */
const FASI = ["pages", "ad_account", "forms", "activation"] as const;
type Fase = (typeof FASI)[number];
type Vista = MetaWizardStep | "registro";
const NOME_FASE: Record<Fase, string> = { pages: "Pagine", ad_account: "Pubblicità", forms: "Moduli lead", activation: "Riepilogo" };
const eFase = (vista: Vista | null): vista is Fase => (FASI as readonly string[]).includes(vista ?? "");

export function MetaIntegrationWizard(props: MetaIntegrationWizardProps) {
  // Montato solo da aperto: ogni apertura riparte pulita.
  return props.open ? <PopupMeta {...props} /> : null;
}

function PopupMeta({ onOpenChange, integration, onComplete, initialStep, openDisconnect }: MetaIntegrationWizardProps) {
  const t = useT();
  const queryClient = useQueryClient();
  const isConnected = integration?.status === "connected";
  const hook = useMetaIntegration(integration);
  const { assets, selectedPages, forms, isLoadingPages } = hook;

  const pagine = assets.filter((a) => a.asset_type === "page");
  const account = assets.filter((a) => a.asset_type === "ad_account");
  const accountScelto = account.find((a) => a.selected);
  const moduliAttivi = forms.filter((f) => f.status === "active").length;
  const pagineDaConfermare = pagine.some((p) => !p.selected);

  /** Dove è andato l'utente; finché non si muove vale la fase di partenza. */
  const [vista, setStep] = useState<Vista | null>(null);
  // La partenza si decide una volta sola, a elenco caricato: ricalcolarla a ogni
  // spunta farebbe saltare fase mentre si scelgono le pagine.
  const [partenza, setPartenza] = useState<Fase | null>(null);
  if (isConnected && !initialStep && !partenza && !isLoadingPages) {
    setPartenza(selectedPages.length === 0 || pagineDaConfermare ? "pages" : "forms");
  }
  const step: Vista | null = vista ?? (isConnected ? initialStep ?? partenza : "oauth");

  const [moduloScelto, setModuloScelto] = useState<{ id: string; nome: string } | null>(null);
  const [provaInviata, setProvaInviata] = useState<ProvaInviata | null>(null);
  const mappatura = useRef<AzioniMappatura>(null);
  const [mappaturaCambiata, setMappaturaCambiata] = useState(false);
  /** Dove si stava andando quando si è chiesto se perdere la mappatura. */
  const [uscita, setUscita] = useState<Vista | "chiudi" | null>(null);
  // Un ref e non uno stato: il salvataggio parte nello stesso clic che sceglie la destinazione.
  const dopoSalvataggio = useRef<Vista | "chiudi" | null>(null);
  const [showDisconnectAlert, setShowDisconnectAlert] = useState(!!openDisconnect);
  // L'elenco dei moduli arriva da Facebook e ci mette qualche secondo: una volta
  // aperto resta montato, così cambiare fase non lo ricarica.
  const [moduliAperti, setModuliAperti] = useState(false);
  if (step === "forms" && !moduliAperti) setModuliAperti(true);

  const savingAccount = useIsMutating({ mutationKey: ["meta-account-selection", hook.companyId] }) > 0;
  const staSalvando = savingAccount || hook.togglePageSelection.isPending || hook.updateFormStatus.isPending;
  /** Pagine e account scelti all'apertura: serve a sapere se chiudendo c'è qualcosa da confermare. */
  const impronta = assets.filter((a) => a.selected).map((a) => a.id).sort().join(",");
  const [improntaIniziale, setImprontaIniziale] = useState<string | null>(null);
  if (improntaIniziale === null && !isLoadingPages) setImprontaIniziale(impronta);
  const scelteCambiate = improntaIniziale !== null && improntaIniziale !== impronta;

  /**
   * Conferma delle scelte: le pagine NON scelte (che possono essere di altri
   * clienti di chi ha fatto il login con Facebook) spariscono da questa azienda
   * coi loro token, e quelle scelte iniziano a ricevere i lead. Solo alla
   * chiusura: farlo cambiando fase impedirebbe di tornare indietro e aggiungerne.
   */
  const confermaScelte = () => {
    if (!isConnected || staSalvando || isLoadingPages || selectedPages.length === 0) return;
    hook.callProxy("purge-unselected")
      .then(() => queryClient.invalidateQueries({ queryKey: queryKeys.metaAds.assetsAll }))
      .catch(() => {
        // best-effort: se fallisce, la RLS mostra comunque solo le selezionate
      });
  };

  const chiudi = (salva: boolean) => {
    if (scelteCambiate || (salva && (pagineDaConfermare || (accountScelto && account.some((a) => !a.selected))))) confermaScelte();
    if (salva) onComplete();
    onOpenChange(false);
  };
  // Chiudere un attimo dopo una spunta: si aspetta che la scelta sia registrata,
  // altrimenti la pagina risulterebbe scelta ma non riceverebbe i lead.
  // Un secondo clic sulla X chiude comunque.
  const occupato = staSalvando || (improntaIniziale !== null && isLoadingPages);
  const inChiusura = useRef(false);
  const chiudiConLaX = () => {
    if (inChiusura.current) onOpenChange(false);
    else if (occupato) inChiusura.current = true;
    else chiudi(false);
  };
  useEffect(() => {
    if (!inChiusura.current || occupato) return;
    inChiusura.current = false;
    chiudi(false);
  });

  const vai = (dove: Vista | "chiudi") => {
    setMappaturaCambiata(false);
    setModuloScelto(null);
    if (dove === "chiudi") chiudiConLaX();
    else setStep(dove);
  };
  /** Ogni scelta è già salvata; solo la mappatura dei campi si può perdere, e allora si chiede. */
  const prova = (dove: Vista | "chiudi") => {
    if (step === "mapping" && mappaturaCambiata) setUscita(dove);
    else vai(dove);
  };

  const handleDisconnect = async () => {
    try {
      await hook.disconnect.mutateAsync();
    } catch {
      return; // l'errore lo mostra già il salvataggio; il pop-up resta aperto
    }
    onComplete();
    onOpenChange(false);
  };

  const didascalia: Record<Fase, string> = {
    pages: selectedPages.length === 0 ? t("Da scegliere") : selectedPages.length === 1 ? selectedPages[0].asset_name : t("{n} pagine selezionate", { n: selectedPages.length }),
    ad_account: accountScelto?.asset_name ?? t("Facoltativo"),
    forms: moduliAttivi === 0 ? t("Nessuno attivo") : t("{n} attivi", { n: moduliAttivi }),
    activation: t("Controlla e prova"),
  };
  const fatta: Record<Fase, boolean> = { pages: selectedPages.length > 0, ad_account: !!accountScelto, forms: moduliAttivi > 0, activation: false };
  const faseAccesa: Fase | null = step === "mapping" ? "forms" : eFase(step) ? step : null;
  const indice = eFase(step) ? FASI.indexOf(step) : -1;

  return (
    <>
      <Dialog open onOpenChange={(v) => { if (!v) prova("chiudi"); }}>
        <DialogContent struttura="scorrevole" className={cn("max-w-3xl", isConnected && "sm:h-[min(85dvh,720px)]")} aria-describedby={undefined}>
          <DialogHeader className="space-y-3 text-left">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pr-8">
              <DialogTitle>{t("Facebook e Instagram")}</DialogTitle>
              {isConnected && (
                <>
                  <span className="flex items-center gap-1.5 text-xs font-medium text-emerald-700"><span className="h-1.5 w-1.5 rounded-full bg-emerald-600" />{t("Collegato")}</span>
                  <div className="flex flex-wrap items-center gap-1 sm:ml-auto">
                    <Button type="button" variant="ghost" size="sm" className={cn("h-8 px-2 text-xs", step === "registro" && "bg-muted")} data-guide-id="integrazioni-meta-registro" aria-pressed={step === "registro"} onClick={() => prova("registro")}>
                      <ScrollText className="mr-1 h-3.5 w-3.5" />{t("Registro")}
                    </Button>
                    {/* Da connessi si deve poter rifare il login con Facebook: i permessi
                        aggiunti dopo non si potevano concedere senza disconnettere (lead
                        fermi). Il login aggiorna i permessi e conserva le pagine scelte. */}
                    <Button type="button" variant="ghost" size="sm" className={cn("h-8 px-2 text-xs", step === "oauth" && "bg-muted")} aria-pressed={step === "oauth"} onClick={() => prova("oauth")}>
                      {t("Aggiorna permessi")}
                    </Button>
                    <Button type="button" variant="ghost" size="sm" className="h-8 px-2 text-xs text-red-700 hover:bg-red-50 hover:text-red-800" data-guide-id="integrazioni-meta-disconnetti" onClick={() => setShowDisconnectAlert(true)}>
                      {t("Disconnetti")}
                    </Button>
                  </div>
                </>
              )}
            </div>
            {isConnected && (
              <nav data-guide-id="integrazioni-meta-fasi" aria-label={t("Fasi")} className="grid grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1">
                {FASI.map((f, i) => (
                  <button
                    key={f}
                    type="button"
                    aria-current={faseAccesa === f ? "step" : undefined}
                    data-guide-id={f === "activation" ? "integrazioni-meta-riepilogo" : undefined}
                    onClick={() => prova(f)}
                    className={cn(
                      "flex min-w-0 flex-col items-center gap-1 rounded-lg px-1 py-2 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:flex-row sm:gap-2.5 sm:px-3 sm:text-left",
                      faseAccesa === f ? "bg-white shadow-sm" : "hover:bg-white/60",
                    )}
                  >
                    <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
                      fatta[f] ? "bg-emerald-600 text-white" : faseAccesa === f ? "bg-blue-950 text-white" : "bg-slate-300 text-slate-700")}>
                      {fatta[f] ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : i + 1}
                    </span>
                    <span className="min-w-0 max-w-full">
                      <span className="block text-[11px] font-semibold leading-tight text-slate-900 sm:truncate sm:text-sm">{t(NOME_FASE[f])}</span>
                      <span className="hidden truncate text-xs text-slate-600 sm:block">{didascalia[f]}</span>
                    </span>
                  </button>
                ))}
              </nav>
            )}
          </DialogHeader>

          <div className="min-h-[200px]">
            {step === null && <p role="status" className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />{t("Caricamento…")}</p>}
            {step === "oauth" && <OAuthStep onSuccess={() => { onComplete(); hook.refetchAssets(); setStep("pages"); }} hook={hook} />}
            {isConnected && integration && (
              <>
                {step === "pages" && <PageSelectionStep hook={hook} onAltre={() => setStep("oauth")} />}
                {step === "ad_account" && <AdAccountSelectionStep hook={hook} onAltri={() => setStep("oauth")} />}
                {moduliAperti && (
                  <div hidden={step !== "forms"}>
                    <FormListStep hook={hook} onMapFields={(id, nome) => { setModuloScelto({ id, nome }); setStep("mapping"); }} onScegliPagine={() => setStep("pages")} />
                  </div>
                )}
                {step === "mapping" && moduloScelto && (
                  <>
                    <h3 className="mb-3 text-sm font-semibold">{t("Mappatura campi")} · {moduloScelto.nome}</h3>
                    <FieldMappingStep
                      ref={mappatura}
                      hook={hook}
                      formId={moduloScelto.id}
                      onCambiata={() => setMappaturaCambiata(true)}
                      onSaved={() => vai(dopoSalvataggio.current ?? "forms")}
                    />
                  </>
                )}
                {step === "activation" && <ActivationStep hook={hook} integration={integration} prova={provaInviata} onProva={setProvaInviata} />}
                {step === "registro" && <IntegrationLogsPanel integration={integration} />}
              </>
            )}
          </div>

          <DialogFooter className="flex-row items-center gap-2 sm:justify-end sm:space-x-0">
            {step === "mapping" ? (
              <>
                <Button type="button" variant="outline" className="mr-auto" onClick={() => prova("forms")}><ArrowLeft className="mr-1 h-4 w-4" />{t("Torna ai moduli")}</Button>
                <Button type="button" disabled={hook.saveMapping.isPending} onClick={() => { dopoSalvataggio.current = null; mappatura.current?.salva(); }}>
                  {hook.saveMapping.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{t("Salva mappatura")}
                </Button>
              </>
            ) : !isConnected || !eFase(step) ? (
              <Button type="button" variant="outline" className="ml-auto" onClick={() => prova("chiudi")}>{t("Chiudi")}</Button>
            ) : (
              <>
                <p role="status" className="mr-auto hidden text-xs text-muted-foreground sm:block">{occupato ? t("Salvataggio…") : t("Ogni scelta si salva da sola.")}</p>
                {indice > 0 && <Button type="button" variant="ghost" className="max-sm:mr-auto" onClick={() => prova(FASI[indice - 1])}>{t("Indietro")}</Button>}
                {indice < FASI.length - 1 && <Button type="button" variant="outline" onClick={() => prova(FASI[indice + 1])}>{t("Avanti")}</Button>}
                <Button type="button" className="max-sm:ml-auto" disabled={occupato} onClick={() => chiudi(true)}>{t("Salva e chiudi")}</Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={uscita !== null} onOpenChange={(v) => { if (!v) setUscita(null); }}>
        <AlertDialogContent className="sm:max-w-xl">
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Uscire senza salvare?")}</AlertDialogTitle>
            <AlertDialogDescription>{t("Hai cambiato la mappatura di questo modulo e non l'hai ancora salvata.")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Continua a modificare")}</AlertDialogCancel>
            <Button type="button" variant="ghost" className="text-red-700" onClick={() => { const dove = uscita; setUscita(null); if (dove) vai(dove); }}>{t("Esci senza salvare")}</Button>
            <AlertDialogAction onClick={() => {
              dopoSalvataggio.current = uscita;
              mappatura.current?.salva();
            }}>{t("Salva mappatura")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={showDisconnectAlert && isConnected} onOpenChange={setShowDisconnectAlert}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Disconnettere Meta?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("I nuovi lead da Facebook e Instagram smettono di arrivare e i moduli si spengono. I lead già importati restano nel CRM.")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction onClick={handleDisconnect} disabled={hook.disconnect.isPending}>
              {hook.disconnect.isPending ? t("Disconnessione...") : t("Disconnetti")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
