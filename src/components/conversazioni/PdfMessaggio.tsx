import { leggiByte } from "@/lib/files/leggiByte";
import { useEffect, useState } from "react";
import { PdfLocaleOda } from "@/components/orders/AnteprimaLocaleOda";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export async function leggiPdf(url: string, nome: string, signal: AbortSignal) {
  const response = await fetch(url, { signal, credentials: "omit", referrerPolicy: "no-referrer" });
  if (!response.ok || !response.body) throw Error("PDF");
  const limit = 32 * 1024 * 1024;
  const reader = response.body.getReader();
  const parts: ArrayBuffer[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw Error("PDF");
      parts.push(new Uint8Array(value).buffer);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  const file = new File(parts, nome, { type: "application/pdf" });
  if (!new TextDecoder().decode(await leggiByte(file.slice(0, 1024))).includes("%PDF-")) throw Error("PDF");
  return file;
}

export function PdfMessaggio({url, nome}: {url: string; nome: string}) {
  const t = useT();
  const [file, setFile] = useState<File | null | undefined>();
  useEffect(() => {
    const controller = new AbortController();
    setFile(undefined);
    void leggiPdf(url, nome, controller.signal).then(result => {
      if (!controller.signal.aborted) setFile(result);
    }).catch(() => { if (!controller.signal.aborted) setFile(null); });
    return () => controller.abort();
  }, [url, nome]);
  if (file) return <PdfLocaleOda file={file} errorLabel={t("Anteprima non disponibile")} />;
  return <p role="status">{file === null ? t("Anteprima non disponibile") : t("Preparo l'anteprima…")}</p>;
}
