import PDFDict from "../objects/PDFDict.d.ts";
import PDFAcroChoice from "./PDFAcroChoice.d.ts";
import PDFContext from "../PDFContext.d.ts";
import PDFRef from "../objects/PDFRef.d.ts";
declare class PDFAcroComboBox extends PDFAcroChoice {
    static fromDict: (dict: PDFDict, ref: PDFRef) => PDFAcroComboBox;
    static create: (context: PDFContext) => PDFAcroComboBox;
}
export default PDFAcroComboBox;
