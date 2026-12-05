import PDFContext from "../PDFContext.d.ts";
import PDFDict from "../objects/PDFDict.d.ts";
import PDFNumber from "../objects/PDFNumber.d.ts";
import PDFString from "../objects/PDFString.d.ts";
import PDFHexString from "../objects/PDFHexString.d.ts";
import PDFRef from "../objects/PDFRef.d.ts";
import PDFAcroTerminal from "./PDFAcroTerminal.d.ts";
declare class PDFAcroText extends PDFAcroTerminal {
    static fromDict: (dict: PDFDict, ref: PDFRef) => PDFAcroText;
    static create: (context: PDFContext) => PDFAcroText;
    MaxLen(): PDFNumber | undefined;
    Q(): PDFNumber | undefined;
    setMaxLength(maxLength: number): void;
    removeMaxLength(): void;
    getMaxLength(): number | undefined;
    setQuadding(quadding: 0 | 1 | 2): void;
    getQuadding(): number | undefined;
    setValue(value: PDFHexString | PDFString): void;
    removeValue(): void;
    getValue(): PDFString | PDFHexString | undefined;
}
export default PDFAcroText;
