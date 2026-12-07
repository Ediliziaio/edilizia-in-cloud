import PDFObject from "../objects/PDFObject.d.ts";
import PDFString from "../objects/PDFString.d.ts";
import PDFHexString from "../objects/PDFHexString.d.ts";
import PDFArray from "../objects/PDFArray.d.ts";
import PDFName from "../objects/PDFName.d.ts";
import PDFRef from "../objects/PDFRef.d.ts";
import PDFAcroTerminal from "./PDFAcroTerminal.d.ts";
declare class PDFAcroButton extends PDFAcroTerminal {
    Opt(): PDFString | PDFHexString | PDFArray | undefined;
    setOpt(opt: PDFObject[]): void;
    getExportValues(): (PDFString | PDFHexString)[] | undefined;
    removeExportValue(idx: number): void;
    normalizeExportValues(): void;
    addOpt(opt: PDFHexString | PDFString, useExistingOptIdx: boolean): number;
    addWidgetWithOpt(widget: PDFRef, opt: PDFHexString | PDFString, useExistingOptIdx: boolean): PDFName;
}
export default PDFAcroButton;
