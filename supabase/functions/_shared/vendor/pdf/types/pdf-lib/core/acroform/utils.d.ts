import PDFDict from "../objects/PDFDict.d.ts";
import PDFArray from "../objects/PDFArray.d.ts";
import PDFRef from "../objects/PDFRef.d.ts";
import PDFAcroField from "./PDFAcroField.d.ts";
export declare const createPDFAcroFields: (kidDicts?: PDFArray | undefined) => [
    PDFAcroField,
    PDFRef
][];
export declare const createPDFAcroField: (dict: PDFDict, ref: PDFRef) => PDFAcroField;
