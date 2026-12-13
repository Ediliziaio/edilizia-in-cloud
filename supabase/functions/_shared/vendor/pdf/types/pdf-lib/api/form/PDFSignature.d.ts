import PDFDocument from "../PDFDocument.d.ts";
import PDFField from "./PDFField.d.ts";
import { PDFRef, PDFAcroSignature } from "../../core/index.d.ts";
export default class PDFSignature extends PDFField {
    static of: (acroSignature: PDFAcroSignature, ref: PDFRef, doc: PDFDocument) => PDFSignature;
    readonly acroField: PDFAcroSignature;
    private constructor();
    needsAppearancesUpdate(): boolean;
}
