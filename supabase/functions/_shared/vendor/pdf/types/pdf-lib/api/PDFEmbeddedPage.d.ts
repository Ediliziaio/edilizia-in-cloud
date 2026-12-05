import Embeddable from "./Embeddable.d.ts";
import PDFDocument from "./PDFDocument.d.ts";
import { PDFPageEmbedder, PDFRef } from "../core/index.d.ts";
export default class PDFEmbeddedPage implements Embeddable {
    static of: (ref: PDFRef, doc: PDFDocument, embedder: PDFPageEmbedder) => PDFEmbeddedPage;
    readonly ref: PDFRef;
    readonly doc: PDFDocument;
    readonly width: number;
    readonly height: number;
    private alreadyEmbedded;
    private readonly embedder;
    private constructor();
    scale(factor: number): {
        width: number;
        height: number;
    };
    size(): {
        width: number;
        height: number;
    };
    embed(): Promise<void>;
}
