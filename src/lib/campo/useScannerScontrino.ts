import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  MAX_DOCUMENTO_OCR_BYTE,
  mimeDocumentoOcr,
} from "../../../shared/documenti/formati";
import { copiaLeggibileDocumento } from "@/lib/files/qualitaDocumento";
import { compressImage } from "@/lib/campo/compressImage";
import { automatica } from "@/lib/scanner/scansione";
import { senzaRete } from "@/lib/campo/timbra";
import {
  pulisciScontrino,
  type ScontrinoLetto,
} from "@/lib/campo/scontrinoLetto";
import { supabase } from "@/integrations/supabase/client";

export function useScannerScontrino(
  oggi: string,
  applica: (dati: ScontrinoLetto | null) => void,
) {
  const t = useT();
  const [foto, setFoto] = useState<File | null>(null);
  const [copia, setCopia] = useState<File | null | undefined>();
  const [lettura, stato] = useState<"no" | "leggo" | "letto" | "non_letto">(
    "no",
  );
  const attiva = useRef<AbortController | null>(null);
  useEffect(() => () => attiva.current?.abort(), []);

  function rimuovi() {
    attiva.current?.abort();
    setFoto(null);
    setCopia(undefined);
    stato("no");
    applica(null);
  }

  async function scegli(file: File, modifica?: File | null, leggi = true) {
    if (
      !file.size ||
      file.size > MAX_DOCUMENTO_OCR_BYTE ||
      !/^image\/(jpeg|png|webp|heic|heif|bmp)$/.test(mimeDocumentoOcr(file))
    ) {
      toast.error(t("Scegli una foto dello scontrino fino a 18 MB."));
      return;
    }
    rimuovi();
    setFoto(file);
    setCopia(modifica);
    if (!leggi || senzaRete()) return;
    const controller = new AbortController();
    const { signal } = controller;
    attiva.current = controller;
    stato("leggo");
    try {
      const origine = await copiaLeggibileDocumento(file);
      const pagina =
        modifica === undefined
          ? await automatica(origine, signal)
          : (modifica ?? origine);
      signal.throwIfAborted();
      const blob = await compressImage(pagina, 1800, 0.9).catch(() => pagina);
      if (blob.size > 6 * 1024 * 1024) throw Error();
      const base64 = await new Promise<string>((ok, ko) => {
        const r = new FileReader();
        r.onload = () => ok(String(r.result).split(",")[1] ?? "");
        r.onerror = () => ko(r.error);
        r.readAsDataURL(blob);
      });
      signal.throwIfAborted();
      const { data, error } = await supabase.functions.invoke(
        "campo-scontrino-leggi",
        {
          body: { base64, mime: blob.type || mimeDocumentoOcr(pagina) },
          signal,
        },
      );
      if (error) throw error;
      if (signal.aborted) return;
      const letto = pulisciScontrino(data, oggi);
      applica(letto);
      stato(letto.importo ? "letto" : "non_letto");
    } catch {
      if (!signal.aborted) stato("non_letto");
    }
  }
  return { foto, copia, lettura, scegli, rimuovi };
}
