import { TestataAParte } from "@/components/shared/TestataTelefono";
import { ScadenzeDocumentoConcordate } from "@/components/scadenzario/ScadenzeDocumentoConcordate";
import { EditorFatturaCommessa } from "./EditorFatturaCommessa";
import { percorsoDocumentoGenerale, useAspettoOperativo } from "./generali/design/ContestoOperativo";
/** Avvolge le viste della commessa: i collegamenti a bolle, ordini e richieste aprono il popup. */
import { lazy, Suspense, useCallback, useMemo, useState, type MouseEvent, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Loader2 } from "lucide-react";
import { Dialog, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DialogContentOperativo as DialogContent } from "@/components/orders/generali/design/ContestoOperativo";
import { ErrorBoundary } from "@/components/error/ErrorBoundary";
import { refreshMaterialQueries } from "@/lib/orders/refreshMaterialQueries";
import { ContestoDocumentoPopup, chiudeIlPopup, documentoDaPercorso, useContestoDocumentoPopup, type DocumentoPopup } from "@/lib/orders/documentoPopup";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const DDTRicezioneDetail = lazy(() => import("@/pages/azienda/DDTRicezioneDetail"));
const PurchaseOrderDetail = lazy(() => import("@/pages/azienda/PurchaseOrderDetail"));
const SupplierRfqDetail = lazy(() => import("@/pages/azienda/SupplierRfqDetail"));
const DocumentoDetail = lazy(() => import("@/pages/azienda/fatturazione/DocumentoDetail"));

const DettaglioFatturaImportata = lazy(() => import("@/pages/azienda/fatturazione/DettaglioFatturaImportata"));

const TITOLI: Record<DocumentoPopup["tipo"], string> = { ddt: "Bolla", oda: "Ordine d’acquisto", rdo: "Richiesta d’offerta", documento: "Documento", importata: "Fattura importata" };

/**
 * Senza `orderId` vale fuori dalla commessa (fatture ricevute, scadenzario, mezzi): il documento si apre
 * sopra il pop-up da cui si è partiti, invece di cambiare pagina e chiudere tutto (18/12/2026).
 */
export function DocumentiInPopup({ orderId, children, conScadenze = false }: { orderId?: string; children: ReactNode; conScadenze?: boolean }) {
  const t = useT();
  const aspetto = useAspettoOperativo();
  const queryClient = useQueryClient();
  const [editorId, setEditorId] = useState<string | null>(null);
  const [documento, setDocumento] = useState<DocumentoPopup | null>(null);
  const chiudi = useCallback(() => {
    setDocumento(null);
    // Dal popup si può aver cambiato di tutto: quello che si vede sotto si rilegge.
    refreshMaterialQueries(queryClient);
    for (const k of ["scadenzario", "scadenze", "fatture-ricevute", "scadenze-documento-concordate"]) void queryClient.invalidateQueries({ queryKey: [k] });
    for (const k of ["linked-purchase-orders", "commessa-bolle-ddt", "commessa-fatture-fornitori", "supplier-rfqs"]) void queryClient.invalidateQueries({ queryKey: [k] });
  }, [queryClient]);
  const vaiFuori = useCallback((percorso: string) => {
    const doc = documentoDaPercorso(percorso);
    if (doc) {
      if (doc.modifica) { setDocumento(null); setEditorId(doc.id); }
      else setDocumento(doc);
      return true;
    }
    return false;
  }, []);
  const vaiDentro = useCallback((percorso: string) => {
    if (vaiFuori(percorso)) return true;
    if (orderId && chiudeIlPopup(percorso, orderId)) { chiudi(); return true; }
    setDocumento(null);
    return false;
  }, [vaiFuori, chiudi, orderId]);
  const intercetta = (vai: (p: string) => boolean) => (e: MouseEvent<HTMLElement>) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = (e.target as HTMLElement).closest?.("a[href]");
    const href = a?.getAttribute("href");
    if (href && a?.getAttribute("target") !== "_blank" && vai(href)) e.preventDefault();
  };
  const fuori = useMemo(() => ({ vai: vaiFuori, dentroIlPopup: false }), [vaiFuori]);
  const dentro = useMemo(() => ({ vai: vaiDentro, dentroIlPopup: true, idDocumento: documento?.id, parametriDocumento: documento?.ricerca }), [vaiDentro, documento?.id, documento?.ricerca]);
  return (
    <ContestoDocumentoPopup value={fuori}>
      {/* Fuori dalla commessa avvolge solo pop-up: il div non deve pesare nell'impaginazione. */}
      <div className={orderId ? undefined : "contents"} onClickCapture={intercetta(vaiFuori)}>{children}</div>
      {editorId && <EditorFatturaCommessa id={editorId} titolo="Modifica fattura" onChiudi={() => {
        const id = editorId; setEditorId(null); chiudi();
        setDocumento({ tipo: "documento", id, percorso: `/azienda/documenti/${id}/dettaglio` });
      }} />}
      {documento && (
        <Dialog open onOpenChange={(aperto) => { if (!aperto) chiudi(); }}>
          <DialogContent struttura="contenuta" className={`flex h-[92dvh] max-w-6xl flex-col gap-0 overflow-hidden p-0${conScadenze ? " scadenzario-documento-completo" : ""}`} onClickCapture={intercetta(vaiDentro)}
            // Senza, il fuoco va sul primo campo e il documento si apre già scrollato.
            onOpenAutoFocus={(e) => e.preventDefault()}>
            {/* La barra resta ferma: la X non finisce più sopra i bottoni del documento. */}
            <div className="commessa-document-bar flex shrink-0 items-center gap-3 border-b px-4 py-2.5 pr-12">
              <DialogTitle className="text-sm font-semibold">{t(TITOLI[documento.tipo])}</DialogTitle>
              <DialogDescription className="sr-only">{t(conScadenze ? "Si apre senza lasciare lo scadenzario." : orderId ? "Si apre senza lasciare la commessa." : "Si apre senza lasciare la pagina.")}</DialogDescription>
              <a aria-label={t("Apri in una scheda")} href={percorsoDocumentoGenerale(documento.percorso + (documento.ricerca ?? ""), aspetto?.generaleId)} data-pagina-intera target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 text-xs text-muted-foreground underline-offset-2 hover:underline">
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /><span className="max-sm:hidden">{t("Apri in una scheda")}</span>
              </a>
            </div>
            {conScadenze && ["documento", "importata"].includes(documento.tipo) && <ScadenzeDocumentoConcordate documentoId={documento.id} />}
            {/* Un documento nuovo riparte dall'inizio: senza chiave teneva lo scorrimento di quello prima. */}
            <div key={documento.id} className="min-h-0 flex-1 overflow-y-auto p-4 max-sm:p-3">
              <TestataAParte><ContestoDocumentoPopup value={dentro}>
                <ErrorBoundary title={t("Documento non disponibile")}>
                  <Suspense fallback={<div role="status" className="flex justify-center p-10"><Loader2 className="h-6 w-6 animate-spin" aria-label={t("Caricamento")} /></div>}>
                    {documento.tipo === "ddt" && <DDTRicezioneDetail key={documento.id} />}
                    {documento.tipo === "oda" && <PurchaseOrderDetail key={documento.id} />}
                    {documento.tipo === "rdo" && <SupplierRfqDetail key={documento.id} />}
                    {documento.tipo === "documento" && <DocumentoDetail key={documento.id} />}
                    {documento.tipo === "importata" && <DettaglioFatturaImportata key={documento.id} />}
                  </Suspense>
                </ErrorBoundary>
              </ContestoDocumentoPopup></TestataAParte>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </ContestoDocumentoPopup>
  );
}

/**
 * Per i pop-up che si aprono da più pagine (es. il riepilogo della fattura ricevuta): dentro la commessa
 * c'è già chi apre i documenti; altrove ci pensa questo, così un clic su «ODA-…» non chiude il pop-up.
 */
export function DocumentiInPopupSeServe({ children }: { children: ReactNode }) {
  if (useContestoDocumentoPopup()) return <>{children}</>;
  return <DocumentiInPopup>{children}</DocumentiInPopup>;
}
