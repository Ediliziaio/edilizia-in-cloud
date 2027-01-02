import {
  erroreDocumento,
  MAX_DOCUMENTO_BYTE,
  MAX_PAGINE_DDT,
  mimeDocumento,
} from "@/lib/ddt/preparaDocumento";

export function destinazioni(files: File[], interno: boolean) {
  if (
    !files.length ||
    files.length > MAX_PAGINE_DDT ||
    files.some((f) => erroreDocumento(f) || mimeDocumento(f) !== f.type) ||
    files.reduce((n, f) => n + f.size, 0) > MAX_DOCUMENTO_BYTE
  )
    return null;
  const foto = files.every((f) => f.type.startsWith("image/"));
  return { spesa: interno && foto && files.length === 1, foto };
}

export async function riceviCondivisione(id: string): Promise<File[]> {
  const worker = navigator.serviceWorker?.controller;
  if (!worker || !/^[a-f0-9-]{36}$/i.test(id)) return [];
  const { port1, port2 } = new MessageChannel();
  return new Promise<File[]>((resolve) => {
    const chiudi = (files: File[]) => {
      clearTimeout(timer);
      port1.close();
      resolve(files);
    };
    const timer = setTimeout(() => chiudi([]), 5000);
    port1.onmessage = ({ data }) =>
      chiudi(
        Array.isArray(data) && data.every((f) => f instanceof File) ? data : [],
      );
    port1.onmessageerror = () => chiudi([]);
    try {
      worker.postMessage({ tipo: "campo-documenti", id }, [port2]);
    } catch {
      chiudi([]);
    }
  });
}
