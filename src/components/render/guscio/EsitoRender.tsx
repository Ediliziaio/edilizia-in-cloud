/** Dopo «Genera render»: l'errore spiegato, e ciò che si può fare col risultato. Uguale in tutti i render. */
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Download, FileText, ImagePlus, Loader2, RefreshCw, Share2, SlidersHorizontal } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { BeforeAfterSlider } from "@/components/render/BeforeAfterSlider";
import { MandaRenderMobile } from "@/components/render/MandaRenderMobile";
import { RenderCrmLinker } from "@/components/render/RenderCrmLinker";
import { RenderPdfDownloadButton } from "@/components/render/RenderPdfDownloadButton";
import { downloadRenderImage } from "@/lib/render/downloadRenderImage";
import { useIsMobile } from "@/hooks/use-mobile";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function ConfrontoRender({ prima, dopo }: { prima: string | null; dopo: string }) {
  const t = useT();
  // Una foto verticale larga quanto la colonna uscirebbe dallo schermo: da computer si vede tutta insieme.
  const [forma, setForma] = useState<number | null>(null);
  useEffect(() => {
    if (!prima) return;
    let vivo = true;
    const img = new window.Image();
    img.onload = () => { if (vivo && img.naturalHeight) setForma(img.naturalWidth / img.naturalHeight); };
    img.src = prima;
    return () => { vivo = false; };
  }, [prima]);
  return prima
    ? <div className="mx-auto lg:max-w-[calc((100dvh-9rem)*var(--forma))]" style={{ "--forma": forma ?? 9 } as CSSProperties}>
        <BeforeAfterSlider beforeUrl={prima} afterUrl={dopo} className="rounded-xl border" />
      </div>
    : <img src={dopo} alt={t("Render")} className="w-full rounded-xl border object-contain" />;
}

export interface Fallimento {
  /** Al posto di «Render non riuscito», quando c'è di più da dire. */
  titolo?: string;
  messaggio: string;
  /** Abbiamo smesso di aspettare noi: il render può ancora arrivare. */
  scaduto?: boolean;
}

export function ErroreRender({ titolo, messaggio, scaduto, onRiprova, onScelte }: Fallimento & { onRiprova: () => void; onScelte: () => void }) {
  const t = useT();
  const copia = async () => {
    try {
      await navigator.clipboard.writeText(messaggio);
      toast.success(t("Dettagli errore copiati. Inviali al supporto se il problema persiste."));
    } catch {
      toast.error(t("Impossibile copiare. Annota manualmente il messaggio sopra."));
    }
  };
  return (
    <div role="alert" className="space-y-3 rounded-xl border border-destructive/30 bg-destructive/5 p-4">
      <p className="flex items-center gap-2 text-sm font-semibold text-destructive"><AlertTriangle className="h-4 w-4 shrink-0" />{titolo ?? (scaduto ? t("Ci sta mettendo troppo") : t("Render non riuscito"))}</p>
      <p className="break-words text-sm">{messaggio}</p>
      <p className="text-xs text-muted-foreground">{scaduto
        ? t("Foto e scelte sono ancora qui. Il render può ancora arrivare: guarda in Archivio prima di riprovare, così non usi un altro credito.")
        : t("Foto e scelte sono ancora qui. Un render non riuscito non consuma il credito.")}</p>
      <div className="flex flex-wrap gap-2 max-md:flex-col max-md:[&>button]:h-11">
        <Button onClick={onRiprova} className="gap-2 bg-orange-600 text-white hover:bg-orange-700"><RefreshCw className="h-4 w-4" />{t("Riprova")}</Button>
        <Button variant="outline" onClick={onScelte} className="gap-2"><SlidersHorizontal className="h-4 w-4" />{t("Modifica scelte")}</Button>
        <Button variant="ghost" size="sm" onClick={() => void copia()}>{t("Copia dettagli")}</Button>
      </div>
    </div>
  );
}

export function AzioniRisultato({ prima, dopo, nome, titolo, contatto, sessioneInfissi, dopoErrore, onNuovo, children }: {
  prima: string | null;
  dopo: string;
  /** Nome dei file, senza estensione: «render-bagno». */
  nome: string;
  /** Titolo del PDF prima/dopo. */
  titolo: string;
  contatto: { contactId: string | null; opportunityId: string | null; onContactChange: (id: string | null) => void; onOpportunityChange: (id: string | null) => void };
  /** Solo infissi: il preventivo ricorda anche la sessione. */
  sessioneInfissi?: string | null;
  /** L'ultima correzione non è riuscita: questo è il render di prima, e il pulsante pieno è «Riprova». */
  dopoErrore?: boolean;
  onNuovo: () => void;
  children?: ReactNode;
}) {
  const t = useT();
  const telefono = useIsMobile();
  const navigate = useNavigate();
  const [scarico, setScarico] = useState(false);
  const { contactId } = contatto;

  const scarica = async () => {
    if (scarico) return;
    setScarico(true);
    try {
      await downloadRenderImage(dopo, `${nome}-${Date.now()}.png`);
    } catch {
      toast.error(t("Download fallito. Tieni premuto sull'immagine per salvarla."));
    } finally {
      setScarico(false);
    }
  };
  const inPreventivo = () => {
    const qs = new URLSearchParams({ render_url: dopo });
    if (contactId) qs.set("contact_id", contactId);
    if (sessioneInfissi) qs.set("render_session_id", sessioneInfissi);
    navigate(`/azienda/marketing/preventivi/nuovo?${qs}`);
  };
  const pieno = !telefono && !dopoErrore && !!contactId;
  const preventivo = (
    <Button onClick={inPreventivo} disabled={!contactId} variant={pieno ? "default" : "outline"} className={pieno ? "w-full gap-2 bg-orange-600 text-white hover:bg-orange-700" : "w-full gap-2 max-md:h-11"}>
      <FileText className="h-4 w-4" />{contactId ? t("Metti nel preventivo") : t("Collega un contatto per il preventivo")}
    </Button>
  );
  return (
    <>
      {!dopoErrore && <p role="status" className="flex items-center gap-2 text-sm font-semibold"><CheckCircle2 className="h-4 w-4 text-green-600" />{t("Render completato")}</p>}
      {telefono && <MandaRenderMobile resultUrl={dopo} nomeFile={nome} className="h-12 w-full text-base" />}
      <RenderCrmLinker contactId={contactId} opportunityId={contatto.opportunityId} onContactChange={contatto.onContactChange} onOpportunityChange={contatto.onOpportunityChange} />
      {preventivo}
      <div className="grid grid-cols-2 gap-2 max-md:[&_button]:h-11">
        <Button variant="outline" className="gap-2" onClick={() => void scarica()} disabled={scarico}>
          {scarico ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}{t("Scarica")}
        </Button>
        <RenderPdfDownloadButton beforeUrl={prima} afterUrl={dopo} title={titolo} subtitle={t("Confronto prima / dopo")} filename={`${nome}.pdf`} size="default" variant="outline" allowMobile label="PDF" />
        {!telefono && (
            <Button variant="outline" className="gap-2" onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(`${t("Ecco come verrà dopo i lavori:")}\n${dopo}`)}`, "_blank", "noopener")}>
              <Share2 className="h-4 w-4" />WhatsApp
            </Button>
        )}
        <Button variant="outline" className="gap-2" onClick={onNuovo}><ImagePlus className="h-4 w-4" />{t("Nuovo render")}</Button>
      </div>
      {children}
    </>
  );
}
