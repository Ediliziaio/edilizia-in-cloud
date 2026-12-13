import PDFDict from "../objects/PDFDict.d.ts";
import PDFRef from "../objects/PDFRef.d.ts";
import PDFContext from "../PDFContext.d.ts";
import PDFAcroField from "./PDFAcroField.d.ts";
declare class PDFAcroNonTerminal extends PDFAcroField {
    static fromDict: (dict: PDFDict, ref: PDFRef) => PDFAcroNonTerminal;
    static create: (context: PDFContext) => PDFAcroNonTerminal;
    addField(field: PDFRef): void;
    normalizedEntries(): {
        Kids: import("../objects/PDFArray.d.ts").default;
    };
}
export default PDFAcroNonTerminal;
