import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { riconosciFile } from "@/lib/storage/fileRiservati";
import { apriFileRiservato } from "@/lib/storagePrivato";

export function HrRegistroDocumenti({ documents }: { documents?: string[] }) {
  const t = useT();
  return <>{documents?.map((document, index) => <Button variant="ghost" size="sm" key={document} onClick={() => {
    const ref = riconosciFile(document);
    if (ref) void apriFileRiservato(ref.bucket, ref.path).catch(() => toast.error(t("Documento originale non disponibile.")));
  }}>{t("Documento originale {n}", { n: index + 1 })}</Button>)}</>;
}
