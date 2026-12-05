import PDFDict from "../objects/PDFDict.d.ts";
import PDFRef from "../objects/PDFRef.d.ts";
import PDFAcroTerminal from "./PDFAcroTerminal.d.ts";
declare class PDFAcroSignature extends PDFAcroTerminal {
    static fromDict: (dict: PDFDict, ref: PDFRef) => PDFAcroSignature;
}
export default PDFAcroSignature;
