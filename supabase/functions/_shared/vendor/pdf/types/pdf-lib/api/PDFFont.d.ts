import Embeddable from "./Embeddable.d.ts";
import PDFDocument from "./PDFDocument.d.ts";
import { CustomFontEmbedder, PDFHexString, PDFRef, StandardFontEmbedder } from "../core/index.d.ts";
export declare type FontEmbedder = CustomFontEmbedder | StandardFontEmbedder;
export default class PDFFont implements Embeddable {
    static of: (ref: PDFRef, doc: PDFDocument, embedder: FontEmbedder) => PDFFont;
    readonly ref: PDFRef;
    readonly doc: PDFDocument;
    readonly name: string;
    private modified;
    private readonly embedder;
    private constructor();
    encodeText(text: string): PDFHexString;
    widthOfTextAtSize(text: string, size: number): number;
    heightAtSize(size: number, options?: {
        descender?: boolean;
    }): number;
    sizeAtHeight(height: number): number;
    getCharacterSet(): number[];
    embed(): Promise<void>;
}
