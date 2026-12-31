import { lazy, Suspense, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { FINESTRA_DOCUMENTO, TestataDocumento } from "@/components/shared/FinestraDocumento";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const PdfViewer = lazy(() => import("@/components/ui/pdf-viewer").then(m => ({ default: m.PdfViewer })));

interface Props {
  file: { blob: Blob; filename: string } | null;
  titolo: string;
  descrizione: string;
  azione: string;
  inCorso?: boolean;
  onConferma: () => void;
  onChiudi: () => void;
}

/** Il PDF com'è prima che esca: si vede, poi si decide. */
export function AnteprimaPdfDialog({ file, titolo, descrizione, azione, inCorso, onConferma, onChiudi }: Props) {
  const t = useT();
  // Un file rigenerato è un altro documento, anche se si chiama uguale.
  const [versione, setVersione] = useState(0);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- conta i file ricevuti, per rileggere il nuovo
  useEffect(() => { setVersione(n => n + 1); }, [file]);

  return (
    <Dialog open={!!file} onOpenChange={(aperto) => { if (!aperto) onChiudi(); }}>
      <DialogContent className={FINESTRA_DOCUMENTO}>
        <TestataDocumento titolo={titolo} descrizione={descrizione} />
        <div className="min-h-0 flex-1">
          {file && <Suspense fallback={<p role="status" className="p-4 text-sm text-muted-foreground">{t("Caricamento PDF…")}</p>}>
            <PdfViewer leggi={async () => file.blob} chiave={`${file.filename}-${versione}`} nomeFile={file.filename} conScarica={false} />
          </Suspense>}
        </div>
        <DialogFooter className="shrink-0 border-t px-4 py-2.5">
          <Button variant="outline" onClick={onChiudi} disabled={inCorso}>{t("Annulla")}</Button>
          <Button onClick={onConferma} disabled={inCorso}>
            {inCorso && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            {azione}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
