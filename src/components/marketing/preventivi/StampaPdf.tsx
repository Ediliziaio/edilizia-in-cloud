import { useEffect, useRef, useState, lazy, Suspense } from "react";
import { ChevronDown, Download, ExternalLink, FileSignature, FileText, Loader2, Printer } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useAuth } from "@/contexts/AuthContext";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { salvaDocumento } from "@/lib/mobile/salvaDocumento";
import { createPdfPreviewUrl, revokePdfPreviewUrl } from "@/lib/pdfPreviewSource";
import { generaPdfDalPopup, versioniPdf, type PdfPronto } from "@/lib/preventivi/pdfDalPopup";
import type { UnifiedRow } from "./UnifiedPreventiviList";

import { FINESTRA_DOCUMENTO, TestataDocumento } from "@/components/shared/FinestraDocumento";

const PdfViewer = lazy(() => import("@/components/ui/pdf-viewer").then(m => ({ default: m.PdfViewer })));

/** Per chi lavora, non per il cliente: scaricarle non vuol dire averlo mandato. */
const COPIE_INTERNE = ["senza-prezzi", "tecnica", "elenco-prezzi"];

type Documento = { nome: string; nomeFile: string; blob: Blob; url: string; perCliente: boolean };
export type DocumentoFirmato = { nome: string; nota?: string; apri: () => Promise<PdfPronto> | void };

/** «Stampa PDF»: si sceglie la versione, si guarda, e da lì si stampa o si scarica. Non invia niente al cliente. */
export function StampaPdf({ r, firmati = [], onScaricato }: {
  r: UnifiedRow; firmati?: DocumentoFirmato[];
  /** È uscita una copia del preventivo per il cliente. */
  onScaricato?: () => void;
}) {
  const t = useT();
  const { effectiveCompany, user } = useAuth();
  const [inCorso, avvia] = useState(false);
  const [documento, mostra] = useState<Documento | null>(null);
  const riquadro = useRef<HTMLIFrameElement>(null);
  const montato = useRef(true);
  useEffect(() => { montato.current = true; return () => { montato.current = false; }; }, []);
  const url = documento?.url;
  useEffect(() => () => { if (url) revokePdfPreviewUrl(url); }, [url]);
  if (!effectiveCompany || !user) return null;

  const prepara = async (nome: string, genera: () => Promise<PdfPronto>, perCliente = false) => {
    avvia(true);
    const avviso = toast.loading(t("Preparo il PDF…"));
    try {
      const pronto = await genera();
      toast.dismiss(avviso);
      // Il fotovoltaico passa dalla stampa del browser: il PDF è già uscito da lì.
      if (!pronto && perCliente && montato.current) onScaricato?.();
      if (pronto && montato.current) mostra({ nome, perCliente, ...pronto, url: createPdfPreviewUrl(pronto.blob) });
    } catch (e) {
      toast.error(t("PDF non generato"), { id: avviso, description: e instanceof Error ? t(e.message) : undefined });
    } finally {
      if (montato.current) avvia(false);
    }
  };
  const stampa = () => {
    try {
      const finestra = riquadro.current?.contentWindow;
      if (!finestra) throw new Error();
      finestra.focus();
      finestra.print();
    } catch {
      if (url) window.open(url, "_blank");
    }
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="outline" disabled={inCorso}>
            {inCorso ? <Loader2 className="mr-1.5 size-4 animate-spin" /> : <Printer className="mr-1.5 size-4" />}
            {t("Stampa PDF")}
            <ChevronDown className="ml-1 size-3.5 text-muted-foreground" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-80 max-w-[calc(100vw-2rem)]">
          {firmati.length > 0 && (
            <>
              <DropdownMenuLabel className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Documenti firmati")}</DropdownMenuLabel>
              {firmati.map((f) => (
                <DropdownMenuItem key={f.nome} className="items-start gap-2.5" onSelect={() => { const esito = f.apri(); if (esito) void prepara(f.nome, () => esito); }}>
                  <FileSignature className="mt-0.5 size-4 shrink-0 text-emerald-700" />
                  <span className="min-w-0">{f.nome}{f.nota && <span className="block truncate text-xs text-muted-foreground">{f.nota}</span>}</span>
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuLabel className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Scegli la versione")}</DropdownMenuLabel>
          {versioniPdf(r.tipo).map((v) => (
            <DropdownMenuItem key={v.chiave} className="items-start gap-2.5"
              onSelect={() => void prepara(t(v.nome), () => generaPdfDalPopup({ tipo: r.tipo, id: r.id, numero: r.numero, versione: v.chiave, azienda: effectiveCompany, utenteId: user.id }), !COPIE_INTERNE.includes(v.chiave))}>
              <FileText className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
              <span>{t(v.nome)}<span className="block text-xs text-muted-foreground">{t(v.nota)}</span></span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {documento && (
        <Dialog open onOpenChange={(v) => !v && mostra(null)}>
          <DialogContent className={FINESTRA_DOCUMENTO}>
            <TestataDocumento titolo={documento.nome} descrizione={`${r.numero} · ${r.cliente}`} />
            <div className="min-h-0 flex-1"><Suspense fallback={null}>
              <PdfViewer leggi={async () => documento.blob} chiave={documento.url} nomeFile={documento.nomeFile} conScarica={false} />
            </Suspense></div>
            {/* Fuori dallo schermo: serve solo a «Stampa», che usa la stampa dei PDF del browser. */}
            <iframe ref={riquadro} title={t("Stampa")} aria-hidden="true" tabIndex={-1} src={`${documento.url}#navpanes=0&view=FitH`} className="fixed -left-[300vw] top-0 hidden h-[70dvh] w-[56rem] md:block" />
            <DialogFooter className="shrink-0 gap-2 border-t px-4 py-2.5">
              <Button asChild variant="outline">
                <a href={documento.url} target="_blank" rel="noopener noreferrer"><ExternalLink className="mr-1.5 size-4" />{t("Apri in una nuova scheda")}</a>
              </Button>
              <Button variant="outline" onClick={() => void salvaDocumento(documento.blob, documento.nomeFile).then((ok) => { if (ok && documento.perCliente) onScaricato?.(); })}><Download className="mr-1.5 size-4" />{t("Scarica")}</Button>
              <Button className="max-md:hidden" onClick={stampa}><Printer className="mr-1.5 size-4" />{t("Stampa")}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
