import Embeddable from "./Embeddable.d.ts";
import PDFDocument from "./PDFDocument.d.ts";
import JavaScriptEmbedder from "../core/embedders/JavaScriptEmbedder.d.ts";
import { PDFRef } from "../core/index.d.ts";
export default class PDFJavaScript implements Embeddable {
    static of: (ref: PDFRef, doc: PDFDocument, embedder: JavaScriptEmbedder) => PDFJavaScript;
    readonly ref: PDFRef;
    readonly doc: PDFDocument;
    private alreadyEmbedded;
    private readonly embedder;
    private constructor();
    embed(): Promise<void>;
}
