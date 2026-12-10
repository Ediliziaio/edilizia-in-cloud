import PDFRef from "../objects/PDFRef.d.ts";
import PDFDict from "../objects/PDFDict.d.ts";
import PDFName from "../objects/PDFName.d.ts";
import PDFAcroButton from "./PDFAcroButton.d.ts";
import PDFContext from "../PDFContext.d.ts";
declare class PDFAcroRadioButton extends PDFAcroButton {
    static fromDict: (dict: PDFDict, ref: PDFRef) => PDFAcroRadioButton;
    static create: (context: PDFContext) => PDFAcroRadioButton;
    setValue(value: PDFName): void;
    getValue(): PDFName;
    getOnValues(): PDFName[];
}
export default PDFAcroRadioButton;
