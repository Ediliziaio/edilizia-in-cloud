import PDFContext from "../PDFContext.d.ts";
import PDFDict from "../objects/PDFDict.d.ts";
import PDFArray from "../objects/PDFArray.d.ts";
import PDFRef from "../objects/PDFRef.d.ts";
import PDFAcroField from "./PDFAcroField.d.ts";
declare class PDFAcroForm {
    readonly dict: PDFDict;
    static fromDict: (dict: PDFDict) => PDFAcroForm;
    static create: (context: PDFContext) => PDFAcroForm;
    private constructor();
    Fields(): PDFArray | undefined;
    getFields(): [
        PDFAcroField,
        PDFRef
    ][];
    getAllFields(): [
        PDFAcroField,
        PDFRef
    ][];
    addField(field: PDFRef): void;
    removeField(field: PDFAcroField): void;
    normalizedEntries(): {
        Fields: PDFArray;
    };
}
export default PDFAcroForm;
