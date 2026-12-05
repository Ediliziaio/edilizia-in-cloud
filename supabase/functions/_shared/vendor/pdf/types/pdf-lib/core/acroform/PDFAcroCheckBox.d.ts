import PDFContext from "../PDFContext.d.ts";
import PDFRef from "../objects/PDFRef.d.ts";
import PDFDict from "../objects/PDFDict.d.ts";
import PDFName from "../objects/PDFName.d.ts";
import PDFAcroButton from "./PDFAcroButton.d.ts";
declare class PDFAcroCheckBox extends PDFAcroButton {
    static fromDict: (dict: PDFDict, ref: PDFRef) => PDFAcroCheckBox;
    static create: (context: PDFContext) => PDFAcroCheckBox;
    setValue(value: PDFName): void;
    getValue(): PDFName;
    getOnValue(): PDFName | undefined;
}
export default PDFAcroCheckBox;
