import { lazy, Suspense, useState } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { Dialog } from "@/components/ui/dialog";
import { FINESTRA_DOCUMENTO, TestataDocumento } from "@/components/shared/FinestraDocumento";
import { DialogContentOperativo as DialogContent } from "@/components/orders/generali/design/ContestoOperativo";
import { supabase } from "@/integrations/supabase/client";
import {
  nomeFileDocumento,
  type DocumentoOperativo,
} from "@/lib/documentiOperativi/modello";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
const PdfViewer = lazy(() => import("@/components/ui/pdf-viewer").then((m) => ({ default: m.PdfViewer })));
export function DocumentoAnteprimaDialog({
  documento,
  descrizione,
  file,
  onClose,
}: {
  documento?: DocumentoOperativo;
  descrizione?: string;
  file?: { path: string; bucket: string; name: string };
  onClose: () => void;
}) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const [snapshot] = useState(documento);
  const [originalFile] = useState(file);
  if (!effectiveCompany) return null;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent struttura="contenuta" className={FINESTRA_DOCUMENTO}>
        <TestataDocumento
          titolo={t("Anteprima PDF · {nome}", { nome: snapshot?.numero ?? originalFile?.name ?? "" })}
          descrizione={snapshot
            ? `${snapshot.destinatario.nome} · ${descrizione ?? t("Dati salvati al momento dell’apertura.")}`
            : t("Allegato originale conservato nell’email.")}
        />
        <div className="min-h-0 flex-1 overflow-hidden">
          <Suspense fallback={<p role="status" className="p-4 text-sm">{t("Caricamento anteprima…")}</p>}>
            <PdfViewer
              chiave={JSON.stringify(snapshot ?? originalFile)}
              nomeFile={snapshot ? nomeFileDocumento(snapshot) : (originalFile?.name ?? "documento.pdf")}
              leggi={async () => {
                if (originalFile) {
                  const { data, error } = await supabase.storage
                    .from(originalFile.bucket)
                    .download(originalFile.path);
                  if (error)
                    throw new Error(
                      t("PDF non disponibile per questo utente. Aprilo dalla casella del mittente oppure riprova."),
                    );
                  return data;
                }
                if (!snapshot) throw new Error(t("Documento non disponibile"));
                const { generaPdfOperativo } =
                  await import("@/lib/documentiOperativi/pdf");
                return generaPdfOperativo(snapshot, effectiveCompany);
              }}
            />
          </Suspense>
        </div>
      </DialogContent>
    </Dialog>
  );
}
