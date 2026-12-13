import PDFDict from "../objects/PDFDict.d.ts";
import PDFAcroChoice from "./PDFAcroChoice.d.ts";
import PDFContext from "../PDFContext.d.ts";
import PDFRef from "../objects/PDFRef.d.ts";
declare class PDFAcroListBox extends PDFAcroChoice {
    static fromDict: (dict: PDFDict, ref: PDFRef) => PDFAcroListBox;
    static create: (context: PDFContext) => PDFAcroListBox;
}
export default PDFAcroListBox;
