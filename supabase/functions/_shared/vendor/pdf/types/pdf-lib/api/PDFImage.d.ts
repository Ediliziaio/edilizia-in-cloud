import Embeddable from "./Embeddable.d.ts";
import PDFDocument from "./PDFDocument.d.ts";
import { JpegEmbedder, PDFRef, PngEmbedder } from "../core/index.d.ts";
export declare type ImageEmbedder = JpegEmbedder | PngEmbedder;
export default class PDFImage implements Embeddable {
    static of: (ref: PDFRef, doc: PDFDocument, embedder: ImageEmbedder) => PDFImage;
    readonly ref: PDFRef;
    readonly doc: PDFDocument;
    readonly width: number;
    readonly height: number;
    private embedder;
    private embedTask;
    private constructor();
    scale(factor: number): {
        width: number;
        height: number;
    };
    scaleToFit(width: number, height: number): {
        width: number;
        height: number;
    };
    size(): {
        width: number;
        height: number;
    };
    embed(): Promise<void>;
}
