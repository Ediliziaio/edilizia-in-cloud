import PDFDict from "../objects/PDFDict.d.ts";
import PDFName from "../objects/PDFName.d.ts";
import PDFRef from "../objects/PDFRef.d.ts";
import PDFAcroField from "./PDFAcroField.d.ts";
import PDFWidgetAnnotation from "../annotation/PDFWidgetAnnotation.d.ts";
declare class PDFAcroTerminal extends PDFAcroField {
    static fromDict: (dict: PDFDict, ref: PDFRef) => PDFAcroTerminal;
    FT(): PDFName;
    getWidgets(): PDFWidgetAnnotation[];
    addWidget(ref: PDFRef): void;
    removeWidget(idx: number): void;
    normalizedEntries(): {
        Kids: import("../objects/PDFArray.d.ts").default;
    };
}
export default PDFAcroTerminal;
