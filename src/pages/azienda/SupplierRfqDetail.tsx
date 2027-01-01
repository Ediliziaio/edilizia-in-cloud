import { useIsMobile } from "@/hooks/use-mobile";
import { NuovaAttivitaCollegata } from "@/components/attivita/NuovaAttivitaCollegata";
import { BOTTONE_SECONDARIO, TestataScheda } from "@/components/orders/TestataScheda";
import { cn } from "@/lib/utils";
import "@/components/ui/fish-agent-pipeline.css"; // il quadratino arancione dell'icona accanto al titolo
import { esitoOfferta, ordinaOfferte } from "@/lib/acquisti/sintesiOfferte";
import { ConversazioniDocumentoDialog } from "@/components/conversazioni/ConversazioniDocumentoDialog";
import { letturaSenzaPrezzi } from "@/lib/acquisti/letturaSenzaPrezzi";
import { CampoVoceRdo } from "@/components/rdo/CampoVoceRdo";
import { DocumentoAnteprimaDialog } from "@/components/acquisti/DocumentoAnteprimaDialog";
import { StoricoAcquistiCard } from "@/components/acquisti/StoricoAcquistiCard";
import { AttivitaAcquistoCard } from "@/components/acquisti/AttivitaAcquistoCard";
import { RdoCondizioniOfferta } from "@/components/acquisti/RdoCondizioniOfferta";
import { OriginaliOfferteDialog } from "@/components/rdo/OriginaliOfferteDialog";
import { attivitaRdo, oggiLocale } from "@/lib/acquisti/attivita";
import { confrontoOfferta, coperturaOfferta, TRASPORTO_LABELS } from "@/lib/acquisti/confronto";
import { RdoDettagliCard } from "@/components/rdo/RdoDettagliCard";
import { EtichettaStatoVoce, StatoVoceCella } from "@/components/rdo/StatoVoceCella";
import { aggiornamentoStatoVoce, statoVoceOfferta } from "@/lib/acquisti/statoVoceOfferta";
import { STATO_RIGA_FORNITORE, statoRigaFornitore, totaleOffertoProposto } from "@/lib/acquisti/rigaFornitoreRdo";
import { useQuery } from "@tanstack/react-query";
import { OdaFornitoreCard } from "@/components/orders/OdaFornitoreCard";
import type { Supplier } from "@/lib/suppliers/anagraficaFornitore";
import { scaricaBlob } from "@/components/orders/generali/vendita/scarica";
import { salvaPrezzoRdo } from "@/lib/orders/salvaPrezzoRdo";
import { prezzoNelCampo } from "@/lib/orders/prezzoNelCampo";
import { numeroScritto } from "@/lib/parseDecimalIT";
import { FornitoreCombobox } from "@/components/orders/FornitoreCombobox";
/**
 * Richiesta d'offerta — dettaglio.
 *
 * Tre momenti, uno dopo l'altro:
 *   1. si scrive cosa serve (righe senza prezzo) e a chi chiederlo
 *   2. si chiede a ciascun fornitore: dalla casella aziendale, oppure fuori
 *      dall'app (telefono, WhatsApp, la propria email, al banco) e la si segna
 *      come chiesta
 *   3. arrivano le risposte — lette dall'AI o scritte a mano — si confrontano
 *      riga per riga e si aggiudica
 *
 * L'aggiudicazione e' l'unico punto in cui nasce un impegno di spesa: da li'
 * in poi si lavora sull'ordine d'acquisto, non piu' qui.
 */
import { useMemo, useRef, useState } from "react";
import { useParams, Link } from "react-router-dom";
import { useDentroPopupDocumento, useIdDocumento, useNavigaDocumento, useParametriDocumento } from "@/lib/orders/documentoPopup";
import { Button } from "@/components/ui/button";
import { RigaApribile } from "@/components/ui/riga-apribile";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  ArrowLeft, Plus, Trash2, Send, Trophy, Mail, ExternalLink, AlertTriangle, ChevronRight,
  FileQuestion, Users, ClipboardList, Scale, CheckCircle2, Sparkles, MoreHorizontal, Paperclip, Inbox, FileDown, Loader2, Eye,
} from "lucide-react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  useSupplierRfqDetail, totaleRigaOfferta, CANALE_RICHIESTA_LABELS, type CanaleRichiesta, type RfqSupplier,
} from "@/hooks/useSupplierRfqs";
import { useOperationalSuppliers } from "@/hooks/useOperationalSuppliers";
import { useAuth } from "@/contexts/AuthContext";
import { type ComposeContext } from "@/pages/azienda/email/components/EmailComposeDialog";
import { EstraiOffertaAIDialog, type RigaEstratta, type PropostaEstratta } from "@/components/rdo/EstraiOffertaAIDialog";
import { DocumentoEmailDialog } from "@/components/documentiOperativi/DocumentoEmailDialog";
import { documentoDaRichiestaOfferta } from "@/lib/documentiOperativi/daRichiestaOfferta";
import { nomeFileDocumento, type DocumentoOperativo } from "@/lib/documentiOperativi/modello";
import { buildRdoEmailBody, buildRdoEmailSubject } from "@/lib/rdoEmail";
import { ControlloDocumentoCard } from "@/components/orders/ControlloDocumentoCard";
import {
  RDO_STATUS_LABELS, RDO_STATUS_COLORS,
} from "@/lib/rdoStatus";
import { formatCurrency } from "@/lib/formatters";
import { toast } from "sonner";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { useUfficioAcquistiAuthorization } from "@/hooks/useUfficioAcquistiAuthorization";

const dataIt = (iso?: string | null) =>
  iso ? iso.slice(0, 10).split("-").reverse().join("/") : "—";

export default function SupplierRfqDetail() {
  const tTesto = useT();
  const { rfqId: rfqIdIndirizzo } = useParams();
  const rfqId = useIdDocumento(rfqIdIndirizzo);
  const navigate = useNavigaDocumento();
  const inPopup = useDentroPopupDocumento();
  const telefono = useIsMobile();
  const { effectiveCompany } = useAuth();
  const {
    rfq, items, fornitori, quotes, isLoading,
    updateRfq, addItem, updateItem, deleteItem,
    addFornitore, updateFornitore, removeFornitore, setQuote, aggiudica,
    segnaChiesta, registraOfferta, allegaOfferta,
  } = useSupplierRfqDetail(rfqId ?? null);
  const acquisti = useUfficioAcquistiAuthorization();
  // Le misure chieste al fornitore confrontate con quelle di oggi sulla commessa.
  const { data: misureCambiate = [] } = useQuery({
    queryKey: ["rdo-misure-cambiate", rfqId],
    enabled: !!rfqId,
    queryFn: async () => {
      const { data, error } = await (supabase.rpc as unknown as (f: string, a: object) => Promise<{ data: Array<{ rfq_item_id: string; riferimento: string | null; descrizione: string; chieste: string | null; attuali: string | null }> | null; error: { message: string } | null }>)(
        "rdo_misure_cambiate", { p_rfq: rfqId });
      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });
  const { suppliers, isLoading: suppliersLoading, isError: suppliersError, refetch: refetchSuppliers } = useOperationalSuppliers();

  const supplierIds=fornitori.map(f=>f.supplier_id);
  const {data:anagrafiche=[],isFetching:loadingAnagrafiche,isError:erroreAnagrafiche,refetch:ricaricaAnagrafiche}=useQuery({
    queryKey:["rdo-fornitori-anagrafica",effectiveCompany?.id,rfqId,supplierIds],
    enabled:!!effectiveCompany?.id && supplierIds.length>0,
    queryFn:async()=>{const {data,error}=await supabase.from("suppliers").select("*").eq("company_id",effectiveCompany!.id).in("id",supplierIds);if(error)throw error;return (data ?? []) as Supplier[];},
  });
  const [editingRfqId,setEditingRfqId]=useState<string|null>(null);
  const [sendMode,setSendMode]=useState<"testo"|"pdf">("testo");
  const [downloadingFor,setDownloadingFor]=useState<string|null>(null);
  const [previewFor,setPreviewFor]=useState<RfqSupplier|null>(null);
  const parametriDocumento = useParametriDocumento();
  const [originaleDa, setOriginaleDa] = useState<string | null>(() =>
    parametriDocumento.get("originale") === "aggiudicata" ? "aggiudicata" : null,
  );
  const [editingOffers,setEditingOffers]=useState<string[]>([]);
  const [nuovoFornitore, setNuovoFornitore] = useState("");
  // Un fornitore aperto alla volta; con un solo fornitore è aperto da subito.
  // undefined = nessuna scelta fatta ancora.
  const [fornitoreAperto, setFornitoreAperto] = useState<string | null | undefined>(undefined);
  const [conversazioneCon,setConversazioneCon]=useState<RfqSupplier|null>(null);
  const [inviaA, setInviaA] = useState<RfqSupplier | null>(null);
  const [aggiudicaA, setAggiudicaA] = useState<RfqSupplier | null>(null);
  const [estraiDa, setEstraiDa] = useState<RfqSupplier | null>(null);
  const [consegnaRapida, setConsegnaRapida] = useState(false);
  const [motivazione, setMotivazione] = useState("");
  // un doppio clic parte prima che il bottone si disabiliti: il database rifiuta
  // il secondo, ma l'errore arrivava dopo un'aggiudicazione riuscita
  const aggiudicaInCorso = useRef(false);

  const oggiConfronto = oggiLocale();
  const prezzi = useMemo(() => new Map(quotes.map(q => [q.rfq_item_id + ":" + q.rfq_supplier_id, q])), [quotes]);
  const totaliPerFornitore = useMemo(() => {
    const out: Record<string, ReturnType<typeof coperturaOfferta>> = {};
    for (const f of fornitori) {
      let somma = 0;
      let coperte = 0;
      let indisponibili = 0;
      for (const it of items) {
        const q = prezzi.get(it.id + ":" + f.id);
        if (q?.disponibile === false) indisponibili += 1;
        const t = totaleRigaOfferta(q, Number(it.quantita));
        if (t != null) {
          somma += t;
          coperte += 1;
        }
      }
      out[f.id] = coperturaOfferta(f.totale_offerto, { somma, quotate: coperte, indisponibili }, items.length);
    }
    return out;
  }, [fornitori, items, prezzi]);
  const senzaVociDisponibili = !!aggiudicaA && !!totaliPerFornitore[aggiudicaA.id]?.senzaVociDisponibili;

  // Prezzi delle singole voci, prima delle spese di trasporto.
  const minimi = useMemo(() => {
    const out = new Map<string, number>();
    for (const it of items) {
      for (const f of fornitori) {
        if (f.status !== "risposta" || f.aggancio_da_confermare ||
            (f.validita_offerta && f.validita_offerta < oggiConfronto)) continue;
        const t = totaleRigaOfferta(prezzi.get(it.id + ":" + f.id), Number(it.quantita));
        if (t != null && t >= 0 && t < (out.get(it.id) ?? Infinity)) out.set(it.id, t);
      }
    }
    return out;
  }, [items, fornitori, prezzi, oggiConfronto]);

  // Il totale più basso vale solo fra offerte che coprono le stesse voci: chi
  // quota una voce su due costa meno perché manca metà fornitura, non perché conviene.
  const confronti = useMemo(()=>Object.fromEntries(fornitori.map(f=>[f.id,confrontoOfferta(f,totaliPerFornitore[f.id]??{totale:null,righeCoperte:0},items.length,oggiConfronto)])),[fornitori,totaliPerFornitore,items.length,oggiConfronto]);
  const valide = fornitori.filter(f => confronti[f.id]?.confrontabile);
  const minimo = Math.min(...valide.map(f => confronti[f.id].totale!));
  const migliori = new Set(valide.filter(f => confronti[f.id].totale === minimo).map(f => f.id));


  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-56" />
        <Skeleton className="h-48 w-full rounded-xl" />
      </div>
    );
  }

  if (!rfq) {
    return (
      <div className="text-center py-12">
        <p className="text-muted-foreground mb-4">{tTesto("Richiesta non trovata")}</p>
        <Button variant="outline" onClick={() => navigate("/azienda/ordini?tab=offerte")}>
          {tTesto("Torna alla lista")}
        </Button>
      </div>
    );
  }

  // le voci si cambiano finché non arriva la prima offerta: chi chiede per
  // telefono spesso segna la richiesta prima di aver scritto tutto l'elenco
  const modificabile = acquisti.richiedi && (rfq.status === "bozza" ||
    (rfq.status === "inviata" && !fornitori.some((f) => f.status === "risposta")));
  // aggiudicata o annullata: si guarda, non si cambia più niente
  // Chi non vede i prezzi guarda soltanto: salverebbe offerte vuote al posto di quelle vere.
  const senzaPrezzi = letturaSenzaPrezzi();
  const chiusaPerStato = senzaPrezzi || rfq.status === "aggiudicata" || rfq.status === "annullata";
  // Le scritture sulla richiesta sono «Richiedere offerte»; scegliere il fornitore
  // è «Scegliere fornitore» e fa nascere l'ordine («Creare ordine»).
  const chiusa = chiusaPerStato || !acquisti.richiedi;
  const puoScegliere = !chiusaPerStato && acquisti.scegli && acquisti.crea;
  const haRisposte = fornitori.some((f) => f.status === "risposta");
  const inviate = fornitori.filter((f) => f.inviata_at || f.status === "inviata").length;
  const fornitoreApertoId =
    fornitoreAperto === undefined ? (fornitori.length === 1 ? fornitori[0].id : null) : fornitoreAperto;
  const confrontoVisibile = !senzaPrezzi && acquisti.confronta && fornitori.length > 0 && items.length > 0;
  const conMisure = items.some((i) => i.misure_testo?.trim());
  const offerteInAlto = confrontoVisibile && haRisposte;
  const fornitoriInElenco = offerteInAlto ? ordinaOfferte(fornitori, confronti, consegnaRapida) : fornitori;
  const offerteRicevute = fornitori.filter(f => f.status === "risposta" || f.allegato_url || f.email_inbox_id);
  const aggiudicata = fornitori.find(f => f.supplier_id === rfq.supplier_id_aggiudicato);
  const originaleIniziale = originaleDa === "aggiudicata" ? aggiudicata?.id : originaleDa;
  const offerteOriginali = originaleDa === "aggiudicata" && aggiudicata && !offerteRicevute.some(f => f.id === aggiudicata.id)
    ? [aggiudicata, ...offerteRicevute]
    : offerteRicevute;
  const primaOffertaConFile = offerteRicevute.find(f => f.allegato_url) ?? offerteRicevute.find(f => f.email_inbox_id);

  const composeContext = (f: RfqSupplier): ComposeContext => {
    const dati = {
      rfqNumber: rfq.rfq_number,
      titolo: rfq.titolo,
      descrizione: rfq.descrizione,
      fornitoreNome: f.suppliers?.name ?? null,
      aziendaNome: effectiveCompany?.name ?? null,
      dataFabbisogno: rfq.data_fabbisogno,
      scadenzaOfferte: rfq.scadenza_offerte,
      commessaCodice: rfq.orders?.order_code ?? null,
      note: rfq.note,
      righe: items.map((i) => ({
        descrizione: i.descrizione,
        quantita: i.quantita,
        unita_misura: i.unita_misura,
        note: [i.misure_testo, i.note].filter(Boolean).join("\n") || null,
      })),
    };
    return {
      mode: "new",
      initialTo: f.suppliers?.email ? [f.suppliers.email] : [],
      initialSubject: buildRdoEmailSubject(dati),
      initialBodyHtml: buildRdoEmailBody(dati),
    };
  };

  const documentoInvio = (f: RfqSupplier): DocumentoOperativo => documentoDaRichiestaOfferta(rfq, items, f,
    anagrafiche.find(s=>s.id===f.supplier_id) ?? suppliers.find(s=>s.id===f.supplier_id));
  const downloadPdf=async(f:RfqSupplier)=>{
    if(!effectiveCompany || downloadingFor)return;
    setDownloadingFor(f.id);
    try {const {generaPdfOperativo}=await import("@/lib/documentiOperativi/pdf");const documento=documentoInvio(f);scaricaBlob(await generaPdfOperativo(documento,effectiveCompany),nomeFileDocumento(documento));}
    catch(e){toast.error(tTesto("Impossibile scaricare il PDF"),{description:e instanceof Error ? e.message : tTesto("Riprova.")});}
    finally{setDownloadingFor(null);}
  };
  const offertaBloccata = editingOffers.some(id=>fornitori.some(f=>f.id===id)) || updateFornitore.isPending || setQuote.isPending || updateRfq.isPending;
  const scegliOfferta = () => {
                  const scelto = migliori.size === 1 ? valide.find(f=>migliori.has(f.id)) : undefined;
                  if (scelto) setAggiudicaA(scelto);
                  else document.getElementById("rdo-scelta")?.focus();
                };
  const statoRdo = <>
              <Badge className={`${RDO_STATUS_COLORS[rfq.status] ?? ""} text-xs font-medium`}>{tTesto(RDO_STATUS_LABELS[rfq.status] ?? rfq.status)}</Badge>
              {rfq.purchase_order_id && (
                <Link to={`/azienda/ordini-acquisto/${rfq.purchase_order_id}`} className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800 hover:bg-emerald-200">
                  {tTesto("Apri ordine")} <ExternalLink className="h-3 w-3" />
                </Link>
              )}
  </>;
  const dettagliRdo = <>
              <span>{rfq.rfq_number}</span>
              <span>{tTesto(inviate === 1 ? "· {n} richiesta inviata" : "· {n} richieste inviate", { n: inviate })}</span>
              <span>{tTesto("· creata il {created_at}", { created_at: String(dataIt(rfq.created_at) ?? "") })}</span>
  </>;
  const azioniRdo = <>
          <NuovaAttivitaCollegata kind="supplier_rfqs" id={rfq.id} className={BOTTONE_SECONDARIO} />
          {rfq.status !== "aggiudicata" && rfq.status !== "annullata" && <>
            {haRisposte && confrontoVisibile && !chiusa && (
              <Button
                size="sm"
                className={cn(BOTTONE_SECONDARIO, "max-md:hidden")}
                disabled={offertaBloccata}
                onClick={scegliOfferta}
              >
                <Trophy className="h-4 w-4" />
                {migliori.size===1?tTesto("Crea ordine da offerta"):tTesto("Esamina le offerte")}
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              className={cn(BOTTONE_SECONDARIO, "text-destructive hover:text-destructive")}
              onClick={() => updateRfq.mutate({ status: "annullata" })}
              disabled={updateRfq.isPending}
            >
              {tTesto("Annulla richiesta")}
            </Button>
          </>}
  </>;
  return (
    <div className="riquadri-commessa space-y-3 pb-10">
      {/* ═══ TESTATA — come la bolla: numero, stato, azioni sulla stessa riga ═══ */}
      {telefono ? (
        <TestataScheda titolo={rfq.titolo} icona={FileQuestion} azioni={azioniRdo} sotto={<>{statoRdo}{dettagliRdo}</>}
          indietro={inPopup ? undefined : { etichetta: tTesto("Torna alle richieste d'offerta"), onClick: () => navigate("/azienda/ordini?tab=offerte") }}
          nuovo={rfq.status !== "aggiudicata" && rfq.status !== "annullata" && haRisposte && confrontoVisibile && !chiusa
            ? { etichetta: migliori.size === 1 ? tTesto("Crea ordine da offerta") : tTesto("Esamina le offerte"), icona: Trophy, disabled: offertaBloccata, onClick: scegliOfferta } : undefined} />
      ) : (
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto sm:flex-1">
          {!inPopup && (
            <Button variant="ghost" size="sm" className="shrink-0" aria-label={tTesto("Torna alle richieste d'offerta")} onClick={() => navigate("/azienda/ordini?tab=offerte")}>
              <ArrowLeft className="h-4 w-4" />
            </Button>
          )}
          <span aria-hidden="true" className="eic-workspace-icon eic-icona-pagina max-sm:!hidden"><FileQuestion className="size-5" /></span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="min-w-0 truncate text-lg font-bold sm:text-xl">{rfq.titolo}</h1>
              {statoRdo}
            </div>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
              {dettagliRdo}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">{azioniRdo}</div>
      </div>
      )}

      <RdoDettagliCard
        key={rfq.id}
        rfq={rfq}
        disabled={chiusa}
        onSave={patch=>updateRfq.mutateAsync(patch)}
        onEditingChange={editing=>setEditingRfqId(editing ? rfq.id : null)}
        riepilogo={[
          { etichetta: tTesto("Voci"), valore: `${items.length}` },
          { etichetta: tTesto("Risposte"), valore: fornitori.length === 0 ? tTesto("nessun fornitore") : tTesto("{n} su {totale}", { n: fornitori.filter(f=>f.status==="risposta").length, totale: fornitori.length }) },
          ...(!senzaPrezzi && migliori.size > 0
            ? [{ etichetta: tTesto("Offerta più bassa"), valore: `${formatCurrency(minimo)} · ${valide.filter(f=>migliori.has(f.id)).map(f=>f.suppliers?.name).join(", ")}` }]
            : []),
        ]}
      />

      {misureCambiate.length > 0 && !chiusa && (
        <div role="status" className="flex gap-2 rounded-lg border border-orange-200 bg-card p-3 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" />
          <div>
            <p className="font-medium">{misureCambiate.length === 1 ? tTesto("Offerta su misure vecchie: {n} posizione è cambiata dopo la richiesta", { n: 1 }) : tTesto("Offerta su misure vecchie: {n} posizioni sono cambiate dopo la richiesta", { n: misureCambiate.length })}</p>
            <ul className="mt-1 space-y-0.5 text-xs">
              {misureCambiate.map((m) => <li key={m.rfq_item_id}>{tTesto("{posizione}: chieste {chieste}, ora {attuali}", { posizione: m.riferimento ?? m.descrizione, chieste: m.chieste ?? "—", attuali: m.attuali ?? "—" })}</li>)}
            </ul>
            <p className="mt-1 text-xs">{tTesto("L'ordine partirà con le misure di oggi: chiedi al fornitore di confermare il prezzo.")}</p>
          </div>
        </div>
      )}
      <AttivitaAcquistoCard attivita={attivitaRdo({status:rfq.status,righe:items.length,scadenza:rfq.scadenza_offerte,fornitori:fornitori.map(f=>({status:f.status,nome:f.suppliers?.name??"Fornitore",email:documentoInvio(f).destinatario.email,scadenza:f.validita_offerta,copertura:totaliPerFornitore[f.id]?.righeCoperte??0,aggancio:f.aggancio_da_confermare,trasportoDefinito:confronti[f.id]?.trasportoNoto,coerente:confronti[f.id]?.coerente}))})}/>

      {/* 25/12/2026 — Quando c'è un confronto da leggere, le offerte stanno in alto una per riga e la
          tabella prende tutta la larghezza: prima ogni offerta era scritta tre volte e la tabella,
          stretta dalla colonna dei fornitori, tagliava la seconda offerta. */}
      {/* 11/11/2026 — Prima una colonna sola larga quanto lo schermo: le voci
          in caselle lunghe due metri, il confronto, poi i fornitori in fondo.
          Ora a sinistra quello che si confronta, a destra a chi si chiede. */}
      <div className={cn("grid grid-cols-1 items-start gap-3", !offerteInAlto && "xl:grid-cols-3")}>
        <div className={cn("min-w-0 space-y-3", !offerteInAlto && "xl:col-span-2")}>
          {/* ── Cosa serve ─────────────────────────────────────────────
              Ad offerte arrivate le voci sono già nella prima colonna del
              confronto: ripeterle sopra era solo da scorrere. */}
          {(modificabile || !confrontoVisibile) && <Card>
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <ClipboardList className="h-4 w-4 text-primary" />
                  {tTesto("Cosa serve")}
                  <Badge variant="secondary" className="text-xs">{items.length}</Badge>
                </CardTitle>
                {modificabile && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 gap-1 text-xs"
                    disabled={addItem.isPending}
                    onClick={() => addItem.mutate({ posizione: items.length })}
                  >
                    <Plus className="h-3.5 w-3.5" /> {tTesto("Aggiungi voce")}
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent className="pt-0">
            {items.length === 0 ? (
              <p className="text-center py-6 text-sm text-muted-foreground">
                {tTesto("Nessuna voce. I fornitori devono sapere cosa quotare.")}
              </p>
            ) : (
              <div className="divide-y rounded-md border">
                {items.map((it, n) => (
                  <div key={it.id} className="flex items-start gap-2 px-2 py-1.5 max-sm:flex-wrap">
                    <span className="mt-2 w-5 shrink-0 text-right text-xs tabular-nums text-muted-foreground">{n + 1}</span>
                    <CampoVoceRdo campo="descrizione" valore={it.descrizione} disabled={!modificabile} onSave={value=>updateItem.mutateAsync({id:it.id,updates:{descrizione:value}})} />
                    <CampoVoceRdo campo="quantita" valore={Number(it.quantita)} disabled={!modificabile} onSave={value=>updateItem.mutateAsync({id:it.id,updates:{quantita:value}})} />
                    <CampoVoceRdo campo="unita_misura" valore={it.unita_misura ?? "pz"} disabled={!modificabile} onSave={value=>updateItem.mutateAsync({id:it.id,updates:{unita_misura:value}})} />
                    {modificabile && (
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive"
                        aria-label={tTesto("Elimina voce {descrizione}", { descrizione: String(it.descrizione ?? "") })}
                        disabled={deleteItem.isPending}
                        onClick={() => deleteItem.mutate(it.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
            )}
            </CardContent>
          </Card>}

          {/* ── Confronto ──────────────────────────────────────────── */}
          {confrontoVisibile && (
            <Card>
              <CardHeader className="pb-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Scale className="h-4 w-4 text-primary" />
                    {tTesto("Confronto offerte")}
                  </CardTitle>
                  {primaOffertaConFile && (
                    <Button type="button" size="sm" variant="outline" className="gap-1.5"
                      onClick={() => setOriginaleDa(primaOffertaConFile.id)}>
                      <Eye className="size-4" aria-hidden="true" /> {tTesto("Originali delle offerte")}
                    </Button>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  {tTesto("Prezzi IVA esclusa. Il verde sulle singole voci indica il minimo prima del trasporto. Il confronto complessivo include le spese dichiarate.")}
                </p>
              </CardHeader>
              <CardContent className="pt-0">
              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/40 text-xs text-muted-foreground">
                    <tr className="border-b">
                      <th className="text-left p-2 pl-3 font-medium min-w-28 sm:min-w-[180px]">{tTesto("Voce")}</th>
                      {conMisure && <th className="text-left p-2 font-medium max-sm:hidden">{tTesto("Misure")}</th>}
                      <th className="text-right p-2 font-medium w-12 sm:w-20">{tTesto("Q.tà")}</th>
                      {fornitori.map((f) => (
                        <th key={f.id} className="text-right p-2 font-medium text-foreground min-w-28 sm:min-w-[120px]">
                          {f.suppliers?.name ?? tTesto("Fornitore")}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((it) => (
                      <tr key={it.id} className="border-b">
                        <td className="p-2 pl-3"><span className="block whitespace-pre-wrap sm:max-w-[26rem] sm:truncate" title={it.descrizione}>{it.descrizione}</span>{it.misure_testo && <span className="mt-0.5 block whitespace-pre-line text-xs text-muted-foreground sm:!hidden">{it.misure_testo}</span>}</td>
                        {conMisure && <td className="p-2 text-xs text-muted-foreground max-sm:hidden"><span className="block max-w-[18rem] truncate" title={it.misure_testo ?? undefined}>{it.misure_testo?.replace(/\s*\n\s*/g, " · ") || "—"}</span></td>}
                        <td className="p-2 text-right text-slate-500">
                          {Number(it.quantita).toLocaleString(intlCampo(), { useGrouping: true })} {it.unita_misura ?? tTesto("pz")}
                        </td>
                        {fornitori.map((f) => {
                          const q = prezzi.get(it.id + ":" + f.id);
                          const tot = totaleRigaOfferta(q, Number(it.quantita));
                          const vince = tot != null && tot === minimi.get(it.id) && f.status==="risposta" && !f.aggancio_da_confermare && !confronti[f.id].scaduta;
                          const stato = statoVoceOfferta(q);
                          return (
                            <td key={f.id} className={`p-1 ${vince ? "bg-emerald-50" : ""}`}>
                              <div className="sm:flex sm:items-center sm:justify-end sm:gap-2">
                              <div className="flex items-center gap-0.5">
                              <Input
                                // la chiave segue il valore salvato: un prezzo letto dall'AI
                                // compare nella cella (con defaultValue restava «—», e uscendo
                                // dalla cella vuota il prezzo si cancellava)
                                key={`${q?.id ?? "nuova"}:${q?.prezzo_unitario ?? ""}`}
                                type="text"
                                inputMode="decimal"
                                defaultValue={prezzoNelCampo(q?.prezzo_unitario == null ? null : Number(q.prezzo_unitario))}
                                placeholder="—"
                                disabled={chiusa}
                                className={`h-8 min-w-0 text-sm text-right tabular-nums sm:w-28 ${vince ? "font-semibold text-emerald-700" : ""}`}
                                aria-label={tTesto("Prezzo offerto da {fornitore} per {voce}", { fornitore: f.suppliers?.name || tTesto("fornitore"), voce: it.descrizione })}
                                onBlur={async (e) => {
                                  const input = e.currentTarget;
                                  const raw = input.value.trim();
                                  const precedente = q?.prezzo_unitario == null ? null : Number(q.prezzo_unitario);
                                  if (raw === input.defaultValue) return;
                                  try {
                                    await salvaPrezzoRdo({raw,precedente,
                                      salva: value => setQuote.mutateAsync({ rfq_supplier_id:f.id,rfq_item_id:it.id,updates:{prezzo_unitario:value,disponibile:value != null} }),
                                      registraRisposta: f.status !== "risposta" ? () => registraOfferta.mutateAsync(f) : undefined,
                                    });
                                    if (input.value.trim() === raw) input.value = prezzoNelCampo(numeroScritto(raw));
                                  } catch (error) {
                                    if (input.value.trim() === raw) input.value = prezzoNelCampo(precedente);
                                    toast.error(error instanceof Error ? tTesto(error.message) : tTesto("Prezzo non salvato"));
                                  }
                                }}
                              />
                              {/* 11/11/2026 — Era una tendina «Disponibile» in ogni cella:
                                  ora la voce quotata è disponibile, le eccezioni si
                                  scelgono dal comando accanto al prezzo. */}
                              <StatoVoceCella
                                stato={stato}
                                etichettaAccessibile={tTesto("Disponibilità {voce} da {fornitore}", { voce: it.descrizione, fornitore: f.suppliers?.name ?? tTesto("fornitore") })}
                                // Non si spegne mentre un prezzo si salva: chi passa col tasto Tab ci arriva proprio in quel momento.
                                disabled={chiusa}
                                onChange={(nuovo) =>
                                  setQuote.mutate({
                                    rfq_supplier_id: f.id,
                                    rfq_item_id: it.id,
                                    updates: aggiornamentoStatoVoce(nuovo, q?.note),
                                  })
                                }
                              />
                              </div>
                              <div className="pr-5 text-right empty:hidden sm:pr-0"><EtichettaStatoVoce stato={stato} /></div>
                              {tot != null && (
                                <span className="block pr-1 text-right text-[10px] tabular-nums text-slate-500 max-sm:mt-0.5 sm:min-w-20 sm:text-xs">
                                  {formatCurrency(tot)}
                                </span>
                              )}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-muted/30 border-t">
                      {conMisure && <td className="max-sm:hidden" />}<td colSpan={2} className="p-2 pl-3 text-right font-bold">{tTesto("Somma righe confrontate")}</td>
                      {fornitori.map((f) => {
                        const t = totaliPerFornitore[f.id]?.totale;
                        const vince = migliori.has(f.id);
                        return (
                          <td
                            key={f.id}
                            className={`p-2 text-right font-bold tabular-nums ${vince ? "text-emerald-700 bg-emerald-50" : ""}`}
                          >
                            {t != null ? formatCurrency(t) : "—"}
                            {(
                              <span className="block text-xs font-normal text-slate-600">
                                {tTesto("{coperte}/{totale} voci quotate", { coperte: totaliPerFornitore[f.id]?.righeCoperte ?? 0, totale: items.length })}
                              </span>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                    {/* Il totale scritto sul documento può includere costi non a
                        righe (imballo, trasporto): mostrarlo evita il "perché
                        non torna col PDF?" — il delta è proprio quella parte. */}
                    {fornitori.some((f) => f.totale_offerto != null) && (
                      <tr className="border-t text-xs text-slate-500">
                        {conMisure && <td className="max-sm:hidden" />}<td colSpan={2} className="p-2 pl-3 text-right">{tTesto("Totale documento (con imballo/trasporto)")}</td>
                        {fornitori.map((f) => {
                          const doc = f.totale_offerto == null ? null : Number(f.totale_offerto);
                          const righe = totaliPerFornitore[f.id]?.totale;
                          const delta = doc != null && righe != null && Math.abs(doc - righe) > 0.5 ? doc - righe : null;
                          return (
                            <td key={f.id} className="p-2 text-right tabular-nums">
                              {doc != null ? formatCurrency(doc) : "—"}
                              {delta != null && (
                                <span className="block text-[10px] text-slate-400">
                                  {tTesto("{delta} extra righe", { delta: (delta > 0 ? "+" : "−") + formatCurrency(Math.abs(delta)) })}
                                </span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    )}
                    <tr className="border-t bg-blue-50/40">{conMisure && <td className="max-sm:hidden" />}<th colSpan={2} className="p-2 pl-3 text-right text-xs">{tTesto("Totale complessivo noto")}</th>{fornitori.map(f=>{const c=confronti[f.id];return <td key={f.id} className={`p-2 text-right text-sm font-semibold ${migliori.has(f.id)?"bg-emerald-50 text-emerald-800":""}`}>{c.totale==null?"—":formatCurrency(c.totale)}{migliori.has(f.id)&&<span className="block text-[10px]">{tTesto("Più basso tra offerte confrontabili")}</span>}{!c.coerente&&<span className="block text-[10px] text-red-700">{tTesto("Totale documento da riconciliare")}</span>}{!c.trasportoNoto&&<span className="block text-[10px] text-orange-800">{tTesto("Trasporto da definire")}</span>}</td>;})}</tr>
                    {(["Trasporto","Consegna","Pagamento","Validità","Disponibilità"] as const).map(label=><tr key={label} className="border-t text-xs">{conMisure && <td className="max-sm:hidden" />}<th colSpan={2} className="p-2 pl-3 text-right font-medium">{tTesto(label)}</th>{fornitori.map(f=><td key={f.id} className="max-w-[18rem] break-words p-2 text-right text-slate-600">{label==="Trasporto"?<>{tTesto(TRASPORTO_LABELS[f.trasporto_tipo??"da_confermare"])}{f.trasporto_tipo==="extra"&&f.costo_trasporto!=null?` · ${formatCurrency(Number(f.costo_trasporto))}`:""}</>:label==="Consegna"?f.giorni_consegna==null?tTesto("Da indicare"):tTesto("{giorni_consegna} giorni", { giorni_consegna: String(f.giorni_consegna ?? "") }):label==="Pagamento"?f.condizioni_pagamento||tTesto("Da indicare"):label==="Validità"?<span className={confronti[f.id].scaduta?"text-red-700 font-semibold":""}>{dataIt(f.validita_offerta)}{confronti[f.id].scaduta?` ${tTesto("· Scaduta")}`:""}</span>:<>{tTesto("{coperte}/{totale} voci", { coperte: totaliPerFornitore[f.id]?.righeCoperte??0, totale: items.length })}{f.disponibilita_note&&<span className="mt-1 block whitespace-pre-wrap">{f.disponibilita_note}</span>}</>}</td>)}</tr>)}
                  </tfoot>
                </table>
              </div>
              </CardContent>
            </Card>
          )}
        </div>

        {/* ── Fornitori interpellati ───────────────────────────────── */}
        <div className={cn("min-w-0 space-y-3", offerteInAlto && "order-first")}>
          {/* Chi ha vinto si legge subito, non in fondo alla colonna. */}
          {rfq.status === "aggiudicata" && (
            <Card className="border-emerald-200">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" /> {tTesto("Aggiudicata")}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 pt-0 text-sm">
                <p className="text-slate-600">
                  {tTesto("Il {data}, fornitore scelto: {fornitore}", { data: dataIt(rfq.aggiudicata_at), fornitore: fornitori.find((f) => f.supplier_id === rfq.supplier_id_aggiudicato)?.suppliers?.name ?? "—" })}
                </p>
                {rfq.motivazione_scelta && (
                  <p className="text-xs text-slate-500 italic">{rfq.motivazione_scelta}</p>
                )}

              </CardContent>
            </Card>
          )}
          <Card id="rdo-scelta" tabIndex={-1} className="scroll-mt-24">
            <CardHeader className="pb-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Users className="h-4 w-4 text-primary" /> {offerteInAlto ? tTesto("Offerte dei fornitori") : tTesto("A chi lo chiedi")}
                  <Badge variant="secondary" className="text-xs">{fornitori.length}</Badge>
                </CardTitle>
                {offerteInAlto && valide.length > 1 && (
                  <select aria-label={tTesto("Ordina offerte")} className="h-8 rounded-md border bg-background px-2 text-xs"
                    value={consegnaRapida ? "tempo" : "costo"} onChange={(e) => setConsegnaRapida(e.target.value === "tempo")}>
                    <option value="costo">{tTesto("Prezzo più basso")}</option>
                    <option value="tempo">{tTesto("Consegna più rapida")}</option>
                  </select>
                )}
              </div>
            </CardHeader>
            <CardContent className="pt-0">
            {erroreAnagrafiche && <p role="alert" className="mb-3 rounded-lg bg-red-50 p-3 text-sm text-red-800">{tTesto("Impossibile caricare i recapiti aggiornati dei fornitori.")} <Button variant="link" size="sm" onClick={()=>void ricaricaAnagrafiche()}>{tTesto("Riprova")}</Button></p>}
            <div className="space-y-2 [&>*]:min-w-0">
              {fornitori.length === 0 && (
                <p className="text-xs text-slate-500">
                  {tTesto("Nessun fornitore. Chiedere a due o tre è il modo più semplice per non pagare troppo.")}
                </p>
              )}
              {fornitoriInElenco.map((f) => {
                const aperto = fornitoreApertoId === f.id;
                const statoRiga = STATO_RIGA_FORNITORE[statoRigaFornitore(f, rfq.scadenza_offerte, oggiLocale())];
                const c = confronti[f.id];
                const proposto = totaleOffertoProposto(
                  f.totale_offerto,
                  c?.totale,
                  f.trasporto_tipo === "extra" ? Number(f.costo_trasporto ?? 0) : 0,
                );
                const nome = f.suppliers?.name ?? tTesto("Fornitore");
                const esito = offerteInAlto && f.status === "risposta" ? esitoOfferta(f, confronti, totaliPerFornitore[f.id], items.length, tTesto) : null;
                return (
                <div key={f.id} className={`min-w-0 rounded-lg border ${aperto ? "border-slate-300" : "border-slate-200"}`} data-testid="riga-fornitore-rdo">
                  {/* 11/11/2026 — Una riga per fornitore: nome, stato, totale,
                      consegna e «Scegli questo». Il resto (PDF, email,
                      condizioni, offerta) si apre con un clic, uno alla volta. */}
                  {/* 23/12/2026 — Nella colonna stretta i due pulsanti schiacciavano il nome fino a
                      farlo sparire appena arrivava l'offerta: ora vanno a capo loro, e lo stato sta
                      accanto al totale. */}
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 px-2 py-1.5">
                    <button
                      type="button"
                      className="flex min-w-0 flex-[1_1_12rem] items-center gap-2 rounded px-1 py-0.5 text-left hover:bg-slate-50"
                      id={"rdo-dettagli-"+f.id} style={{scrollMarginTop:100}} aria-expanded={aperto}
                      aria-controls={`rdo-fornitore-${f.id}`}
                      aria-label={tTesto("Dettagli {nome}", { nome: String(nome ?? "") })}
                      onClick={() => setFornitoreAperto(aperto ? null : f.id)}
                    >
                      <ChevronRight className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${aperto ? "rotate-90" : ""}`} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-slate-900" title={nome}>{nome}</span>
                        <span className="mt-0.5 block text-xs tabular-nums text-slate-500">
                          <Badge className={`${statoRiga.colore} mr-1.5 px-1.5 py-0 text-[11px] font-medium`}>{tTesto(statoRiga.etichetta)}</Badge>
                          {!senzaPrezzi && c?.totale != null && <span className="font-medium text-slate-800">{formatCurrency(c.totale)}</span>}
                          {!senzaPrezzi && c?.totale != null && f.giorni_consegna != null && " · "}
                          {f.giorni_consegna != null && tTesto("consegna {giorni_consegna} gg", { giorni_consegna: String(f.giorni_consegna) })}
                          {esito && <> · <span className={cn("font-medium", esito.tono === "minimo" ? "text-emerald-700" : esito.tono === "attenzione" ? "text-orange-800" : "text-slate-600")}>{esito.testo}</span></>}
                          {esito && esito.note.length > 0 && <span className="text-slate-500"> ({esito.note.join(" · ")})</span>}
                        </span>
                      </span>
                    </button>
                    <span className="ml-auto flex shrink-0 items-center gap-1.5">
                    <Button variant="ghost" size="sm" className="h-7 px-2 text-xs" onClick={()=>setConversazioneCon(f)}>{tTesto("Conversazioni")}</Button>
                    {puoScegliere && f.status === "risposta" && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 shrink-0 px-2 text-xs"
                        disabled={f.aggancio_da_confermare || editingOffers.some(id=>fornitori.some(f=>f.id===id)) || updateFornitore.isPending || setQuote.isPending}
                        onClick={() => setAggiudicaA(f)}
                      >
                        <Trophy className="h-3 w-3" /><span className="hidden sm:inline">{tTesto("Scegli questo")}</span><span className="sr-only sm:hidden">{tTesto("Scegli {nome}", { nome: String(nome ?? "") })}</span>
                      </Button>
                    )}
                    </span>
                  </div>
                  {aperto && (
                  <div id={`rdo-fornitore-${f.id}`} className="space-y-2 border-t border-slate-100 px-2.5 pb-2.5 pt-2">
                  <p className="text-[11px] text-slate-500">
                        {f.inviata_at
                          ? (f.inviata_via ? tTesto("Chiesta per {canale} il {data}", { canale: tTesto(CANALE_RICHIESTA_LABELS[f.inviata_via]), data: dataIt(f.inviata_at) }) : tTesto("Chiesta il {data}", { data: dataIt(f.inviata_at) }))
                          : f.suppliers?.email ?? tTesto("nessuna email in anagrafica")}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {!chiusa && f.status === "da_inviare" && (<Button size="sm" className="h-8 text-xs" disabled={editingOffers.some(id=>fornitori.some(f=>f.id===id)) || loadingAnagrafiche || erroreAnagrafiche || editingRfqId === rfq.id || items.length===0 || addItem.isPending || updateItem.isPending || deleteItem.isPending || updateRfq.isPending || updateFornitore.isPending} onClick={()=>{setSendMode("pdf");setInviaA(f);}} aria-label={tTesto("Email con PDF a {fornitore}", { fornitore: f.suppliers?.name ?? tTesto("fornitore") })}><Paperclip className="h-3.5 w-3.5"/>{tTesto("Invia richiesta")}</Button>)}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild><Button size="sm" variant="outline" aria-label={tTesto("Documenti e invio per {fornitore}", { fornitore: f.suppliers?.name ?? tTesto("fornitore") })}>{tTesto("Documenti e invio")}</Button></DropdownMenuTrigger>
                      <DropdownMenuContent align="start">
                        <DropdownMenuItem disabled={loadingAnagrafiche || erroreAnagrafiche || editingOffers.some(id=>fornitori.some(f=>f.id===id)) || editingRfqId===rfq.id || updateRfq.isPending || updateFornitore.isPending || addItem.isPending || updateItem.isPending || deleteItem.isPending} onSelect={()=>setPreviewFor(f)} aria-label={tTesto("Anteprima PDF per {fornitore}", { fornitore: f.suppliers?.name ?? tTesto("fornitore") })}><Eye className="mr-1 h-3.5 w-3.5"/>{tTesto("Anteprima PDF")}</DropdownMenuItem>
                        <DropdownMenuItem disabled={editingOffers.some(id=>fornitori.some(f=>f.id===id)) || !!downloadingFor || loadingAnagrafiche || erroreAnagrafiche || editingRfqId === rfq.id || updateRfq.isPending || updateFornitore.isPending || addItem.isPending || updateItem.isPending || deleteItem.isPending} onSelect={()=>void downloadPdf(f)} aria-label={tTesto("Scarica PDF per {fornitore}", { fornitore: f.suppliers?.name ?? tTesto("fornitore") })}>{downloadingFor === f.id ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin"/> : <FileDown className="mr-1 h-3.5 w-3.5"/>}{tTesto("Scarica PDF")}</DropdownMenuItem>
                        {!chiusa && <>
                        <DropdownMenuItem disabled={editingOffers.some(id=>fornitori.some(f=>f.id===id)) || loadingAnagrafiche || erroreAnagrafiche || editingRfqId === rfq.id || items.length===0 || addItem.isPending || updateItem.isPending || deleteItem.isPending || updateRfq.isPending || updateFornitore.isPending} onSelect={()=>{setSendMode("testo");setInviaA(f);}} aria-label={tTesto("Email con testo a {fornitore}", { fornitore: f.suppliers?.name ?? tTesto("fornitore") })}><Mail className="mr-1 h-3.5 w-3.5"/>{tTesto("Email con testo")}</DropdownMenuItem>
                        <DropdownMenuItem disabled={editingOffers.some(id=>fornitori.some(f=>f.id===id)) || loadingAnagrafiche || erroreAnagrafiche || editingRfqId === rfq.id || items.length===0 || addItem.isPending || updateItem.isPending || deleteItem.isPending || updateRfq.isPending || updateFornitore.isPending} onSelect={()=>{setSendMode("pdf");setInviaA(f);}} aria-label={tTesto("Email con PDF a {fornitore}", { fornitore: f.suppliers?.name ?? tTesto("fornitore") })}><Paperclip className="mr-1 h-3.5 w-3.5"/>{tTesto("Email con PDF")}</DropdownMenuItem>
                        </>}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                  {f.status !== "risposta" && <div><Label className="text-[11px] text-slate-500">{tTesto("Pagamento per questa richiesta")}</Label><Input aria-label={tTesto("Pagamento richiesta {name}", { name: String(f.suppliers?.name ?? "") })} className="h-8 text-xs" disabled={chiusa} key={`${f.id}:${f.condizioni_pagamento ?? documentoInvio(f).pagamento}`} defaultValue={f.condizioni_pagamento || documentoInvio(f).pagamento || ""} onBlur={e=>{const v=e.target.value.trim() || null;if(v !== (f.condizioni_pagamento || documentoInvio(f).pagamento || null))updateFornitore.mutate({id:f.id,updates:{condizioni_pagamento:v}});}}/></div>}
                  {anagrafiche.find(s=>s.id===f.supplier_id) && <details className="rounded-lg border border-slate-100 bg-slate-50/50 p-2"><RigaApribile className="text-xs font-medium text-slate-600">{tTesto("Anagrafica, referenti e pagamento")}</RigaApribile><div className="mt-2"><OdaFornitoreCard supplier={anagrafiche.find(s=>s.id===f.supplier_id)}/></div></details>}

                  <RdoCondizioniOfferta fornitore={f} chiusa={chiusa} onSave={updates=>updateFornitore.mutateAsync({id:f.id,updates})} onEditingChange={editing=>setEditingOffers(ids=>editing?[...new Set([...ids,f.id])]:ids.filter(id=>id!==f.id))}/>
                  {editingOffers.includes(f.id)&&<p role="status" className="text-xs text-orange-800">{tTesto("Salva o annulla le condizioni aperte prima di preparare PDF, email o aggiudicare.")}</p>}
                  {f.aggancio_da_confermare && (
                    <div className="flex gap-1.5 rounded-md border border-orange-200 bg-card px-2 py-1.5 text-[11px]">
                      <AlertTriangle className="h-3 w-3 shrink-0 mt-0.5 text-orange-600" />
                      <span>
                        {tTesto("Risposta agganciata dal mittente, non dal codice: controlla che sia davvero per questa richiesta.")}
                        {!chiusa && <Button size="sm" variant="outline" className="mt-2 block" disabled={updateFornitore.isPending}
                          onClick={()=>updateFornitore.mutate({id:f.id,updates:{aggancio_da_confermare:false}})}>
                          {tTesto("Confermo l’abbinamento")}
                        </Button>}
                      </span>
                    </div>
                  )}

                  {f.status === "risposta" && (
                    <div className="grid grid-cols-2 gap-2 [&>*]:min-w-0">
                      <div>
                        <Label className="text-[10px] text-slate-500">{tTesto("Consegna (gg)")}</Label>
                        <Input
                          type="number"
                          className="h-7 text-xs"
                          aria-label={tTesto("Giorni consegna {name}", { name: String(f.suppliers?.name ?? "") })}
                          min="0"
                          disabled={chiusa}
                          defaultValue={f.giorni_consegna ?? ""}
                          onBlur={(e) => {
                            const v = e.target.value === "" ? null : Number(e.target.value);
                            if (v != null && (!Number.isFinite(v) || v < 0 || !Number.isInteger(v))) { e.target.value = f.giorni_consegna == null ? "" : String(f.giorni_consegna); toast.error(tTesto("Indica un numero intero di giorni maggiore o uguale a zero.")); return; }
                            if (v !== f.giorni_consegna) {
                              updateFornitore.mutate({ id: f.id, updates: { giorni_consegna: v } });
                            }
                          }}
                        />
                      </div>
                      <div>
                        <Label className="text-[10px] text-slate-500">{tTesto("Offerta valida fino")}</Label>
                        <Input
                          type="date"
                          className="h-7 text-xs"
                          aria-label={tTesto("Validità offerta {name}", { name: String(f.suppliers?.name ?? "") })}
                          disabled={chiusa}
                          defaultValue={f.validita_offerta ?? ""}
                          onBlur={(e) => {
                            const v = e.target.value || null;
                            if (v !== f.validita_offerta) {
                              updateFornitore.mutate({ id: f.id, updates: { validita_offerta: v } });
                            }
                          }}
                        />
                      </div>
                      {/* Offerta a corpo (o con trasporto/imballo): il totale
                          del documento, scritto a mano se non lo legge l'AI. */}
                      <div>
                        <Label className="text-[10px] text-slate-500">{tTesto("Totale offerto (€)")}</Label>
                        <Input
                          key={`${f.id}:${f.totale_offerto ?? ""}`}
                          type="text"
                          inputMode="decimal"
                          className="h-7 text-xs tabular-nums"
                          disabled={chiusa}
                          aria-label={tTesto("Totale offerto {name}", { name: String(f.suppliers?.name ?? "") })}
                          aria-describedby={proposto && proposto.origine !== "scritto" ? `rdo-totale-proposto-${f.id}` : undefined}
                          // Non scritto a mano: si propone la somma delle voci,
                          // senza salvarla (vedi totaleOffertoProposto).
                          placeholder={proposto && proposto.origine !== "scritto" ? formatCurrency(proposto.valore) : undefined}
                          defaultValue={prezzoNelCampo(f.totale_offerto == null ? null : Number(f.totale_offerto))}
                          onBlur={(e) => {
                            const salvato = f.totale_offerto == null ? null : Number(f.totale_offerto);
                            const v = numeroScritto(e.target.value);
                            const valido = !Number.isNaN(v);
                            e.target.value = prezzoNelCampo(valido ? v : salvato);
                            if (!valido) { toast.error(tTesto("Numero non valido")); return; }
                            if (v !== salvato) updateFornitore.mutate({ id: f.id, updates: { totale_offerto: v } });
                          }}
                        />
                        {proposto && proposto.origine !== "scritto" && (
                          <p id={`rdo-totale-proposto-${f.id}`} className="mt-0.5 text-[10px] text-slate-500">
                            {proposto.origine === "voci_e_trasporto" ? tTesto("dalla somma delle voci e del trasporto") : tTesto("dalla somma delle voci")}
                          </p>
                        )}
                      </div>
                      {/* finisce nell'ordine fornitore all'aggiudicazione */}
                      <div>
                        <Label className="text-[10px] text-slate-500">{tTesto("Pagamento")}</Label>
                        <Input
                          className="h-7 text-xs"
                          disabled={chiusa}
                          placeholder={tTesto("Es. 60 gg d.f.")}
                          defaultValue={f.condizioni_pagamento ?? ""}
                          onBlur={(e) => {
                            const v = e.target.value.trim() || null;
                            if (v !== f.condizioni_pagamento) {
                              updateFornitore.mutate({ id: f.id, updates: { condizioni_pagamento: v } });
                            }
                          }}
                        />
                      </div>
                    </div>
                  )}

                  <div className="flex items-center gap-1">
                    {!chiusa && f.status !== "risposta" && f.status !== "da_inviare" && <Button size="sm" variant="outline" className="h-7 flex-1 text-xs" disabled={registraOfferta.isPending} onClick={()=>registraOfferta.mutate(f)}><Inbox className="h-3 w-3"/>{tTesto("Ho l’offerta")}</Button>}
                    {!chiusa && f.status !== "risposta" && (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button size="sm" variant="ghost" className="h-7 w-7 p-0 text-slate-500" aria-label={tTesto("Altre azioni")} title={tTesto("Altre azioni")}>
                            <MoreHorizontal className="h-3.5 w-3.5" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-56">
                          {f.status === "da_inviare" ? (
                            <>
                              <DropdownMenuLabel className="text-xs">{tTesto("L'ho già chiesta io")}</DropdownMenuLabel>
                              {(["telefono", "whatsapp", "email", "di_persona"] as CanaleRichiesta[]).map((via) => (
                                <DropdownMenuItem key={via} onClick={() => segnaChiesta.mutate({ id: f.id, via })}>
                                  {via === "email" ? tTesto("Con la mia email") : tTesto("Per {valore}", { valore: String(CANALE_RICHIESTA_LABELS[via] ?? "") })}
                                </DropdownMenuItem>
                              ))}
                              <DropdownMenuSeparator />
                              <DropdownMenuItem onClick={() => registraOfferta.mutate(f)}>{tTesto("Ho già l'offerta")}</DropdownMenuItem>
                            </>
                          ) : (
                            <DropdownMenuItem
                              onClick={() => {
                                if (items.length === 0) {
                                  toast.error(tTesto("Aggiungi almeno una voce prima di chiedere l'offerta"));
                                  return;
                                }
                                setSendMode("testo");setInviaA(f);
                              }}
                            >
                              {tTesto("Sollecita per email")}
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem onClick={() => updateFornitore.mutate({ id: f.id, updates: { status: "rifiutata" } })}>
                            {tTesto("Non fa l'offerta")}
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                    {/* La lettura AI del preventivo: propone i prezzi nella
                        griglia, l'umano conferma. Sempre disponibile: anche chi
                        non ha l'email agganciata ha un PDF da caricare. */}
                    {!chiusa && <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 w-7 p-0 text-orange-500 hover:text-orange-600"
                      title={tTesto("Leggi il preventivo con l'AI")}
                      onClick={() => {
                        if (items.length === 0) {
                          toast.error(tTesto("Aggiungi le voci della richiesta prima di leggere il preventivo"));
                          return;
                        }
                        setEstraiDa(f);
                      }}
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                    </Button>}
                    {!chiusa && f.status === "risposta" && <ControlloDocumentoCard obiettivo={{ rfqSupplierId: f.id }} tipo="offerta" compatto />}
                    {/* Il preventivo arrivato su WhatsApp o su carta: si allega
                        anche senza farlo leggere all'AI, e i prezzi si scrivono a mano. */}
                    {!chiusa && f.status === "risposta" && !f.allegato_url && (
                      <label
                        className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-slate-500 hover:bg-accent hover:text-slate-700"
                        title={tTesto("Allega l'offerta (PDF o foto)")}
                      >
                        {allegaOfferta.isPending ? <span className="h-3 w-3 animate-spin rounded-full border-2 border-slate-300 border-t-slate-600" /> : <Paperclip className="h-3.5 w-3.5" />}
                        <input
                          type="file"
                          accept="application/pdf,image/*"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = "";
                            if (file) allegaOfferta.mutate({ id: f.id, file });
                          }}
                        />
                      </label>
                    )}
                    {!senzaPrezzi && (f.allegato_url || f.email_inbox_id) && (
                      <Button type="button" size="sm" variant="outline" className="h-7 gap-1 text-xs"
                        aria-label={tTesto("Vedi originale di {fornitore}", { fornitore: f.suppliers?.name ?? tTesto("fornitore") })}
                        onClick={() => setOriginaleDa(f.id)}>
                        <Eye className="size-3.5" aria-hidden="true" /> {tTesto("Vedi originale")}
                      </Button>
                    )}
                    {modificabile && (
                      <Button aria-label={tTesto("Elimina")}
                        size="sm"
                        variant="ghost"
                        className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                        onClick={() => removeFornitore.mutate(f.id)}
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    )}
                  </div>
                  </div>
                  )}
                </div>
                );
              })}

              {!chiusa && (
                <div className="flex gap-2 pt-1">
                  <FornitoreCombobox value={nuovoFornitore} onChange={setNuovoFornitore} fornitori={suppliers.filter(s=>s.is_active && !fornitori.some(f=>f.supplier_id===s.id))} isLoading={suppliersLoading} isError={suppliersError} onRetry={() => void refetchSuppliers()}/>

                  <Button
                    size="sm"
                    className="h-8"
                    aria-label={tTesto("Aggiungi fornitore alla richiesta")}
                    disabled={!nuovoFornitore || addFornitore.isPending}
                    onClick={() => {
                      addFornitore.mutate(nuovoFornitore, { onSuccess: () => setNuovoFornitore("") });
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </Button>
                </div>
              )}
            </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Invio al singolo fornitore: stesso compositore del resto dell'app. */}
      <StoricoAcquistiCard tipo="rdo" id={rfq.id} rigaSeVuoto revisionKey={JSON.stringify([rfq,items,fornitori,quotes])}/>
      {conversazioneCon && effectiveCompany && <ConversazioniDocumentoDialog open onOpenChange={open=>{if(!open)setConversazioneCon(null);}} companyId={effectiveCompany.id} persona={{tipo:"fornitore",id:conversazioneCon.supplier_id,nome:conversazioneCon.suppliers?.name??tTesto("Fornitore"),email:conversazioneCon.suppliers?.email??null}} documento={{tipo:"rdo",id:rfq.id,numero:rfq.rfq_number}} onScrivi={()=>{setSendMode("testo");setInviaA(conversazioneCon);}}/>}
      {previewFor&&<DocumentoAnteprimaDialog documento={documentoInvio(previewFor)} onClose={()=>setPreviewFor(null)}/>}
      {inviaA && (
        <DocumentoEmailDialog
          tracking={{tipo:"rdo",id:rfq.id}}
          key={`${effectiveCompany?.id}:${inviaA.id}:${sendMode}`}
          modo={sendMode}
          documento={documentoInvio(inviaA)}
          orderId={rfq.order_id}
          open={!!inviaA}
          onOpenChange={(o) => { if (!o) setInviaA(null); }}
          context={composeContext(inviaA)}
          onSent={() => {
            const corrente=fornitori.find(f=>f.id===inviaA.id);
            if(!corrente || rfq.status === "aggiudicata" || rfq.status === "annullata") return;
            if(corrente.status !== "risposta") updateFornitore.mutate({
              id: inviaA.id,
              // un sollecito non azzera l'attesa: conta dalla prima richiesta
              updates: corrente.inviata_at
                ? { status: "inviata" }
                : { status: "inviata", inviata_at: new Date().toISOString(), inviata_via: "app" },
            });
            if (rfq.status === "bozza") updateRfq.mutate({ status: "inviata" });
          }}
        />
      )}

      {originaleIniziale && !senzaPrezzi && offerteOriginali.length > 0 && (
        <OriginaliOfferteDialog key={rfq.id} companyId={rfq.company_id} numero={rfq.rfq_number}
          offerte={offerteOriginali} iniziale={originaleIniziale} onClose={() => setOriginaleDa(null)} />
      )}

      {/* Lettura AI del preventivo fornitore */}
      {estraiDa && (
        <EstraiOffertaAIDialog
          open={!!estraiDa}
          onOpenChange={(o) => { if (!o) setEstraiDa(null); }}
          rfqSupplierId={estraiDa.id}
          fornitoreNome={estraiDa.suppliers?.name ?? tTesto("Fornitore")}
          haEmailAgganciata={!!estraiDa.email_inbox_id}
          onApplica={async (righe: RigaEstratta[], meta: PropostaEstratta) => {
            // I prezzi scelti finiscono nella griglia, riga per riga.
            for (const r of righe) {
              if (!r.rfq_item_id) continue;
              await setQuote.mutateAsync({
                rfq_supplier_id: estraiDa.id,
                rfq_item_id: r.rfq_item_id,
                updates: {
                  prezzo_unitario: r.prezzo_unitario,
                  sconto_percentuale: r.sconto_percentuale,
                  aliquota_iva: r.aliquota_iva,
                  disponibile: r.disponibile,
                  note: r.nota,
                },
              });
            }
            // Consegna/validita'/pagamento: si compilano solo se vuoti, per non
            // sovrascrivere quello che qualcuno ha gia' scritto a mano.
            const updates: import("@/integrations/supabase/types").TablesUpdate<"supplier_rfq_suppliers"> = {};
            if (meta.giorni_consegna != null && estraiDa.giorni_consegna == null) updates.giorni_consegna = meta.giorni_consegna;
            if (meta.validita_offerta && !estraiDa.validita_offerta) updates.validita_offerta = meta.validita_offerta;
            if (meta.condizioni_pagamento && !estraiDa.condizioni_pagamento) updates.condizioni_pagamento = meta.condizioni_pagamento;
            if (meta.totale_documento != null && estraiDa.totale_offerto == null) updates.totale_offerto = meta.totale_documento;
            if (estraiDa.status === "inviata" || estraiDa.status === "da_inviare") {
              updates.status = "risposta";
              updates.risposta_at = new Date().toISOString();
            }
            if (Object.keys(updates).length > 0) {
              await updateFornitore.mutateAsync({ id: estraiDa.id, updates });
            }
          }}
        />
      )}

      {/* Aggiudicazione */}
      <Dialog open={!!aggiudicaA} onOpenChange={(o) => { if (!o) { setAggiudicaA(null); setMotivazione(""); } }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Trophy className="h-4 w-4 text-orange-500" />
              {tTesto("Aggiudica a {fornitore}", { fornitore: aggiudicaA?.suppliers?.name ?? "" })}
            </DialogTitle>
            <DialogDescription>
              {tTesto("La scelta chiude la richiesta e apre l’ordine in bozza con le voci offerte. Dalla bozza puoi inviare l’ordine al fornitore e registrare la sua conferma quando arriva.")}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {aggiudicaA && totaliPerFornitore[aggiudicaA.id]?.totale != null && (
              <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 flex items-center justify-between text-sm">
                <span className="text-slate-500">{tTesto("Totale offerto")}</span>
                <span className="font-bold text-slate-900">
                  {formatCurrency(confronti[aggiudicaA.id]?.totale ?? 0)}
                </span>
              </div>
            )}
            {senzaVociDisponibili && (
              <p role="alert" className="rounded-lg bg-red-50 p-3 text-xs text-red-700">
                {tTesto("L’offerta ha voci indisponibili e nessuna voce disponibile con prezzo. Chiedi al fornitore quali voci può fornire.")}
              </p>
            )}
            {aggiudicaA && !senzaVociDisponibili && (totaliPerFornitore[aggiudicaA.id]?.righeCoperte ?? 0) < items.length && (
              <div className="flex gap-2 rounded-lg border border-orange-200 bg-card p-2.5 text-xs">
                <AlertTriangle className="h-4 w-4 shrink-0 text-orange-600" />
                <span>
                  {tTesto((totaliPerFornitore[aggiudicaA.id]?.righeCoperte ?? 0) === 1 ? "Ha quotato {n} voce su {totale}: nell'ordine entrano solo quelle, le altre vanno ordinate a parte." : "Ha quotato {n} voci su {totale}: nell'ordine entrano solo quelle, le altre vanno ordinate a parte.", { n: totaliPerFornitore[aggiudicaA.id]?.righeCoperte ?? 0, totale: items.length })}
                </span>
              </div>
            )}
            {aggiudicaA && !((totaliPerFornitore[aggiudicaA.id]?.totale ?? 0) > 0) && (
              <div className="flex gap-2 rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-800">
                <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
                <span>
                  {tTesto("Non c'è nessun prezzo: scrivi i prezzi delle voci o il totale offerto prima di scegliere. Un ordine da 0 € chiuderebbe la richiesta senza costo in commessa.")}
                </span>
              </div>
            )}
            {aggiudicaA && (() => {
              const doc = aggiudicaA.totale_offerto == null ? null : Number(aggiudicaA.totale_offerto);
              const righe = totaliPerFornitore[aggiudicaA.id];
              const daRighe = righe && righe.righeCoperte > 0 && doc != null && righe.totale != null && righe.totale !== doc ? righe.totale : null;
              if (doc == null || daRighe == null || confronti[aggiudicaA.id]?.coerente || doc - daRighe < 0.01) return null;
              return (
                <div className="flex gap-2 rounded-lg border border-orange-200 bg-card p-2.5 text-xs">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-orange-600" />
                  <span>{tTesto("Il documento dice {doc}, le voci {daRighe}: la differenza ({valore}, trasporto o imballo) va indicata nelle condizioni di trasporto o riconciliata nelle voci prima di scegliere.", { doc: formatCurrency(doc), daRighe: formatCurrency(daRighe), valore: formatCurrency(doc - daRighe) })}</span>
                </div>
              );
            })()}
            {aggiudicaA&&confronti[aggiudicaA.id]?.scaduta&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{tTesto("L’offerta è scaduta. Chiedi conferma al fornitore e aggiorna la validità prima di scegliere.")}</p>}
            {aggiudicaA&&!confronti[aggiudicaA.id]?.coerente&&<p role="alert" className="rounded-lg bg-red-50 p-3 text-xs text-red-700">{tTesto("Il totale documento non coincide con voci e trasporto. Correggi gli importi prima di aggiudicare.")}</p>}
            {aggiudicaA && migliori.size > 0 && (confronti[aggiudicaA.id]?.totale ?? 0) > minimo && (
              <div className="flex gap-2 rounded-lg border border-orange-200 bg-card p-2.5 text-xs">
                <AlertTriangle className="h-4 w-4 shrink-0 text-orange-600" />
                <span>
                  {tTesto("Non è l'offerta più bassa. Se scegli comunque questo fornitore, scrivi perché: fra sei mesi nessuno se lo ricorderà.")}
                </span>
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="rdo-motivo">{tTesto("Perché questo fornitore (facoltativo)")}</Label>
              <Textarea
                id="rdo-motivo"
                rows={2}
                value={motivazione}
                onChange={(e) => setMotivazione(e.target.value)}
                placeholder={tTesto("Es. consegna in 3 giorni contro 15, ci serve per lunedì.")}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setAggiudicaA(null); setMotivazione(""); }}>{tTesto("Annulla")}</Button>
            <Button
              disabled={aggiudica.isPending || editingOffers.some(id=>fornitori.some(f=>f.id===id)) || updateFornitore.isPending || setQuote.isPending || !aggiudicaA || senzaVociDisponibili || !!confronti[aggiudicaA.id]?.scaduta || !confronti[aggiudicaA.id]?.coerente || (aggiudicaA.trasporto_tipo==="extra"&&aggiudicaA.costo_trasporto==null) || !((confronti[aggiudicaA.id]?.totale ?? 0) > 0)}
              onClick={() => {
                if (!aggiudicaA || aggiudicaInCorso.current) return;
                aggiudicaInCorso.current = true;
                aggiudica.mutate(
                  { rfq_supplier_id: aggiudicaA.id, motivazione: motivazione.trim() || undefined },
                  {
                    onSettled: () => { aggiudicaInCorso.current = false; },
                    onSuccess: (r) => {
                      setAggiudicaA(null);
                      setMotivazione("");
                      navigate(`/azienda/ordini-acquisto/${r.purchaseOrderId}`);
                    },
                  },
                );
              }}
            >
              <Send className="h-4 w-4" />
              {aggiudica.isPending ? tTesto("Creazione ordine...") : tTesto("Scegli fornitore e crea bozza")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
