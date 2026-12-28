/**
 * Le azioni di un preventivo «classico» dentro il suo popup (25/12/2026).
 *
 * Prima stavano in una pagina a parte (QuoteDetail): il titolare ha chiesto di toglierla. Un preventivo si crea e si
 * modifica nella pagina di creazione; per guardarlo, mandarlo o farne una commessa basta il popup dell'elenco.
 * Permessi, invio, firma e «una commessa sola per preventivo» sono gli stessi della pagina di prima.
 */
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Copy, GitBranch, HardHat, Loader2, MessageCircle, MoreHorizontal, Package, Pencil, Send, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { azioneNegata } from "@/lib/authorization/consultazioniAccess";
import { useFeatureAccess } from "@/hooks/useFeatureAccess";
import { useSignatureActions } from "@/hooks/useSignatureActions";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { queryKeys } from "@/lib/queryKeys";
import { messaggioErrore } from "@/lib/messaggioErrore";
import { eRigaDiModulo } from "@/lib/moduli/quoteBridge";
import { preventivoInviabile, preventivoModificabile } from "@/lib/quoteStatus";
import { duplicaPreventivo } from "@/lib/quotes/duplicaPreventivo";
import { convertiPreventivoInCantiere } from "@/lib/quotes/convertiPreventivoInCantiere";
import { avvisoSchedeNonAllegate } from "@/lib/quotes/allegatiPreventivo";
import { messaggioDaErroreFirma } from "@/lib/preventivi/offertaPubblica";
import { separaVoci } from "../../../../supabase/functions/_shared/destinazioneVocePreventivo";
import { PulsanteCreaConSilvio } from "@/components/silvio-commessa/PulsanteCreaConSilvio";
import { CompanyWhatsappContactAction } from "@/components/whatsapp-locale/CompanyWhatsappContactAction";
import { fetchQuotePdf } from "@/lib/preventivi/quotePdfDownload";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { QuoteConversionSummary } from "./QuoteConversionSummary";
import { SendSignatureDialog } from "./SendSignatureDialog";
import { usePreventivoClassico, useVociClassico } from "./datiPreventivoClassico";

interface Props {
  id: string;
  /** Lo stato con cui il preventivo compare nell'elenco: se il documento è andato avanti, l'elenco si rilegge. */
  statoElenco: string | null;
  /** Aperto da un link «invia»: la finestra d'invio è già lì. */
  apriInvio?: boolean;
  /** Chiede conferma se nel popup c'è una nota non salvata. */
  possoUscire: () => boolean;
  chiudi: () => void;
  /** Un'altra versione è già una commessa: da questa non ne nasce una seconda. */
  serieInCommessa?: boolean;
}

export function AzioniPreventivoClassico({ id, statoElenco, apriInvio = false, possoUscire, chiudi, serieInCommessa = false }: Props) {
  const t = useT();
  const navigate = useNavigate();
  const { effectiveCompany } = useAuth();
  // Creare o aprire la commessa è la parte Cantieri: chi lavora solo in Marketing & Vendita
  // non vede questi pulsanti, che lo porterebbero su pagine negate (25/09/2026).
  const permessi = usePermissions();
  const accessoAnalisi = useFeatureAccess("preventivi_analisi_costi");
  const puoCreareCommessa = permessi.isAdmin || permessi.canEditOrders;
  const puoVedereCommessa = permessi.isAdmin || permessi.canViewOrders;
  // Mandare il preventivo al cliente (PDF, firma, link) lo cambia: serve poterlo modificare, non solo
  // vederlo; send-quote-signature lo rifiuta comunque (26/09/2026).
  const puoInviare = permessi.canEditPreventivi && !azioneNegata(permessi, "can_view_preventivi.4");
  const queryClient = useQueryClient();
  const [sendDialogOpen, setSendDialogOpen] = useState(apriInvio);
  const [converting, setConverting] = useState(false);
  const [conversionOpen, setConversionOpen] = useState(false);
  const [duplicando, setDuplicando] = useState(false);
  const { sendForSignature, openWhatsApp, copySignatureLink } = useSignatureActions(id);
  const companyId = effectiveCompany?.id;
  const rileggiElenco = (): void => void queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("unified-prev") });

  const handleConvertToCantiere = async () => {
    if (!id) return;
    setConverting(true);
    try {
      const esito = await convertiPreventivoInCantiere(id, quote?.version);
      queryClient.invalidateQueries({ queryKey: queryKeys.quotes.detail(id) });
      queryClient.invalidateQueries({ queryKey: queryKeys.quotes.linkedOrder(id) });
      // La commessa c'è ma le righe no: dirlo, non «convertito con successo» davanti a una commessa vuota.
      if (esito.avviso) {
        toast.warning(t("Commessa creata, ma non completa"), { description: esito.avviso, duration: 12000 });
      } else {
        toast.success(t("Preventivo convertito in cantiere con successo!"));
      }
      navigate(`/azienda/ordini/${esito.orderId}`);
    } catch (e: unknown) {
      toast.error("Errore conversione: " + (e instanceof Error ? e.message : "Errore durante la conversione"));
    } finally {
      setConverting(false);
    }
  };

  // Invio semplice: email col PDF allegato, senza flusso firma OTP.
  const [inviandoPdf, setInviandoPdf] = useState(false);
  const inviaPdfSemplice = async (email: string | null, validityDays?: number | null) => {
    if (!id || !email || inviandoPdf) return;
    setInviandoPdf(true);
    try {
      const { data, error } = await supabase.functions.invoke("send-quote-signature", {
        body: { quote_id: id, mode: "solo_pdf", expires_days: validityDays ?? undefined },
      });
      if (error) throw new Error(await messaggioDaErroreFirma(error, "Riprova tra qualche istante."));
      if (!data?.success) throw new Error(data?.error ?? "Invio non riuscito");
      toast.success(t("Preventivo inviato in PDF"), { description: t("Email con allegato mandata a {email}.", { email: String(email ?? "") }) });
      queryClient.invalidateQueries({ queryKey: ["preventivo-invii"] });
      queryClient.invalidateQueries({ queryKey: ["hub-documento"] });
      queryClient.invalidateQueries({ queryKey: queryKeys.quotes.detail(id) });
    } catch (e) {
      toast.error(t("Invio non riuscito"), { description: messaggioErrore(e) });
    } finally {
      setInviandoPdf(false);
    }
  };

  const [confermaCestino, setConfermaCestino] = useState(false);
  const [cestinando, setCestinando] = useState(false);
  const spostaNelCestino = async () => {
    if (!id || !companyId || cestinando) return;
    setCestinando(true);
    try {
      const { data, error } = await supabase
        .from("quotes")
        .update({ deleted_at: new Date().toISOString() })
        .eq("id", id)
        .eq("company_id", companyId)
        .is("deleted_at", null)
        .select("id");
      if (error) throw error;
      if (!data?.length) throw new Error("Preventivo già nel cestino o permessi insufficienti.");
      queryClient.invalidateQueries({ queryKey: queryKeys.quotes.all });
      rileggiElenco();
      toast.success(t("Preventivo spostato nel cestino"), { description: t("Recuperabile dal Cestino per 30 giorni.") });
      chiudi();
    } catch (e) {
      toast.error(t("Non sono riuscito a spostarlo nel cestino"), {
        description: messaggioErrore(e),
      });
    } finally {
      setCestinando(false);
      setConfermaCestino(false);
    }
  };

  // La revisione nasce bozza e si apre subito nella pagina di creazione.
  const nuovaRevisione = async () => {
    if (!id || !companyId || duplicando) return;
    setDuplicando(true);
    try {
      const { id: nuovoId, nonAllegate, analisiNonCopiata } = await duplicaPreventivo(id, companyId, {
        comeRevisione: true,
        conAnalisiCosti: accessoAnalisi.accessLevel === "enabled" && permessi.canViewCosts && permessi.canViewMargins && permessi.canEditPreventivi,
      });
      const titolo = t("Nuova revisione creata");
      const avviso = avvisoSchedeNonAllegate(nonAllegate);
      if (avviso) {
        toast.warning(`${titolo}: ${avviso.conteggio}`, { description: avviso.descrizione, duration: 10000 });
      } else {
        toast.success(titolo, {
          description: t("La revisione parte in bozza, agganciata a questo preventivo."),
        });
      }
      if (analisiNonCopiata) toast.warning(t("La revisione è stata creata. L’analisi costi è disponibile sull’originale."));
      navigate(`/azienda/marketing/preventivi/${nuovoId}/modifica`);
    } catch (e) {
      toast.error(t("Operazione non riuscita"), {
        description: messaggioErrore(e),
      });
    } finally {
      setDuplicando(false);
    }
  };

  const { data: quote } = usePreventivoClassico(id, companyId);
  const { data: items = [], isFetching: loadingItems, isError: itemsError } = useVociClassico(id);

  // Back-link: la commessa generata da questo preventivo (orders.quote_id = id).
  // Rende bidirezionale il legame preventivo↔commessa (prima solo commessa→preventivo).
  // Sta dietro la guardia «una commessa sola» (i due pulsanti sotto): la legge sempre fresca, a ogni apertura del
  // popup. L'app tiene le query fresche 5 minuti, e «Crea commessa (rivedi)» non cambia lo stato del preventivo:
  // con la copia in cache si tornava qui entro 5 minuti, si rivedevano i pulsanti e si faceva una seconda commessa.
  const { data: linkedOrder, isFetching: controlloCommessa } = useQuery({
    queryKey: queryKeys.quotes.linkedOrder(id),
    enabled: !!id,
    staleTime: 0,
    refetchOnMount: "always",
    queryFn: async () => {
      const { data, error } = await supabase
        .from("orders")
        .select("id, order_code, deleted_at")
        .eq("quote_id", id!)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });

  // Il cliente ha aperto o firmato mentre il popup è aperto, o l'invio è appena partito: l'elenco lo deve sapere.
  const statoVero = quote?.status ?? null;
  useEffect(() => {
    if (statoVero && statoVero !== statoElenco) void queryClient.invalidateQueries({ queryKey: ["unified-prev-quotes", companyId] });
  }, [statoVero, statoElenco, companyId, queryClient]);

  if (!quote) return null;

  const rigaDiModulo = eRigaDiModulo(quote.source);
  const puoModificare = preventivoModificabile(quote.status) && !rigaDiModulo && permessi.canEditPreventivi;
  const puoMandare = preventivoInviabile(quote.status) && puoInviare && !rigaDiModulo;
  const daTrasformare = quote.status === "accettata" && !rigaDiModulo && puoCreareCommessa && !linkedOrder && !serieInCommessa;
  const vai = (percorso: string) => { if (possoUscire()) navigate(percorso); };
  const modificaPercorso = `/azienda/marketing/preventivi/${id}/modifica`;

  return (
    <>
      <CompanyWhatsappContactAction companyId={companyId} context={{ type: "quote", id: quote.id }} recipientLabel={quote.client_name || t("Cliente del preventivo")} recipientPhone={quote.client_phone} initialText={`Buongiorno, in merito al preventivo ${quote.quote_number || ""}.`} canSend={puoInviare} document={{
              name: `Preventivo-${quote.quote_number || quote.id}.pdf`,
              generate: async () => {
                const { data: pdf, error } = await supabase.functions.invoke("generate-quote-pdf", { body: { quote_id: quote.id } });
                if (error) throw error;
                return fetchQuotePdf(pdf?.signed_url);
              },
            }} compact />

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" aria-label={t("Altre azioni")} disabled={duplicando}>
            {duplicando ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <MoreHorizontal className="mr-1.5 size-4" />}{t("Altro")}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="max-lg:[&_[role=menuitem]]:min-h-11">
          {quote.status === "inviata" && quote.signature_token && puoInviare && (
            <>
              <DropdownMenuItem onSelect={() => openWhatsApp(quote)}>
                <MessageCircle className="mr-2 size-4" />{t("Link firma via WhatsApp")}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => copySignatureLink(quote)}>
                <Copy className="mr-2 size-4" />{t("Copia link firma")}
              </DropdownMenuItem>
            </>
          )}
          {puoInviare && (
            <DropdownMenuItem
              disabled={!quote.client_email || inviandoPdf}
              onClick={() => inviaPdfSemplice(quote.client_email, quote.validity_days)}
            >
              {inviandoPdf ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Send className="mr-2 size-4" />}
              {quote.client_email ? t("Invia PDF per email") : t("Invia PDF (email mancante)")}
            </DropdownMenuItem>
          )}
          {daTrasformare && (
            <DropdownMenuItem disabled={controlloCommessa} onSelect={() => vai(`/azienda/ordini/nuovo?quote_id=${id}`)}>
              <Package className="mr-2 size-4" />{t("Crea commessa e rivedi le voci")}
            </DropdownMenuItem>
          )}
          {!rigaDiModulo && puoInviare && (
            <DropdownMenuItem onSelect={() => { if (possoUscire()) void nuovaRevisione(); }}>
              <GitBranch className="mr-2 size-4" />{t("Nuova revisione")}
            </DropdownMenuItem>
          )}
          {!rigaDiModulo && puoInviare && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="text-destructive focus:text-destructive" disabled={cestinando} onSelect={() => setConfermaCestino(true)}>
                <Trash2 className="mr-2 size-4" />{t("Sposta nel cestino")}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {daTrasformare && !controlloCommessa && (
        // Lotto 1.5: lo stesso preventivo, letto da Silvio, apre il popup già al lavoro.
        <PulsanteCreaConSilvio etichetta={t("Trasforma in commessa con Silvio")} variant="outline" className="max-lg:hidden"
          iniziale={{ tipo: "preventivo", id: quote.id, etichetta: `preventivo ${quote.quote_number}` }} />
      )}

      {/* Un bottone pieno solo: la prossima cosa da fare. Modificare resta sempre accanto. */}
      {puoModificare && (
        <Button variant={puoMandare ? "outline" : "brand"} onClick={() => vai(modificaPercorso)}>
          <Pencil className="mr-1.5 size-4" />{t("Modifica")}
        </Button>
      )}
      {puoMandare && (
        <Button variant="brand" onClick={() => setSendDialogOpen(true)}>
          <Send className="mr-1.5 size-4" />{quote.status === "bozza" ? t("Invia per firma") : t("Reinvia per firma")}
        </Button>
      )}
      {/* Una commessa sola per preventivo: con la commessa già collegata resta «Vai alla commessa». */}
      {daTrasformare && (
        <Button variant="brand" onClick={() => setConversionOpen(true)} disabled={converting || controlloCommessa}>
          {converting ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <HardHat className="mr-1.5 size-4" />}
          {converting ? t("Creazione…") : t("Crea commessa")}
        </Button>
      )}
      {/* Nel cestino non si apre: il riquadro «Collegamenti» dice dov'è finita. */}
      {linkedOrder && !linkedOrder.deleted_at && puoVedereCommessa && (
        <Button variant={puoMandare || puoModificare ? "outline" : "brand"} onClick={() => vai(`/azienda/ordini/${linkedOrder.id}`)}>
          <HardHat className="mr-1.5 size-4" />{t("Vai alla commessa")}{linkedOrder.order_code ? ` ${linkedOrder.order_code}` : ""}
        </Button>
      )}

      <AlertDialog open={confermaCestino} onOpenChange={setConfermaCestino}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Sposta nel cestino {quote_number}?", { quote_number: String(quote.quote_number ?? "") })}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Il preventivo sparisce dalla lista e resta recuperabile dal Cestino per 30 giorni.")}
              {quote.status !== "bozza" ? ` ${t("Il cliente non viene avvisato.")}` : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction onClick={spostaNelCestino} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              {cestinando ? t("Sposto…") : t("Sposta nel cestino")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Dialog open={conversionOpen} onOpenChange={open => { if (!converting) setConversionOpen(open); }}>
        <DialogContent struttura="scorrevole" className="sm:max-w-2xl">
          <DialogHeader><DialogTitle>{t("Crea la commessa")}</DialogTitle><DialogDescription>{t("Verifica lavorazioni e materiali.")}</DialogDescription></DialogHeader>
          {itemsError ? <p role="alert">{t("Non riesco a verificare le voci. Riapri il preventivo prima di continuare.")}</p> : loadingItems ? <p>{t("Verifica delle voci…")}</p> : <QuoteConversionSummary items={items} total={Number(quote.total ?? 0)} />}
          <DialogFooter><Button className="min-h-11" variant="outline" disabled={converting} onClick={() => setConversionOpen(false)}>{t("Annulla")}</Button><Button className="min-h-11 whitespace-normal" disabled={converting || loadingItems || itemsError || separaVoci(items).daVerificare.length > 0} onClick={handleConvertToCantiere}>{converting ? "Creazione…" : "Conferma e crea commessa"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>

      <SendSignatureDialog
        open={sendDialogOpen && puoMandare}
        onOpenChange={setSendDialogOpen}
        clientEmail={quote.client_email}
        clientName={quote.client_name}
        quoteNumber={quote.quote_number}
        validityDays={quote.validity_days}
        onSend={(params) => sendForSignature.mutateAsync(params)}
        isSending={sendForSignature.isPending}
      />
    </>
  );
}
