import { fontePvgis } from "../../../../supabase/functions/_shared/fvMappa";
import { FaseCommerciale } from "@/components/marketing/preventivi/FaseCommerciale";
import { ChiediSeInviato } from "@/components/moduli/ChiediSeInviato";
import { statoDocumentoFv, useFirmeFvRichieste } from "@/hooks/useFirmeFvRichieste";
import {estrattoFotovoltaico,type FormatoFv} from "@/lib/preventivi/estrattiSettore";
import { DEMO_COMPANY_2_ID } from "@/lib/constants/demoCompany";
import { contrattoConCampi } from "@/lib/condizioni/letturaPreventivo";
import { useAuth } from "@/contexts/AuthContext";
import { SimulaFirmaFv } from "@/components/fotovoltaico/ControlloFotovoltaico";
import { FvIntestazioneProgetto } from "@/components/fotovoltaico/FvIntestazioneProgetto";
import { FvAnteprimaDocumento } from "@/components/fotovoltaico/FvAnteprimaDocumento";
import {FvAllegatiTecniciPreventivo} from "@/components/fotovoltaico/FvAllegatiTecniciPreventivo";
/**
 * Dettaglio progetto FV — vista post-wizard.
 * Tabs: Riepilogo / Componenti / Calcolo / PDF.
 * Layout v2 — coerente con mockup HTML EiC (gradient navy + cards a barra orange).
 */

import { useState } from "react";
import { useParams, Link, Navigate, useNavigate } from "react-router-dom";
import { linkFotovoltaico } from "@/lib/preventivi/linkPreventivo";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Sun,
  FileText,
  Pencil,
  Download,
  Loader2,
  Trash2,
  AlertTriangle,
  FileSignature,
  MoreHorizontal,
} from "lucide-react";
import { vistaImpresaConsentita } from "@/lib/authorization/consultazioniAccess";
import { usePermissions } from "@/hooks/usePermissions";
import { ConvertiInCommessaCard } from "@/components/moduli/ConvertiInCommessaCard";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  useProgetto,
  useComponentiProgetto,
  useManodoperaProgetto,
  useServiziProgetto,
  useEliminaProgetto,
  useTemplatePdf,
} from "@/lib/fotovoltaico/queries";
import { clienteDelProgetto, giorniValiditaFv, haCopiaFirmataOnline } from "@/lib/fotovoltaico/clienteProgetto";
import { FvCard, FvKpi, FvChip, FvCallout } from "@/lib/fotovoltaico/wizardUI";
import { importoPreventivoFv, type ImportoPreventivoFvInput } from "@/lib/fotovoltaico/importoPreventivo";
import { stampaPreventivoNativo } from "@/lib/fotovoltaico/htmlToPdf";
import { costruisciPagineSchedeTecniche, inserisciPagineSchede } from "@/lib/fotovoltaico/schedeTecnichePreventivo";
import {
  SendSignatureDialog,
  type SendSignatureResult,
} from "@/components/marketing/preventivi/SendSignatureDialog";
import { useRichiediFirma } from "@/hooks/useRichiediFirma";
import type { SendSignatureParams } from "@/hooks/useSignatureActions";
import { toast } from "sonner";
import { pdfFirmatoPreventivo, scaricaCopiaPdf } from "@/lib/preventivi/pdfFirmatoPreventivo";

import { useIsMobile } from "@/hooks/use-mobile";
import { FV_ARCHETIPI_LABEL, type FvArchetipo } from "@/lib/fotovoltaico/tipi";
import { etichettaAzimut } from "@/lib/fotovoltaico/tetto";
import { leggiDisegnoCommerciale } from "../../../../supabase/functions/_shared/fvDisegnoCommerciale";
import { statoMisureFv } from "../../../../supabase/functions/_shared/fvVerificaMisure";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";
const STATI_LABEL = {
  bozza: { label: "Bozza", variant: "default" as const },
  configurato: { label: "Configurato", variant: "navy" as const },
  emesso: { label: "PDF pronto", variant: "orange" as const },
  firmato: { label: "Firmato", variant: "green" as const },
  annullato: { label: "Annullato", variant: "red" as const },
};

export default function FotovoltaicoDettaglio() {
  const t = useT();
  const [anteprimaHtml, setAnteprimaHtml] = useState<string | null>(null);
  const [anteprimaVendita, setAnteprimaVendita] = useState(false);
  const isMobile = useIsMobile();
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const permissions = usePermissions();
  // Vista "impresa" (costo netto, margine €/%, colonna Netto, PDF tecnici interni):
  // visibile SOLO a chi ha il permesso margini/costi NELL'AZIENDA SELEZIONATA.
  // Prima il gate usava il ruolo GLOBALE (useAuth().role), che NON cambia passando
  // da un'azienda all'altra: un utente admin di un'azienda vedeva margini/costi anche
  // in un'altra azienda dove è solo staff marketing (fuga cross-azienda). usePermissions()
  // risolve per company selezionata: company_admin → tutto; company_staff → staff_permissions.
  const isAdmin = vistaImpresaConsentita(permissions);
  // Azioni di gestione del preventivo (Annulla): chi può EDITARE i preventivi
  // nell'azienda selezionata (admin o staff con can_edit_preventivi). Così la staff
  // marketing può gestire i propri preventivi pur SENZA vedere i margini (isAdmin).
  const canManagePreventivo = permissions.canEditPreventivi;

  const [firmaRichiestaId, setFirmaRichiestaId] = useState<string | null>(null);
  const firmaInAttesa = firmaRichiestaId === id;
  const { data: progetto, isLoading, isFetching } = useProgetto(id, firmaInAttesa);
  const { richieste: firmeFv, ignota: firmaIgnota } = useFirmeFvRichieste(progetto?.company_id, id ?? null);
  const kitId=(progetto as {kit_bundle_id?:string|null}|undefined)?.kit_bundle_id;
  const queryClient = useQueryClient();
  const { data: modelloAzienda } = useTemplatePdf();
  const { data: componenti = [] } = useComponentiProgetto(id);
  const { data: manodopera = [] } = useManodoperaProgetto(id);
  const { data: servizi = [] } = useServiziProgetto(id);
  const elimina = useEliminaProgetto();
  const [firmaOpen, setFirmaOpen] = useState(false);
  const richiediFirma = useRichiediFirma();
  const { user } = useAuth();
  const demoFv = import.meta.env.DEV && import.meta.env.VITE_UFFICIO_LOCAL_COPY === "1" && progetto?.company_id === DEMO_COMPANY_2_ID;

  // Riusa la firma elettronica (FEA) esistente — stesso flusso del preventivo.
  const handleSendFirma = async (params: SendSignatureParams): Promise<SendSignatureResult> => {
    if (!progetto) throw new Error("Progetto non disponibile");
    if (demoFv) throw new Error("Nella copia locale puoi solo simulare la firma.");
    if (!canManagePreventivo) throw new Error("Non hai il permesso di inviare il preventivo per la firma.");
    // In firma le condizioni contrattuali ci sono sempre: il preventivo firmato è il contratto. Il fotovoltaico
    // congela la pagina già emessa, quindi se quella è la versione «senza» si rigenera adesso con le condizioni
    // dentro — ed è questa che il cliente legge e firma.
    // Lo stesso se il contratto ha campi da compilare: la pagina già emessa può averli vuoti o coi valori di prima.
    // È il server a dire se un dato è scritto male, con la stessa regola del PDF.
    if ((progetto as { pdf_vendita_con_condizioni?: boolean | null }).pdf_vendita_con_condizioni === false
      || await contrattoConCampi(progetto as unknown as Parameters<typeof contrattoConCampi>[0])) {
      // Il disegno dei pannelli sul tetto, l'orientamento e l'inclinazione arrivano dalla chiamata, non dal
      // progetto: senza, il documento rigenerato perderebbe la vista dall'alto che il cliente ha già visto.
      const tetto = progetto as {
        layout_tetto?: unknown; azimut_tetto?: number | string | null; inclinazione_tetto?: number | null;
      };
      const { error } = await supabase.functions.invoke("fv-genera-pdf", {
        body: {
          progetto_id: progetto.id,
          tipo: "vendita",
          con_condizioni: true,
          layout_pannelli: Array.isArray(tetto.layout_tetto) ? tetto.layout_tetto : null,
          azimut: tetto.azimut_tetto != null ? etichettaAzimut(Number(tetto.azimut_tetto)) : null,
          inclinazione_tetto: tetto.inclinazione_tetto ?? null,
        },
      });
      if (error) {
        // La funzione dice cosa non va nel contratto: è quello che serve a chi sta mandando in firma.
        const corpo = await (error as { context?: Response }).context?.clone?.().json().catch((): null => null) as { error?: string } | null | undefined;
        if (corpo?.error?.startsWith("Nel contratto c'è un dato")) throw new Error(corpo.error);
        throw new Error("Il preventivo da firmare va rigenerato con le condizioni contrattuali, e la generazione non è riuscita. Riprova.");
      }
      await queryClient.invalidateQueries({ queryKey: ["fv", "progetto"] });
    }
    const res = await richiediFirma.mutateAsync({
      tipo_documento: "fv",
      documento_id: progetto.id,
      tipo_firmatario: String(progetto.archetipo ?? "").startsWith("privato") ? "b2c" : "b2b",
      signer_email: params.recipientEmail,
      signer_name: params.recipientName,
      signer_phone: params.recipientPhone,
      scadenza_giorni: params.expiresDays,
      note: params.customMessage,
    });
    setFirmaRichiestaId(progetto.id);
    void queryClient.invalidateQueries({ queryKey: ["fv-firme-richieste"] });
    return { signature_link: res.firma_link };
  };

  const [scaricando, setScaricando] = useState<string | null>(null);
  const [scaricato, setScaricato] = useState(0);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-20 text-slate-500">
        <Loader2 className="h-5 w-5 animate-spin mr-2" />
        {t("Caricamento progetto…")}
      </div>
    );
  }

  if (!progetto) {
    return (
      <div className="max-w-xl mx-auto mt-8 px-4">
        <FvCard>
          <div className="py-10 text-center space-y-3">
            <Sun className="h-12 w-12 mx-auto text-slate-400" />
            <p className="font-semibold text-slate-900">{t("Progetto non trovato")}</p>
            <Button asChild variant="outline">
              <Link to="/azienda/marketing/fotovoltaico">{t("Torna alla lista")}</Link>
            </Button>
          </div>
        </FvCard>
      </div>
    );
  }

  // Una bozza si apre per lavorarci, da qualunque collegamento si arrivi. Si aspetta la lettura fresca:
  // appena emesso, quella vecchia direbbe ancora «bozza» e riporterebbe indietro.
  const pagina = linkFotovoltaico(progetto.id, progetto.stato, canManagePreventivo && permissions.canEditMarketingOpportunities && !permissions.solaLettura);
  if (!isFetching && pagina.endsWith("/modifica")) return <Navigate to={pagina} replace />;

  const stato = STATI_LABEL[progetto.stato as keyof typeof STATI_LABEL] ?? STATI_LABEL.bozza;
  const disegnoTetto = leggiDisegnoCommerciale(progetto.layout_overlay);
  const fotoTetto = disegnoTetto?.mappa?.fotoSolar;
  const verificaTetto = disegnoTetto ? statoMisureFv(disegnoTetto) : null;
  const formatEur = (n: number | null | undefined, frac = 0) =>
    n == null
      ? "—"
      : `€ ${Number(n).toLocaleString(intlCampo(), {
          minimumFractionDigits: frac,
          maximumFractionDigits: frac,
        })}`;
  const formatPct = (n: number | null | undefined, frac = 1) =>
    n == null ? "—" : `${(Number(n) * 100).toFixed(frac)}%`;

  // Chi ha firmato su carta non ha una copia firmata online: si apre il documento normale, la
  // scansione caricata sta nel riquadro del contratto firmato.
  const firmatoOnline = haCopiaFirmataOnline(progetto as { stato?: string | null; firma_modo?: string | null });
  const nomeCliente = clienteDelProgetto(progetto);
  const giorniValidita = giorniValiditaFv(progetto.modello_snapshot, modelloAzienda);

  const handleScarica = async (
    path: string | null,
    tipo: string,
    options?: { autoPrint?: boolean },
  ) => {
    if (!path) {
      toast.error(t("Il documento non è ancora pronto: apri il preventivo e premi «Genera ed emetti preventivo»."));
      return;
    }
    setScaricando(tipo);
    try {
      if (firmatoOnline && tipo === "vendita") {
        const file = await pdfFirmatoPreventivo({ companyId: progetto.company_id, progettoId: progetto.id, tipo: "fv" });
        if (!file) throw new Error("La copia firmata non è disponibile. Riprova senza rigenerare il documento.");
        await scaricaCopiaPdf(file);
        return;
      }
      const { data, error } = await supabase.storage
        .from("fv-progetti")
        .createSignedUrl(path, 300);
      if (error) throw error;
      const isHtml = path.toLowerCase().endsWith(".html");
      if (isHtml) {
        // Supabase Storage serve .html con Content-Type: text/plain → raw source nel browser.
        // Fix: scarica il contenuto, crea un Blob con type text/html e apri via objectURL.
        const res = await fetch(data.signedUrl);
        if (!res.ok) throw new Error("Errore download preventivo");
        let htmlContent = await res.text();
        const pagineSchede = await costruisciPagineSchedeTecniche((componenti ?? []).map(c => c.articolo_id), progetto.company_id,kitId);
        htmlContent = inserisciPagineSchede(htmlContent, pagineSchede);
        if (options?.autoPrint) await stampaPreventivoNativo(htmlContent, "Preventivo-" + progetto.numero);
        else { setAnteprimaVendita(tipo === "vendita"); setAnteprimaHtml(htmlContent); }
      } else {
        const a = document.createElement("a");
        a.href = data.signedUrl;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.click();
      }
    } catch (e) {
      toast.error(messaggioErrore(e));
    } finally {
      setScaricando(null);
    }
  };

  // La stampa nativa conserva testo e grafici del documento emesso e delle schede tecniche.
  const handleScaricaPdf = async (path: string | null, tipo: string, formato?:FormatoFv) => {
    if (!path) {
      toast.error(t("Il documento non è ancora pronto: apri il preventivo e premi «Genera ed emetti preventivo»."));
      return;
    }
    setScaricando(tipo);
    const tid = toast.loading(t("Preparazione stampa…"));
    try {
      if (firmatoOnline) {
        const file = await pdfFirmatoPreventivo({ companyId: progetto.company_id, progettoId: progetto.id, tipo: "fv" });
        if (!file) throw new Error("La copia firmata non è disponibile. Riprova senza rigenerare il documento.");
        if (!await scaricaCopiaPdf(file)) { toast.dismiss(tid); return; }
        toast.success(t("Copia firmata scaricata"), { id: tid });
        return;
      }
      const { data, error } = await supabase.storage
        .from("fv-progetti")
        .createSignedUrl(path, 300);
      if (error) throw error;
      const res = await fetch(data.signedUrl);
      if (!res.ok) throw new Error("Recupero preventivo fallito.");
      const html = await res.text();
      if(formato){
        await stampaPreventivoNativo(estrattoFotovoltaico(html,formato),"Estratto-"+formato+"-"+progetto.numero);
        if (formato !== "tecnica") setScaricato((n) => n + 1);
        toast.success(t("Estratto indicativo. Per la firma si usa il documento completo."),{id:tid});
        return;
      }
      // Gli allegati autorizzati devono esserci tutti, come nella copia da firmare.
      const articoloIds = (componenti ?? []).map((c) => (c as { articolo_id?: string | null }).articolo_id);
      const pagineSchede = await costruisciPagineSchedeTecniche(articoloIds, progetto.company_id,kitId);
      const finale = inserisciPagineSchede(html, pagineSchede);
      await stampaPreventivoNativo(finale, `Preventivo-${progetto?.numero ?? "FV"}`);
      toast.success(
        t("Nella finestra di stampa scegli “Salva come PDF”: il file sarà identico all'anteprima."),
        { id: tid, duration: 7000 },
      );
      setScaricato((n) => n + 1);
    } catch (e) {
      toast.error(
        t("Stampa PDF fallita: {errore}", { errore: messaggioErrore(e) }),
        { id: tid },
      );
    } finally {
      setScaricando(null);
    }
  };

  const handleElimina = async () => {
    if (!confirm(t("Annullare questo progetto?"))) return;
    try {
      await elimina.mutateAsync(progetto.id);
      navigate("/azienda/marketing/preventivi");
    } catch (e) {
      toast.error(messaggioErrore(e));
    }
  };

  const progettoApribile = progetto.stato !== "firmato" && progetto.stato !== "annullato";
  const puoAnnullare = canManagePreventivo && progetto.stato !== "firmato";
  const puoRichiedereFirma = canManagePreventivo && progetto.stato === "emesso";
  return (
    <div className="min-h-screen bg-slate-50">
      <FvAnteprimaDocumento html={anteprimaHtml} numero={progetto.numero} onClose={() => setAnteprimaHtml(null)}
        onPrint={() => { if (anteprimaHtml) void stampaPreventivoNativo(anteprimaHtml, "Preventivo-" + progetto.numero).then(() => { if (anteprimaVendita) setScaricato((n) => n + 1); }).catch(e => toast.error(e instanceof Error ? e.message : t("Stampa non disponibile"))); }}
        loading={scaricando !== null}/>
      <FvIntestazioneProgetto titolo={progetto.titolo} numero={progetto.numero} indirizzo={progetto.indirizzo}
        stato={<FvChip variant={stato.variant}>{t(stato.label)}</FvChip>}
        azioni={<>
              {((progettoApribile && progetto.pdf_vendita_url) || puoAnnullare || puoRichiedereFirma) && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="icon" className="size-11 lg:hidden" aria-label={t("Altre azioni progetto")}>
                      <MoreHorizontal aria-hidden="true" className="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="[&_[role=menuitem]]:min-h-11">
                    {progettoApribile && progetto.pdf_vendita_url && (
                      <DropdownMenuItem disabled={scaricando === "header-pdf"}
                        onSelect={() => void handleScaricaPdf(progetto.pdf_vendita_url, "header-pdf")}>
                        <Download className="mr-2 size-4" />{t("Scarica PDF")}
                      </DropdownMenuItem>
                    )}
                    {puoRichiedereFirma && progettoApribile && (
                      <DropdownMenuItem asChild>
                        <Link to={`/azienda/marketing/fotovoltaico/${progetto.id}/modifica`}>
                          <Pencil className="mr-2 size-4" />{t("Apri progetto")}
                        </Link>
                      </DropdownMenuItem>
                    )}
                    {puoAnnullare && (
                      <DropdownMenuItem className="text-destructive focus:text-destructive" onSelect={() => void handleElimina()}>
                        <Trash2 className="mr-2 size-4" />{t("Annulla progetto")}
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
              {progetto.pdf_vendita_url && (
                <Button
                  onClick={() => handleScaricaPdf(progetto.pdf_vendita_url, "header-pdf")}
                  disabled={scaricando === "header-pdf"}
                  className={cn("min-h-11 border border-slate-300 bg-white text-slate-900 hover:bg-slate-50", progettoApribile && "max-lg:hidden")}
                >
                  {scaricando === "header-pdf" ? (
                    <Loader2 className="h-4 w-4 mr-1.5 animate-spin" />
                  ) : (
                    <Download className="h-4 w-4 mr-1.5" />
                  )}
                  {t("Scarica PDF")}
                </Button>
              )}
              {progettoApribile && (
                <Button
                  asChild
                  className={cn("bg-gradient-to-br from-orange-500 to-eic-amber hover:from-orange-600 hover:to-orange-500 text-white shadow border-0 max-lg:min-h-11", puoRichiedereFirma && "max-lg:hidden")}
                >
                  <Link to={`/azienda/marketing/fotovoltaico/${progetto.id}/modifica`}>
                    <Pencil className="h-4 w-4 mr-1.5" /> {progetto.stato === "emesso" ? t("Apri progetto") : t("Modifica")}
                  </Link>
                </Button>
              )}
              {puoAnnullare && (
                <Button
                  variant="outline"
                  onClick={handleElimina}
                  className="border-slate-300 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 max-lg:hidden"
                  aria-label={t("Annulla progetto")}
                >
                  <Trash2 className="h-4 w-4 mr-1.5 max-sm:mr-0" /> <span className="max-sm:hidden">{t("Annulla")}</span>
                </Button>
              )}
              {puoRichiedereFirma && demoFv && user && <SimulaFirmaFv
                key={progetto.id + progetto.pdf_vendita_url}
                companyId={progetto.company_id} progettoId={progetto.id} utente={user.id}
                abilitato={canManagePreventivo} modello={progetto.numero}
                cliente={nomeCliente ?? ""}
                email={progetto.cliente_email ?? ""} totale={Number(progetto.prezzo_vendita_iva_inclusa)}
                iva={(progetto as {iva_aliquota?:unknown}).iva_aliquota}
                giorni={giorniValidita}
                conCondizioni={(progetto as {pdf_vendita_con_condizioni?:boolean}).pdf_vendita_con_condizioni===true}
                leggi={async()=>{
                  const path=progetto.pdf_vendita_url;
                  if(!path?.startsWith(progetto.company_id+"/"+progetto.id+"/") || !path.endsWith("-vendita.html")) throw Error();
                  const {data,error}=await supabase.storage.from("fv-progetti").createSignedUrl(path,120);
                  if(error) throw error;
                  const response=await fetch(data.signedUrl);
                  if(!response.ok) throw Error();
                  return response.text();
                }} />}
              {puoRichiedereFirma && !demoFv && (
                <Button
                  onClick={() => setFirmaOpen(true)}
                  className="min-h-11 bg-orange-50 text-orange-800 hover:bg-orange-100 border border-orange-200"
                >
                  <FileSignature className="h-4 w-4 mr-1.5" /> {t("Richiedi firma")}
                </Button>
              )}
              <SendSignatureDialog
                open={!demoFv && firmaOpen && puoRichiedereFirma}
                onOpenChange={setFirmaOpen}
                clientEmail={progetto.cliente_email ?? null}
                clientName={nomeCliente}
                clientPhone={progetto.cliente_telefono}
                quoteNumber={progetto.numero}
                validityDays={giorniValidita}
                onSend={handleSendFirma}
                isSending={richiediFirma.isPending}
              />
        </>} conversione={<>
        {progetto.id && (
          <ConvertiInCommessaCard
            modulo="fv"
            progettoId={progetto.id}
            firmaInAttesa={firmaInAttesa}
            ordineId={(progetto as { ordine_id?: string | null }).ordine_id ?? null}
            bloccoMotivo={
              !canManagePreventivo
                ? t("Serve il permesso di gestire i preventivi.")
                : (importoPreventivoFv(progetto as ImportoPreventivoFvInput) ?? 0) <= 0
                  ? t("Il preventivo non ha ancora un prezzo di vendita.")
                  : null
            }
            onConvertito={() => queryClient.invalidateQueries({ queryKey: ["fv", "progetto", progetto.company_id, progetto.id] })}
            codice={progetto.numero}
            clientName={nomeCliente}
          />
        )}
        </>}/>

      <div className="max-w-[1400px] mx-auto px-4 sm:px-8 py-6 space-y-5 max-sm:space-y-3 max-sm:py-3">
        {progettoApribile && canManagePreventivo && !permissions.solaLettura &&
          <FaseCommerciale companyId={progetto.company_id} id={progetto.id} modulo="fv" status={firmaInAttesa ? "inviata" : statoDocumentoFv(progetto.stato, firmeFv?.get(progetto.id), firmaIgnota)} />}
        {scaricato > 0 && progettoApribile && canManagePreventivo &&
          <ChiediSeInviato companyId={progetto.company_id} id={progetto.id} modulo="fv" cliente={nomeCliente} titolo={`Preventivo ${progetto.numero ?? ""}`.trim()} scaricato={scaricato}
            statoDocumento={firmaInAttesa ? "inviata" : statoDocumentoFv(progetto.stato, firmeFv?.get(progetto.id), firmaIgnota)} />}
        {/* KPI cards */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 max-sm:gap-2">
          <FvKpi
            label={t("Potenza")}
            value={progetto.potenza_kwp != null ? Number(progetto.potenza_kwp).toLocaleString(intlCampo(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "—"}
            unit="kWp"
            variant="orange"
          />
          <FvKpi
            label={t("Investimento")}
            value={
              // Col prezzo a corpo non ancora ricalcolato qui c'era 0 €.
              importoPreventivoFv(progetto as ImportoPreventivoFvInput) != null
                ? Number(importoPreventivoFv(progetto as ImportoPreventivoFvInput)).toLocaleString(intlCampo(), {
                    minimumFractionDigits: 2, maximumFractionDigits: 2,
                  })
                : "—"
            }
            unit="€"
          />
          <FvKpi
            label={t("Rientro")}
            value={progetto.payback_anni == null ? "—" : Number(progetto.payback_anni).toLocaleString(intlCampo(), { maximumFractionDigits: 1 })}
            unit={t("anni")}
            variant="green"
          />
          <FvKpi
            label={t("Risparmio anno 1")}
            value={
              progetto.risparmio_anno1 != null
                ? Number(progetto.risparmio_anno1).toLocaleString(intlCampo(), {
                    minimumFractionDigits: 2, maximumFractionDigits: 2,
                  })
                : "—"
            }
            unit="€"
            variant="green"
          />
        </div>

        {/* Capienza warning */}
        {progetto.capienza_irpef_warning && (
          <FvCallout
            variant="error"
            title={t("Capienza IRPEF da verificare")}
            icon={<AlertTriangle className="h-4 w-4" />}
          >
            {progetto.capienza_irpef_warning}
          </FvCallout>
        )}

        <Tabs defaultValue="riepilogo">
          {/* Telefono: le quattro schede coi nomi corti stanno in una riga. */}
          <TabsList className="bg-white border border-slate-200 rounded-xl p-1 max-sm:grid max-sm:w-full max-sm:grid-cols-4">
            <TabsTrigger value="riepilogo" className="max-sm:px-1 max-sm:text-xs">{t("Riepilogo")}</TabsTrigger>
            <TabsTrigger value="componenti" className="max-sm:px-1 max-sm:text-xs">{t("Componenti")}<span className="max-sm:hidden"> ({componenti.length})</span></TabsTrigger>
            <TabsTrigger value="calcolo" className="max-sm:px-1 max-sm:text-xs">{t("Calcolo")}<span className="max-sm:hidden"> {t("finanziario")}</span></TabsTrigger>
            <TabsTrigger value="allegati" className="max-sm:px-1 max-sm:text-xs">{t("Preventivo")}</TabsTrigger>
          </TabsList>

          {/* TAB Riepilogo */}
          <TabsContent value="riepilogo" className="mt-4">
            <div className="grid md:grid-cols-2 gap-4">
              <FvCard title={t("Cliente e immobile")}>
                <Row label={t("Archetipo")} value={FV_ARCHETIPI_LABEL[progetto.archetipo as FvArchetipo] ?? progetto.archetipo} />
                <Row label={t("Indirizzo")} value={progetto.indirizzo} />
                <Row
                  label={t("Comune")}
                  value={`${progetto.comune ?? "—"} (${progetto.provincia ?? "—"})`}
                />
                <Row label={t("Tipologia")} value={progetto.tipologia_immobile ?? "—"} />
                <Row label={t("Prima casa")} value={progetto.prima_casa ? "Sì" : "No"} />
                <Row
                  label={t("Superficie")}
                  value={
                    progetto.superficie_immobile_mq != null
                      ? `${progetto.superficie_immobile_mq} m²`
                      : "—"
                  }
                />
              </FvCard>
              <FvCard title={t("Consumi")}>
                <Row
                  label={t("Consumo annuo")}
                  value={
                    progetto.consumo_annuo_kwh != null
                      ? `${progetto.consumo_annuo_kwh.toLocaleString(intlCampo())} kWh`
                      : "—"
                  }
                />
                <Row
                  label={t("Costo €/kWh")}
                  value={
                    progetto.costo_kwh_attuale != null
                      ? `€ ${Number(progetto.costo_kwh_attuale).toFixed(3)}`
                      : "—"
                  }
                />
                <Row label={t("Tariffa")} value={progetto.tariffa_tipo ?? "—"} />
                <Row label={t("Profilo")} value={progetto.profilo_consumo ?? "—"} />
                <Row
                  label="ISEE"
                  value={progetto.isee != null ? formatEur(progetto.isee) : "—"}
                />
                <Row
                  label={t("Reddito dichiarato")}
                  value={
                    progetto.reddito_annuo_dichiarato != null
                      ? formatEur(progetto.reddito_annuo_dichiarato)
                      : "—"
                  }
                />
              </FvCard>
              <FvCard title={t("Tetto e impianto")}>
                <Row label={t("Fonte della produzione")} value={progetto.fonte_dati_tetto === "pvgis" ? fontePvgis(progetto.qualita_dati_tetto) : progetto.fonte_dati_tetto === "solar_api" ? "Google Solar" : "Stima manuale"} />
                <Row label={t("Foto del tetto")} value={fotoTetto ? "Google Solar" : disegnoTetto?.mappa ? "Google Maps" : "Non prevista"} />
                {fotoTetto && <><Row label={t("Data della foto")} value={new Date(`${fotoTetto.data}T12:00:00`).toLocaleDateString(intlCampo())} /><Row label={t("Qualità della foto")} value={`${({ HIGH: "Alta", MEDIUM: "Media", BASE: "Base" })[fotoTetto.qualita]} · ${Math.round(fotoTetto.risoluzione * 100)} cm/pixel`} /></>}
                {verificaTetto && <Row label={t("Misure del tetto")} value={verificaTetto.confermata ? "Confrontate con il rilievo" : "Indicative, da verificare"} />}
                <Row
                  label={t("Ore sole annue")}
                  value={
                    progetto.ore_sole_annue != null
                      ? `${progetto.ore_sole_annue} h`
                      : "—"
                  }
                />
                <Row
                  label={t("Pannelli installati")}
                  value={
                    progetto.numero_pannelli_scelti != null
                      ? `${progetto.numero_pannelli_scelti}`
                      : "—"
                  }
                />
                <Row
                  label={t("Accumulo")}
                  value={
                    progetto.con_accumulo
                      ? progetto.capacita_accumulo_kwh != null
                        ? `${progetto.capacita_accumulo_kwh} kWh`
                        : "Sì"
                      : "No"
                  }
                />
                <Row label={t("Wallbox")} value={progetto.con_wallbox ? "Sì" : "No"} />
                <Row label={t("Ottimizzatori")} value={progetto.con_ottimizzatori ? "Sì" : "No"} />
              </FvCard>
              <FvCard title={t("Risultati finanziari")}>
                <Row
                  label={t("Produzione anno 1")}
                  value={
                    progetto.produzione_annua_kwh != null
                      ? `${Number(progetto.produzione_annua_kwh).toLocaleString(intlCampo())} kWh`
                      : "—"
                  }
                />
                <Row label={t("Autoconsumo")} value={formatPct(progetto.autoconsumo_pct)} />
                <Row label={t("Guadagno netto 25 anni")} value={formatEur(progetto.npv_25_anni)} />
                <Row label={t("Rendimento annuo")} value={formatPct(progetto.irr_pct, 2)} />
                <Row
                  label={t("CO₂ evitata")}
                  value={
                    progetto.co2_evitata_25_anni_kg != null
                      ? `${progetto.co2_evitata_25_anni_kg.toLocaleString(intlCampo())} kg`
                      : "—"
                  }
                />
                {isAdmin && (
                  <>
                    <Row
                      label={t("Costo netto")}
                      value={formatEur(progetto.costo_totale_netto)}
                      muted
                    />
                    <Row
                      label={t("Margine €")}
                      value={formatEur(progetto.margine_eur)}
                      muted
                    />
                    <Row
                      label={t("Margine %")}
                      value={formatPct(progetto.margine_pct)}
                      muted
                    />
                  </>
                )}
              </FvCard>
            </div>
          </TabsContent>

          {/* TAB Componenti */}
          <TabsContent value="componenti" className="mt-4">
            <FvCard compact>
              <div className="hidden md:block overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-slate-50 hover:bg-slate-50">
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                        {t("Categoria")}
                      </TableHead>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                        {t("Descrizione")}
                      </TableHead>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-600">
                        {t("Marca/Modello")}
                      </TableHead>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-600 text-right">
                        {t("Qta")}
                      </TableHead>
                      {isAdmin && (
                        <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-600 text-right">
                          {t("Netto")}
                        </TableHead>
                      )}
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-600 text-right">
                        {t("Vendita")}
                      </TableHead>
                      <TableHead className="text-[11px] font-semibold uppercase tracking-wider text-slate-600 text-right">
                        {t("Tot. vendita")}
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {componenti.length === 0 && (
                      <TableRow>
                        <TableCell
                          colSpan={isAdmin ? 7 : 6}
                          className="text-center py-6 text-slate-500"
                        >
                          {t("Nessun componente.")}
                        </TableCell>
                      </TableRow>
                    )}
                    {componenti.map((c) => (
                      <TableRow key={c.id} className="hover:bg-orange-50/50">
                        <TableCell>
                          <FvChip variant="navy">{c.categoria}</FvChip>
                        </TableCell>
                        <TableCell>{c.descrizione}</TableCell>
                        <TableCell className="text-xs text-slate-500">
                          {c.marca ?? ""} {c.modello ?? ""}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{c.quantita ?? 1}</TableCell>
                        {isAdmin && (
                          <TableCell className="text-right tabular-nums text-slate-600">
                            {formatEur((Number(c.quantita) || 1) * (Number(c.prezzo_unitario_netto) || 0), 2)}
                          </TableCell>
                        )}
                        <TableCell className="text-right tabular-nums">
                          {formatEur(Number(c.prezzo_unitario_vendita) || 0, 2)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums font-semibold">
                          {formatEur((Number(c.quantita) || 1) * (Number(c.prezzo_unitario_vendita) || 0), 2)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {/* Mobile: una card per componente (niente tabella a 6-7 colonne) */}
              <div className="md:hidden space-y-2">
                {componenti.length === 0 ? (
                  <p className="py-6 text-center text-sm text-slate-500">{t("Nessun componente.")}</p>
                ) : componenti.map((c) => (
                  <div key={c.id} className="rounded-lg border border-slate-200 bg-white p-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <FvChip variant="navy">{c.categoria}</FvChip>
                        <p className="mt-1 font-medium text-sm leading-snug">{c.descrizione}</p>
                        {(c.marca || c.modello) && (
                          <p className="text-xs text-slate-500 leading-snug">{c.marca ?? ""} {c.modello ?? ""}</p>
                        )}
                      </div>
                      <p className="shrink-0 font-semibold text-sm tabular-nums">
                        {formatEur((Number(c.quantita) || 1) * (Number(c.prezzo_unitario_vendita) || 0), 2)}
                      </p>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-muted-foreground">
                      <span className="tabular-nums">{c.quantita ?? 1} × {formatEur(Number(c.prezzo_unitario_vendita) || 0, 2)}</span>
                      {isAdmin && (
                        <span className="tabular-nums">{t("netto € {valore}", { valore: ((Number(c.quantita) || 1) * (Number(c.prezzo_unitario_netto) || 0)).toLocaleString(intlCampo(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }) })}</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </FvCard>

            {(manodopera.length > 0 || servizi.length > 0) && (
              <div className="grid md:grid-cols-2 gap-4 mt-4">
                {manodopera.length > 0 && (
                  <FvCard title={t("Manodopera")}>
                    {manodopera.map((m) => (
                      <div
                        key={m.id}
                        className="flex justify-between text-sm py-1.5 border-b border-slate-100 last:border-0"
                      >
                        <span className="text-slate-700">
                          {m.descrizione}{" "}
                          <span className="text-slate-400 text-xs">({m.ore} h)</span>
                        </span>
                        <span className="tabular-nums font-semibold">
                          {formatEur((Number(m.ore) || 0) * (Number(m.tariffa_oraria_vendita) || 0), 2)}
                        </span>
                      </div>
                    ))}
                  </FvCard>
                )}
                {servizi.length > 0 && (
                  <FvCard title={t("Servizi e pratiche")}>
                    {servizi.map((s) => (
                      <div
                        key={s.id}
                        className="flex justify-between text-sm py-1.5 border-b border-slate-100 last:border-0"
                      >
                        <span className="text-slate-700">
                          {s.descrizione}
                          {Number(s.quantita ?? 1) !== 1 && <span className="text-slate-400 text-xs"> × {Number(s.quantita).toLocaleString(intlCampo())}</span>}
                        </span>
                        <span className="tabular-nums font-semibold">
                          {formatEur((Number(s.quantita ?? 1) || 0) * (Number(s.prezzo_vendita) || 0), 2)}
                        </span>
                      </div>
                    ))}
                  </FvCard>
                )}
              </div>
            )}
          </TabsContent>

          {/* TAB Calcolo finanziario */}
          <TabsContent value="calcolo" className="mt-4">
            <FvCard title={t("Incentivi applicati")}>
              {(progetto.incentivi_applicati ?? []).length === 0 && (
                <p className="text-sm text-slate-500">
                  {t("Nessun incentivo calcolato: apri il preventivo e rifai il conto.")}
                </p>
              )}
              <div className="space-y-2">
                {(progetto.incentivi_applicati ?? []).map((inc) => (
                  <div
                    key={inc.codice}
                    className="flex justify-between items-start gap-3 border-b border-slate-100 pb-2 last:border-0"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900">{inc.nome}</div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {inc.tipo} ·{" "}
                        {inc.durata_anni ? t("{durata_anni} anni", { durata_anni: String(inc.durata_anni ?? "") }) : t("una tantum")}
                      </div>
                    </div>
                    <div className="text-right text-orange-600 font-bold tabular-nums shrink-0">
                      {inc.importo_eur != null ? formatEur(inc.importo_eur) : t("Disponibile")}
                    </div>
                  </div>
                ))}
              </div>
            </FvCard>
          </TabsContent>

          {/* TAB Allegati / Preventivo */}
          <TabsContent value="allegati" className="mt-4">
            {progetto.stato!=="firmato"&&<FvAllegatiTecniciPreventivo kitId={kitId} companyId={progetto.company_id} articoloIds={(componenti??[]).map(c=>(c as {articolo_id?:string|null}).articolo_id)}/>}
            <FvCard title={t("Preventivo cliente professionale")}>
              {!progetto.pdf_vendita_url && (
                <>
                  {/* Telefono: una riga al posto della spiegazione. */}
                  <p className="text-[13px] text-muted-foreground sm:hidden">
                    {t("Il preventivo si genera all'ultimo passo del wizard.")}
                  </p>
                  <div className="max-sm:hidden">
                    <FvCallout
                      variant="info"
                      title={t("Anteprima non ancora generata")}
                      icon={<FileText className="h-4 w-4" />}
                    >
                      {t("Il documento non è ancora pronto: apri il preventivo e premi «Genera ed emetti preventivo».")}
                    </FvCallout>
                  </div>
                </>
              )}
              {progetto.pdf_vendita_url && (
                <>
                  {/* Telefono: la spiegazione parla di stampa e «Salva come PDF», che lì non ci sono. */}
                  <div className="max-sm:hidden">
                    <FvCallout variant="success" title={t("Preventivo pronto")}>
                      <strong>{t("Apri preventivo")}</strong> {t("mostra le pagine qui nell’app, con zoom e adattamento alla larghezza. La stampa comprende anche le schede tecniche abilitate: scegli “Salva come PDF” nella finestra del browser.")}
                    </FvCallout>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-3 mt-4 max-sm:mt-0">
                    <Button
                      onClick={() => handleScarica(progetto.pdf_vendita_url, "vendita")}
                      disabled={scaricando === "vendita"}
                      className="bg-gradient-to-br from-orange-500 to-eic-amber hover:from-orange-600 hover:to-orange-500 text-white border-0"
                    >
                      {scaricando === "vendita" ? (
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      ) : (
                        <FileText className="h-4 w-4 mr-2" />
                      )}
                      {t("Apri preventivo (anteprima)")}
                    </Button>
                    {progetto.stato!=="firmato"&&<DropdownMenu>
                      <DropdownMenuTrigger asChild><Button variant="outline" disabled={!!scaricando}>{t("Stampa estratto")}</Button></DropdownMenuTrigger>
                      <DropdownMenuContent>{(["rapida","commerciale","tecnica"] as const).map(f=><DropdownMenuItem key={f} onSelect={()=>void handleScaricaPdf(progetto.pdf_vendita_url,"estratto",f)}>{t({rapida:"Rapida",commerciale:"Commerciale",tecnica:"Tecnica"}[f])}</DropdownMenuItem>)}</DropdownMenuContent>
                    </DropdownMenu>}
                    {/* Solo questo scarica davvero: `handleScarica` apre in una
                        scheda, e aprire non è scaricare — quindi resta. */}
                    {!isMobile && (
                      <Button
                        variant="outline"
                        onClick={() => handleScaricaPdf(progetto.pdf_vendita_url, "vendita-print")}
                        disabled={scaricando === "vendita-print"}
                      >
                        {scaricando === "vendita-print" ? (
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        ) : (
                          <Download className="h-4 w-4 mr-2" />
                        )}
                        {t("Scarica PDF")}
                      </Button>
                    )}
                  </div>
                </>
              )}
              {isAdmin && (progetto.pdf_tecnico_url || progetto.pdf_mobile_url) && (
                <div className={`mt-6 pt-4 border-t border-slate-200 ${progetto.pdf_mobile_url ? "" : "max-sm:hidden"}`}>
                  <h4 className="text-sm font-semibold text-slate-900 mb-2">{t("Versioni alternative")}</h4>
                  <div className="space-y-2">
                    {isAdmin && progetto.pdf_tecnico_url && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleScarica(progetto.pdf_tecnico_url, "tecnico")}
                        className="w-full justify-start max-sm:hidden"
                        disabled={scaricando === "tecnico"}
                      >
                        {scaricando === "tecnico" ? (
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        ) : (
                          <Download className="h-4 w-4 mr-2" />
                        )}
                        {t("Versione tecnica interna (BOM + margini)")}
                      </Button>
                    )}
                    {progetto.pdf_mobile_url && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => handleScarica(progetto.pdf_mobile_url, "mobile")}
                        className="w-full justify-start"
                        disabled={scaricando === "mobile"}
                      >
                        {scaricando === "mobile" ? (
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        ) : (
                          <Download className="h-4 w-4 mr-2" />
                        )}
                        {t("Versione mobile / WhatsApp")}
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </FvCard>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}

function Row({
  label,
  value,
  muted,
  soloComputer,
}: {
  label: string;
  value: string | number;
  muted?: boolean;
  /** Dato tecnico (fonte e data delle immagini del tetto): sul telefono non serve. */
  soloComputer?: boolean;
}) {
  return (
    <div
      className={`flex justify-between items-baseline text-sm py-1.5 border-b border-slate-100 last:border-0 max-sm:gap-3 max-sm:py-1 max-sm:text-[13px] ${
        muted ? "text-slate-500" : ""
      } ${soloComputer ? "max-sm:hidden" : ""}`}
    >
      <span className="text-slate-600">{label}</span>
      <span className={`font-semibold tabular-nums ${muted ? "" : "text-slate-900"}`}>
        {String(value)}
      </span>
    </div>
  );
}
