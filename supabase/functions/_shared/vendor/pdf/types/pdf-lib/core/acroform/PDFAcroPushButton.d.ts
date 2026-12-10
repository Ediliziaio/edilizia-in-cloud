import PDFDict from "../objects/PDFDict.d.ts";
import PDFAcroButton from "./PDFAcroButton.d.ts";
import PDFContext from "../PDFContext.d.ts";
import PDFRef from "../objects/PDFRef.d.ts";
declare class PDFAcroPushButton extends PDFAcroButton {
    static fromDict: (dict: PDFDict, ref: PDFRef) => PDFAcroPushButton;
    static create: (context: PDFContext) => PDFAcroPushButton;
}
export default PDFAcroPushButton;
