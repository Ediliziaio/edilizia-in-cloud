import PDFDict from "../objects/PDFDict.d.ts";
import PDFName from "../objects/PDFName.d.ts";
import PDFRef from "../objects/PDFRef.d.ts";
import PDFString from "../objects/PDFString.d.ts";
import PDFHexString from "../objects/PDFHexString.d.ts";
import PDFContext from "../PDFContext.d.ts";
import BorderStyle from "./BorderStyle.d.ts";
import PDFAnnotation from "./PDFAnnotation.d.ts";
import AppearanceCharacteristics from "./AppearanceCharacteristics.d.ts";
declare class PDFWidgetAnnotation extends PDFAnnotation {
    static fromDict: (dict: PDFDict) => PDFWidgetAnnotation;
    static create: (context: PDFContext, parent: PDFRef) => PDFWidgetAnnotation;
    MK(): PDFDict | undefined;
    BS(): PDFDict | undefined;
    DA(): PDFString | PDFHexString | undefined;
    P(): PDFRef | undefined;
    setP(page: PDFRef): void;
    setDefaultAppearance(appearance: string): void;
    getDefaultAppearance(): string | undefined;
    getAppearanceCharacteristics(): AppearanceCharacteristics | undefined;
    getOrCreateAppearanceCharacteristics(): AppearanceCharacteristics;
    getBorderStyle(): BorderStyle | undefined;
    getOrCreateBorderStyle(): BorderStyle;
    getOnValue(): PDFName | undefined;
}
export default PDFWidgetAnnotation;
