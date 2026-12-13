/** PDF.js 4.0.379 surface consumed by the private server reader. */
import type { PdfDocumentLike } from "../../../pdfLettura.ts";
export const GlobalWorkerOptions: { workerSrc: string };
export const OPS: Readonly<Record<string, number>>;
export function getDocument(options: {
  data: Uint8Array;
  useSystemFonts: boolean;
  disableFontFace: boolean;
  isEvalSupported: boolean;
  verbosity: number;
}): { promise: Promise<PdfDocumentLike>; destroy(): Promise<void> };
